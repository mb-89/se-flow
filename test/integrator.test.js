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
  assert.doesNotMatch(t, /mcp__flow__(claim|push|release|round|pull)/);
});

test('R6.a, R6.g: how integrator: started by the dispatcher, one tool for the round, its list done with the session tools, never ends itself', () => {
  assert.strictEqual(def.settings.find((s) => s.id === 'integrator_check_min').value, 45);
  const t = text('integrator');
  all(t,
    /Started by the dispatcher, or by the person in the Claude app: .*in Auto mode\. You work no card and use no shell/,
    /More living sessions with the same title than integrators_per_repo, without the one you replace\? \(mcp__claude-code-remote__list_sessions, found by the title integrator mb-89\/SE: it takes no tag/,
    /send_later to your own session, 45 min/,
    /Ask for the round: it does all that needs no session, and answers with a short list \(mcp__flow__round/,
    /create_session with title, model, source_url, permission_mode and prompt of each entry of "start", unchanged/,
    /Tell the person each line of the list/,
    /mcp__flow__round with started and ended, each as <card>=<session id>/,
    /Never end yourself and make no scheduled task but the wake: the person closes you/);
  assert.match(text('integrator', { ...values, integrator_check_min: 20 }), /send_later to your own session, 20 min/);
});

test('R6.g: the dispatcher and the integrator need no shell in any step: each step names tools of its role or session tools', () => {
  for (const role of ['dispatcher', 'integrator']) {
    const h = roles.how(role, values, 'mb-89/SE');
    assert.deepStrictEqual(h.procedures.map((p) => p.name), [role]);
    assert.deepStrictEqual([h.queues, h.moves], [[], []], 'it works no card');
    const mine = new Set(def.tools[role].map((c) => `mcp__flow__${c.replace(/-/g, '_')}`));
    for (const s of h.procedures[0].steps) {
      assert.doesNotMatch(s, /\bBash\b|\bgh\b|\bgit\b|\bnode\b|\bcurl\b|\.html|workflow run/i, s);
      for (const n of s.match(/mcp__[\w-]+/g) || []) assert.ok(mine.has(n.replace(/\*$/, '')) || n === 'mcp__flow__' || /^mcp__claude-code-remote__(list_sessions|get_session|create_session|send_message|send_later)$/.test(n), `${role}: ${n}`);
    }
  }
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
