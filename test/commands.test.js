// The commands that read, through the built flow.html (SPEC R3.a, R6, R8.a, R9.c).
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const BUILT = require('./built.js');

const fixture = path.join(__dirname, 'fixtures', 'se-shaped.json');
const flow = (...args) => spawnSync(process.execPath, [BUILT, ...args], { encoding: 'utf8', cwd: __dirname, env: Object.assign({}, process.env, { GH_TOKEN: '', GITHUB_TOKEN: '', GITHUB_REPOSITORY: '', FLOW_FIXTURE: '' }) });
const json = (...args) => {
  const r = flow(...args, '--json');
  assert.strictEqual(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};

test('R3.a: pull --as runner --repo mb-89/SE --json gives the next card from the fixture', () => {
  const a = json('pull', '--as', 'runner', '--repo', 'mb-89/SE', '--fixture', fixture);
  assert.strictEqual(a.role, 'runner');
  assert.strictEqual(a.queue, 'work');
  // The spec differs from SE's runner here (R3.b, R3.d): a design may run ahead of open blockers within the depth, and
  // the score orders the queue; SE takes blessed builds first, in issue order (#204, se_runner_first).
  assert.strictEqual(a.next.card.number, 211);
  assert.deepStrictEqual([a.next.move.from, a.next.move.to], ['ready', 'design']);
  assert.deepStrictEqual(a.next.chapters, require('../src/template/index.js').due('work-item', 'wait-input'), 'the chapters its push needs');
  assert.strictEqual(a.held.trusted_author, 1);
  assert.strictEqual(a.held.box_may_take, 3, 'with-person, sent back twice, a workflow file');
});

test('R3.d: with SE\'s order as settings (builds first, designs at the border), pull gives SE runner\'s first card', () => {
  const a = json('pull', '--as', 'runner', '--repo', 'mb-89/SE', '--fixture', fixture, '--dir', path.join(__dirname, 'fixtures', 'se-order'));
  assert.strictEqual(a.next.card.number, require(fixture).se_runner_first);
});

test('R3.a: waiting says how many more wait, and how to see them', () => {
  const first = flow('waiting', '--fixture', fixture);
  assert.strictEqual(first.status, 0, first.stderr);
  assert.match(first.stdout, /^ +1\. CP2\.2 [^\n]*\(#206\): [\s\S]*\n2 more wait for you: node \S*flow\.html waiting --all\n/);
  assert.doesNotMatch(flow('waiting', '--fixture', fixture, '--all').stdout, /more wait/);
});

test('R3.a: pull --all gives the whole queue; an agent and the person get their own', () => {
  const all = json('pull', '--as', 'agent', '--fixture', fixture, '--all');
  assert.ok(all.order.length > 5);
  assert.deepStrictEqual(all.order.slice(0, 2).map((x) => x.card.number), [217, 216]);
  const review = json('pull', '--as', 'person', '--fixture', fixture, '--all');
  assert.deepStrictEqual(review.order.map((x) => x.card.number), [206, 221, 207]);
  assert.strictEqual(review.waiting, 3);
  assert.deepStrictEqual(Object.keys(review.work), ['mb-89/se'], 'where an agent has work');
  assert.ok(review.work['mb-89/se'] >= all.order.length);
  assert.strictEqual(all.work, undefined);
});

test('R8.a: moves names the open moves, who may make each, and whether the guard holds', () => {
  const m = json('moves', '#205', '--as', 'agent', '--fixture', fixture);
  assert.strictEqual(m.state, 'sent-back');
  assert.deepStrictEqual(m.moves.map((x) => [x.to, x.by.join(','), x.holds]), [['wait-input', 'person,dispatcher', false], ['design', 'agent,runner,person', true], ['build', 'agent,runner,person', false], ['wait-output', 'tool', false], ['done', 'tool', false]]);
  const t = flow('moves', '206', '--fixture', fixture);
  assert.match(t.stdout, /bless: -> input-blessed, by person/);
});

test('R8.a: why names the filter or the key that holds a card back', () => {
  // The older word: no command, and the refusal names the one that says it.
  const gone = flow('why', '215');
  assert.strictEqual(gone.status, 2);
  assert.match(gone.stderr, /unknown command "why".*remedy: .*help <card> says what keeps a card from being pulled/);
  assert.match(flow('help').stdout, /help <issue> +Which filter or key/);
  assert.strictEqual(json('help', '215', '--as', 'runner', '--fixture', fixture).held.id, 'within_depth');
  assert.strictEqual(json('help', '208', '--as', 'runner', '--fixture', fixture).held.id, 'box_may_take');
  assert.strictEqual(json('help', '210', '--as', 'runner', '--fixture', fixture).held.id, 'bless fits body');
  assert.strictEqual(json('help', '201', '--as', 'runner', '--fixture', fixture).key, 'score');
});

test('R6.a, R1.d: how dispatcher and how integrator give their steps from flow.json, with the settings in them', () => {
  const r = flow('how', 'dispatcher');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /Where none lives, start one, as a session of its own that the person sees/);
  for (const role of ['dispatcher', 'integrator']) assert.doesNotMatch(JSON.stringify(json('how', role).procedures), /\bnode \S|flow\.html/, 'their steps name tools');
  assert.match(r.stdout, /mcp__flow__waiting: node \S+ waiting --now --json/, 'and a shell gets the command of each');
  assert.doesNotMatch(flow('how', 'integrator').stdout, /\bnode \S|flow\.html/);
  // The older name of the dispatcher gives the same steps.
  const [old, now] = [json('how', 'loop-runner'), json('how', 'dispatcher')];
  assert.deepStrictEqual([old.role, old.procedures], ['loop-runner', now.procedures]);
  for (const role of Object.keys(require('../flow.json').roles)) assert.strictEqual(flow('how', role).status, 0, role);
  const agent = json('how', 'agent');
  assert.deepStrictEqual(agent.procedures.map((p) => p.name), ['agent', 'put']);
  assert.ok(agent.moves.some((m) => m.startsWith('pull: input-blessed -> build')));
});

test('R9.c, R8.a: settings names each value and where it comes from', () => {
  const s = json('settings', '--dir', path.join(__dirname, 'fixtures', 'se-order'));
  const depth = s.settings.find((x) => x.id === 'depth');
  assert.deepStrictEqual([depth.value, depth.source], [0, 'se.yaml components.flow']);
  assert.strictEqual(s.settings.find((x) => x.id === 'max_workers').source, 'default');
});

test('R8.b: a command that refuses says the cause, the expectation and the remedy', () => {
  for (const [args, re] of [
    [['pull'], /no role named; expected --as <role>; remedy: pull --as agent/],
    [['pull', '--as', 'agent', '--fixture', fixture, '--bogus'], /the option --bogus is unknown/],
    [['moves', 'x', '--fixture', fixture], /"x" is no card number/],
    [['moves', '999', '--fixture', fixture], /#999 is no card or milestone of mb-89\/se; .*remedy: check the number/],
    [['how', 'boss'], /no role "boss"/],
    [['pull', '--as', 'agent', '--dir', require('node:os').tmpdir()], /no repository: .*remedy: give --repo/],
  ]) {
    const r = flow(...args);
    assert.strictEqual(r.status, 1, args.join(' '));
    assert.match(r.stderr, re);
    assert.match(r.stderr, /remedy: /);
  }
});
