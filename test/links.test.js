// Who waits for whom, from as few answers of GitHub as it takes (src/page/links.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { weigh, mark } = require('../src/page/links.js');

// A repository: { number: the open cards it waits for }. `ask` answers as GitHub does, from either end.
function world(waits) {
  const nums = [...new Set(Object.entries(waits).flatMap(([n, on]) => [Number(n), ...on]))];
  const outOf = (n) => nums.filter((x) => (waits[x] || []).includes(n));
  const w = { cards: new Map(), ins: new Map(), outs: new Map(), settled: new Map(), all: true, asked: [] };
  w.count = () => { for (const n of nums) w.cards.set('#' + n, { state: 'open', updated_at: 't', issue_dependencies_summary: { blocked_by: (waits[n] || []).length, total_blocked_by: 9, blocking: outOf(n).length, total_blocking: 9 } }); };
  w.count();
  w.ask = ({ end, key }) => {
    const n = Number(key.slice(1)), list = (end === 'in' ? waits[n] || [] : outOf(n)).map((x) => ({ key: '#' + x, state: 'open' }));
    w.asked.push(end + ' ' + key);
    w[end + 's'].set(key, { updated: mark(w.cards.get(key), end), [end === 'in' ? 'blockers' : 'waiting']: list });
  };
  w.all_ = () => { for (let x; (x = weigh(w).next());) w.ask(x); return weigh(w); };
  return w;
}
const flows = (l, ...keys) => keys.map((k) => { const { buf, dep } = l.flow(k); return [buf, dep]; });

test('R5.s: one answer of a card that many wait for tells what all of theirs would, and a chain is read to its end', () => {
  const w = world({ 2: [1], 3: [1], 4: [1], 5: [1, 4], 6: [5] });
  const l = w.all_();
  assert.deepStrictEqual(w.asked.length, 3, w.asked.join());
  assert.strictEqual(w.asked[0], 'out #1');
  assert.deepStrictEqual(flows(l, '#1', '#4', '#5', '#6'), [[3, 5], [0, 2], [1, 1], [0, 0]]);
  assert.deepStrictEqual(l.blockers.get('#5').sort(), ['#1', '#4']);
});

test('R5.s: what no answer tells yet is unknown, never 0; a count of 0 is known with no answer', () => {
  const w = world({ 2: [1], 3: [1], 4: [3] });
  assert.deepStrictEqual(flows(weigh(w), '#1', '#3', '#4'), [[null, null], [null, null], [0, 0]]);
  // The cards that wait for #1 are known, and not yet that #4 waits behind one of them.
  w.ask({ end: 'out', key: '#1' });
  assert.deepStrictEqual(flows(weigh(w), '#1', '#3'), [[2, null], [null, null]]);
  assert.deepStrictEqual(flows(w.all_(), '#1', '#3'), [[2, 3], [1, 1]]);
});

test('R5.s: a card that waits for one of another repository is asked itself, and once', () => {
  const w = world({ 2: [1] });
  w.cards.get('#2').issue_dependencies_summary.blocked_by = 2;
  const l = w.all_();
  assert.ok(w.asked.includes('in #2'));
  assert.strictEqual(new Set(w.asked).size, w.asked.length);
  assert.deepStrictEqual(flows(l, '#1'), [[1, 1]], 'by its own answer');
  // A card outside that waits for #1: only with every card read is it known that none of the cards does.
  w.cards.get('#1').issue_dependencies_summary.blocking = 5;
  assert.deepStrictEqual(flows(weigh({ ...w, all: false }), '#1'), [[null, null]]);
});

test('R5.s: a blocker that closed asks nothing, before and after GitHub counts it; a link that is new or gone does', () => {
  const waits = { 3: [1, 2], 4: [1], 5: [1] };
  const w = world(waits);
  w.all_();
  const n = w.asked.length;
  w.cards.delete('#1'); w.outs.delete('#1');
  for (const d of w.ins.values()) for (const b of d.blockers) if (b.key === '#1') b.state = 'closed';
  assert.strictEqual(weigh(w).next(), null, 'GitHub counts it still');
  assert.deepStrictEqual(flows(weigh(w), '#2'), [[1, 1]]);
  for (const k of [3, 4, 5]) w.cards.get('#' + k).issue_dependencies_summary.blocked_by -= 1;
  assert.strictEqual(weigh(w).next(), null, 'and now no more');
  assert.strictEqual(w.asked.length, n);
  waits[4] = [2]; delete waits[3]; waits[3] = [];
  w.count(); w.cards.delete('#1');
  w.cards.get('#5').issue_dependencies_summary.blocked_by = 0;
  assert.deepStrictEqual(flows(w.all_(), '#2'), [[1, 1]]);
  assert.deepStrictEqual(weigh(w).blockers.get('#4'), ['#2']);
});
