// The tool's proposal (PLAN.md "How the work runs", step 3): the box and the batch for each card a worker may pull.
const test = require('node:test');
const assert = require('node:assert');
const { TIERS } = require('../src/model.js');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { propose } = require('../src/node/runner/propose.js');
const { mk, world } = require('./helpers.js');

const blessed = { comments: [{ body: 'Blessed by the integrator', author_association: 'OWNER' }] };
const run = (cards, section) => {
  const w = world(cards, section);
  return propose({ plan: w.plan, settings: w.settings });
};
const by = (r) => Object.fromEntries(r.cards.map((x) => [x.number, `${x.box}/${x.door}`]));

test('R7.d: a card that may need a person goes to a session, a design that is not urgent to the batch, any other card to either box', () => {
  const cards = [
    mk(1, []), mk(2, []), mk(3, ['se:with-person']), mk(4, ['se:input-blessed'], blessed), mk(5, ['se:urgent'], { body: '---\nsize: 1\n---\n' }),
    mk(6, ['se:sent-back'], { comments: [1, 2].map(() => ({ body: '<!-- se:answer {"act":"send-back","tab":"input"} --\x3e', author_association: 'OWNER', user: {} })) }),
    mk(7, [], { comments: [{ body: 'Stopped by the runner: x', author_association: 'NONE', user: { login: 'github-actions[bot]' } }] }),
  ];
  const r = run(cards);
  assert.deepStrictEqual(by(r), { 1: 'api/batch', 2: 'api/batch', 3: 'session/null', 4: 'either/null', 5: 'either/null', 6: 'session/null', 7: 'session/null' });
  assert.match(r.cards.find((x) => x.number === 3).why, /^it may need a person: it is marked se:with-person/);
  assert.match(r.cards.find((x) => x.number === 5).why, /^urgent \(the card is marked urgent\)/);
  assert.match(r.cards.find((x) => x.number === 4).why, /a build needs the agent/);
  assert.deepStrictEqual(r.start.either.map((e) => [e.card, e.workflow.workflow, e.workflow.inputs.card]).sort(), [[4, 'flow-runner.yml', '4'], [5, 'flow-runner.yml', '5']]);
  assert.deepStrictEqual(r.start.sweep, { workflow: 'flow-sweep.yml', inputs: { cards: '1 2' } });
  assert.deepStrictEqual(r.start.sessions.map((s) => s.card).sort(), [3, 6, 7]);
  assert.strictEqual(r.start.sessions.find((s) => s.card === 3).model, TIERS.opus);
});

test('R7.d: box_preference does not change the proposal; batch off leaves designs to either box', () => {
  const cards = [mk(1, []), mk(2, []), mk(3, [])];
  assert.deepStrictEqual(by(run(cards, { box_preference: 'subscription' })), { 1: 'api/batch', 2: 'api/batch', 3: 'api/batch' });
  const off = run(cards, { batch: 'off' });
  assert.deepStrictEqual(by(off), { 1: 'either/null', 2: 'either/null', 3: 'either/null' });
  assert.match(off.cards[0].why, /^the setting batch is off; a session or its own runner workflow, whichever has fewer running$/);
  assert.strictEqual(off.start.sweep, null);
  assert.deepStrictEqual(run([mk(1, ['se:wait-input'])]).cards, [], 'a card that waits for the person is no work');
});

test('R8.a: propose --json names the starts', () => {
  const flow = (...a) => spawnSync(process.execPath, [path.join(__dirname, '..', 'flow.html'), 'propose', ...a], { encoding: 'utf8', cwd: __dirname });
  const r = flow('--fixture', path.join(__dirname, 'fixtures', 'se-shaped.json'), '--json');
  assert.strictEqual(r.status, 0, r.stderr);
  const a = JSON.parse(r.stdout);
  const swept = a.start.sweep.inputs.cards.split(' ').map(Number);
  assert.ok(swept.length > 0);
  for (const n of swept) assert.deepStrictEqual([a.cards.find((c) => c.number === n).door, a.cards.find((c) => c.number === n).phase], ['batch', 'design'], '#' + n);
  assert.deepStrictEqual(a.start.either.map((e) => Number(e.workflow.inputs.card)).sort(), a.cards.filter((c) => c.box === 'either').map((c) => c.number).sort());
  assert.ok(a.start.sessions.some((s) => s.card === 217 && /workflow file/.test(s.why)));
});
