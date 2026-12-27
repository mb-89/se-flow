// What a card is for (SPEC R5.u): what the page draws of the project's trace file, and what its boxes say. How the diagram looks is tested
// in test/page/run.cjs (T72d to T72l).
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { page } = require('./page-el.js');
const { chain, draw: diagram } = require('../src/page/trace.js');

const levels = ['requirement', 'use case', 'story', 'value'];
const req = (...way) => ({ kind: 'requirement', up: [], way });
const items = {
  F1: req('UC1', 'S1', 'Safe'), 'F1.a': { up: ['F1'], way: ['UC1', 'S1', 'Safe'] }, 'F1.b': { up: ['F1'], way: ['UC1', 'S1', 'Safe'] }, 'F1.c': { up: ['F1'], way: ['UC2', 'S2', 'Fast'] },
  F2: req('UC1', 'S1', 'Safe'), F3: req('UC1', 'S1', null), F4: req('UC1', 'S1', 'Fast'), F5: req('UC2', 'S2', 'Fast'), F6: req(null, null, 'Fast'), F7: req(null, null, null), F8: req('UC2', 'S2', 'Safe'), F9: req('UC2', 'S2', 'Good'),
  Q1: { ...req('UC2', 'S2', 'Safe'), every: true }, Q2: { ...req('UC1', 'S1', 'Safe'), every: true },
  UC1: { kind: 'use case', up: ['S1'] }, UC2: { kind: 'use case', up: ['S1', 'S2'] },
  S1: { kind: 'story', up: ['Safe'] }, S2: { kind: 'story', up: [] }, Safe: { kind: 'value', up: [] }, Fast: { kind: 'value', up: [] }, Good: { kind: 'value', up: [], implied: true },
};
const box = (b) => (b.id || '-') + (b.units.length ? '(' + b.units + ')' : '');
const draw = (serves) => {
  const c = chain({ levels, items }, serves);
  return { rows: c.rows.map((r) => r.boxes.map(box).join(' ')), lines: c.lines.map(([a, b, standIn]) => (a + (standIn ? '~' : '>') + b).replace(/\d:/g, '')), every: c.every };
};

test('R5.u: the picture is the one way of the first requirement the card serves', () => {
  assert.deepStrictEqual(draw(['F1', 'F5']), { rows: ['F1', 'UC1', 'S1', 'Safe'], lines: ['F1>UC1', 'UC1>S1', 'S1>Safe'], every: [] });
  assert.deepStrictEqual(draw(['F5', 'F1']).rows, ['F5', 'UC2', 'S2', 'Fast'], 'the order decides');
});

test('R5.u: beside it stands only what is on the same way: another use case, another value or no value is not in the picture', () => {
  assert.deepStrictEqual(draw(['F1', 'F2', 'F3', 'F4', 'F5', 'F8']).rows[0], 'F1 F2');
  assert.deepStrictEqual(draw(['F3', 'F1']).rows[0], 'F3', 'no value is a way of its own');
  assert.deepStrictEqual(draw(['F1', 'F2']).lines, ['F1>UC1', 'F2>UC1', 'UC1>S1', 'S1>Safe'], 'each line that is drawn, the lowest first');
});

test('R5.u: the parts of a requirement that go the same way share its box; a part with another way is not in it', () => {
  assert.deepStrictEqual(draw(['F1.a', 'F1.b', 'F1.c']).rows, ['F1(F1.a,F1.b)', 'UC1', 'S1', 'Safe']);
});

test('R5.u: what holds for every card is no box; only where a card serves nothing else, the first counts', () => {
  assert.deepStrictEqual(draw(['Q1', 'F1', 'Q2']), { rows: ['F1', 'UC1', 'S1', 'Safe'], lines: ['F1>UC1', 'UC1>S1', 'S1>Safe'], every: ['Q1', 'Q2'] });
  assert.deepStrictEqual(draw(['Q1', 'Q2']), { rows: ['Q1', 'UC2', 'S2', 'Safe'], lines: ['Q1>UC2', 'UC2>S2', 'S2~Safe'], every: ['Q2'] });
});

test('R5.u: a step nobody names is a box with no id; a line the file does not name is marked', () => {
  assert.deepStrictEqual(draw(['F5']).lines, ['F5>UC2', 'UC2>S2', 'S2~Fast'], 'the story does not name the value');
  assert.deepStrictEqual(draw(['F9']).lines, ['F9>UC2', 'UC2>S2', 'S2>Good'], 'a story need not name an implied value');
  assert.deepStrictEqual(draw(['F3']), { rows: ['F3', 'UC1', 'S1', '-'], lines: ['F3>UC1', 'UC1>S1', 'S1~'], every: [] });
  assert.deepStrictEqual(draw(['F6']), { rows: ['F6', '-', '-', 'Fast'], lines: ['F6~', '~', '~Fast'], every: [] });
  assert.deepStrictEqual(draw(['F7']).rows, ['F7', '-', '-', '-']);
});

test('R5.u: a file that states no way for the card draws nothing, and a value of the wrong form counts as none', () => {
  const old = Object.fromEntries(Object.entries(items).map(([id, { way, ...x }]) => [id, x]));
  for (const t of [null, {}, { facets: {} }, { items }, { levels }, { levels: [], items }, { levels, items: old }]) assert.strictEqual(chain(t, ['F1']), null);
  for (const serves of [[], ['X9'], ['UC1']]) assert.strictEqual(chain({ levels, items }, serves), null);
  const bad = { F1: { kind: 'requirement', up: 'UC1', way: ['UC1', 7] }, 'F1.a': { up: 'F1', way: ['UC1'] }, F2: { way: 'UC1' }, F3: null };
  assert.deepStrictEqual(chain({ levels, items: bad }, ['F1', 'F1.a', 'F2', 'F3']).rows.map((r) => r.boxes.map((b) => b.id || '-').join()), ['F1,F1.a', 'UC1', '-', '-']);
});

// ---------- the diagram ----------
const told = { levels, items: {
  Q5: { kind: 'requirement', title: '', text: 'SE shall say `why` it stops.', why: 'Nobody guesses.', path: 'plan/my work.md', up: ['UC1', 'R1'], way: ['UC1', 'S1', null], quality: 'Usability' },
  UC1: { kind: 'use case', title: 'Start', up: ['S1'] }, S1: { kind: 'story', title: 'first run', text: 'As a user, I want to start.', up: [] }, R1: { kind: 'risk', text: 'It grows.', up: [] },
  Q1: { kind: 'requirement', title: 'Safe', text: 'It asks no other host.', every: true, up: [], way: ['UC1', 'S1', null] }, F2: { ...req('UC1', 'S1', null), title: 'Two' }, 'F2.a': { up: ['F2'], way: ['UC1', 'S1', null], text: 'It shall save.' }, 'F2.b': { up: ['F2'], way: ['UC1', 'S1', null] },
} };
function drawn(serves, trace = told) {
  const p = page(), root = diagram(p.el, trace, { id: 'ER1.4', title: 'Error IDs', serves, repo: 'acme/proj' }, false);
  if (root) p.document.body.append(root);
  const box = (key) => root.querySelector(`[data-box="${key}"]`);
  return { ...p, root, box, tip: () => (root.querySelector('.t-tip') ? root.tell('.t-tip p') : null), boxes: () => root.querySelectorAll('.t-box').map((x) => x.textContent || '[' + x.getAttribute('aria-label') + ']') };
}

test('R5.u: the diagram goes from the value down to the card, with an empty box for a step that nobody names', () => {
  const d = drawn(['Q5']);
  assert.deepStrictEqual(d.boxes(), ['[no value]', 'S1 first run', 'UC1 Start', 'Q5 say `why` it stops.', 'ER1.4 Error IDs']);
  assert.deepStrictEqual(d.root.tell('.t-level'), ['value', 'story', 'use case', 'requirement']);
  assert.deepStrictEqual(d.root.querySelectorAll('path').map((x) => x.getAttribute('class') || ''), ['', '', '', 't-none'], 'dashed to the gap');
  assert.strictEqual(drawn(['X9']).root, null, 'with no way there is no diagram');
});

test('R5.u: parts of one requirement share a box, which names each of them', () => {
  assert.strictEqual(drawn(['F2.a', 'F2.b']).box('0:F2').textContent, 'F2.a, b Two');
  assert.strictEqual(drawn(['F2.a']).box('0:F2').textContent, 'F2.a save.', 'one part alone speaks for itself');
});

test('R5.u: a tap opens the whole text of a box, why it is there and where it is from; the next tap closes it', () => {
  const d = drawn(['Q5']);
  assert.strictEqual(d.tip(), null, 'no text before it is asked for');
  d.box('0:Q5').click();
  assert.deepStrictEqual(d.tip(), ['Q5', 'Usability', 'SE shall say why it stops.', 'Nobody guesses.', 'R1 risk: It grows.', 'my work.md']);
  assert.strictEqual(d.root.querySelector('.t-tip a').getAttribute('href'), 'https://github.com/acme/proj/blob/HEAD/plan/my%20work.md');
  assert.strictEqual(d.root.querySelectorAll('path.on').length, 4, 'its way stands out, up to the value and down to the card');
  d.box('2:S1').click();
  assert.deepStrictEqual(d.tip(), ['S1 first run', 'As a user, I want to start.']);
  d.box('2:S1').click();
  assert.strictEqual(d.tip(), null);
});

test('R5.u: the card itself says what it keeps as every issue does; Escape and a tap beside it close the details', () => {
  const d = drawn(['Q5', 'Q1']);
  const open = () => { d.box('card').click(); return d.tip(); };
  assert.deepStrictEqual(open(), ['ER1.4 Error IDs', 'As every issue, it also keeps:', 'Q1 Safe: It asks no other host.']);
  d.box('card').fire('keydown', { key: 'Escape' });
  assert.strictEqual(d.tip(), null);
  open();
  d.document.body.fire('pointerdown');
  assert.strictEqual(d.tip(), null);
});
