// The progress map of the Plan (SPEC R5.v): what it says of the streams that src/streams.js counts, and when they end.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { page } = require('./page-el.js');
const { streamMap, headline, partOf, said } = require('../src/page/stream-map.js');

const TODAY = '2026-12-27', rest = () => new Promise(setImmediate);
const stream = (id, title, left, end, spare, more) => ({ id, title, left, end, spare, finished: 3, issues: [], waits: [], held: [], ...more });
const head = (deadline, ...streams) => headline({ deadline, streams }, TODAY);

test('R5.v: the folded map says in one line whether the streams are in time', () => {
  const [a, b, late] = [stream('A', 'A', 2, '2026-12-29', 3), stream('B', 'B', 1, '2027-01-01', 0), stream('C', 'C', 1, '2027-01-04', -3)];
  assert.strictEqual(head('2027-01-01', a, b), '2 streams in time for 1 Jan 2027');
  assert.strictEqual(head('2027-01-01', a, b, late), '1 of 3 streams ends after 1 Jan 2027');
  assert.strictEqual(head('2026-12-30', late, late), '2 of 2 streams end after 30 Dec');
  assert.strictEqual(head(null, a, b), 'The last stream ends about 1 Jan 2027', 'with no deadline');
  assert.strictEqual(head('2027-01-01', a, stream('D', 'D', 1, null, null)), '1 of 2 streams in time for 1 Jan 2027, the others have no date');
  assert.strictEqual(head(null, stream('D', 'D', 1, null, null)), '1 stream, no date yet');
  assert.strictEqual(head(null, stream('E', 'E', 0, null, null)), 'Nothing left');
});

test('R5.v: a day says its year only where that is another one; an answered issue counts as ready, or as blocked', () => {
  assert.deepStrictEqual([said('2026-12-30', TODAY), said('2027-01-02', TODAY)], ['30 Dec', '2 Jan 2027']);
  assert.deepStrictEqual([partOf('answered', false), partOf('answered', true), partOf('working', true)], ['ready', 'blocked', 'working']);
});

// The map of `result`, with `open` as the person left it. cat: the category of each issue.
function mapOf(result, { cat = {}, open = new Set(), points, note } = {}) {
  const p = page(), rows = [];
  const ctx = { el: p.el, today: TODAY, open, note, partOf: (r) => cat[r] || 'ready', short: (r) => '#' + r.split('#')[1], title: (r) => 'Issue ' + r.split('#')[1], href: (r) => 'https://github.com/' + r.replace('#', '/issues/'),
    rows: (refs, more) => { rows.push(refs.map((r) => r + ' ' + more(r))); return p.el('div', { class: 'rows' }); } };
  return { map: streamMap({ result, points, ctx }), rows, open, p };
}
const issue = (n, end) => ({ ref: 'acme/proj#' + n, end });
const result = (more) => ({ deadline: '2026-12-31', refused: [], note: '', streams: [
  stream('S1', 'Checks', 4, '2026-12-31', 0, { issues: [issue(1, '2026-12-28'), issue(2, '2026-12-29'), issue(3), issue(4, '2026-12-31')], held: [{ ref: 'acme/proj#3', why: 'waits for a person' }] }),
  stream('S2', 'Pages', 1, '2027-01-01', -1, { issues: [issue(5, '2027-01-01')], waits: [{ ref: 'acme/proj#5', for: 'acme/proj#4', stream: 'S1' }] }),
  stream('S3', 'Flow', 0, null, null)], ...more });
const cellsOf = (map, id) => map.tell(`[data-stream="${id}"] > summary .sm-row > span`);

test('R5.v: opened, each stream says what is left, when it ends and how far that is from the deadline', async () => {
  const { map, open } = mapOf(result());
  assert.deepStrictEqual([map.open, map.querySelector('.sm-table')], [false, null], 'folded at first, and nothing is made for it');
  map.querySelector('summary').click();
  await rest();
  assert.ok(open.has('map'), 'it is remembered');
  assert.deepStrictEqual([cellsOf(map, 'S1'), cellsOf(map, 'S2'), cellsOf(map, 'S3')], [['Checks', '4', '31 Dec', '0 d'], ['Pages', '1', '1 Jan 2027', '1 d late'], ['Flow', '0', '', '']]);
  assert.strictEqual(map.querySelectorAll('.sm-until').length, 2, 'the line of the deadline, in each stream with something left');
});

test('R5.v: a stream opens to its bar in words and to its issues, each with its day, its reason or what it waits for', () => {
  const cat = { 'acme/proj#1': 'working', 'acme/proj#2': 'waiting', 'acme/proj#4': 'blocked' };
  const { map, rows } = mapOf(result(), { cat, open: new Set(['map', 'stream S1', 'stream S2', 'stream S3']) });
  assert.deepStrictEqual(map.querySelectorAll('[data-stream="S1"] .sm-fill > span').map((x) => x.dataset.part), ['working', 'waiting', 'ready', 'blocked']);
  assert.deepStrictEqual(map.tell('.sm-words'), ['1 in work, 1 waits for you, 1 ready, 1 blocked, 3 finished in 14 days', '1 ready, 3 finished in 14 days', 'Nothing left, 3 finished in 14 days']);
  assert.deepStrictEqual(rows, [['acme/proj#1 about 28 Dec', 'acme/proj#2 about 29 Dec', 'acme/proj#3 waits for a person', 'acme/proj#4 about 31 Dec'], ['acme/proj#5 about 1 Jan 2027 · waits for #4 of Checks']]);
});

test('R5.v: a green point says whether it is reached and what it still needs; an issue in no stream stands apart with its reason', () => {
  const points = [{ name: 'Story 12 runs', left: 1, due: '2026-12-30', state: 'not reached', needs: [{ id: 'CK1', ref: 'acme/proj#1' }, { id: 'ZZ9', ref: null }] }];
  const { map } = mapOf(result({ note: 'Too few finished issues for a date: 2 of 3.', refused: [{ ref: 'acme/proj#6', cause: 'it waits for an open gate', expectation: 'a gate that is met', remedy: 'close the gate' }] }), { points, open: new Set(['map', 'point Story 12 runs']) });
  assert.deepStrictEqual(map.tell('[data-point="Story 12 runs"] > summary .sm-row > span'), ['Story 12 runs', '1', '30 Dec', 'not reached']);
  assert.deepStrictEqual(map.tell('.sm-needs li'), ['#1 Issue 1 · open', 'ZZ9 · no open issue']);
  assert.strictEqual(map.querySelector('.sm-needs a').getAttribute('href'), 'https://github.com/acme/proj/issues/1');
  assert.deepStrictEqual(map.tell('.sm-note'), ['Too few finished issues for a date: 2 of 3.']);
  assert.deepStrictEqual(map.tell('[data-refused="acme/proj#6"]'), ['#6 Issue 6it waits for an open gate; expected a gate that is met; remedy: close the gate.']);
});

test('R5.v: where the numbers cannot be read the map says why, and opens to nothing', () => {
  const { map } = mapOf(null, { note: 'Not read yet', open: new Set(['map']) });
  assert.strictEqual(map.tell('.sm-head')[0], 'Not read yet');
  assert.strictEqual(map.children.length, 1);
});
