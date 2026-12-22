// The page's writes: one function, write(plan). What to write for an act comes from src/acts.js (card A3), the same
// list node writes; this function carries it out with the page's own requests. The comment is the record and is
// written once; the label steps follow (SE cockpit D9).
//
// plan: { rp: '/repos/owner/name', issue: the issue as GitHub sent it, act: an act of src/acts.js ('bless',
//         'send back', 'park'), opts: the act's options, retry: true, recorded: its comment is written already }
// With retry, label steps that fail stay queued, each card on its own, and retry() runs them again at the next poll. A new
// answer on a card takes the place of the queued one; the same answer again only runs it again. A failure after the
// comment throws an Error with recordWritten: true. `keep` { load(), save(list) } holds the queue outside the page: a phone
// may end the page between two steps, and the page that opens next goes on, on a card that is as it was. A refusal of acts.steps throws before anything is written.
'use strict';
const ACTS = require('../acts.js');
const ANSWERS = require('../answers.js');
const def = require('../definition.js');
const { labelsOf } = require('../card.js');
const sha256 = require('../sha256.js');

const STATE_LABELS = def.states.flatMap((s) => s.labels);

const isRecord = (s) => !!s && s.method === 'POST' && /(^|\/)comments$/.test(s.path);

function makeWriter(gh, keep = { load: () => [], save: () => {} }) {
  // { rp, n, steps: those not done yet, record: its comment, adds: the labels it sets, from: the label of the state it
  // answers, sha: of the text it answers, late: a try before this one failed, or an earlier page left it; error }
  const pending = keep.load().map((x) => ({ ...x, late: true }));
  const save = () => keep.save(pending.map(({ rp, n, steps, record, adds, from, sha }) => ({ rp, n, steps, record, adds, from, sha })));
  const same = (a, b) => String(a || '').replace(/\r\n/g, '\n').trim() === String(b || '').replace(/\r\n/g, '\n').trim();
  // The newest record on a card, read from the last page of its comments back.
  async function lastRecord(x, count) {
    for (let p = Math.max(1, Math.ceil(count / 100)); p > 0; p--) {
      const r = ANSWERS.last((await gh(x.rp + '/issues/' + x.n + '/comments?per_page=100&page=' + p, { method: 'GET' })).data);
      if (r) return r.c.body;
    }
    return '';
  }
  // Whether the card is still where the answer left it, with the same text, and no newer record stands on it: another
  // device may have answered since, or taken the answer back.
  async function stands(x) {
    const i = (await gh(x.rp + '/issues/' + x.n, { method: 'GET' })).data;
    const at = labelsOf(i).filter((l) => STATE_LABELS.includes(l));
    return i.state === 'open' && at.includes(x.from) && at.every((l) => l === x.from || x.adds.includes(l)) && sha256(i.body || '') === x.sha
      && (!x.record || same(await lastRecord(x, i.comments), x.record));
  }
  // acts' request: a path below repos/<owner>/<name>/, through the page's gh().
  const requestFor = (rp) => async (method, path, body) => (await gh(rp + '/' + path, { method, body })).data;
  // One run at a time: a poll may ask while an answer is still written, and two runs would skip each other's steps.
  let running = null;
  function retry() {
    if (!running) running = run().finally(() => { running = null; });
    return running;
  }
  // Every entry gets its try; the first failure is the run's.
  async function run() {
    let failed = null;
    for (const x of pending.slice()) {
      try {
        if (x.late && !(await stands(x))) { drop(x); continue; }
        x.late = false;
        while (x.steps.length && pending.includes(x)) {
          await ACTS.perform([x.steps[0]], requestFor(x.rp));
          x.steps.shift();
          save();
        }
        drop(x);
      } catch (e) { x.error = e; x.late = true; failed = failed || e; }
    }
    if (failed) throw failed;
  }
  const drop = (x) => { if (pending.includes(x)) { pending.splice(pending.indexOf(x), 1); save(); } };
  // Leaves an answer to another part of the page (the outbox): this one tries it no more.
  const forget = (rp, n) => { for (const x of pending.filter((y) => y.rp === rp && y.n === n)) drop(x); };
  // Runs the queue until x is done or has failed.
  async function finish(x) {
    x.error = null;
    while (pending.includes(x)) { await retry().catch(() => {}); if (x.error) throw x.error; }
  }
  async function write(plan) {
    const r = ACTS.steps(ACTS.cardOf(plan.issue), plan.act, Object.assign({ role: 'person' }, plan.opts));
    const record = isRecord(r.steps[0]) ? r.steps[0].body.body : '';
    let rest = record ? r.steps.slice(1) : r.steps;
    const n = plan.issue.number;
    const old = pending.find((x) => x.rp === plan.rp && x.n === n);
    const again = !!old && !!record && old.record === record;
    if (record && !again && !plan.recorded) await ACTS.perform([r.steps[0]], requestFor(plan.rp));
    try {
      const adds = rest.flatMap((s) => (s.body && s.body.labels) || []);
      if (old && !again) {
        drop(old);
        if (running) await running.catch(() => {});
        rest = old.adds.filter((l) => !adds.includes(l)).map((l) => ACTS.unlabel(n, l)).concat(rest);
      }
      if (plan.retry === false) await ACTS.perform(rest, requestFor(plan.rp));
      else {
        const x = again ? old : { rp: plan.rp, n, steps: rest.slice(), record, adds, from: ACTS.labelOf(r.from), sha: sha256(plan.issue.body || '') };
        if (!again) { pending.push(x); save(); }
        await finish(x);
      }
    } catch (e) {
      if (record) e.recordWritten = true;
      throw e;
    }
    return r;
  }
  return { write, retry, forget, pending };
}

module.exports = { makeWriter };
