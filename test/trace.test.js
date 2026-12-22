// What a card is for (SPEC R5.s): what the page draws of the project's trace file. The diagram itself is tested in
// test/page/run.cjs (T72d to T72l).
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { chain } = require('../src/page/trace.js');

const levels = ['requirement', 'use case', 'story', 'value'];
const req = (...way) => ({ kind: 'requirement', up: [], way });
const items = {
  F1: req('UC1', 'S1', 'Safe'), 'F1.a': { up: ['F1'], way: ['UC1', 'S1', 'Safe'] }, 'F1.b': { up: ['F1'], way: ['UC1', 'S1', 'Safe'] }, 'F1.c': { up: ['F1'], way: ['UC2', 'S2', 'Fast'] },
  F2: req('UC1', 'S1', 'Safe'), F3: req('UC1', 'S1', null), F4: req('UC1', 'S1', 'Fast'), F5: req('UC2', 'S2', 'Fast'), F6: req(null, null, 'Fast'), F7: req(null, null, null),
  Q1: { ...req('UC2', 'S2', 'Safe'), every: true }, Q2: { ...req('UC1', 'S1', 'Safe'), every: true },
  UC1: { kind: 'use case', up: ['S1'] }, UC2: { kind: 'use case', up: ['S1', 'S2'] },
  S1: { kind: 'story', up: ['Safe'] }, S2: { kind: 'story', up: [] }, Safe: { kind: 'value', up: [] }, Fast: { kind: 'value', up: [] },
};
const box = (b) => (b.more ? '+' + b.more.map((e) => (e.units.join('&') || e.id) + ':' + e.way.join('/')) : (b.id || '-') + (b.units.length ? '(' + b.units + ')' : ''));
const draw = (serves, most) => {
  const c = chain({ levels, items }, serves, most);
  return { rows: c.rows.map((r) => r.boxes.map(box).join(' ')), lines: c.lines.map(([a, b, standIn]) => (a + (standIn ? '~' : '>') + b).replace(/\d:/g, '')), every: c.every };
};

test('R5.s: the picture is the one way of the first requirement the card serves', () => {
  assert.deepStrictEqual(draw(['F1', 'F5']), { rows: ['F1 +F5:UC2/S2/Fast', 'UC1', 'S1', 'Safe'], lines: ['F1>UC1', 'UC1>S1', 'S1>Safe'], every: [] });
  assert.deepStrictEqual(draw(['F5', 'F1']).rows, ['F5 +F1:UC1/S1/Safe', 'UC2', 'S2', 'Fast'], 'the order decides');
});

test('R5.s: beside it stands what leads the same way; another use case or another value stands behind "+n" with its own way', () => {
  assert.deepStrictEqual(draw(['F1', 'F2', 'F3', 'F4', 'F5']).rows[0], 'F1 F2 F3 +F4:UC1/S1/Fast,F5:UC2/S2/Fast');
  assert.deepStrictEqual(draw(['F1', 'F2', 'F3', 'F4'], 2).rows[0], 'F1 F2 +F3:UC1/S1/,F4:UC1/S1/Fast', 'at most two side by side');
  assert.deepStrictEqual(draw(['F1', 'F2', 'F3']).lines, ['F1>UC1', 'F2>UC1', 'F3>UC1', 'UC1>S1', 'S1>Safe'], 'each line that is drawn, the lowest first');
});

test('R5.s: the parts of a requirement that go the same way share its box; a part with another way stands on its own', () => {
  assert.deepStrictEqual(draw(['F1.a', 'F1.b', 'F1.c']).rows, ['F1(F1.a,F1.b) +F1.c:UC2/S2/Fast', 'UC1', 'S1', 'Safe']);
});

test('R5.s: what holds for every card is neither a box nor behind "+n"; only where a card serves nothing else, the first counts', () => {
  assert.deepStrictEqual(draw(['Q1', 'F1', 'Q2']), { rows: ['F1', 'UC1', 'S1', 'Safe'], lines: ['F1>UC1', 'UC1>S1', 'S1>Safe'], every: ['Q1', 'Q2'] });
  assert.deepStrictEqual(draw(['Q1', 'Q2']), { rows: ['Q1', 'UC2', 'S2', 'Safe'], lines: ['Q1>UC2', 'UC2>S2', 'S2~Safe'], every: ['Q2'] });
});

test('R5.s: a step nobody names is a box with no id; a line the file does not name is marked', () => {
  assert.deepStrictEqual(draw(['F5']).lines, ['F5>UC2', 'UC2>S2', 'S2~Fast'], 'the story does not name the value');
  assert.deepStrictEqual(draw(['F3']), { rows: ['F3', 'UC1', 'S1', '-'], lines: ['F3>UC1', 'UC1>S1', 'S1~'], every: [] });
  assert.deepStrictEqual(draw(['F6']), { rows: ['F6', '-', '-', 'Fast'], lines: ['F6~', '~', '~Fast'], every: [] });
  assert.deepStrictEqual(draw(['F7']).rows, ['F7', '-', '-', '-']);
});

test('R5.s: a file that states no way for the card draws nothing, and a value of the wrong form counts as none', () => {
  const old = Object.fromEntries(Object.entries(items).map(([id, { way, ...x }]) => [id, x]));
  for (const t of [null, {}, { facets: {} }, { items }, { levels }, { levels: [], items }, { levels, items: old }]) assert.strictEqual(chain(t, ['F1']), null);
  for (const serves of [[], ['X9'], ['UC1']]) assert.strictEqual(chain({ levels, items }, serves), null);
  const bad = { F1: { kind: 'requirement', up: 'UC1', way: ['UC1', 7] }, 'F1.a': { up: 'F1', way: ['UC1'] }, F2: { way: 'UC1' }, F3: null };
  assert.deepStrictEqual(chain({ levels, items: bad }, ['F1', 'F1.a', 'F2', 'F3']).rows.map((r) => r.boxes.map((b) => b.id || '-').join()), ['F1,F1.a', 'UC1', '-', '-']);
});
