// The last look at a change before it goes into the base (SPEC R5.z). It trusts nothing that the tool noted on the way, and asks two sources alone: git,
// and the answers on the issues. Each line, file and mode that the change adds or takes away must be in the own commits of an issue
// whose newest answer is a yes to exactly the commit that holds them; and what those commits add or take away must be in the change. What fails here
// goes nowhere, and the issue stays blessed.
//
//   yesOf(card)   { head, at }: the commit that the newest answer says yes to, and when, or { why } it says none
//   uncovered(repo, { from, tip, shared, issues, base, more })
//                 the lines of from..tip that no such yes covers: [{ file, line, of }], [] where all are, and the lines that it lacks (`lacks`). shared: the
//                 tip of the shared branch, or ''; issues: [{ number, head, at }]; of: the issue that has it, 0 for none. The hand-in asks the same of a branch, before anybody reads
//                 it (src/node/provisional.js), with base: what holds no work of the issues (else it is from), and more: [[a, b]], changes that
//                 need no yes, as those of the base
//                 `under`: a line of their own that they did not read, for the work of these other issues hides it in the commit.
//   solvedAway(repo, main, from, work)  the lines that the base had got, and that a merge of it on the branch `work` (from `from` on) left out, in words
//   inWords(lines) the same in words
'use strict';
const answers = require('../answers.js');
const bless = require('../template/bless.js');
const merge = require('../merge.js');
const provisional = require('../provisional.js');
const { commitsOf, joinsOf, outOf } = require('./shared.js');

function yesOf(card) {
  const yes = answers.newest(card.comments);
  if (!card.open || !yes || yes.act !== 'bless' || yes.tab !== 'output' || yes.integrator) return { why: 'its newest answer is no yes to its output' };
  if (!answers.heard(yes, card.number)) return { why: 'a session wrote the yes, without the words of the person about it' };
  if (!bless.standsFor(card.body, yes)) return { why: 'its text has changed since the yes' };
  if (provisional.unblessed(card, yes)) return { why: 'the yes leaves its design out' };
  if (yes.design && !bless.standsFor(card.body, answers.records(card.comments).filter((r) => r.tab === 'input' && !r.bad).pop())) return { why: 'its design has changed since the yes' };
  // The tool may have asked for another yes since, with a comment that is no answer: the state says it.
  if (card.state !== 'done') return { why: 'it waits for a yes to its output' };
  const head = merge.blessedHead(card.comments);
  return head ? { head, at: Date.parse(yes.c.created_at) || Infinity } : { why: 'its hand-in names no commit' };
}

// ---------- what a change holds ----------

const DIFF = ['-U0', '--no-renames', '--full-index', '--no-ext-diff', '--no-textconv', '--no-color', '--ignore-submodules=none'];
// No file of the project says how its lines are read: git reads such words from an empty tree.
const PLAINLY = ['-c', 'core.quotePath=false', '--attr-source=4b825dc642cb6eb9a060e54bf8d69288fbee4904'];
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
const patchOf = (repo, args) => repo.run([...PLAINLY, ...args], { whole: true });
const between = (repo, a, b, into) => lines(patchOf(repo, ['diff', ...DIFF, a, b]), into);
const SHOW = ['log', '--no-walk=unsorted', '--remerge-diff', '-p', ...DIFF];

function uncovered(repo, { from, tip, base = from, more = [], shared, issues }) {
  const { run } = repo;
  const heads = issues.map((i) => ({ ...i, head: repo.at(i.head) }));
  const lost = heads.find((i) => !i.head);
  if (lost) return [{ file: '', line: `the commit that the yes to #${lost.number} was for is gone`, of: lost.number }];
  const c = commitsOf(run, base, [...new Set([shared, ...heads.map((i) => i.head)].filter(Boolean))]);
  const line = c.line(shared);
  // `out`: when the tool took it out last.
  const joins = joinsOf(c, line).map((j) => ({ ...j, out: Math.max(0, ...c.all.filter((x) => line.has(x.commit) && outOf(x) === j.number && c.inside(x.commit).has(j.commit)).map((x) => x.at)) }));
  // The commits of a branch that others share are the work of nobody, and a join is its issue's. No words of another commit make it so: a worker may write the same.
  const common = new Set([...line, ...joins.map((j) => j.commit)]);
  const range = (j) => { const before = c.inside(j.onto); return [...c.inside(j.work)].filter((x) => !before.has(x)).concat(j.commit); };
  const texts = new Map();
  const text = (commit, file) => {
    const at = `${commit}:${file}`;
    if (!texts.has(at)) { try { texts.set(at, run(['show', at], { whole: true }).split('\n')); } catch (e) { if (e.fault) throw e; texts.set(at, []); } }
    return texts.get(at);
  };
  const count = (commit, key) => text(commit, nameOf(key)).filter((l) => l === key.split('\0')[1].slice(1)).length;
  // Where the two sides of a merge conflict, git writes a line that both have twice, and takes one of the two for taken away. It is gone where the merge
  // holds it less often than a side did.
  const real = (x, map) => {
    if (x.parents.length === 2) for (const [key, n] of map) if (n < 0 && isText(key)) map.set(key, Math.max(n, Math.min(0, count(x.commit, key) - Math.max(...x.parents.map((p) => count(p, key))))));
    return map;
  };
  // The lines of each of these commits, the newest first: git forgets the parents of a commit that it has shown, and a merge that comes after one of its
  // parents would then be compared with a merge that has no common start.
  const newest = new Map(c.all.map((x, i) => [x.commit, -i]));
  const patches = (commits, files = []) => (commits.length ? patchOf(repo, [...SHOW, '--format=%x1e%H', ...[...commits].sort((a, b) => newest.get(a) - newest.get(b)), ...(files.length ? ['--', ...files.map((f) => `:(literal)${f}`)] : [])]).split(/^\x1e/m).slice(1).map((t) => ({ ...c.by.get(t.slice(0, 40)), map: real(c.by.get(t.slice(0, 40)), lines(t)) })) : []);
  // Those of these commits that change no other file.
  const within = (commits, files) => (commits.length ? run(['-c', 'core.quotePath=false', 'log', '--no-walk=unsorted', '--no-renames', '--name-only', '--format=%x1e%H', ...commits], { whole: true }).split('\x1e').slice(1).map((t) => t.split('\n').filter(Boolean)).filter(([, ...all]) => all.length && all.every((f) => files.has(f))).map(([x]) => x) : []);
  const add = (into, map, sign = 1) => { for (const [key, n] of map) into.set(key, (into.get(key) || 0) + sign * n); };
  // Whether a change holds this one whole. A line that this one takes away may be one that `at` never had.
  const holds = (map, part, at) => {
    const words = [...part].filter(([key, n]) => n && isWord(key) && isText(key)), adds = words.some(([, n]) => n > 0);
    return words.length > 0 && words.every(([key, n]) => ((map.get(key) || 0) * Math.sign(n) >= Math.abs(n)) || (n < 0 && adds && !count(at, key)));
  };

  // By the commit that was read: `own`, what may go in, and `read`, what must; `last`: whether its last own commit with a line adds it (1) or takes it away (-1).
  // `free`: what needs no yes; `since`: the place of its newest join on the shared branch.
  const parts = [];
  const free = new Map();
  // The work of others that these commits hold: whose it is, 0 where it went out.
  const beneath = new Map();
  for (const [a, b] of more) between(repo, a, b, free);
  for (const { number, head, at = Infinity } of heads) {
    const all = c.inside(head);
    // What somebody gave to an issue after the yes was not read as its work.
    const [its, foreign] = [joins.filter((j) => j.number === number && j.named * 1000 <= at), joins.filter((j) => j.number !== number || j.named * 1000 > at)];
    const shut = new Set([...common].filter((x) => all.has(x)).flatMap((x) => [...c.inside(x)]));
    const others = new Set(foreign.flatMap(range));
    for (const j of foreign) for (const x of range(j)) if (all.has(x)) beneath.set(x, j.out ? 0 : j.number);
    const mine = new Set([...all].filter((x) => !others.has(x) && (its.some((j) => j.commit === x) || (!common.has(x) && (!shut.has(x) || its.some((j) => range(j).includes(x)))))));
    // Its branch may hold the commit as well, by a later merge: then those of its own that stand on it did not make it anew.
    const alone = [...mine].filter((x) => c.by.get(x).parents.length < 2);
    const copied = [...others].filter((x) => c.by.get(x).parents.length < 2 && (!all.has(x) || alone.some((y) => !c.inside(y).has(x))));
    // Where the branch holds nothing of others, git says the rest: its commit and the base, and no more.
    if (heads.length === 1 && !copied.length && [...all].every((x) => mine.has(x) || (line.has(x) && c.by.get(x).tool && !others.has(x)))) {
      const m = repo.merge(from, head, 'The base and the branch');
      if (repo.onlyBase(tip, head, from) || (m.commit && repo.tree(m.commit) === repo.tree(tip))) return [];
    }
    const each = patches([...mine]);
    const [own, read, last] = [new Map(), new Map(), new Map()];
    parts.push({ head, own, read, last, mine, since: Math.max(-1, ...its.map((j) => -newest.get(j.commit))) });
    for (const x of each) {
      for (const map of [own, read]) add(map, x.map);
      for (const [key, n] of x.map) if (n && isText(key) && !last.has(key)) last.set(key, Math.sign(n));
    }
    // A rebase or a squash makes the commit of another issue anew, and it stays theirs: it is whole in what was written here before theirs went out. Only a
    // rebase keeps its words and the time of writing. Else both may have written the same: then the change may lack it no more than it may bring it alone.
    const files = new Set([...read.keys()].map(nameOf));
    for (const x of patches(within(copied, files))) {
      // Who wrote it first made it: a later copy by the other issue takes nothing away.
      const may = each.filter((y) => y.written >= x.written && (!all.has(x.commit) || (alone.includes(y.commit) && !c.inside(y.commit).has(x.commit))));
      const whose = foreign.find((y) => c.inside(y.work).has(x.commit) && !c.inside(y.onto).has(x.commit)).number;
      // A rework that stands on it brought it back in.
      const went = Math.max(...foreign.filter((y) => y.number === whose && c.inside(y.work).has(x.commit)).map((y) => y.out || Infinity));
      const before = new Map();
      for (const y of may) if (y.written <= went) add(before, y.map);
      const same = may.some((y) => y.written === x.written && y.message === x.message && holds(y.map, x.map, head));
      if (!same && !holds(before, x.map, head)) continue;
      const theirs = new Map([...x.map].filter(([key, n]) => !may.some((y) => y.written > went && Math.sign(y.map.get(key) || 0) === Math.sign(n))));
      // A copy that it took back later is no word against their line.
      const less = (into) => { for (const [key, n] of theirs) { const had = into.get(key) || 0; if (had * n > 0) into.set(key, Math.abs(n) >= Math.abs(had) ? 0 : had - n); } };
      less(own);
      for (const key of theirs.keys()) last.delete(key);
      if (same) less(read);
    }
  }
  const out = [];
  const say = (key, n, more = {}) => out.push({ key, n, more, file: nameOf(key), line: key.split('\0')[1].trim(), of: 0 });
  // Who may add a line of a file may add the file that holds it.
  const has = new Set([free, ...parts.map((p) => p.own)].flatMap((map) => [...map]).filter(([key, n]) => n > 0 && isText(key)).map(([key]) => nameOf(key)));
  const stands = (key) => heads.some((i) => count(i.head, key));
  // How often they all add a line (`sign` 1) or take it away (-1). What one of them did against that counts only where its commit still shows it so (a line
  // that it took away and got back with a later merge was read there), and where it joined later: of two that say the opposite, the later word stands.
  const shows = (p, key, sign) => (sign > 0) === count(p.head, key) > 0;
  // Where it took the line away and wrote it once more, that is its last word: it adds the line.
  const does = (p, which, key) => p[which].get(key) || (p.last.get(key) > 0 && shows(p, key, 1) ? 1 : 0);
  const sum = (which, key, sign) => {
    const all = parts.map((p) => [p, does(p, which, key)]).filter(([, n]) => n), so = all.filter(([, n]) => n * sign > 0);
    const latest = Math.max(-1, ...so.map(([p]) => p.since));
    return [...so, ...all.filter(([p, n]) => n * sign < 0 && (!isText(key) || (shows(p, key, n) && p.since > latest)))].reduce((x, [, n]) => x + n, 0);
  };
  const takes = new Map();
  const taken = (key) => { const f = nameOf(key); if (!takes.has(f)) takes.set(f, patches([...beneath.keys()], [f])); return takes.get(f).filter((x) => x.map.get(key) < 0).map((x) => beneath.get(x.commit)); };
  const got = between(repo, from, tip);
  for (const [key, n] of got) {
    const mine = (free.get(key) || 0) + sum('own', key, n < 0 ? -1 : 1);
    // A line that only moved, and holds no word, is a brace that the comparison took for another.
    if (!(n > 0 ? n <= mine || (key.endsWith('\0the file itself') && has.has(nameOf(key))) : n < 0 ? n >= mine : free.has(key) || parts.some((p) => p.own.has(key)) || !isWord(key))) say(key, n);
    // A line that they read stands in a commit that they read.
    else if (n > 0 && isText(key) && !stands(key)) say(key, n, { under: [...new Set(taken(key))].filter(Boolean) });
  }
  // What they read and the change lacks: the last of these commits has it so. A line that the base changed as well may stand there already. A hand-in lacks what others brought before.
  // An older branch of another issue may still show what the newest one of its own does not.
  const inIts = (key, sign) => parts.some((p) => does(p, 'read', key) * sign > 0 && shows(p, key, sign));
  const short = [...new Set(parts.flatMap((p) => [...p.read.keys()]))].filter((key) => isText(key) && isWord(key)).flatMap((key) => [1, -1].map((sign) => [key, sum('read', key, sign), sign]))
    .filter(([key, n, sign]) => n * sign > 0 && (got.get(key) || 0) * sign < n * sign && inIts(key, sign) && (sign > 0 ? !count(tip, key) : count(from, key) && count(tip, key) >= count(from, key)));
  if (short.length && base === from) {
    const moved = new Map();
    for (const { head } of heads) for (const b of run(['merge-base', '--all', from, head]).split('\n')) between(repo, b, from, moved);
    for (const [key, n] of short) if (!moved.get(key)) say(key, n, { lacks: true });
  }
  if (out.length) {
    // Whose it is: of another issue, or of a blessed one whose yes was for another state.
    const mine = issues.map((i) => i.number);
    for (const number of new Set([...joins.map((j) => j.number).filter((x) => !mine.includes(x)), ...mine])) {
      const theirs = patches([...new Set(joins.filter((j) => j.number === number).flatMap(range))], [...new Set(out.map((x) => x.file))]);
      for (const x of out) if (!x.of && theirs.some((y) => y.map.has(x.key))) x.of = number;
    }
  }
  // A line of the base that one side of a merge had taken away, and that whoever made the merge kept: git shows it as no change, and the person read it.
  const kept = (key) => parts.some((p) => shows(p, key, 1) && [...p.mine].some((x) => {
    const { parents } = c.by.get(x);
    return parents.length === 2 && count(x, key) && parents.some((y) => !count(y, key) && between(repo, run(['merge-base', ...parents]), y).get(key) < 0);
  }));
  return out.filter((x) => !(x.n > 0 && !x.of && !x.more.under && isText(x.key) && kept(x.key))).map(({ file, line: l, of, n, more: m }) => ({ file, line: `${n < 0 ? '-' : '+'} ${l}`, of, ...m }));
}

function solvedAway(repo, main, from, work) {
  const { run } = repo;
  const out = new Map();
  const c = commitsOf(run, from, [work]);
  for (const commit of c.line(work)) {
    const { parents } = c.by.get(commit);
    const at = parents.length === 2 ? parents.findIndex((p) => repo.holds(main, p)) : -1;
    if (at < 0) continue;
    const news = between(repo, run(['merge-base', ...parents]), parents[at]);
    for (const [key, n] of between(repo, parents[at], commit)) if (n < 0 && isWord(key) && isText(key) && news.get(key) > 0) out.set(key, { file: nameOf(key), line: key.split('\0')[1].trim() });
  }
  return [...out.values()].map((x) => `${plain(x.file)} "${plain(x.line)}"`);
}

const plain = (x) => x.replace(/[\x00-\x1f\x7f<>`]+/g, ' ').slice(0, 80);
const inWords = (bare) => `${bare.slice(0, 5).map((x) => `${plain(x.file)} "${x.lacks ? 'lacks ' : ''}${plain(x.line)}"${x.of ? ` of #${x.of}` : ', of no issue'}`).join('; ')}${bare.length > 5 ? `; and ${bare.length - 5} more` : ''}`;

module.exports = { yesOf, uncovered, solvedAway, inWords };
