// The store of issues without GitHub (SPEC R10): the same cases for each adapter, and what only the folder and the program can do wrong.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { tmp } = require('./tmp.js');
const { cases } = require('./store-contract.js');
const store = require('../src/store/store.js');
const { memory } = require('../src/store/memory.js');
const { remote } = require('../src/store/remote.js');
const { folder } = require('../src/node/local/folder.js');
const { serve } = require('../src/node/local/program.js');

const issue = (number, more) => ({ number, title: `Issue ${number}`, body: 'x\n', labels: [], state: 'open', reason: null, blockedBy: [], comments: [], last: 0, version: null, ...more });

// Each adapter: a new place, with the way to end it.
const PLACES = {
  memory: async () => { const k = memory(); return { open: async (from) => store.open(k, { from }), edit: async (n, text) => k.swap([{ n, was: await k.one(n), text }]), end: async () => {} }; },
  folder: async () => { const dir = tmp(); return { open: async (from) => store.open(folder(dir, { every: 30 }), { from }), edit: async (n, text) => fs.writeFileSync(path.join(dir, `${n}.md`), text), end: async () => {} }; },
  // The page is at the other end of the program; the commands write into its folder beside it.
  'the folder through the program': async () => {
    const dir = tmp(), at = (from) => store.open(folder(dir, { every: 30 }), { from });
    const program = await serve(at('page'));
    return { open: async (from) => (from === 'page' ? remote(program.address) : at(from)), edit: async (n, text) => fs.writeFileSync(path.join(dir, `${n}.md`), text), end: () => program.close() };
  },
};
for (const [name, make] of Object.entries(PLACES)) {
  for (const c of cases) test(`R10.a: ${name}: ${c.name}`, async () => { const place = await make(); try { await c.run(place); } finally { await place.end(); } });
}

test('R10.b: the memory and the folder hold the same text of an issue', async () => {
  const dir = tmp(), k = memory(), now = () => Date.parse('2026-12-24T12:00:00Z');
  for (const keeper of [k, folder(dir)]) await store.open(keeper, { from: 'command', by: 'x', now }).write([issue(4, { blockedBy: [2], labels: ['a', 'b'] })]);
  const file = fs.readFileSync(path.join(dir, '4.md'), 'utf8');
  assert.strictEqual(file, await k.one(4));
  assert.strictEqual(file, 'issue: 4\ntitle: Issue 4\nstate: open\nlabels: a, b\nblocked by: 2\ncreated: 2026-12-24T12:00:00.000Z\nupdated: 2026-12-24T12:00:00.000Z\nlast comment: 0\n%% text\nx\n\n');
  assert.deepStrictEqual(fs.readdirSync(dir), ['4.md'], 'and nothing else stays there');
});

test('R10.b: a title or a label that would break the text is refused, and nothing is written', async () => {
  const s = store.open(memory(), { from: 'command' });
  await assert.rejects(s.write([issue(1, { title: 'a\nstate: closed' })]), /title has more than one line; expected one; remedy: /);
  await assert.rejects(s.write([issue(1, { labels: ['a,b'] })]), /has a comma; expected none.*remedy: /);
  assert.strictEqual(await s.read(1), null);
});

// ---------- the folder ----------

test('R10.b: programs that write into one folder at the same moment lose nothing', async () => {
  const dir = tmp();
  await store.open(folder(dir), { from: 'command' }).write([issue(1)]);
  const code = `const S = require(${JSON.stringify(path.join(__dirname, '../src/store/store.js'))}), { folder } = require(${JSON.stringify(path.join(__dirname, '../src/node/local/folder.js'))});
    (async () => { const s = S.open(folder(${JSON.stringify(dir)}), { from: 'command' });
      for (let k = 0; k < 15; k += 1) for (;;) { const i = await s.read(1); S.say(i, process.argv[1] + '.' + k); try { await s.write([i]); break; } catch (e) { if (!e.changed) throw e; } } })();`;
  const ends = await Promise.all(['a', 'b', 'c'].map((n) => new Promise((ok) => { spawn(process.execPath, ['-e', code, n], { stdio: 'inherit' }).on('close', ok); })));
  assert.deepStrictEqual(ends, [0, 0, 0]);
  const { comments } = await store.open(folder(dir), { from: 'command' }).read(1);
  assert.strictEqual(new Set(comments.map((c) => c.body)).size, 45);
  assert.deepStrictEqual(fs.readdirSync(dir), ['1.md']);
});

// The process number of a program that has ended.
const gone = () => new Promise((ok) => { const c = spawn(process.execPath, ['-e', '']); c.on('close', () => ok(c.pid)); });
const HOST = require('node:os').hostname().replace(/\s/g, '-');

test('R10.b: a program that died in the middle of a write of several issues leaves no half: the next one ends it', async () => {
  const dir = tmp(), s = store.open(folder(dir), { from: 'command' });
  const both = await s.write([issue(1), issue(2)]);
  const k = memory();
  await store.open(k, { from: 'command' }).write([issue(1, { title: 'After' }), issue(2, { title: 'After' })]);
  // It stood after the first of the two files, with its lock.
  fs.writeFileSync(path.join(dir, 'write.json'), JSON.stringify([{ n: 1, text: await k.one(1) }, { n: 2, text: await k.one(2) }]));
  fs.writeFileSync(path.join(dir, '1.md'), await k.one(1));
  fs.writeFileSync(path.join(dir, 'lock'), `${HOST} ${await gone()} some-id`);
  assert.deepStrictEqual((await s.list()).issues.map((i) => i.title), ['After', 'After']);
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['1.md', '2.md'], 'the lock of the dead one is gone too');
  await assert.rejects(s.write(both), /has changed/);
});

test('R10.b: the lock of a program that lives, or of another machine, is left alone, and the refusal says what to do', async () => {
  const dir = tmp(), lock = path.join(dir, 'lock'), s = store.open(folder(dir, { wait: 100 }), { from: 'command' });
  for (const owner of [`${HOST} ${process.ppid} an-id`, `another-machine ${await gone()} an-id`]) {
    fs.writeFileSync(lock, owner);
    await assert.rejects(s.list(), (e) => e.message.includes(owner) && /in use.*expected.*remedy: .*delete the file/.test(e.message));
    assert.strictEqual(fs.readFileSync(lock, 'utf8'), owner);
  }
});

test('R10.b: a file that is no issue of the tool is left alone', async () => {
  const dir = tmp();
  for (const f of ['notes.md', '1 (copy).md', '01.md', '3.txt']) fs.writeFileSync(path.join(dir, f), 'mine');
  assert.deepStrictEqual(await store.open(folder(dir), { from: 'command' }).list(), { issues: [], broken: [] });
});

// ---------- the program ----------

const ask = (port, { path: p = '/store/issues', method = 'GET', headers = {}, body } = {}) => new Promise((ok, no) => {
  const r = http.request({ host: '127.0.0.1', port, path: p, method, headers }, (res) => { let t = ''; res.on('data', (d) => { t += d; }); res.on('end', () => ok({ status: res.statusCode, text: t, headers: res.headers })); });
  r.on('error', no);
  r.end(body);
});

test('R10.d: the program answers this machine alone, and only who has the key, from its own address', async () => {
  const k = memory(), program = await serve(store.open(k, { from: 'page' }));
  try {
    const { port, origin, hash } = new URL(program.address);
    assert.match(program.address, /^http:\/\/127\.0\.0\.1:\d+\/#key=[\w-]{32}$/, 'the key stands where a browser sends it nowhere');
    const good = { authorization: `Bearer ${hash.slice(5)}` };
    assert.strictEqual((await ask(port, { headers: good })).status, 200);
    for (const [headers, status] of [[{}, 401], [{ authorization: 'Bearer x' }, 401], [{ ...good, origin: 'https://example.com' }, 403], [{ ...good, origin: 'null' }, 403], [{ ...good, host: `example.com:${port}` }, 403]]) {
      for (const method of ['GET', 'POST']) {
        const r = await ask(port, { method, headers, body: method === 'POST' ? JSON.stringify([issue(1)]) : undefined });
        assert.strictEqual(r.status, status, JSON.stringify(headers));
        assert.match(JSON.parse(r.text).error, /expected .*; remedy: /);
        assert.strictEqual(r.headers['access-control-allow-origin'], undefined);
      }
    }
    assert.strictEqual(await k.one(1), null, 'none of them wrote');
    assert.strictEqual((await ask(port, { headers: { ...good, origin } })).status, 200);
    assert.strictEqual((await ask(port, { headers: good, method: 'POST', body: 'x' })).status, 400);
    assert.strictEqual((await ask(port, { headers: good, path: '/' })).status, 404);
  } finally { await program.close(); }
  await assert.rejects(serve(store.open(k, { from: 'command' })), /this store is open from the command; expected one from the page; remedy: /);
});

test('R10.d: a page whose program started again hears of all issues, and an address without a key is refused', async () => {
  const k = memory(), first = await serve(store.open(k, { from: 'page' }));
  const port = Number(new URL(first.address).port);
  await assert.rejects(serve(store.open(k, { from: 'page' }), { port }), /is in use; expected a free one; remedy: /);
  const page = remote(first.address);
  await page.write([issue(1), issue(2)]);
  const headers = { authorization: `Bearer ${new URL(first.address).hash.slice(5)}` };
  assert.deepStrictEqual(JSON.parse((await ask(port, { headers, path: '/store/changes?since=another-start.5' })).text).numbers, [1, 2]);
  await first.close();
  assert.throws(() => remote(`http://127.0.0.1:${port}/`), /has no key; expected .*remedy: /);
});
