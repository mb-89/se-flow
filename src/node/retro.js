// The count for the retro (SPEC R5.ab; the person, 22 Dec: "if we see too often in retros that we need to change decisions that the agent
// made, then we need to let the agents make less decisions"): what went in by the rule, and which of it the person changed afterwards.
// It names no threshold: the person reads the number and the cases, and decides. All from GitHub, so no state is kept.
//   read(api, repo, { days, now })   what the counts need of GitHub, by reads alone: { from, comments, issues, by: Map number -> issue, talk: Map number -> its comments }
//   count(api, repo, opts)           what the rule let in, and what the person changed of it
//   decisions(data)                  which choices and deviations of the agents the person answered, and how
//   outcomes(api, repo, data)        how each hand-in ended, by model and by way, and which merged builds needed a fix
//   retro(api, repo, opts)           all of them, from one reading
const answers = require('../answers.js');
const def = require('../definition.js');
const B = require('../body.js');
const { decisionsOf } = require('../template/checks.js');
const { TIERS, tierOf } = require('../model.js');
const { isClaim, ownerOf, runOf } = require('../owner.js');
const { fromIssue, trusted } = require('../card.js');
const { WORDS } = require('../api.js');
const { costOf } = require('./runner/money.js');

const DAY = 86400000;
const KIND = { CH: 'a choice', DV: 'a deviation', OP: 'an open point', O: 'the overview', D: 'the design', M: 'the build', F: 'the field report' };
const kindOf = (lines, went) => [...new Set(Object.entries(lines || {}).filter(([, act]) => act === 'send-back').map(([id]) => `${KIND[/^[A-Z]+/.exec(id)] || 'a line'} (${id})`))].join(', ') || `the whole ${went}`;

async function pages(api, path) {
  const out = [];
  for (let page = 1; ; page += 1) {
    const got = (await api('GET', `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`)) || [];
    out.push(...got);
    if (got.length < 100) return out;
  }
}
const numberOf = (c) => Number((/\/issues\/(\d+)$/.exec(c.issue_url || '') || [])[1]);
// How often somebody, and no program, opened an issue again.
const reopened = async (api, repo, n) => (await pages(api, `repos/${repo}/issues/${n}/events`)).filter((e) => e.event === 'reopened' && !def.github.bots.includes((e.actor || {}).login));

// Its comments of the window are read for the whole project at once. The older ones of an issue are asked for only where it has more than those.
async function read(api, repo, { days = 14, now = Date.now() } = {}) {
  const from = now - days * DAY;
  const since = new Date(from).toISOString().slice(0, 19) + 'Z';
  const [comments, issues] = await Promise.all([
    pages(api, `repos/${repo}/issues/comments?since=${since}&sort=created&direction=asc`),
    pages(api, `repos/${repo}/issues?state=all&since=${since}&labels=${encodeURIComponent(def.github.card)}`),
  ]);
  return { days, from, comments, issues };
}
async function talks(api, repo, data) {
  const by = new Map(data.issues.filter((i) => !i.pull_request).map((i) => [i.number, i])), talk = new Map();
  for (const c of data.comments) if (by.has(numberOf(c))) talk.set(numberOf(c), [...(talk.get(numberOf(c)) || []), c]);
  for (const [n, list] of talk) if ((by.get(n).comments || 0) > list.length) talk.set(n, await pages(api, `repos/${repo}/issues/${n}/comments`));
  for (const list of talk.values()) list.sort((a, b) => a.created_at.localeCompare(b.created_at) || (a.id || 0) - (b.id || 0));
  return { ...data, by, talk };
}

// { days, designs, builds, fixes: how often a second agent sent a design back to a worker, changed: [{ card, went: 'design' | 'build', how, kind, at }] }.
async function count(api, repo, opts = {}, data = null) {
  const { days, from, comments, issues } = data || await read(api, repo, opts);
  const said = answers.records(comments.filter((c) => /\/issues\/\d+$/.test(c.issue_url || ''))).filter((r) => !r.bad).map((r) => ({ ...r, card: numberOf(r.c), at: Date.parse(r.c.created_at) }));
  // A yes of the person that stood over a join is no word of the rule.
  const passes = said.filter((r) => r.by === 'tool' && r.act === 'bless' && !r.stands && r.at >= from).map((r) => ({ card: r.card, went: r.tab === 'input' ? 'design' : 'build', at: r.at }));
  // A card that went in twice counts for each; what came after belongs to the newest one before it.
  const before = (card, at) => passes.filter((p) => p.card === card && p.at < at).pop();
  const changed = [];
  const note = (p, how, kind, at) => { if (p) changed.push({ card: p.card, went: p.went, how, kind, at: new Date(at).toISOString() }); };
  for (const r of said.filter((x) => x.by !== 'tool' && !x.integrator && x.act === 'send-back')) { const p = before(r.card, r.at); note(p, r.by === 'session' ? 'sent back, entered by a session for you,' : 'sent back', p && kindOf(r.lines, p.went), r.at); }
  for (const i of issues) {
    const m = /^(?:#)?(\d+)$/.exec(String(B.front(i.body).fields.corrects || '').trim());
    if (m) { const p = before(Number(m[1]), Date.parse(i.created_at)); note(p, `corrected by #${i.number}`, i.title, i.created_at); }
  }
  // Only a card that went in and is open now, or was changed since, can have been reopened.
  for (const n of new Set(passes.map((p) => p.card))) {
    const i = issues.find((x) => x.number === n);
    if (!i || i.state !== 'open' || !i.state_reason) continue;
    for (const e of await reopened(api, repo, n)) { const p = before(n, Date.parse(e.created_at)); note(p, 'reopened', p && `the whole ${p.went}`, e.created_at); }
  }
  return { days, designs: passes.filter((p) => p.went === 'design').length, builds: passes.filter((p) => p.went === 'build').length, fixes: said.filter((r) => r.by === 'tool' && r.tab === 'input' && r.act === 'send-back' && r.at >= from).length, changed: changed.sort((a, b) => a.at.localeCompare(b.at)) };
}

// ---------- the choices and deviations of the agents ----------

const short = (t) => String(t || '').replace(/<!--[\s\S]*?-{2}>/g, '').replace(/\s+/g, ' ').trim().slice(0, 200);
const whoOf = (r) => (r.by === 'session' ? 'session' : 'person');
const dayOf = (at) => new Date(at).toISOString();
// The answers of the person, also those that a session entered for them.
const answered = (list) => answers.records(list).filter((r) => !r.bad && !r.integrator && r.by !== 'tool' && ['bless', 'bless-with-changes', 'send-back'].includes(r.act));

// With a yes to a whole issue the page writes a yes for each of its lines. So a line counts as answered by itself where it was sent back, has a note, or got
// its yes in an answer that sent the rest back: there the page writes only what the person tapped.
function decisions({ from, by, talk }) {
  const rows = [], issues = [], none = () => ({ answered: 0, sent_back: 0, commented: 0 });
  const out = { lines: 0, ...none(), whole: 0, open: 0, by_session: none(), by_kind: {} };
  for (const [n, list] of talk) {
    const said = answered(list).filter((r) => Date.parse(r.c.created_at) >= from), i = by.get(n), kind = String(B.front(i.body).fields.kind || '?');
    const now = decisionsOf(i.body), ids = new Map(now.map((d) => [d.id, d.tab]));
    for (const r of said) for (const id of Object.keys({ ...r.lines, ...r.notes })) if (/^(CH|DV)\d+$/.test(id) && !ids.has(id)) ids.set(id, r.tab);
    for (const [id, tab] of ids) {
      const mine = said.filter((r) => (r.lines || {})[id] === 'send-back' || (r.notes || {})[id] || ((r.lines || {})[id] && r.act === 'send-back'));
      const no = mine.filter((r) => r.lines && r.lines[id] === 'send-back').pop(), note = mine.filter((r) => (r.notes || {})[id]).pop();
      out.lines += 1;
      if (!mine.length) { out[said.some((r) => r.tab === tab) ? 'whole' : 'open'] += 1; continue; }
      const one = no || note || mine[mine.length - 1], how = no ? 'sent back' : note ? 'commented' : 'confirmed';
      for (const x of [whoOf(one) === 'session' ? out.by_session : out, out.by_kind[kind] = out.by_kind[kind] || none()]) { x.answered += 1; if (no) x.sent_back += 1; else if (note) x.commented += 1; }
      if (how !== 'confirmed') rows.push({ card: n, tab: one.tab, id, how, by: whoOf(one), words: short((one.notes || {})[id] || one.text), at: dayOf(one.c.created_at), gone: !now.some((d) => d.id === id) });
    }
    for (const r of said) if (r.act === 'send-back' && !Object.values(r.lines || {}).includes('send-back')) issues.push({ card: n, tab: r.tab, by: whoOf(r), words: short(r.text), at: dayOf(r.c.created_at) });
  }
  const sorted = (l) => l.sort((a, b) => a.at.localeCompare(b.at));
  return { ...out, rows: sorted(rows), issues: sorted(issues) };
}

// ---------- how the work went ----------

const PHASE = [[/^Handed in[^\n]*\((?:wait-output|implementation|design output|build)\)/, 'build'], [/^Handed in[^\n]*\((?:wait-input|design|design input)\)/, 'design']];
const phaseOf = (c) => (answers.handedIn(c) && (PHASE.find(([re]) => re.test(c.body)) || [])[1]) || '';
const isReport = (c) => /^Handed in by the /.test(c.body);
// The hand-ins of an issue: { phase, at: its place among the comments, last: of its last comment, comments }. A run writes two comments for one: the tool's, and its report.
function handinsOf(list) {
  const out = [];
  list.forEach((c, k) => {
    const phase = trusted(c) ? phaseOf(c) : '', was = out[out.length - 1];
    if (!phase) return;
    const between = was ? list.slice(was.last + 1, k).some((x) => trusted(x) && (isClaim(x) || answers.parse(x))) : true;
    if (!between && was.phase === phase && was.comments.length === 1 && isReport(was.comments[0]) !== isReport(c)) { was.last = k; was.comments.push(c); } else out.push({ phase, at: k, last: k, comments: [c] });
  });
  return out;
}
const YES = { bless: 'blessed', 'bless-with-changes': 'blessed with changes', 'send-back': 'sent back', drop: 'dropped' };
// The first answer to a hand-in, up to the next one.
function endOf(list, h, next, i) {
  const r = answers.records(list.slice(h.last + 1, next ? next.at : undefined)).find((x) => !x.bad && !x.stands && YES[x.act] && x.tab === (h.phase === 'design' ? 'input' : 'output'));
  if (!r) return { end: !next && i.state === 'open' && ['wait-input', 'wait-output'].includes(fromIssue(i, {}).state) ? 'waits' : 'went on with no answer', by: null, words: '' };
  const by = r.integrator ? 'integrator' : r.by === 'tool' ? 'tool' : whoOf(r), no = r.act === 'send-back';
  return { end: by === 'integrator' || (by === 'tool' && !no) ? `passed by the ${by}` : by === 'tool' ? 'sent back by the tool' : YES[r.act], by, words: no ? short(r.text) : '' };
}
const NAMED = new RegExp(`Cost: [^\\n]*\\b(${Object.keys(TIERS).join('|')})\\b`);
function handins({ from, by, talk }) {
  const out = [];
  for (const [n, list] of talk) {
    const i = by.get(n), all = handinsOf(list), card = fromIssue(i, {});
    all.forEach((h, k) => {
      if (Date.parse(h.comments[0].created_at) < from) return;
      const before = list.slice(k ? all[k - 1].last + 1 : 0, h.at), owner = ownerOf(before), texts = h.comments.map((c) => c.body);
      const costs = h.comments.map(costOf).filter((x) => x !== null);
      // A label raises the model after a stop: what was handed in before that had the lower one.
      const later = list.slice(h.last + 1).some((c) => trusted(c) && String(c.body || '').startsWith(WORDS.escalated));
      const model = (texts.map((t) => NAMED.exec(t)).find(Boolean) || [])[1] || tierOf(later ? { ...card, labels: card.labels.filter((l) => !/(^|:)model-/.test(l)) } : card, h.phase);
      out.push({ card: n, phase: h.phase, kind: String(B.front(i.body).fields.kind || '?'), asked_for: model, way: texts.some((t) => /\bdoor batch\b|, from one batch\b/.test(t)) ? 'batch' : runOf(owner) ? 'run' : /^session:/.test(owner) ? 'session' : 'not known',
        cost: costs.length ? costs.reduce((a, b) => a + b, 0) : null, ...endOf(list, h, all[k + 1], i), at: dayOf(h.comments[0].created_at) });
    });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}
// One row for each value of `keys`: how many, how they ended, and the mean of the costs that are known.
function table(list, keys) {
  const rows = new Map();
  for (const h of list) {
    const k = keys.map((x) => h[x]).join('|'), r = rows.get(k) || { ...Object.fromEntries(keys.map((x) => [x, h[x]])), n: 0, ends: {}, priced: 0, mean_cost: null };
    r.n += 1;
    const end = h.by === 'session' ? `${h.end} (by a session)` : h.end;
    r.ends[end] = (r.ends[end] || 0) + 1;
    if (h.cost !== null) { r.mean_cost = ((r.mean_cost || 0) * r.priced + h.cost) / (r.priced + 1); r.priced += 1; }
    rows.set(k, r);
  }
  return [...rows.values()].sort((a, b) => keys.map((x) => a[x].localeCompare(b[x])).find((x) => x) || 0);
}

// The ids by which an issue may be named: of its front matter, and the first word of its title.
const idsOf = (i) => new Set([String(B.front(i.body).fields.id || ''), (/^\S+/.exec(i.title || '') || [''])[0]].filter((x) => /^[A-Z][\w.]*\d$/.test(x)));
function corrected(i, issues) {
  const field = B.front(i.body).fields.corrects;
  return (Array.isArray(field) ? field : String(field || '').replace(/^\[|\]$/g, '').split(',')).map((x) => String(x).trim().replace(/^["']|["']$/g, '')).filter(Boolean).map((x) => {
    if (/^#?\d+$/.test(x)) return Number(x.replace('#', ''));
    const all = issues.filter((o) => idsOf(o).has(x));
    return all.length === 1 ? all[0].number : null;
  });
}
// The builds that went in within the window: { number -> when }.
function mergedOf({ from, by, talk }) {
  const out = new Map();
  for (const [n, list] of talk) {
    const i = by.get(n), c = list.filter((x) => trusted(x) && /^Merged into /.test(x.body || '')).shift();
    const yes = answers.records(list).some((r) => !r.bad && r.tab === 'output' && /^bless/.test(r.act));
    const at = c ? c.created_at : yes && i.state === 'closed' && i.state_reason === 'completed' ? i.closed_at : null;
    if (at && Date.parse(at) >= from) out.set(n, at);
  }
  return out;
}
// What the tries cost that handed nothing in: each says its cost where it stopped.
const lostOf = ({ from, talk }) => [...talk.values()].flat().filter((c) => trusted(c) && Date.parse(c.created_at) >= from && /^(?:Released|Escalated|Stopped) by /.test(c.body || '')).reduce((s, c) => s + (costOf(c) || 0), 0);
async function outcomes(api, repo, data) {
  const list = handins(data), merged = mergedOf(data), issues = [...data.by.values()], fixed = [];
  for (const [n, at] of merged) {
    const i = data.by.get(n);
    if (i.state === 'open' && i.state_reason && (await reopened(api, repo, n)).some((e) => e.created_at > at)) fixed.push({ card: n, by: n, how: 'opened again' });
  }
  const say = issues.filter((i) => corrected(i, issues).length);
  for (const i of say) for (const n of corrected(i, issues)) if (merged.has(n) && i.number !== n && i.created_at > merged.get(n)) fixed.push({ card: n, by: i.number, how: 'corrects' });
  return { handins: list, by_model: table(list, ['phase', 'asked_for', 'kind']), by_way: table(list, ['phase', 'way', 'kind']), lost_cost: lostOf(data), merged: merged.size, fixed, with_corrects: say.length, issues: issues.length };
}

async function retro(api, repo, opts = {}) {
  const data = await read(api, repo, opts), was = await count(api, repo, opts, data), all = await talks(api, repo, data);
  return { ...was, decisions: decisions(all), outcomes: await outcomes(api, repo, all) };
}

module.exports = { count, retro };
