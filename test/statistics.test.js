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
  const f = (name, oid, lineCount, size = 9) => ({ name, type: 'blob', oid, size, lineCount }), d = (name, oid) => ({ name, type: 'tree', oid });
  // Two days: b.js is new in src, and sub below it and test are as they were.
  const entries = new Map(Object.entries({
    top1: [d('src', 's1'), d('test', 't'), d('vendor', 'v'), f('README.md', 'r', 5), { name: 'mod.js', type: 'commit', oid: 'm' }],
    top2: [d('src', 's2'), d('test', 't'), d('vendor', 'v'), f('blind.js', 'x', null), f('empty.js', N.EMPTY, 0, 0)],
    s1: [d('sub', 'u'), f('a.js', '1', 3)], s2: [d('sub', 'u'), f('a.js', '1', 3), f('b.js', '2', 6)], u: [f('c.js', '3', 11), f('c.test.js', '4', 5)], t: [f('t.js', '5', 8), f('t.sh', '6', 2)],
  }));
  assert.deepStrictEqual(N.foldersIn('', entries.get('top1')), [['src', 's1'], ['test', 't']], 'a foreign folder is not asked');
  const none = { folders: {}, tests: {} }, need = N.needs(['top1', 'top2'], 'top2', entries, none);
  assert.deepStrictEqual([need.tests, need.blank, need.some].map((l) => l.map((x) => x.path)), [['src/sub/c.test.js', 'test/t.js'], ['blind.js'], ['src/a.js', 'src/b.js', 'src/sub/c.js', 'test/t.sh']]);
  const tests = { [N.keyOf('src/sub/c.test.js', '4')]: [2, 4], [N.keyOf('test/t.js', '5')]: [3, 7] };
  const sums = N.sums(entries, { known: {}, tests, own: new Map([['x', 4]]), extra: 1 });
  assert.deepStrictEqual([sums.of('', 'top1').lines, sums.of('', 'top1').testLines], [12, 12]);
  assert.deepStrictEqual(sums.of('', 'top2'), { lines: 21, testLines: 12, tests: 5 });
  // The next click: src is new, and neither sub nor test are asked again; then src is as it was, and what is below it stays known.
  const kept = sums.kept('top2'), next = new Map([['top3', [d('src', 's3'), d('test', 't')]], ['s3', [d('sub', 'u'), f('a.js', '1', 3)]]]);
  assert.deepStrictEqual(N.needs(['top3'], 'top3', next, kept), { tests: [], blank: [], some: [{ ...f('a.js', '1', 3), path: 'src/a.js' }] });
  const then = N.sums(next, { known: kept.folders, tests: kept.tests, own: new Map(), extra: 1 });
  assert.deepStrictEqual(then.of('', 'top3'), { lines: 12, testLines: 12, tests: 5 });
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

test('R5.e: the burn-down counts the open and the finished issues at the end of each day; a dropped one is neither', () => {
  const i = (...times) => N.issueOf(...times);
  const all = { 1: i(at(1, 9)), 2: i(at(1, 9), at(2, 9), 'completed'), 3: i(at(2, 9), at(3, 9), 'NOT_PLANNED') };
  const burn = N.burnDown(all, '2026-12-03');
  assert.deepStrictEqual(burn, [{ day: '2026-12-01', open: 2, finished: 0 }, { day: '2026-12-02', open: 2, finished: 1 }, { day: '2026-12-03', open: 1, finished: 1 }]);
  const points = [{ day: '2026-11-30', lines: 5, tests: 1 }, { day: '2026-12-02', lines: 7, tests: 2 }];
  assert.deepStrictEqual(N.everyDay(points, '2026-12-03').map((p) => p.lines), [5, 5, 7, 7], 'a day with no commit has the numbers of the day before');
  assert.deepStrictEqual(N.everyDay(points, null).length, 3, 'the numbers end where the count ended');
  assert.deepStrictEqual(N.sameDays(burn, N.everyDay(points, null), [])[0][0], { day: '2026-11-30' });
});

test('R5.e: the axis has clean steps from 0, whole numbers, and the largest one fits', () => {
  assert.deepStrictEqual([0, 1, 6, 169, 99323].map((n) => ticks(n).join()), ['0,1', '0,1', '0,2,4,6', '0,50,100,150,200', '0,25000,50000,75000,100000']);
});
