// An entry of the outbox, and how the browser keeps the list (SPEC R5.l): src/page/entries.js, without a browser.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { makeEntries } = require('../src/page/entries.js');
const BLESS = require('../src/page/act-bless.js');
const SEND_BACK = require('../src/page/act-send-back.js');
const { PARK, UNPARK } = require('../src/page/act-park.js');
const { LABEL, PARKED, PROVISIONAL } = require('../src/page/labels.js');

const ACTS = [BLESS, SEND_BACK, PARK, UNPARK];
// room: how many characters the store takes; a text that is no longer than the one it holds always fits.
function world(text = null, room = Infinity) {
  const w = { text, room, tried: [] };
  w.entries = makeEntries({ acts: ACTS, load: () => w.text, store: (t) => { w.tried.push(t); if (t.length > w.room && t.length > (w.text || '').length) return false; w.text = t; return true; } });
  return w;
}
const of = (n, act, more) => ({ id: 'e' + n, at: 1, title: 'T', k: 'acme/proj#' + n, repo: 'Acme/Proj', number: n, act, tab: 'input', sha: 's', ...more });

test('R5.l: a new entry has its name first, and all that the person gave', () => {
  const { entries } = world();
  const e = entries.make({ k: 'a/b#1', repo: 'a/b', number: 1, act: 'bless', text: 'Good.' }, 'The title', 1700000000000);
  assert.deepStrictEqual(Object.keys(e), ['title', 'id', 'k', 'repo', 'number', 'act', 'text'], 'the order in which the storage has always held it');
  assert.match(e.id, /^a\/b#1\|1700000000000\|[a-z0-9]{1,5}$/);
  assert.deepStrictEqual([e.title, e.text], ['The title', 'Good.']);
  assert.notStrictEqual(entries.make({ k: 'a/b#1' }, 'T', 1).id, entries.make({ k: 'a/b#1' }, 'T', 1).id, 'two answers of one moment are two');
});

test('R5.l: what each act writes, and the label from which it takes the issue', () => {
  const { entries } = world(), said = { text: 'No.', lines: { M1: 'send-back' }, notes: { M1: 'Live.' }, built: ['#8'] };
  const plan = (act, tab) => entries.planOf(of(1, act, { tab, ...said }));
  assert.deepStrictEqual(plan('bless', 'input'), { from: LABEL['wait-input'], act: 'bless', opts: { text: 'No.', lines: said.lines, notes: said.notes }, ov: { remove: [LABEL['wait-input'], PARKED], add: [LABEL['input-blessed']] } });
  assert.deepStrictEqual(plan('bless', 'output').ov, { remove: [LABEL['wait-output'], PARKED, PROVISIONAL], add: [LABEL.done] });
  assert.deepStrictEqual(plan('send-back', 'output'), { from: LABEL['wait-output'], act: 'send back', opts: said, ov: { remove: [LABEL['wait-output'], PARKED], add: [LABEL['sent-back']] } });
  assert.deepStrictEqual(plan('later', 'input'), { from: LABEL['wait-input'], act: 'park', opts: {}, ov: { remove: [], add: [PARKED] } });
  assert.deepStrictEqual(plan('unpark', 'input'), { from: LABEL['wait-input'], act: 'park', opts: { off: true }, ov: { remove: [PARKED], add: [] } });
  assert.deepStrictEqual([entries.waitState({ tab: 'input' }), entries.waitState({ tab: 'output' })], ['wait-input', 'wait-output']);
});

test('R5.l: Bless and Send back write a record, Park and Unpark none; an act that nobody knows counts as one with a record', () => {
  const { entries } = world();
  assert.deepStrictEqual(['bless', 'send-back', 'later', 'unpark', 'accept'].map(entries.hasRecord), [true, true, false, false, true]);
});

test('R5.l, R3.e: the list comes back as it was written, in its order; the key of an issue is in lower case', () => {
  const w = world(), list = [of(2, 'bless', { text: 'ä "x" \n--' + '>' }), of(1, 'send-back', { held: true, had: 0, seen: 'now', words: 'w' }), of(2, 'later', { sent: true, late: true })];
  assert.deepStrictEqual(w.entries.read(), [], 'nothing yet');
  assert.strictEqual(w.entries.write(list), true);
  assert.strictEqual(w.text, JSON.stringify(list), 'byte for byte');
  assert.deepStrictEqual(w.entries.read(), list);
  const typed = world(JSON.stringify([of(1, 'bless', { k: 'Acme/Proj#1' })]));
  assert.deepStrictEqual(typed.entries.read(), [of(1, 'bless')], 'an earlier page kept the name as it was typed');
});

test('R5.l: what cannot be read is no list, and an act that this page has no more is left out', () => {
  for (const text of ['', 'null', '[{"id"', 'nothing']) assert.deepStrictEqual(world(text).entries.read(), [], text);
  assert.deepStrictEqual(world(JSON.stringify([of(1, 'accept'), of(2, 'bless')])).entries.read().map((e) => e.id), ['e2']);
});

test('R5.l: with no room for all, those that the browser holds already stay, with what is new of them, and one that is over goes', () => {
  const one = of(1, 'bless'), two = of(2, 'bless'), three = of(3, 'bless', { text: 'Long. '.repeat(20) });
  const w = world(JSON.stringify([one, two]), 10);
  assert.strictEqual(w.entries.write([two, three]), false, 'not all of them are kept');
  assert.deepStrictEqual(w.entries.read(), [two], 'the first is over, the third has no room');
  assert.strictEqual(w.tried[0], JSON.stringify([two, three]), 'all of them first');
  assert.strictEqual(w.entries.write([]), true);
  assert.deepStrictEqual(w.entries.read(), []);
});

test('R5.l: a browser that keeps nothing says so', () => {
  const none = makeEntries({ acts: ACTS, load: () => null, store: () => false });
  assert.strictEqual(none.write([of(1, 'bless')]), false);
  assert.deepStrictEqual(none.read(), []);
});
