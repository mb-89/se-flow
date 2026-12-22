// Pull (SPEC R3): the filters, the tiers and the score; the review queue; why.
const test = require('node:test');
const assert = require('node:assert');
const def = require('../flow.json');
const pull = require('../src/pull.js');
const { mk, world } = require('./helpers.js');

const order = (cards, role, more) => pull.order(Object.assign({ role }, world(cards, (more || {}).section), more || {})).order.map((x) => x.card.number);
const sendBack = (tab) => ({ body: `<!-- se:answer {"act":"send-back","tab":"${tab}"} --\x3e`, author_association: 'OWNER', user: {} });

test('R3.b: what is not startable is left (SE: a card waiting, blocked build, parked wait, stranger, two states)', () => {
  const cards = [
    mk(1, ['se:wait-input']), mk(3, ['se:wait-input', 'se:parked']), mk(4, [], { association: 'NONE' }),
    mk(5, ['se:input-blessed', 'se:build']), mk(6, ['se:wait-output']), mk(7, ['se:design', 'se:runner']),
    mk(8, ['se:runner']), mk(9, ['se:backlog']), mk(10, [], { closed: true }), mk(11, [], { milestone: true }),
  ];
  assert.deepStrictEqual(order(cards, 'runner'), []);
  const held = pull.order(Object.assign({ role: 'agent' }, world(cards))).held;
  assert.deepStrictEqual(held.map((h) => [h.card.number, h.held.id]), [[1, 'wait-input'], [3, 'parked'], [4, 'trusted_author'], [5, 'labels'], [6, 'wait-output'], [7, 'design'], [8, 'no_lease'], [9, 'backlog'], [10, 'closed'], [11, 'milestone']]);
});

test('R3.b: a build waits for its blockers; a design runs ahead within the depth', () => {
  const cards = [mk(1, ['se:design']), mk(2, ['se:input-blessed'], { blockedBy: [1], comments: [{ body: 'Blessed by the integrator', author_association: 'OWNER' }] }),
    mk(3, [], { blockedBy: [1] }), mk(4, [], { blockedBy: [3] }), mk(5, [], { blockedBy: [4] }), mk(6, [], { blockedBy: [5] })];
  assert.deepStrictEqual(order(cards, 'agent', { section: { review_floor: 0 } }).sort(), [3, 4, 5]);
  assert.deepStrictEqual(order(cards, 'agent', { section: { depth: 1, review_floor: 0 } }), [3]);
  assert.deepStrictEqual(order(cards, 'agent', { section: { depth: 1, review_floor: 0 }, deeper: 1 }).sort(), [3, 4]);
  assert.deepStrictEqual(order(cards, 'agent', { section: { depth: 1 }, deeper: 5 }).sort(), [3, 4, 5], 'two steps further at most');
  const w = pull.why(2, Object.assign({ role: 'agent' }, world(cards)));
  assert.strictEqual(w.held.id, 'no_blocker');
  assert.match(w.why, /a build with open blockers #1/);
});

test('R3.b: the runner leaves a card with-person to a session; a session takes it (SE)', () => {
  const cards = [mk(1, ['se:with-person']), mk(2, [])];
  assert.deepStrictEqual(order(cards, 'runner'), [2]);
  assert.deepStrictEqual(order(cards, 'agent').sort(), [1, 2]);
});

test('R3.b: a card sent back sent_back_limit times in its phase goes to a session, not the runner (SE)', () => {
  const twice = mk(1, ['se:sent-back'], { comments: [sendBack('input'), sendBack('input')] });
  const once = mk(2, ['se:sent-back'], { comments: [sendBack('output')] });
  assert.deepStrictEqual(order([twice, once], 'runner'), [2]);
  assert.deepStrictEqual(order([twice, once], 'agent').sort(), [1, 2]);
  assert.deepStrictEqual(order([twice, once], 'runner', { section: { sent_back_limit: 3 } }).sort(), [1, 2]);
});

test('R3.b: the runner leaves a build of a workflow file to a session (SE)', () => {
  const body = '---\nid: A\nestimate_min: 40\nwhere: [.github/workflows/card-sweep.yml]\n---\n';
  const c = mk(1, ['se:input-blessed'], { body, comments: [{ body: 'Blessed by the integrator', author_association: 'OWNER' }] });
  assert.deepStrictEqual(order([c], 'runner'), []);
  assert.deepStrictEqual(order([c], 'agent'), [1]);
});

test('R3.c, R3.d: the sample of flow.json comes out in its own order', () => {
  // Each sample row as a card: the tiers and terms come from the plan, so the test builds a plan that gives them.
  const rows = def.order.sample;
  const ctx = world([]);
  const rated = rows.map((r, i) => {
    const move = { to: r.build ? 'build' : 'design' };
    const c = { number: 100 + i, marks: {}, state: r.rework ? 'sent-back' : 'ready', size: r.size };
    const plan = { key: (n) => '#' + n, urgent: () => r.urgent === 1, milestoneRank: () => r.milestone, behind: () => new Array(r.behind), frontier: () => r.frontier === 1, planIndex: () => 0 };
    const x = pull.rate(c, Object.assign({}, ctx, { plan, queue: 'work' }), move);
    return Object.assign({ row: i }, x);
  });
  const o = def.order.work;
  rated.sort((a, b) => {
    for (const t of o.tiers) { const d = a.tiers[t.id] - b.tiers[t.id]; if (d) return t.best === 'high' ? -d : d; }
    return b.score - a.score;
  });
  assert.deepStrictEqual(rated.map((r) => r.row), rows.map((_, i) => i));
  assert.strictEqual(rated[1].score, Math.round(((4 * 3 + 6 + 8) / 3) * 1000) / 1000);
});

test('R3.c: urgent first, then the current milestone, then the next, then the rest', () => {
  const cards = [
    mk(50, [], { milestone: true, blockedBy: [2] }), mk(60, [], { milestone: true, blockedBy: [50, 3] }),
    mk(1, []), mk(2, []), mk(3, []), mk(4, [], { blockedBy: [5] }), mk(5, ['se:urgent']),
  ];
  assert.deepStrictEqual(order(cards, 'agent'), [5, 2, 3, 1, 4]);
});

test('R3.c: a card a person marks urgent pulls every open card it depends on ahead', () => {
  const cards = [mk(1, []), mk(2, [], { blockedBy: [3] }), mk(3, [], { blockedBy: [4] }), mk(4, [], { body: '---\nsize: 5\nestimate_min: 40\n---\n' }), mk(9, ['se:urgent'], { blockedBy: [2] })];
  const o = order(cards, 'agent');
  assert.deepStrictEqual(o.slice(0, 4).sort(), [2, 3, 4, 9]);
  assert.strictEqual(o[4], 1);
});

test('R3.d: the project sets the weights; the tiers and terms stay code', () => {
  const blessed = { comments: [{ body: 'Blessed by the integrator', author_association: 'OWNER' }] };
  const cards = [mk(1, [], { blockedBy: [], body: '---\nsize: 1\nestimate_min: 40\n---\n' }), mk(2, ['se:input-blessed'], Object.assign({ body: '---\nsize: 5\nestimate_min: 40\n---\n' }, blessed))];
  assert.deepStrictEqual(order(cards, 'agent'), [1, 2]);
  assert.deepStrictEqual(order(cards, 'agent', { section: { order: { work: { build: 100 } } } }), [2, 1]);
  assert.throws(() => order(cards, 'agent', { section: { order: { work: { age: 1 } } } }), /names the term "age".*remedy: a new term is a change to the tool/);
});

test('R3.d: ties go by plan order, then the lower issue number', () => {
  const cards = [mk(9, [], { milestone: true, blockedBy: [3] }), mk(8, [], { milestone: true, blockedBy: [9, 4] }), mk(4, []), mk(3, []), mk(2, []), mk(1, [])];
  // 3 is in the current milestone; 4 in the next; 1 and 2 in none: the tiers settle them. Same tier, same score: number.
  assert.deepStrictEqual(order(cards, 'agent'), [3, 4, 1, 2]);
});

test('R3.e: what waits for the person: urgent first, and every open card on its path; then the front, what opens most first; then the shorter estimate', () => {
  const est = (n) => ({ body: `---\nestimate_min: ${n}\n---\n` });
  const W = (n, labels, more) => mk(n, ['se:wait-input', ...labels], more);
  const cards = [
    W(1, [], est(20)), W(2, [], est(90)), W(3, [], { ...est(90), blockedBy: [2] }), W(4, [], { ...est(10), blockedBy: [2] }),
    W(5, [], est(90)), W(6, [], { ...est(90), blockedBy: [5] }), W(7, ['se:urgent'], { ...est(90), blockedBy: [6] }), mk(9, [], { milestone: true, blockedBy: [1] }),
  ];
  assert.deepStrictEqual(order(cards, 'person'), [5, 6, 7, 2, 1, 4, 3]);
});

test('R3.e: the ties: the card that has not changed for longer, then the package id in natural order, then the number', () => {
  const at = (c, day) => Object.assign(c, { updatedAt: `2026-12-${day}T00:00:00Z` });
  const cards = [at(mk(1, ['se:wait-input'], { title: 'AB1.10 x' }), 20), at(mk(2, ['se:wait-input'], { title: 'AB1.9 x' }), 20), at(mk(3, ['se:wait-input']), 20), at(mk(4, ['se:wait-input']), 20), at(mk(5, ['se:wait-input'], { title: 'ZZ9.1 x' }), 10)];
  for (const c of cards) c.body = c.body.replace(/^id: .*\n/m, '');
  assert.deepStrictEqual(order(cards, 'person'), [5, 2, 1, 3, 4]);
});

test('R3.h: a card with a broken form is in no queue and is named apart; one that was sent back is still repaired', () => {
  const bad = { body: '---\nid: A\n---\n' };
  const cards = [mk(1, [], bad), mk(2, []), mk(3, ['se:sent-back'], { ...bad, comments: [sendBack('input')] }), mk(4, ['se:wait-input'], bad), mk(5, ['se:wait-input'])];
  const w = world(cards);
  const agent = pull.order({ role: 'agent', ...w });
  assert.deepStrictEqual([agent.order.map((x) => x.card.number), agent.broken.map((x) => x.card)], [[3, 2], ['#1']]);
  assert.match(agent.broken[0].why, /its form is broken: has no estimate_min .*; remedy: /);
  const person = pull.order({ role: 'person', ...w });
  assert.deepStrictEqual([person.order.map((x) => x.card.number), person.broken.map((x) => x.card), pull.waitingIn(w.plan).length], [[5], ['#4'], 1]);
  assert.strictEqual(pull.apart(person.broken, w.plan), '1 card(s) are in no queue, for their form is broken: #4. node flow.html help <card> says what is wrong.');
  assert.strictEqual(pull.why(1, { role: 'agent', ...w }).held.id, 'good_form');
});

test('R3.e: the person\'s queue takes what waits for a person; parked cards come after every unparked one, urgent or not', () => {
  const cards = [mk(1, ['se:wait-input', 'se:parked', 'se:urgent']), mk(2, ['se:wait-input'], { blockedBy: [4] }), mk(3, ['se:wait-output']), mk(4, ['se:design']), mk(5, ['se:wait-input', 'se:urgent'])];
  const o = pull.order(Object.assign({ role: 'person' }, world(cards)));
  assert.strictEqual(o.queue, 'review');
  assert.deepStrictEqual(o.order.map((x) => x.card.number), [5, 3, 2, 1]);
  assert.strictEqual(pull.order(Object.assign({ role: 'person', queue: 'work' }, world(cards))).queue, 'work');
});

test('R3.a: one command for every role; a role that pulls nothing is told how', () => {
  assert.throws(() => pull.order(Object.assign({ role: 'loop-runner' }, world([]))), /the loop-runner pulls no card.*remedy: node flow.html how loop-runner, which pulls --as agent/);
  assert.throws(() => pull.order(Object.assign({ role: 'agent', queue: 'review' }, world([]))), /the agent does not pull from review/);
  assert.throws(() => pull.order(Object.assign({ role: 'boss' }, world([]))), /no role "boss"/);
});

test('R8.a: why names the filter, or the tier, score or key of the cards ahead', () => {
  const cards = [mk(1, ['se:urgent']), mk(2, []), mk(3, ['se:with-person'])];
  const opts = Object.assign({ role: 'runner' }, world(cards));
  assert.deepStrictEqual([pull.why(1, opts).pulled, pull.why(1, opts).rank], [true, 1]);
  const w2 = pull.why(2, opts);
  assert.strictEqual(w2.key, 'urgent');
  assert.match(w2.why, /#2 is 2 of 2 for the runner; first is the tier urgent \(.*\): #1 has 1, #2 has 0/);
  const asks = world([mk(1, ['se:wait-input', 'se:urgent']), mk(2, ['se:wait-input'])]);
  assert.match(pull.why(2, { role: 'person', ...asks }).why, /#2 is 2 of 2 for the person; first is the key urgent \(.*\): #1 has 1, #2 has 0/);
  assert.strictEqual(pull.why(3, opts).held.id, 'box_may_take');
  assert.match(pull.why(77, opts).why, /no open card/);
});

test('R3.b: the runner leaves a card whose phase cannot run in an API session; a bless of the design ends a mark with-person that was of the design', () => {
  const pull = require('../src/pull.js');
  const { mk, world } = require('./helpers.js');
  const bless = require('../src/template/bless.js');
  const text = (d, i) => `---\nid: AB1.2\nestimate_min: 40\ndesign_api: ${d}\nimplementation_api: ${i}\n---\n\n# AB1.2 T\n`;
  const why = (n, labels, o, section) => { const w = world([mk(n, labels, o)], section); return (pull.held(w.plan.card(n), { role: 'runner', queue: 'work', ...w }) || {}).why || ''; };
  assert.match(why(1, [], { body: text(false, true) }), /design_api is false: a session takes it/);
  assert.strictEqual(why(1, [], { body: text(true, false) }), '');
  const yes = (body) => ({ body: bless.record({ tab: 'input', act: 'bless', body }), author_association: 'OWNER', user: { login: 'me' }, created_at: '2026-12-20T01:00:00Z' });
  const marked = ['se:input-blessed', 'se:with-person'];
  const go = text(false, true);
  assert.strictEqual(why(1, marked, { body: go, comments: [yes(go)] }), '', 'the mark was of the design');
  assert.match(why(1, marked, { body: go, comments: [yes(go)] }, { bless_frees: 'off' }), /with-person/);
  const stay = text(true, false);
  assert.match(why(1, marked, { body: stay, comments: [yes(stay)] }), /implementation_api is false/);
  const dead = { body: 'Released by the runner: its run ended without a hand-in. It is the second time; the card gets the mark with-person.', author_association: 'NONE', user: { login: 'github-actions[bot]' }, created_at: '2026-12-20T02:00:00Z' };
  assert.match(why(1, marked, { body: go, comments: [yes(go), dead] }), /is marked se:with-person/, 'set again since');
});
