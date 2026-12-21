// The project's section holds the runner's values and the project's own (SPEC R9.c, R7, R2.a, R9.d): the runner
// settings with a repository variable over them, the trace, the agent's setup script, the workflows that take
// flow.html from se-flow's dev file, and setup naming the old workflows.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const settings = require('../src/settings.js');
const project = require('../src/node/project.js');
const runnerSettings = require('../src/node/runner/settings.js');
const runner = require('../src/node/runner/run.js');
const { verdict } = require('../src/node/runner/verdict.js');
const workflows = require('../src/node/runner/workflows.js');
const setup = require('../src/node/runner/setup.js');
const template = require('../src/template/index.js');

const root = path.join(__dirname, '..');
const FLOW = path.join(root, 'flow.html');
const BODY = fs.readFileSync(path.join(__dirname, 'fixtures', 'work-item.md'), 'utf8');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'flow-project-'));
// A project with SE's se.yaml section.
function seProject(section) {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'se.yaml'), 'name: SE\ncomponents:\n  flow:\n    source: github:mb-89/se-flow\n    channel: dev\n' + section.map((l) => '    ' + l + '\n').join(''));
  return dir;
}
const flow = (args, opts = {}) => spawnSync(process.execPath, [FLOW, ...args], Object.assign({ encoding: 'utf8' }, opts));

test('R9.c: the project section holds the runner settings; a repository variable overrides it', () => {
  const dir = seProject(['runner_switch: on', 'runner_budget_usd: 20', 'runner_effort: high', 'runner_base: develop', 'runner_check: ci.yml', 'batch_model: claude-sonnet-5-5']);
  const s = project.load(dir);
  assert.deepStrictEqual([s.values.runner_switch, s.values.runner_budget_usd, s.values.runner_effort, s.values.runner_base, s.values.runner_check],
    ['on', 20, 'high', 'develop', 'ci.yml']);
  assert.strictEqual(s.source.runner_budget_usd, 'se.yaml components.flow');
  // The runner reads the section, and a variable over it.
  const r = runnerSettings.load({ FLOW_RUNNER_BUDGET_USD: '5' }, s.values);
  assert.deepStrictEqual([r.runner_budget_usd, r.runner_switch, r.batch_model], [5, 'on', 'claude-sonnet-5-5']);
  assert.strictEqual(runnerSettings.load({ FLOW_RUNNER_SWITCH: '' }, s.values).runner_switch, 'on', 'an empty variable leaves the section');
  // A switch written as YAML true is on.
  assert.strictEqual(settings.fromFiles({ 'flow.yaml': 'runner_switch: true\n' }).values.runner_switch, 'on');
  assert.throws(() => settings.fromFiles({ 'flow.yaml': 'runner_budget_usd: lots\n' }), /expected a number like the default 50; remedy:/);
});

test('R8.a: settings shows each value and where it comes from: default, section, or variable', () => {
  const dir = seProject(['runner_switch: on', 'runner_budget_usd: 20']);
  const r = flow(['settings', '--dir', dir, '--json'], { env: Object.assign({}, process.env, { FLOW_RUNNER_BUDGET_USD: '7' }) });
  assert.strictEqual(r.status, 0, r.stderr);
  const by = Object.fromEntries(JSON.parse(r.stdout).settings.map((x) => [x.id, x]));
  assert.deepStrictEqual([by.runner_switch.value, by.runner_switch.source], ['on', 'se.yaml components.flow']);
  assert.deepStrictEqual([by.runner_budget_usd.value, by.runner_budget_usd.source], [7, 'variable FLOW_RUNNER_BUDGET_USD']);
  assert.deepStrictEqual([by.runner_effort.value, by.runner_effort.source], ['', 'default']);
  assert.ok(by.trace && by.agent_setup, 'the project\'s own settings are listed');
});

test('R2.a: the setting trace reaches check and new: a card that serves a facet the trace lacks is refused', () => {
  const dir = seProject(['trace: ch6/i2/trace65.json']);
  fs.mkdirSync(path.join(dir, 'ch6', 'i2'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'ch6', 'i2', 'trace65.json'), JSON.stringify({ facets: { Q5: 'Test: every stop carries all four' } }));
  const bad = path.join(dir, 'bad.md');
  fs.writeFileSync(bad, BODY.replace('serves: [Q5]', 'serves: [DEC-U81]'));
  const good = path.join(dir, 'good.md');
  fs.writeFileSync(good, BODY);
  let r = flow(['check', bad, '--state', 'wait-output'], { cwd: dir });
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, /serves DEC-U81/);
  assert.strictEqual(flow(['check', good, '--state', 'wait-output'], { cwd: dir }).status, 0);
  // new checks through the template's gaps, as push, the gate and the runner's hand-in do.
  r = flow(['new', 'work-item', bad, '--dry-run', '--repo', 'o/r'], { cwd: dir, env: Object.assign({}, process.env, { GH_TOKEN: 'x' }) });
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /serves DEC-U81/);
  // The runner's checkout: FLOW_PROJECT names it.
  template.useTrace(() => project.trace(undefined));
  const prev = process.env.FLOW_PROJECT;
  process.env.FLOW_PROJECT = dir;
  try {
    assert.ok(template.gaps(BODY.replace('serves: [Q5]', 'serves: [DEC-U81]'), 'wait-output').some((p) => p.includes('serves DEC-U81')));
  } finally {
    if (prev === undefined) delete process.env.FLOW_PROJECT; else process.env.FLOW_PROJECT = prev;
    template.useTrace(() => null);
  }
  // A trace the setting names that is not there is refused with the remedy.
  const none = seProject(['trace: gone.json']);
  r = flow(['check', good, '--state', 'wait-output'], { cwd: none });
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /the trace gone\.json .* cannot be read.*remedy:/);
  assert.throws(() => settings.fromFiles({ 'flow.yaml': 'trace: /etc/passwd\n' }), /expected a path inside the project/);
});

test('R7: agent_setup runs as sh <checkout>/<script> <checkout> before the agent; a failure releases the card', () => {
  const calls = [];
  const ctx = { settings: { agent_setup: 'tools/cloud-setup.sh' }, tree: '/w/tree', say: () => {} };
  assert.strictEqual(runner.agentSetup(ctx, (cmd, args, o) => { calls.push([cmd, args, o.cwd, 'GH_TOKEN' in o.env]); return { status: 0 }; }), null);
  assert.deepStrictEqual(calls, [['sh', ['/w/tree/tools/cloud-setup.sh', '/w/tree'], '/w', false]]);
  assert.strictEqual(runner.agentSetup({ settings: { agent_setup: '' } }, () => { throw new Error('ran'); }), null, 'unset: nothing runs');
  const why = runner.agentSetup(ctx, () => ({ status: 3 }));
  assert.match(why, /agent_setup tools\/cloud-setup.sh failed \(exit 3\); remedy:/);
  assert.deepStrictEqual(verdict({ ended: false, setup: why }, [], 100), { how: 'released', why });
});

test('R7: the work stage runs agent_setup first, and no agent runs when it fails', async () => {
  const work = tmp();
  fs.mkdirSync(path.join(work, 'out'), { recursive: true });
  fs.mkdirSync(path.join(work, 'in'), { recursive: true });
  fs.writeFileSync(path.join(work, 'claim.json'), JSON.stringify({ number: 1, model: 'm' }));
  const lines = [];
  const ctx = { work, tree: tmp(), settings: { agent_setup: 'setup.sh' }, say: (t) => lines.push(t), setupImpl: () => ({ status: 1 }) };
  const code = await runner.work(ctx, () => { throw new Error('the agent must not run'); });
  assert.strictEqual(code, 1);
  assert.match(JSON.parse(fs.readFileSync(path.join(work, 'out', 'result.json'), 'utf8')).setup, /setup\.sh failed/);
});

test('R9.a: every workflow job takes flow.html from se-flow\'s dev file and hands its event to it; no setting is in a file', () => {
  assert.strictEqual(workflows.DEV_URL, 'https://mb-89.github.io/se-flow/dev/');
  const texts = { runner: workflows.runner(), sweep: workflows.sweep(), gate: workflows.gate() };
  for (const [name, text] of Object.entries(texts)) {
    const fetches = text.split(`curl -fsSL --retry 3 -o "$FLOW" "${workflows.DEV_URL}"`).length - 1;
    assert.strictEqual(fetches, name === 'runner' ? 2 : 1, `${name}: each job fetches the file`);
    assert.match(text, /VARS: \$\{\{ toJSON\(vars\) \}\}/, `${name}: the variables come in whole`);
    assert.doesNotMatch(text, /FLOW_[A-Z_]+: \$\{\{ vars\./, `${name}: no setting has a line of its own`);
    assert.doesNotMatch(text, /--stage /, `${name}: the steps are the tool's`);
    assert.strictEqual(text.split('run: node "$FLOW" run --job').length - 1, name === 'runner' ? 2 : 1, `${name}: one call per job`);
  }
  assert.match(texts.runner, /FLOW_PROJECT: tree/);
});

test('R9.d: setup --write writes the workflows, the same for every project, and names the old workflows without deleting them', async () => {
  const dir = seProject(['trace: t.json']);
  fs.writeFileSync(path.join(dir, 't.json'), '{"facets":{}}');
  fs.mkdirSync(path.join(dir, '.github', 'workflows'), { recursive: true });
  for (const f of setup.OLD_WORKFLOWS) fs.writeFileSync(path.join(dir, '.github', 'workflows', f), 'old');
  const steps = await setup.walk({ root: dir, repo: 'o/r', gh: null, write: true });
  const old = steps.find((s) => s.id === 'old-workflows');
  assert.strictEqual(old.status, 'todo');
  for (const f of ['card-runner.yml', 'card-gate.yml', 'card-sweep.yml']) {
    assert.ok(old.says.some((l) => l.includes(f) && l.includes('must go')), f);
    assert.ok(fs.existsSync(path.join(dir, '.github', 'workflows', f)), f + ' is not deleted');
  }
  assert.strictEqual(fs.readFileSync(path.join(dir, '.github', 'workflows', 'flow-gate.yml'), 'utf8'), workflows.gate(), 'the same text for every project, whatever its settings');
  assert.ok(old.says.some((l) => l.includes('flow-doorbell.yml')), 'the retired doorbell workflow is named');
  assert.match(steps.find((s) => s.id === 'switch').says.join(' '), /runner_switch: on in the project's section/);
  // A setting that names a file the project lacks is named.
  const lacking = seProject(['agent_setup: tools/cloud-setup.sh']);
  const file = (await setup.walk({ root: lacking, repo: 'o/r', gh: null })).find((s) => s.id === 'file');
  assert.strictEqual(file.status, 'todo');
  assert.match(file.says.join(' '), /agent_setup names tools\/cloud-setup\.sh, which is not in the project/);
});

test('R9.d: setup names the relay and its doorbell: the session, the bound task, the variable and the secret; done when both are there', async () => {
  const bare = seProject([]);
  const gh = (vars, secrets) => ({ labels: async () => [], addLabel: async () => {}, variables: async () => vars.map((name) => ({ name })), secrets: async () => secrets.map((name) => ({ name })) });
  let relay = (await setup.walk({ root: bare, repo: 'o/r', gh: null })).find((s) => s.id === 'relay');
  assert.strictEqual(relay.status, 'unknown', 'without a token setup cannot read them');
  const said = relay.says.join(' ');
  for (const w of ['claude.ai/code/routines', 'as its source', 'titled relay o/r', 'node flow.html how relay', 'haiku', 'hourly', 'Bind a scheduled task of the same name to that session', '"+", then "API"', 'Generate token', 'repository variable FLOW_INTEGRATOR_FIRE_URL', 'FLOW_INTEGRATOR_FIRE_TOKEN']) assert.ok(said.includes(w), w);
  relay = (await setup.walk({ root: bare, repo: 'o/r', gh: gh(['FLOW_INTEGRATOR_FIRE_URL'], ['FLOW_INTEGRATOR_FIRE_TOKEN']) })).find((s) => s.id === 'relay');
  assert.strictEqual(relay.status, 'ok');
  relay = (await setup.walk({ root: bare, repo: 'o/r', gh: gh(['FLOW_INTEGRATOR_FIRE_URL'], []) })).find((s) => s.id === 'relay');
  assert.strictEqual(relay.status, 'todo');
  assert.match(relay.says[0], /^Missing: the secret FLOW_INTEGRATOR_FIRE_TOKEN\./);
  // A URL in the source is named: it belongs to the installation.
  const inSource = seProject(['integrator_fire_url: https://api.anthropic.com/v1/claude_code/routines/trig_01ABC/fire']);
  relay = (await setup.walk({ root: inSource, repo: 'o/r', gh: gh(['FLOW_INTEGRATOR_FIRE_URL'], ['FLOW_INTEGRATOR_FIRE_TOKEN']) })).find((s) => s.id === 'relay');
  assert.strictEqual(relay.status, 'todo');
  assert.match(relay.says[0], /move it to the repository variable FLOW_INTEGRATOR_FIRE_URL/);
});
