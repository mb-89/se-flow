// The numbers of the tab Statistics (SPEC R5.e): what counts as code and as a test, the way of the main branch, and what of a tree is
// still to be counted.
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

test('R5.e: each text is counted once, and only the part that its place asks for', () => {
  const f = (path, sha, type = 'blob') => ({ path, sha, type });
  const tree = [f('src', 't1', 'tree'), f('src/a.js', '1'), f('src/b.js', '1'), f('src/empty.js', N.EMPTY), f('test/a.js', '2'), f('test/a.sh', '3'), f('README.md', '4'), f('sub.js', '5', 'commit')];
  const need = N.needs(tree, {});
  assert.deepStrictEqual([need.lines.map((x) => x.path), need.tests.map((x) => x.path)], [['src/b.js'], ['test/a.js']]);
  assert.deepStrictEqual(N.needs(tree, { 1: [4, null], 2: [9, null] }).tests.map((x) => x.sha), ['2'], 'its lines alone say nothing of its tests');
  assert.deepStrictEqual(N.sumOf(tree, { 1: [4, null], 2: [9, 3] }), { lines: 8, tests: 3 });
});

test('R5.e: the texts that were read tell whether GitHub counts one line more', () => {
  assert.strictEqual(N.surplus([[3, 'a\nb\n'], [2, 'a\nb'], [2, 'a\n']]), 1);
  assert.strictEqual(N.surplus([[2, 'a\nb\n']]), 0);
  assert.strictEqual(N.surplus([[1, 'a']]), null, 'none that tells it');
  assert.throws(() => N.surplus([[2, 'a\nb\n'], [2, 'a\n']]), /counts lines in another way \(0, 1 more/);
  assert.throws(() => N.surplus([[7, 'a\n']]), /in another way \(6 more/);
});

test('R5.e: the burn-down counts the open and the finished issues at the end of each day; a dropped one is neither', () => {
  const i = (created, closed, reason) => N.issueOf({ created_at: created, closed_at: closed || null, state: closed ? 'closed' : 'open', state_reason: reason || null });
  const all = { 1: i(at(1, 9)), 2: i(at(1, 9), at(2, 9), 'completed'), 3: i(at(2, 9), at(3, 9), 'not_planned') };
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
