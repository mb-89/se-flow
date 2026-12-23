// The numbers of a repository over time (SPEC R5.e): open and finished issues, lines of code, tests, one point for each day. Shared: runs
// in node and in the browser.
//
// The issues come from GitHub. Lines and tests come from Git: the command `statistics` counts them from a clone, the diff of one day after
// the other, into one file on a branch of its own (src/node/statistics.js), and the page reads this file. What came after it the page
// takes from GitHub's comparison, where that is whole. So both count the same way: the files of a day are those of the day before with a diff.
// A day is one of UTC, in each place the same.
'use strict';

const BRANCH = 'flow/statistics', FILE = 'statistics.json';
// Counts of another version do not go on: a new way to count begins anew.
const VERSION = 1;

const LANGUAGE = /\.(go|[cm]?js|jsx|[cm]?ts|tsx|vue|svelte|py|rb|php|pl|lua|r|jl|ex|exs|erl|hs|ml|clj|scala|kt|kts|java|cs|fs|swift|dart|rs|zig|c|h|cc|cpp|hpp|m|mm|s|asm|sh|bash|ps1|cmd|bat|sql|css|scss|less|cue|proto|tf)$/i;
// What a tool wrote or somebody else did; and what tests only read. HTML is left out as a language: pages are texts, or are built.
const NOT_OURS = /(^|\/)(vendor|node_modules|third_party|dist|build|out|testdata|fixtures|__snapshots__)\/|[._-](gen|generated|min|pb)\.\w+$/i;
const TEST = /(^|\/)(tests?|__tests__|spec)\/|_test\.\w+$|\.(test|spec)\.\w+$|(^|\/)test_[^/]*\.py$/i;
// The line that begins a test, by the language of its file.
const BEGINS = [[/\.go$/i, /^func (?:Test|Fuzz)\w*\(/], [/\.([cm]?[jt]sx?|vue|svelte)$/i, /^\s*(?:test|it)(?:\.\w+)*\(/], [/\.py$/i, /^\s*(?:async )?def test_?\w*\(/], [/\.rs$/i, /^\s*#\[(?:\w+::)*test\b/],
  [/\.(java|kts?|scala)$/i, /^\s*@(?:Test|ParameterizedTest)\b/], [/\.(cs|fs)$/i, /^\s*\[<?(?:Fact|Theory|Test|TestMethod|TestCase)\b/], [/\.(rb|exs?)$/i, /^\s*(?:it|test)[ (]/], [/\.(php|swift)$/i, /^\s*(?:\w+ )*func(?:tion)? test\w*\(/i]];

// 'code', 'test' or null for the path of a file.
const kindOf = (path) => (!LANGUAGE.test(path) || NOT_OURS.test(path) ? null : TEST.test(path) ? 'test' : 'code');
const beginOf = (path) => (kindOf(path) === 'test' ? (BEGINS.find(([file]) => file.test(path)) || [])[1] : null) || null;

// The day of a time: 2026-12-23.
const dayOf = (time) => new Date(time).toISOString().slice(0, 10);
// The end of a day in ms.
const endOf = (day) => Date.parse(day) + 86400000;
// Each day from one to the other.
function daysBetween(from, to) {
  const out = [];
  for (let d = from; d <= to; d = dayOf(endOf(d))) out.push(d);
  return out;
}

// The state at the end of each day: [{ day, sha }], oldest first. way: the commits of the main branch along their first parents, newest
// first, as { sha, date }; the others are those of a branch that was merged. A clock that ran ahead on an older commit moves no day back,
// and one that says a day before `floor` (else the day of the oldest commit) says nothing.
function daysOf(way, floor = way.length ? dayOf(way[way.length - 1].date) : '') {
  const out = [];
  let day = '';
  for (const c of way) {
    const its = dayOf(c.date);
    if (its >= floor && (!day || its < day)) day = its;
    // The newest state is that of the newest commit, whatever its clock says.
    if (day && (!out.length || out[0].day !== day)) out.unshift({ day, sha: out.length ? c.sha : way[0].sha });
  }
  return out.length || !way.length ? out : [{ day: floor, sha: way[0].sha }];
}

// Git writes a path with other signs than ASCII in quotes, its bytes as \ooo.
function pathOf(text) {
  if (!text.startsWith('"')) return text.replace(/\t$/, '');
  const bytes = [];
  text.slice(1, text.lastIndexOf('"')).replace(/\\([0-7]{3})|\\(.)|([^\\])/g, (m, octal, sign, plain) => { bytes.push(octal ? parseInt(octal, 8) : (sign ? { n: '\n', t: '\t' }[sign] || sign : plain).charCodeAt(0)); });
  return new TextDecoder().decode(new Uint8Array(bytes));
}
// What a diff changes: { from, to, copied, lines, tests } for each file, from and to null where there is none. A line of a text may look
// like a head of the diff, so the numbers of each hunk say where its lines end.
function changesOf(diff) {
  const out = [];
  let from = null, to = null, lines = 0, tests = 0, begins = [null, null], copied = false, open = false;
  const close = () => {
    if (open) out.push({ from, to, copied, lines, tests });
  };
  let oldLeft = 0, newLeft = 0;
  for (let at = 0; at < diff.length;) {
    let end = diff.indexOf('\n', at);
    if (end < 0) end = diff.length;
    const sign = diff[at];
    if (oldLeft > 0 || newLeft > 0) {
      if (sign === '+' || sign === '-') {
        const by = sign === '+' ? 1 : -1, begin = begins[by > 0 ? 1 : 0];
        lines += by;
        if (by > 0) newLeft -= 1; else oldLeft -= 1;
        if (begin && begin.test(diff.slice(at + 1, end))) tests += by;
      } else if (sign !== '\\') { oldLeft -= 1; newLeft -= 1; }
    } else {
      const line = diff.slice(at, end);
      const hunk = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line);
      if (hunk) [oldLeft, newLeft] = [hunk[1], hunk[2]].map((n) => (n === undefined ? 1 : Number(n)));
      else if (line.startsWith('diff --git ')) { close(); [from, to, lines, tests, begins, copied, open] = [null, null, 0, 0, [null, null], false, false]; }
      else {
        const head = /^(---|\+\+\+|rename from|rename to|copy from|copy to) (.*)$/.exec(line);
        if (head) {
          const [, what, text] = head, side = what === '---' || what.endsWith('from') ? 'from' : 'to';
          let path = pathOf(text);
          if (what === '---' || what === '+++') path = path === '/dev/null' ? null : path.slice(2);
          if (side === 'from') { from = path; begins[0] = path && beginOf(path); } else { to = path; begins[1] = path && beginOf(path); }
          if (what.startsWith('copy')) copied = true;
          open = true;
        }
      }
    }
    at = end + 1;
  }
  close();
  return out;
}
// The files after the changes: { path: [lines, tests] }. before: the same before them.
function apply(before, changes) {
  const files = new Map(Object.entries(before));
  for (const c of changes) if (c.from && !c.copied) files.delete(c.from);
  for (const { from, to, lines, tests } of changes) {
    const [was, had] = (from && before[from]) || [0, 0];
    // A file that changes its name may become another kind: its tests count only where the new name is one of tests.
    if (to) files.set(to, [was + lines, beginOf(to) ? had + tests : 0]);
  }
  return Object.fromEntries(files);
}
// The same from GitHub's comparison as JSON (its `files`), or null where that is not whole: it ends at 300 files, and has no lines for
// big ones.
const EMPTY = 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391';
function changesIn(files) {
  if (files.length >= 300) return null;
  const out = [];
  for (const f of files) {
    const to = f.status === 'removed' ? null : f.filename, from = f.status === 'added' ? null : f.previous_filename || f.filename;
    const counts = [from, to].some((p) => p && kindOf(p));
    if (counts && !f.changes && f.sha !== EMPTY && !['renamed', 'copied'].includes(f.status)) return null;
    let tests = 0;
    if ([from, to].some((p) => p && beginOf(p)) && f.changes) {
      const [read] = f.patch ? changesOf(`diff --git \n${from ? `rename from ${from}\n` : ''}${to ? `rename to ${to}\n` : ''}${f.patch}\n`) : [];
      if (!read || read.lines !== f.additions - f.deletions) return null;
      tests = read.tests;
    }
    out.push({ from, to, copied: f.status === 'copied', lines: f.additions - f.deletions, tests });
  }
  return out;
}
// The lines of code and the tests of these files.
function sumOf(files) {
  const all = Object.entries(files), sum = (list, n) => list.reduce((x, [, f]) => x + f[n], 0);
  return { lines: sum(all.filter(([path]) => kindOf(path) === 'code'), 0), tests: sum(all, 1) };
}

// The file of the counts: { points: [{ day, lines, tests }], last: the commit it ends at, files: those of that commit }. A row and a
// file have a line each, so that Git keeps little of each new version.
const rows = (list) => (list.length ? `\n${list.join(',\n')}\n` : '');
const write = ({ points, last, files }) => `{"version":${VERSION},"last":${JSON.stringify(last)},"points":[${rows(points.map((p) => JSON.stringify([p.day, p.lines, p.tests])))}],"files":{${rows(Object.keys(files).filter((f) => files[f][0] || files[f][1]).sort().map((f) => `${JSON.stringify(f)}:${JSON.stringify(files[f])}`))}}}\n`;
// What such a text holds; null for one of an older version. It throws where a newer tool wrote it (`newer`), and where it cannot be read.
function read(text) {
  let x = null;
  try { x = JSON.parse(text); } catch (e) { /* said below */ }
  if (x && x.version > VERSION) throw Object.assign(new Error(`a newer se-flow wrote ${FILE} on ${BRANCH}`), { newer: true });
  if (!x || !x.version || !x.last || !x.files || !Array.isArray(x.points)) throw new Error(`${FILE} on ${BRANCH} cannot be read`);
  return x.version !== VERSION ? null : { last: x.last, files: x.files, points: x.points.map(([day, lines, tests]) => ({ day, lines, tests })) };
}

// What is kept of an issue: [created, closed or null, whether it is finished]. One that was dropped is neither open nor finished.
const issueOf = (i) => [Date.parse(i.created_at), i.closed_at ? Date.parse(i.closed_at) : null, i.state === 'closed' && !['not_planned', 'duplicate'].includes(i.state_reason)];
// The open and the finished ones at the end of each day.
function burnDown(issues, today) {
  const all = Object.values(issues);
  if (!all.length) return [];
  return daysBetween(dayOf(Math.min(...all.map(([created]) => created))), today).map((day) => {
    const end = endOf(day), there = all.filter(([created]) => created < end), shut = there.filter(([, closed]) => closed != null && closed < end);
    return { day, open: there.length - shut.length, finished: shut.filter(([, , done]) => done).length };
  });
}
// A point for each day: one with no commit has the numbers of the day before, up to the last point, and up to `today` where nothing came
// after it. head: the point of now, where commits came after the last one; what the days between them had is not known.
function everyDay(points, head, today) {
  if (!points.length) return [];
  const by = new Map(points.map((p) => [p.day, p])), end = points[points.length - 1].day;
  let last = null;
  const out = daysBetween(points[0].day, today && !head && today > end ? today : end).map((day) => { last = by.get(day) || last; return { ...last, day }; });
  if (!head) return out;
  if (head.day <= end) return [...out.slice(0, -1), { ...head, day: end }];
  return [...out, ...daysBetween(end, head.day).slice(1, -1).map((day) => ({ day })), head];
}
// The lists with the same days, from the first to the last one of all: a day that a list does not have has no number there. An empty one
// stays empty.
function sameDays(...lists) {
  const there = lists.filter((l) => l.length);
  if (!there.length) return lists;
  const from = there.map((l) => l[0].day).sort()[0], to = there.map((l) => l[l.length - 1].day).sort().pop();
  return lists.map((l) => { const by = new Map(l.map((p) => [p.day, p])); return l.length ? daysBetween(from, to).map((day) => by.get(day) || { day }) : l; });
}

module.exports = { BRANCH, FILE, sameDays, kindOf, dayOf, daysOf, changesOf, changesIn, apply, sumOf, write, read, issueOf, burnDown, everyDay };
