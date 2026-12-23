// The plan (SPEC R2.c, R3.c): milestones, the path to an urgent card, the border, depth and the cards behind.
const test = require('node:test');
const assert = require('node:assert');
const plan = require('../src/plan.js');
const { mk } = require('./helpers.js');

const graph = (g, labels) => Object.entries(g).map(([n, bs]) => mk(Number(n), (labels || {})[n] || [], { blockedBy: bs }));

test('R3.d: behind counts the open cards that wait on a card, also through others (SE card_batch T7)', () => {
  const p = plan.build(graph({ 1: [], 2: [1], 3: [2], 4: [3], 5: [4], 6: [2], 7: [] }));
  assert.deepStrictEqual(p.behind(1).sort(), ['#2', '#3', '#4', '#5', '#6']);
  assert.deepStrictEqual(p.behind(2).sort(), ['#3', '#4', '#5', '#6']);
  assert.deepStrictEqual(p.behind(7), []);
  assert.deepStrictEqual(plan.build(graph({ 1: [], 2: [1] })).card(1).blocking, ['#2']);
});

test('R3.b: depth is the longest chain of open blockers; a cycle is endless (SE card_batch T8)', () => {
  const p = plan.build(graph({ 1: [], 2: [1], 3: [2], 4: [3, 1], 5: [4], 8: [9], 9: [8] }));
  assert.deepStrictEqual([1, 2, 4, 5].map((n) => p.depth(n)), [0, 1, 3, 4]);
  assert.strictEqual(p.depth(8), Infinity);
});

test('R3.b: a cycle with many layers behind it is seen in one pass', () => {
  const g = { 1: [2], 2: [1] };
  for (let n = 3; n < 80; n += 2) { g[n] = [n - 2, n - 1]; g[n + 1] = [n - 2, n - 1]; }
  const p = plan.build(graph(g));
  let asked = 0;
  for (const [, c] of p.cards) { const { blockedBy } = c; Object.defineProperty(c, 'blockedBy', { get: () => { asked += 1; if (asked > 10000) throw new Error('asked over 10000 times'); return blockedBy; } }); }
  assert.ok(Object.keys(g).reverse().every((n) => p.depth(Number(n)) === Infinity));
});

test('R3.b: a done or closed blocker holds nothing back; an unknown open issue does', () => {
  const p = plan.build([mk(1, ['se:accepted']), mk(2, [], { blockedBy: [1] }), mk(3, [], { blockedBy: [99] })]);
  assert.strictEqual(p.depth(2), 0);
  assert.strictEqual(p.frontier(2), true);
  assert.strictEqual(p.frontier(3), false);
  assert.deepStrictEqual(p.border, ['#2']);
});

test('R2.c: a milestone is met when all it depends on is met; the current and the next are the first unmet', () => {
  const cards = [
    mk(10, [], { milestone: true, blockedBy: [1, 2], title: 'M1' }),
    mk(20, [], { milestone: true, blockedBy: [10, 3], title: 'M2' }),
    mk(5, [], { milestone: true, blockedBy: [4], title: 'M0' }),
    mk(30, [], { milestone: true, blockedBy: [20, 6], title: 'M3' }),
    mk(1, ['se:output-blessed']), mk(2, ['se:build']), mk(3, []), mk(4, ['se:accepted']), mk(6, []),
  ];
  const p = plan.build(cards);
  assert.deepStrictEqual(p.milestones.map((m) => [m.number, m.met]), [[5, true], [10, false], [20, false], [30, false]]);
  assert.strictEqual(p.current, '#10');
  assert.strictEqual(p.next, '#20');
  assert.deepStrictEqual([2, 3, 6].map((n) => [p.card(n).milestone, p.milestoneRank(n)]), [['#10', 0], ['#20', 1], ['#30', 2]]);
  assert.strictEqual(p.milestoneRank(99), 2);
});

test('R2.c: a milestone after another runs later in plan order even with a lower number', () => {
  const p = plan.build([mk(1, [], { milestone: true, blockedBy: [2, 3] }), mk(2, [], { milestone: true, blockedBy: [4] }), mk(3, []), mk(4, [])]);
  assert.deepStrictEqual(p.milestones.map((m) => m.number), [2, 1]);
  assert.strictEqual(p.card(4).milestone, '#2');
  assert.strictEqual(p.card(3).milestone, '#1');
  assert.strictEqual(p.met(1), false);
});

test('R3.c: an urgent card puts every open card it depends on, directly or through others, in the urgent tier', () => {
  const p = plan.build(graph({ 1: [], 2: [1], 3: [2], 4: [], 5: [3] }, { 3: ['se:urgent'] }));
  assert.deepStrictEqual([1, 2, 3, 4, 5].map((n) => p.urgent(n)), [true, true, true, false, false]);
});
