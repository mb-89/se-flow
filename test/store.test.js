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
const { folder, put } = require('../src/node/local/folder.js');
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
    return { open: async (from) => (from === 'page' ? remote(program.address, { every: 30 }) : at(from)), edit: async (n, text) => fs.writeFileSync(path.join(dir, `${n}.md`), text), end: () => program.close() };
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
  assert.strictEqual(file, 'issue: 4\ntitle: Issue 4\nstate: open\nlabels: a, b\nblocked by: 2\ncreated: 2026-12-24T12:00:00.000Z\nupdated: 2026-12-24T12:00:00.000Z\nlast comment: 0\n%% text\nx\n\n%% end\n');
  assert.deepStrictEqual(fs.readdirSync(dir), ['4.md'], 'and nothing else stays there');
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

test('R10.b: programs that are killed at any moment of a write lose nothing that they were told is in, and leave no half', async () => {
  const dir = tmp(), N = 3;
  await store.open(folder(dir), { from: 'command' }).write([1, 2, 3].map((n) => issue(n)));
  // Each writes the three issues again and again, says what went in, and dies at one of its calls to the disk.
  const code = `const fs = require('fs'); let left = Number(process.argv[2]);
    for (const k of ['openSync', 'writeFileSync', 'fsyncSync', 'renameSync', 'linkSync', 'rmSync', 'readFileSync']) { const f = fs[k]; fs[k] = (...a) => { if (left-- === 0) process.kill(process.pid, 'SIGKILL'); return f(...a); }; }
    const S = require(${JSON.stringify(path.join(__dirname, '../src/store/store.js'))}), { folder } = require(${JSON.stringify(path.join(__dirname, '../src/node/local/folder.js'))});
    (async () => { const s = S.open(folder(${JSON.stringify(dir)}), { from: 'command' });
      for (let k = 0; ; k += 1) { const { issues } = await s.list(); const w = process.argv[1] + '.' + k; for (const i of issues) S.say(i, w); try { await s.write(issues); fs.writeSync(1, w + '\\n'); } catch (e) { if (!e.changed) { fs.writeSync(1, 'ERROR ' + e.message + '\\n'); process.exit(1); } } } })();`;
  const run = (name, calls) => new Promise((ok) => { let out = ''; const c = spawn(process.execPath, ['-e', code, name, String(calls)], { stdio: ['ignore', 'pipe', 'inherit'] }); c.stdout.on('data', (d) => { out += d; }); c.on('close', () => ok(out.split('\n').filter(Boolean))); });
  const told = [];
  for (let round = 0; round < 12; round += 1) told.push(...(await Promise.all(Array.from({ length: N }, (_, k) => run(`r${round}w${k}`, 60 + round * 7 + k * 31)))).flat());
  assert.deepStrictEqual(told.filter((l) => l.startsWith('ERROR')), []);
  assert.ok(told.length > 20, `${told.length} writes went in`);
  const s = store.open(folder(dir), { from: 'command' });
  const { issues, broken } = await s.list();
  assert.deepStrictEqual(broken, []);
  const [a, ...others] = issues.map((i) => i.comments.map((c) => c.body));
  for (const b of others) assert.deepStrictEqual(b, a, 'the three always went in together');
  assert.strictEqual(new Set(a).size, a.length);
  assert.deepStrictEqual(told.filter((w) => !a.includes(w)), []);
  assert.deepStrictEqual(fs.readdirSync(dir).filter((f) => !/^\d\.md$/.test(f)), [], 'and what the dead ones left is gone');
});

// The words of a lock: of a program that has ended, unless `more` says it in another way.
async function lockOf(more = {}) {
  const dir = tmp(), code = `require(${JSON.stringify(path.join(__dirname, '../src/node/local/folder.js'))}).folder(${JSON.stringify(dir)}).one(1); process.kill(process.pid, 'SIGKILL')`;
  // A true one, taken from a program in the middle of its work.
  const c = spawn(process.execPath, ['-e', `const fs = require('fs'), f = fs.readdirSync, r = fs.readFileSync; fs.readFileSync = (p, ...a) => { if (/write\\.json$/.test(p)) { process.kill(process.pid, 'SIGKILL'); } return r(p, ...a); }; ${code}`]);
  await new Promise((ok) => { c.on('close', ok); });
  const [host, pid, id, since] = fs.readFileSync(path.join(dir, 'lock'), 'utf8').split(' ');
  return Object.values({ host, pid, id, since, ...more }).join(' ');
}

test('R10.b: the lock of a dead program goes, also where another one has its number now', async () => {
  for (const owner of [await lockOf(), await lockOf({ pid: process.pid }), ...(process.platform === 'linux' ? [await lockOf({ pid: process.ppid })] : [])]) {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'lock'), owner);
    fs.writeFileSync(path.join(dir, '4.md.77.new'), 'half');
    assert.deepStrictEqual(await store.open(folder(dir, { wait: 1000 }), { from: 'command' }).list(), { issues: [], broken: [] }, owner);
    assert.deepStrictEqual(fs.readdirSync(dir), []);
  }
});

test('R10.b: what a program left that died just before it had the lock goes with the next one, and what a living one has stays', async () => {
  const dir = tmp(), at = (id) => path.join(dir, `lock.${id}.own`), old = new Date(Date.now() - 120000);
  const since = fs.existsSync('/proc') ? fs.readFileSync(`/proc/${process.ppid}/stat`, 'utf8').replace(/^.*\) /s, '').split(' ')[19] : '-';
  fs.writeFileSync(at('dead'), await lockOf());
  fs.writeFileSync(at('lives'), await lockOf({ pid: process.ppid, since }));
  for (const id of ['empty-old', 'empty-new']) fs.writeFileSync(at(id), '');
  fs.utimesSync(at('empty-old'), old, old);
  await store.open(folder(dir), { from: 'command' }).list();
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['lock.empty-new.own', 'lock.lives.own']);
});

test('R10.b: the lock of a program that lives, or that nobody here can know, is left alone, and the refusal says what to do', async () => {
  const dir = tmp(), lock = path.join(dir, 'lock'), s = store.open(folder(dir, { wait: 100 }), { from: 'command' });
  const died = await lockOf(), since = fs.existsSync('/proc') ? fs.readFileSync(`/proc/${process.ppid}/stat`, 'utf8').replace(/^.*\) /s, '').split(' ')[19] : '-';
  for (const owner of [await lockOf({ pid: process.ppid, since }), await lockOf({ host: 'another-machine/linux' }), 'what is this']) {
    fs.writeFileSync(lock, owner);
    await assert.rejects(s.list(), (e) => e.message.includes(owner) && /in use.*expected.*remedy: .*delete the file/.test(e.message));
    assert.strictEqual(fs.readFileSync(lock, 'utf8'), owner);
  }
  // Another one is taking the lock of the dead one away at this moment.
  fs.writeFileSync(lock, died);
  fs.writeFileSync(`${lock}.${died.split(' ')[2]}`, await lockOf({ pid: process.ppid, since }));
  await assert.rejects(s.list(), /in use/);
  assert.strictEqual(fs.readFileSync(lock, 'utf8'), died);
});

test('R10.b: a write of several issues that began counts, whatever the disk says then, and it takes no words of a person away', async () => {
  const dir = tmp(), s = store.open(folder(dir), { from: 'command' });
  const both = await s.write([issue(1), issue(2)]);
  const rename = fs.renameSync;
  fs.renameSync = (a, b) => { if (b.endsWith('2.md')) throw Object.assign(new Error('no space'), { code: 'ENOSPC' }); return rename(a, b); };
  try { await s.write(both.map((i) => ({ ...i, title: 'After' }))); } finally { fs.renameSync = rename; }
  assert.ok(fs.existsSync(path.join(dir, 'write.json')));
  fs.appendFileSync(path.join(dir, '2.md'), 'my own words\n');
  assert.deepStrictEqual((await s.list()).issues.map((i) => i.title), ['After', 'After']);
  const [mine] = fs.readdirSync(dir).filter((f) => /^2\.by-hand-\d+\.txt$/.test(f));
  assert.match(fs.readFileSync(path.join(dir, mine), 'utf8'), /Issue 2[\s\S]*my own words/);
  assert.ok(!fs.existsSync(path.join(dir, 'write.json')));
});

test('R10.b: a write waits while the system refuses to replace a file that is open', () => {
  const file = path.join(tmp(), 'x');
  let n = 0;
  put(file, 'new', (a, b) => { n += 1; if (n < 3) throw Object.assign(new Error('busy'), { code: 'EPERM' }); fs.renameSync(a, b); });
  assert.deepStrictEqual([n, fs.readFileSync(file, 'utf8')], [3, 'new']);
});

test('R10.b: a file that is no issue of the tool is left alone', async () => {
  const dir = tmp();
  for (const f of ['notes.md', '1 (copy).md', '01.md', '3.txt']) fs.writeFileSync(path.join(dir, f), 'mine');
  const s = store.open(folder(dir), { from: 'command' });
  assert.deepStrictEqual(await s.list(), { issues: [], broken: [] });
  // A folder with the name of an issue is named as broken, and hides no other one.
  fs.mkdirSync(path.join(dir, '3.md'));
  await s.write([issue(1)]);
  const { issues, broken } = await s.list();
  assert.deepStrictEqual([issues.map((i) => i.number), broken.map((b) => b.number)], [[1], [3]]);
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
    const long = await ask(port, { headers: good, method: 'POST', body: 'x'.repeat(17 * 1024 * 1024) });
    assert.strictEqual(long.status, 413);
    assert.match(JSON.parse(long.text).error, /too long; expected at most 16 MB/);
  } finally { await program.close(); }
  await assert.rejects(serve(store.open(k, { from: 'command' })), /this store is open from the command; expected one from the page; remedy: /);
});

test('R10.d: a page whose program started again, with a new key, hears that its address is no longer good', async () => {
  const k = memory(), first = await serve(store.open(k, { from: 'page' }));
  const port = Number(new URL(first.address).port);
  await assert.rejects(serve(store.open(k, { from: 'page' }), { port }), /is in use; expected a free one; remedy: /);
  let lost;
  const told = new Promise((ok) => { lost = ok; });
  await remote(first.address, { every: 20, lost }).watch(() => {});
  await first.close();
  const second = await serve(store.open(k, { from: 'page' }), { port });
  try { assert.match((await told).message, /the key is not the one of this program; expected .*remedy: open that address/); } finally { await second.close(); }
  assert.throws(() => remote(`http://127.0.0.1:${port}/`), /has no key; expected .*remedy: /);
});
