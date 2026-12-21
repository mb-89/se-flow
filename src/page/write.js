// The page's writes: one function, write(plan). What to write for an act comes from src/acts.js (card A3), the same
// list node writes; this function carries it out with the page's own requests. The comment is the record and is
// written once; the label steps follow (SE cockpit D9).
//
// plan: { rp: '/repos/owner/name', issue: the issue as GitHub sent it, act: an act of src/acts.js ('bless',
//         'send back', 'park'), opts: the act's options, retry: true }
// With retry, label steps that fail stay queued, and retry() runs them again at the next poll. A failure after the
// comment throws an Error with recordWritten: true. A refusal of acts.steps throws before anything is written.
'use strict';
const ACTS = require('../acts.js');

const isRecord = (s) => !!s && s.method === 'POST' && /(^|\/)comments$/.test(s.path);

function makeWriter(gh) {
  const pending = [];
  // acts' request: a path below repos/<owner>/<name>/, through the page's gh().
  const requestFor = (rp) => async (method, path, body) => (await gh(rp + '/' + path, { method, body })).data;
  // One run at a time: a poll may ask while an answer is still written, and two runs would skip each other's steps.
  let running = null;
  function retry() {
    if (!running) running = run().finally(() => { running = null; });
    return running;
  }
  async function run() {
    while (pending.length) {
      const x = pending[0];
      while (x.steps.length) {
        await ACTS.perform([x.steps[0]], requestFor(x.rp));
        x.steps.shift();
      }
      pending.shift();
    }
  }
  async function write(plan) {
    const r = ACTS.steps(ACTS.cardOf(plan.issue), plan.act, Object.assign({ role: 'person' }, plan.opts));
    const record = isRecord(r.steps[0]) ? r.steps[0] : null;
    const rest = record ? r.steps.slice(1) : r.steps;
    if (record) await ACTS.perform([record], requestFor(plan.rp));
    try {
      if (plan.retry === false) await ACTS.perform(rest, requestFor(plan.rp));
      else {
        const x = { rp: plan.rp, steps: rest.slice() };
        pending.push(x);
        do await retry(); while (pending.includes(x));
      }
    } catch (e) {
      if (record) e.recordWritten = true;
      throw e;
    }
    return r;
  }
  return { write, retry, pending };
}

module.exports = { makeWriter };
