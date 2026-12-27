// Which tab sends the answers now (SPEC R5.l): src/page/claim.js, without a browser. `most` is short here.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { makeClaim, CLAIM, MOST } = require('../src/page/claim.js');
const { browser } = require('./outbox-world.js');

const ms = (n) => new Promise((ok) => setTimeout(ok, n));
const LONG = 300;
const tab = (b, { locks = true, most = LONG } = {}) => makeClaim({ db: b.db, lock: locks ? (o, f) => b.lock('outbox', o, f) : null, most });
const HOW = [['with locks', true], ['without locks', false]];
// Work that ends when the test says so.
const held = () => { const w = {}; w.done = new Promise((ok) => { w.end = ok; }); w.f = () => { w.on = true; return w.done; }; return w; };

test('R5.l: a tab that gives no sign keeps the claim for 90 seconds', () => { assert.strictEqual(MOST, 90000); });

for (const [how, locks] of HOW) {
  test('R5.l: tabs that start at once work one after the other, and leave no claim: ' + how, async () => {
    const b = browser(), log = [];
    const all = await Promise.all([1, 2, 3].map((n) => tab(b, { locks }).alone(async () => { log.push('+' + n); await ms(20); log.push('-' + n); return n; })));
    assert.deepStrictEqual(all, [1, 2, 3], 'each gets the answer of its own work');
    for (let i = 0; i < 6; i += 2) assert.strictEqual(log[i].slice(1), log[i + 1].slice(1), log.join(' '));
    assert.strictEqual(b.data.has(CLAIM), false);
  });

  test('R5.l: a slow tab gives signs, and nobody takes its claim: ' + how, async () => {
    const b = browser(), one = tab(b, { locks }), two = tab(b, { locks }), slow = held(), next = held();
    const p = one.alone(slow.f), q = two.alone(next.f);
    await ms(LONG * 2);
    assert.deepStrictEqual([slow.on, next.on, await one.lost()], [true, undefined, false]);
    slow.end('slow'); next.end('next');
    assert.deepStrictEqual([await p, await q], ['slow', 'next']);
  });

  test('R5.l: a stopped tab gives no sign: another one takes over, and the first one knows it when it is back: ' + how, async () => {
    const b = browser(), one = tab(b, { locks }), two = tab(b, { locks }), stopped = held(), next = held();
    // Stopped: its signs do not get to the database any more.
    const { db } = b;
    let off = false;
    const dead = makeClaim({ db: (m, act) => (off ? new Promise(() => {}) : db(m, act)), lock: locks ? (o, f) => b.lock('outbox', o, f) : null, most: LONG });
    const p = dead.alone(stopped.f), from = Date.now();
    while (!stopped.on) await ms(5);
    off = true;
    const q = two.alone(next.f);
    while (!next.on) { assert.ok(Date.now() - from < LONG * 5, 'it takes over'); await ms(5); }
    assert.ok(Date.now() - from >= LONG * 0.8, 'not before its time: ' + (Date.now() - from));
    off = false;
    assert.deepStrictEqual([await dead.lost(), await two.lost(), await one.lost()], [true, false, true]);
    stopped.end('late');
    assert.strictEqual(await p, 'late');
    assert.strictEqual(await two.lost(), false, 'its end takes no claim of the other away');
    next.end('two');
    assert.strictEqual(await q, 'two');
  });
}

test('R5.l: a tab that is closed loses its lock, and the next one works at once, whatever claim it left', async () => {
  const b = browser(), gone = held(), next = held(), from = Date.now();
  tab(b, { most: 60000 }).alone(gone.f);
  await ms(20);
  const p = tab(b, { most: 60000 }).alone(next.f);
  await ms(20);
  assert.strictEqual(next.on, undefined);
  b.close();
  next.end('next');
  assert.deepStrictEqual([await p, Date.now() - from < 1000], ['next', true]);
  gone.end();                                 // a closed tab gives no more signs
});

test('R5.l: a browser that refuses its lock, its database, or both, still lets a tab work, and soon', async () => {
  const no = () => Promise.reject(new Error('refused'));
  for (const [lock, noDb] of [[true, true], [no, false], [no, true], [null, true]]) {
    const b = browser(), from = Date.now();
    b.noDb = noDb;
    const one = makeClaim({ db: b.db, lock: lock === true ? (o, f) => b.lock('outbox', o, f) : lock, most: LONG });
    assert.strictEqual(await one.alone(async () => { assert.strictEqual(await one.lost(), false, 'nobody can tell'); return 'done'; }), 'done');
    assert.ok(Date.now() - from < 100);
  }
});

test('R5.l: work that fails gives the claim back, and its error', async () => {
  for (const [, locks] of HOW) {
    const b = browser(), one = tab(b, { locks });
    await assert.rejects(one.alone(async () => { throw new Error('boom'); }), /boom/);
    assert.strictEqual(b.data.has(CLAIM), false);
    assert.strictEqual(await tab(b, { locks }).alone(async () => 'next'), 'next');
  }
});

test('R5.l: a database that does not answer holds nobody back, and a claim that comes late is none', async () => {
  for (const [, locks] of HOW) {
    const b = browser(), one = tab(b, { locks }), from = Date.now();
    b.silent = true;
    assert.strictEqual(await one.alone(async () => { assert.strictEqual(await one.lost(), false); return 'done'; }), 'done');
    assert.ok(Date.now() - from < 100);
    await ms(20);
    assert.strictEqual(b.data.has(CLAIM), false, 'the late question writes no claim');
    b.data.set(CLAIM, { tab: 'another', at: Date.now() });
    await one.alone(async () => 'more').catch(() => {});
    await ms(20);
    assert.strictEqual(b.data.get(CLAIM).tab, 'another', 'and takes none away');
  }
});

test('R5.l: a database that was silent when the work began, and answers again: the tab takes the claim now, and knows when it is lost', async () => {
  const b = browser(), one = tab(b, { locks: false }), work = held();
  b.silent = true;
  const p = one.alone(work.f);
  while (!work.on) await ms(5);
  b.silent = false;
  assert.strictEqual(await one.lost(), false, 'no claim at all is no other tab');
  assert.strictEqual(b.data.has(CLAIM), true);
  b.data.delete(CLAIM);
  assert.strictEqual(await one.lost(), true, 'it had one, and it is gone');
  work.end();
  await p;
});
