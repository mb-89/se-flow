// The road of the Plan (SPEC R5.x): which line each open issue stands on and where, the two borders, the goals and the thick links.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { PHASES, phaseOf, build, fit, place, LEAST } = require('../src/road.js');

const stop = (id, phase, more) => ({ key: 'a/b#' + id, id, repo: 'a/b', phase, level: 0, held: 0, blockers: [], waits: 0, total: 0, goal: false, ...more });
const many = (n, name, phase, more) => Array.from({ length: n }, (_, k) => stop(name + (k + 1), phase, more));
const ofRepo = (n, repo) => Array.from({ length: n }, (_, k) => stop(null, 'none', { key: repo + '#' + (k + 1), repo }));
const road = (stops, more) => build(stops, { lines: 12, done: [], ...more });
const names = (m) => m.lanes.map((l) => l.name);
const ids = (l) => l.map((x) => x.id);

test('R5.x: how far an issue is: its state says it, and the mark of provisional work goes before each state', () => {
  const card = (state, body) => ({ state, body: body || '', answer: null });
  assert.deepStrictEqual(['wait-output', 'input-blessed', 'build', 'wait-input', 'design', 'ready', null].map((s) => phaseOf(card(s))), ['built', 'blessed', 'blessed', 'design', 'none', 'none', 'none']);
  assert.strictEqual(phaseOf(card('sent-back')), 'none', 'the design went back');
  assert.strictEqual(phaseOf(card('sent-back', '## Implementation\n\nBuilt.\n')), 'blessed', 'the result went back');
  for (const s of ['wait-output', 'wait-input', 'build']) assert.strictEqual(phaseOf(card(s), true), 'provisional');
});
test('R5.x: built, provisional, blessed, designed, no design: this order, and the built border stands above the provisional ones', () => {
  const m = road([stop('X1', 'none'), stop('X2', 'design'), stop('X3', 'provisional'), stop('X4', 'built'), stop('X5', 'blessed'), stop('X6', 'built')]), l = m.lanes[0];
  assert.deepStrictEqual(l.rows.map(ids), [['X4', 'X6'], ['X3'], ['X5'], ['X2'], ['X1']]);
  assert.deepStrictEqual([l.built, l.end], [1, 4]);
  const p = place(m, 404), [line] = p.lines, y = (id) => p.at.get('a/b#' + id).y;
  assert.ok(y('X4') < line.yBuilt && line.yBuilt < y('X3') && y('X2') < line.yEnd && line.yEnd < y('X1'));
  const [only] = road(many(3, 'X', 'provisional')).lanes;
  assert.deepStrictEqual([only.built, only.end], [0, 2], 'provisional work alone is not built');
});
test('R5.x: the longest way comes first and others last', () => {
  const m = road([...many(4, 'X', 'design'), ...many(9, 'Y', 'built'), ...many(6, 'Z', 'none'), stop('Q1', 'none'), stop('R1', 'none')]);
  assert.deepStrictEqual(names(m), ['Z', 'X', 'Y', 'others']);
  assert.ok(m.lanes[3].others);
});
test('R5.x: the lines keep their places while the Plan is open, whatever a poll brings', () => {
  const first = road([...many(5, 'X', 'design'), ...many(4, 'Y', 'design')]);
  const later = [...many(5, 'X', 'built'), ...many(4, 'Y', 'design'), ...many(3, 'Z', 'none')];
  assert.deepStrictEqual(names(road(later, { keep: names(first) })), ['X', 'Y', 'Z']);
  assert.deepStrictEqual(names(road(later)), ['Y', 'Z', 'X'], 'opened again');
  const gone = road(many(4, 'Y', 'design'), { keep: names(first), done: [{ key: 'a/b#X1', id: 'X1', repo: 'a/b' }] });
  assert.deepStrictEqual(gone.lanes.map((l) => [l.name, l.stops.length, l.done.length]), [['X', 0, 1], ['Y', 4, 0]], 'a line that is done to its end stays');
  assert.ok(Number.isFinite(place(gone, 404).lines[0].yBuilt));
});
test('R5.x: 9 lines at 412 px, 8 at 360 px, none under 44 px', () => {
  assert.strictEqual(LEAST, 44);
  const list = [...'ABCDEFGHIJKLM'].flatMap((n, k) => many(3 + k, n, 'design'));
  for (const [screen, n] of [[412, 9], [360, 8]]) {
    const width = screen - 8, m = road(list, { lines: fit(width) }), p = place(m, width);
    assert.strictEqual(m.lanes.length, n);
    assert.ok(p.wide >= 44, screen + ' px: ' + p.wide);
    assert.deepStrictEqual([m.lanes[0].name, m.lanes[n - 1].name], ['M', 'others']);
    for (const l of p.lines) assert.ok(l.x - p.wide / 2 >= 0 && l.x + p.wide / 2 <= width);
  }
});
test('R5.x: one small branch keeps its name; an issue without an ID stands on the line of its repository', () => {
  const small = [...many(4, 'X', 'design'), stop('Y1', 'none')];
  assert.deepStrictEqual(names(road(small)), ['X', 'Y']);
  assert.deepStrictEqual(names(road([stop('Y1', 'none')])), ['Y'], 'one issue');
  const m = road([...small, stop('Z1', 'none'), ...ofRepo(3, 'a/se-flow'), ...ofRepo(4, 'a/SE')], { done: [{ key: 'a/b#90', id: 'X9', repo: 'a/b' }, { key: 'a/b#91', id: 'Y9', repo: 'a/b' }, { key: 'a/b#92', id: 'W9', repo: 'a/b' }] });
  assert.deepStrictEqual(m.lanes.map((l) => [l.name, l.stops.length, l.done.length]), [['SE', 4, 0], ['X', 4, 1], ['flow', 3, 0], ['others', 2, 1]], 'a branch with nothing open counts in no line');
});
test('R5.x: a stop that 5 or more issues wait for has a row of its own', () => {
  const l = road([stop('X1', 'built', { held: 5 }), stop('X2', 'built', { held: 4 }), stop('X3', 'built')]).lanes[0];
  assert.deepStrictEqual(l.rows.map(ids), [['X1'], ['X2', 'X3']]);
  assert.ok(l.stops[0].wide && !l.stops[1].wide);
});
test('R5.x: a thick link needs 5 issues of one other branch', () => {
  const held = (n, name) => many(n, name, 'design', { blockers: ['a/b#H1'] });
  const hub = [stop('H1', 'built'), stop('H2', 'built'), stop('H3', 'built')];
  assert.deepStrictEqual(road([...hub, ...held(5, 'X'), ...held(4, 'Y')]).thick.map((t) => [t.from, t.lane.name, t.to.length]), [['a/b#H1', 'X', 5]]);
  assert.deepStrictEqual(road([...hub, ...many(6, 'H1.', 'design', { blockers: ['a/b#H1'] }), ...held(4, 'X'), ...held(4, 'Y')]).thick, [], 'its own branch, and two others with 4');
});
test('R5.x: a milestone, or an issue that 10 were put before, is a goal with its whole way; one that leads into another stands above it', () => {
  const m = road([stop('X1', 'built'), stop('X2', 'design', { blockers: ['a/b#X1'], level: 1 }), stop('M1', 'none', { blockers: ['a/b#X2'], level: 2, waits: 1, total: 10 }),
    stop('M2', 'none', { blockers: ['a/b#M1'], level: 3, goal: true }), stop('N1', 'none', { goal: true }), stop('O1', 'none', { total: 10 })]);
  assert.deepStrictEqual(m.goals.map(ids), [['N1'], ['M1', 'M2']]);
  assert.strictEqual(m.way('a/b#M2').size, 3);
  assert.strictEqual(m.by.get('a/b#O1').isGoal, false, 'all that was before it is done');
});
test('R5.x: a cycle does not hang the road, nor the goals', () => {
  const m = road([stop('X1', 'none', { blockers: ['a/b#X2'], goal: true }), stop('X2', 'none', { blockers: ['a/b#X1', 'a/b#X2'], level: 99 }), stop('X3', 'none')]);
  assert.strictEqual(m.goals.length, 1);
  assert.deepStrictEqual([...m.way('a/b#X1')], ['a/b#X2']);
  assert.deepStrictEqual(ids(m.lanes[0].stops), ['X3', 'X2'], 'last in its part of the line');
});
test('R5.x: a blocker that is not loaded counts on the way to a goal and has no stop', () => {
  const m = road([stop('X1', 'design', { blockers: ['c/d#7'] }), stop('M1', 'none', { blockers: ['a/b#X1', 'c/d#8'], goal: true })]);
  assert.deepStrictEqual([...m.way('a/b#M1')].sort(), ['a/b#X1', 'c/d#7', 'c/d#8']);
  assert.ok(!m.by.has('c/d#7') && place(m, 404).at.size === 1);
});
test('R5.x: the way to a goal goes on through issues that have no stop', () => {
  const m = road([stop('M1', 'none', { blockers: ['a/b#H3'], goal: true })], { hidden: [{ key: 'a/b#H3', blockers: ['a/b#H2'], known: true }, { key: 'a/b#H2', blockers: ['c/d#1'], known: true }] });
  assert.deepStrictEqual([...m.way('a/b#M1')], ['a/b#H3', 'a/b#H2', 'c/d#1']);
  assert.ok(m.whole);
});
test('R5.x: a way is sure only where each issue on it knows what blocks it; until all do, the goals stay as they stood', () => {
  const list = (known) => [stop('X1', 'design', { known }), stop('X2', 'design'), stop('N1', 'none', { blockers: ['a/b#X2'], goal: true }), stop('M1', 'none', { blockers: ['a/b#X1'], goal: true }), stop('M2', 'none', { blockers: ['a/b#M1'], level: 3, goal: true })];
  const goals = (m) => m.goals.map((c) => c.map((x) => x.key.split('#')[1]).join('>')).join();
  const part = road(list(false), { cols: [['a/b#M2'], ['a/b#GONE'], ['a/b#N1']] });
  assert.deepStrictEqual(['M1', 'M2', 'N1', 'X2'].map((k) => part.sure('a/b#' + k)), [false, false, true, true]);
  assert.strictEqual(part.whole, false);
  assert.strictEqual(goals(part), 'M2,N1,M1', 'a new one last');
  assert.strictEqual(goals(road(list(true), { cols: [['a/b#M2'], ['a/b#N1']] })), 'N1,M1>M2');
  assert.strictEqual(road(list(true), { settled: false }).sure('a/b#N1'), false, 'the lists still come in');
});
test('R5.x: a new branch makes no line narrower: what has no place goes to others', () => {
  const nine = [...'ABCDEFGHI'].flatMap((n) => many(3, n, 'none')), first = road(nine, { lines: 9 });
  assert.strictEqual(first.lanes.length, 9);
  const later = road([...nine, stop('Z1', 'none'), stop('Y1', 'none')], { lines: 9, keep: names(first) });
  assert.deepStrictEqual(names(later), [...'ABCDEFGH', 'others']);
  assert.strictEqual(later.lanes[8].stops.length, 5);
});
test('R5.x: 400 issues: every one has exactly one stop or is a goal', () => {
  const list = Array.from({ length: 400 }, (_, k) => stop('ABCDEFGHIJKLMNO'[k % 15] + k, PHASES[k % 5], { held: k % 7, blockers: k ? ['a/b#' + 'ABCDEFGHIJKLMNO'[(k - 1) % 15] + (k - 1)] : [], goal: k % 80 === 79 }));
  const m = road(list, { lines: 9 }), p = place(m, 404), goals = m.goals.flat().map((g) => g.key);
  assert.strictEqual(p.at.size + goals.length, 400);
  assert.deepStrictEqual([...p.at.keys(), ...goals].sort(), list.map((s) => s.key).sort());
  const spots = [...p.at.values()].map((s) => s.x + ' ' + s.y);
  assert.strictEqual(new Set(spots).size, spots.length, 'no two at one place');
});
