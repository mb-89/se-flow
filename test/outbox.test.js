// The answers on their way (SPEC R5.l): src/page/outbox.js, with a clock and a storage of the test.
const test = require('node:test');
const assert = require('node:assert');
const { makeOutbox } = require('../src/page/outbox.js');

function world(send, disk = { v: null }, lock) {
  const w = { t: 0, timers: [], sent: [], elsewhere: [], disk };
  w.box = makeOutbox({
    read: () => JSON.parse(w.disk.v || '[]'), write: (l) => { w.disk.v = JSON.stringify(l); },
    hold: 5000, now: () => w.t, later: (f, ms) => w.timers.push({ at: w.t + ms, f }),
    send: async (e) => { w.sent.push(e.k); return send ? send(e) : { ok: true }; }, changed: () => {}, lock, elsewhere: (e) => w.elsewhere.push(e.k),
  });
  w.go = async (ms) => { w.t += ms; for (const x of w.timers.splice(0)) if (x.at <= w.t) x.f(); else w.timers.push(x); await new Promise((r) => setTimeout(r, 5)); };
  return w;
}

test('R5.l: an answer waits a moment before it goes out, and in that moment the undo leaves no trace', async () => {
  const w = world();
  const a = w.box.add({ k: 'r#1', act: 'bless' }), b = w.box.add({ k: 'r#2', act: 'bless' });
  await w.go(1000);
  assert.deepStrictEqual(w.sent, []);
  assert.strictEqual(w.box.cancel('r#1'), true);
  await w.go(5000);
  assert.deepStrictEqual(w.sent, ['r#2']);
  assert.deepStrictEqual([await a, await b], [{ undone: true }, { ok: true }]);
  assert.strictEqual(w.box.cancel('r#2'), false, 'too late');
  assert.strictEqual(w.disk.v, '[]');
});

test('R5.l: with no network the answers stay, in their order, over a restart; they go out when it is back', async () => {
  let up = false;
  const send = async () => (up ? { ok: true } : { wait: true });
  const w = world(send);
  w.box.add({ k: 'r#1', act: 'bless' }); w.box.add({ k: 'r#2', act: 'drop' });
  await w.go(6000);
  assert.deepStrictEqual(w.sent, ['r#1'], 'one try, not one for each');
  assert.deepStrictEqual(w.box.list().map((e) => e.k), ['r#1', 'r#2']);
  const again = world(send, w.disk);
  up = true;
  again.t = 7000;
  await again.box.pump();
  assert.deepStrictEqual(again.sent, ['r#1', 'r#2']);
  assert.deepStrictEqual(again.box.list(), []);
});

test('R5.l: two pages send one at a time, and each learns of what the other one sent', async () => {
  let held = Promise.resolve();
  const lock = (f) => { const r = held.then(f); held = r.catch(() => {}); return r; };
  const disk = { v: null }, slow = () => new Promise((r) => setTimeout(() => r({ ok: true }), 5));
  const one = world(slow, disk, lock), two = world(slow, disk, lock);
  const mine = one.box.add({ k: 'r#1', act: 'bless' });
  two.box.add({ k: 'r#2', act: 'bless' });
  await Promise.all([one.box.pump(true), two.box.pump(true)]);
  assert.deepStrictEqual(one.sent.concat(two.sent).sort(), ['r#1', 'r#2']);
  await one.box.pump(true); await two.box.pump(true);
  assert.deepStrictEqual(await mine, { ok: true });
  // Each page hears of its own answer, whoever sent it.
  assert.ok(one.sent.concat(one.elsewhere).includes('r#1') && two.sent.concat(two.elsewhere).includes('r#2'));
  assert.strictEqual(disk.v, '[]');
});

test('R5.l: when the page goes out of sight, the answers go at once; an answer that another page sent is not sent again', async () => {
  const w = world();
  w.box.add({ k: 'r#1', act: 'bless' }); w.box.add({ k: 'r#2', act: 'bless' });
  w.disk.v = JSON.stringify(JSON.parse(w.disk.v).filter((e) => e.k !== 'r#1'));
  await w.box.pump(true);
  assert.deepStrictEqual(w.sent, ['r#2']);
});
