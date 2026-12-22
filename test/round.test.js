// `round` (SPEC R6.g): one call does all of a round that needs no session, and answers with what only a session can do.
const test = require('node:test');
const assert = require('node:assert');
const { round } = require('../src/node/round.js');
const { issue } = require('./fixtures/acts/github.js');
const deps = require('../src/node/runner/deps.js');
const card = require('../src/card.js');
const plan = require('../src/plan.js');
const bless = require('../src/template/bless.js');
const defaults = require('../src/settings.js').defaults();

const NOW = Date.parse('2026-12-22T12:00:00Z');
const ago = (min) => new Date(NOW - min * 60000).toISOString();
const claimed = (owner) => ({ body: `Claimed by it.\n\n<!-- flow:claim ${JSON.stringify({ owner })} --` + '>', user: { login: 'github-actions[bot]' }, author_association: 'NONE', created_at: ago(200) });

// A repository: cards [number, labels, { min: changed so long ago, comments }], runs by workflow file.
function hub(cards, { looks = [], runs = [], settings = {}, noLook = false } = {}) {
  const issues = new Map(cards.map(([n, labels, o = {}]) => [n, issue(n, labels, { comments: (o.comments || []).length, updated_at: ago(o.min == null ? 200 : o.min) })]));
  const notes = new Map(cards.map(([n, , o = {}]) => [n, o.comments || []]));
  const writes = [];
  const asked = [];
  const request = async (method, p, b) => {
    const m = /^issues\/(\d+)(?:\/(\w+))?/.exec(p);
    if (/^actions\/runs\//.test(p)) throw Object.assign(new Error('gone'), { status: 404 });
    if (method !== 'GET') { writes.push(`${method} ${p}`); if (m && m[2] === 'labels' && method === 'DELETE') issues.get(Number(m[1])).labels = []; return {}; }
    return m[2] ? notes.get(Number(m[1])) : issues.get(Number(m[1]));
  };
  const read = async () => { const all = [...issues.values()].map((i) => card.fromIssue(i, { repo: 'o/r', comments: notes.get(i.number) })); return { repo: 'o/r', cards: all, plan: plan.build(all), unread: [] }; };
  const gh = {
    api: async () => [],
    runs: async (f) => { if (f === 'flow-next.yml') { if (noLook) throw Object.assign(new Error('Not Found'), { status: 404 }); return looks; } return f === 'flow-runner.yml' ? runs : []; },
    dispatch: async (w) => { if (noLook) throw Object.assign(new Error('Not Found'), { status: 404 }); asked.push(w); },
  };
  let state = {};
  const store = { get: () => state, set: (s) => { state = JSON.parse(JSON.stringify(s)); } };
  const d = deps.make({ request, env: {}, mods: { ...deps.modules(), source: { cardsFor: read } } });
  const go = (o = {}) => round({ repo: 'o/r', deps: d, gh, store, me: 'session_boss', settings: { ...defaults, merge: 'off', runs_per_hour: 6, ...settings }, now: () => NOW, ...o });
  return { go, asked, writes, issues, notes };
}
const HARD = ['se:with-person'];

test('R6.g: what needs a session comes with all that create_session takes, at most max_workers at once', async () => {
  const h = hub([1, 2, 3, 4].map((n) => [n, HARD]), { settings: { max_workers: 3 } });
  const r = await h.go();
  assert.strictEqual(r.start.length, 3);
  const [a] = r.start;
  assert.deepStrictEqual([a.card, a.title, a.source_url, a.permission_mode, a.model], [1, 'worker o/r#1', 'https://github.com/o/r', 'auto', require('../src/model.js').TIERS.opus]);
  assert.match(a.prompt, /You are the worker agent \(\.claude\/agents\/worker\.md\) for o\/r#1, phase design\. The integrator's session is\nsession_boss: report to it\./);
  assert.match(r.waits, /1 more/);
  assert.deepStrictEqual(h.asked, [], 'no card for a run, so no look');
});

test('R6.g: a started session holds its place until it claims; one that does not claim in start_check_min is named', async () => {
  const h = hub([1, 2, 3].map((n) => [n, HARD]), { settings: { max_workers: 2 } });
  await h.go();
  const later = (min, o) => h.go({ now: () => NOW + min * 60000, ...o });
  const second = await later(0, { started: '1=session_a 2=session_b' });
  assert.deepStrictEqual([second.start, second.look], [[], []]);
  const third = await later(5);
  assert.deepStrictEqual(third.look.map((x) => [x.session, x.card]), [['session_a', 1], ['session_b', 2]]);
  assert.match(third.look[0].why, /has not claimed #1/);
  // One claims, the other has ended.
  h.issues.get(1).labels.push({ name: 'se:design' });
  h.notes.get(1).push(claimed('session:session_a'));
  h.issues.get(1).updated_at = ago(-5);
  const fourth = await later(6, { ended: '2=session_b' });
  assert.deepStrictEqual([fourth.look, fourth.start.map((x) => x.card)], [[], [2]], 'card 2 is free again');
});

test('R6.g, R3.f: it ends the claims of ended runs, names a silent session, and ends its claim only when told that it has ended', async () => {
  const h = hub([[1, ['se:design'], { comments: [claimed('run:5/1')] }], [2, ['se:design'], { min: 200, comments: [claimed('session:session_x')] }], [3, ['se:design'], { min: 10, comments: [claimed('session:session_y')] }]]);
  const r = await h.go();
  assert.ok(r.did.some((l) => /#1: run 5 is gone/.test(l)), r.did.join('\n'));
  assert.deepStrictEqual(r.look.map((x) => [x.session, x.card]), [['session_x', 2]], 'a card that changed lately is not silent');
  assert.ok(!h.writes.some((w) => /issues\/2/.test(w)));
  const wrong = await h.go({ ended: '2=session_other' });
  assert.ok(wrong.did.some((l) => /#2.*not by session:session_other/.test(l)));
  assert.ok(!h.writes.some((w) => /issues\/2/.test(w)));
  await h.go({ ended: '2=session_x' });
  assert.ok(h.writes.some((w) => /issues\/2/.test(w)));
  await assert.rejects(h.go({ started: 'x' }), /"x".*expected .*12=session_.*remedy: /);
});

test('R6.g, R7.g: runs are the business of flow-next: it is asked once, and keeps the hour and the money', async () => {
  const cards = [[1, []], [2, []]];
  const h = hub(cards);
  const r = await h.go();
  assert.deepStrictEqual([h.asked, r.start], [['flow-next.yml'], []]);
  assert.ok(r.did.some((l) => /asked flow-next/i.test(l)));
  const going = hub(cards, { looks: [{ status: 'in_progress', created_at: ago(1), updated_at: ago(1) }] });
  await going.go();
  assert.deepStrictEqual(going.asked, [], 'one is on its way');
  // A look that ended after the cards last changed left them: a session takes them.
  const left = hub(cards, { looks: [{ status: 'completed', created_at: ago(100), updated_at: ago(99) }] });
  assert.deepStrictEqual((await left.go()).start.map((x) => x.card), [1, 2]);
  const run = hub(cards, { looks: [{ status: 'completed', created_at: ago(100), updated_at: ago(99) }], runs: [{ id: 9, status: 'in_progress', display_title: 'flow-runner #1 by-itself', created_at: ago(99) }] });
  assert.deepStrictEqual((await run.go()).start.map((x) => x.card), [2], 'a run works card 1');
  assert.deepStrictEqual((await hub(cards, { noLook: true }).go()).start.map((x) => x.card), [1, 2], 'a project with no flow-next');
});

test('R6.g: a card that was sent back too often goes to a worker on the next stronger model, never to the integrator', async () => {
  const back = () => ({ body: bless.record({ tab: 'output', act: 'send-back', body: issue(1, []).body, text: 'Again.' }), user: { login: 'person' }, author_association: 'OWNER', created_at: ago(300) });
  const r = await hub([[1, ['se:sent-back'], { comments: [back(), back()] }]]).go();
  assert.deepStrictEqual(r.start.map((x) => [x.card, x.model]), [[1, require('../src/model.js').TIERS.opus]]);
});

test('R6.g: what the person should hear comes once', async () => {
  const closed = { body: 'The API takes no work now: no credits. The card is free.\n\n<!-- flow:release {"kind":"api-closed"} --' + '>', user: { login: 'github-actions[bot]' }, author_association: 'NONE', created_at: ago(5) };
  const h = hub([[1, [], { min: 5, comments: [closed] }]]);
  const first = await h.go();
  assert.ok(first.tell.some((t) => /API takes no work/.test(t)), JSON.stringify(first.tell));
  assert.deepStrictEqual((await h.go()).tell, []);
  assert.strictEqual((await hub([]).go()).idle, true);
});

test('R6.g, R5.o: the person hears how many outputs go back to a worker', async () => {
  const h = hub([[1, ['se:wait-output']], [2, ['se:wait-output']]], { settings: { merge: 'on' } });
  assert.match(h.issues.get(1).body, /\| partly \| \| Met:/, 'a check of the card is not green');
  const r = await h.go();
  assert.ok(r.tell.some((l) => /^Up to 2 output\(s\).*at most 3 \(max_workers\) at once/.test(l)), JSON.stringify(r.tell));
});

test('R6.g, R7.g: with runs_per_hour 0, the default, each card goes to a session, and no look is asked for but one for a merge', async () => {
  assert.strictEqual(defaults.runs_per_hour, 0);
  const h = hub([[1, []], [2, []]], { settings: { runs_per_hour: 0 } });
  const r = await h.go();
  assert.deepStrictEqual([r.start.map((x) => x.card), h.asked], [[1, 2], []]);
});
