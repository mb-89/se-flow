// The numbers of a repository over time (SPEC R5.e): open and finished issues, lines of code, tests, one point for each day. The page
// takes them from GitHub (src/page/statistics.js): the issues, and from Git the folders at the last commit of each day. Shared: runs in node
// and in the browser. A day is one of UTC.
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

// The day of a time: 2026-12-23.
const dayOf = (time) => new Date(time).toISOString().slice(0, 10);
// The lines of a text; a last one without an end is one too. And the tests in it, by the language of its file.
const linesOf = (text) => (text ? text.split('\n').length - (text.endsWith('\n') ? 1 : 0) : 0);
const beginOf = (path) => (BEGINS.find(([file]) => file.test(path)) || [])[1];
function testsOf(path, text) {
  const begin = beginOf(path);
  return begin ? text.split('\n').filter((l) => begin.test(l)).length : 0;
}

// The end of a day in ms.
const endOf = (day) => Date.parse(day) + 86400000;
// Each day from one to the other.
function daysBetween(from, to) {
  const out = [];
  for (let d = from; d <= to; d = dayOf(endOf(d))) out.push(d);
  return out;
}

// The way of the main branch back from its newest commit along the first parents: the others are the commits of a branch that was merged.
// commits: [{ sha, date, parent }], newest first; until: the commit that ends it. { way, met: whether it ended there, whole: whether it ended }.
function mainWay(commits, until) {
  const by = new Map(commits.map((c) => [c.sha, c]));
  const way = [];
  let sha = commits.length ? commits[0].sha : null;
  for (; sha && sha !== until && by.has(sha); sha = by.get(sha).parent) way.push(by.get(sha));
  return { way, met: !!until && sha === until, whole: !sha };
}
// The state at the end of each day: [{ day, sha }], oldest first. A clock that ran ahead on an older commit moves no day back,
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

// At most `max` of them, evenly spread, and always the last one.
const spread = (list, max) => (list.length <= max ? list : Array.from({ length: max }, (_, i) => list[Math.round((i + 1) * list.length / max) - 1]));

// The empty text has no line, whoever counts.
const EMPTY = 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391';
// Whether a text of this file is read for the number of its tests.
const hasTests = (path) => kindOf(path) === 'test' && !!beginOf(path);
const under = (path, name) => (path ? `${path}/${name}` : name);
// What a folder or a text counts hangs on its content and its place.
const keyOf = (path, sha) => `${sha} ${path}`;

// A folder as GitHub gives it: entries, a Map of its ID -> [{ name, type, oid, size, lineCount }]. The folders in one that can hold code: [[path, id]].
const foldersIn = (path, list) => list.filter((e) => e.type === 'tree' && kindOf(under(path, e.name) + '/a.js')).map((e) => [under(path, e.name), e.oid]);
const filesIn = (path, list) => list.filter((e) => e.type === 'blob' && e.oid !== EMPTY && kindOf(under(path, e.name))).map((e) => ({ ...e, path: under(path, e.name) }));
// The texts to read, for the folders at the top of the days: { tests: those of the newest day that known.tests does not have, blank: files
// that hold something and have no number of lines, some: five others, of the newest day where it has them }.
function needs(tops, newest, entries, known) {
  const out = { tests: [], blank: [], some: [] }, seen = new Set();
  const walk = (path, sha, isNewest) => {
    const key = keyOf(path, sha);
    if (known.folders[key] || seen.has(key)) return;
    seen.add(key);
    for (const f of filesIn(path, entries.get(sha))) {
      if (!f.lineCount && f.size !== 0) out.blank.push(f);
      if (isNewest && hasTests(f.path) && known.tests[keyOf(f.path, f.oid)] == null) out.tests.push(f);
      if (f.lineCount && !hasTests(f.path) && out.some.length < 5 && !out.some.some((x) => x.oid === f.oid)) out.some.push(f);
    }
    for (const [p, id] of foldersIn(path, entries.get(sha))) walk(p, id, isNewest);
  };
  walk('', newest, true);
  for (const top of tops) walk('', top, false);
  return out;
}
// The sums of folders: of(path, id) gives { lines, testLines, tests }, `tests` only where all its texts were read. o: { known: the sums of folders from before, by
// keyOf, tests: [tests, lines] of each text that was read, by keyOf too, own: Map of the lines of the texts without a lineCount, extra }. kept(top) gives what the next click needs.
function sums(entries, { known, tests, own, extra }) {
  const made = new Map();
  const linesIn = (f) => { const read = tests[keyOf(f.path, f.oid)]; return read ? read[1] : f.lineCount ? Math.max(0, f.lineCount - extra) : own.get(f.oid) || 0; };
  function of(path, sha) {
    const key = keyOf(path, sha);
    if (!made.has(key) && known[key]) made.set(key, known[key]);
    if (!made.has(key)) {
      const sum = [0, 0, 0];
      for (const f of filesIn(path, entries.get(sha))) { const test = kindOf(f.path) === 'test'; sum[test ? 1 : 0] += linesIn(f); if (hasTests(f.path)) sum[2] += (tests[keyOf(f.path, f.oid)] || [])[0]; }
      for (const [p, id] of foldersIn(path, entries.get(sha))) { const { lines, testLines, tests: n } = of(p, id); sum[0] += lines; sum[1] += testLines; sum[2] += n; }
      made.set(key, sum);
    }
    const [lines, testLines, n] = made.get(key);
    return { lines, testLines, tests: n };
  }
  function kept(top) {
    const out = { folders: {}, tests: {} };
    // What stood below a folder that is as it was stands there still.
    const same = (from, to, path) => { for (const [key, v] of Object.entries(from)) if (key.startsWith(path && path + '/', key.indexOf(' ') + 1)) to[key] = v; };
    const walk = (path, sha) => {
      const key = keyOf(path, sha);
      of(path, sha);
      out.folders[key] = made.get(key);
      const list = entries.get(sha);
      if (!list) { same(known, out.folders, path); same(tests, out.tests, path); return; }
      for (const f of filesIn(path, list)) if (hasTests(f.path)) out.tests[keyOf(f.path, f.oid)] = tests[keyOf(f.path, f.oid)];
      for (const [p, id] of foldersIn(path, list)) walk(p, id);
    };
    walk('', top);
    return out;
  }
  return { of, kept };
}
// GitHub's lineCount may count one more line in a text that ends with a line end. How much, most of the texts that were read tell: seen:
// [[lineCount, text]]. null where none tells it; it throws where most tell anything else, for then the count means something else.
function surplus(seen) {
  const by = new Map();
  for (const [count, text] of seen) if (text.endsWith('\n')) by.set(count - linesOf(text), (by.get(count - linesOf(text)) || 0) + 1);
  if (!by.size) return null;
  const [most] = [...by].sort((a, b) => b[1] - a[1])[0];
  if (most !== 0 && most !== 1) throw new Error(`GitHub counts lines in another way (${most} more than there are)`);
  return most;
}

// What is kept of an issue: [created, closed or null, whether it is finished]. One that was dropped is neither open nor finished.
const issueOf = (created, closed, reason) => [Date.parse(created), closed ? Date.parse(closed) : null, !!closed && !/^(not_planned|duplicate)$/i.test(reason || '')];
// The open and the finished ones at the end of each day.
function burnDown(issues, today) {
  const all = Object.values(issues);
  if (!all.length) return [];
  return daysBetween(dayOf(Math.min(...all.map(([created]) => created))), today).map((day) => {
    const end = endOf(day), there = all.filter(([created]) => created < end), shut = there.filter(([, closed]) => closed != null && closed < end);
    return { day, open: there.length - shut.length, finished: shut.filter(([, , done]) => done).length };
  });
}
// A point for each day: one with no commit has the numbers of the day before, up to `today`, or up to the last point without it.
function everyDay(points, today) {
  if (!points.length) return [];
  const by = new Map(points.map((p) => [p.day, p])), end = points[points.length - 1].day;
  let last = null;
  return daysBetween(points[0].day, today && today > end ? today : end).map((day) => { last = by.get(day) || last; return { ...last, day }; });
}
// The lists with the same days, from the first to the last one of all: a day that a list does not have has no number there. An empty one
// stays empty.
function sameDays(...lists) {
  const there = lists.filter((l) => l.length);
  if (!there.length) return lists;
  const from = there.map((l) => l[0].day).sort()[0], to = there.map((l) => l[l.length - 1].day).sort().pop();
  return lists.map((l) => { const by = new Map(l.map((p) => [p.day, p])); return l.length ? daysBetween(from, to).map((day) => by.get(day) || { day }) : l; });
}

module.exports = { EMPTY, kindOf, linesOf, testsOf, dayOf, mainWay, daysOf, spread, hasTests, keyOf, foldersIn, needs, sums, surplus, issueOf, burnDown, everyDay, sameDays };
