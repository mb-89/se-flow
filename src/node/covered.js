// The last look at a change before it goes into the base (SPEC R5.z). It trusts nothing that the tool noted on the way, and asks two sources alone: git,
// and the answers on the issues. Each line, file and mode that the change adds or takes away must be in the own commits of an issue
// whose newest answer is a yes to exactly the commit that holds them. What fails here goes nowhere, and the issue stays blessed.
//
//   yesOf(card)   { head }: the commit that the newest answer says yes to, or { why } it says none
//   uncovered(repo, { from, tip, shared, issues, base, more })
//                 the lines of from..tip that no such yes covers: [{ file, line, of }], [] where all are. shared: the tip of the shared branch, or '';
//                 issues: [{ number, head }]; of: the issue that has it, 0 for none. The hand-in asks the same of a branch, before anybody reads
//                 it (src/node/provisional.js), with base: what holds no work of the issues (else it is from), and more: [[a, b]], changes that
//                 need no yes, as those of the base
//   inWords(lines) the same in words
'use strict';
const answers = require('../answers.js');
const bless = require('../template/bless.js');
const merge = require('../merge.js');
const provisional = require('../provisional.js');
const { commitsOf, joinsOf, ENDS } = require('./shared.js');

function yesOf(card) {
  const yes = answers.newest(card.comments);
  if (!card.open || !yes || yes.act !== 'bless' || yes.tab !== 'output' || yes.integrator) return { why: 'its newest answer is no yes to its output' };
  if (!bless.standsFor(card.body, yes)) return { why: 'its text has changed since the yes' };
  if (provisional.unblessed(card, yes)) return { why: 'the yes leaves its design out' };
  if (yes.design && !bless.standsFor(card.body, answers.records(card.comments).filter((r) => r.tab === 'input' && !r.bad).pop())) return { why: 'its design has changed since the yes' };
  const head = merge.blessedHead(card.comments);
  return head ? { head } : { why: 'its hand-in names no commit' };
}

// ---------- what a change holds ----------

const DIFF = ['-U0', '--no-renames', '--full-index', '--no-ext-diff', '--no-textconv', '--no-color'];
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
    else if (mode) add(mode[2] ? 'the file itself' : `the mode ${mode[3]}`, mode[1] === 'new' ? 1 : -1);
    else if (l.startsWith('index ')) index = l.slice(6).split(' ')[0].split('..');
    else if (l.startsWith('Binary files ')) index.forEach((b, i) => { if (/[1-9a-f]/.test(b)) add(`the content ${b.slice(0, 7)}`, i ? 1 : -1); });
  }
  return into;
}
const nameOf = (key) => { const f = key.split('\0')[0]; return f.slice(0, (f.length - 1) / 2).replace(/^"?a\//, '').replace(/"$/, ''); };

function uncovered(repo, { from, tip, base = from, more = [], shared, issues }) {
  const { run } = repo;
  const diff = (args) => run(args, { whole: true });
  const heads = issues.map((i) => ({ ...i, head: repo.at(i.head) }));
  const lost = heads.find((i) => !i.head);
  if (lost) return [{ file: '', line: `the commit that the yes to #${lost.number} was for is gone`, of: lost.number }];
  const tos = [...new Set([shared, ...heads.map((i) => i.head)].filter(Boolean))];
  const c = commitsOf(run, base, tos);
  const { joins } = joinsOf(c, tos);
  const { line } = joinsOf(c, shared ? [shared] : []);
  // The commits of a branch that others share are the work of nobody, and a join is its issue's.
  const common = new Set([...line, ...joins.map((j) => j.commit), ...c.all.filter((x) => /^Take in /.test(x.message) || ENDS.some((re) => re.test(x.message))).map((x) => x.commit)]);
  const range = (j) => { const before = c.inside(j.onto); return [...c.inside(j.work)].filter((x) => !before.has(x)).concat(j.commit); };
  const patch = (commits, into) => (commits.length ? lines(diff(['log', '--no-walk=unsorted', '--remerge-diff', '-p', ...DIFF, '--format=', ...commits]), into) : into);

  const own = new Map();
  for (const [a, b] of more) lines(diff(['diff', ...DIFF, a, b]), own);
  for (const { number, head } of heads) {
    const all = c.inside(head);
    const its = joins.filter((j) => j.number === number);
    const shut = new Set([...common].filter((x) => all.has(x)).flatMap((x) => [...c.inside(x)]));
    const others = new Set(joins.filter((j) => j.number !== number).flatMap(range));
    const mine = [...all].filter((x) => !others.has(x) && (its.some((j) => j.commit === x) || (!common.has(x) && (!shut.has(x) || its.some((j) => range(j).includes(x))))));
    // Where the branch holds nothing else, git says the rest: its commit and the base, and no more.
    if (heads.length === 1 && mine.length === all.size) {
      const m = repo.merge(from, head, 'The base and the branch');
      if (repo.onlyBase(tip, head, from) || (m.commit && repo.tree(m.commit) === repo.tree(tip))) return [];
    }
    patch(mine, own);
  }
  const out = [];
  // Who may add a line of a file may add the file that holds it.
  const has = new Set([...own].filter(([key, n]) => n > 0 && key.split('\0')[1].startsWith(' ')).map(([key]) => nameOf(key)));
  for (const [key, n] of lines(diff(['diff', ...DIFF, from, tip]))) {
    const mine = own.get(key) || 0;
    // A line that only moved, and holds no word, is a brace that the comparison took for another.
    const fine = n > 0 ? n <= mine || (key.endsWith('\0the file itself') && has.has(nameOf(key))) : n < 0 ? n >= mine : own.has(key) || !/\w/.test(key.split('\0')[1]);
    if (!fine) out.push({ key, n, file: nameOf(key), line: key.split('\0')[1].trim(), of: 0 });
  }
  if (out.length) {
    // Whose it is: of another issue, or of a blessed one whose yes was for another state.
    const mine = issues.map((i) => i.number);
    for (const number of new Set([...joins.map((j) => j.number).filter((x) => !mine.includes(x)), ...mine])) {
      const theirs = patch([...new Set(joins.filter((j) => j.number === number).flatMap(range))], new Map());
      for (const x of out) if (!x.of && theirs.has(x.key)) x.of = number;
    }
  }
  return out.map(({ file, line: l, of, n }) => ({ file, line: `${n < 0 ? '-' : '+'} ${l}`, of }));
}

const plain = (x) => x.replace(/[\x00-\x1f\x7f<>`]+/g, ' ').slice(0, 80);
const inWords = (bare) => `${bare.slice(0, 5).map((x) => `${plain(x.file)} "${plain(x.line)}"${x.of ? ` of #${x.of}` : ', of no issue'}`).join('; ')}${bare.length > 5 ? `; and ${bare.length - 5} more` : ''}`;

module.exports = { yesOf, uncovered, inWords };
