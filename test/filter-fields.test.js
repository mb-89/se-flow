// The fields of the filter menu (SPEC R5.s): the values with their counts, what is picked, and that a poll disturbs nobody.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { page } = require('./page-el.js');
const { filterFields } = require('../src/page/filter-fields.js');

function fields() {
  const p = page(), picked = new Set(), container = p.el('div', {});
  p.document.body.append(container);
  const f = filterFields({ el: p.el, container, isSelected: (key, v) => picked.has(key + ' ' + v), onSelect: (key, v) => { const k = key + ' ' + v; if (!picked.delete(k)) picked.add(k); } });
  const pill = (key) => p.$(`[data-field="${key}"]`), value = (v) => p.$(`[data-value="${v}"]`), menu = (key) => pill(key).nextElementSibling;
  // The press closes an open list by itself, as the browser does; the click comes after it.
  const tap = (key) => { pill(key).fire('pointerdown'); if (menu(key).popped) menu(key).hidePopover(); pill(key).click({ detail: 1 }); };
  return { ...p, container, picked, pill, value, menu, tap, draw: f.draw };
}
const group = (values, more) => ({ key: 'group', label: 'Group', values, more }), step = { key: 'step', label: 'Step', values: [['design input', 3], ['design output', 1]] };

test('R5.s: each field is a pill with the number of its values, and opens to the values with their counts', () => {
  const f = fields();
  f.draw([group([['ER1', 4], ['Forms', 1]]), step]);
  assert.deepStrictEqual(f.container.tell('.pill'), ['Group2', 'Step2']);
  f.tap('group');
  assert.deepStrictEqual([f.menu('group').popped, f.pill('group').getAttribute('aria-expanded')], [true, 'true']);
  assert.deepStrictEqual(f.menu('group').tell('button'), ['ER14', 'Forms1']);
  f.tap('group');
  assert.strictEqual(f.menu('group').popped, false, 'the second tap closes it, and does not open it again');
});

test('R5.s: while the list is still read each count is the least there is', () => {
  const f = fields();
  f.draw([group([['ER1', 4]], true)]);
  assert.deepStrictEqual([f.container.tell('.pill')[0], f.menu('group').tell('button')[0]], ['Group1+', 'ER14+']);
});

test('R5.s: a tap picks a value, the next one takes it back, and the pill shows that something is picked', () => {
  const f = fields();
  f.draw([group([['ER1', 4], ['Forms', 1]]), step]);
  f.value('Forms').click();
  assert.deepStrictEqual([...f.picked], ['group Forms']);
  assert.deepStrictEqual([f.value('Forms'), f.value('ER1')].map((b) => b.getAttribute('aria-checked')), ['true', 'false']);
  assert.deepStrictEqual([f.pill('group').dataset.picked, f.pill('step').dataset.picked], ['1', '']);
  f.value('Forms').click();
  assert.deepStrictEqual([f.picked.size, f.pill('group').dataset.picked], [0, '']);
});

test('R5.s: a poll that brings another value keeps the open list and the focus in it; one that brings nothing draws nothing', () => {
  const f = fields();
  f.draw([group([['ER1', 4], ['Forms', 1]]), step]);
  f.tap('group');
  f.value('Forms').focus();
  const was = f.value('Forms');
  f.draw([group([['ER1', 4], ['Forms', 1]]), step]);
  assert.strictEqual(f.value('Forms'), was);
  f.draw([group([['ER1', 4], ['Forms', 1], ['ZZ1', 1]]), step]);
  assert.deepStrictEqual(f.menu('group').tell('button'), ['ER14', 'Forms1', 'ZZ11']);
  assert.strictEqual(f.menu('group').popped, true);
  assert.strictEqual(f.document.activeElement.dataset.value, 'Forms');
});
