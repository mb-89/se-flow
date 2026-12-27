// Which tests a change reaches, and when every test may run (touched.js, run-tests.js), over small made-up projects.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { tmp } = require('./tmp.js');
const { refsOf, UNTOUCHED, UNRUN, UNPROVEN, UNTIED, UNASKED } = require('../touched.js');
const { outlines, sha } = require('../outline.js');
const { openTies } = require('../ties.js');

delete process.env.FLOW_TESTS_TIES; // each made-up project keeps its ties in its own .git

const TOOL = path.join(__dirname, '..');
const sh = (root, ...args) => { const r = spawnSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { encoding: 'utf8' }); assert.strictEqual(r.status, 0, r.stderr); return r.stdout.trim(); };

// A test file of the made-up project says its name when it runs. `load` stands apart from its bracket, for this file would load it itself.
const load = (f) => `req${'uire'}('${f}');\n`;
const TEST = (name, code = '') => `${code}${load('node:test')}${load('node:fs')}${load('node:fs').replace(/;\n/, '')}.appendFileSync(process.env.RAN, '${name}\\n');\n`;
const PATH = `const path = ${load('node:path')}`;
const FILES = {
  'README.md': 'A text.\n',
  'flow.json': '{}\n',
  '.gitignore': 'flow.html\n',
  'flow.html': 'built\n',
  'src/a.js': `${load('./deep')}`,
  'src/deep.js': 'module.exports = 1;\n',
  'src/b.js': 'module.exports = 2;\n',
  'src/page/p.js': 'module.exports = 3;\n',
  'test/a.test.js': TEST('a', load('../src/a.js')),
  'test/b.test.js': TEST('b', load('../src/b.js')),
  'test/text.test.js': TEST('text', `${PATH}path.join(__dirname, 'fixtures', 'x.md');\n`),
  'test/fixtures/x.md': 'x\n',
  'test/run.test.js': TEST('run', `${PATH}path.join(__dirname, '..', 'flow.html');\n`),
};
const PAGE = `const nodeTest = ${load('node:test')}const fs = ${load('node:fs')}${PATH}
const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const B = ${load('../../src/b.js')}const HTML = path.join(__dirname, '..', '..', 'flow.html');
function open() { return HTML; }
const twice = (n) => n * 2;

test('one: opens, it\\'s (all)', () => { open(); });
test("two: counts", () => { open(); return twice(B); });
for (const how of ['up', 'down']) {
  test(\`three: goes \${how}\` + ' now', () => { twice(1); });
}

for (const t of tests) nodeTest('page: ' + t.name, () => { fs.appendFileSync(process.env.RAN, t.name.split(':')[0] + '\\n'); t.fn(); });
`;

const write = (root, files) => { for (const [f, t] of Object.entries(files)) { const p = path.join(root, f); if (t == null) fs.rmSync(p); else { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); } } };
function project(files = {}) {
  const root = tmp();
  sh(root, 'init', '-q', '-b', 'main');
  // The runner takes the folder it stands in, so the project holds a copy.
  for (const f of ['run-tests.js', 'touched.js', 'reached.js', 'ties.js', 'outline.js']) fs.copyFileSync(path.join(TOOL, f), path.join(root, f));
  fs.mkdirSync(path.join(root, 'test'));
  fs.copyFileSync(path.join(TOOL, 'test', 'built.js'), path.join(root, 'test', 'built.js'));
  write(root, { ...FILES, ...files });
  sh(root, 'add', '-A');
  sh(root, 'commit', '-q', '-m', 'one');
  sh(root, 'checkout', '-q', '-b', 'work');
  return root;
}
// What `node run-tests.js <args>` does there: { code, ran: the tests that ran, said }.
function start(root, args = [], more = {}) {
  const log = path.join(tmp(), 'ran');
  fs.writeFileSync(log, '');
  const env = { ...process.env, RAN: log, FLOW_TESTS_BASE: '', ...more };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, ['run-tests.js', ...args], { cwd: root, encoding: 'utf8', env });
  return { code: r.status, ran: fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).sort(), said: r.stdout + r.stderr };
}
const says = (r, line) => assert.ok(r.said.includes(line), `expected: ${line}\nsaid: ${r.said}`);

test('R10.a, R10.c: a changed source runs the tests that load it, over any number of files, and no other; each other one is named with its reason', () => {
  const root = project();
  write(root, { 'src/deep.js': 'module.exports = 9;\n' });
  const r = start(root);
  assert.deepStrictEqual([r.code, r.ran], [0, ['a']], r.said);
  says(r, '1 of 4 test files run (asked: all; 1 changed file)');
  says(r, `2 not run: ${UNTOUCHED}\n  test/b.test.js, test/text.test.js\n`);
  says(r, `1 not run: ${UNPROVEN}\n  test/run.test.js\n`);
  sh(root, 'commit', '-qam', 'two');
  assert.deepStrictEqual(start(root).ran, ['a'], 'a committed change counts as one that is not');
  write(root, { 'test/new.test.js': TEST('new') });
  assert.deepStrictEqual(start(root).ran, ['a', 'new'], 'a new test file runs, also before Git knows it');
});

test('R10.a, R10.c: a changed text runs none, and says so; one that a test names runs that test', () => {
  const root = project();
  write(root, { 'README.md': 'Another text.\n' });
  const r = start(root);
  assert.deepStrictEqual([r.code, r.ran], [0, []], r.said);
  says(r, `4 not run: ${UNTOUCHED}\n`);
  says(r, '1 changed file that no test is proven to reach: README.md\n');
  write(root, { 'test/fixtures/x.md': 'y\n' });
  assert.deepStrictEqual(start(root).ran, ['text']);
  assert.deepStrictEqual(start(project()).ran, [], 'no change runs none');
});

test('R10.a, R10.c: what runs is what is asked for AND what the change reaches', () => {
  const root = project();
  write(root, { 'src/a.js': '\n', 'src/b.js': '\n' });
  assert.deepStrictEqual(start(root).ran, ['a', 'b'], 'the ask for all');
  const r = start(root, ['test/a.test.js', 'test/text.test.js']);
  assert.deepStrictEqual(r.ran, ['a'], 'a named test that the change does not reach does not run');
  says(r, `1 not run: ${UNASKED}\n  test/b.test.js\n`);
  assert.deepStrictEqual(start(root, ['test']).ran, ['a', 'b'], 'a folder');
  const none = start(root, ['test/nope.test.js']);
  assert.deepStrictEqual([none.code, none.ran], [1, []]);
  assert.match(none.said, /test\/nope\.test\.js is no test; expected .*; remedy: /);
  assert.match(start(root, ['--all-of-them']).said, /--all-of-them is no option; expected .*; remedy: /);
});

test('R10.a: a deleted or renamed source reaches the test that still loads it; a deleted test is no test', () => {
  const root = project();
  write(root, { 'src/deep.js': null, 'test/b.test.js': null });
  const r = start(root);
  assert.strictEqual(r.code, 1, 'the test that loads it is red');
  says(r, '1 of 3 test files run');
  const other = project();
  sh(other, 'mv', 'src/deep.js', 'src/deeper.js');
  assert.match(start(other).said, /1 of 4 test files run/, 'the old name counts');
  write(other, { 'src/a.js': load('./deeper') });
  assert.deepStrictEqual(start(other).ran, ['a'], 'and the new one');
});

test('R10.a: a name counts where the text proves its file: a constant with one meaning, a folder, a folder with a name in quotes', () => {
  // `join` stands for the call: written out, it would tie this file to what these texts name.
  const names = (code) => refsOf(code.replace(/join/g, 'path.join'), 'test/x.test.js').names;
  assert.deepStrictEqual(names("const root = join(__dirname, '..');\njoin(root, 'workflows', 'a.yml');"), ['workflows/a.yml']);
  assert.deepStrictEqual(names("const root = join(__dirname, '..');\nconst f = (root) => join(root, 'flow.yaml');"), [], 'a name with two meanings');
  assert.deepStrictEqual(names("const root = tmp();\njoin(root, 'flow.yaml');"), []);
  assert.deepStrictEqual(names("join(__dirname, '..', 'src');"), ['src']);
  assert.deepStrictEqual(names("for (const f of ['a.js', 'b.js']) join(__dirname, '..', 'src', f);").filter((n) => /\.js$/.test(n)), ['src/a.js', 'src/b.js']);
  assert.deepStrictEqual(names("join(__dirname, '..', '..', 'x');"), [], 'outside the project');
});

test('R10.a, R10.c: of the page\'s tests the cases run that the change reaches; the others say that they only run flow.html', () => {
  const root = project({ 'test/page/run.cjs': PAGE });
  write(root, { 'src/page/p.js': '\n' });
  const p = start(root);
  assert.deepStrictEqual([p.code, p.ran], [0, []], p.said);
  says(p, `1 not run: ${UNPROVEN}\n  test/run.test.js\n`);
  says(p, `1 not run: ${UNTIED}\n  test/page/run.cjs (2 of 3 cases)\n`);
  says(p, '1 changed file that no test is proven to reach: src/page/p.js\n');
  write(root, { 'src/b.js': 'module.exports = 5;\n' });
  assert.deepStrictEqual(start(root).ran, ['b', 'two'], 'a case that uses what the changed file gives');
  sh(root, 'checkout', '-q', '.');
  const changed = (from, to) => { write(root, { 'test/page/run.cjs': PAGE.replace(from, to) }); return start(root).ran; };
  assert.deepStrictEqual(changed('open(); });', 'open(); open(); });'), ['one'], 'a changed case');
  assert.deepStrictEqual(changed('n * 2', 'n + n'), ['three', 'three', 'two'], 'a changed helper: the cases that use it, and each one of a loop');
  assert.deepStrictEqual(changed("'page: '", "'the page: '"), ['one', 'three', 'three', 'two'], 'a part without a name belongs to every case');
});

test('R10.c: --list names each test and each case, and runs none', () => {
  const root = project({ 'test/page/run.cjs': PAGE });
  write(root, { 'src/b.js': '\n' });
  const r = start(root, ['--list']);
  assert.deepStrictEqual([r.code, r.ran], [0, []], r.said);
  says(r, '  test/page/run.cjs: two: counts\n');
  says(r, '  test/page/run.cjs: one: opens, it\'s (all)\n');
});

test('R10.b: every test runs only in a release, on its branch or its tag; elsewhere the ask is refused, with cause, expectation and remedy', () => {
  const root = project();
  const refused = (what) => {
    const r = start(root, ['--every']);
    assert.deepStrictEqual([r.code, r.ran], [1, []], what);
    assert.match(r.said, /every test was asked for outside a release.*; expected .*release.*; remedy: node run-tests\.js/, what);
  };
  refused('a branch');
  sh(root, 'tag', 'v1.2.3');
  refused('a branch whose commit carries the tag of a release');
  sh(root, 'checkout', '-q', '--detach');
  const every = ['a', 'b', 'run', 'text'];
  assert.deepStrictEqual(start(root, ['--every']).ran, every, 'the tag of a release');
  assert.deepStrictEqual(start(root).ran, [], 'the ask for all stays the ask for what the change reaches');
  sh(root, 'tag', '-d', 'v1.2.3');
  sh(root, 'tag', 'v1');
  refused('another tag');
  sh(root, 'checkout', '-q', '-b', 'release');
  assert.deepStrictEqual(start(root, ['--every']).ran, every, 'the branch release');
  assert.deepStrictEqual(start(root, ['--every', 'test/a.test.js']).ran, ['a'], 'one job of the battery asks for its own file, touched or not');
});

test('R10.a: the change is what differs from the merge base with main, or with the base that is named; without one it refuses', () => {
  const root = project();
  write(root, { 'src/a.js': '\n' });
  sh(root, 'commit', '-qam', 'mine');
  const mine = sh(root, 'rev-parse', 'HEAD');
  sh(root, 'checkout', '-q', 'main');
  write(root, { 'src/b.js': '\n' });
  sh(root, 'commit', '-qam', 'main goes on');
  sh(root, 'checkout', '-q', 'work');
  assert.deepStrictEqual(start(root).ran, ['a'], 'what main got since is not my change');
  write(root, { 'test/fixtures/x.md': 'y\n' });
  assert.deepStrictEqual(start(root, [], { FLOW_TESTS_BASE: mine }).ran, ['text']);
  const r = start(root, [], { FLOW_TESTS_BASE: '0000000000000000000000000000000000000000' });
  assert.deepStrictEqual([r.code, r.ran], [1, []]);
  assert.match(r.said, /no common commit of HEAD and 0{40}; expected .*; remedy: /);
});

// The ties of the page's cases (R10.d), over a page of two functions, a text and a look. `one` runs tap, `two` runs idle.
const P = "const WORD = 'hi';\nfunction tap() { return WORD; }\nfunction idle() { return 2; }\nfunction never() { return 3; }\nmodule.exports = { tap, idle, never };\n";
const TIED = { 'test/page/run.cjs': PAGE, 'src/page/p.js': P, 'src/page/look.css': '.a { top: 0; }\n.b { top: 0; }\n' };
// Writes down, as a green run does, that the case ran these units of a file, in the text that the project has now.
function tie(root, name, ran) {
  openTies(root).keep(name, Object.fromEntries(Object.entries(ran).map(([f, names]) => {
    const text = fs.readFileSync(path.join(root, f), 'utf8'), units = outlines({ [f]: text })[f];
    return [f, { text: sha(text.trim()), units, ran: names.map((n) => units.findIndex((u) => u.name === n)) }];
  })));
}
const tied = () => { const root = project(TIED); tie(root, "R5.d: one: opens, it's (all)", { 'src/page/p.js': ['', 'tap'] }); tie(root, 'R5.d: two: counts', { 'src/page/p.js': ['', 'idle'] }); return root; };

test('R10.d, R10.c: a changed function runs the cases that Chromium saw run it, and no other; the log names it, and how many cases run it', () => {
  const root = tied();
  write(root, { 'src/page/p.js': P.replace('return WORD', 'return WORD + 1') });
  const r = start(root);
  assert.deepStrictEqual([r.code, r.ran], [0, ['one']], r.said);
  says(r, '2 page cases have ties. What changed in the page, and how many of them run it:\n  src/page/p.js: tap (changed): 1 case\n');
  says(r, `: ${UNRUN}\n  test/page/run.cjs (1 of 3 cases)\n`);
  assert.ok(!/untested|proven to reach: src/.test(r.said), r.said);
  assert.deepStrictEqual(start(root, ['test/a.test.js']).ran, [], 'only where it is asked for');
  write(root, { 'src/page/p.js': P.replace('return 2', 'return 4') });
  assert.deepStrictEqual(start(root).ran, ['two'], 'the other function');
});

test('R10.d, R10.c: a changed function that no case with ties runs selects none, and is named as untested', () => {
  const root = tied();
  write(root, { 'src/page/p.js': P.replace('return 3', 'return 4') });
  const r = start(root);
  assert.deepStrictEqual([r.code, r.ran], [0, []], r.said);
  says(r, '1 changed unit of the page is untested, for no case with ties runs it:\n  src/page/p.js: never (changed)\n');
  says(r, '1 changed file that no test is proven to reach: src/page/p.js\n');
});

test('R10.d, R10.c: a case with no ties yet does not run, and the log says so; --tie runs those that are named', () => {
  const root = project(TIED);
  tie(root, "R5.d: one: opens, it's (all)", { 'src/page/p.js': ['', 'tap'] });
  write(root, { 'src/page/p.js': P.replace('return WORD', 'return WORD + 1').replace('return 2', 'return 4') });
  const r = start(root);
  assert.deepStrictEqual(r.ran, ['one'], r.said);
  says(r, `1 not run: ${UNTIED}\n  test/page/run.cjs (1 of 3 cases)\n`);
  assert.deepStrictEqual(start(root, ['--tie', 'goes']).ran, ['three', 'three'], 'each one of a loop');
  assert.deepStrictEqual(start(root, ['--tie', "it's"]).ran, [], 'one with ties');
  const all = start(root, ['--tie']);
  assert.deepStrictEqual([all.code, all.ran], [1, []]);
  assert.match(all.said, /--tie names no case; expected .*; remedy: /);
});
