// The Plan as the page shows it (SPEC R5.x): its numbers, its lists and what a tap does. Which line an issue stands on is of src/road.js
// (road.test.js); where the page stands and scrolls, and how the map looks, is tested in test/page/run.cjs.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { page } = require('./page-el.js');
const { roadMap } = require('../src/page/road.js');

const key = (n) => 'acme/proj#' + n;
// An issue as the page gives it (roadFacts of src/page/cockpit.js).
const stop = (n, name, phase, { blockers = [], you = 0, held = 0, level = 0, ...more } = {}) => ({ key: key(n), repo: 'acme/proj', number: n, id: name, name, title: 'Issue ' + n, url: `https://github.com/acme/proj/issues/${n}`, mile: false, phase, you, held, level,
  blockers: blockers.map((b) => (typeof b === 'number' ? key(b) : b)), known: true, sure: true, waits: blockers.length, total: blockers.length, goal: false, word: you ? 'design waits for you' : 'at ' + phase, ...more });
const done = (n, name) => ({ key: key(n), repo: 'acme/proj', id: name, name, title: 'Issue ' + n, url: `https://github.com/acme/proj/issues/${n}` });
const facts = (stops, more) => ({ repos: 'acme/proj', stops, hidden: [], done: [], doneAll: true, settled: true, ...more });
// One goal, and before it a result and a design that wait for the person, the design behind the result; and something provisional.
const few = () => [stop(1, 'AB1.1', 'built', { you: 1, held: 3 }), stop(2, 'AB1.2', 'provisional', { blockers: [1], held: 1, level: 1 }), stop(3, 'AB1.3', 'design', { blockers: [1], you: 2, held: 1, level: 1 }), stop(4, 'AB1', 'none', { blockers: [2, 3], level: 2, goal: true })];

// The Plan of these facts. poll(facts): the page draws again, with a clock that has gone on.
function plan(first) {
  let now = 0, given = first;
  Object.defineProperty(globalThis, 'performance', { value: { now: () => now }, configurable: true });
  const p = page(), root = p.el('div', { id: 'road' }), answered = [];
  root.clientWidth = 412;
  p.document.body.append(p.el('header', {}), p.el('div', { id: 'plan' }, root));
  const make = p.document.createElement;
  p.document.createElement = (tag) => { const e = make(tag); if (tag === 'div') e.clientWidth = 412; return e; };
  const road = roadMap({ $: p.$, el: p.el, facts: () => given, answer: (k) => { answered.push(k); p.$('#plan').hidden = true; } });
  const poll = (next) => { given = next || given; now += 1000; road.draw(); };
  poll();
  const sheet = () => p.$('.rd-sheet'), item = (n) => `.rd-sheet [data-road-item="${key(n)}"]`;
  return { ...p, road, root, answered, poll, sheet, tap: (selector) => p.$(selector).click(), row: (n) => p.$(item(n) + ' .rd-row'), item,
    head: () => (sheet().hidden ? null : sheet().tell('h3')[0]), rows: () => p.$('.rd-body > .rd-list').children.map((x) => (x.dataset.roadItem ? x.dataset.roadItem.split('#')[1] : x.textContent)), lines: () => root.querySelectorAll('.rd-line').map((x) => x.dataset.line).join(' ') };
}

test('R5.x: the top says what is done, what waits for the person and what is blocked by that; and how far the rest is, with no 0', () => {
  const r = plan(facts(few(), { done: [done(5, 'AB1.0')] }));
  assert.deepStrictEqual(r.root.tell('.rd-totals button'), ['1 done', '2 wait for you', '3 blocked']);
  assert.deepStrictEqual(r.root.tell('.rd-marks button'), ['1built', '1provisional', '1designed', '1no design']);
  assert.deepStrictEqual(r.root.tell('.line-done'), ['1/4'], 'done of all, under the name of the line');
  assert.deepStrictEqual(r.root.tell('.rd-goal'), ['AB13 to goIssue 4']);
  const one = plan(facts([stop(1, 'AB1', 'design', { you: 1 })]));
  assert.deepStrictEqual(one.root.tell('.rd-totals button'), ['1 waits for you'], 'nothing is done, nothing is blocked');
});

test('R5.x: with nothing picked the list says what the person can free: nothing of theirs before it, and what most wait for first', () => {
  const r = plan(facts([...few(), stop(7, 'CD1', 'design', { you: 3, held: 5 }), stop(8, 'CD2', 'design', { you: 4 })]));
  assert.strictEqual(r.head(), null);
  assert.deepStrictEqual(r.root.tell('.rd-rest h3'), ['Waiting for you, blocks most']);
  assert.deepStrictEqual(r.$('.rd-rest').querySelectorAll('[data-road-item]').map((x) => x.dataset.roadItem), [key(7), key(1)], '3 stands behind 1, and nothing waits for 8');
});

test('R5.x: a tap on a line opens its issues between the borders; the same tap closes it, and so does Escape', () => {
  const r = plan(facts(few(), { done: [done(5, 'AB1.0')] }));
  r.tap('[data-line="AB"]');
  assert.strictEqual(r.head(), 'AB 3 open');
  assert.deepStrictEqual(r.rows(), ['1 doneAB1.0 Issue 5', '1', 'built', '2', '3', 'designed'], 'what is provisional stands under the built border');
  r.tap('[data-line="AB"]');
  assert.strictEqual(r.head(), null);
  r.tap('[data-line="AB"]');
  r.document.body.fire('keydown', { key: 'Escape' });
  assert.strictEqual(r.head(), null);
});

test('R5.x: a goal opens to its way, the goal last; a number opens to its issues, those of the person in the order of MVP', () => {
  const r = plan(facts([stop(6, 'AB6', 'design', { you: 1 }), ...few().map((x) => ({ ...x, you: x.you && x.you + 1 }))]));
  r.tap(`[data-goal="${key(4)}"]`);
  assert.deepStrictEqual([r.head(), r.rows().join()], ['AB1 3 to go', '1,2,3,4']);
  r.tap('[data-set="you"]');
  assert.deepStrictEqual([r.head(), r.rows().join()], ['Waiting for you 3', '6,1,3']);
  r.tap('[data-set="blocked"]');
  assert.deepStrictEqual([r.head(), r.rows().join()], ['Blocked 3', '2,3,4']);
});

test('R5.x: an opened row names what blocks it and what it blocks, and each of them opens; one that the page does not hold is a link', () => {
  const r = plan(facts(few().map((x) => (x.number === 3 ? { ...x, blockers: [key(1), 'acme/other#7'] } : x))));
  r.tap('[data-set="design"]');
  assert.ok(r.row(3).textContent.includes('blocked by AB1.1, other#7'), r.row(3).textContent);
  r.row(3).click();
  assert.deepStrictEqual(r.root.tell(r.item(3) + ' .rd-chips'), ['blocked byAB1.1acme/other#7', 'blocksAB1']);
  assert.strictEqual(r.$(r.item(3) + ' .rd-chips a').getAttribute('href'), 'https://github.com/acme/other/issues/7');
  assert.strictEqual(r.$(r.item(3) + ' .rd-acts a').getAttribute('href'), 'https://github.com/acme/proj/issues/3');
  r.$(r.item(3) + ' .rd-chips button').click();
  assert.deepStrictEqual([r.head(), r.row(1).getAttribute('aria-expanded')], ['AB 3 open', 'true'], 'the blocker, on its line');
});

test('R5.x: only what waits for the person has Answer; it opens MVP on that issue, and the person comes back to the list they left', () => {
  const r = plan(facts(few()));
  r.tap('[data-set="provisional"]');
  r.row(2).click();
  assert.strictEqual(r.$('.rd-answer'), null);
  r.tap('[data-set="you"]');
  r.row(3).click();
  r.tap('.rd-answer');
  assert.deepStrictEqual(r.answered, [key(3)]);
  const opens = () => { r.$('#plan').hidden = false; r.road.opened(); r.poll(facts(few().filter((x) => x.number !== 3).map((x) => ({ ...x, blockers: x.blockers.filter((b) => b !== key(3)) })))); };
  opens();
  assert.deepStrictEqual([r.head(), r.rows().join()], ['Waiting for you 1', '1'], 'the answered one is not in it any more');
  opens();
  assert.strictEqual(r.head(), null, 'opened another time it opens new');
});

test('R5.x: until everything is read each number says that there may be more, and never 0', () => {
  const r = plan(facts(few().map((x) => ({ ...x, known: false, sure: false })), { settled: false, doneAll: false, done: [done(5, 'AB1.0')] }));
  assert.deepStrictEqual(r.root.tell('.rd-totals button'), ['1+ done', '2+ wait for you', '3+ blocked']);
  assert.deepStrictEqual(r.root.tell('.rd-goal .rd-left-over'), ['3+ to go']);
  assert.deepStrictEqual(r.root.tell('.line-done'), [], 'no share of what is not known');
  const none = plan(facts([stop(1, 'AB1', 'design', { you: 1, known: false, sure: false })], { settled: false, doneAll: false, done: null }));
  assert.deepStrictEqual(none.root.tell('.rd-totals button'), ['1+ waits for you', '? blocked']);
});

test('R5.x: a poll that brings nothing new draws nothing; one that does keeps the lines in their places, and the opened sheet', () => {
  const many = (name, from, n) => Array.from({ length: n }, (_, k) => stop(from + k, name + (k + 1), 'design'));
  const r = plan(facts([...many('AB', 1, 6), ...many('CD', 101, 4)]));
  assert.strictEqual(r.lines(), 'AB CD', 'the longest way first');
  r.tap('[data-line="CD"]');
  const was = r.$('.rd-map svg');
  r.poll();
  assert.strictEqual(r.$('.rd-map svg'), was);
  const now = facts([...many('AB', 1, 2), ...many('CD', 101, 4)]);
  r.poll(now);
  assert.deepStrictEqual([r.lines(), r.head()], ['AB CD', 'CD 4 open']);
  r.road.opened();
  r.poll();
  assert.deepStrictEqual([r.lines(), r.head()], ['CD AB', null], 'opened again, the order is new');
});

test('R5.x: a long list shows its first ones and says how many more there are; a tap shows them all', () => {
  const r = plan(facts(Array.from({ length: 30 }, (_, k) => stop(k + 1, 'AB' + (k + 1), 'design'))));
  r.tap('[data-set="design"]');
  assert.deepStrictEqual([r.rows().length, r.rows().pop()], [21, '10 more']);
  r.tap('.rd-sheet .rd-all');
  assert.strictEqual(r.rows().length, 30);
});

test('R5.x: a sheet whose issues are all gone closes; a repository with no issue has no map, and that is no error', () => {
  const r = plan(facts([stop(1, 'AB1', 'design'), stop(2, 'AB2', 'none')]));
  r.tap('[data-set="design"]');
  r.poll(facts([stop(2, 'AB2', 'none')]));
  assert.strictEqual(r.head(), null);
  assert.strictEqual(plan(facts([], { done: [done(1, 'AB1')] })).root.tell('.rd-left')[0], '1 done');
});
