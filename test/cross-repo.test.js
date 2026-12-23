// Blockers across repositories (card #12): a consumer's card waits for a provider's issue (PLAN.md, "Contracts
// between repositories", point 4). Recorded answers of GitHub's dependencies API, with a blocker in another repository.
const test = require('node:test');
const assert = require('node:assert');
const github = require('../src/node/github.js');
const pull = require('../src/pull.js');
const roles = require('../src/roles.js');
const ref = require('../src/ref.js');
const settings = require('../src/settings.js');
const card = require('../src/card.js');
const def = require('../flow.json');
const bless = require('../src/template/bless.js');
const sha256 = require('../src/sha256.js');
const fs = require('node:fs');
const path = require('node:path');
const { tmp } = require('./tmp.js');
const BUILT = require('./built.js');

const values = settings.resolve(null).values;
const API = 'https://api.github.com/repos/';
const BODY = '---\nid: A1\nestimate_min: 40\n---\n\nO.\n\n## Design\n\nD.\n';
const BLESS = `<!-- se:answer ${JSON.stringify({ act: 'bless', tab: 'input', part_sha256: sha256(bless.blessedPart(BODY, 'input')) })} --\x3e`;

function issue(repo, number, labels, sum, more) {
  return Object.assign({ number, repository_url: API + repo, state: 'open', title: `${repo}#${number}`, body: BODY, labels: ['se:package', ...labels].map((name) => ({ name })), author_association: 'OWNER', user: { login: 'mb-89' }, comments: 0, issue_dependencies_summary: Object.assign({ blocked_by: 0, blocking: 0 }, sum) }, more || {});
}
const dep = (repo, number, state) => ({ number, state: state || 'open', repository_url: API + repo });
const list = (repo, label) => `GET repos/${repo}/issues?state=open&labels=${encodeURIComponent(label)}&per_page=100&page=1`;
const deps = (repo, n, way) => `GET repos/${repo}/issues/${n}/dependencies/${way}?per_page=100&page=1`;

// SE: #1 a blessed build that waits for se-flow#10, marked urgent; #2 a design. se-flow: #10 waits for #9.
function world(closed) {
  const se1 = issue('mb-89/SE', 1, ['se:input-blessed', 'se:urgent'], { blocked_by: closed ? 0 : 1 }, { comments: 1 });
  const flow10 = issue('mb-89/se-flow', 10, [], { blocked_by: 1, blocking: closed ? 0 : 1 }, closed ? { state: 'closed' } : {});
  const flow9 = issue('mb-89/se-flow', 9, [], { blocking: 1 });
  return {
    [list('mb-89/SE', 'se:package')]: [se1, issue('mb-89/SE', 2, [])],
    [list('mb-89/SE', 'se:milestone')]: [],
    [deps('mb-89/SE', 1, 'blocked_by')]: [dep('mb-89/se-flow', 10)],
    'GET repos/mb-89/SE/issues/1/comments?per_page=100&page=1': [{ body: BLESS, author_association: 'OWNER', user: { login: 'mb-89' } }],
    'GET repos/mb-89/se-flow/issues/10': flow10,
    [deps('mb-89/se-flow', 10, 'blocked_by')]: [dep('mb-89/se-flow', 9)],
    [deps('mb-89/se-flow', 10, 'blocking')]: [dep('mb-89/SE', 1)],
    'GET repos/mb-89/se-flow/issues/9': flow9,
    [deps('mb-89/se-flow', 9, 'blocking')]: [dep('mb-89/se-flow', 10)],
    // se-flow's own reading
    [list('mb-89/se-flow', 'se:package')]: [flow9, flow10],
    [list('mb-89/se-flow', 'se:milestone')]: [],
    'GET repos/mb-89/SE/issues/1': se1,
    [deps('mb-89/SE', 1, 'blocking')]: [],
  };
}
const read = (repo, closed) => github.read(repo, github.fixtureApi({ responses: world(closed) }));

test('R3.b: a blocker is a reference: se-flow#10 and SE#10 are not the same', () => {
  assert.strictEqual(ref.ref(10, 'mb-89/SE'), 'mb-89/se#10');
  assert.strictEqual(ref.ref('mb-89/se-flow#10', 'mb-89/SE'), 'mb-89/se-flow#10');
  assert.strictEqual(ref.short('mb-89/se#10', 'mb-89/SE'), '#10');
  assert.strictEqual(ref.short('mb-89/se-flow#10', 'mb-89/SE'), 'mb-89/se-flow#10');
  assert.strictEqual(ref.ref({ repo: 'o/r', number: 3 }), 'o/r#3');
  assert.throws(() => ref.ref('se-flow 10'), /names no issue; expected a number, #n or owner\/name#n; remedy:/);
});

test('R3.b, R8.a: a build waits for its blocker in another repository, and why names it in full', async () => {
  const { plan, cards } = await read('mb-89/SE');
  assert.deepStrictEqual(plan.card(1).blockedBy, ['mb-89/se-flow#10']);
  assert.deepStrictEqual(cards.map((c) => c.ref).sort(), ['mb-89/se#1', 'mb-89/se#2', 'mb-89/se-flow#10', 'mb-89/se-flow#9']);
  const w = pull.why(1, { role: 'agent', plan, settings: values });
  assert.strictEqual(w.held.id, 'no_blocker');
  assert.match(w.why, /open blockers mb-89\/se-flow#10/);
});

test('R3.c: marking a card urgent puts its blockers in other repositories on the urgent path, through others too', async () => {
  const { plan } = await read('mb-89/SE');
  assert.deepStrictEqual(['mb-89/se#1', 'mb-89/se-flow#10', 'mb-89/se-flow#9', 'mb-89/se#2'].map(plan.urgent), [true, true, true, false]);
  assert.deepStrictEqual(plan.behind('mb-89/se-flow#9').sort(), ['mb-89/se#1', 'mb-89/se-flow#10']);
  assert.strictEqual(plan.depth(1), 2);
});

test('R3.b: the runner takes only cards of its own repository; a session worker takes the others', async () => {
  const { plan } = await read('mb-89/SE');
  const runner = pull.order({ role: 'runner', plan, settings: values });
  assert.deepStrictEqual(runner.order.map((x) => x.card.ref), ['mb-89/se#2']);
  const w = pull.why('mb-89/se-flow#9', { role: 'runner', plan, settings: values });
  assert.strictEqual(w.held.id, 'box_may_take');
  assert.match(w.why, /a card of mb-89\/se-flow, and the runner works only in mb-89\/se; a session worker takes it/);
  const agent = pull.order({ role: 'agent', plan, settings: values });
  assert.deepStrictEqual(agent.order.map((x) => [x.card.ref, x.tiers.urgent]), [['mb-89/se-flow#9', 1], ['mb-89/se-flow#10', 1], ['mb-89/se#2', 0]]);
  assert.deepStrictEqual(plan.repos, { 'mb-89/SE': 2, 'mb-89/se-flow': 2 });
});

test('R3.a: pull names the card\'s repository first, and how agent says that is where the worker works', async () => {
  const { spawnSync } = require('node:child_process');
  const file = path.join(tmp(), 'world.json');
  fs.writeFileSync(file, JSON.stringify({ repo: 'mb-89/SE', responses: world() }));
  const r = spawnSync(process.execPath, [BUILT, 'pull', '--as', 'agent', '--fixture', file, '--json'], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  const a = JSON.parse(r.stdout);
  assert.deepStrictEqual([a.next.card.repo, a.next.card.number, a.next.card.ref], ['mb-89/se-flow', 9, 'mb-89/se-flow#9']);
  assert.strictEqual(Object.keys(a.next.card)[0], 'repo');
  assert.match(roles.text(roles.how('agent', values)), /clones, branches and opens the pull request in the issue's repository/);
});

test('R3.c: the provider sees the consumer\'s urgent card: its own blocker goes first', async () => {
  const { plan, cards } = await read('mb-89/se-flow');
  assert.ok(cards.some((c) => c.ref === 'mb-89/se#1'), 'the waiting SE card is read');
  assert.deepStrictEqual(plan.card(10).blocking, ['mb-89/se#1']);
  assert.strictEqual(plan.urgent(9), true);
  const o = pull.order({ role: 'agent', plan, settings: values });
  assert.deepStrictEqual(o.order.map((x) => [x.card.ref, x.tiers.urgent]), [['mb-89/se-flow#9', 1], ['mb-89/se-flow#10', 1]]);
});

test('R3.b: the consumer\'s card leaves the wait by itself when the blocker closes', async () => {
  const { plan } = await read('mb-89/SE', true);
  assert.deepStrictEqual(plan.card(1).blockedBy, []);
  const o = pull.order({ role: 'agent', plan, settings: values });
  assert.strictEqual(o.order[0].card.ref, 'mb-89/se#1');
  assert.deepStrictEqual(o.order[0].move.to, 'build');
});

test('R3.a: an issue of another repository that cannot be read still blocks, and the answer names it', async () => {
  const api = github.fixtureApi({ responses: world() });
  const refuse = (more) => async (m, p) => { if (p === 'repos/mb-89/se-flow/issues/10') throw Object.assign(new Error('GitHub answers'), more); return api(m, p); };
  await assert.rejects(github.read('mb-89/SE', refuse({ status: 403, passing: true })), /GitHub answers/, 'a used-up limit says nothing of the issue');
  const r = await github.read('mb-89/SE', refuse({ status: 404 }));
  assert.deepStrictEqual(r.unread, ['mb-89/se-flow#10']);
  assert.strictEqual(r.plan.card('mb-89/se-flow#10').kind, 'issue');
  assert.strictEqual(pull.why(1, { role: 'agent', plan: r.plan, settings: values }).held.id, 'no_blocker');
});

test('R6.e: the dispatcher looks at each repository where an agent has work, and how says so', () => {
  const steps = roles.how('dispatcher', values).procedures[0].steps.join('\n');
  assert.match(steps, /look first, before any integrator \(mcp__flow__waiting\. [\s\S]*"work" in that answer names each repository with work, and how much: the issues that a worker may take now, the claims that nobody seems to work any more, and, where there is nothing else, the finished outputs to merge/);
});

test('R6.e: waiting writes each repository as GitHub does, for the title of its integrator, and says why fewer issues are work than are ready', () => {
  const { spawnSync } = require('node:child_process');
  const waiting = (repo, ...more) => {
    const w = world();
    w[list('mb-89/SE', 'se:package')].push(...more);
    const file = path.join(tmp(), 'w.json');
    fs.writeFileSync(file, JSON.stringify({ repo, responses: w }));
    const r = spawnSync(process.execPath, [BUILT, 'waiting', '--fixture', file, '--json'], { encoding: 'utf8' });
    assert.strictEqual(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  // The checkout may have the name in small letters.
  const a = waiting('mb-89/se');
  assert.deepStrictEqual([a.work, a.repos], [{ 'mb-89/se-flow': 2, 'mb-89/SE': 1 }, { 'mb-89/SE': 2, 'mb-89/se-flow': 2 }]);
  assert.strictEqual(a.ready, undefined, 'each ready issue is work');
  // Neither a claim that nobody works any more, which is work, nor an issue of a stranger waits.
  const old = { updated_at: '2026-12-01T00:00:00Z' };
  const b = waiting('mb-89/SE', issue('mb-89/SE', 3, ['se:parked']), issue('mb-89/SE', 4, []), issue('mb-89/SE', 5, [def.github.claim], {}, old), issue('mb-89/SE', 6, [], {}, { author_association: 'NONE' }));
  assert.deepStrictEqual([b.work['mb-89/SE'], b.ready], [3, { 'mb-89/SE': '1 of 5 ready issues wait for another issue or for the person' }]);
});

test('R7.b: the card is checked as late as possible, at the claim; how runner says so', () => {
  const t = roles.text(roles.how('runner', values));
  assert.match(t, /pull --as runner --card <n>, at the claim, right before the agent starts/);
  assert.match(t, /the integrator's round, or a person, starts it for one issue of the repository it runs in/);
});
