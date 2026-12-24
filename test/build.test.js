// The build keeps flow.html within its one size limit (SPEC R9.b; the person's decision of 21 Dec 2026: 5 MB).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { tmp } = require('./tmp.js');
const { build, checkMarks, put, MAX_BYTES } = require('../build.js');
const BUILT = require('./built.js');

test('R9.b: the size limit is one constant of build.js, 5 MB, and flow.html is within it', () => {
  assert.strictEqual(MAX_BYTES, 5 * 1024 * 1024);
  assert.ok(fs.statSync(BUILT).size <= MAX_BYTES);
});

test('R9.b: the build refuses a file over the limit, with cause, expectation and remedy, and writes nothing', () => {
  const file = BUILT;
  const before = fs.readFileSync(file, 'utf8');
  assert.throws(() => build(1000), /^Error: build: flow\.html would be \d+ bytes; expected at most 1000 \(MAX_BYTES, 5 MB: .*remedy: /);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), before, 'flow.html unchanged');
});

test('R9.b: a build that changes nothing writes nothing, and a change comes in one step', async () => {
  const dir = tmp();
  const file = path.join(dir, 'flow.html');
  put(file, 'one');
  fs.utimesSync(file, 1, 1);
  put(file, 'one');
  assert.strictEqual(fs.statSync(file).mtimeMs, 1000, 'the same text: the file is not written');
  // Another start has the file open while this build puts the next one: Windows refuses it for that time.
  const reader = spawn(process.execPath, ['-e', `const fs = require('fs'); const f = fs.openSync(process.argv[1], 'r');
    console.log('open'); setTimeout(() => console.log(fs.readFileSync(f, 'utf8')), 500)`, file], { stdio: ['ignore', 'pipe', 'inherit'] });
  let read = '';
  await new Promise((ok) => reader.stdout.on('data', (d) => { read += d; ok(); }));
  put(file, 'two');
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'two');
  await new Promise((ok) => reader.on('close', ok));
  assert.strictEqual(read, 'open\none\n', 'the reader keeps the whole old file');
  assert.deepStrictEqual(fs.readdirSync(dir), ['flow.html'], 'nothing is left beside it');
});

test('R9.b: a build waits while the system refuses to replace flow.html, and another build may be first', () => {
  const file = path.join(tmp(), 'flow.html');
  const refused = () => { throw Object.assign(new Error('open elsewhere'), { code: 'EPERM' }); };
  let calls = 0;
  put(file, 'one', (from, to) => (++calls < 3 ? refused() : fs.renameSync(from, to)));
  assert.deepStrictEqual([calls, fs.readFileSync(file, 'utf8')], [3, 'one']);
  put(file, 'two', () => { fs.writeFileSync(file, 'two'); refused(); });
  assert.deepStrictEqual(fs.readdirSync(path.dirname(file)), ['flow.html'], 'nothing is left beside it');
});

test('R9.b: a test file started without a built flow.html says so once, with the remedy', () => {
  const dir = path.join(tmp(), 'test');
  fs.mkdirSync(dir);
  fs.copyFileSync(path.join(__dirname, 'built.js'), path.join(dir, 'built.js'));
  const r = spawnSync(process.execPath, [path.join(dir, 'built.js')], { encoding: 'utf8' });
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /^Error: flow\.html is not there; expected .*; remedy: node build\.js$/m);
});

test('R9.b: the build refuses the mark that ends the page for node, and the ones that end the script for a browser', () => {
  const [page, script] = ['<p>A page</p>', 'const a = 1;'];
  checkMarks(page, script);
  assert.throws(() => checkMarks(`${page}*/`, script), /the page .* holds "\*\/".*expected .*remedy: /);
  for (const mark of ['--' + '>', '--!' + '>']) assert.throws(() => checkMarks(page, `${script} // ${mark}`), (e) => e.message.includes(`the script (the bundle of src/) holds "${mark}"`) && /expected .*remedy: /.test(e.message));
});

test('R9.a: the file alone in an empty folder gives its help in node, and leaves nothing beside it', () => {
  const dir = tmp();
  fs.copyFileSync(BUILT, path.join(dir, 'flow.html'));
  const r = spawnSync(process.execPath, ['flow.html', 'help'], { cwd: dir, encoding: 'utf8', env: { ...process.env, FLOW_CACHE: 'off' } });
  assert.deepStrictEqual([r.status, r.stderr], [0, '']);
  assert.match(r.stdout, /node flow\.html <command>[^]*\n  moves <issue> /);
  assert.deepStrictEqual(fs.readdirSync(dir), ['flow.html']);
});

test('R9.b: the values of the look stand in tokens.css only, each is read, and the build puts them into the page', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', 'page', f), 'utf8');
  const [tokens, look, page] = ['tokens.css', 'look.css', 'index.html'].map(read);
  assert.deepStrictEqual(look.replace(/\/\*[\s\S]*?\*\//g, '').match(/#[0-9a-f]{3,8}\b(?=[;, )])|\b(?:rgba?|hsl|light-dark|color-mix)\(/g), null, 'look.css holds no colour of its own');
  const names = [...tokens.matchAll(/^\s*(--[\w-]+):/gm)].map((m) => m[1]);
  const all = tokens + look + page + read('dictate.js');
  assert.deepStrictEqual(names.filter((n) => !new RegExp('var\\(' + n + '[,)]').test(all)), [], 'each value is read');
  const own = new Set([...all.matchAll(/(--[\w-]+):/g)].map((m) => m[1]));
  assert.deepStrictEqual([...new Set([...look.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]))].filter((n) => !own.has(n)), [], 'and each name that look.css reads is there');
  const built = fs.readFileSync(BUILT, 'utf8');
  assert.ok(built.includes('--signal: light-dark(') && !built.includes('<!--LOOK-->'), 'the built page has them');
});
