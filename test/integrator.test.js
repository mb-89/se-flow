// se-flow #27 (points 1, 3, 4): the model follows the card on every box, and the standby integrator per repository.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const def = require('../flow.json');
const roles = require('../src/roles.js');
const settings = require('../src/settings.js');

const values = settings.resolve(null).values;
const flow = (...a) => spawnSync(process.execPath, [path.join(__dirname, '..', 'flow.html'), ...a], { encoding: 'utf8' });

test('R3.a: pull --json names the model the card\'s phase starts on, by the rule the runner runs', () => {
  const r = flow('pull', '--as', 'agent', '--fixture', path.join(__dirname, 'fixtures', 'se-shaped.json'), '--all', '--json');
  assert.strictEqual(r.status, 0, r.stderr);
  const a = JSON.parse(r.stdout);
  const model = require('../src/model.js');
  for (const x of a.order) {
    assert.ok(['haiku', 'sonnet', 'opus'].includes(x.model.tier), `#${x.card.number}`);
    assert.strictEqual(x.model.id, model.TIERS[x.model.tier]);
  }
  const byPhase = (to) => a.order.filter((x) => x.move.to === to).map((x) => x.model.tier);
  assert.ok(byPhase('design').every((t) => t === 'opus'), 'a design is opus, unless the card names one or is trivial');
  assert.ok(byPhase('build').includes('sonnet'), 'a build is sonnet');
  const review = JSON.parse(flow('pull', '--as', 'person', '--fixture', path.join(__dirname, 'fixtures', 'se-shaped.json'), '--json').stdout);
  assert.strictEqual(review.next.model, null);
});

const text = (role, v = values) => roles.text(roles.how(role, v, 'mb-89/SE'));
const all = (t, ...res) => { for (const re of res) assert.match(t, re); };

test('R6.e: how dispatcher: free for the person, one visible integrator for each repository, a dead one replaced, no card work', () => {
  const t = text('dispatcher');
  all(t,
    /Started by the person: the one agent they talk to/,
    /The person comes first: answer them, .*Work no card, claim none, merge none/,
    /no: go to 5; yes: go to 7/,
    /Dead is: archived, failed, or without an event \(updated_at\) for 90 min/,
    /each as a session of its own that the person sees, titled integrator mb-89\/SE and tagged integrator \(mcp__claude-code-remote__create_session with title integrator mb-89\/SE, source_url https:\/\/github\.com\/mb-89\/SE and no other source .*permission_mode auto/,
    /End your turn, so you are free/,
    /You are the integrator agent \(\.claude\/agents\/integrator\.md\) for mb-89\/SE\. The dispatcher's session is/);
  assert.ok(roles.walk('dispatcher', { ...values, integrator_check_min: 20 }).some((s) => /without an event \(updated_at\) for 40 min/.test(s)));
  const h = roles.how('dispatcher', values);
  assert.deepStrictEqual([h.queues, h.moves, h.marks], [[], [], []], 'it pulls no card and makes no move');
  assert.doesNotMatch(t, /mcp__flow__(claim|push|release|start|propose|end_dead_claims)/);
});

test('R6.a: how integrator gives the integrator its steps: started by the dispatcher, wakes itself every integrator_check_min, starts its workers, never ends itself', () => {
  assert.strictEqual(def.settings.find((s) => s.id === 'integrator_check_min').value, 45);
  const t = text('integrator');
  all(t,
    /Started by the dispatcher, or by the person in the Claude app: a cloud session with the repository as its only source \(the agent file \.claude\/agents\/integrator\.md starts you, on Opus, effort high, in Auto mode/,
    /Title the session integrator mb-89\/SE and tag it integrator \(nothing about the integrator is written to the repository/,
    /More living sessions with the same title than integrators_per_repo, without the one you replace\? .* yes: go to 4/,
    /The newest one ends itself/,
    /Set the next wake: one scheduled message to this session, integrator_check_min from now \(mcp__claude-code-remote__send_later to your own session, 45 min/,
    /mcp__flow__end_dead_claims ends the claims of runs that have ended/,
    /Did the API open or close since the last look\?/,
    /Tell the person once: the API takes no work now, or takes work again/,
    /each card of start\.either goes to the box that has fewer running/,
    /You start each worker session yourself, at most max_workers at once: mcp__claude-code-remote__create_session on the model propose names, with permission_mode auto \(every session runs in Auto mode\), source_url https:\/\/github\.com\/mb-89\/SE.*Workers start no sessions/,
    /The start check: within start_check_min, each worker you started runs, or you know why not \(start_check_min is 3/,
    /mcp__flow__start waits/,
    /Nothing to do\? .* yes: go to 13; no: go to 14\./,
    /Say so in one line/,
    /Sleep until the wake, .*Never end yourself and make no scheduled task but the wake: the person closes you.*Then go to 5\./,
    /The worker's prompt \(give it to each worker session you start\):\n\n {4}You are the worker agent \(\.claude\/agents\/worker\.md\) for mb-89\/SE#<n>, phase <phase>/);
  assert.doesNotMatch(t, /relay|End itself/, 'nothing ends the integrator but the person');
  assert.match(text('integrator', { ...values, integrator_check_min: 20 }), /send_later to your own session, 20 min/);
});

test('R6.a: how agent gives the worker its steps, as the worker agent file starts it: claim, sign, work, hand in, report', () => {
  all(text('agent'),
    /Started by the integrator with the worker agent: one card, its phase, and the integrator's session \(the agent file \.claude\/agents\/worker\.md starts you, in Auto mode; start no session and make no scheduled task\. /,
    /Claimed the card\? \(mcp__flow__claim; a worker that loses its claim ends\) no: go to 3; yes: go to 4\./,
    /Message the integrator at once: claimed, and your model/,
    /Message the integrator: the card, its state now, what you checked, what is open; then end/);
});

test('R6.f: each role knows what may be refused, says it once, goes on, and tries no other way', () => {
  assert.deepStrictEqual(Object.keys(roles.STOPS), ['dispatcher', 'integrator', 'agent']);
  for (const role of Object.keys(roles.STOPS)) {
    const t = text(role);
    all(t, /say in one plain sentence what was refused and what stays undone, once, and go on with the rest\. Do not try the same act another way, and do not ask another session to do it\./);
    for (const [what, then] of roles.STOPS[role]) assert.ok(t.includes(`  ${what}: ${then}`), what);
  }
  assert.doesNotMatch(text('runner'), /may be refused/);
});

test('R8.d: a session\'s text names tools that exist, and no command to type but the list at its end', () => {
  const tools = new Set(require('../src/node/tools.js').list().map((t) => `mcp__flow__${t.name}`));
  for (const role of Object.keys(roles.STOPS)) {
    const t = text(role);
    for (const n of t.match(/mcp__flow__\w+/g)) assert.ok(tools.has(n), `${role}: ${n}`);
    assert.doesNotMatch(t, /node \S*flow\.html/, role);
  }
});
