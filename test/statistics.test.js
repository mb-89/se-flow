// The numbers of the tab Statistics (SPEC R5.e): what counts as code and as a test, the way of the main branch, and the files after a
// diff as Git writes it.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { tmp } = require('./tmp.js');
const N = require('../src/statistics.js');
const { ticks } = require('../src/page/chart.js');

test('R5.e: code is what people write to run: no document, no page, no generated or foreign file, and tests apart', () => {
  for (const p of ['src/a.js', 'se/main.go', 'a.cue', 'tools/x.PY', 'build.js']) assert.strictEqual(N.kindOf(p), 'code', p);
  for (const p of ['test/a.js', 'se/a_test.go', 'web/a.test.tsx', 'test_x.py']) assert.strictEqual(N.kindOf(p), 'test', p);
  for (const p of ['README.md', 'flow.json', 'book.html', '.flow/flow.html', 'src/vendor/a.js', 'se/ids_gen.go', 'a.min.js', 'test/fixtures/a.js', 'se/testdata/a.go', 'Makefile']) assert.strictEqual(N.kindOf(p), null, p);
});

test('R5.e: the files after each diff have the lines and the tests that a count in the checkout has', () => {
  const dir = tmp();
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, encoding: 'utf8' });
  const put = (files) => { for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); if (text === null) fs.rmSync(path.join(dir, f)); else fs.writeFileSync(path.join(dir, f), text); } git('add', '-A'); git('commit', '-qm', 'x'); return git('rev-parse', 'HEAD').trim(); };
  git('init', '-q');
  const long = Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n') + '\n';
  const steps = [
    { 'src/a.js': 'one\n-- a comment\n++ more\n', 'src/long.js': long, 'test/a.test.js': "test('one', f);\n  it('two', f);\nno test('x')\n", 'src/no end.js': 'x' },
    // Lines that look like heads of a diff go and come; the last line gets its end.
    { 'src/a.js': 'one\n++ b/src/other.js\n@@ -1 +1 @@\ndiff --git a/x b/x\n', 'src/no end.js': 'x\ny\n', 'src/größe "1".js': 'a\nb\n', 'src/bin.js': Buffer.from([0, 1, 2, 10]) },
    // One gets a new name, two take the name of each other, one goes, one loses a test.
    { 'src/long.js': null, 'src/longer.js': long + 'end\n', 'src/a.js': null, 'test/a.test.js': "test('one', f);\n", 'src/empty.js': '' },
  ];
  let files = {}, last = null;
  for (const step of steps) {
    const now = put(step);
    files = N.apply(files, N.changesOf(last ? git('diff', '-M', last, now) : git('show', '--format=', now)));
    last = now;
    let lines = 0;
    for (const l of git('diff', '--numstat', '--no-renames', '4b825dc642cb6eb9a060e54bf8d69288fbee4904', now).trim().split('\n')) {
      const [n, , name] = l.split('\t');
      if (n !== '-' && (name.startsWith('src/') || name.startsWith('"src/'))) lines += Number(n);
    }
    const tests = fs.readFileSync(path.join(dir, 'test/a.test.js'), 'utf8').split('\n').filter((l) => /^\s*(test|it)\(/.test(l)).length;
    assert.deepStrictEqual(N.sumOf(files), { lines, tests }, JSON.stringify(files));
  }
  assert.deepStrictEqual(files['src/größe "1".js'], [2, 0]);
  assert.ok(!('src/long.js' in files) && files['src/longer.js'][0] === 41, 'a new name keeps the lines');
});

test('R5.e: two files that take the names of each other keep their lines', () => {
  const swap = 'diff --git a/a.js b/b.js\nsimilarity index 100%\nrename from a.js\nrename to b.js\ndiff --git a/b.js b/a.js\nsimilarity index 100%\nrename from b.js\nrename to a.js\n';
  assert.deepStrictEqual(N.apply({ 'a.js': [1, 0], 'b.js': [2, 0] }, N.changesOf(swap)), { 'b.js': [1, 0], 'a.js': [2, 0] });
});

const commit = (sha, date, ...parents) => ({ sha, parents: parents.map((p) => ({ sha: p })), commit: { committer: { date } } });
const at = (day, hour) => new Date(2026, 11, day, hour).toISOString();

test('R5.e: the state of a day is the last commit of the main branch, never one of a branch that came in later', () => {
  // d merges the branch commit x, which is newer than the last commit of main on the 2nd.
  const list = [commit('d', at(3, 9), 'c', 'x'), commit('x', at(2, 23), 'b'), commit('c', at(2, 10), 'b'), commit('b', at(1, 12), 'a'), commit('a', at(1, 8))];
  const w = N.mainWay(list);
  assert.deepStrictEqual([w.way.map((c) => c.sha).join(''), w.whole, w.met], ['dcba', true, false]);
  assert.deepStrictEqual(N.daysOf(w.way), [{ day: '2026-12-01', sha: 'b' }, { day: '2026-12-02', sha: 'c' }, { day: '2026-12-03', sha: 'd' }]);
  assert.deepStrictEqual([N.mainWay(list, 'b').way.length, N.mainWay(list, 'b').met], [2, true], 'back to the last known one');
  assert.strictEqual(N.mainWay(list.slice(0, 3)).whole, false, 'the list ends before the way');
  assert.deepStrictEqual(N.spread([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 4), [3, 5, 8, 10], 'the last one always');
});

test('R5.e: the burn-down counts the open and the finished issues at the end of each day; a dropped one is neither', () => {
  const i = (created, closed, reason) => N.issueOf({ created_at: created, closed_at: closed || null, state: closed ? 'closed' : 'open', state_reason: reason || null });
  const all = { 1: i(at(1, 9)), 2: i(at(1, 9), at(2, 9), 'completed'), 3: i(at(2, 9), at(3, 9), 'not_planned') };
  const burn = N.burnDown(all, '2026-12-03');
  assert.deepStrictEqual(burn, [{ day: '2026-12-01', open: 2, finished: 0 }, { day: '2026-12-02', open: 2, finished: 1 }, { day: '2026-12-03', open: 1, finished: 1 }]);
  const code = N.everyDay([{ day: '2026-11-30', lines: 5, tests: 1 }, { day: '2026-12-02', lines: 7, tests: 2 }], '2026-12-03');
  assert.deepStrictEqual(code.map((p) => p.lines), [5, 5, 7, 7], 'a day with no commit has the numbers of the day before');
  assert.deepStrictEqual(N.sameDays(burn, code, [])[0][0], { day: '2026-11-30' });
});

test('R5.e: the axis has clean steps from 0, whole numbers, and the largest one fits', () => {
  assert.deepStrictEqual([0, 1, 6, 169, 99323].map((n) => ticks(n).join()), ['0,1', '0,1', '0,2,4,6', '0,50,100,150,200', '0,25000,50000,75000,100000']);
});
