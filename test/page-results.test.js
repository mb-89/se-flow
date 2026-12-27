// What became of the answers, for each tab (SPEC R5.l): src/page/results.js, without a browser.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { makeResults, inFront } = require('../src/page/results.js');
const { CHANGED } = require('../src/page/send.js');
const { browser, ports } = require('./outbox-world.js');

const PORTS = ['hides', 'unmove', 'unmoveAll', 'answered', 'lost', 'noted', 'words', 'sayAtTop', 'said', 'say', 'draw', 'drawSoon'];
const K = 'acme/proj#1', ENTRY = { id: 'a', k: K, title: 'The title', act: 'bless', text: 'My words.' }, NO = { ok: false, note: 'Not written: no.' };
// A tab. given: the ids of its own answers; list: what waits in the outbox; hides: the ids by which its cards are moved.
function tab(b, { given = [], list = [], hides = [], says = { kind: '', text: '' }, noted = {}, eyes = true } = {}) {
  const t = { eyes, heard: [], ...ports(PORTS, { hides: (k, id) => hides.includes(id), said: () => says, noted: () => noted, unmoveAll: (keep) => hides.some((id) => !keep(id)) }) };
  t.results = makeResults({ db: b.db, inSight: () => t.eyes, hasRecord: (act) => act !== 'later', page: t.page, box: { mine: (id) => given.includes(id), list: () => list, hear: (id, r) => { t.heard.push([id, r]); } } });
  t.did = () => t.log.splice(0).filter(([n]) => !['hides', 'said', 'unmoveAll', 'noted'].includes(n));
  return t;
}
const kept = (b) => b.data.get('answers');
const RECORD = { id: 'a', k: K, title: 'The title', act: 'bless', text: 'My words.', notes: {}, ok: true, gone: false, note: '', seen: true };

test('R5.l: an answer that is out is written down for the other tabs, and the page draws nothing for it', async () => {
  const b = browser(), t = tab(b, { given: ['a'] });
  assert.strictEqual(t.results.isOut('a'), false);
  await t.results.tell(ENTRY, { ok: true });
  assert.deepStrictEqual(kept(b), [RECORD]);
  assert.deepStrictEqual(Object.keys(kept(b)[0]), ['id', 'k', 'title', 'act', 'text', 'notes', 'ok', 'gone', 'note', 'seen'], 'as an earlier page reads it');
  assert.deepStrictEqual(t.did(), []);
  assert.strictEqual(t.results.isOut('a'), true);
});

test('R5.l: a refused answer comes back in the tab that gave it, with no word at the top; its place says why', async () => {
  const b = browser(), t = tab(b, { given: ['a'] });
  await t.results.tell(ENTRY, NO);
  assert.deepStrictEqual(t.did(), [['unmove', K, 'a'], ['draw']]);
  assert.deepStrictEqual(kept(b), [{ ...RECORD, ok: false, note: NO.note }]);
  assert.strictEqual(t.results.isOut('a'), false);
});

const KEPT = ' Your words are kept in the comment of this issue on MVP.';
test('R5.l: the notes of a refused answer on single lines come back with its words, but not those that the page has on the lines', async () => {
  const t = tab(browser(), { noted: { M1: 'Reach it. ', F6: 'Another note.' } }), notes = { OP1: 'Keep the data.', M1: 'Reach it.', F6: 'Why?' };
  await t.results.tell({ ...ENTRY, text: 'Not yet.', notes }, NO);
  assert.deepStrictEqual(t.did()[1], ['words', K, 'Not yet. OP1: Keep the data. F6: Why?', NO.note]);
  await t.results.tell({ ...ENTRY, id: 'b', text: '', notes: { OP1: 'Keep the data.' } }, { ok: false, note: CHANGED });
  assert.deepStrictEqual(t.did().slice(1, 3), [['words', K, 'OP1: Keep the data.', CHANGED], ['sayAtTop', 'The title', CHANGED]], 'that sentence stands alone');
  const other = tab(browser(), { given: ['a'] });
  await other.results.tell({ ...ENTRY, notes }, NO);
  assert.ok(!other.did().some(([n]) => n === 'words'), 'the page that gave the answer has them in their place');
});

test('R5.l: the words go before what the person has typed there meanwhile, and stand there once', () => {
  assert.strictEqual(inFront('The scope is wrong.', ''), 'The scope is wrong.');
  assert.strictEqual(inFront('The scope is wrong.', 'And the name.'), 'The scope is wrong. ');
  assert.strictEqual(inFront('The scope is wrong.', 'The scope'), 'The scope is wrong. ', 'words that begin alike');
  for (const has of ['The scope is wrong.', ' The scope is wrong. ', 'The scope is wrong. And the name.']) assert.strictEqual(inFront('The scope is wrong.', has), '', has);
});

test('R5.l: a refused answer of a page that is gone says so at the top, and its words go to the issue; without words none do', async () => {
  const t = tab(browser());
  await t.results.tell(ENTRY, NO);
  assert.deepStrictEqual(t.did(), [['unmove', K, 'a'], ['words', K, 'My words.', NO.note], ['sayAtTop', 'The title', NO.note + KEPT], ['draw']]);
  await t.results.tell({ ...ENTRY, id: 'b', text: undefined }, NO);
  assert.deepStrictEqual(t.did(), [['unmove', K, 'b'], ['sayAtTop', 'The title', NO.note], ['draw']]);
});

test('R5.l: an answer to an issue that is gone from the person is named in the box, also where the page gave it', async () => {
  for (const given of [['a'], []]) {
    const t = tab(browser(), { given });
    await t.results.tell(ENTRY, { ok: false, note: '', gone: true });
    const did = t.did();
    assert.deepStrictEqual(did.map(([n]) => n), ['unmove', 'lost', 'draw']);
    assert.strictEqual(did[1][1].title, 'The title');
  }
});

test('R5.l: what the top said of an earlier try goes once the answer is out, and only that', async () => {
  for (const [says, gone] of [[{ kind: 'error', text: 'The title: boom' }, true], [{ kind: 'error', text: 'Another: boom' }, false], [{ kind: 'late', text: 'The title: boom' }, false]]) {
    const t = tab(browser(), { given: ['a'], says });
    await t.results.tell(ENTRY, { ok: true });
    assert.deepStrictEqual(t.did(), gone ? [['say', '']] : [], says.kind + ' ' + says.text);
  }
});

test('R5.l: the tab that gave an answer hears that another one sent it: its lines and its text are forgotten, once', async () => {
  const b = browser(), one = tab(b, { given: ['a'] }), two = tab(b);
  await two.results.tell(ENTRY, { ok: true });
  assert.strictEqual(await one.results.hear(), true);
  assert.deepStrictEqual(one.did(), [['answered', K, true]]);
  assert.deepStrictEqual(one.heard, [['a', { other: true, ...RECORD }]]);
  assert.strictEqual(one.results.isOut('a'), true);
  await one.results.hear();
  assert.deepStrictEqual([one.did(), one.heard.length], [[], 1], 'the second time it is known');
  await two.results.tell({ ...ENTRY, id: 'p', act: 'later' }, { ok: true });
  const park = tab(b, { given: ['p'] });
  await park.results.hear();
  assert.deepStrictEqual(park.did(), [['answered', K, false]], 'Park answers no line');
});

test('R5.l: a refusal that another tab met comes back in the tab that gave the answer, and in each that hides its card', async () => {
  const b = browser(), sender = tab(b);
  await sender.results.tell(ENTRY, NO);
  const [mine, hides, other] = [tab(b, { given: ['a'] }), tab(b, { hides: ['a'] }), tab(b)];
  for (const t of [mine, hides, other]) await t.results.hear();
  assert.deepStrictEqual(mine.did(), [['unmove', K, 'a'], ['draw']]);
  assert.deepStrictEqual(mine.heard[0][1].note, NO.note, 'the answer itself gets the reason');
  assert.deepStrictEqual(hides.did().map(([n]) => n), ['unmove', 'words', 'sayAtTop', 'draw', 'drawSoon']);
  assert.deepStrictEqual(other.did(), [], 'a tab that has nothing to do with it says nothing of what an eye has seen');
});

test('R5.l: a refusal that no eye has seen is said by the next tab in sight, and by one alone', async () => {
  const b = browser(), dark = tab(b, { eyes: false });
  await dark.results.tell(ENTRY, NO);
  assert.strictEqual(kept(b)[0].seen, false);
  const hidden = tab(b, { eyes: false });
  await hidden.results.hear();
  assert.strictEqual(kept(b)[0].seen, false, 'a tab out of sight has shown it to nobody');
  const seen = tab(b);
  await seen.results.hear();
  assert.deepStrictEqual(seen.did().map(([n]) => n), ['unmove', 'words', 'sayAtTop', 'draw']);
  assert.strictEqual(kept(b)[0].seen, true);
  const late = tab(b);
  await late.results.hear();
  assert.deepStrictEqual(late.did(), []);
});

test('R5.l: a card is moved only while its answer waits or is out; else it comes back', async () => {
  const b = browser(), t = tab(b, { hides: ['a', 'w'], list: [{ id: 'w' }] });
  await t.results.hear();
  const keep = t.log.find(([n]) => n === 'unmoveAll')[1];
  assert.deepStrictEqual(['a', 'w'].map(keep), [false, true]);
  assert.deepStrictEqual(t.did(), [['drawSoon']]);
  await tab(b).results.tell(ENTRY, { ok: true });
  await t.results.hear();
  assert.strictEqual(keep('a'), true, 'it is out');
  assert.deepStrictEqual(t.did(), [], 'and nothing came back');
});

test('R5.l: what became of an answer, for the outbox: from any tab; nothing yet; or nobody can tell', async () => {
  const b = browser(), one = tab(b, { given: ['a'] }), two = tab(b);
  assert.strictEqual(await one.results.over('a'), null, 'nothing yet');
  await two.results.tell(ENTRY, { ok: true });
  assert.deepStrictEqual(await one.results.over('a'), { other: true, ...RECORD });
  b.noDb = true;
  assert.strictEqual(await one.results.hear(), false);
  assert.strictEqual(await one.results.over('b'), undefined, 'no database: nobody can tell');
  assert.strictEqual((await one.results.over('a')).ok, true, 'what it has heard it knows');
  await two.results.tell({ ...ENTRY, id: 'c' }, { ok: true });
  assert.strictEqual(two.results.isOut('c'), true, 'this tab alone knows');
});

test('R5.l: two tabs that tell at the same moment lose no word; the browser keeps the last 200', async () => {
  const b = browser(), tabs = [tab(b), tab(b)];
  await Promise.all(Array.from({ length: 210 }, (_, n) => tabs[n % 2].results.tell({ ...ENTRY, id: 'i' + n }, { ok: true })));
  assert.deepStrictEqual(kept(b).map((r) => r.id), Array.from({ length: 200 }, (_, n) => 'i' + (n + 10)));
});
