// The engine (SPEC R1.b, R1.c, R3.f).
const test = require('node:test');
const assert = require('node:assert');
const def = require('../flow.json');
const engine = require('../src/engine.js');
const pull = require('../src/pull.js');
const roles = require('../src/roles.js');
const sha256 = require('../src/sha256.js');
const card = require('../src/card.js');
const bless = require('../src/template/bless.js');
const { mk, world } = require('./helpers.js');

const bothWays = (what, names, table) => {
  const want = [...new Set(names)].sort();
  assert.deepStrictEqual(Object.keys(table).sort(), want, `${what}: every name has one function, every function a name`);
};

test('R1.c: every guard flow.json names has one function, and every function a name', () => {
  bothWays('guards', def.transitions.filter((t) => t.guard).map((t) => t.guard), engine.guards);
});

test('R1.c: every filter, tier, score term and size has one function, and every function a name', () => {
  bothWays('filters', Object.values(def.pull).flatMap((q) => (q.filters || []).map((f) => f.id)), pull.filters);
  const orders = Object.values(def.pull).map((q) => def.order[q.order]);
  bothWays('tiers', orders.flatMap((o) => o.tiers.map((t) => t.id)), pull.tiers);
  bothWays('terms', orders.flatMap((o) => o.terms.map((t) => t.id).concat(o.size.id)), pull.terms);
});

test('R1.c: every procedure step has one function, and every function a name', () => {
  bothWays('procedures', Object.keys(def.procedures), roles.steps);
  for (const [name, p] of Object.entries(def.procedures)) bothWays(`steps of ${name}`, p.nodes.map((n) => n.id), roles.steps[name]);
});

test('R1.b: a move flow.json does not list is refused, and the refusal names the listed moves', () => {
  const c = mk(1, ['se:wait-input']);
  assert.throws(() => engine.act(c, 'pull', 'agent'), (e) => {
    assert.match(e.message, /#1 is wait-input, and flow.json lists no move "pull" from there/);
    assert.match(e.message, /bless \(wait-input -> input-blessed, by person\)/);
    assert.match(e.message, /send back \(wait-input -> sent-back, by person\)/);
    assert.match(e.message, /remedy: node flow.html moves 1/);
    return true;
  });
});

test('R1.b, R5.a: a listed move made by a role it does not name is refused with who may', () => {
  assert.throws(() => engine.act(mk(1, ['se:wait-input']), 'bless', 'agent'), /not the agent's; expected a role of person; remedy:/);
  assert.deepStrictEqual(engine.act(mk(1, ['se:wait-input']), 'bless', 'person'), { act: 'bless', from: 'wait-input', to: 'input-blessed', by: 'person', guard: null, git: null });
  assert.strictEqual(engine.act(mk(1, ['se:wait-output']), 'bless', 'person').git, 'the integrator merges the pull request once CI passes');
});

test('R1.b, R5.l: a move cut between its two labels is named by the newest record: a bless, or the take back of one', () => {
  const bless = require('../src/template/bless.js');
  const rec = (act) => ({ body: bless.record({ tab: 'input', act, body: 'x' }), author_association: 'OWNER', user: { login: 'alice' } });
  const c = mk(1, ['se:wait-input', 'se:input-blessed']);
  assert.match(engine.cutText(c, [rec('bless')]), /^run it again \(bless\), or/);
  assert.match(engine.cutText(c, [rec('bless'), rec('take-back')]), /^run it again \(take back\), or/);
  assert.match(engine.cutText(c, [rec('bless'), rec('take-back'), rec('bless')]), /\(bless\)/);
  // With the comments not read, nobody knows.
  assert.match(engine.cutText(c, null), /\(bless or take back\)/);
});

test('R1.b: a card in two states is refused until a person keeps one label', () => {
  assert.throws(() => engine.act(mk(1, ['se:input-blessed', 'se:build']), 'pull', 'agent'), /in no state: its labels name se:input-blessed and se:build; expected one state label/);
});

test('R1.a: a sent-back card goes back to the phase it was sent back from (SE rework)', () => {
  const back = (tab, body) => mk(1, ['se:sent-back'], { body, comments: [{ body: `<!-- se:answer {"act":"send-back","tab":"${tab}"} --\x3e`, author_association: 'OWNER', user: {} }] });
  assert.strictEqual(engine.act(back('input'), 'pull', 'agent').to, 'design');
  assert.strictEqual(engine.act(back('output'), 'pull', 'agent').to, 'build');
  assert.strictEqual(engine.act(mk(1, ['se:sent-back'], { body: '## Implementation\n' }), 'pull', 'agent').to, 'build', 'unread comments: the body says');
  assert.strictEqual(engine.act(mk(1, ['se:sent-back']), 'pull', 'agent').to, 'design');
});

test('R1.a: a build is pulled only when a bless fits its body', () => {
  const body = '---\nid: A\n---\n## Overview\n\nO\n\n## Design\n\nD\n';
  const fit = `<!-- se:answer ${JSON.stringify({ act: 'bless', tab: 'input', part_sha256: sha256(bless.blessedPart(body, 'input')) })} --\x3e`;
  assert.strictEqual(engine.act(mk(1, ['se:input-blessed'], { body, comments: [{ body: fit, author_association: 'OWNER' }] }), 'pull', 'runner').to, 'build');
  assert.throws(() => engine.act(mk(1, ['se:input-blessed'], { body: body + 'changed', comments: [{ body: fit, author_association: 'OWNER' }] }), 'pull', 'runner'), /no bless comment fits its body as it stands/);
  assert.throws(() => engine.act(mk(1, ['se:input-blessed'], { body }), 'pull', 'runner'), /its comments are not read/);
});

test('R1.a, R2.b: a new card goes to the backlog without a plan link, else to ready', () => {
  assert.strictEqual(engine.act(null, 'create', 'agent', { planLinked: false }).to, 'backlog');
  assert.strictEqual(engine.act(null, 'create', 'agent', { planLinked: true }).to, 'ready');
  assert.throws(() => engine.act(mk(1, ['se:backlog']), 'plan', 'agent'), /not the agent's/);
  assert.strictEqual(engine.act(mk(1, ['se:backlog']), 'plan', 'person').to, 'ready');
});

test('R4.c: guards that need a writer\'s check refuse without it, and use it when given', () => {
  const c = mk(1, ['se:design']);
  assert.throws(() => engine.act(c, 'push', 'agent'), /design fits: .*the body names no template/, 'without a check of its own: the template\'s');
  assert.throws(() => engine.act(c, 'push', 'agent', { fits: () => ['Overview: missing', 'Design: missing'] }), /Overview: missing; Design: missing/);
  assert.strictEqual(engine.act(c, 'push', 'agent', { fits: () => [] }).to, 'wait-input');
  assert.strictEqual(engine.act(mk(2, ['se:wait-output']), 'checks fail', 'tool', { checks: () => ['bad'] }).to, 'sent-back');
  assert.throws(() => engine.act(mk(2, ['se:wait-output']), 'checks fail', 'tool', { checks: () => [] }), /its own checks pass/);
  assert.throws(() => engine.act(mk(2, ['se:build']), 'push', 'agent', { fits: () => [] }), /the check "checksPass" is not given/);
});

test('R1.b: the pick rule holds only when the pull filters let the card through', () => {
  const blocked = mk(2, [], { blockedBy: [1] });
  const { plan, settings } = world([mk(1, ['se:design']), blocked], { depth: 0, review_floor: 0 });
  assert.throws(() => engine.act(blocked, 'pull', 'agent', { plan, settings, role: 'agent' }), /beyond the depth 0/);
});

test('R8.a: moves names each open move, who may make it, and whether its guard holds', () => {
  const m = engine.moves(mk(1, ['se:sent-back']), 'agent');
  assert.deepStrictEqual(m.map((x) => [x.act, x.to, x.mayMake, x.holds]), [['pull', 'design', true, true], ['pull', 'build', true, false], ['take back', 'wait-input', false, true], ['take back', 'wait-output', false, false]]);
  assert.deepStrictEqual(engine.moves(mk(1, [], { closed: true })), []);
});

test('R3.f: a card is claimed by its state, by the claim label, or by a change of state cut short', () => {
  for (const l of [['se:design'], ['se:build', 'se:runner'], ['se:wait-input', 'se:runner'], ['se:design', 'se:wait-input']]) assert.strictEqual(engine.held(mk(1, l)), true, l.join(' '));
  for (const l of [[], ['se:wait-input'], ['se:suspect']]) assert.strictEqual(engine.held(mk(1, l)), false, l.join(' '));
  assert.strictEqual(engine.act(mk(1, ['se:build']), 'lease ends', 'tool').to, 'input-blessed');
  assert.strictEqual(engine.act(mk(1, ['se:design']), 'lease ends', 'tool').to, 'ready');
  const back = { body: '<!-- se:answer {"act":"send-back","tab":"input"} --' + '>', author_association: 'OWNER', user: { login: 'alice' } };
  assert.strictEqual(engine.act(mk(1, ['se:design'], { comments: [back] }), 'lease ends', 'tool').to, 'sent-back', 'where it was claimed from');
});
