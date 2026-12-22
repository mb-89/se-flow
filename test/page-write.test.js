// The page's writes (SPEC R5.g): src/page/write.js, with a GitHub that answers when the test lets it.
const test = require('node:test');
const assert = require('node:assert');
const { makeWriter } = require('../src/page/write.js');
const { issue } = require('./fixtures/acts/github.js');

test('R5.g: a poll that retries while an answer is written leaves out no label step', async () => {
  const calls = [];
  const gh = async (path, o) => { calls.push(o.method + ' ' + path); await new Promise((r) => setTimeout(r, 5)); return { data: {} }; };
  const w = makeWriter(gh);
  const writing = w.write({ rp: '/repos/o/r', issue: issue(7, ['se:wait-input', 'se:parked']), act: 'bless', opts: {} });
  await new Promise((r) => setTimeout(r, 7));
  await Promise.all([writing, w.retry(), w.retry()]);
  assert.deepStrictEqual(calls, ['POST /repos/o/r/issues/7/comments', 'POST /repos/o/r/issues/7/labels',
    'DELETE /repos/o/r/issues/7/labels/se%3Await-input', 'DELETE /repos/o/r/issues/7/labels/se%3Aparked']);
});

// A GitHub whose writes on the labels of a card fail while `down` holds its number.
const github = () => {
  const calls = [];
  const records = [];
  const down = new Set();
  const gh = async (path, o) => {
    const n = Number(path.split('/')[5]);
    // What a retry looks at first: the card, and its newest record.
    if (o.method === 'GET') return { data: /comments/.test(path) ? records.filter((r) => r.n === n) : { ...issue(n, ['se:wait-input']), comments: 1 } };
    if (/comments$/.test(path)) records.push({ n, body: o.body.body, author_association: 'OWNER', user: { login: 'person' } });
    if (/labels/.test(path) && down.has(n)) { calls.push(`${o.method} #${n} labels failed`); throw new Error('no label right on #' + n); }
    calls.push(`${o.method} #${n} ${/comments$/.test(path) ? 'comment' : o.body ? o.body.labels.join() : decodeURIComponent(path.split('/').pop())}`);
    return { data: {} };
  };
  return { calls, down, records, w: makeWriter(gh) };
};
const plan = (n, act, opts) => ({ rp: '/repos/o/r', issue: issue(n, ['se:wait-input']), act, opts: opts || {} });
const done = (n) => [`POST #${n} comment`, `POST #${n} se:input-blessed`, `DELETE #${n} se:wait-input`];

test('R5.g: a card whose label write fails holds back no other card', async () => {
  const { calls, down, w } = github();
  down.add(2);
  await assert.rejects(w.write(plan(2, 'bless')), (e) => e.recordWritten && /on #2/.test(e.message));
  await w.write(plan(3, 'bless'));
  assert.deepStrictEqual(calls.filter((c) => c.includes('#3')), done(3));
  // A poll tries it again, and goes on after it.
  await assert.rejects(w.retry(), /on #2/);
  down.clear();
  await w.retry();
  assert.deepStrictEqual(calls.slice(-2), done(2).slice(1));
  assert.deepStrictEqual(w.pending, []);
});

test('R5.g: the same answer again writes no second record; another one takes the place of the queued one', async () => {
  const { calls, down, w } = github();
  down.add(3);
  await assert.rejects(w.write(plan(3, 'bless')), /on #3/);
  await assert.rejects(w.write(plan(3, 'bless')), (e) => e.recordWritten);
  assert.strictEqual(calls.filter((c) => c === 'POST #3 comment').length, 1, 'one record');
  await assert.rejects(w.write(plan(3, 'send back', { text: 'No.' })), /on #3/);
  down.clear();
  calls.length = 0;
  await w.retry();
  // The bless may have set its label before GitHub failed: the send back takes it off.
  assert.deepStrictEqual(calls, ['DELETE #3 se:input-blessed', 'POST #3 se:sent-back', 'DELETE #3 se:wait-input']);
  await w.retry();
  assert.strictEqual(calls.length, 3, 'nothing is left');
});

// A page that dies (a phone ends it, the connection is gone) and the one opened after it: the same store, another writer.
const twice = async (now, dies, since = []) => {
  const store = [];
  const keep = { load: () => JSON.parse(store[0] || '[]'), save: (list) => { store[0] = JSON.stringify(list); } };
  const said = [];
  const first = makeWriter(async (path, o) => { if (dies(path, o)) throw new Error('gone'); if (/comments$/.test(path)) said.push({ body: o.body.body, author_association: 'OWNER', user: { login: 'person' } }); return { data: {} }; }, keep);
  await assert.rejects(first.write(plan(3, 'bless')), /gone/);
  const calls = [];
  const next = makeWriter(async (path, o) => {
    if (o.method === 'GET') return { data: /comments/.test(path) ? said.concat(since) : { ...now, comments: said.length + since.length } };
    calls.push(`${o.method} ${decodeURIComponent(path.split('/').pop())}${o.body ? ' ' + o.body.labels.join() : ''}`);
    return { data: {} };
  }, keep);
  await next.retry();
  assert.deepStrictEqual([next.pending, keep.load()], [[], []]);
  return calls;
};

test('R5.g: an answer the page wrote and did not finish is finished by the page that opens next', async () => {
  assert.deepStrictEqual(await twice(issue(3, ['se:wait-input']), (p) => /labels$/.test(p)), ['POST labels se:input-blessed', 'DELETE se:wait-input']);
  // With both labels the card is in no state, and nothing moves it.
  assert.deepStrictEqual(await twice(issue(3, ['se:wait-input', 'se:input-blessed']), (p, o) => o.method === 'DELETE'), ['DELETE se:wait-input']);
});

test('R5.g: the page that opens next finishes no answer on a card that has moved on or has another text', async () => {
  for (const now of [issue(3, ['se:build']), issue(3, ['se:wait-input'], { body: 'A new text.' }), issue(3, ['se:wait-input'], { state: 'closed' })]) {
    assert.deepStrictEqual(await twice(now, (p) => /labels$/.test(p)), []);
  }
});

test('R5.g: a card set aside while its answer is queued stays with the person', async () => {
  const { calls, down, w } = github();
  down.add(3);
  await assert.rejects(w.write(plan(3, 'bless')), /on #3/);
  down.clear();
  calls.length = 0;
  await w.write({ ...plan(3, 'park'), retry: false });
  await w.retry();
  assert.deepStrictEqual(calls, ['DELETE #3 se:input-blessed', 'POST #3 se:parked']);
});

test('R5.l: labels left over from an answer never go on a card where a newer record stands: a take back wins', async () => {
  const bless = require('../src/template/bless.js');
  const newer = { body: bless.record({ tab: 'input', act: 'take-back', body: issue(3, []).body }), author_association: 'OWNER', user: { login: 'person' } };
  assert.deepStrictEqual(await twice(issue(3, ['se:wait-input']), (p) => /labels$/.test(p), [newer]), []);
  // The page that wrote the answer looks too before it tries again: another device may have answered since.
  const { calls, down, records, w } = github();
  down.add(3);
  await assert.rejects(w.write(plan(3, 'bless')), /on #3/);
  records.push({ n: 3, ...newer });
  down.clear();
  calls.length = 0;
  await w.retry();
  assert.deepStrictEqual([calls, w.pending], [[], []]);
});

test('R5.l: an answer that another part of the page finishes is forgotten here', async () => {
  const { calls, down, w } = github();
  down.add(3);
  await assert.rejects(w.write(plan(3, 'bless')), /on #3/);
  w.forget('/repos/o/r', 3);
  down.clear();
  calls.length = 0;
  await w.retry();
  assert.deepStrictEqual([calls, w.pending], [[], []]);
});
