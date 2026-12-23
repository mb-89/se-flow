// The numbers of a repository over time (SPEC R5.e): open and finished issues, lines of code, tests, one point for each day. They come
// from what GitHub's REST API tells of the commits of the main branch and of the issues. Shared: runs in node and in the browser.
//
// Lines and tests: the diff between the last commits of two days (compare, as `application/vnd.github.diff`) is whole, however many files
// it holds; the same answer as JSON ends at 300 files, and says 0 for the lines of the big ones. So the files of a day are those of the
// day before with this diff: each file with its lines and its tests, as a count in a clone has them.
'use strict';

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

// The day of a time, where the reader is: 2026-12-23.
function dayOf(time) {
  const d = new Date(time);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}
// The end of a day in ms.
const endOf = (day) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d + 1).getTime(); };
// Each day from one to the other.
function daysBetween(from, to) {
  const out = [];
  for (let d = from; d <= to; d = dayOf(endOf(d))) out.push(d);
  return out;
}

// The way of the main branch back from its newest commit: the first parent of each, for the others are the commits of a branch that was
// merged. commits: as GitHub lists them, newest first. until: the commit that ends the way. { way: newest first, whole: whether it ended }.
function mainWay(commits, until) {
  const by = new Map(commits.map((c) => [c.sha, c]));
  const way = [];
  let sha = commits.length ? commits[0].sha : null;
  for (; sha && sha !== until && by.has(sha); sha = ((by.get(sha).parents || [])[0] || {}).sha) way.push(by.get(sha));
  return { way, whole: !sha || sha === until, met: !!until && sha === until };
}
// The state at the end of each day: [{ day, sha }], oldest first. A clock that ran ahead on an older commit moves no day back.
function daysOf(way) {
  const out = [];
  let last = Infinity;
  for (const c of way) {
    last = Math.min(last, Date.parse(c.commit.committer.date));
    const day = dayOf(last);
    if (!out.length || out[0].day !== day) out.unshift({ day, sha: c.sha });
  }
  return out;
}
// At most `max` of them, evenly spread, and always the last one.
const spread = (list, max) => (list.length <= max ? list : Array.from({ length: max }, (_, i) => list[Math.round((i + 1) * list.length / max) - 1]));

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
// The lines of code and the tests of these files.
function sumOf(files) {
  const all = Object.entries(files), sum = (list, n) => list.reduce((x, [, f]) => x + f[n], 0);
  return { lines: sum(all.filter(([path]) => kindOf(path) === 'code'), 0), tests: sum(all, 1) };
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
// A point for each day up to today: a day with no commit has the numbers of the day before.
function everyDay(points, today) {
  if (!points.length) return [];
  const by = new Map(points.map((p) => [p.day, p]));
  let last = null;
  return daysBetween(points[0].day, today > points[points.length - 1].day ? today : points[points.length - 1].day).map((day) => { last = by.get(day) || last; return { ...last, day }; });
}

// Both lists from the first day of either: a day before the first number of one has none there. An empty one stays empty.
function sameDays(...lists) {
  const from = lists.filter((l) => l.length).map((l) => l[0].day).sort()[0];
  return lists.map((l) => (l.length ? daysBetween(from, l[0].day).slice(0, -1).map((day) => ({ day })).concat(l) : l));
}

module.exports = { sameDays, kindOf, dayOf, mainWay, daysOf, spread, changesOf, apply, sumOf, issueOf, burnDown, everyDay };
