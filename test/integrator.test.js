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

test('R6.a: the loop runner starts session workers on the model pull names', () => {
  const steps = roles.walk('loop-runner', values).join('\n');
  assert.match(steps, /Start a worker session with the card, its chapters and the model pull names \(give it the card's repository and number, and start it on the model pull names in next.model/);
  assert.match(steps, /look for a running one titled integrator <owner>\/<name>: found means message it/);
});

test('R6.a: how integrator gives the integrator its steps: started by the person, wakes itself every integrator_check_min, starts its workers, never ends itself', () => {
  assert.strictEqual(def.settings.find((s) => s.id === 'integrator_check_min').value, 45);
  const t = roles.text(roles.how('integrator', values, 'mb-89/SE'));
  for (const re of [
    /Title the session integrator mb-89\/SE and tag it integrator \(nothing about the integrator is written to the repository/,
    /More running sessions with the same title than integrators_per_repo\? .* yes: go to 4/,
    /The newest one ends itself/,
    /Set the next wake: one scheduled message to this session, integrator_check_min from now \(send_later to your own session, 45 min/,
    /node flow\.html run --stage watchdog --repo mb-89\/SE/,
    /Did the API open or close since the last look\?/,
    /Tell the person once: the API takes no work now, or takes work again/,
    /each card of start\.either goes to the box that has fewer running/,
    /create_session on the model propose names, with permission_mode auto \(every session runs in Auto mode\), source_url https:\/\/github\.com\/mb-89\/SE/,
    /The start check: within start_check_min, each worker you started runs, or you know why not \(start_check_min is 3/,
    /node flow\.html start <card> --json waits/,
    /Started by the person in the Claude app, with the integrator agent: .*\.claude\/agents\/integrator\.md starts you, on Opus, effort high, in Auto mode: in Accept edits every create_session asks/,
    /Nothing to do\? .* yes: go to 13; no: go to 14\./,
    /Say so in one line/,
    /Sleep until the wake, .*Never end yourself and make no scheduled task: the person closes you.*Then go to 5\./,
    /You start each worker session yourself: create_session on the model propose names, with permission_mode auto \(every session runs in Auto mode\).*Workers start no sessions/,
    /The worker's prompt \(give it to each worker session you start\):\n\n {4}You are the worker agent \(\.claude\/agents\/worker\.md\) for mb-89\/SE#<n>, phase <phase>/,
  ]) assert.match(t, re);
  assert.doesNotMatch(t, /relay|End itself/, 'nothing ends the integrator but the person');
  assert.ok(roles.walk('integrator', Object.assign({}, values, { integrator_check_min: 20 })).some((s) => /send_later to your own session, 20 min/.test(s)));
});

test('R6.a: how agent gives the worker its steps, as the worker agent file starts it: claim, sign, work, hand in, report', () => {
  const t = roles.text(roles.how('agent', values, 'mb-89/SE'));
  for (const re of [
    /Started by the integrator with the worker agent: one card, its phase, and the integrator's session \(the agent file \.claude\/agents\/worker\.md starts you, in Auto mode; start no session and make no scheduled task\. /,
    /Claimed the card\? \(node flow\.html claim <n> --repo mb-89\/SE; a worker that loses its claim ends\) no: go to 3; yes: go to 4\./,
    /Message the integrator at once: claimed, and your model/,
    /Run each flow command alone, from the project's folder, as node \.flow\/flow\.html <command>, with no prefix and no export, cd or && around it: Auto mode allows only that narrow form/,
    /Message the integrator: the card, its state now, what you checked, what is open; then end/,
  ]) assert.match(t, re);
});
