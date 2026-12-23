// The streams and their probable end (SPEC R2.e): src/streams.js, and the command that shows it.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const github = require('../src/node/github.js');
const plans = require('../src/plan.js');
const S = require('../src/streams.js');
const { mk } = require('./helpers.js');
const { project } = require('./project.js');
const { issue } = require('./fixtures/acts/github.js');
const { lines } = require('../src/commands/streams.js');

const NOW = new Date(2027, 0, 4, 12).getTime(); // 4 January 2027, noon, on this machine
const DAY = 86400000;
const at = (days) => new Date(NOW + days * DAY).toISOString();
const text = (element, id = 'AB1.1') => `---\nid: ${id}\nelement: ${element}\n---\n# ${id} x\n`;
const FILE = { streams: { S1: { title: 'Checks', elements: ['Checks', 'Help'] }, S2: { title: 'Pages', elements: ['Pages'] } } };
// A card of o/r; `iter`: its iteration.
const card = (n, element, { iter = 2, labels = [], waits = [], ...more } = {}) => Object.assign(mk(n, [...(iter ? [`se:iter-${iter}`] : []), ...labels], { body: text(element, `AB1.${n}`), blockedBy: waits, ...more }), { repo: 'o/r', ref: `o/r#${n}`, blockedBy: waits.map((w) => (typeof w === 'string' ? w : `o/r#${w}`)) });
const closed = (count, over = {}) => Array.from({ length: count }, (_, i) => ({ number: 900 + i, state: 'closed', state_reason: 'completed', created_at: at(-40), closed_at: at(-1), title: 'x', body: text('Checks'), ...over }));
const planOf = (cards) => plans.build(cards, { repo: 'o/r' });
const ask = (cards, over = {}) => S.project({ plan: planOf(cards), file: FILE, workers: 1, finished: S.finished(closed(7), NOW), now: NOW, ...over });
const by = (r, title) => r.streams.find((s) => s.title === title);
const nums = (rounds) => rounds.map((r) => r.map((x) => Number(x.split('#')[1])));
const heldOf = (r) => Object.fromEntries(r.streams.flatMap((s) => s.held).map((h) => [h.ref.split('#')[1], h.why]));

test('R2.e: with a deadline a stream ends after its issues left times their measured time, with the days to spare or late (F58.b)', () => {
  const cards = () => [card(1, 'Checks'), card(2, 'help')];
  const spare = ask(cards(), { deadline: '2027-01-14' });
  assert.deepStrictEqual([spare.each, spare.count, spare.from], [2, 7, '2026-12-21']);
  assert.deepStrictEqual((({ left, finished, end, spare: s }) => [left, finished, end, s])(by(spare, 'Checks')), [2, 7, '2027-01-08', 6]);
  assert.strictEqual(by(ask(cards(), { deadline: '2027-01-07' }), 'Checks').spare, -1);
  assert.strictEqual(by(ask(cards(), { deadline: '2027-01-08' }), 'Checks').spare, 0, 'the day of the deadline is in time');
});

test('R2.e: without a deadline the end is the same, and nothing compares it (F58.b)', () => {
  const s = by(ask([card(1, 'Checks'), card(2, 'Checks')]), 'Checks');
  assert.deepStrictEqual([s.end, s.spare], ['2027-01-08', null]);
  const bad = ask([card(1, 'Checks')], { deadline: '2027-02-30' });
  assert.deepStrictEqual([bad.deadline, by(bad, 'Checks').end, by(bad, 'Checks').spare], [null, '2027-01-06', null]);
  assert.match(bad.note, /The deadline is "2027-02-30"; expected a day like 2027-03-01; remedy: /);
});

test('R2.e: an issue that waits for a gate or for another iteration, directly or through others, is refused; the other streams keep their ends (F58.a)', () => {
  const calm = [card(8, 'Pages'), card(9, 'Pages')];
  const cross = [card(1, 'Checks', { waits: [50] }), card(2, 'Checks', { waits: [1] }), card(3, 'Checks', { waits: [60] }), card(60, 'Checks', { iter: 1 }), card(61, 'Checks', { iter: null })];
  const gate = Object.assign(card(50, 'Checks', { milestone: true, waits: [60], iter: null }));
  const r = ask([...calm, ...cross, gate]);
  assert.deepStrictEqual(r.refused.map((x) => [x.ref, x.stream]), [['o/r#1', 'S1'], ['o/r#2', 'S1'], ['o/r#3', 'S1']]);
  assert.match(r.refused[0].cause, /^#1 waits for the open gate #50 /);
  assert.match(r.refused[2].cause, /^#3 waits for an issue of another iteration, #60 /);
  for (const x of r.refused) assert.ok(x.expectation && x.remedy);
  assert.deepStrictEqual([by(r, 'Checks').left, r.unplanned, r.iteration], [0, 1, 'iteration 2']);
  assert.strictEqual(by(r, 'Pages').end, by(ask(calm), 'Pages').end);
});

test('R2.e: a fast stream waits at a sync point: its issue stands after the one of the other stream, and both are named (F58.c)', () => {
  const r = ask([card(1, 'Checks', { waits: [4] }), card(2, 'Pages'), card(3, 'Pages', { waits: [2] }), card(4, 'Pages', { waits: [3] })], { workers: 4 });
  assert.deepStrictEqual(by(r, 'Checks').issues.map((i) => i.round), [4]);
  assert.deepStrictEqual(by(r, 'Checks').waits, [{ ref: 'o/r#1', for: 'o/r#4', stream: 'S2' }]);
  assert.deepStrictEqual(by(r, 'Pages').waits, []);
  const two = ask([card(1, 'Checks', { waits: [3] }), card(2, 'Checks', { waits: [3] }), card(3, 'Pages')]);
  assert.ok(lines(two, (x) => x.slice(3), NOW).includes('Checks waits for Pages: #1 comes after #3, #2 comes after #3.'), 'one line for two streams');
});

test('R2.e: a round holds no more than the workers, no issue stands before its blocker, and the order is the same each time (F58.a)', () => {
  const cards = () => [card(1, 'Checks'), card(2, 'Checks', { waits: [7] }), card(3, 'Pages', { labels: ['se:urgent'] }), card(4, 'Pages', { waits: [1, 3] }), card(5, 'Pages', { labels: ['se:build'] }), card(6, 'Help', { waits: [4] }), card(7, 'Help')];
  for (const workers of [1, 2, 4]) {
    const plan = planOf(cards());
    const { rounds, held } = S.schedule(plan, [...plan.cards.values()], workers);
    const place = new Map(rounds.flatMap((r, i) => r.map((x) => [x, i])));
    assert.deepStrictEqual([place.size, held.length], [7, 0]);
    for (const r of rounds) assert.ok(r.length <= workers);
    for (const c of plan.cards.values()) for (const b of c.blockedBy) assert.ok(place.get(b) < place.get(c.ref), `${c.ref} after ${b}`);
    const again = planOf(cards());
    assert.deepStrictEqual(S.schedule(again, [...again.cards.values()].reverse(), workers).rounds, rounds);
  }
  const plan = planOf(cards());
  // A worker has 5; 3 is urgent; two others wait for 1, one for 7.
  assert.deepStrictEqual(nums(S.schedule(plan, [...plan.cards.values()], 1).rounds), [[5], [3], [1], [4], [7], [2], [6]]);
});

test('R2.e: what gets no round is named with why, and does not hold back the rest (F58.b)', () => {
  const far = Object.assign(card(70, 'Checks'), { repo: 'o/other', ref: 'o/other#70' });
  const r = ask([card(1, 'Checks'), card(2, 'Checks', { labels: ['se:wait-input', 'se:parked'] }), card(3, 'Checks', { waits: [4] }), card(4, 'Checks', { waits: [3] }), card(5, 'Checks', { waits: ['o/other#70'] }),
    card(6, 'Checks', { waits: [61] }), card(61, 'Checks', { labels: ['se:backlog'] }), card(7, 'Checks', { waits: [2] }), card(8, 'Checks', { waits: [62] }), card(62, 'Checks', { iter: null }), card(9, 'Checks', { labels: ['se:output-blessed'] }), card(10, 'Checks', { waits: [9] }), far]);
  assert.deepStrictEqual(heldOf(r), {
    2: 'you parked it', 3: 'it waits for itself: #3, #4 wait for each other', 4: 'it waits for itself: #3, #4 wait for each other', 5: 'it waits for o/other#70, which is in another repository',
    6: 'it waits for #61, which is in the backlog', 7: 'it waits for #2, which is held too', 8: 'it waits for #62, which is not in this iteration',
  });
  assert.deepStrictEqual([by(r, 'Checks').left, by(r, 'Checks').end], [9, '2027-01-08'], '1 and 10 have a round: the blocker of 10 only waits for its merge');
});

test('R2.e: the measured time counts finished work alone, and says when it is too little (F58.b)', () => {
  const few = ask([card(1, 'Checks')], { finished: S.finished([...closed(2), ...closed(5, { state_reason: 'not_planned' }), ...closed(3, { closed_at: at(-15) }), ...closed(1, { pull_request: {} })], NOW), deadline: '2027-02-01' });
  assert.deepStrictEqual([few.count, few.each, by(few, 'Checks').end, by(few, 'Checks').spare], [2, null, null, null]);
  assert.strictEqual(few.note, 'Too few finished issues for a date: 2 of 3.');
  const young = (days) => S.finished(closed(4, { created_at: at(-days), closed_at: at(-0.1) }), NOW).days;
  assert.deepStrictEqual([young(5), young(0.2), young(40)], [5, 1, 14]);
  assert.strictEqual(ask([card(1, 'Checks')], { workers: 3, finished: S.finished(closed(28), NOW) }).each, 1.5);
});

test('R2.e: an issue in the backlog leaves its stream, and the end moves closer; a stream with nothing left ends today (F58.b)', () => {
  const ends = (labels) => by(ask([card(1, 'Checks'), card(2, 'Checks', { labels })]), 'Checks').end;
  assert.deepStrictEqual([ends([]), ends(['se:backlog'])], ['2027-01-08', '2027-01-06']);
  assert.deepStrictEqual((({ left, end }) => [left, end])(by(ask([card(1, 'Checks')]), 'Pages')), [0, '2027-01-04']);
});

test('R2.e: the file of the project says what a stream is; without it, the group of an issue is its stream', () => {
  const lost = ask([card(1, 'Checks'), card(2, 'Nowhere')]);
  assert.deepStrictEqual(lost.streams.map((s) => [s.id, s.title, s.left]), [['S1', 'Checks', 1], ['S2', 'Pages', 0], [null, 'In no stream', 1]]);
  assert.deepStrictEqual(ask([card(1, 'Checks')], { file: null }).streams.map((s) => [s.title, s.left]), [['AB1', 1]]);
  const twice = { streams: { S1: { title: 'A', elements: ['Hub'] }, S2: { title: 'B', elements: ['hub'] } } };
  assert.throws(() => ask([], { file: twice }), /"hub" is in the streams S1 and S2; expected each element in one; remedy: /);
  assert.throws(() => ask([], { file: { S1: [] } }), /no map "streams"; expected .*; remedy: /);
  assert.throws(() => ask([], { file: { streams: { S1: { title: 'A' } } } }), /S1 has no list "elements"; expected .*; remedy: /);
});

test('R2.e: without an iteration the current milestone holds the issues, else all count', () => {
  const plain = (n, waits = []) => card(n, 'Checks', { iter: null, waits });
  const gate = (n, waits) => card(n, 'Checks', { iter: null, waits, milestone: true });
  const r = ask([plain(1), plain(2), plain(3), gate(50, [1]), gate(51, [50, 2])]);
  assert.deepStrictEqual([r.iteration, by(r, 'Checks').left, r.unplanned], ['Card 50', 1, 1]);
  assert.deepStrictEqual([ask([plain(1), plain(2)]).iteration, by(ask([plain(1), plain(2)]), 'Checks').left], [null, 2]);
});

test('R2.e: the reader asks for the closed issues of the flow, changed since a day', async () => {
  const asked = [];
  await github.finished('O/R', async (m, p) => { asked.push(`${m} ${p}`); return []; }, Date.parse('2027-01-04T12:00:00Z'));
  assert.deepStrictEqual(asked, ['GET repos/o/r/issues?state=closed&labels=se%3Apackage&since=2026-12-21&per_page=100&page=1']);
});

test('R2.e: the command says one line for each stream, and writes nothing, neither here nor on GitHub (F58.b)', () => {
  const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
  const done = [11, 12, 13].map((n) => issue(n, [], { state: 'closed', state_reason: 'completed', created_at: ago(30), closed_at: ago(2), body: text('Checks', `AB1.${n}`) }));
  const p = project({
    hub: { issues: [issue(1, [], { body: text('Checks') }), issue(2, [], { body: text('Pages', 'AB1.2') }), issue(3, ['se:parked', 'se:wait-input'], { body: text('Pages', 'AB1.3') }), ...done], comments: {} },
    files: { 'flow.yaml': 'streams: plan/streams.yaml\nmax_workers: 1\ndeadline: 2001-01-01\n', 'plan/streams.yaml': 'streams:\n  S1:\n    title: Checks\n    elements: [Checks]\n  S2:\n    title: Pages\n    elements: [Pages]\n' },
  });
  p.sh('git add -A && git -c user.name=t -c user.email=t@example.com commit -qm start');
  const r = p.flow(['streams']);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /^Checks: 1 left, about \d+ \w+( \d{4})?, \d+ days late\.\nPages: 2 left, about .*, without 1 that is held, /);
  assert.match(r.stdout, /^Held in Pages: #3, because you parked it\.$/m);
  assert.match(r.stdout, /One issue takes a worker 4\.7 days, with all its waiting: 3 were finished since /);
  const a = JSON.parse(p.flow(['streams', '--json']).stdout);
  assert.deepStrictEqual([a.count, a.streams.length, a.streams[0].issues, a.deadline], [3, 2, undefined, '2001-01-01']);
  assert.strictEqual(JSON.parse(p.flow(['streams', '--json', '--all']).stdout).streams[0].issues.length, 1);
  assert.strictEqual(p.sh('git status --porcelain').stdout, '');
  assert.deepStrictEqual(p.writes(), []);
  p.sh('rm plan/streams.yaml');
  assert.match(p.flow(['streams']).stderr, /the streams plan\/streams\.yaml \(the setting streams, flow\.yaml\) cannot be read: .*remedy: /);
});

test('R5.v: a green point is not reached while one of its issues is open; with all closed it has the colour of the check (F58.b)', () => {
  const file = { ...FILE, points: [{ name: 'Story 12', needs: ['AB1.1', 'AB1.2'] }] };
  const at = (cards, check) => S.pointsOf({ file, result: ask(cards, { file }), cards, check })[0];
  const one = at([card(1, 'Checks')], 'green');
  assert.deepStrictEqual([one.state, one.left, one.due, one.needs], ['not reached', 1, '2027-01-06', [{ id: 'AB1.1', ref: 'o/r#1' }, { id: 'AB1.2', ref: null }]]);
  for (const check of ['green', 'red', 'not read']) assert.deepStrictEqual((({ state, left, due }) => [state, left, due])(at([], check)), [check, 0, null]);
  assert.deepStrictEqual(S.pointsOf({ file: FILE, result: ask([]), cards: [], check: 'green' }), [], 'a file with no points has none');
  assert.throws(() => S.pointsOf({ file: { points: [{ name: 'x' }] }, result: ask([]), cards: [], check: 'green' }), /remedy/);
});
