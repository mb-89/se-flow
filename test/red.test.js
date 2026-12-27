// The red run (SPEC R4.e): the tests that a design brings fail at their own checks before anything is built. How each language's
// failures read is judged on recorded outputs (test/fixtures/red); the run itself on Node's.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { tmp } = require('./tmp.js');
const T = require('../src/template/tests.js');
const { red, startOf, brief, RUNS } = require('../src/node/red.js');

// The folders of a run stand in one of this file's own.
process.env.TMPDIR = tmp();

const design = (blocks, choices = '') => `---\nid: X1\ntemplate: work-item\n---\n# X1 One\n\n## Design\n\nWhat it is.\n\n${choices && `### Choices\n\n| ID | Choice | Instead of | Why |\n|---|---|---|---|\n${choices}\n\n`}### Tests\n\n${blocks}\n\nBottom line: x.\n`;
const block = (info, text) => `\`\`\`${info}\n${text}\n\`\`\``;
const sh = (args, cwd) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' }); assert.strictEqual(r.status, 0, r.stderr); return r.stdout.trim(); };

// ---------- the blocks ----------

test('R4.e: the first line of a block says what it is: a new file, a patch, or text that is only shown', () => {
  const patch = ['--- a/test/old.test.js', '+++ b/test/old.test.js', '@@ -1 +1,3 @@', ' a', '+++ b/no', '+c', '--- /dev/null', '+++ b/src/new one.js\t', '@@ -0,0 +1 @@', '+x'].join('\n');
  const body = design([block('js test/a b.test.js', 'one\n'), block('sh', 'run it'), `\`${block('md docs/x.md', '```js test/no.test.js\nx\n```')}\``, block('diff', patch), `- a list:\n  ${block('js src/s.js', '  y').replace(/\n/g, '\n  ')}`, `> ${block('js quoted.js', '> x')}`].join('\n\n'));
  const got = T.blocksOf(body);
  assert.deepStrictEqual(got.map((b) => b.path || b.files), ['test/a b.test.js', 'docs/x.md',
    [{ path: 'test/old.test.js', fresh: false, added: ['++ b/no', 'c'] }, { path: 'src/new one.js', fresh: true, added: ['x'] }], 'src/s.js']);
  assert.strictEqual(got[0].text, 'one\n\n');
  assert.match(got[1].text, /^```js test\/no\.test\.js\nx\n```\n$/, 'a longer fence holds a shorter one');
  assert.strictEqual(got[3].text, '  y\n');
  assert.deepStrictEqual(T.testsOf(body).map((t) => t.path), ['test/a b.test.js', 'test/old.test.js']);
  assert.deepStrictEqual(T.blocksOf(body.replace('## Design', '## Overview')), [], 'only the Design brings tests');
});

test('R4.e: a design brings a test, or a row of its Choices says why there is none', () => {
  const body = design(block('sh', 'x'));
  assert.match(T.gaps(body, [])[0], /^the Design brings no test; expected .*; remedy: .*### For the builder .*- No new test: <why>/);
  assert.strictEqual(T.gaps(design(block('js test/help.js', 'x')), []).length, 1, 'a helper is no test');
  assert.deepStrictEqual(T.gaps(design('', '| CH1 | No new test: only a text changes. | a test of the words | nothing runs |'), []), []);
  assert.deepStrictEqual(T.gaps(design('').replace(/\n+Bottom line: (?![^]*Bottom line: )/, '\n\n### For the builder\n\n- No new test: only a text changes.\n\nBottom line: '), []), [], 'the list for the builder holds it too');
  const one = design(block('js test/a.test.js', 'x'));
  assert.deepStrictEqual(T.gaps(one, undefined), [], 'nobody could run it yet');
  assert.match(T.gaps(one, null)[0], /left no answer.*remedy: /);
  assert.match(T.gaps(one, [])[0], /^no test of the Design fails before anything is built.*remedy: /);
  assert.deepStrictEqual(T.gaps(one, [{ test: 'a', file: 'test/a.test.js', class: 'check', line: '' }]), []);
});

// ---------- how a failure reads ----------

const read = (language, name, file) => RUNS[language].read(fs.readFileSync(path.join(__dirname, 'fixtures', 'red', name), 'utf8'), file);
const classes = (rows) => Object.fromEntries(rows.map((r) => [r.test, r.class]));

test('R4.e: Go: only a line of the test file is the test\'s own check', () => {
  const rows = read('go', 'go.json', 'a/a_test.go');
  assert.deepStrictEqual(classes(rows), { TestCheck: 'check', TestPass: 'pass', TestSkip: 'skip', TestMissing: 'missing', TestProgram: 'program', TestSub: 'check', TestSilent: 'unknown', TestHelper: 'unknown' });
  assert.strictEqual(rows[0].line, 'a_test.go:9: got 1, want 2');
  assert.deepStrictEqual(read('go', 'go-panic.json', 'a_test.go').map((r) => [r.test, r.class]), [['TestPanic', 'panic']]);
  assert.deepStrictEqual(read('go', 'go-timeout.json', 'a_test.go').map((r) => [r.test, r.class]), [['Test', 'timeout']]);
  assert.deepStrictEqual(read('go', 'go-build.json', 'builderror/main_test.go'), [{ test: '', class: 'build', line: 'builderror/main_test.go:3:11: undefined: y' }]);
  const [program, args, cwd] = RUNS.go.run({ file: 'a b/x_test.go', tree: '/w', text: 'func TestOne(t *testing.T) {}\nfunc help() {}\nfunc TestTwo(t *testing.T) {}\n', seconds: 9 });
  assert.deepStrictEqual([program, args.slice(-3), cwd], ['go', ['-run', '^(TestOne|TestTwo)$', '.'], path.join('/w', 'a b')]);
});

test('R4.e: Node: only ERR_ASSERTION is the test\'s own check; a suite counts by its tests', () => {
  const rows = read('node', 'node.tap', 'test/a.test.js');
  assert.deepStrictEqual(classes(rows), {
    'check # one': 'check', 'check two lines': 'check', pass: 'pass', skip: 'skip', todo: 'skip', crash: 'panic', missing: 'missing', program: 'program', 'program async': 'program', module: 'build',
    parent: 'check', 'in red': 'check', 'in green': 'pass', late: 'timeout', rejects: 'check', hang: 'unknown',
  });
  assert.strictEqual(rows[1].line, 'a.test.js:3: the answer is wrong');
  assert.deepStrictEqual(read('node', 'node-build.tap', 'test/b.test.js').map((r) => [r.class, r.line]), [['build', "Error: Cannot find module './nope.js'"]]);
  assert.deepStrictEqual(read('node', 'node-syntax.tap', 'test/c.test.js').map((r) => [r.class, r.line]), [['build', "SyntaxError: Unexpected token ';'"]]);
});

test('R4.e: Python: only an AssertionError is the test\'s own check', () => {
  const rows = read('python', 'python.xml', 'test_a.py');
  assert.deepStrictEqual(classes(rows), {
    test_check: 'check', test_msg: 'check', test_pass: 'pass', test_skip: 'skip', test_missing: 'missing', test_program: 'program', test_crash: 'panic', test_many: 'check', 'TestK.test_in': 'panic', test_raise: 'unknown', test_fix: 'panic',
  });
  assert.strictEqual(rows[1].line, 'test_a.py:3: AssertionError: the answer is wrong');
  assert.deepStrictEqual(read('python', 'python-build.xml', 'test_b.py'), [{ test: '', class: 'build', line: "ModuleNotFoundError: No module named 'nope'" }]);
  assert.deepStrictEqual(read('python', 'python-syntax.xml', 'test_c.py'), [{ test: '', class: 'build', line: 'SyntaxError: invalid syntax' }]);
  assert.deepStrictEqual(RUNS.python.read('\n/usr/bin/python3: No module named pytest\n').map((r) => r.class), ['program']);
});

test('R4.e: each class of a row that is not red says what is wrong and what to do', () => {
  for (const [name, says] of Object.entries(T.CLASSES)) {
    const [w] = T.wrong([{ test: 'one', file: 'test/a.test.js', class: name, line: 'x' }]);
    if (says === null) assert.strictEqual(w, undefined); else assert.match(w.says, /^the test "one" in `test\/a\.test\.js` .*\(x\); expected .*; remedy: \S/, name);
  }
  assert.strictEqual(T.wrong([{ test: '', file: 'x', class: 'constructor', line: '' }]).length, 1, 'a class that nobody knows is not red');
});

// ---------- the run ----------

const ONE = "const test = require('node:test');\nconst assert = require('node:assert');\n";
// A project with a space in its path: one test that stands, and a hook that would run at each checkout.
function project() {
  const dir = path.join(tmp(), 'a project');
  fs.mkdirSync(path.join(dir, 'test'), { recursive: true });
  sh(['init', '-q', '-b', 'main', dir]);
  fs.writeFileSync(path.join(dir, 'sum.js'), 'exports.sum = (a, b) => a + b;\n');
  fs.writeFileSync(path.join(dir, 'test', 'sum.test.js'), `${ONE}const { sum } = require('../sum.js');\ntest('adds', () => assert.strictEqual(sum(1, 2), 3));\n`);
  sh(['add', '-A'], dir); sh(['commit', '-q', '-m', 'base'], dir);
  const hook = path.join(dir, '.git', 'hooks', 'post-checkout');
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, `#!/bin/sh\ntouch "${path.join(dir, 'hooked')}"\n`, { mode: 0o755 });
  return dir;
}
const left = (dir) => [sh(['worktree', 'list', '--porcelain'], dir).split('\n').filter((l) => l.startsWith('worktree')).length, sh(['status', '--porcelain'], dir), fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith('flow-red-')).length];

test('R4.e: a design whose tests each fail at their own check passes: a new file, a shell, and a test added to a file that stands', async () => {
  const dir = project();
  const patch = ['--- a/test/sum.test.js', '+++ b/test/sum.test.js', '@@ -3,2 +3,3 @@', " const { sum } = require('../sum.js');", " test('adds', () => assert.strictEqual(sum(1, 2), 3));", "+test('takes texts', () => assert.strictEqual(sum('1', '2'), 3));"].join('\n');
  const body = design([block('js test/new one.test.js', `${ONE}const { min } = require('../src/min.js');\ntest('min', () => assert.strictEqual(min(1, 2), 1));`), block('js src/min.js', 'exports.min = () => {};'), block('diff', patch)].join('\n\n'));
  const rows = await red(body, { dir });
  assert.deepStrictEqual(rows.map((r) => [r.test, r.file, r.class]), [['min', 'test/new one.test.js', 'check'], ['takes texts', 'test/sum.test.js', 'check']], 'the test that is green before and after does not count');
  assert.match(rows[0].line, /^new one\.test\.js:4: /);
  assert.deepStrictEqual(T.gaps(body, rows), []);
  assert.deepStrictEqual(left(dir), [1, '', 0], 'no worktree, no file and no hook is left');
});

test('R4.e: a test that passes, does not build, is there already or stands in no language of the run is refused by its name', async () => {
  const dir = project();
  const say = async (blocks) => T.gaps(design(blocks), await red(design(blocks), { dir })).join('\n');
  assert.match(await say(block('js test/a.test.js', `${ONE}test('green', () => {});\ntest('red', () => assert.ok(0));`)), /^the test "green" in `test\/a\.test\.js` passes before anything is built[^\n]*$/);
  assert.match(await say(block('js test/a.test.js', "require('../src/min.js');")), /`test\/a\.test\.js` does not build \(Error: Cannot find module '\.\.\/src\/min\.js'\).*empty shell/);
  assert.match(await say(block('js test/sum.test.js', 'x')), /`test\/sum\.test\.js` is there already/);
  assert.match(await say(block('ts test/a.test.ts', 'x')), /`test\/a\.test\.ts` is in no language/);
  assert.match(await say([block('js ../a.test.js', 'x'), block('js test/b.test.js', 'x')].join('\n')), /`\.\.\/a\.test\.js` is no path inside the project/);
  assert.match(await say(block('diff', '--- a/test/no.test.js\n+++ b/test/no.test.js\n@@ -1 +1 @@\n-a\n+b')), /`test\/no\.test\.js` cannot be patched \(.*No such file/);
  fs.symlinkSync(tmp(), path.join(dir, 'out')); sh(['add', '-A'], dir); sh(['commit', '-q', '-m', 'link'], dir);
  assert.match(await say(block('js out/a.test.js', 'x')), /no path inside/);
  assert.deepStrictEqual(left(dir), [1, '', 0]);
});

test('R4.e: a run that does not end is ended with all it started; it holds no token, and its temp files go with it', async () => {
  const dir = project();
  const pid = path.join(tmp(), 'pid');
  const slow = design(block('js test/a.test.js', `const c = require('child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' });\nrequire('fs').writeFileSync(${JSON.stringify(pid)}, String(c.pid));\nsetInterval(() => {}, 1000);`));
  assert.deepStrictEqual((await red(slow, { dir, limit: 1500 })).map((r) => r.class), ['timeout']);
  const gone = () => { try { process.kill(Number(fs.readFileSync(pid, 'utf8')), 0); return fs.readFileSync(`/proc/${fs.readFileSync(pid, 'utf8')}/stat`, 'utf8').includes(') Z'); } catch (e) { return true; } };
  assert.ok(gone(), 'its child is gone too');
  const was = process.env.GH_TOKEN;
  process.env.GH_TOKEN = 'secret';
  try {
    const rows = await red(design(block('js test/a.test.js', `${ONE}require('fs').mkdtempSync(require('os').tmpdir() + '/flow-');\ntest('no token', () => assert.strictEqual(process.env.GH_TOKEN, 'x'));`)), { dir });
    assert.deepStrictEqual(rows.map((r) => r.class), ['check']);
    assert.doesNotMatch(rows[0].line, /secret/);
  } finally { if (was === undefined) delete process.env.GH_TOKEN; else process.env.GH_TOKEN = was; }
  assert.deepStrictEqual(left(dir), [1, '', 0]);
});

test('R4.e: the worktree goes also after an error, and one that a crash left goes from the list at the next run', async () => {
  const dir = project();
  await assert.rejects(red(design(block('js test/a.test.js', 'x')), { dir, base: 'no-such-commit' }), /no-such-commit/);
  const lost = path.join(tmp(), 'lost');
  sh(['worktree', 'add', '-q', '--detach', lost], dir);
  fs.rmSync(lost, { recursive: true });
  await red(design(block('js test/a.test.js', `${ONE}test('x', () => assert.ok(0));`)), { dir });
  fs.rmSync(path.join(dir, 'hooked'), { force: true });
  assert.deepStrictEqual(left(dir), [1, '', 0]);
  assert.deepStrictEqual(await red(design(''), { dir: tmp() }), [], 'no test needs no checkout');
});

test('R4.e: a build\'s tests run where its branch began, also once the base has moved on', () => {
  const dir = project();
  const began = sh(['rev-parse', 'HEAD'], dir);
  sh(['checkout', '-q', '-b', 'work/X1'], dir); sh(['commit', '-q', '--allow-empty', '-m', 'work'], dir);
  sh(['checkout', '-q', 'main'], dir); sh(['commit', '-q', '--allow-empty', '-m', 'more'], dir);
  assert.strictEqual(startOf(dir, 'main', 'work/X1'), began);
  assert.strictEqual(startOf(dir, 'no-such-branch'), 'HEAD');
});

test('R4.e, R8.a: `red` says how each test of a card\'s text fails on the base, and its exit code whether that is right', async () => {
  const dir = project();
  const [red_, { caught }] = [require('../src/commands/red.js'), require('../src/commands/serve.js')];
  const file = path.join(tmp(), 'card.md');
  const was = process.env.FLOW_PROJECT;
  process.env.FLOW_PROJECT = dir;
  // The base is where the branch began: there the file of the test is not there yet.
  sh(['checkout', '-q', '-b', 'work/X1'], dir);
  fs.writeFileSync(path.join(dir, 'test', 'a.test.js'), 'built\n');
  sh(['add', '-A'], dir); sh(['commit', '-q', '-m', 'build'], dir);
  try {
    fs.writeFileSync(file, design(block('js test/a.test.js', `${ONE}test('one', () => assert.ok(0));`)));
    const good = await caught(red_, [file]);
    assert.deepStrictEqual([good.exit, good.out.trim().split('\n').length], [0, 1], good.out + good.err);
    assert.match(good.out, /^red: one in test\/a\.test\.js \(a\.test\.js:3: /);
    const later = await caught(red_, [file, '--base', 'HEAD', '--json']);
    assert.deepStrictEqual([later.exit, JSON.parse(later.out)], [1, [{ test: '', file: 'test/a.test.js', class: 'exists', line: '' }]]);
    fs.writeFileSync(file, design(''));
    const none = await caught(red_, [file]);
    assert.deepStrictEqual([none.exit, /brings no test/.test(none.out)], [1, true]);
  } finally { if (was === undefined) delete process.env.FLOW_PROJECT; else process.env.FLOW_PROJECT = was; }
  assert.strictEqual(left(dir)[0], 1);
});

test('R7.h: the rows that a job hands over have a bound, and what is wrong comes first', () => {
  const rows = [...Array(150)].map((x, i) => ({ test: `t${i}`, file: 'a', class: i === 149 ? 'pass' : 'check', line: 'x'.repeat(999) }));
  const got = brief(rows);
  assert.deepStrictEqual([got.length, got[0].class, got[0].line.length], [100, 'pass', 150]);
});

// ---------- a session hands in ----------

test('R4.e: a session\'s push runs the tests of its design before it writes, and check names a design that brings none', () => {
  const { project: session } = require('./project.js');
  const { body } = require('./fixtures/acts/github.js');
  const card = (check) => `${body.replace('Bottom line: 14 errors', `${check === null ? '' : `### Tests\n\n${block('js test/a.test.js', `${ONE}test('one', () => assert.ok(${check}));`)}\n\n`}Bottom line: 14 errors`)}\n## Versions\n\n| Version | Date | Event | By | What changed |\n|---|---|---|---|---|\n| v1 | 2026-12-22 | Design | | x |\n`;
  const p = session({ files: { 'flow.yaml': 'red_tests: on\n', 'green.md': card('true'), 'red.md': card('false'), 'none.md': card(null) } });
  sh(['add', 'flow.yaml'], p.root); sh(['commit', '-q', '-m', 'base'], p.root);
  const wrote = () => p.writes().filter((w) => !(w.method === 'POST' && /comments$/.test(w.path))).length;
  const no = p.flow(['push', '9', 'green.md']);
  assert.notStrictEqual(no.status, 0);
  assert.match(no.stderr, /the test "one" in `test\/a\.test\.js` passes before anything is built/);
  assert.strictEqual(wrote(), 0);
  assert.match(p.flow(['check', 'none.md', '--card', '9']).stdout, /the Design brings no test/);
  const yes = p.flow(['push', '9', 'red.md']);
  assert.strictEqual(yes.status, 0, yes.stderr);
  assert.ok(wrote() > 0);
  assert.deepStrictEqual(sh(['worktree', 'list'], p.root).split('\n').length, 1);
});
