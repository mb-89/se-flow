// The numbers of a repository over time (SPEC R5.e): open and finished issues, lines of code, tests, one point for each day. The page
// takes them from GitHub (src/page/statistics.js): the issues, and from Git the folders at the last commit of each day. Shared: runs in node
// and in the browser. A day is one of UTC.
'use strict';

const def = require('./definition.js');
const { dropped } = require('./card.js');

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

// A folder as GitHub gives it: entries, a Map of its ID -> [{ name, type, oid, lineCount }]. The folders in one that can hold code: [[path, id]].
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
      if (!f.lineCount) out.blank.push(f);
      if (isNewest && hasTests(f.path) && known.tests[keyOf(f.path, f.oid)] == null) out.tests.push(f);
      if (f.lineCount && !hasTests(f.path) && out.some.length < 5 && !out.some.some((x) => x.oid === f.oid)) out.some.push(f);
    }
    for (const [p, id] of foldersIn(path, entries.get(sha))) walk(p, id, isNewest);
  };
  walk('', newest, true);
  for (const top of tops) walk('', top, false);
  return out;
}
// The sums of folders: of(path, id) gives { lines, testLines, tests, big: [lines, path] of its largest file of code }, `tests` only where all its texts were read. o: { known: the sums of folders from before, by
// keyOf, tests: [tests, lines] of each text that was read, by keyOf too, own: Map of the lines of the texts without a lineCount, extra }. kept(top) gives what the next click needs.
function sums(entries, { known, tests, own, extra }) {
  const made = new Map();
  const linesIn = (f) => { const read = tests[keyOf(f.path, f.oid)]; return read ? read[1] : f.lineCount ? Math.max(0, f.lineCount - extra) : own.get(f.oid) || 0; };
  function of(path, sha) {
    const key = keyOf(path, sha);
    if (!made.has(key) && known[key]) made.set(key, known[key]);
    if (!made.has(key)) {
      const sum = [0, 0, 0, [0, '']], larger = (big) => { if (big[0] > sum[3][0]) sum[3] = big; };
      for (const f of filesIn(path, entries.get(sha))) { const test = kindOf(f.path) === 'test'; const lines = linesIn(f); sum[test ? 1 : 0] += lines; if (!test) larger([lines, f.path]); if (hasTests(f.path)) sum[2] += (tests[keyOf(f.path, f.oid)] || [])[0]; }
      for (const [p, id] of foldersIn(path, entries.get(sha))) { const { lines, testLines, tests: n, big } = of(p, id); sum[0] += lines; sum[1] += testLines; sum[2] += n; larger(big); }
      made.set(key, sum);
    }
    const [lines, testLines, n, big] = made.get(key);
    return { lines, testLines, tests: n, big };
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

// ---------- The issues ----------

const stateNamed = (is) => def.states.find(is).labels;
const [DONE, BACKLOG] = [stateNamed((s) => s.closed), stateNamed((s) => s.id === 'backlog')];
const inBacklog = (labels) => labels.some((l) => BACKLOG.includes(l));
// Whether an issue is of the plan: one of the flow, not in the backlog, and no milestone.
const inPlan = (labels) => labels.includes(def.github.card) && !inBacklog(labels) && !labels.includes(def.github.milestone);
// What is kept of an issue: [created, closed or null, whether it is finished]. A finished one has the yes of the person; one that was closed in
// any other way is dropped.
const issueOf = (created, closed, reason, labels) => [Date.parse(created), closed ? Date.parse(closed) : null, !!closed && !dropped(reason) && labels.some((l) => DONE.includes(l))];
// Each day of the plan: { day, open, new, work, finished, dropped }; work: the new ones that were not dropped since. The issues of the first day are
// the stock: it has `open` alone.
function burnDown(issues, today) {
  const all = Object.values(issues).map(([created, closed, done]) => ({ from: dayOf(created), to: closed == null ? null : dayOf(closed), done }));
  if (!all.length) return [];
  const by = new Map(), at = (day) => { if (!by.has(day)) by.set(day, { new: 0, work: 0, finished: 0, dropped: 0 }); return by.get(day); };
  for (const { from, to, done } of all) {
    at(from).new += 1;
    if (to == null || done) at(from).work += 1;
    if (to != null) at(to < from ? from : to)[done ? 'finished' : 'dropped'] += 1;
  }
  let open = 0;
  return daysBetween(all.map((i) => i.from).sort()[0], today).map((day, i) => {
    const it = at(day);
    open += it.new - it.finished - it.dropped;
    return i ? { day, open, ...it } : { day, open };
  });
}

// ---------- When the plan ends ----------

// The chance that nothing is open after 1, 2, ... days, where each coming day is like one of the past ones, each as likely. steps: how
// each past day changed the pile. The same numbers give the same days: no dice.
function ends(open, steps) {
  const most = open * 4 + 200, out = [];          // a pile over `most` never ends
  let now = new Float64Array(most + 1), done = 0;
  now[open] = 1;
  for (let d = 0; d < 366 && done < 0.999; d += 1) {
    const next = new Float64Array(most + 1);
    for (let s = 1; s <= most; s += 1) if (now[s]) for (const x of steps) {
      if (s + x <= 0) done += now[s] / steps.length; else if (s + x <= most) next[s + x] += now[s] / steps.length;
    }
    now = next;
    out.push(done);
  }
  return out;
}
const dayAt = (chances, share) => { const i = chances.findIndex((p) => p >= share - 1e-9); return i < 0 ? null : i + 1; };
// How many days are left: early, where no new issue comes and all goes well; middle, the same without the luck; late, with new issues. null: not there.
function range(open, days) {
  const alone = ends(open, days.map((p) => -p.finished)), late = dayAt(ends(open, days.map((p) => p.work - p.finished)), 0.85);
  return { early: dayAt(alone, 0.15), middle: dayAt(alone, 0.5), late: late > 180 ? null : late };
}

const PACE_DAYS = 14;
// What the burn-down says of the end: { head, small, and with a pace, pace: { work, finished } a day }. burn: up to the day of the click, which is no
// whole day and counts for no pace; nor does the first one. show: how a day is written.
function arrival(burn, show) {
  if (!burn.length) return null;
  const { day: today, open } = burn[burn.length - 1], days = burn.slice(1, -1).slice(-PACE_DAYS), n = days.length;
  const sum = (key) => days.reduce((all, p) => all + p[key], 0), finished = sum('finished'), pace = n < 7 ? null : { work: sum('work') / n, finished: finished / n };
  const says = (head, small = '') => ({ head, small, pace }), date = (k) => show(dayOf(Date.parse(today) + k * 86400000));
  if (!open) return says('Nothing open');
  if (!pace) return says('Too early to tell');
  if (!finished) return says(`Nothing finished in ${n} days`);
  if (finished < 5) return says('Too few finished to tell');
  const { early, middle, late } = range(open, days);
  // In whole issues, so that no rounding decides.
  if ((finished - sum('work')) * 10 < finished) return says('No end at this pace', middle ? `Without new issues: about ${date(middle)}` : '');
  if (late) return says(late > early ? `${date(early)} to ${date(late)}` : date(early));
  return says(early ? `Not before ${date(early)}` : 'No end within a year');
}

// ---------- The check on the main branch ----------

const RUN_MAX = 6 * 60;          // minutes: a longer one hung
// What is kept of a run of GitHub Actions: [id, created, minutes, whether it is red], or null for one that counts for nothing.
function runOf(r) {
  const minutes = (Date.parse(r.updated_at) - Date.parse(r.run_started_at)) / 60000, red = ['failure', 'timed_out'].includes(r.conclusion);
  return r.event === 'push' && r.status === 'completed' && (red || r.conclusion === 'success') && minutes >= 0 && minutes <= RUN_MAX ? [r.id, r.created_at, minutes, red] : null;
}
function median(list) {
  const all = list.slice().sort((a, b) => a - b);
  return (all[(all.length - 1) >> 1] + all[all.length >> 1]) / 2;
}
// The minutes of each day with a green run, the median of them, oldest first: [{ day, minutes }].
function checkDays(runs) {
  const by = new Map();
  for (const [, created, minutes, red] of runs) if (!red) by.set(dayOf(created), (by.get(dayOf(created)) || []).concat(minutes));
  return [...by].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, list]) => ({ day, minutes: median(list) }));
}
// Whether it is time to clean up: the check takes over 10 minutes on two of its days, one after the other, or over 5 for a week; then until a day has 5 or
// less. days: checkDays.
function cleanUp(days) {
  let due = false, since = null, was = 0;
  for (const { day, minutes } of days) {
    if (minutes <= 5) { due = false; since = null; } else {
      since = since || day;
      due = due || (minutes > 10 && was > 10) || Date.parse(day) - Date.parse(since) >= 7 * 86400000;
    }
    was = minutes;
  }
  return due;
}

// ---------- The size ----------

const MB = 1048576;
// A size in words: 84 MB, 1.2 MB, 236 KB.
function sizeText(bytes) {
  const n = bytes >= MB ? bytes / MB : bytes / 1024;
  return `${(n >= 10 || bytes < MB ? Math.max(1, Math.round(n)) : Math.round(n * 10) / 10).toLocaleString()} ${bytes >= MB ? 'MB' : 'KB'}`;
}
// What takes the room in a list of files (GitHub's tree: [{ path, type, size }]): { all: of all files, folders: [[path, bytes]] by the first two levels,
// files: [[path, bytes]] }, the largest five of each. Each file is in one folder; those at the top are in none.
function heaviest(tree) {
  const files = tree.filter((f) => f.type === 'blob'), by = new Map();
  for (const { path, size } of files) { const folder = path.split('/').slice(0, -1).slice(0, 2).join('/'); if (folder) by.set(folder, (by.get(folder) || 0) + size); }
  const five = (list) => list.sort((a, b) => b[1] - a[1]).slice(0, 5);
  return { all: files.reduce((n, f) => n + f.size, 0), folders: five([...by]), files: five(files.map((f) => [f.path, f.size])) };
}

// ---------- The days of a chart ----------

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

module.exports = { EMPTY, kindOf, linesOf, testsOf, dayOf, mainWay, daysOf, spread, hasTests, keyOf, foldersIn, needs, sums, surplus, inPlan, inBacklog, issueOf, burnDown, ends, dayAt, range, arrival, runOf, median, checkDays, cleanUp, sizeText, heaviest, everyDay, sameDays };
