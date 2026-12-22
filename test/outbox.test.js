// The answers on their way (SPEC R5.l): src/page/outbox.js, with a storage of the test.
const test = require('node:test');
const assert = require('node:assert');
const { makeOutbox } = require('../src/page/outbox.js');

function world(send, disk = { v: null }, alone) {
  const w = { t: 0, sent: [], disk };
  w.box = makeOutbox({
    read: () => JSON.parse(w.disk.v || '[]'), write: (l) => { w.disk.v = JSON.stringify(l); },
    now: () => w.t,
    send: async (e) => { w.sent.push(e.k); return send ? send(e) : { ok: true }; }, changed: () => {}, alone,
  });
  return w;
}

test('R5.l: an answer goes out at once, one after the other', async () => {
  const w = world();
  const a = w.box.add({ k: 'r#1', act: 'bless' }), b = w.box.add({ k: 'r#2', act: 'bless' });
  assert.deepStrictEqual([await a, await b], [{ ok: true }, { ok: true }]);
  assert.deepStrictEqual(w.sent, ['r#1', 'r#2']);
  assert.strictEqual(w.disk.v, '[]');
  // One that comes in the very moment the last one is over is not left behind.
  const more = w.box.add({ k: 'r#3', act: 'bless' }).then(() => w.box.add({ k: 'r#4', act: 'bless' }));
  assert.deepStrictEqual(await more, { ok: true });
});

test('R5.l: with no network the answers stay, in their order, over a restart; they go out when it is back', async () => {
  let up = false;
  const send = async () => (up ? { ok: true } : { wait: true });
  const w = world(send);
  w.box.add({ k: 'r#1', act: 'bless' }); w.box.add({ k: 'r#2', act: 'send-back' });
  await w.box.pump();
  assert.deepStrictEqual(w.sent, ['r#1'], 'one try, not one for each');
  assert.deepStrictEqual(w.box.list().map((e) => e.k), ['r#1', 'r#2']);
  const again = world(send, w.disk);
  up = true;
  await again.box.pump();
  assert.deepStrictEqual(again.sent, ['r#1', 'r#2']);
  assert.deepStrictEqual(again.box.list(), []);
});

test('R5.l: an answer that is written, but whose label GitHub refuses, stays and holds back no other', async () => {
  let refuse = true;
  const w = world(async (e) => (refuse && e.k === 'r#1' ? { later: true } : { ok: true }));
  w.box.add({ k: 'r#1', act: 'bless' }); w.box.add({ k: 'r#2', act: 'bless' });
  await w.box.pump();
  assert.deepStrictEqual([w.sent, w.box.list().map((e) => e.k)], [['r#1', 'r#2'], ['r#1']]);
  refuse = false;
  await w.box.pump();
  assert.deepStrictEqual(w.box.list(), []);
});

test('R5.l: an answer that another page sent is not sent again', async () => {
  const w = world();
  w.box.add({ k: 'r#1', act: 'bless' }); w.box.add({ k: 'r#2', act: 'bless' });
  w.disk.v = JSON.stringify(JSON.parse(w.disk.v).filter((e) => e.k !== 'r#1'));
  await w.box.pump();
  assert.deepStrictEqual(w.sent, ['r#2']);
});

test('R5.l: two pages that look at the same moment send each answer once', async () => {
  const disk = { v: null };
  let last = Promise.resolve();
  const alone = (f) => { const r = last.then(f); last = r.catch(() => {}); return r; };
  const slow = () => new Promise((ok) => setTimeout(() => ok({ ok: true }), 5));
  const [one, two] = [world(slow, disk, alone), world(slow, disk, alone)];
  one.box.add({ k: 'r#1', act: 'bless' }); one.box.add({ k: 'r#2', act: 'bless' });
  await Promise.all([one.box.pump(), two.box.pump()]);
  assert.deepStrictEqual([...one.sent, ...two.sent].sort(), ['r#1', 'r#2']);
  assert.deepStrictEqual(one.box.list(), []);
});
