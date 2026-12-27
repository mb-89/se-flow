// One answer goes to GitHub (SPEC R5.l): src/page/send.js, with the fake GitHub of the page's tests and without a browser.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { makeSend, CHANGED } = require('../src/page/send.js');
const { makeEntries } = require('../src/page/entries.js');
const BLESS = require('../src/page/act-bless.js');
const SEND_BACK = require('../src/page/act-send-back.js');
const { PARK, UNPARK } = require('../src/page/act-park.js');
const sha256 = require('../src/sha256.js');
const { ports, github, ASKS } = require('./outbox-world.js');

const BODY = fs.readFileSync(path.join(__dirname, 'fixtures', 'work-item.md'), 'utf8');
const DESIGN = BODY.slice(0, BODY.indexOf('\n## Implementation'));
const IN = ['se:package', 'se:wait-input'], OUT = ['se:package', 'se:wait-output'];
const BLESSED = 'se:package,se:input-blessed', K = 'acme/proj#1';
const entries = makeEntries({ acts: [BLESS, SEND_BACK, PARK, UNPARK], load: () => null, store: () => true });

async function world(t, issue = {}, ...more) {
  const g = await github(t, { number: 1, title: 'The title', labels: IN, body: 'A design.', ...issue }, ...more);
  const w = { ...g, ...ports(['moved', 'answered', 'mayWrite', 'failed', 'say', 'save', 'drawSoon']), notes: [], stop: false, lost: () => false, me: 'pat-person' };
  const at = () => g.fake.issues.get(1);
  w.entry = (act = 'bless', x = {}) => { const i = at(), tab = i.labels.includes('se:wait-output') ? 'output' : 'input'; return { id: 'a', at: 1, title: i.title, k: K, repo: 'acme/proj', number: 1, act, text: '', built: [], tab, sha: sha256(i.body), given: i.updated_at, ...x }; };
  // A restart: the entry goes through the storage of the browser.
  w.again = (e) => JSON.parse(JSON.stringify(e));
  w.send = makeSend({ ...ASKS, gh: g.net.gh, paused: () => w.stop, lost: async () => w.lost(), me: () => w.me, note: (e, m) => { w.notes.push(m); Object.assign(e, m); }, entries, page: w.page });
  w.did = () => w.log.splice(0);
  w.writes = () => g.net.calls.filter((c) => !c.startsWith('GET'));
  // One call of the answer is cut once.
  w.cut = (what, how) => { g.net.cut = (m, p) => { if (!(m + ' ' + p).includes(what)) return null; g.net.cut = () => null; return how; }; };
  return w;
}
const RECORD = 'POST /repos/acme/proj/issues/1/comments', LABEL = 'POST /repos/acme/proj/issues/1/labels', OLD = 'DELETE /repos/acme/proj/issues/1/labels';
const ALL = ['POST issues/1/comments', 'POST issues/1/labels', 'DELETE issues/1/labels/se%3Await-input'];

test('R5.l: the record goes first, then the new label, then the old one; before each write the entry says what is on its way', async (t) => {
  const w = await world(t), e = w.entry(), given = e.given;
  assert.deepStrictEqual(await w.send(e), { ok: true });
  assert.deepStrictEqual(w.net.calls, ['GET issues/1', ...ALL]);
  assert.deepStrictEqual([w.labels(), w.said().length], [BLESSED, 1]);
  assert.match(w.said()[0], /^<!-- se:answer \{"v":1,"tab":"input","act":"bless","body_sha256":"[0-9a-f]{64}"/);
  assert.deepStrictEqual(w.notes, [{ had: 0, seen: given, words: w.said()[0] }, { sent: true }, { sent: true }]);
  assert.deepStrictEqual(w.did(), [['mayWrite', 'acme/proj', true], ['answered', K, true], ['save']]);
});

test('R5.l: each act writes its own: a result with its lines and what is built on it; Park and Unpark one label and no record', async (t) => {
  const w = await world(t, { labels: OUT, body: BODY }, { number: 8, labels: IN, body: DESIGN, blockedBy: [1] });
  await w.send(w.entry('send-back', { text: 'Too big.', lines: { M1: 'send-back' }, notes: { M1: 'Reach it.' }, built: ['#8'] }));
  assert.deepStrictEqual([w.labels(), w.said().length], ['se:package,se:sent-back', 1]);
  assert.match(w.said()[0], /"lines":\{"M1":"send-back"\},"notes":\{"M1":"Reach it\."\}[^]*Too big\./);
  assert.match(w.said()[0], /#8/);
  const p = await world(t);
  assert.deepStrictEqual(await p.send(p.entry('later')), { ok: true });
  assert.deepStrictEqual([p.labels(), p.said(), p.notes], ['se:package,se:wait-input,se:parked', [], [{ sent: true }]]);
  assert.deepStrictEqual(p.did()[1], ['answered', K, false], 'the answers to its lines stay');
  assert.deepStrictEqual(await p.send(p.entry('unpark')), { ok: true });
  assert.strictEqual(p.labels(), IN.join());
});

test('R5.ad: a fix for a later issue goes there before the record, once, also after a lost reply', async (t) => {
  const w = await world(t, { labels: OUT, body: BODY }, { number: 9, title: 'Later', labels: IN, body: DESIGN, blockedBy: [1] });
  const e = w.entry('bless', { text: 'Good.\nforward to #9: a search field', lines: {}, notes: {} });
  w.cut(RECORD, 'before');
  assert.deepStrictEqual(await w.send(e), { wait: true });
  assert.deepStrictEqual(await w.send(w.again(e)), { ok: true });
  assert.deepStrictEqual(w.writes().slice(0, 3), ['PATCH issues/9', 'POST issues/1/comments', 'POST issues/1/comments'], 'one fix; the first try of the record never left');
  assert.strictEqual(w.fake.issues.get(9).body.split('a search field').length, 2, 'the fix stands there once');
  assert.match(w.said()[0], /Forwarded to #9: a search field/);
  const no = await world(t, { labels: OUT, body: BODY }, { number: 4, title: 'No work item', body: 'Text.' });
  const r = await no.send(no.entry('bless', { text: 'forward to #4: a search field', lines: {}, notes: {} }));
  assert.match(r.note, /^Not written: #4 is no work item/);
  assert.deepStrictEqual(no.writes(), [], 'refused with nothing written');
});

test('R5.l: while GitHub asks to wait nothing is asked; the entry is marked as held once, and its row is drawn', async (t) => {
  const w = await world(t), e = w.entry();
  w.stop = true;
  assert.deepStrictEqual([await w.send(e), await w.send(e)], [{ wait: true }, { wait: true }]);
  assert.deepStrictEqual([w.net.calls, w.notes, w.did()], [[], [{ held: true }], [['drawSoon']]]);
});

// Every call of an answer, cut in every way: the answer stays, and the next try ends the move, with one record.
const WAITS = { 'no network': 'before', 'a refused token': { status: 401 }, 'a wait (429)': { status: 429, headers: { 'Retry-After': '9' } }, 'a wait (403 with Retry-After)': { status: 403, headers: { 'Retry-After': '9' } }, 'a lost reply': 'after' };
for (const [name, at] of Object.entries({ read: 'GET /repos/acme/proj/issues/1', record: RECORD, 'new label': LABEL, 'old label': OLD })) {
  for (const [how, cut] of Object.entries(WAITS)) test(`R5.l: ${how} at the ${name}: the answer waits, and goes on where it was, once, also after a restart`, async (t) => {
    const w = await world(t), e = w.entry();
    w.cut(at, cut);
    assert.deepStrictEqual(await w.send(e), { wait: true });
    assert.strictEqual(e.held, true);
    const did = w.did();
    assert.deepStrictEqual(did.map(([n]) => n), ['failed', 'drawSoon'], 'the page hears why, and says nothing false');
    assert.strictEqual(!!e.sent, name.endsWith('label'), 'the record stands: ' + JSON.stringify(e));
    assert.deepStrictEqual(await w.send(w.again(e)), { ok: true });
    assert.deepStrictEqual([w.labels(), w.said().length], [BLESSED, 1]);
  });
}

test('R5.l: a fault of GitHub before the record counts: the answer is kept, holds back no other, and the top says so', async (t) => {
  for (const after of [false, true]) for (const at of ['GET /repos/acme/proj/issues/1', RECORD]) {
    const w = await world(t), e = w.entry();
    w.cut(at, { status: 502, after });
    assert.deepStrictEqual(await w.send(e), { later: true });
    assert.deepStrictEqual([e.late, e.held, e.sent], [true, true, undefined]);
    assert.deepStrictEqual(w.did(), [['say', 'The title: GitHub answered 502, so your answer is kept, and goes out by itself.', 'late'], ['drawSoon']]);
    assert.deepStrictEqual(await w.send(w.again(e)), { ok: true });
    assert.deepStrictEqual([w.labels(), w.said().length], [BLESSED, 1], at + ' ' + after);
  }
});

test('R5.l: the record stands and GitHub refuses a label: the page tries again, and says that the answer is written', async (t) => {
  for (const status of [403, 404, 422, 500]) for (const at of [LABEL, OLD]) {
    const w = await world(t), e = w.entry();
    w.cut(at, { status, message: 'no label' });
    // A label that is not there any more needs no taking off.
    const gone = at === OLD && status === 404;
    assert.deepStrictEqual(await w.send(e), gone ? { ok: true } : { later: true }, status + ' ' + at);
    if (gone) continue;
    assert.deepStrictEqual(w.did().filter(([n]) => n === 'say'), [['say', 'The title: your answer is written, but the label change failed: no label. The page tries again.', 'error']]);
    assert.deepStrictEqual(await w.send(w.again(e)), { ok: true });
    assert.deepStrictEqual([w.labels(), w.said().length], [BLESSED, 1]);
  }
});

test('R5.l: GitHub refuses the answer: nothing is written, and it comes back with the reason; a 403 says that the token may not write', async (t) => {
  for (const status of [403, 404, 422]) for (const at of ['GET /repos/acme/proj/issues/1', RECORD]) {
    const w = await world(t), e = w.entry();
    w.cut(at, { status, message: 'no comment today' });
    assert.deepStrictEqual(await w.send(e), { ok: false, note: 'Not written: no comment today.' });
    assert.deepStrictEqual(w.did().map((x) => (x[0] === 'failed' ? ['failed', x[1].status] : x)), [...(status === 403 ? [['mayWrite', 'acme/proj', false]] : []), ['failed', status]]);
    assert.deepStrictEqual([w.labels(), w.said()], [IN.join(), []]);
  }
});

test('R5.l: Park that GitHub refuses comes back too, for it has no record', async (t) => {
  const w = await world(t);
  w.cut(LABEL, { status: 422, message: 'no' });
  assert.deepStrictEqual(await w.send(w.entry('later')), { ok: false, note: 'Not written: no.' });
});

test('R5.l: an issue with another text or another state gets nothing written, and the page gets what stands there now', async (t) => {
  const changes = {
    'a new text': [(i) => { i.body = 'Another design.'; }, false],
    'blessed elsewhere': [(i) => { i.labels = BLESSED.split(','); }, true],
    'a worker has it': [(i) => { i.labels = ['se:package', 'se:design']; }, true],
    'blessed elsewhere, its old label still on': [(i) => { i.labels = IN.concat('se:input-blessed'); }, true],
    closed: [(i) => { i.state = 'closed'; }, true],
  };
  for (const [what, [change, gone]] of Object.entries(changes)) for (const act of ['bless', 'send-back', 'later']) {
    const w = await world(t), e = w.entry(act, { text: 'x' });
    w.fake.change(1, change);
    const r = await w.send(e), now = w.fake.issues.get(1);
    assert.deepStrictEqual([r.ok, r.gone, r.note], [false, gone, gone ? '' : CHANGED], what);
    assert.deepStrictEqual([r.fresh.issue.body, r.fresh.repo, !!r.fresh.etag], [now.body, 'acme/proj', true]);
    assert.deepStrictEqual(w.did().map((x) => x.slice(0, 3)), [['moved', K, 'acme/proj']]);
    assert.deepStrictEqual(w.writes(), [], what + ', ' + act);
  }
  assert.strictEqual(CHANGED, 'This issue changed somewhere else, your answer was not sent. Reload.');
});

test('R5.l: Unpark asks for no text, only that the issue still waits', async (t) => {
  const w = await world(t, { labels: IN.concat('se:parked') }), e = w.entry('unpark');
  w.fake.change(1, (i) => { i.body = 'Another design.'; });
  assert.deepStrictEqual([await w.send(e), w.labels()], [{ ok: true }, IN.join()]);
});

test('R5.l: the record stands and the issue has moved on: the answer is written, and no label is put back', async (t) => {
  for (const change of [(i) => { i.labels = ['se:package', 'se:build']; }, (i) => { i.body = 'Another design.'; }]) {
    const w = await world(t), e = w.entry();
    w.cut(LABEL, 'before');
    await w.send(e);
    w.fake.change(1, change);
    const was = w.labels(), n = w.writes().length;
    w.did();
    assert.deepStrictEqual(await w.send(w.again(e)), { ok: true });
    assert.deepStrictEqual(w.did().map(([x]) => x), ['moved', 'answered', 'save']);
    assert.deepStrictEqual([w.labels(), w.writes().length], [was, n]);
  }
});

test('R5.l: only a record with the same words, written since the first try, is the lost one; also on a second page of comments', async (t) => {
  const w = await world(t);
  assert.deepStrictEqual(await w.send(w.entry()), { ok: true });
  // The tool puts it back, and the person says the same once more; that call never leaves, and somebody else writes.
  w.fake.change(1, (i) => { i.labels = IN.slice(); });
  const e = w.entry();
  w.cut(RECORD, 'before');
  assert.deepStrictEqual(await w.send(e), { wait: true });
  w.fake.change(1, (i) => { i.comments.push(w.fake.mkComment({ body: 'A word of somebody else.' })); });
  assert.deepStrictEqual(await w.send(w.again(e)), { ok: true });
  assert.deepStrictEqual(w.said().map((c) => /se:answer/.test(c)), [true, false, true], 'the second yes has its own record');
});

test('R5.l: a lost record is found behind a hundred other comments', async (t) => {
  const w = await world(t), e = w.entry();
  w.cut(RECORD, 'after');
  await w.send(e);
  const mine = w.fake.issues.get(1).comments.pop();
  w.fake.change(1, (i) => { for (let n = 0; n < 100; n += 1) i.comments.push(w.fake.mkComment({ body: 'Word ' + n })); i.comments.push(mine); });
  assert.deepStrictEqual(await w.send(w.again(e)), { ok: true });
  assert.strictEqual(w.said().filter((c) => /se:answer/.test(c)).length, 1);
  assert.strictEqual(w.net.calls.filter((c) => /comments\?/.test(c)).length, 2, 'both pages are read');
});

test('R5.l: the same question asked again since is another one, also for an entry of an earlier page, which kept no time', async (t) => {
  for (const old of [false, true]) for (const act of ['bless', 'later']) {
    const w = await world(t, { events: [{ event: 'labeled', label: 'se:wait-input', at: '2026-01-01T00:00:00Z' }] }), e = w.entry(act);
    if (old) delete e.given;
    w.fake.change(1, (i) => { i.labels = BLESSED.split(','); });
    w.fake.change(1, (i) => { i.labels = IN.slice(); });
    const r = await w.send(e);
    assert.deepStrictEqual([r.ok, r.gone, r.note], [false, false, CHANGED]);
    assert.deepStrictEqual(w.writes(), []);
  }
  // Nothing was asked again: the word of somebody else does not stop the answer.
  const w = await world(t), e = w.entry();
  w.fake.change(1, (i) => { i.comments.push(w.fake.mkComment({ body: 'A word.' })); });
  assert.deepStrictEqual(await w.send(e), { ok: true });
  assert.ok(w.net.calls.some((c) => c.startsWith('GET issues/1/events')), 'a changed issue is asked for its events');
});

test('R5.l: a tab whose claim is taken writes nothing more, at each of its writes and after a fault, and says nothing: the other one ends the answer', async (t) => {
  for (const [n, writes] of [[1, 0], [2, 0], [3, 1], [4, 2]]) {
    const w = await world(t), e = w.entry();
    let asked = 0;
    w.lost = () => (asked += 1) >= n;
    assert.deepStrictEqual(await w.send(e), { wait: true });
    assert.deepStrictEqual([w.writes().length, w.did()], [writes, []], 'the ask ' + n);
    assert.strictEqual(e.held, undefined, 'its row says nothing');
  }
  const w = await world(t);
  w.cut(RECORD, { status: 422 });
  let asked = 0;
  w.lost = () => (asked += 1) > 2;
  assert.deepStrictEqual([await w.send(w.entry()), w.did()], [{ wait: true }, []], 'a refusal that is no more its own');
});

test('R5.l: on an issue that has changed since the answer, the same record of the same person counts, also where the entry knows of no try', async (t) => {
  const first = await world(t);
  await first.send(first.entry());
  const [words] = first.said();
  for (const [name, login, body, me, want] of [['the same', 'pat-person', words, 'pat-person', 1], ['somebody else', 'someone', words, 'pat-person', 2], ['other words', 'pat-person', words + ' More.', 'pat-person', 2], ['nobody knows who asks', 'someone', words, null, 1]]) {
    const w = await world(t), e = w.entry();
    w.me = me;
    w.fake.change(1, (i) => { i.comments.push(w.fake.mkComment({ body, user: { login, type: 'User' } })); });
    assert.deepStrictEqual(await w.send(e), { ok: true });
    assert.deepStrictEqual([w.said().length, w.labels()], [want, BLESSED], name);
  }
});
