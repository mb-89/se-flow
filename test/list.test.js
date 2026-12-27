// The list (SPEC R5.s): which card stands under which header, in which order, and what the filter lets through. How the table looks and
// what a poll does to it are tested in test/page/run.cjs. The filter language has its own test (query.test.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { page } = require('./page-el.js');
const { listTable } = require('../src/page/list.js');

const STATES = [{ id: 'waiting', name: 'Waiting for you' }, { id: 'working', name: 'Being worked on' }, { id: 'buffer', name: 'Buffer', stands: true }, { id: 'blocked', name: 'Blocked', closed: true }];
const COLUMNS = [
  { key: 'rank', label: 'Rank', short: '#', shown: true, unique: true, value: (c) => c.rank },
  { key: 'title', label: 'Issue', cls: 'title', shown: true, stays: true, also: 'ticket', value: (c) => c.title, marks: (c) => ['#' + c.n] },
  { key: 'group', label: 'Group', shown: true, pick: true, groups: true, value: (c) => c.group },
  { key: 'status', label: 'Status', pick: true, groups: STATES, value: (c) => (STATES.find((s) => s.id === c.status) || {}).name, also: 'state', marks: (c) => (c.parked ? ['parked'] : []) },
  { key: 'issue', label: 'Number', value: (c) => c.n, text: (c) => '#' + c.n },
];
// By rank, as the page gives them.
const CARDS = [[1, 'ER1.4 Error IDs', 'ER1', 'waiting'], [2, 'TPL10 Tenth', 'TPL', 'waiting'], [3, 'TPL2 Second', 'tpl', 'waiting', true], [4, 'No id at all', '', 'waiting'], [5, 'ER1.6 In work', 'ER1', 'working'], [6, 'ER1.8 Behind', 'ER1', 'blocked']]
  .map(([n, title, group, status, parked], k) => ({ n, title, group, status, parked, rank: k + 1 }));

// The list of a device that keeps `state`. drawn(): { the name of a header: the numbers of its cards that show }.
function list(state = {}, cards = CARDS) {
  const p = page(), root = p.el('section', {}), w = { kept: null, changed: [] };
  p.document.body.append(root);
  const t = listTable({ el: p.el, root, state, keep: (st) => { w.kept = JSON.parse(JSON.stringify(st)); }, changed: (sort) => w.changed.push(!!sort), columns: COLUMNS, last: 'Answer', by: 'status' });
  const drawn = (more) => {
    const out = {};
    for (const g of t.groups(cards, more)) {
      const rows = g.cards.map((c) => { const r = p.el('div', { 'data-n': c.n }); r.hidden = !t.lets(c); return r; });
      t.put(g.el.querySelector('.items'), rows);
      t.count(g, more);
      if (!g.el.hidden) out[g.el.tell('.name')[0]] = rows.filter((r) => !r.hidden).map((r) => Number(r.dataset.n)).join();
    }
    return out;
  };
  const type = (text) => { const f = p.$('.list-find'); f.value = text; f.fire('input'); };
  return { ...p, ...w, w, t, root, drawn, type, tap: (key, more) => p.$(`[data-sort="${key}"]`).click(more), pill: (id) => p.$(`[data-pill="${id}"]`).click(), head: () => p.$('.list-head').children.filter((x) => x.dataset.col && !x.hidden).map((x) => x.dataset.col).join() };
}
const waiting = (l) => l.drawn()['Waiting for you'];

test('R5.s: from the start one header for each state, in their order, with the cards by rank; one with no card is not there, but the buffer', () => {
  const l = list();
  assert.deepStrictEqual(l.drawn(), { 'Waiting for you': '1,2,3,4', 'Being worked on': '5', Buffer: '', Blocked: '6' });
  assert.deepStrictEqual(l.root.tell('.queue > summary'), ['Waiting for you 4', 'Being worked on 1', 'Buffer 0', 'Blocked 1']);
  assert.deepStrictEqual(l.root.querySelectorAll('.queue').map((d) => d.open), [true, true, true, false], 'Blocked starts folded');
  assert.strictEqual(l.head(), 'rank,title,group,last');
  const none = list({}, []);
  assert.deepStrictEqual(none.drawn(true), {}, 'while the list is still read no header says 0');
});

test('R5.s: while the list is still read each count says that there may be more', () => {
  const l = list();
  l.drawn(true);
  assert.strictEqual(l.root.tell('.count')[0], '4+');
});

test('R5.s: a tap on a head sorts up, the next one down; numbers in a name count as numbers, and a card with no value comes last both times', () => {
  const l = list();
  l.tap('title');
  assert.strictEqual(waiting(l), '1,4,3,2', 'TPL2 before TPL10');
  assert.strictEqual(l.$('[data-sort="title"]').getAttribute('aria-label'), 'Issue, sorted ascending');
  l.tap('title');
  assert.strictEqual(waiting(l), '2,3,4,1');
  l.tap('group');
  assert.strictEqual(waiting(l), '1,2,3,4', '"tpl" and "TPL" are equal, and equal ones keep the rank');
  l.tap('group');
  assert.strictEqual(waiting(l), '2,3,1,4');
  l.tap('rank');
  assert.strictEqual(waiting(l), '1,2,3,4');
  assert.ok(l.w.changed.every(Boolean), 'the page draws each time, and stays where it is');
});

test('R5.s: a tap with Shift sorts by a further column', () => {
  const l = list();
  l.tap('group');
  l.tap('title', { shiftKey: true });
  assert.strictEqual(waiting(l), '1,3,2,4');
  l.tap('title', { shiftKey: true });
  assert.strictEqual(waiting(l), '1,2,3,4', 'the titles down, the groups stay up');
});

test('R5.s: the list groups by another column, turned, or by nothing', () => {
  const l = list();
  l.pill('group-group');
  assert.deepStrictEqual(l.drawn(), { 'Group: ER1': '1,5,6', 'Group: TPL': '2,3', 'Group: none': '4' }, 'two spellings are one group');
  l.pill('group-turn-group');
  assert.deepStrictEqual(Object.keys(l.drawn()), ['Group: TPL', 'Group: ER1', 'Group: none']);
  l.pill('group-off-group');
  assert.deepStrictEqual(l.drawn(), { '': '1,2,3,4,5,6' });
  assert.ok(l.$('.queue').classList.contains('bare'), 'one list with no header');
});

test('R5.s: the filter narrows by the picked values: one of each field must fit', () => {
  const l = list();
  l.drawn();
  const pick = (v) => { l.$(`.filter-values [data-value="${v}"]`).click(); };
  pick('ER1');
  assert.deepStrictEqual(l.drawn(), { 'Waiting for you': '1', 'Being worked on': '5', Buffer: '', Blocked: '6' });
  pick('TPL');
  assert.strictEqual(waiting(l), '1,2,3', 'a second value of the field joins');
  pick('Waiting for you');
  assert.deepStrictEqual(l.drawn(), { 'Waiting for you': '1,2,3', Buffer: '' }, 'another field narrows');
  assert.strictEqual(l.$('.list-filtered').hidden, false, 'the list says that it is filtered');
  l.$('.list-clear').click();
  assert.strictEqual(waiting(l), '1,2,3,4');
  assert.strictEqual(l.$('.list-filtered').hidden, true);
});

test('R5.s: the words of the filter find a column by its name, a mark and a number; a text on its way keeps the last filter and says why', () => {
  const l = list(), why = () => [l.$('.list-why').hidden, l.$('.list-why').textContent !== '', l.$('.list-find').getAttribute('aria-invalid')];
  for (const [words, want] of [['group: tpl', '2,3'], ['group: tpl and not parked', '2'], ['second', '3'], ['issue: 2', '2,3'], ['ticket: tpl10', '2'], ['number: 4', '4'], ['', '1,2,3,4']]) {
    l.type(words);
    assert.strictEqual(waiting(l), want, words);
  }
  l.type('group: tpl');
  assert.deepStrictEqual(why(), [true, false, null]);
  l.type('group: tpl or group:');
  assert.strictEqual(waiting(l), '2,3', 'the last filter that could be read');
  assert.deepStrictEqual(why(), [false, true, 'true']);
});

test('R5.s: the device keeps the sort, the filter, the columns and the folds', async () => {
  const l = list();
  l.drawn();
  l.tap('title');
  l.type('group: tpl');
  l.pill('issue');
  l.$('[data-queue="working"] > summary').click();
  await new Promise(setImmediate);
  const next = list(l.w.kept);
  assert.strictEqual(waiting(next), '3,2');
  assert.strictEqual(next.$('.list-find').value, 'group: tpl');
  assert.strictEqual(next.head(), 'rank,title,group,issue,last');
  assert.strictEqual(next.$('[data-queue="working"]').open, false);
});

test('R5.s: whatever the device remembers, the list opens and shows the cards', () => {
  for (const state of [{ words: 7, good: null }, { words: 'group:', good: '((' }, { picked: { gone: ['x'], group: 'ER1' } }, { picked: null }]) assert.strictEqual(waiting(list(state)), '1,2,3,4', JSON.stringify(state));
});

test('R5.s: the menu shows and hides the columns; the title stays', () => {
  const l = list(), row = l.el('div', {}, l.el('button', { text: 'Bless' }));
  l.t.cells(row, CARDS[1]);
  assert.deepStrictEqual(row.tell('.cell'), ['2', 'TPL10 Tenth', 'TPL']);
  l.pill('issue');
  l.pill('rank');
  l.t.cells(row, CARDS[1]);
  assert.deepStrictEqual(row.tell('.cell'), ['TPL10 Tenth', 'TPL', '#2']);
  assert.strictEqual(row.lastElementChild.textContent, 'Bless', 'the buttons stay');
  assert.strictEqual(l.$('[data-pill="title"]').disabled, true);
  l.pill('title');
  assert.strictEqual(l.head(), 'title,group,issue,last');
});

test('R5.s: a new order moves the other rows around the one that has the focus', () => {
  const l = list(), box = l.el('div', {}), rows = [1, 2, 3].map((n) => l.el('div', { 'data-n': n }, l.el('button', {})));
  l.document.body.append(box);
  const order = () => box.children.map((x) => x.dataset.n).join('');
  l.t.put(box, rows);
  const at = rows[2].firstElementChild;
  at.focus();
  l.t.put(box, [rows[2], rows[1], rows[0]]);
  assert.strictEqual(order(), '321');
  assert.strictEqual(l.document.activeElement, at, 'a row that moves would lose it');
  l.t.put(box, [rows[2]]);
  assert.strictEqual(order(), '3');
});
