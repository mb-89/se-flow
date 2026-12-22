// The answers on their way (SPEC R5.l): src/page/outbox.js, with a clock and a storage of the test.
const test = require('node:test');
const assert = require('node:assert');
const { makeOutbox } = require('../src/page/outbox.js');

function world(send, disk = { v: null }) {
  const w = { t: 0, timers: [], sent: [], disk };
  w.box = makeOutbox({
    read: () => JSON.parse(w.disk.v || '[]'), write: (l) => { w.disk.v = JSON.stringify(l); },
    hold: 5000, now: () => w.t, later: (f, ms) => w.timers.push({ at: w.t + ms, f }),
    send: async (e) => { w.sent.push(e.k); return send ? send(e) : { ok: true }; }, changed: () => {},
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

test('R5.l: an answer that is written, but whose label GitHub refuses, stays and holds back no other', async () => {
  let refuse = true;
  const w = world(async (e) => (refuse && e.k === 'r#1' ? { later: true } : { ok: true }));
  w.box.add({ k: 'r#1', act: 'bless' }); w.box.add({ k: 'r#2', act: 'bless' });
  await w.box.pump(true);
  assert.deepStrictEqual([w.sent, w.box.list().map((e) => e.k)], [['r#1', 'r#2'], ['r#1']]);
  refuse = false;
  await w.box.pump(true);
  assert.deepStrictEqual(w.box.list(), []);
});

test('R5.l: when the page goes out of sight, the answers go at once; an answer that another page sent is not sent again', async () => {
  const w = world();
  w.box.add({ k: 'r#1', act: 'bless' }); w.box.add({ k: 'r#2', act: 'bless' });
  w.disk.v = JSON.stringify(JSON.parse(w.disk.v).filter((e) => e.k !== 'r#1'));
  await w.box.pump(true);
  assert.deepStrictEqual(w.sent, ['r#2']);
});
