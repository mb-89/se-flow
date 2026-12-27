// A tap goes only to what the finger aimed at (SPEC R5.t): the rule alone, on places and times that the test gives. That it holds in the
// whole page, whatever moves it, is tested in test/page/run.cjs.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { page } = require('./page-el.js');
const { guardTaps } = require('../src/page/aim.js');

// Two buttons, the one under the other, with the clock of the test. at(ms): the time goes on, and the page looks as often as it does.
function buttons(ms = 500) {
  const { document, window, el } = page(), said = [];
  let now = 0, look = () => {};
  Object.defineProperty(globalThis, 'performance', { value: { now: () => now }, configurable: true });
  const every = globalThis.setInterval;
  globalThis.setInterval = (f) => { look = f; };
  try { guardTaps({ boxes: '.row', selector: '.row [data-act]', idOf: (b) => b.closest('.row').dataset.key, ms }); } finally { globalThis.setInterval = every; }
  const rows = ['one', 'two'].map((key, n) => {
    const b = el('button', { 'data-act': 'bless' }), row = el('div', { class: 'row', 'data-key': key }, b);
    b.addEventListener('click', () => said.push(key));
    document.body.append(row);
    row.box = b.box = { x: 10, y: 100 + 50 * n, w: 80, h: 40 };
    return { b, row, move(y) { row.box = b.box = { ...b.box, y }; } };
  });
  const at = (more) => { for (let t = 0; t < more; t += 100) { now += 100; look(); } };
  // A finger comes down on what stands at the point, and the click comes `later`.
  const tap = (y, { later = 0, on = null } = {}) => {
    const under = () => on || (rows.find(({ b }) => b.box && y >= b.box.y && y <= b.box.y + 40) || { b: document.body }).b;
    window.fire('pointerdown', { timeStamp: now, clientX: 40, clientY: y });
    now += later;
    under().fire('click', { detail: 1, timeStamp: now, clientX: 40, clientY: y });
    return said.splice(0).join();
  };
  return { at, tap, rows, said, document, window, el };
}

test('R5.t: a tap on a button that has stood under the finger counts', () => {
  const p = buttons();
  p.at(600);
  assert.strictEqual(p.tap(120), 'one');
  assert.strictEqual(p.tap(160), 'two');
});

test('R5.t: a button that has just come under the finger takes no answer, and takes one when it has stood', () => {
  const p = buttons();
  p.at(600);
  p.rows[0].move(400);
  p.rows[1].move(100); // the card that was answered went, and the next one stands in its place
  assert.strictEqual(p.tap(120), '', 'at once: nothing');
  p.at(300);
  assert.strictEqual(p.tap(120), '', 'it still stands too short');
  p.at(400);
  assert.strictEqual(p.tap(120), 'two', 'when it stands: the answer');
});

test('R5.t: a button that moves between the finger and its click takes no answer', () => {
  const p = buttons();
  p.at(600);
  p.window.fire('pointerdown', { timeStamp: performance.now(), clientX: 40, clientY: 120 });
  p.rows[0].move(400);
  p.rows[1].move(100);
  p.at(100);
  p.rows[1].b.fire('click', { detail: 1, timeStamp: performance.now(), clientX: 40, clientY: 120 });
  assert.deepStrictEqual(p.said, []);
});

test('R5.t: a key answers at once, also on a row that has just moved', () => {
  const p = buttons();
  p.at(600);
  p.rows[0].move(400);
  p.rows[0].b.fire('click', { detail: 0, timeStamp: performance.now() });
  assert.deepStrictEqual(p.said, ['one']);
});

test('R5.t: a second tap at once, on what the first one had closed, answers no card that stood under it', () => {
  const p = buttons();
  const menu = p.el('div', {});
  p.document.body.append(menu);
  menu.box = { x: 0, y: 0, w: 300, h: 300 };
  p.at(600);
  p.tap(120, { on: menu });
  menu.box = null; // it closed
  p.at(100);
  assert.strictEqual(p.tap(120), '', 'the second tap meant the menu');
  p.at(600);
  assert.strictEqual(p.tap(120), 'one', 'a later tap means the card');
});

test('R5.t: what is no button is not held back, and with 0 ms the rule is off', () => {
  const p = buttons();
  let free = 0;
  p.document.body.addEventListener('click', () => { free += 1; });
  p.tap(700);
  assert.strictEqual(free, 1, 'a click beside each button');
  const off = buttons(0);
  assert.strictEqual(off.tap(120), 'one', 'no look was taken, and the tap counts');
});
