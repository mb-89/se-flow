// Where the time of a session went, from its own transcript (SPEC R4.h): Claude Code writes each step of a session, with its time, below its config
// folder. Node only.
//
//   measured(body, { number, repo, notes, dry }, env)  the body with the part Run in its Field report. The same with the minutes goes beside the saved
//                                                      copies, for this user alone. What cannot be measured is said there, and stops no hand-in
//   here(env)                                          the record of this session: { session, rows }
//   pathsOf(root)                                      whether a word names a file or a folder of the project
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const cache = require('./cache.js');
const { isClaim } = require('../owner.js');
const { trusted } = require('../card.js');
const runPart = require('../template/run-part.js');

const pathsOf = (root) => (word) => {
  if (!/^[\w./@+-]+$/.test(word) || word.startsWith('-')) return false;
  const at = path.relative(root, path.resolve(root, word));
  return !at.startsWith('..') && !path.isAbsolute(at) && !path.isAbsolute(word) && fs.existsSync(path.join(root, at));
};
// The paths of the project as they stand in it: a tool names its file from the root of the machine.
const shortened = (root, m) => JSON.parse(JSON.stringify(m).split(JSON.stringify(root + path.sep).slice(1, -1)).join(''));

const list = (dir) => { try { return fs.readdirSync(dir); } catch (e) { return []; } };
const jsonl = (file) => fs.readFileSync(file, 'utf8').split('\n').flatMap((l) => { try { return l ? [JSON.parse(l)] : []; } catch (e) { return []; } });

const ownsOf = (id, env) => { const projects = path.join(env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects'); return list(projects).map((p) => path.join(projects, p, `${id}.jsonl`)).filter((f) => fs.existsSync(f)); };
// The files of a session: its own, then those of its subagents.
function filesOf(id, env) {
  const projects = path.join(env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
  for (const p of list(projects)) {
    const own = path.join(projects, p, `${id}.jsonl`);
    const subs = path.join(projects, p, id, 'subagents');
    if (fs.existsSync(own)) return [own, ...list(subs).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(subs, f))];
  }
  return [];
}

// The card that the last claim of a transcript names, or null.
function claimIn(entries) {
  const calls = entries.filter((e) => e.type === 'assistant').flatMap((e) => (Array.isArray((e.message || {}).content) ? e.message.content : [])).filter((b) => b.type === 'tool_use');
  const cards = calls.map((b) => {
    const input = b.input || {};
    if (/__claim$/.test(b.name)) return Number(String(input.card).replace(/^#/, ''));
    const m = /\bflow\.html claim (?:-\S+ )*#?(\d+)/.exec(input.command || '');
    return m && Number(m[1]);
  }).filter(Boolean);
  return cards.length ? cards[cards.length - 1] : null;
}

// What the worker of the card did since its claim: { entries, tokens }, or { why } where nothing says it.
function read(number, notes, env) {
  const id = env.CLAUDE_CODE_SESSION_ID;
  if (!id) return { why: 'no session of Claude Code made this hand-in' };
  const claim = (notes || []).filter((c) => trusted(c) && isClaim(c)).pop();
  const since = claim && Date.parse(claim.created_at);
  if (!since) return { why: 'the issue names no claim' };
  const files = filesOf(id, env).map((file) => { const all = jsonl(file); return { all, claim: claimIn(all) }; });
  if (!files.length) return { why: 'the session has no transcript here' };
  // A worker may be a subagent: then the file whose last claim is of this card is its own.
  const mine = files.find((f) => f.claim === number) || files[0];
  const own = mine === files[0];
  // A copy of an older session may stand at the start of a transcript: only the time since the claim counts.
  const after = (all) => all.filter((e) => ['assistant', 'user'].includes(e.type) && e.message && Date.parse(e.timestamp) >= since);
  const entries = after(mine.all).filter((e) => !(own && e.isSidechain) && !(e.type === 'user' && (e.isMeta || e.isCompactSummary)));
  if (!entries.length) return { why: 'the transcript holds no step since the claim' };
  // The agents that the session started for this work cost tokens too.
  const others = own ? files.slice(1).filter((f) => !f.claim).flatMap((f) => after(f.all)) : [];
  const usage = new Map([...entries, ...others].filter((e) => e.message.usage).map((e) => [e.message.id || e.uuid, e.message.usage]));
  return { entries: [{ at: since, type: 'start' }, ...entries.map((e) => ({ at: Date.parse(e.timestamp), type: e.type, message: e.message }))], tokens: runPart.sum([...usage.values()]) };
}

function measured(body, { number, repo, notes, dry }, env = process.env) {
  let run = null, why = 'the transcript holds no step since the claim';
  const root = process.cwd();
  const isPath = pathsOf(root);
  try {
    const got = read(number, notes, env);
    if (got.why) why = got.why;
    else run = runPart.measure(got.entries.map((e) => (e.message ? { ...e, message: shortened(root, e.message) } : e)), { tokens: got.tokens });
  } catch (e) { why = `the transcript cannot be read (${e.code || e.name})`; }
  const file = run && !dry && cache.fileOf(repo, `run-${number}.md`, env);
  if (file) try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, `${runPart.text(run, { isPath, minutes: true })}\n`, { mode: 0o600 });
  } catch (e) { /* the shares stand on the card */ }
  return runPart.put(body, (most) => (run ? runPart.text(run, { most, isPath }) : `Not measured: ${why}.`));
}

// The record of the session that this runs in, row by row: { session, rows }. Node only reads it here; src/chat-yes.js says what counts in it.
function here(env = process.env) {
  const session = env.CLAUDE_CODE_SESSION_ID;
  const [own, , twice] = session ? [filesOf(session, env)[0], null, ownsOf(session, env).length > 1] : [];
  if (twice) throw new Error('this session has two records on this machine, and nothing says which one is newer; expected one; remedy: the person taps Bless on the page');
  if (!own) throw new Error(`${session ? 'the record of this session is not on this machine' : 'this runs in no session of Claude Code'}; expected the session in which the person types; remedy: the person taps Bless on the page`);
  return { session, rows: jsonl(own) };
}

module.exports = { measured, pathsOf, here };
