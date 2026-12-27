// The last look at a change before it goes into the base (SPEC R5.z): it counts lines. How often a change adds each line of each file, less how often it takes
// it away, must be the sum of the parts that the person said yes to, no more and no less. What fails here goes nowhere, and the issue stays blessed.
//
//   yesOf(card)   { head, at }: the commit that the newest answer says yes to, and when, or { why } it says none
//   between(repo, a, b)  what the change from a to b does: a count by file and line
//   uncovered(repo, { from, tip, parts, others })
//                 where from..tip is not the sum of `parts`: [{ file, line, of, by, lacks }], [] where it is. parts: [{ map, hidden, start }], in their order:
//                 map is their count, hidden what their branch does too and others had done before, start the commit they start at. others:
//                 [{ key, map }], whose count may say whose the line is (`by`: its key, `of`: that where it is an issue)
//   solvedAway(repo, main, from, work)  the lines that the base had got, and that a merge of it on the branch `work` (from `from` on) left out, in words
//   inWords(lines) the same in words
'use strict';
const answers = require('../answers.js');
const bless = require('../template/bless.js');
const merge = require('../merge.js');
const provisional = require('../provisional.js');

function yesOf(card) {
  const yes = answers.newest(card.comments);
  if (!card.open || !yes || yes.act !== 'bless' || yes.tab !== 'output' || yes.integrator) return { why: 'its newest answer is no yes to its output' };
  if (merge.notOwn(card)) return { why: merge.notOwn(card) };
  if (answers.groundless(card.comments, yes, card.number)) return { why: 'a comment says that the tool said yes, and the tool did not write it' };
  if (!answers.heard(yes, card.number)) return { why: 'a session wrote the yes, without the words of the person about it' };
  if (!bless.standsFor(card.body, yes)) return { why: 'its text has changed since the yes' };
  const theirs = answers.behind(card.comments, yes);
  if (provisional.unblessed(card, theirs)) return { why: 'the yes leaves its design out' };
  if (theirs.design && !bless.standsFor(card.body, answers.records(card.comments).filter((r) => r.tab === 'input' && !r.bad).pop())) return { why: 'its design has changed since the yes' };
  // The tool may have asked for another yes since, with a comment that is no answer: the state says it.
  if (card.state !== 'done') return { why: 'it waits for a yes to its output' };
  const head = merge.blessedHead(card.comments);
  return head ? { head, at: Date.parse(yes.c.created_at) || Infinity } : { why: 'its hand-in names no commit' };
}

// ---------- what a change holds ----------

const DIFF = ['-U0', '--no-renames', '--full-index', '--no-ext-diff', '--no-textconv', '--no-color', '--ignore-submodules=none'];
// No file of the project says how its lines are read: git reads such words from an empty tree.
const NOTHING = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const PLAINLY = ['-c', 'core.quotePath=false', `--attr-source=${NOTHING}`];
// How often a change adds each line of each file, less how often it takes it away, by file and line. A file that comes or goes, its mode,
// and the whole of a file that is no text count as lines too.
function lines(text, into = new Map()) {
  let file = '', index = [], left = 0;
  const add = (line, n) => { const k = `${file}\0${line}`; into.set(k, (into.get(k) || 0) + n); };
  for (const l of text.split('\n')) {
    if (left > 0 && /^[+-]/.test(l)) { add(` ${l.slice(1)}`, l[0] === '+' ? 1 : -1); left -= 1; continue; }
    const hunk = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(l);
    const mode = /^(new|deleted|old) (file )?mode (\d+)/.exec(l);
    if (hunk) left = Number(hunk[1] || 1) + Number(hunk[2] || 1);
    else if (l.startsWith('diff --git ')) file = l.slice(11);
    else if (mode) { const n = mode[1] === 'new' ? 1 : -1; if (mode[2]) add('the file itself', n); if (!mode[2] || mode[3] !== '100644') add(`the mode ${mode[3]}`, n); }
    else if (l.startsWith('index ')) index = l.slice(6).split(' ')[0].split('..');
    else if (l.startsWith('Binary files ')) index.forEach((b, i) => { if (/[1-9a-f]/.test(b)) add(`the content ${b.slice(0, 7)}`, i ? 1 : -1); });
  }
  return into;
}
const nameOf = (key) => { const f = key.split('\0')[0], a = f.slice(0, (f.length - 1) / 2); try { return (a[0] === '"' ? JSON.parse(a) : a).slice(2); } catch (e) { return a; } };

const isText = (key) => key.split('\0')[1].startsWith(' ');
const isWord = (key) => /\w/.test(key.split('\0')[1]);
const between = (repo, a, b, files = []) => lines(repo.run([...PLAINLY, 'diff', ...DIFF, a, b, ...(files.length ? ['--', ...files.map((f) => `:(literal)${f}`)] : [])], { whole: true }));

function uncovered(repo, { from, tip, parts, others = [] }) {
  const got = between(repo, from, tip), want = new Map(), hidden = new Map();
  for (const p of parts) {
    for (const [key, n] of p.map) {
      const w = want.get(key) || { sum: 0, most: 0, least: 0, last: 0 };
      want.set(key, { sum: w.sum + n, most: w.most + Math.max(n, 0), least: w.least + Math.min(n, 0), last: n || w.last });
      if (n) hidden.delete(key);
    }
    for (const [key, n] of p.hidden || []) if (isWord(key)) hidden.set(key, n);
  }
  const had = new Map();
  const count = (commit, key) => {
    const file = nameOf(key), at = `${commit}:${file}`;
    if (!had.has(at)) had.set(at, between(repo, NOTHING, commit, [file]));
    return had.get(at).get(key) || 0;
  };
  // What the base did itself since the parts began: where it did the same, a part does it no second time.
  let news;
  const moved = (key) => {
    if (!news) { news = new Map(); for (const b of new Set(parts.map((p) => repo.run(['merge-base', from, p.start])))) for (const [k, n] of between(repo, b, from)) news.set(k, n || news.get(k) || 0); }
    return news.get(key) || 0;
  };
  const out = [];
  const say = (key, n, sign, lacks) => {
    const its = others.find((x) => (x.map.get(key) || 0) * sign > 0);
    // It is so in the end, and nobody else can change that: the base had it so.
    if (lacks && !its && (n < 0 ? !count(tip, key) : count(tip, key) && (isWord(key) || !isText(key)))) return;
    out.push({ file: nameOf(key), line: `${n < 0 ? '-' : '+'} ${key.split('\0')[1].trim()}`, by: its && its.key, of: its && typeof its.key === 'number' ? its.key : 0, ...(lacks ? { lacks } : {}) });
  };
  for (const key of new Set([...got.keys(), ...want.keys()])) {
    const n = got.get(key) || 0, { sum, most, least, last } = want.get(key) || { sum: 0, most: 0, least: 0, last: 0 };
    // A line that only moved counts nothing, and is a change all the same. Where the file has it more than once, nobody can tell which one moved.
    if (n === sum) { if (!want.has(key) && isText(key) && isWord(key) && count(from, key) === 1) say(key, 1, 1); continue; }
    if (moved(key) && last && n <= most && n >= least && (last > 0 ? count(tip, key) > 0 : n < 0 || moved(key) < 0 || !count(from, key))) continue;
    const lacks = Math.abs(n) < Math.abs(sum) && n * sum >= 0;
    // Where it did not do what they did, the line comes from another, or another had taken it away.
    say(key, lacks ? sum : n - sum, Math.sign(n - sum), lacks);
  }
  for (const [key, n] of hidden) if (n > 0 ? !count(tip, key) : (got.get(key) || 0) >= 0 && count(from, key)) say(key, n, n, true);
  return out;
}

function solvedAway(repo, main, from, work) {
  const { run } = repo;
  const out = new Map();
  for (const l of run(['log', '--first-parent', '--merges', '--format=%H %P', work, `^${from}`]).split('\n').filter(Boolean)) {
    const [commit, ...parents] = l.split(' ');
    const at = parents.length === 2 ? parents.findIndex((p) => repo.holds(main, p)) : -1;
    if (at < 0) continue;
    const news = between(repo, run(['merge-base', ...parents]), parents[at]);
    for (const [key, n] of between(repo, parents[at], commit)) if (n < 0 && isWord(key) && isText(key) && news.get(key) > 0) out.set(key, { file: nameOf(key), line: key.split('\0')[1].trim() });
  }
  return [...out.values()].map((x) => `${plain(x.file)} "${plain(x.line)}"`);
}

const plain = (x) => x.replace(/[\x00-\x1f\x7f<>`]+/g, ' ').slice(0, 80);
const inWords = (bare) => `${bare.slice(0, 5).map((x) => `${plain(x.file)} "${x.lacks ? 'lacks ' : ''}${plain(x.line)}"${x.of ? ` of #${x.of}` : ', of no issue'}`).join('; ')}${bare.length > 5 ? `; and ${bare.length - 5} more` : ''}`;

module.exports = { yesOf, between, uncovered, solvedAway, inWords };
