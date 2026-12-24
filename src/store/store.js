// The one store of issues (SPEC R10.a). The page, the commands and the rules know only these functions, and nothing says what keeps
// the issues. Shared: no node built-ins.
//
//   open(keeper, { from, by, now }) -> store. from: 'page', 'command' or 'program', the door that this store writes through; by: a name
//   store.list()          -> { issues, broken: [{ number, why }] }   broken: a text that somebody made unreadable by hand
//   store.read(n)         -> the issue, or null
//   store.write(issues)   -> the issues as they stand now. All or none: each has the `version` it was read at, null for a new one. Where one
//                            has changed since, nothing is written, and the Error has `changed: true`
//   store.watch(f)        -> stop. f([numbers]) after each change, whoever made it. It may hear of one from right before the watch too, and misses none
//
// An issue: { number, title, body, labels: [names], state: 'open' | 'closed', reason, blockedBy: [numbers], comments: [{ id, at, by, from, body }],
// last, created, updated, closed, version }. The comments are part of it, so an answer and what it moves are one write.
// say(issue, text) puts a comment on an issue that was read, and gives it.
//
// A keeper holds texts (format.js) by number, and knows nothing of issues:
//   all() -> [[n, text]], as of one moment     one(n) -> text or null     watch(tick) -> stop: tick() after a change
//   swap([{ n, was, text }]) -> true, or false with nothing written where one is not `was` any more (null: not there)
'use strict';
const format = require('./format.js');
const sha256 = require('../sha256.js');
const answers = require('../answers.js');

// The doors, each with the name that it writes where nobody gives one.
const FROM = { page: 'person', command: 'agent', program: 'se-flow' };
// The id of a comment names its issue, so it is the only one with it, also after a restart.
const PER_ISSUE = 100000;

const copy = (i) => ({ ...i, labels: [...i.labels], blockedBy: [...i.blockedBy], comments: i.comments.map((c) => ({ ...c })) });

function say(issue, body, now = Date.now) {
  issue.last += 1;
  const c = { id: issue.number * PER_ISSUE + issue.last, at: new Date(now()).toISOString(), by: '', from: '', body };
  issue.comments.push(c);
  return c;
}

const changed = (n) => Object.assign(new Error(`#${n} has changed since it was read, so nothing was written; expected the issue as it was read; remedy: read it again, and make the move again if it still fits`), { changed: true });

// Who may write an answer (SPEC R10.c): the person on the page alone, and the program for the tool. It looks at the door, never at the
// environment: a variable can be missing, or be taken away.
function mayAnswer(body, from) {
  const r = answers.parse({ body });
  if (!r || from === (r.by === 'tool' ? 'program' : 'page')) return;
  throw new Error(r.by === 'tool' ? `this is an answer of the tool, and it comes from the ${from}; expected it from the program; remedy: none, the program answers by itself`
    : `this is an answer of the person, and it comes from the ${from}; expected it from the page; remedy: the person answers on the page`);
}

const after = (time, last) => new Date(Math.max(time, last ? Date.parse(last) + 1 : 0)).toISOString();

// As UTF-8 has it: half a character is none, and a file could not hold it.
const utf8 = (x) => (typeof x === 'string' ? new TextDecoder('utf-8', { ignoreBOM: true }).decode(new TextEncoder().encode(x)) : x);

// The comments that were read stand as they stood, and new ones after them: the newest answer counts, so the order says which one that is.
function inOrder(issue, was) {
  const old = was ? was.comments.map((c) => c.id) : [], ids = issue.comments.map((c) => c.id);
  const kept = ids.filter((id) => old.includes(id)), fresh = ids.slice(kept.length), top = was ? was.last : 0;
  const good = new Set(ids).size === ids.length && String(old.filter((id) => ids.includes(id))) === String(kept) && String(ids.slice(0, kept.length)) === String(kept)
    && fresh.every((id, k) => Number.isInteger(id) && Math.floor(id / PER_ISSUE) === issue.number && id % PER_ISSUE > (k ? fresh[k - 1] % PER_ISSUE : top));
  if (!good) throw new Error(`the comments of #${issue.number} are not those that were read, in their order, with new ones after them; expected that; remedy: add a comment with \`say\``);
  return Math.max(top, ...fresh.map((id) => id % PER_ISSUE));
}

// The issue as it goes in: what is there already keeps its times and its writers, and what is new gets those of this door.
function stamped(issue, was, { from, by, now }) {
  const highest = inOrder(issue, was);
  const t = now(), out = JSON.parse(JSON.stringify(copy(issue)), (k, v) => utf8(v)), old = new Map((was ? was.comments : []).map((c) => [c.id, c]));
  let last = null;
  out.comments = out.comments.map((c) => {
    const before = old.get(c.id);
    if (before && before.body === c.body) { last = before.at; return before; }
    mayAnswer(c.body, from);
    // An answer keeps its words: else a yes could be put into another text.
    if (before && answers.parse(before)) mayAnswer(before.body, from);
    last = before ? before.at : after(Date.parse(c.at) || t, last);
    return { id: c.id, at: last, by, from, body: c.body };
  });
  for (const c of old.values()) if (answers.parse(c) && !out.comments.some((x) => x.id === c.id)) mayAnswer(c.body, from);
  out.last = highest;
  out.created = was ? was.created : new Date(t).toISOString();
  out.updated = after(t, was && was.updated);
  out.closed = out.state !== 'closed' ? null : (was && was.closed) || out.updated;
  out.reason = out.state === 'closed' ? out.reason || 'completed' : null;
  return out;
}

// The text of an issue that says all of it again: one that would not is refused before it is written.
const FIELDS = ['number', 'title', 'state', 'reason', 'labels', 'blockedBy', 'created', 'updated', 'closed', 'last', 'body', 'comments'];
function textOf(issue) {
  const text = format.text(issue), back = format.parse(text);
  const lost = FIELDS.find((k) => JSON.stringify(back[k]) !== JSON.stringify(issue[k]));
  if (lost) throw new Error(`the ${lost} of #${issue.number} cannot be kept as it is (${String(JSON.stringify(issue[lost])).slice(0, 80)}); expected one line for a title, a name or a label, with no space around it, and numbers of this project's issues; remedy: write it so`);
  return text;
}

function open(keeper, { from, by = FROM[from], now = Date.now } = {}) {
  if (!Object.hasOwn(FROM, String(from))) throw new Error(`the store is opened from "${from}"; expected one of ${Object.keys(FROM).join(', ')}; remedy: name the door that writes`);
  // The last text of each issue with what it says: most of them are the same at the next read.
  const known = new Map();
  const issueOf = (n, text) => {
    let k = known.get(n);
    if (!k || k.text !== text) {
      const issue = format.parse(text);
      if (issue.number !== n) throw new Error(`its text says that it is #${issue.number}; expected #${n}; remedy: write the number of its name`);
      known.set(n, k = { text, issue: { ...issue, version: sha256(text) } });
    }
    return copy(k.issue);
  };

  async function list() {
    const issues = [], broken = [];
    for (const [n, text] of (await keeper.all()).sort((a, b) => a[0] - b[0])) {
      try { issues.push(issueOf(n, text)); } catch (e) { broken.push({ number: n, why: e.message }); }
    }
    return { issues, broken };
  }
  const given = (n, text) => {
    if (text == null) return null;
    try { return issueOf(n, text); } catch (e) { throw new Error(`#${n} cannot be read: ${e.message}`); }
  };
  const read = async (n) => given(n, await keeper.one(n));
  async function write(issues) {
    const twice = issues.find((x, k) => issues.findIndex((y) => y.number === x.number) !== k);
    if (twice) throw new Error(`#${twice.number} is twice in one write; expected each issue once; remedy: put its changes together`);
    const swaps = [];
    for (const x of issues) {
      const was = await keeper.one(x.number);
      const before = given(x.number, was);
      if ((before && before.version) !== (x.version || null)) throw changed(x.number);
      swaps.push({ n: x.number, was, text: textOf(stamped(x, before, { from, by, now })) });
    }
    if (swaps.length && !(await keeper.swap(swaps))) throw changed(swaps.map((s) => s.n).join(', #'));
    return swaps.map((s) => issueOf(s.n, s.text));
  }
  async function watch(f) {
    let seen = null, going = null, more = false, ended = false;
    const look = async () => {
      const now = new Map(await keeper.all());
      const numbers = [...new Set([...seen.keys(), ...now.keys()])].filter((n) => seen.get(n) !== now.get(n)).sort((a, b) => a - b);
      if (numbers.length) await f(numbers);
      // Only now: where f failed, it hears of them once more.
      if (seen) seen = now;
    };
    // One look at a time; a change that comes in the middle of one gets its own.
    const tick = () => {
      if (ended) return;
      if (!seen || going) { more = true; return; }
      going = look().catch(() => { more = true; }).then(() => { going = null; if (more) { more = false; setTimeout(tick, 200); } });
    };
    const stop = await keeper.watch(tick);
    seen = new Map(await keeper.all());
    if (more) { more = false; tick(); }
    return () => { ended = true; more = false; return stop(); };
  }
  return { from, list, read, write, watch };
}

module.exports = { open, say };
