// The tool's proposal (PLAN.md "How the work runs", step 3): the box and the batch for each card a worker may pull.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { propose } = require('../src/node/runner/propose.js');
const { mk, world } = require('./helpers.js');

const blessed = { comments: [{ body: 'Blessed by the integrator', author_association: 'OWNER' }] };
const run = (cards, section, free) => {
  const w = world(cards, Object.assign({ box_preference: 'api' }, section || {}));
  return propose({ plan: w.plan, settings: w.settings, free });
};
const by = (r) => Object.fromEntries(r.cards.map((x) => [x.number, `${x.box}/${x.door}`]));

test('R7.d: a card that may need a person goes to a session; the rest to the API, designs in one batch, builds and urgent cards alone', () => {
  const cards = [
    mk(1, []), mk(2, []), mk(3, ['se:with-person']), mk(4, ['se:input-blessed'], blessed), mk(5, ['se:urgent'], { body: '---\nsize: 1\n---\n' }),
    mk(6, ['se:sent-back'], { comments: [1, 2].map(() => ({ body: '<!-- se:answer {"act":"send-back","tab":"input"} --\x3e', author_association: 'OWNER', user: {} })) }),
    mk(7, [], { comments: [{ body: 'Stopped by the runner: x', author_association: 'NONE', user: { login: 'github-actions[bot]' } }] }),
  ];
  const r = run(cards);
  assert.deepStrictEqual(by(r), { 1: 'api/batch', 2: 'api/batch', 3: 'session/null', 4: 'api/workflow', 5: 'api/workflow', 6: 'session/null', 7: 'session/null' });
  assert.match(r.cards.find((x) => x.number === 3).why, /^it may need a person: it is marked se:with-person/);
  assert.match(r.cards.find((x) => x.number === 5).why, /^urgent \(the card is marked urgent\)/);
  assert.match(r.cards.find((x) => x.number === 4).why, /a build needs the agent/);
  assert.deepStrictEqual(r.start.workflows.map((w) => [w.workflow, w.inputs.card]).sort(), [['flow-runner.yml', '4'], ['flow-runner.yml', '5']]);
  assert.deepStrictEqual(r.start.sweep, { workflow: 'flow-sweep.yml', inputs: { cards: '1 2' } });
  assert.deepStrictEqual(r.start.sessions.map((s) => s.card).sort(), [3, 6, 7]);
  assert.strictEqual(r.start.sessions.find((s) => s.card === 3).model, 'claude-opus-5-5');
});

test('R7.d: with box_preference subscription, free sessions take cards first; batch off sends designs alone', () => {
  const cards = [mk(1, []), mk(2, []), mk(3, [])];
  assert.deepStrictEqual(by(run(cards, { box_preference: 'subscription' }, 2)), { 1: 'session/null', 2: 'session/null', 3: 'api/batch' });
  assert.deepStrictEqual(by(run(cards, { box_preference: 'subscription' })), { 1: 'session/null', 2: 'session/null', 3: 'session/null' }, 'max_workers free by default');
  const off = run(cards, { batch: 'off' });
  assert.deepStrictEqual(by(off), { 1: 'api/workflow', 2: 'api/workflow', 3: 'api/workflow' });
  assert.strictEqual(off.start.sweep, null);
  assert.deepStrictEqual(run([mk(1, ['se:wait-input'])]).cards, [], 'a card that waits for the person is no work');
});

test('R8.a: propose --json names the starts; a bad --free is refused', () => {
  const flow = (...a) => spawnSync(process.execPath, [path.join(__dirname, '..', 'flow.html'), 'propose', ...a], { encoding: 'utf8', cwd: __dirname });
  const r = flow('--fixture', path.join(__dirname, 'fixtures', 'se-shaped.json'), '--json', '--free', '0');
  assert.strictEqual(r.status, 0, r.stderr);
  const a = JSON.parse(r.stdout);
  const swept = a.start.sweep.inputs.cards.split(' ').map(Number);
  assert.ok(swept.length > 0);
  for (const n of swept) assert.deepStrictEqual([a.cards.find((c) => c.number === n).door, a.cards.find((c) => c.number === n).phase], ['batch', 'design'], '#' + n);
  assert.deepStrictEqual(a.start.workflows.map((w) => Number(w.inputs.card)).sort(), a.cards.filter((c) => c.door === 'workflow').map((c) => c.number).sort());
  assert.ok(a.start.sessions.some((s) => s.card === 217 && /workflow file/.test(s.why)));
  assert.match(flow('--free', 'lots', '--fixture', 'x').stderr, /--free is "lots"; expected the number of free session slots; remedy:/);
});
