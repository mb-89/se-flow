// The project's section holds the runner's values and the project's own (SPEC R9.c, R7, R2.a, R9.d): the runner
// settings with a repository variable over them, the trace, the agent's setup script, the workflows that take
// flow.html from se-flow's dev file, and setup naming the old workflows.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const settings = require('../src/settings.js');
const project = require('../src/node/project.js');
const runnerSettings = require('../src/node/runner/settings.js');
const runner = require('../src/node/runner/run.js');
const workflows = require('../src/node/runner/workflows.js');
const setup = require('../src/node/runner/setup.js');
const template = require('../src/template/index.js');
const { tmp } = require('./tmp.js');

const root = path.join(__dirname, '..');
const FLOW = require('./built.js');
const BODY = fs.readFileSync(path.join(__dirname, 'fixtures', 'work-item.md'), 'utf8');
// A project with SE's se.yaml section.
function seProject(section) {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'se.yaml'), 'name: SE\ncomponents:\n  flow:\n    source: github:mb-89/se-flow\n    channel: dev\n' + section.map((l) => '    ' + l + '\n').join(''));
  return dir;
}
const flow = (args, opts = {}) => spawnSync(process.execPath, [FLOW, ...args], Object.assign({ encoding: 'utf8' }, opts));

test('R9.c: the project section holds the runner settings; a repository variable overrides it', () => {
  const dir = seProject(['runner_budget_usd: 20', 'runner_effort: high', 'runner_base: develop', 'runner_check: ci.yml', 'batch_model: claude-sonnet-5-5']);
  const s = project.load(dir);
  assert.deepStrictEqual([s.values.runner_budget_usd, s.values.runner_effort, s.values.runner_base, s.values.runner_check],
    [20, 'high', 'develop', 'ci.yml']);
  assert.strictEqual(s.source.runner_budget_usd, 'se.yaml components.flow');
  // The runner reads the section, and a variable over it.
  const r = runnerSettings.load({ FLOW_RUNNER_BUDGET_USD: '5' }, s.values);
  assert.deepStrictEqual([r.runner_budget_usd, r.runner_base, r.batch_model], [5, 'develop', 'claude-sonnet-5-5']);
  assert.strictEqual(runnerSettings.load({ FLOW_RUNNER_BASE: '' }, s.values).runner_base, 'develop', 'an empty variable leaves the section');
  assert.throws(() => settings.fromFiles({ 'flow.yaml': 'runner_budget_usd: lots\n' }), /expected a number like the default 50; remedy:/);
});

test('R8.a: settings shows each value and where it comes from: default, section, or variable', () => {
  const dir = seProject(['runner_base: develop', 'runner_budget_usd: 20']);
  const r = flow(['settings', '--dir', dir, '--json'], { env: Object.assign({}, process.env, { FLOW_RUNNER_BUDGET_USD: '7' }) });
  assert.strictEqual(r.status, 0, r.stderr);
  const by = Object.fromEntries(JSON.parse(r.stdout).settings.map((x) => [x.id, x]));
  assert.deepStrictEqual([by.runner_base.value, by.runner_base.source], ['develop', 'se.yaml components.flow']);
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
});

test('R7.c: the acknowledgement runs agent_setup first, and no agent runs when it fails: the card goes back (setup)', async () => {
  const work = tmp();
  fs.mkdirSync(path.join(work, 'out'), { recursive: true });
  fs.writeFileSync(path.join(work, 'claim.json'), JSON.stringify({ number: 1, model: 'm' }));
  const lines = [];
  const ctx = { work, tree: tmp(), settings: { agent_setup: 'setup.sh' }, say: (t) => lines.push(t), setupImpl: () => ({ status: 1 }), installImpl: () => '', ackImpl: () => { throw new Error('the agent must not run'); } };
  assert.strictEqual(await runner.steps.acknowledged(ctx), 'no');
  const stop = JSON.parse(fs.readFileSync(path.join(work, 'stop.json'), 'utf8'));
  assert.strictEqual(stop.kind, 'setup');
  assert.match(stop.why, /setup\.sh failed/);
  assert.strictEqual(ctx.state.state, 'released');
});

test('R9.a: every workflow job takes flow.html from se-flow, stops where it gets none, and hands its event to it; no setting is in a file', () => {
  assert.strictEqual(workflows.DEV_URL, 'https://mb-89.github.io/se-flow/dev/');
  const texts = { runner: workflows.runner(), sweep: workflows.sweep(), gate: workflows.gate(), merge: workflows.merge() };
  for (const [name, text] of Object.entries(texts)) {
    const fetches = text.split(`-o "$FLOW" ${workflows.DEV_URL} && grep -q 'id="flow-manifest"' "$FLOW" || {`).length - 1;
    assert.doesNotMatch(text, /FLOW_HTML_URL|\.flow\/flow\.html/, name);
    assert.strictEqual(text.split('ref: ${{ github.event.repository.default_branch }}').length, text.split('uses: actions/checkout@').length, `${name}: the default branch, whatever branch the run was started on`);
    assert.strictEqual(fetches, name === 'runner' ? 3 : 1, `${name}: each job fetches the file; the one that asks for the next look needs none`);
    assert.match(text, /VARS: \$\{\{ toJSON\(vars\) \}\}/, `${name}: the variables come in whole`);
    assert.doesNotMatch(text, /FLOW_[A-Z_]+: \$\{\{ vars\./, `${name}: no setting has a line of its own`);
    assert.doesNotMatch(text, /--stage /, `${name}: the steps are the tool's`);
    assert.strictEqual(text.split('node "$FLOW" run --job').length - 1, name === 'runner' ? workflows.RUNNER_STEPS.length : 1, `${name}: one call per step: the runner's parts, or the job`);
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
  assert.match(steps.find((s) => s.id === 'sessions').says.join(' '), /Then start a session in the Claude app/);
  // A setting that names a file the project lacks is named.
  const lacking = seProject(['agent_setup: tools/cloud-setup.sh']);
  const file = (await setup.walk({ root: lacking, repo: 'o/r', gh: null })).find((s) => s.id === 'file');
  assert.strictEqual(file.status, 'todo');
  assert.match(file.says.join(' '), /agent_setup names tools\/cloud-setup\.sh, which is not in the project/);
});

test('R9.d: setup checks the integrator\'s and the worker\'s agent files: one it did not write is named and stays; no relay, no doorbell', async () => {
  const dir = seProject([]);
  fs.mkdirSync(path.join(dir, '.claude', 'agents'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'agents', 'integrator.md'), 'You are the integrator. Integrate as you see fit.');
  fs.writeFileSync(path.join(dir, '.claude', 'agents', 'worker.md'), 'node .flow/flow.html how agent');
  const sessions = (await setup.walk({ root: dir, repo: 'o/r', gh: null })).find((s) => s.id === 'sessions');
  const said = sessions.says.join(' ');
  assert.strictEqual(sessions.status, 'todo');
  for (const n of ['integrator', 'worker']) assert.match(said, new RegExp(`agents/${n}\\.md is not setup's`));
  assert.match(said, /in Auto mode, and say: "I want to work on this project\."/);
  assert.ok(!/relay|API trigger|FLOW_INTEGRATOR_FIRE/.test(said), 'no relay and no doorbell');
});

test('R9.c: a setting the tool reads no more (runner_switch, ...) is left out, not refused, and setup names it for removal', async () => {
  const r = settings.fromFiles({ 'flow.yaml': 'runner_switch: "on"\nintegrator_fire_url: x\nrunner_base: develop\n' });
  assert.deepStrictEqual([r.values.runner_base, r.retired, 'runner_switch' in r.values], ['develop', ['runner_switch', 'integrator_fire_url'], false]);
  assert.throws(() => settings.fromFiles({ 'flow.yaml': 'runner_swich: on\n' }), /names the setting "runner_swich"; .*remedy:/, 'a misspelt one is still refused');
  const dir = seProject(['runner_switch: on']);
  const file = (await setup.walk({ root: dir, repo: 'o/r', gh: null })).find((s) => s.id === 'file');
  assert.strictEqual(file.status, 'todo');
  assert.match(file.says.join(' '), /names runner_switch, which the tool reads no more; remove them/);
});

test('R4.b: every text an agent gets names the base branch of the project, and none takes it for main', () => {
  const p = require('./project.js').project({ files: { 'flow.yaml': 'runner_base: flow-trial\n' } });
  const run = (...args) => { const r = p.flow(args); assert.strictEqual(r.status, 0, r.stderr); return r.stdout; };
  const { promptFor } = require('../src/node/runner/run.js');
  const def = require('../flow.json');
  const claim = { number: 1, title: 'T', phase: 'build', branch: 'work/X', base: 'flow-trial', runUrl: 'R', chapters: [] };
  const texts = {
    worker: run('template', '--worker'), runner: promptFor({ repo: 'o/r', flow: 'flow.html', claim, inputs: 'in', outputs: 'out' }), sweep: require('../src/node/runner/sweep.js').SYSTEM,
    ...Object.fromEntries(Object.keys(def.roles).map((r) => [`how ${r}`, run('how', r)])),
    ...Object.fromEntries(template.kinds().map((k) => [`template ${k}`, run('template', k)])),
    'flow.json': JSON.stringify(def),
  };
  for (const [name, t] of Object.entries(texts)) assert.doesNotMatch(t, /\b(?:from|into|to|of|on|in|with|merge|fetch|origin) [`"]?main\b|\bmain branch\b|origin\/main/i, name);
  assert.match(texts.worker, /Merge\s+`flow-trial`, the base branch \(runner_base\) into it first/);
  for (const n of ['how agent', 'runner']) assert.match(texts[n], /flow-trial/, n);
});

test('R3.h, R2.a: a server that lives long checks against the trace of now, and no queue reads the trace', () => {
  const dir = seProject(['trace: trace.json']);
  const file = path.join(dir, 'trace.json');
  const write = (facets) => fs.writeFileSync(file, JSON.stringify({ facets }));
  const card = { state: 'ready', labels: [], open: true, body: BODY.replace(/^serves:.*$/m, 'serves: [Q77]') };
  assert.match(card.body, /^serves: \[Q77\]$/m);
  write({ Q5: 'one' });
  template.useTrace(() => project.trace(dir));
  try {
    const { mk, world } = require('./helpers.js');
    const lacks = () => template.gaps(card.body, 'backlog').some((g) => /Q77/.test(g));
    assert.strictEqual(lacks(), true);
    const w = world([mk(1, [], { body: card.body })]);
    assert.ok(!require('../src/pull.js').order({ role: 'agent', ...w }).broken.some((x) => /Q77/.test(x.why)), 'the queue');
    write({ Q5: 'one', Q77: 'two' });
    assert.strictEqual(lacks(), false, 'the trace that somebody else merged since');
  } finally { template.useTrace(() => null); }
});

test('R9.d: setup asks GitHub for the default branch once, and writes runner_base where it is not main', async () => {
  const setup = require('../src/node/runner/setup.js');
  const look = async (files, { main = 'trunk', has = () => true, write = true } = {}) => {
    const root = tmp();
    for (const [f, t] of Object.entries(files)) fs.writeFileSync(path.join(root, f), t);
    const gh = { labels: async () => [], addLabel: async () => {}, variables: async () => [], secrets: async () => [], defaultBranch: async () => main, hasBranch: async (b) => has(b) };
    const s = (await setup.walk({ root, repo: 'o/r', gh, write })).find((x) => x.id === 'base');
    return { s, base: project.load(root).values.runner_base, text: (f) => fs.readFileSync(path.join(root, f), 'utf8') };
  };
  const none = await look({});
  assert.deepStrictEqual([none.s.status, none.base, none.text('flow.yaml')], ['wrote', 'trunk', 'runner_base: "trunk"\n']);
  assert.strictEqual((await look({ 'flow.yaml': '# ours\nmax_workers: 5' })).text('flow.yaml'), '# ours\nmax_workers: 5\nrunner_base: "trunk"\n');
  const se = await look({ 'se.yaml': 'name: SE\ncomponents:\n  flow: # the tool\n    # its settings\n    depth: 2\n  other:\n    depth: 9\n' });
  assert.deepStrictEqual([se.base, se.text('se.yaml')], ['trunk', 'name: SE\ncomponents:\n  flow: # the tool\n    # its settings\n    runner_base: "trunk"\n    depth: 2\n  other:\n    depth: 9\n']);
  const odd = await look({ 'se.yaml': 'components: {flow: {depth: 2}}\n' });
  assert.deepStrictEqual([odd.s.status, odd.base, odd.text('se.yaml')], ['todo', 'main', 'components: {flow: {depth: 2}}\n'], 'a file it cannot add to stays, and it says so');
  const dry = await look({}, { write: false });
  assert.deepStrictEqual([dry.s.status, dry.base], ['todo', 'main']);
  assert.match(dry.s.says[0], /setup --write writes "runner_base: trunk"/);
  const plain = await look({}, { main: 'main' });
  assert.deepStrictEqual([plain.s.status, plain.base], ['ok', 'main']);
  const wrong = await look({ 'flow.yaml': 'runner_base: gone\n' }, { has: () => false });
  assert.match(wrong.s.says[0], /runner_base names gone, and the repository has no such branch.*remedy: correct it in flow\.yaml/);
});

test('R9.c: a session above several checkouts runs the file of one: the file names its project', () => {
  const above = tmp();
  const at = (name) => path.join(above, name);
  for (const name of ['rig', 'pump']) {
    fs.mkdirSync(path.join(at(name), '.flow'), { recursive: true });
    fs.copyFileSync(FLOW, path.join(at(name), '.flow', 'flow.html'));
    fs.writeFileSync(path.join(at(name), 'flow.yaml'), `max_workers: ${name === 'rig' ? 7 : 6}\n`);
    spawnSync('git', ['init', '-q', at(name)]);
    spawnSync('git', ['-C', at(name), 'remote', 'add', 'origin', `https://github.com/acme/${name}.git`]);
  }
  const env = { ...process.env, GITHUB_REPOSITORY: '', GITHUB_ACTIONS: '', FLOW_PROJECT: '', FLOW_FIXTURE: path.join(__dirname, 'fixtures', 'se-shaped.json') };
  const run = (cwd, ...args) => spawnSync(process.execPath, args, { cwd, encoding: 'utf8', env });
  const workers = (cwd, file, extra = []) => JSON.parse(run(cwd, file, 'settings', '--json', ...extra).stdout);
  const value = (x) => JSON.stringify(x).match(/"max_workers"[^}]*?(\d+)/)[1];
  assert.strictEqual(value(workers(above, 'rig/.flow/flow.html')), '7');
  assert.strictEqual(value(workers(above, 'pump/.flow/flow.html')), '6');
  assert.strictEqual(value(workers(at('pump'), '../rig/.flow/flow.html')), '6', 'inside a checkout the folder decides');
  const how = run(above, 'rig/.flow/flow.html', 'how', 'dispatcher');
  assert.strictEqual(how.stderr, '');
  for (const re of [/integrator acme\/rig/, /the command that stands below/, /mcp__flow__waiting: node rig\/\.flow\/flow\.html waiting --now --json/, /mcp__flow__new: node rig\/\.flow\/flow\.html new /, /dev\/#repos=acme\/rig/]) assert.match(how.stdout, re);
  const looked = JSON.parse(run(above, 'rig/.flow/flow.html', 'waiting', '--json', '--repo', 'mb-89/SE').stdout);
  assert.ok(looked.waiting > 0 && looked.first.length === Math.min(3, looked.waiting));
  assert.deepStrictEqual(looked.first[0], { ref: looked.next.card.ref, title: looked.next.card.title });
});

test('R9.c: a repository variable sets each setting of the flow, the brake `by_rule` too, and the list of settings says what holds', () => {
  const { load, envName } = require('../src/node/runner/settings.js');
  for (const s of require('../flow.json').settings.filter((x) => x.id !== 'order')) {
    const say = typeof s.value === 'number' ? s.value + 1 : 'other';
    assert.strictEqual(load({ [envName(s.id)]: String(say) }, { [s.id]: s.value })[s.id], say, s.id);
    assert.strictEqual(load({ [envName(s.id)]: ' ' })[s.id], s.value, `${s.id}: an empty variable leaves it`);
  }
  assert.strictEqual(load({ FLOW_BY_RULE: 'off' }).by_rule, 'off');
});
