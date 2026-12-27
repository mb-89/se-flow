// Which tests a change reaches, and when every test may run (touched.js, run-tests.js), over small made-up projects.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { tmp } = require('./tmp.js');
const { refsOf, select, UNTOUCHED, UNPROVEN, UNASKED } = require('../touched.js');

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
${Array.from({ length: 27 }, (_, k) => `test('filler ${k + 1}', () => {});`).join('\n')}
for (const t of tests) nodeTest('page: ' + t.name, () => { fs.appendFileSync(process.env.RAN, t.name.split(':')[0] + '\\n'); t.fn(); });
`;

const write = (root, files) => { for (const [f, t] of Object.entries(files)) { const p = path.join(root, f); if (t == null) fs.rmSync(p); else { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); } } };
function project(files = {}) {
  const root = tmp();
  sh(root, 'init', '-q', '-b', 'main');
  // The runner takes the folder it stands in, so the project holds a copy.
  for (const f of ['run-tests.js', 'touched.js', 'names.js']) fs.copyFileSync(path.join(TOOL, f), path.join(root, f));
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
  says(p, `2 not run: ${UNPROVEN}\n  test/page/run.cjs (2 of 30 cases), test/run.test.js\n`);
  says(p, '1 changed file that no test is proven to reach: src/page/p.js\n');
  write(root, { 'src/b.js': 'module.exports = 5;\n' });
  assert.deepStrictEqual(start(root).ran, ['b', 'two'], 'a case that uses what the changed file gives');
  sh(root, 'checkout', '-q', '.');
  const changed = (from, to) => { write(root, { 'test/page/run.cjs': PAGE.replace(from, to) }); return start(root).ran; };
  assert.deepStrictEqual(changed('open(); });', 'open(); open(); });'), ['one'], 'a changed case');
  assert.deepStrictEqual(changed('n * 2', 'n + n'), ['three', 'three', 'two'], 'a changed helper: the cases that use it, and each one of a loop');
});

// The cases that a change of the page's test file from `was` to `now` chooses, by their names.
function casesFor(was, now) {
  const root = tmp(), file = 'test/page/run.cjs';
  write(root, { [file]: now });
  return select(root, { files: [file], before: () => was }).run.flatMap((t) => t.cases);
}
const IN_CASE = (name, code) => `test('${name}', async (b, fake) => { ${code} });\n`;

test('R10.a: a name inside a helper is no name of the file: a helper that changes runs the cases that use the helper, and no others', () => {
  const others = IN_CASE('other', 'const f = (r) => r, g = 2; for (const k of [f]) k(g); await b.open(f);') + IN_CASE('reads', 'fake.log.filter((f) => f.g);');
  const helpers = {
    // The first form of a helper of a real change: it chose every case of the page's tests, 339 of them.
    'a parameter with a default': `const slow = (fake, n, f = null) => {
  let go;
  const held = new Promise((r) => { go = r; }), g = (r) => r.path.endsWith('/issues/' + n);
  fake.delayFn = (r) => (g(r) ? held : 0);
  fake.failFn = (r) => (g(r) ? f : null);
  return () => { fake.delayFn = null; go(); };
};`,
    'a parameter of a function': 'function slow(a, f = 0, ...g) { return f + a + g; }',
    'parameters taken apart': 'const slow = ({ a, f = 0 }, [b, g = 1] = []) => a + b + f + g;',
    'a variable of a function': 'const slow = () => { const a = 0, f = 1; let b, g = 2; return a + b + f + g; };',
    'a loop': 'const slow = () => { for (let k = 0, f = 1, g = 2; k < f; k++) return g; };',
    'a catch': 'const slow = () => { try { return 0; } catch ({ a, f = 1, g = 2 }) { return a + f + g; } };',
    'a function in a function': 'const slow = () => { const a = 0, g = 1; function f() { return a; } return [f, g]; };',
    'a text and a comment': "const slow = () => 'a, f = 0, g = 1'; // or b, f = 1, g = 2",
    'the key of a name that is taken apart': 'const { f: slow, g: { a = 0 } } = make();',
  };
  for (const [what, helper] of Object.entries(helpers)) {
    const page = (x) => `const make = () => ({});\n${x}\n\n${IN_CASE('uses it', 'slow(fake, 1);')}${others}`;
    assert.deepStrictEqual(casesFor(page(helper), page(helper.replace(/null;|0/, '7'))), ['uses it'], what);
  }
});

test('R10.a: a word that only looks like the name of a helper is no use of it', () => {
  const page = (n) => `const f = () => ${n};\nconst takes = (f) => f(1);\n${IN_CASE('uses it', 'return f();')}`;
  const others = {
    'a parameter': '[1].map((f) => f + 1);',
    'a parameter with a default, or taken apart': 'return ({ f = 1 }) => ([a, ...b] = [], f) => f;',
    'a variable of the case': 'const { a: f } = b; return f;',
    'a variable that stands further down': 'const g = () => f; const f = 1; return g;',
    'a loop': 'for (const f of [1]) b.open(f);',
    'a loop with no brackets': 'for (let f = 0; f < 3; f++) if (f) b.open(f); else b.shut(f);',
    'a catch': 'try { b.open(); } catch (f) { b.shut(f); }',
    'a function': 'function f() { return 1; } return f();',
    'the own name of a function': 'return function f() { return f; };',
    'a class': 'class f { g() { return f; } } return new f();',
    'a key': 'b.open({ f: 1, g: 2 });',
    'a method': "return { f() { return 1; }, get g() { return 2; }, async 'h'() {} };",
    'a member of a class': 'return class { f = 1; static g() { return 2; } };',
    'a property': 'return b.f + fake?.f;',
    'a text': "return 'f' + \"f\" + `f ${b.f}`;",
    'a comment': 'b.open(); /* f() */ // f()\n',
    'a pattern': "return /[/'\"`] f/.test(b) ? 1 : 4 / 2;",
    'a label': 'f: for (;;) { break f; }',
    'a helper with such a parameter': 'takes(b);',
  };
  for (const [what, code] of Object.entries(others)) assert.deepStrictEqual(casesFor(page(1) + IN_CASE('other', code), page(2) + IN_CASE('other', code)), ['uses it'], what);
});

test('R10.a: a real use of a helper counts, however it is written', () => {
  const uses = {
    'in ${ } of a text': 'return `a ${b ? `${f}` : 1} b`;',
    'as a default': 'return (a = f) => a;',
    'as a default of what is taken apart': 'const { a = f } = b; return a;',
    'as a short key': 'return { f };',
    'as a key in brackets': 'return { [f]: 1 };',
    'as the value of a key': 'return { a: f };',
    'spread': 'return [...f];',
    'beside an inner name': '[1].map((f) => f); return f;',
    'before a block that has the name': '{ const f = 1; b.open(f); } return f;',
    'after a loop that has the name': 'for (const f of [1]) b.open(f); f();',
    'after a loop with no brackets, and no sign at its end': 'for (const f of [1]) b.open(f)\n  f();',
    'after a division': 'return 4 / f / 2;',
    'after a pattern': "return /'/.test(b) && f;",
    'after a pattern that follows a block': "if (b) { b.open(); } /'/.test(b); return f;",
    'after a pattern that follows a condition': "if (b) /'/.test(b); return f;",
    'after a function with no sign at its end': 'const g = (f) => f\n  return f;',
    'beside a function that has it as its own name': 'const g = function f() {}; return f;',
    'beside a key that is taken apart': 'const { f: a } = b; return f;',
    'as a choice': 'return b ? f : 1;',
    'as a case': 'switch (b) { case f: return 1; default: return 2; }',
    'as what a class stands on': 'return class extends f {};',
    'in a method': 'return { a() { return f; } };',
    'with a new value': 'f = 3;',
    'through a helper': 'return over();',
  };
  const page = (n) => `let f = ${n}; const g = 1;\nconst over = () => f;\n${IN_CASE('other', 'return g;').replace('return g;', 'return 1;')}`;
  for (const [what, code] of Object.entries(uses)) assert.deepStrictEqual(casesFor(page(1) + IN_CASE('uses it', code), page(2) + IN_CASE('uses it', code)), ['uses it'], what);
  const names = {
    'the second statement of a line': ['const a = 1; const f = 1;', 'const a = 1; const f = 2;'],
    'a further name of a line': ['const a = 1, f = 1;', 'const a = 1, f = 2;'],
    'a name that is taken apart': ['const { a: [f] } = { a: [1] };', 'const { a: [f] } = { a: [2] };'],
    'a class': ['class f { a() { return 1; } }', 'class f { a() { return 2; } }'],
    'a helper that goes on at the left edge': ['const f = [1]\n.map(() => 1);', 'const f = [1]\n.map(() => 2);'],
    'a helper with a text over lines': ['const f = () => `\na\n`;', 'const f = () => `\nb\n`;'],
  };
  for (const [what, [was, now]] of Object.entries(names)) {
    const cases = `\n${IN_CASE('uses it', 'return f;')}${IN_CASE('other', 'return b;')}`;
    assert.deepStrictEqual(casesFor(was + cases, now + cases), ['uses it'], what);
  }
});

test('R10.a: a change that takes something away reaches the cases that had it; a comment or a space reaches none', () => {
  const cases = IN_CASE('uses it', 'return f();') + IN_CASE('other', 'return b;');
  assert.deepStrictEqual(casesFor(`const f = () => 1;\n${cases}`, cases), ['uses it'], 'a helper that is gone');
  assert.deepStrictEqual(casesFor(`setUp();\n${cases}`, cases), ['uses it', 'other'], 'a part that belonged to every case');
  assert.deepStrictEqual(casesFor(`const f = () => 1;\n${cases}`, `// New.\nconst f = () =>  1; // The same.\n${cases.replace('b;', 'b; // Too.\n')}`), []);
});

test('R10.a: each case in a loop counts by itself, and the loop belongs to all of them', () => {
  const page = (one, two, loop, f) => `const f = () => ${f};
for (const how of ['up', 'down']) {
  const to = ${loop};
  test('one: ' + how, () => { ${one}; });

  test('two: ' + how, () => { f(to); ${two}; });
}
if (process.env.X) { test('three', () => {}); }
`;
  const was = page(1, 1, 1, 1);
  assert.deepStrictEqual(casesFor(was, page(2, 1, 1, 1)), ['one: .*']);
  assert.deepStrictEqual(casesFor(was, page(1, 2, 1, 1)), ['two: .*']);
  assert.deepStrictEqual(casesFor(was, page(1, 1, 2, 1)), ['one: .*', 'two: .*']);
  assert.deepStrictEqual(casesFor(was, page(1, 1, 1, 2)), ['two: .*'], 'the second one uses the helper');
});

test('R10.a: a file is loaded and named by code, not by a text or a comment', () => {
  // `join` and `load` stand apart, as above.
  const refs = (code) => refsOf(code.replace(/join/g, 'path.join').replace(/load/g, `req${'uire'}`), 'test/x.test.js');
  const none = { loads: [], names: [] };
  assert.deepStrictEqual(refs("// load('./a.js') and join(__dirname, 'a.md')\nconst t = \"load('./b.js'); join(__dirname, 'b.md')\";"), none);
  assert.deepStrictEqual(refs("const { a } = load('./a.js'), b = `${load('./b.js')}`;").loads, ['test/a.js', 'test/b.js']);
  assert.deepStrictEqual(refs("const root = join(__dirname, 'in');\nconst g = (a = b(1), root) => join(root, 'x.md');"), { loads: [], names: ['test/in'] }, 'a parameter has the name');
  assert.deepStrictEqual(refs("const root = join(__dirname, 'in');\nconst g = (root) => root;\njoin(root, 'x.md');").names, ['test/in', 'test/in/x.md'], 'a parameter elsewhere has the name');
  assert.deepStrictEqual(refs("var root = b;\nvar root = join(__dirname, 'in');\njoin(root, 'x.md');").names, ['test/in'], 'two values');
  assert.throws(() => refsOf('const a = (1;', 'test/x.test.js'), /test\/x\.test\.js cannot be read as JavaScript: line 1: .*; expected .*; remedy: node --check test\/x\.test\.js/);
});

test('R10.c: --list names each test and each case, and runs none', () => {
  const root = project({ 'test/page/run.cjs': PAGE });
  write(root, { 'src/b.js': '\n' });
  const r = start(root, ['--list']);
  assert.deepStrictEqual([r.code, r.ran], [0, []], r.said);
  says(r, '  test/page/run.cjs: two: counts\n');
  says(r, '  test/page/run.cjs: one: opens, it\'s (all)\n');
});

test('R10.d: a choice of more than a set share of the page\'s cases starts nothing, also no other test, and says why, how to see them and how to run single ones', () => {
  const root = project({ 'test/page/run.cjs': PAGE });
  const uses = (n) => { let k = 0; return PAGE.replace('n * 2', 'n + n').replace(/=> \{\}\);/g, (x) => (k++ < n ? '=> { twice(1); });' : x)); };
  write(root, { 'test/page/run.cjs': uses(1) });
  const most = start(root);
  assert.deepStrictEqual([most.code, most.ran], [0, ['filler 1', 'three', 'three', 'two']], `3 of 30 are a tenth: ${most.said}`);
  says(most, '  3 cases: it uses twice, which changed\n  1 case: its own text changed\n');
  write(root, { 'test/page/run.cjs': uses(2), 'src/a.js': '\n' });
  const r = start(root);
  assert.deepStrictEqual([r.code, r.ran], [1, []], r.said);
  says(r, '2 of 5 test files chosen (');
  says(r, 'tests: nothing was started: 4 of 30 page cases would start. Why they were chosen; one case can have more than one reason:\n  4 cases: it uses twice, which changed\n  2 cases: its own text changed\nexpected at most 3 in one run (10 %); remedy:\n');
  says(r, '  node run-tests.js --list ');
  says(r, '  node run-tests.js --case "part of its name" ');
  says(r, '  node run-tests.js test/a.test.js   runs the other tests');
  assert.deepStrictEqual(start(root, ['test/a.test.js']).ran, ['a'], 'the way that it names');
  const list = start(root, ['--list']);
  assert.deepStrictEqual([list.code, list.ran], [0, []], '--list says it, and is no failure');
  says(list, '  test/page/run.cjs: filler 2\n');
  says(list, 'Without --list nothing would start: 4 of 30 page cases would start; expected at most 3 in one run (10 %).');
  write(root, { 'test/page/run.cjs': PAGE.replace("'page: '", "'the page: '") });
  const every = start(root);
  assert.deepStrictEqual([every.code, every.ran], [1, []], 'a part without a name belongs to every case');
  assert.match(every.said, /30 cases: line \d+ belongs to every case, and changed/);
});

test('R10.d: the count is of what starts by the names: a case whose whole name is a variable would start each one', () => {
  const page = PAGE.replace('\nfor (const how', "\nfor (const name of ['x', 'y']) test(name, () => {});\nfor (const how");
  const root = project({ 'test/page/run.cjs': page });
  write(root, { 'test/page/run.cjs': page.replace("test(name, () => {});", 'test(name, () => { open(); });') });
  const r = start(root);
  assert.deepStrictEqual([r.code, r.ran], [1, []], r.said);
  says(r, '31 of 31 page cases would start');
});

test('R10.d: a release is the only exception, and only where every test is asked for', () => {
  const root = project({ 'test/page/run.cjs': PAGE });
  sh(root, 'checkout', '-q', '-b', 'release');
  assert.strictEqual(start(root, ['--every', 'test/page/run.cjs']).ran.length, 31);
  write(root, { 'test/page/run.cjs': PAGE.replace("'page: '", "'the page: '") });
  for (const args of [[], ['--case', 'filler']]) { const r = start(root, args); assert.deepStrictEqual([r.code, r.ran], [1, []], r.said); }
});

test('R10.e: --case runs the cases that it names, touched or not, says first which, and falls under the same share', () => {
  const root = project({ 'test/page/run.cjs': PAGE });
  const r = start(root, ['--case', "opens, it's (all)"]);
  assert.deepStrictEqual([r.code, r.ran], [0, ['one']], r.said);
  assert.ok(r.said.startsWith("1 case of 30 in test/page/run.cjs by name, touched or not; one in a loop counts once:\n  one: opens, it's (all)\n"), r.said);
  assert.deepStrictEqual(start(root, ['--case=two', '--case', 'one:']).ran, ['one', 'two'], 'more than one');
  assert.deepStrictEqual(start(root, ['--case', 'page: three: goes up now']).ran, ['three', 'three'], 'a whole name as a run shows it: the loop of this case');
  const list = start(root, ['--list', '--case', 'two']);
  assert.deepStrictEqual([list.code, list.ran], [0, []]);
  says(list, '  two: counts\n');
  const many = start(root, ['--case', 'filler']);
  assert.deepStrictEqual([many.code, many.ran], [1, []], many.said);
  says(many, 'nothing was started: 27 of 30 page cases would start');
  says(many, '  27 cases: you named it\n');
  const refused = (args, what) => { const x = start(root, args); assert.deepStrictEqual([x.code, x.ran], [1, []], x.said); assert.match(x.said, what); };
  refused(['--case', ''], /--case has no name; expected .*; remedy: .*--list/);
  refused(['--case', ' '], /--case has no name/);
  refused(['--case='], /--case has no name/);
  refused(['--case'], /--case has no name/);
  refused(['--case', 'two', '--case', 'nope'], /--case "nope" fits no case; expected .*; remedy: .*--list/);
  refused(['--case', 'two', 'test/a.test.js'], /--case stands beside test\/a\.test\.js; expected .*; remedy: /);
  refused(['--case', 'two', '--every'], /--case stands beside --every; expected .*; remedy: /);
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
