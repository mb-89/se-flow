// What a card is for (SPEC R5.s): the chain the page draws from the project's trace file. The diagram itself is tested in
// test/page/run.cjs (T72d to T72f).
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { chain } = require('../src/page/trace.js');

const levels = ['requirement', 'use case', 'story', 'value'];
const it = (kind, ...up) => ({ kind, up });
const items = {
  F1: it('requirement', 'UC1', 'UC2'), 'F1.a': { up: ['F1'] }, 'F1.b': { up: ['F1'] },
  F2: it('requirement', 'UC2', 'Fast'), F3: it('requirement', 'Fast', 'R1'), F4: it('requirement', 'F2'), F5: it('requirement'),
  F6: it('requirement', 'UC1', 'UC2', 'UC3', 'UC4', 'UC5'), R1: it('risk'),
  UC1: it('use case', 'S1'), UC2: it('use case', 'S1', 'S2'), UC3: it('use case', 'S2'), UC4: it('use case', 'S2'), UC5: it('use case', 'S2'),
  S1: it('story', 'Safe'), S2: it('story'), Safe: it('value'), Fast: it('value'),
};
const draw = (serves, most) => {
  const c = chain({ levels, items }, serves, most);
  return { rows: c.rows.map((r) => r.boxes.map((b) => b.id || (b.more ? '+' + b.more : '-')).join(' ')), lines: c.lines.map((l) => l.join('>').replace(/\d:/g, '')) };
};

test('R5.s: the parts of a requirement share its box, and the chain goes up to the value', () => {
  assert.deepStrictEqual(draw(['F1.a', 'F1.b']), { rows: ['F1', 'UC1 UC2', 'S1 S2', 'Safe'], lines: ['F1>UC1', 'F1>UC2', 'UC1>S1', 'UC2>S1', 'UC2>S2', 'S1>Safe'] });
  assert.deepStrictEqual(chain({ levels, items }, ['F1.b', 'F2']).rows[0].boxes.map((b) => [b.id, b.units]), [['F1', ['F1.b']], ['F2', []]]);
});

test('R5.s: a step the file lacks is a box with no id, and the line goes through it', () => {
  assert.deepStrictEqual(draw(['F5']), { rows: ['F5', '-', '-', '-'], lines: ['F5>', '>', '>'] });
  assert.deepStrictEqual(draw(['F3']), { rows: ['F3', '-', '-', 'Fast'], lines: ['F3>', '>', '>Fast'] });
  assert.deepStrictEqual(draw(['F1', 'F5']).rows, ['F1 F5', 'UC1 UC2 -', 'S1 S2 -', 'Safe -'], 'beside the chain of another requirement');
  assert.deepStrictEqual(draw([]).rows, ['-', '-', '-', '-'], 'a card that serves nothing');
  assert.deepStrictEqual(draw(['X9.a']).rows, ['X9.a', '-', '-', '-'], 'a unit the file does not know');
});

test('R5.s: a value the requirement names itself counts, not those of its stories; a requirement from another goes through it', () => {
  assert.deepStrictEqual(draw(['F2']).rows, ['F2', 'UC2', 'S1 S2', 'Fast']);
  assert.deepStrictEqual(draw(['F4']).rows, ['F4', 'UC2', 'S1 S2', 'Fast']);
});

test('R5.s: at most three boxes side by side, the ones most of the card leads to first, then the order of the file; the rest stand behind one', () => {
  assert.deepStrictEqual(draw(['F6', 'F2']).rows, ['F2 F6', 'UC2 UC1 UC3 +UC4,UC5', 'S1 S2', 'Safe Fast']);
  assert.deepStrictEqual(draw(['F6'], 2).rows[1], 'UC1 UC2 +UC3,UC4,UC5');
  assert.ok(draw(['F6']).lines.includes('+>S2'), 'its lines go to the one box');
});

test('R5.s: a circle in the file ends, and a file with no chain gives none', () => {
  assert.deepStrictEqual(chain({ levels, items: { A: it('requirement', 'B'), B: it('requirement', 'A') } }, ['A']).rows.map((r) => r.boxes.length), [1, 1, 1, 1]);
  for (const t of [null, {}, { facets: {} }, { items }, { levels }, { levels: [], items }]) assert.strictEqual(chain(t, ['F1']), null);
});
