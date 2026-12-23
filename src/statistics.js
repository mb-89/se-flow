// The numbers of a repository over time (SPEC R5.e): open and finished issues, lines of code, tests, one point for each day. The page
// takes them from GitHub (src/page/statistics.js): the issues, and from Git the files at the last commit of each day. Shared: runs in node
// and in the browser. A day is one of UTC.
//
// A text never changes under its ID, so each is counted once: { <id>: [lines, tests] }, null for a part that nobody asked for.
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
// What counts of an entry of a tree: 'code', 'test' or ''.
function countOf(f) {
  const kind = f.type === 'blob' && f.sha !== EMPTY && kindOf(f.path);
  return kind === 'test' && !beginOf(f.path) ? '' : kind || '';
}
// What the files of a tree (GitHub's list, each with its path, type and sha) still need: { lines: [files], tests: [files] }, each text once.
function needs(tree, counts) {
  const out = { lines: new Map(), tests: new Map() };
  for (const f of tree) {
    const kind = countOf(f);
    if (kind && (counts[f.sha] || [null, null])[kind === 'code' ? 0 : 1] == null) out[kind === 'code' ? 'lines' : 'tests'].set(f.sha, f);
  }
  return { lines: [...out.lines.values()], tests: [...out.tests.values()] };
}
// The numbers of a tree whose texts are all counted.
function sumOf(tree, counts) {
  const sum = { lines: 0, tests: 0 };
  for (const f of tree) {
    const kind = countOf(f);
    if (kind === 'code') sum.lines += counts[f.sha][0]; else if (kind) sum.tests += counts[f.sha][1];
  }
  return sum;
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

module.exports = { EMPTY, kindOf, linesOf, testsOf, dayOf, mainWay, daysOf, spread, needs, sumOf, surplus, issueOf, burnDown, everyDay, sameDays };
