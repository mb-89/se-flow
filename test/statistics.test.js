// The numbers of the tab Statistics (SPEC R5.e): what counts as code and as a test, the way of the main branch, and what of the folders
// is still to be read.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const N = require('../src/statistics.js');
const { ticks } = require('../src/page/chart.js');

const at = (day, hour) => new Date(Date.UTC(2026, 11, day, hour)).toISOString();

test('R5.e: code is what people write to run: no document, no page, no generated or foreign file, and tests apart', () => {
  for (const p of ['src/a.js', 'se/main.go', 'a.cue', 'tools/x.PY', 'build.js']) assert.strictEqual(N.kindOf(p), 'code', p);
  for (const p of ['test/a.js', 'se/a_test.go', 'web/a.test.tsx', 'test_x.py']) assert.strictEqual(N.kindOf(p), 'test', p);
  for (const p of ['README.md', 'flow.json', 'book.html', '.flow/flow.html', 'src/vendor/a.js', 'se/ids_gen.go', 'a.min.js', 'test/fixtures/a.js', 'se/testdata/a.go', 'Makefile']) assert.strictEqual(N.kindOf(p), null, p);
});

test('R5.e: a last line without an end is a line, and a test is a line that begins one in the language of its file', () => {
  assert.deepStrictEqual(['', 'a', 'a\n', 'a\n\n', 'a\nb'].map(N.linesOf), [0, 1, 1, 2, 2]);
  assert.strictEqual(N.testsOf('a_test.go', 'func TestA(t *testing.T) {\n\tt.Run("x", f)\n}\nfunc helper() {}\nfunc FuzzB(f *testing.F) {'), 2);
  assert.strictEqual(N.testsOf('a.test.js', "test('one', f);\n  it.skip('two', f);\nconst test = 1;\n"), 2);
  assert.strictEqual(N.testsOf('test_a.py', 'def test_a():\n    pass\n    async def test_b(self):\ndef other():'), 2);
  assert.strictEqual(N.testsOf('test/a.sh', 'test 1'), 0);
});

const commit = (sha, date, parent) => ({ sha, date, parent });
test('R5.e: the state of a day is the last commit of the main branch, never one of a branch that came in later', () => {
  // d merges the branch commit x, which is newer than the last commit of main on the 2nd.
  const list = [commit('d', at(3, 9), 'c'), commit('x', at(2, 23), 'b'), commit('c', at(2, 10), 'b'), commit('b', at(1, 12), 'a'), commit('a', at(1, 8))];
  const w = N.mainWay(list);
  assert.deepStrictEqual([w.way.map((c) => c.sha).join(''), w.whole, w.met], ['dcba', true, false]);
  assert.deepStrictEqual(N.daysOf(w.way), [{ day: '2026-12-01', sha: 'b' }, { day: '2026-12-02', sha: 'c' }, { day: '2026-12-03', sha: 'd' }]);
  assert.deepStrictEqual([N.mainWay(list, 'b').way.length, N.mainWay(list, 'b').met], [2, true], 'back to the last known one');
  assert.deepStrictEqual([N.mainWay(list, 'd').way.length, N.mainWay(list, 'd').met], [0, true], 'nothing is new');
  assert.strictEqual(N.mainWay(list.slice(0, 3)).whole, false, 'the list ends before the way');
  assert.deepStrictEqual(N.spread([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 4), [3, 5, 8, 10], 'the last one always');
});

test('R5.e: a clock that ran ahead moves no day back, and one that says a day before all counts for nothing', () => {
  const days = (way, floor) => N.daysOf(way.map(([sha, date]) => ({ sha, date })), floor);
  assert.deepStrictEqual(days([['d', at(3, 9)], ['c', at(2, 10)], ['b', at(5, 12)], ['a', at(1, 8)]]), [{ day: '2026-12-01', sha: 'a' }, { day: '2026-12-02', sha: 'c' }, { day: '2026-12-03', sha: 'd' }]);
  const way = [['d', '2020-01-01T00:00:00Z'], ['c', at(3, 9)], ['b', '2020-01-01T00:00:00Z'], ['a', at(1, 8)]];
  assert.deepStrictEqual(days(way), [{ day: '2026-12-01', sha: 'a' }, { day: '2026-12-03', sha: 'd' }]);
  assert.deepStrictEqual(days(way.slice(0, 1), '2026-12-03'), [{ day: '2026-12-03', sha: 'd' }], 'after the last counted day');
  assert.deepStrictEqual(days([]), []);
});

test('R5.e: a folder is asked and summed once by its content and its place; no text is read but for the tests of the newest day', () => {
  const f = (name, oid, lineCount) => ({ name, type: 'blob', oid, lineCount }), d = (name, oid) => ({ name, type: 'tree', oid });
  // Two days: b.js is new in src, and sub below it and test are as they were.
  const entries = new Map(Object.entries({
    top1: [d('src', 's1'), d('test', 't'), d('vendor', 'v'), f('README.md', 'r', 5), { name: 'mod.js', type: 'commit', oid: 'm' }],
    top2: [d('src', 's2'), d('test', 't'), d('vendor', 'v'), f('blind.js', 'x', null), f('empty.js', N.EMPTY, 0)],
    s1: [d('sub', 'u'), f('a.js', '1', 3)], s2: [d('sub', 'u'), f('a.js', '1', 3), f('b.js', '2', 6)], u: [f('c.js', '3', 11), f('c.test.js', '4', 5)], t: [f('t.js', '5', 8), f('t.sh', '6', 2)],
  }));
  assert.deepStrictEqual(N.foldersIn('', entries.get('top1')), [['src', 's1'], ['test', 't']], 'a foreign folder is not asked');
  const none = { folders: {}, tests: {} }, need = N.needs(['top1', 'top2'], 'top2', entries, none);
  assert.deepStrictEqual([need.tests, need.blank, need.some].map((l) => l.map((x) => x.path)), [['src/sub/c.test.js', 'test/t.js'], ['blind.js'], ['src/a.js', 'src/b.js', 'src/sub/c.js', 'test/t.sh']]);
  const tests = { [N.keyOf('src/sub/c.test.js', '4')]: [2, 4], [N.keyOf('test/t.js', '5')]: [3, 7] };
  const sums = N.sums(entries, { known: {}, tests, own: new Map([['x', 4]]), extra: 1 });
  assert.deepStrictEqual([sums.of('', 'top1').lines, sums.of('', 'top1').testLines], [12, 12]);
  assert.deepStrictEqual(sums.of('', 'top2'), { lines: 21, testLines: 12, tests: 5, big: [10, 'src/sub/c.js'] });
  // The next click: src is new, and neither sub nor test are asked again; then src is as it was, and what is below it stays known.
  const kept = sums.kept('top2'), next = new Map([['top3', [d('src', 's3'), d('test', 't')]], ['s3', [d('sub', 'u'), f('a.js', '1', 3)]]]);
  assert.deepStrictEqual(N.needs(['top3'], 'top3', next, kept), { tests: [], blank: [], some: [{ ...f('a.js', '1', 3), path: 'src/a.js' }] });
  const then = N.sums(next, { known: kept.folders, tests: kept.tests, own: new Map(), extra: 1 });
  assert.deepStrictEqual(then.of('', 'top3'), { lines: 12, testLines: 12, tests: 5, big: [10, 'src/sub/c.js'] }, 'the largest file stands below a folder that was not asked again');
  const last = N.sums(new Map([['top4', [d('src', 's3')]]]), { known: then.kept('top3').folders, tests: then.kept('top3').tests, own: new Map(), extra: 1 }).kept('top4');
  assert.deepStrictEqual([Object.keys(last.folders).sort(), Object.keys(last.tests)], [[' src', ' src/sub', ' '].map((x, i) => ['s3', 'u', 'top4'][i] + x).sort(), ['4 src/sub/c.test.js']]);
});

test('R5.e: the texts that were read tell whether GitHub counts one line more', () => {
  assert.strictEqual(N.surplus([[3, 'a\nb\n'], [2, 'a\nb'], [2, 'a\n']]), 1);
  assert.strictEqual(N.surplus([[2, 'a\nb\n']]), 0);
  assert.strictEqual(N.surplus([[1, 'a']]), null, 'none that tells it');
  assert.strictEqual(N.surplus([[7, 'a\n'], [3, 'a\nb\n'], [2, 'a\n']]), 1, 'an odd one stops nothing');
  assert.throws(() => N.surplus([[7, 'a\n']]), /in another way \(6 more/);
});

// ---------- The plan ----------

const { github: gh, states } = require('../src/definition.js');
const [DONE, [BACKLOG]] = ['done', 'backlog'].map((id) => states.find((x) => x.id === id).labels);
const DAYS = (n, from = '2026-12-01') => Array.from({ length: n }, (_, i) => N.dayOf(Date.parse(from) + i * 86400000));

test('R5.e: the plan has the issues of the flow, without the backlog and the milestones; finished is what has its yes, all else that is closed was dropped', () => {
  assert.deepStrictEqual([[gh.card], [gh.card, 'se:build'], [gh.card, BACKLOG], [gh.card, gh.milestone], ['bug']].map(N.inPlan), [true, true, false, false, false]);
  const kind = (closed, reason, ...labels) => N.issueOf(at(1, 9), closed, reason, [gh.card, ...labels]);
  assert.deepStrictEqual(kind(null, null), [Date.parse(at(1, 9)), null, false]);
  for (const l of DONE) assert.strictEqual(kind(at(2, 9), 'completed', l)[2], true, l);
  assert.deepStrictEqual([kind(at(2, 9), 'completed')[2], kind(at(2, 9), 'NOT_PLANNED', DONE[0])[2], kind(at(2, 9), 'duplicate', DONE[0])[2]], [false, false, false], 'no yes, not planned, a duplicate');
});

test('R5.e: the burn-down has the new, the finished and the dropped issues of each day; the first day is the stock', () => {
  const i = (created, closed, reason, ...labels) => N.issueOf(created, closed, reason, labels), yes = DONE[0];
  const all = { 1: i(at(1, 9)), 2: i(at(1, 9), at(2, 9), 'completed', yes), 3: i(at(2, 9), at(4, 9), 'not_planned'), 4: i(at(2, 9)), 5: i(at(4, 9), at(4, 10), 'completed', yes) };
  const burn = N.burnDown(all, '2026-12-05');
  assert.deepStrictEqual(burn, [
    { day: '2026-12-01', open: 2 }, { day: '2026-12-02', open: 3, new: 2, work: 1, finished: 1, dropped: 0 }, { day: '2026-12-03', open: 3, new: 0, work: 0, finished: 0, dropped: 0 },
    { day: '2026-12-04', open: 2, new: 1, work: 1, finished: 1, dropped: 1 }, { day: '2026-12-05', open: 2, new: 0, work: 0, finished: 0, dropped: 0 }]);
  burn.slice(1).forEach((p, k) => assert.strictEqual(p.open, burn[k].open + p.new - p.finished - p.dropped, p.day));
  assert.deepStrictEqual(N.burnDown({}, '2026-12-05'), []);
});

// A burn-down whose day of the click is open, with these days before it: [work, finished], or [new, finished, dropped of it].
const burnOf = (open, days) => [{ day: '2026-11-30', open: 9 }, ...DAYS(days.length).map((day, i) => { const [made, finished, dropped = 0] = days[i]; return { day, open: 9, new: made, work: made - dropped, finished, dropped }; }), { day: N.dayOf(Date.parse('2026-12-01') + days.length * 86400000), open, new: 50, work: 50, finished: 0, dropped: 0 }];
const same = (n, ...day) => Array(n).fill(day);

test('R5.e: the headline says when we arrive, and nothing where nobody can know', () => {
  const says = (open, days) => { const { head, small, pace } = N.arrival(burnOf(open, days), (day) => day.slice(5)); return [head, small, pace && [pace.work, pace.finished]]; };
  assert.strictEqual(N.arrival([], String), null, 'no issue, no headline');
  assert.deepStrictEqual(says(0, same(3, 1, 1)), ['Nothing open', '', null]);
  assert.deepStrictEqual(says(0, same(7, 1, 1)), ['Nothing open', '', [1, 1]]);
  assert.deepStrictEqual(says(3, same(6, 0, 2)), ['Too early to tell', '', null]);
  assert.deepStrictEqual(says(3, same(9, 1, 0)), ['Nothing finished in 9 days', '', [1, 0]]);
  assert.deepStrictEqual(says(3, same(30, 1, 0))[0], 'Nothing finished in 14 days');
  assert.deepStrictEqual(says(3, [...same(6, 0, 0), [0, 4]])[0], 'Too few finished to tell');
  assert.deepStrictEqual(says(20, same(14, 3, 3)).slice(0, 2), ['No end at this pace', 'Without new issues: about 12-22'], '20 at 3 a day are 7 days');
  assert.deepStrictEqual(says(20, same(10, 10, 11))[0], 'No end at this pace', 'under a tenth');
  assert.deepStrictEqual(says(20, same(10, 9, 10))[0], '12-13 to 12-31', 'a tenth is enough');
  assert.deepStrictEqual(says(5000, same(14, 3, 3)).slice(0, 2), ['No end at this pace', ''], 'more than a year');
  assert.deepStrictEqual(says(20, same(14, 1, 3))[0], '12-22 to 12-25');
  assert.deepStrictEqual(says(20, same(14, 0, 3))[0], '12-22', 'one day');
  assert.deepStrictEqual(says(1000, same(14, 5, 10))[0], 'Not before 03-25', 'later than 180 days');
  assert.deepStrictEqual(says(9000, same(14, 5, 10))[0], 'No end within a year');
});

test('R5.e: the days that are left come from the past days, each as likely; the same numbers give the same days', () => {
  const range = (open, work, finished) => Object.values(N.range(open, work.map((w, i) => ({ work: w, finished: finished[i] }))));
  const all = (n) => Array(14).fill(n);
  assert.deepStrictEqual(range(20, all(1), all(3)), [7, 7, 10]);
  assert.deepStrictEqual(range(20, [0, 0, 0, 1, 0, 0, 2, 0, 0, 1, 0, 0, 0, 0], [0, 5, 0, 3, 0, 0, 4, 0, 1, 0, 2, 0, 3, 0]), [11, 16, 28]);
  assert.deepStrictEqual(range(100, all(8), all(9)), [12, 12, 100]);
  assert.deepStrictEqual(range(142, [0, 0, 111, 4, 0, 9, 20, 1], [0, 0, 70, 20, 0, 1, 1, 10]), [6, 12, null], 'SE on 23 Dec');
});

test('R5.e: a day that drops a hundred issues moves no pace', () => {
  const says = (days) => N.arrival(burnOf(20, days), String);
  assert.deepStrictEqual(says([...same(9, 1, 3), [105, 3, 104]]), says(same(10, 1, 3)));
});

// ---------- The check on the main branch ----------

test('R5.e: a run counts when it was a push and ended green or red; a day has the median of its green ones', () => {
  const run = (id, minutes, conclusion, more) => N.runOf({ id, event: 'push', status: 'completed', conclusion, created_at: at(1, 9), run_started_at: at(1, 9), updated_at: new Date(Date.parse(at(1, 9)) + minutes * 60000).toISOString(), ...more });
  assert.deepStrictEqual(run(1, 3, 'success'), [1, at(1, 9), 3, false]);
  assert.deepStrictEqual([run(1, 3, 'failure')[3], run(1, 3, 'timed_out')[3]], [true, true]);
  assert.deepStrictEqual([run(1, 3, 'cancelled'), run(1, 361, 'success'), run(1, 3, 'success', { event: 'schedule' }), run(1, 3, null, { status: 'in_progress' })], [null, null, null, null]);
  const runs = [run(1, 2, 'success'), run(2, 9, 'success'), run(3, 40, 'failure'), run(4, 4, 'success'), run(5, 6, 'success'), run(6, 7, 'success', { created_at: at(3, 9) })];
  assert.deepStrictEqual(N.checkDays(runs), [{ day: '2026-12-01', minutes: 5 }, { day: '2026-12-03', minutes: 7 }]);
});

test('R5.e: "Clean up" is due over 10 minutes on two days, or over 5 for a week, until a day has 5 or less', () => {
  const due = (...minutes) => N.cleanUp(minutes.map((m, i) => ({ day: DAYS(30)[i], minutes: m })).filter((x) => x.minutes != null));
  const se = [3.9, null, 2.8, 3.4, 21.2, 31.8];   // SE, 18 to 23 Dec
  assert.deepStrictEqual([due(...se), due(...se.slice(0, 5))], [true, false]);
  assert.deepStrictEqual([due(3, 14), due(3, 14, 3), due(3, 14, 9)], [false, false, false], 'one slow day alone');
  assert.deepStrictEqual([due(6, 6, 6, 6, 6, 6, 6), due(6, 6, 6, 6, 6, 6, 6, 6)], [false, true], 'six days from the first to the last, and seven');
  assert.deepStrictEqual([due(6, null, null, null, null, null, null, 6), due(12, null, null, 12)], [true, true], 'days without a green run are left out');
  assert.deepStrictEqual([due(12, 12, 6), due(12, 12, 5), due(12, 12, 5, 12)], [true, false, false], 'it stays until a day has 5');
  assert.strictEqual(due(), false);
});

test('R5.e: a size in words, and what takes the room: the largest folders of the first two levels and the largest files', () => {
  assert.deepStrictEqual([0, 10, 1024 * 236, 1024 * 1024, 1024 * 1024 * 1.25, 1024 * 86102].map(N.sizeText), ['1 KB', '1 KB', '236 KB', '1 MB', '1.3 MB', '84 MB']);
  const f = (path, size) => ({ path, type: 'blob', size });
  const got = N.heaviest([{ path: 'a', type: 'tree' }, f('a/b/c/d.js', 5), f('a/b/e.js', 6), f('a/x.js', 2), f('top.js', 9), f('g/h/i', 1), f('j/k', 3), f('l/m', 4), f('n/o', 1)]);
  assert.deepStrictEqual(got, { all: 31, folders: [['a/b', 11], ['l', 4], ['j', 3], ['a', 2], ['g/h', 1]], files: [['top.js', 9], ['a/b/e.js', 6], ['a/b/c/d.js', 5], ['l/m', 4], ['j/k', 3]] });
});

test('R5.e: the days of a chart: one with no commit has the numbers of the day before; a list ends where its count ended', () => {
  const points = [{ day: '2026-11-30', lines: 5 }, { day: '2026-12-02', lines: 7 }];
  assert.deepStrictEqual(N.everyDay(points, '2026-12-03').map((p) => p.lines), [5, 5, 7, 7]);
  assert.strictEqual(N.everyDay(points, null).length, 3);
  assert.deepStrictEqual(N.sameDays(N.everyDay(points, null), [{ day: '2026-12-03' }])[0].map((p) => p.lines), [5, 5, 7, undefined]);
});

test('R5.e: the axis has clean steps from 0, whole numbers, and the largest one fits', () => {
  assert.deepStrictEqual([0, 1, 6, 169, 99323].map((n) => ticks(n).join()), ['0,1', '0,1', '0,2,4,6', '0,50,100,150,200', '0,25000,50000,75000,100000']);
});
