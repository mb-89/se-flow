// The store of the page (SPEC R5.d, R5.i), over a small stand-in of IndexedDB: what goes in comes out, and a store that fails says so.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { open, MOST } = require('../src/page/store.js');

// fails: { open } or { write }: the error of it; { silent }: ms until it answers. seen.open: how many connections are open.
function browser(fails = {}) {
  const dbs = new Map(), seen = { open: 0, made: 0 }, later = queueMicrotask;
  globalThis.indexedDB = { open(name) {
    const r = {};
    (fails.silent ? (f) => setTimeout(f, fails.silent) : later)(() => {
      if (fails.open) { r.error = fails.open; r.onerror(); return; }
      const isNew = !dbs.has(name);
      if (isNew) dbs.set(name, new Map());
      const data = dbs.get(name);
      seen.open += 1;
      r.result = { createObjectStore() { seen.made += 1; }, close() { seen.open -= 1; }, transaction(store, mode) {
        const t = {}, now = new Map(data), ask = (f) => { const q = {}; later(() => { q.result = f(); }); return q; };
        const write = (f) => { if (mode !== 'readwrite') throw new Error('the store is read only'); return ask(f); };
        t.objectStore = () => ({ get: (k) => ask(() => now.get(k)), put: (v, k) => write(() => { now.set(k, v); return k; }), clear: () => write(() => { now.clear(); }) });
        setImmediate(() => { if (fails.write && mode === 'readwrite') { t.error = fails.write; t.onabort(); return; } data.clear(); for (const [k, v] of now) data.set(k, v); t.oncomplete(); });
        return t;
      } };
      if (isNew) r.onupgradeneeded();
      r.onsuccess();
    });
    return r;
  } };
  return seen;
}
const put = (s, k, v) => s.stateDo('readwrite', (st) => st.put(v, k)), get = (s, k) => s.stateDo('readonly', (st) => st.get(k));

test('R5.i: what the page saves is there at its next start, whole, and in no other store', async () => {
  const seen = browser(), card = { title: 'AB1 One', labels: ['se:package'] };
  await put(open('se-flow'), 'acme/proj#1', card);
  assert.deepStrictEqual(await get(open('se-flow'), 'acme/proj#1'), card);
  assert.strictEqual(await get(open('se-flow'), 'acme/proj#2'), undefined);
  assert.strictEqual(await get(open('se-flow-statistics'), 'acme/proj#1'), undefined);
  assert.deepStrictEqual(seen, { open: 0, made: 2 }, 'no connection stays open: another tab may need the store');
});

test('R5.l: a write that the browser refuses is an error, never a silent loss, and the connection closes', async () => {
  const seen = browser({ write: new Error('no room left') });
  await assert.rejects(put(open('se-flow'), 'a', 1), /no room left/);
  assert.strictEqual(await get(open('se-flow'), 'a'), undefined);
  assert.strictEqual(seen.open, 0);
});

test('R5.l: a browser that gives no store says why', async () => {
  browser({ open: new Error('storage is blocked') });
  await assert.rejects(get(open('se-flow'), 'a'), /storage is blocked/);
});

const ms = (n) => new Promise((ok) => setTimeout(ok, n));
const ask = (s, k, most) => s.askDb('readonly', (st) => st.get(k), most);
// How long it takes until a question is refused, or null where it is answered.
const refused = async (p) => { const from = Date.now(); try { await p; return null; } catch (e) { assert.match(e.message, /does not answer/); return Date.now() - from; } };

test('R5.l: a question that the database leaves without an answer counts as refused after a while, three seconds for the page', async () => {
  assert.strictEqual(MOST, 3000);
  const fails = { silent: 1000 };
  browser(fails);
  const s = open('se-flow', 60), first = await refused(ask(s, 'a'));
  assert.ok(first >= 50 && first < 400, 'after ' + first);
  const next = await refused(ask(s, 'a'));
  assert.ok(next !== null && next < 50, 'nobody waits for the next ones: ' + next);
});

test('R5.l: a database that answers in time again ends the silence; a question can have more time', async () => {
  const fails = { silent: 150 };
  browser(fails);
  const s = open('se-flow', 60);
  assert.strictEqual(await refused(ask(s, 'a', 1000)), null, 'the saved copy waits longer');
  assert.ok(await refused(ask(s, 'a')) !== null);
  fails.silent = 0;
  await refused(ask(s, 'a'));                 // asked all the same, and answered
  await ms(20);
  assert.strictEqual(await refused(ask(s, 'a')), null);
});

test('R5.l: what comes too late knows that nobody waits any more', async () => {
  browser({ silent: 100 });
  const s = open('se-flow', 40), heard = [];
  await refused(s.askDb('readonly', (st, late) => { heard.push(late()); return st.get('a'); }));
  await ms(150);
  assert.deepStrictEqual(heard, [true]);
});

test('R5.l: a tab that the browser stopped in the middle of a question gives the database its time anew', async () => {
  browser({ silent: 90 });
  const s = open('se-flow', 60), p = refused(ask(s, 'a'));
  for (const end = Date.now() + 160; Date.now() < end;); // the tab stands still
  assert.strictEqual(await p, null);
});
