// The numbers of the tab Statistics (SPEC R5.e): what counts as code and as a test, the way of the main branch, and the files after a
// diff as Git writes it.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { tmp } = require('./tmp.js');
const { update } = require('../src/node/statistics.js');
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

const at = (day, hour) => new Date(Date.UTC(2026, 11, day, hour)).toISOString();

test('R5.e: the state of a day is its last commit on the main branch; a clock that ran ahead moves no day back', () => {
  const way = [['d', at(3, 9)], ['c', at(2, 10)], ['b', at(5, 12)], ['a', at(1, 8)]].map(([sha, date]) => ({ sha, date }));
  assert.deepStrictEqual(N.daysOf(way), [{ day: '2026-12-01', sha: 'a' }, { day: '2026-12-02', sha: 'c' }, { day: '2026-12-03', sha: 'd' }]);
});

test('R5.e: a clock that says a day before all counts for nothing', () => {
  const way = [['d', '2020-01-01T00:00:00Z'], ['c', at(3, 9)], ['b', '2020-01-01T00:00:00Z'], ['a', at(1, 8)]].map(([sha, date]) => ({ sha, date }));
  assert.deepStrictEqual(N.daysOf(way), [{ day: '2026-12-01', sha: 'a' }, { day: '2026-12-03', sha: 'd' }]);
  assert.deepStrictEqual(N.daysOf(way.slice(0, 1), '2026-12-03'), [{ day: '2026-12-03', sha: 'd' }], 'after the last counted day');
  assert.deepStrictEqual(N.daysOf([]), []);
});

test('R5.e: a file of a newer tool, and a broken one, say so', () => {
  assert.throws(() => N.read('{"version":99}'), /a newer se-flow wrote statistics\.json on flow\/statistics/);
  assert.throws(() => N.read('{"version":1,"la'), /statistics\.json on flow\/statistics cannot be read/);
  assert.strictEqual(N.read(N.write({ points: [], last: 'x', files: {} }).replace('"version":1', '"version":0.5')), null, 'an older way to count is counted anew');
});

test('R5.e: a comparison of GitHub counts as the diff does, and one that is not whole counts nothing', () => {
  const f = (filename, status, additions, deletions, more) => ({ filename, status, additions, deletions, changes: additions + deletions, sha: 'x', ...more });
  const list = [f('src/a.js', 'modified', 3, 1), f('test/b.test.js', 'added', 2, 0, { patch: "@@ -0,0 +1,2 @@\n+test('x', f);\n+-- y" }), f('src/new.js', 'renamed', 0, 0, { previous_filename: 'src/old.js' }), f('src/gone.js', 'removed', 0, 5), f('a.png', 'added', 0, 0), f('src/empty.js', 'added', 0, 0, { sha: 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391' })];
  assert.deepStrictEqual(N.apply({ 'src/a.js': [10, 0], 'src/old.js': [4, 0], 'src/gone.js': [5, 0] }, N.changesIn(list)), { 'src/a.js': [12, 0], 'test/b.test.js': [2, 1], 'src/new.js': [4, 0], 'a.png': [0, 0], 'src/empty.js': [0, 0] });
  assert.strictEqual(N.changesIn([f('src/a.js', 'modified', 0, 0)]), null, 'GitHub leaves the lines of a big one out');
  assert.strictEqual(N.changesIn([f('test/a.test.js', 'modified', 9, 0)]), null, 'and its text');
  assert.strictEqual(N.changesIn(Array(300).fill(f('a.md', 'modified', 1, 0))), null, 'and ends at 300 files');
});

test('R5.e: the burn-down counts the open and the finished issues at the end of each day; a dropped one is neither', () => {
  const i = (created, closed, reason) => N.issueOf({ created_at: created, closed_at: closed || null, state: closed ? 'closed' : 'open', state_reason: reason || null });
  const all = { 1: i(at(1, 9)), 2: i(at(1, 9), at(2, 9), 'completed'), 3: i(at(2, 9), at(3, 9), 'not_planned') };
  const burn = N.burnDown(all, '2026-12-03');
  assert.deepStrictEqual(burn, [{ day: '2026-12-01', open: 2, finished: 0 }, { day: '2026-12-02', open: 2, finished: 1 }, { day: '2026-12-03', open: 1, finished: 1 }]);
  const code = N.everyDay([{ day: '2026-11-30', lines: 5, tests: 1 }, { day: '2026-12-02', lines: 7, tests: 2 }], null, '2026-12-03');
  assert.deepStrictEqual(code.map((p) => p.lines), [5, 5, 7, 7], 'a day with no commit has the numbers of the day before');
  assert.deepStrictEqual(N.sameDays(burn, code, [])[0][0], { day: '2026-11-30' });
  const now = N.everyDay([{ day: '2026-12-01', lines: 5, tests: 1 }], { day: '2026-12-03', lines: 9, tests: 2 }, '2026-12-04');
  assert.deepStrictEqual(now, [{ day: '2026-12-01', lines: 5, tests: 1 }, { day: '2026-12-02' }, { day: '2026-12-03', lines: 9, tests: 2 }], 'nobody counted the day between');
  assert.deepStrictEqual(N.everyDay([{ day: '2026-12-01', lines: 5, tests: 1 }], null, null).length, 1, 'the numbers end where the count ends');
});

test('R5.e: the axis has clean steps from 0, whole numbers, and the largest one fits', () => {
  assert.deepStrictEqual([0, 1, 6, 169, 99323].map((n) => ticks(n).join()), ['0,1', '0,1', '0,2,4,6', '0,50,100,150,200', '0,25000,50000,75000,100000']);
});

// A project with an origin, and commits on days of December.
function origin() {
  const home = tmp(), bare = path.join(home, 'o.git'), work = path.join(home, 'work');
  const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'protocol.file.allow=always', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_COMMITTER_DATE: git.at || at(1, 1), GIT_AUTHOR_DATE: at(1, 1) } }).trim();
  git(home, 'init', '-q', '--bare', '-b', 'main', bare);
  git(home, 'clone', '-q', bare, work);
  git(work, 'checkout', '-q', '-B', 'main');
  const day = (n, name, lines) => { fs.writeFileSync(path.join(work, name), 'x\n'.repeat(lines)); git(work, 'add', '-A'); git.at = at(n, 9); git(work, 'commit', '-qm', `day ${n}`); git(work, 'push', '-qf', 'origin', 'main'); };
  const clone = (...how) => { const to = path.join(home, `c${fs.readdirSync(home).length}`); git(home, 'clone', '-q', ...how, `file://${bare}`, to); return to; };
  return { git, bare, work, day, clone, file: () => N.read(git(bare, 'show', `${N.BRANCH}:${N.FILE}`)), refs: () => git(bare, 'for-each-ref', '--format=%(refname) %(objectname)') };
}

test('R5.e: statistics counts each new day once, from a shallow clone too, and writes its own branch alone', () => {
  const o = origin();
  o.day(1, 'a.js', 3); o.day(2, 'b.js', 2); o.day(2, 'b.js', 4);
  const main = o.git(o.bare, 'rev-parse', 'main');
  const one = o.clone('--depth', '1');
  assert.deepStrictEqual(update(one, 'main').points, [{ day: '2026-12-01', lines: 3, tests: 0 }, { day: '2026-12-02', lines: 7, tests: 0 }]);
  const refs = o.refs();
  assert.strictEqual(o.git(o.bare, 'rev-parse', 'main'), main);
  assert.deepStrictEqual([o.git(one, 'status', '--porcelain'), o.git(o.bare, 'ls-tree', '--name-only', N.BRANCH)], ['', N.FILE], 'the checkout stays as it was');
  assert.match(o.git(o.bare, 'log', '-1', '--format=%s', N.BRANCH), /\[skip ci\]/);
  assert.deepStrictEqual([update(one, 'main').wrote, update(o.clone('--depth', '1'), 'main').wrote, o.refs()], [false, false, refs], 'a second run changes nothing');
  // Later the same day, and two days on: the row of the day is new, the older ones stay.
  o.day(2, 'c.js', 1); o.day(4, 'a.js', 1);
  const more = update(o.clone('--depth', '1'), 'main');
  assert.deepStrictEqual([more.days.map((d) => d.day), o.file().points.map((p) => p.lines)], [['2026-12-02', '2026-12-04'], [3, 8, 6]]);
  assert.strictEqual(o.file().last, o.git(o.bare, 'rev-parse', 'main'));
});

test('R5.e: a clone whose history does not come writes nothing; a history that was written anew loses no older row', { skip: process.platform === 'win32' && 'it puts a shell script in the place of git' }, () => {
  const o = origin();
  o.day(1, 'a.js', 3); o.day(2, 'a.js', 4); o.day(3, 'a.js', 5);
  update(o.clone(), 'main');
  o.day(4, 'a.js', 6);
  const refs = o.refs(), cut = o.clone('--depth', '1');
  // Git takes no more history from here.
  const path0 = process.env.PATH, fake = tmp(), real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  fs.writeFileSync(path.join(fake, 'git'), `#!/bin/sh\ncase "$*" in *--unshallow*) echo "no way" >&2; exit 1;; esac\nexec ${real} "$@"\n`, { mode: 0o755 });
  process.env.PATH = `${fake}${path.delimiter}${path0}`;
  try { assert.throws(() => update(cut, 'main'), /ends before the first day to count.*no way.*remedy: /); } finally { process.env.PATH = path0; }
  assert.strictEqual(o.refs(), refs);
  o.git(o.work, 'checkout', '-q', '--orphan', 'new'); o.git(o.work, 'branch', '-D', 'main'); o.git(o.work, 'branch', '-m', 'main');
  o.day(3, 'a.js', 9);
  assert.deepStrictEqual(update(o.clone(), 'main').points.map((p) => [p.day, p.lines]), [['2026-12-01', 3], ['2026-12-02', 4], ['2026-12-03', 9]]);
});

test('R5.e: where the branch does not take the count, the command says so in one line, ends well, and the next run counts', () => {
  const o = origin();
  o.day(1, 'a.js', 3);
  const one = o.clone(), refs = o.refs();
  const hook = path.join(o.bare, 'hooks', 'update');
  fs.writeFileSync(hook, '#!/bin/sh\necho "not here" >&2\nexit 1\n', { mode: 0o755 });
  const run = () => spawnSync(process.execPath, [require('./built.js'), 'statistics'], { cwd: one, encoding: 'utf8' });
  const r = run();
  assert.deepStrictEqual([r.status, r.stdout.trim().split('\n').length, o.refs()], [0, 1, refs], r.stdout + r.stderr);
  assert.match(r.stdout, /^Nothing is written: the branch flow\/statistics did not take the count \(.*\)\. The next run counts these days; go on without it\.$/m);
  fs.rmSync(hook);
  assert.match(run().stdout, /^Counted 1 day\(s\): 3 lines of code/);
});

test('R5.e: statistics loses no row by an old clock, heals a broken file, leaves the one of a newer tool, and goes past no hook', () => {
  const o = origin();
  for (const n of [1, 2, 3]) o.day(n, 'a.js', n);
  const one = o.clone();
  update(one, 'main');
  const rows = () => o.file().points.map((p) => [p.day.slice(-2), p.lines]);
  fs.writeFileSync(path.join(o.work, 'a.js'), 'x\n'.repeat(9)); o.git(o.work, 'add', '-A'); o.git.at = '2020-01-01T00:00:00Z'; o.git(o.work, 'commit', '-qm', 'old clock'); o.git(o.work, 'push', '-q', 'origin', 'main');
  update(one, 'main');
  assert.deepStrictEqual(rows(), [['01', 1], ['02', 2], ['03', 9]]);
  const put = (text) => { const file = path.join(o.work, N.FILE); o.git(o.work, 'fetch', '-q', 'origin', N.BRANCH); o.git(o.work, 'checkout', '-q', '--detach', 'FETCH_HEAD'); fs.writeFileSync(file, text); o.git(o.work, 'commit', '-qam', 'x'); o.git(o.work, 'push', '-q', 'origin', `HEAD:refs/heads/${N.BRANCH}`); o.git(o.work, 'checkout', '-q', 'main'); };
  put('{"version":1,"la');
  o.git(one, 'config', 'log.showSignature', 'true');
  update(one, 'main');
  assert.deepStrictEqual(rows(), [['01', 1], ['02', 2], ['03', 9]], 'counted anew');
  put('{"version":99}');
  assert.throws(() => update(one, 'main'), /a newer se-flow wrote .*remedy: renew the tool/);
  put('{"version":1,"la');
  // A hook of the project has the last word.
  const refs = o.refs();
  fs.writeFileSync(path.join(one, '.git', 'hooks', 'pre-push'), '#!/bin/sh\necho "no pushes here" >&2\nexit 1\n', { mode: 0o755 });
  const r = update(one, 'main');
  assert.deepStrictEqual([r.wrote, o.refs()], [false, refs]);
  assert.match(r.why, /did not take the count/);
});

test('R5.e: a branch that stands in the way of flow/statistics is named, with the remedy', () => {
  const o = origin();
  o.day(1, 'a.js', 1);
  o.git(o.bare, 'branch', 'flow', 'main');
  assert.throws(() => update(o.clone(), 'main'), /origin has a branch flow, and Git takes no flow\/statistics beside it.*remedy: give the branch flow another name/);
});
