// The options menu of the list (SPEC R5.s): what opens and closes it. Where it stands on the screen is tested in test/page/run.cjs.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { page } = require('./page-el.js');
const { optionsMenu } = require('../src/page/options-menu.js');

function menu() {
  const p = page(), m = optionsMenu({ label: 'Table options', toggleClass: 'list-options', panelClass: 'list-menu' }), taps = [];
  const inside = p.el('button', {}), beside = p.el('button', {});
  beside.addEventListener('click', () => taps.push('beside'));
  m.panel.append(inside);
  p.document.body.append(m.toggle, m.panel, beside);
  // A finger on an element: the press, and the click after it.
  const tap = (e) => { e.fire('pointerdown'); e.fire('mousedown', { detail: 1 }); e.click({ detail: 1 }); };
  const isOpen = () => { assert.strictEqual(m.toggle.getAttribute('aria-expanded'), String(!m.panel.hidden), 'it says so to a reader of the screen'); return !m.panel.hidden && m.panel.popped; };
  return { ...p, ...m, inside, beside, taps, tap, isOpen };
}

test('R5.s: the button opens the menu, and closes it again; a tap in the menu keeps it', () => {
  const m = menu();
  assert.strictEqual(m.isOpen(), false);
  m.tap(m.toggle);
  assert.strictEqual(m.isOpen(), true);
  m.tap(m.inside);
  assert.strictEqual(m.isOpen(), true);
  m.tap(m.toggle);
  assert.strictEqual(m.isOpen(), false);
});

test('R5.s: the first tap beside the open menu only closes it; the next one counts', () => {
  const m = menu();
  m.tap(m.toggle);
  m.tap(m.beside);
  assert.deepStrictEqual([m.isOpen(), m.taps], [false, []]);
  m.tap(m.beside);
  assert.deepStrictEqual(m.taps, ['beside']);
});

test('R5.s: a key on a button beside the menu counts at once, and the focus that leaves the menu closes it', () => {
  const m = menu();
  m.tap(m.toggle);
  m.inside.focus();
  m.beside.focus();
  assert.strictEqual(m.isOpen(), false);
  m.beside.click({ detail: 0 });
  assert.deepStrictEqual(m.taps, ['beside']);
});

test('R5.s: Escape closes the menu and gives the focus back to its button; a list that is open in it closes first', () => {
  const m = menu();
  m.tap(m.toggle);
  m.inside.focus();
  const list = m.el('div', {});
  m.panel.append(list);
  list.showPopover();
  m.inside.fire('keydown', { key: 'Escape' });
  assert.strictEqual(m.isOpen(), true, 'this Escape is for the list');
  list.hidePopover();
  m.inside.fire('keydown', { key: 'a' });
  assert.strictEqual(m.isOpen(), true);
  m.inside.fire('keydown', { key: 'Escape' });
  assert.strictEqual(m.isOpen(), false);
  assert.strictEqual(m.document.activeElement, m.toggle);
});
