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

test('R6.a: how integrator gives the standby integrator its steps: found by title, wakes, looks every integrator_check_min, ends when idle', () => {
  assert.strictEqual(def.settings.find((s) => s.id === 'integrator_check_min').value, 45);
  const t = roles.text(roles.how('integrator', values));
  for (const re of [
    /Title the session integrator <owner>\/<name> and tag it integrator \(nothing about the integrator is written to the repository\)/,
    /More running sessions with the same title than integrators_per_repo\? .* yes: go to 6/,
    /The newest one ends itself/,
    /The hourly scheduled task: work waits in the repository, and no integrator runs\?/,
    /Look: the cards changed since the last look \(one query, issues by update\) and the runner's last runs/,
    /API runs report only on GitHub/,
    /integrator_check_min is 45/,
    /a runner claim moves the next look to shortly after its run should end/,
    /End itself; the hourly scheduled task starts a fresh one when work comes/,
  ]) assert.match(t, re);
  assert.strictEqual(roles.walk('integrator', Object.assign({}, values, { integrator_check_min: 30 })).some((s) => /integrator_check_min is 30/.test(s)), true);
});
