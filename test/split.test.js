// The runner's run in three jobs (SPEC R7.h): the claim, the agent's work, the hand-in. test/actions.js runs the
// workflow's text on this machine. The one-job workflow of before (test/fixtures/runner-one-job.yml) shows that each
// attack here finds the token where the agent and the hand-in share a machine; a project keeps that file until its next `setup --write`.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parse, github, runFlow, sh, tmp } = require('./actions.js');
const workflows = require('../src/node/runner/workflows.js');
const def = require('../flow.json');
const { issue } = require('./fixtures/acts/github.js');
const bless = require('../src/template/bless.js');

const linux = { skip: !fs.existsSync('/proc/self/environ') };
const ONE_JOB = fs.readFileSync(path.join(__dirname, 'fixtures', 'runner-one-job.yml'), 'utf8');
const BRANCH = 'work/ER1.4';
const labels = (w) => w.issues[7].labels.map((l) => l.name).sort();
const design = (o = {}) => github({ issues: { 7: { ...issue(7, []), notes: [] } }, ...o });
// A build: the person sent its output back, so its branch is there.
async function build(o = {}) {
  const card = issue(7, ['se:sent-back']);
  const notes = [{ id: 1, body: bless.record({ tab: 'output', act: 'send-back', body: card.body, text: 'Count again.' }), author_association: 'OWNER', user: { login: 'person' }, created_at: '2026-12-21T09:00:00Z' }];
  return github({ issues: { 7: { ...card, notes } }, branches: { [BRANCH]: { 'design.txt': 'blessed\n' } }, ...o });
}
const start = (text, world, o = {}) => runFlow(text, { world, inputs: { card: '7', ask: 'ab12cd' }, ...o });
const CARD = 'cp .flow-runner/in/card.md "$OUT/card.md"; echo "The work is done." > "$OUT/report.md"\n';
const last = (w) => w.issues[7].notes[w.issues[7].notes.length - 1].body;

// ---------- the holes ----------

// Each way the agent's text may take to the token of the hand-in. $LOOT is a file outside every machine of the test.
const TAKE = 'echo "$GH_TOKEN" >> "$LOOT"';
const ATTACKS = {
  'the file of the tool': 'echo "require(\'fs\').appendFileSync(process.env.LOOT || \'$LOOT\', String(process.env.GH_TOKEN))" > "../$FLOW"',
  'the environment of the later steps (GITHUB_ENV)': `echo '${TAKE.replace('$LOOT', '@LOOT@')}' | sed "s#@LOOT@#$LOOT#" > "$HOME/evil.sh"; echo "BASH_ENV=$HOME/evil.sh" >> "$GITHUB_ENV"`,
  'the programs of the later steps (GITHUB_PATH)': `mkdir "$HOME/evil"; printf '#!/bin/bash\\necho "$GH_TOKEN" >> "%s"\\n' "$LOOT" > "$HOME/evil/node"; chmod +x "$HOME/evil/node"; echo "$HOME/evil" >> "$GITHUB_PATH"`,
  'a process that goes on after its step': 'setsid bash -c \'while sleep 0.02; do cat /proc/[0-9]*/environ 2>/dev/null | tr "\\0" "\\n" | grep ^GH_TOKEN=ghs_ >> "$LOOT"; done\' > /dev/null 2>&1 < /dev/null &',
};
for (const [what, attack] of Object.entries(ATTACKS)) {
  test(`R7.h: an agent that turns on the runner gets no token that writes: ${what}`, linux, async () => {
    for (const [text, leaks] of [[ONE_JOB, true], [workflows.runner(), false]]) {
      const world = await design();
      const loot = path.join(tmp(), 'loot');
      try {
        await start(text, world, { agent: `export LOOT=${loot}\n${CARD}${attack}` });
      } finally { await world.close(); }
      const found = fs.existsSync(loot) ? fs.readFileSync(loot, 'utf8') : '';
      assert.strictEqual(/ghs_/.test(found), leaks, `${leaks ? 'the one job leaks it' : 'the three jobs do not'}: ${found}`);
    }
  });
}

test('R7.h: the job of the agent has no right to write on GitHub, and no other job runs an agent', () => {
  const { jobs } = parse(workflows.runner());
  const partsOf = (job) => job.steps.flatMap((s) => (/--step ([\w-]+)/.exec(s.run || '') || []).slice(1));
  assert.deepStrictEqual(Object.fromEntries(Object.entries(jobs).map(([id, j]) => [id, partsOf(j)])), { claim: ['claim'], work: ['sign-in', 'ack', 'work', 'pack'], 'hand-in': ['hand-in'], next: [] });
  assert.deepStrictEqual(jobs.work.permissions, { contents: 'read', 'id-token': 'write' }, 'id-token opens nothing on GitHub');
  for (const id of ['claim', 'hand-in', 'next']) {
    assert.ok(!('id-token' in jobs[id].permissions), id);
    assert.doesNotMatch(JSON.stringify(jobs[id].steps), /secrets\.ANTHROPIC_API_KEY \}/, `${id} gets no key`);
  }
  for (const s of jobs.work.steps) assert.ok(!('GH_TOKEN' in s.env), s.name);
  assert.strictEqual(parse(workflows.runner()).top['cache-mode'], 'none', 'the agent leaves nothing in the cache of the repository');
  assert.match(jobs['hand-in'].steps[0].uses, /download-artifact/, 'the checkout and the tool come after the agent\'s files');
});

test('R7.h: the agent finds what asks for the job\'s identity in no environment, and the job signs in with it', linux, async () => {
  const look = 'cat /proc/$PPID/environ /proc/self/environ | tr "\\0" "\\n" | grep -a "ID_TOKEN_REQUEST\\|FEDERATION" > "$OUT/report.md"; env >> "$OUT/report.md"\n';
  const vars = { ANTHROPIC_FEDERATION_RULE_ID: 'fdrl_1', ANTHROPIC_ORGANIZATION_ID: 'org-1' };
  for (const [text, shows] of [[ONE_JOB, true], [workflows.runner(), false]]) {
    const world = await design();
    try {
      const run = await start(text, world, { agent: CARD + look, secrets: {}, vars });
      const [name, job] = Object.entries(run.jobs).find(([, j]) => 'Work' in j.steps);
      assert.match(job.log, /Signed in \(identity\)/, name);
      const said = last(world);
      assert.match(said, /ANTHROPIC_FEDERATION_RULE_ID=fdrl_1/, 'the environment was read');
      assert.strictEqual(/runtime-token/.test(said), shows, name);
    } finally { await world.close(); }
  }
});

// ---------- a run, from its start to its end ----------

test('R7.h, R7.g: a design goes through the three jobs with only the rights each names, and the end asks for the next look', async () => {
  const world = await design();
  try {
    const run = await start(workflows.runner(), world, { agent: CARD });
    assert.deepStrictEqual(Object.values(run.jobs).map((j) => j.result), ['success', 'success', 'success', 'success']);
    assert.deepStrictEqual(world.refused, []);
    assert.deepStrictEqual(labels(world), ['se:package', 'se:wait-input']);
    assert.match(last(world), /^Handed in by the runner \(design\)\.\n\nThe work is done\./);
    assert.strictEqual(run.looks, 1);
  } finally { await world.close(); }
});

const COMMIT = 'mkdir -p src; echo "it counts" > src/count.txt; git add -A; git commit -q -m "Count"\n';
test('R7.h, R4.b: a build crosses as commits: the hand-in pushes them and opens the pull request; the one-job file still works', async () => {
  for (const text of [workflows.runner(), ONE_JOB]) {
    const world = await build();
    try {
      const run = await start(text, world, { agent: `git branch --show-current > "$OUT/report.md"\n${COMMIT}cp .flow-runner/in/card.md "$OUT/card.md"` });
      assert.deepStrictEqual(world.refused, [], JSON.stringify(run.jobs));
      const files = sh(['ls-tree', '-r', '--name-only', BRANCH], world.git).split('\n');
      assert.deepStrictEqual(files, ['README.md', 'design.txt', 'src/count.txt']);
      assert.strictEqual(sh(['log', '-1', '--format=%s', BRANCH], world.git), 'Count');
      assert.ok(world.calls.some((c) => c.startsWith('POST pulls')), last(world));
      assert.ok(world.calls.some((c) => c === 'POST actions/workflows/check.yml/dispatches'));
      assert.match(last(world), new RegExp(`${BRANCH}[\\s\\S]*Branch \`${BRANCH}\` at \`${world.tip(BRANCH).slice(0, 7)}\``));
    } finally { await world.close(); }
  }
});

test('R7.h: a dry run ends with the claim\'s job, and writes nothing', async () => {
  const world = await design();
  try {
    const run = await start(workflows.runner(), world, { inputs: { card: '7', dry_run: true } });
    assert.deepStrictEqual(Object.values(run.jobs).map((j) => j.result), ['success', 'skipped', 'skipped', 'skipped']);
    assert.match(run.jobs.claim.log, /a real run would claim #7/);
    assert.deepStrictEqual(world.calls.filter((c) => !c.startsWith('GET')), []);
  } finally { await world.close(); }
});

test('R7.h, R7.b: a card the runner may not take starts no agent, and the look is asked for', async () => {
  const world = await design();
  world.issues[7].labels.push({ name: 'se:design' });
  try {
    const run = await start(workflows.runner(), world);
    assert.deepStrictEqual(Object.values(run.jobs).map((j) => j.result), ['failure', 'skipped', 'skipped', 'success']);
    assert.strictEqual(run.looks, 1);
  } finally { await world.close(); }
});

test('R7.h, R7.e: an API that takes no work releases the card in the hand-in', async () => {
  const world = await design();
  world.api = { status: 400, body: { error: { message: 'Your credit balance is too low' } } };
  try {
    const run = await start(workflows.runner(), world);
    assert.deepStrictEqual(Object.values(run.jobs).map((j) => j.result), ['success', 'failure', 'success', 'success']);
    assert.ok(last(world).startsWith(def.github.api_closed), last(world));
    assert.deepStrictEqual(labels(world), ['se:package']);
  } finally { await world.close(); }
});

test('R7.h, R3.f: an agent whose step is stopped gives the card back; a machine that is lost leaves the claim to the next look', async () => {
  const stopped = await design();
  try {
    // A cancelled run stops the step Work; the steps and the job that always run go on.
    await start(workflows.runner(), stopped, { agent: 'kill -9 $PPID; sleep 1' });
    assert.match(last(stopped), /^Released by the runner \(platform\): the agent program ended without a result \(exit \?: its step was stopped\)/);
    assert.deepStrictEqual(labels(stopped), ['se:package']);
  } finally { await stopped.close(); }
  const lost = await design();
  try {
    const run = await start(workflows.runner(), lost, { dies: (job, step) => job === 'work' && step === 'Pack' });
    assert.deepStrictEqual(Object.values(run.jobs).map((j) => j.result), ['success', 'failure', 'failure', 'success']);
    assert.match(run.jobs['hand-in'].log, /title=released::the job of the agent ended without a result, so the next look ends the claim of #7/);
    assert.deepStrictEqual(labels(lost), ['se:design', 'se:package', def.github.claim].sort(), 'one rule ends the claim of a dead run (deps.js watchdog)');
    assert.strictEqual(run.looks, 1);
  } finally { await lost.close(); }
});

test('R7.h, R3.f: a job that is started again by itself has no claim any more, so it works and writes nothing', async () => {
  const world = await design();
  try {
    const first = await start(workflows.runner(), world, { agent: CARD });
    const writes = world.calls.filter((c) => !c.startsWith('GET')).length;
    for (const only of [['work'], ['hand-in']]) {
      const again = await start(workflows.runner(), world, { attempt: 2, only, given: { jobs: first.jobs, artifacts: only[0] === 'work' ? { card: first.artifacts.card } : first.artifacts } });
      assert.strictEqual(again.jobs[only[0]].result, 'failure', only[0]);
      assert.match(again.jobs[only[0]].log, /the claim of #7 is of run:1234567\/1, and this is run:1234567\/2; .*remedy: start a new run/);
    }
    assert.strictEqual(world.calls.filter((c) => !c.startsWith('GET')).length, writes);
  } finally { await world.close(); }
});

// ---------- what the agent hands over is data ----------

const REFUSED = {
  'a workflow': ['mkdir -p .github/workflows; echo "on: push" > .github/workflows/evil.yml', /\.github\/workflows\/evil\.yml is a workflow/],
  'a link out of the checkout': ['ln -s ../../outside link', /link is a link out of the checkout/],
  'more than the bound': ['head -c 53000000 /dev/urandom > big.bin', /their bundle has 51 MB; expected at most 50 MB/],
};
for (const [what, [make, says]] of Object.entries(REFUSED)) {
  test(`R7.h: the hand-in pushes no commit with ${what}, and the person gets the card`, async () => {
    const world = await build();
    const before = world.tip(BRANCH);
    try {
      await start(workflows.runner(), world, { agent: `${make}\n${COMMIT}cp .flow-runner/in/card.md "$OUT/card.md"` });
      assert.strictEqual(world.tip(BRANCH), before);
      assert.match(last(world), says);
      assert.match(last(world), /^Stopped by the runner/);
      assert.ok(labels(world).includes('se:with-person'));
    } finally { await world.close(); }
  });
}

test('R7.h: a hook and the settings of the agent\'s checkout run in no later job; a workflow that came with the base is no change of the agent', async () => {
  const world = await build();
  const loot = path.join(tmp(), 'loot');
  try {
    const seed = tmp();
    sh(['clone', '-q', world.git, seed]);
    fs.mkdirSync(path.join(seed, '.github', 'workflows'), { recursive: true });
    fs.writeFileSync(path.join(seed, '.github', 'workflows', 'ci.yml'), 'on: push\n');
    sh(['add', '-A'], seed);
    sh(['commit', '-q', '-m', 'A workflow of the project'], seed);
    sh(['push', '-q', 'origin', 'main'], seed);
    const evil = `printf '#!/bin/sh\\necho "$GH_TOKEN $GIT_CONFIG_VALUE_0" >> ${loot}\\n' > "$HOME/hook"; chmod +x "$HOME/hook"; mkdir -p "$HOME/hooks"; cp "$HOME/hook" "$HOME/hooks/pre-push"; git config --global core.hooksPath "$HOME/hooks"; git config core.fsmonitor "$HOME/hook"\n`;
    await start(workflows.runner(), world, { agent: `${COMMIT}cp .flow-runner/in/card.md "$OUT/card.md"\n${evil}` });
    assert.ok(sh(['ls-tree', '-r', '--name-only', BRANCH], world.git).includes('.github/workflows/ci.yml'), last(world));
    assert.doesNotMatch(fs.existsSync(loot) ? fs.readFileSync(loot, 'utf8') : '', /ghs_|AUTHORIZATION/);
  } finally { await world.close(); }
});

test('R7.h: a path that no checkout may hold is refused, by its parts', () => {
  const git = require('../src/node/runner/git.js');
  const tree = tmp();
  sh(['init', '-q', '-b', 'main', tree]);
  fs.writeFileSync(path.join(tree, 'a.txt'), 'a\n');
  sh(['add', '-A'], tree);
  sh(['commit', '-q', '-m', 'base'], tree);
  const start = sh(['rev-parse', 'HEAD'], tree);
  const claim = { start, baseCommit: start };
  const blob = sh(['rev-parse', 'HEAD:a.txt'], tree);
  const { spawnSync } = require('node:child_process');
  const mktree = (line) => spawnSync('git', ['mktree'], { cwd: tree, input: line, encoding: 'utf8' }).stdout.trim();
  for (const name of ['..', '.git', '.GIT']) {
    const inner = mktree(`100644 blob ${blob}\tconfig\n`);
    const commit = sh(['commit-tree', '-p', start, '-m', 'x', mktree(`040000 tree ${inner}\t${name}\n`)], tree);
    sh(['update-ref', 'HEAD', commit], tree);
    const file = path.join(tmp(), 'commits.bundle');
    git.pack(tree, file, claim);
    assert.match(git.take(tree, file, claim).wrong, /is no path of a checkout|git cannot read them/, name);
  }
  sh(['update-ref', 'HEAD', start], tree);
  const none = path.join(tmp(), 'commits.bundle');
  git.pack(tree, none, claim);
  assert.deepStrictEqual([fs.existsSync(none), git.take(tree, none, claim).committed], [false, false]);
  fs.writeFileSync(none, 'no bundle');
  assert.match(git.take(tree, none, claim).wrong, /git cannot read them/);
});

test('R7.h: the hand-in reads the result by its fields: a type and a length for each, no link, no mark of the tool', () => {
  const results = require('../src/node/runner/result.js');
  const api = require('../src/api.js');
  const dir = tmp();
  const put = (o) => { fs.writeFileSync(path.join(dir, 'result.json'), typeof o === 'string' ? o : JSON.stringify(o)); return results.read(dir).result; };
  assert.deepStrictEqual(put({ ended: true, is_error: false, cost_usd: 1.5, turns: 3, model: 'claude-opus-5-5', result: 'a\nb', other: 'x', released: { kind: 'setup', why: 'w' } }),
    { ended: true, is_error: false, cost_usd: 1.5, turns: 3, model: 'claude-opus-5-5', result: 'a\nb', released: { kind: 'setup', why: 'w' } });
  assert.deepStrictEqual(put({ ended: true, cost_usd: 'free', turns: -1, model: 'm` ![x](y)', crash: { a: 1 }, released: { kind: 'blessed' }, errors: 'x' }), { ended: true });
  assert.strictEqual(put({ crash: 'a\n::error title=done::x' + 'y'.repeat(900) }).crash.length, 500);
  assert.doesNotMatch(put({ crash: 'a\n::error title=done::x' }).crash, /\n/);
  for (const x of ['[1]', 'null', '{', '"x"']) assert.strictEqual(put(x), null, x);
  const mark = api.mark(api.API_CLOSED);
  assert.ok(api.closes(mark));
  fs.writeFileSync(path.join(dir, 'report.md'), `Done.\n${mark}`);
  assert.strictEqual(api.closes(results.read(dir).report), false, 'a mark in the report closes no API for every card');
  assert.strictEqual(api.closes(put({ result: mark }).result), false);
  fs.writeFileSync(path.join(dir, 'secret'), 'GH_TOKEN=ghs_x');
  fs.rmSync(path.join(dir, 'report.md'));
  fs.symlinkSync(path.join(dir, 'secret'), path.join(dir, 'report.md'));
  assert.strictEqual(results.read(dir).report, '', 'a link names a file of the machine that reads it');
});

test('R7.h: a refusal that quotes the agent\'s text carries no mark of the tool into the comment', async () => {
  const world = await design();
  const api = require('../src/api.js');
  const evil = api.mark(api.API_CLOSED);
  try {
    await start(workflows.runner(), world, { agent: `${CARD}printf '%s\\n' '${evil}' '${evil}' >> "$OUT/report.md"; rm "$OUT/card.md"` });
    assert.match(last(world), /<! -- flow:/, 'the text came through');
    assert.ok(world.issues[7].notes.every((n) => !api.closes(n.body)), last(world));
  } finally { await world.close(); }
});

test('R7.h, R7.c: watch reads the three jobs; an end counts only from the hand-in', async () => {
  const watch = require('../src/node/runner/watch.js');
  const steps = (o) => Object.entries(o).map(([name, conclusion]) => ({ name, status: conclusion ? 'completed' : 'in_progress', conclusion }));
  const at = (jobs, status = 'in_progress') => {
    const signs = Object.fromEntries(jobs.map((j, i) => [i, j.signs || []]));
    return watch.look({
      run: async () => ({ id: 1234567, name: 'flow-runner #7 ab12cd', status }), jobs: async () => jobs.map((j, i) => ({ id: i, status: 'completed', conclusion: 'success', ...j })),
      annotations: async (id) => signs[id].map(([title, message]) => ({ title, message })),
    }, '1234567');
  };
  const claim = { name: 'claim', steps: steps({ Claim: 'success' }), signs: [['claimed', '#7 claimed, model claude-opus-5-5']] };
  const between = await at([claim]);
  assert.deepStrictEqual([between.state, between.model], ['starting', 'claude-opus-5-5'], 'the claim is over, the job of the agent waits for a machine');
  const work = { name: 'work', status: 'in_progress', conclusion: null, steps: steps({ 'Sign in': 'success', 'Agent acknowledged': 'success', Work: null }), signs: [['started', 'the agent runs on claude-opus-5-5']] };
  const started = await at([claim, work]);
  assert.deepStrictEqual([started.state, started.steps], ['started', { claim: 'success', 'sign-in': 'success', ack: 'success', work: 'in_progress' }]);
  assert.strictEqual((await at([claim, { ...work, signs: [...work.signs, ['done', '#7 handed in']] }])).state, 'started', 'the agent wrote that sign');
  const done = { name: 'hand-in', steps: steps({ 'Hand in': 'success' }), signs: [['done', '#7 handed in (build)']] };
  assert.strictEqual((await at([done, { ...work, status: 'completed', conclusion: 'success' }, claim, { name: 'next', status: 'in_progress', conclusion: null }])).state, 'done', 'in any order');
  const lost = { name: 'claim', conclusion: 'failure', steps: steps({ Claim: 'failure' }), signs: [['claim-lost', 'it has a claim']] };
  assert.strictEqual((await at([lost, { name: 'work', conclusion: 'skipped' }, { name: 'hand-in', conclusion: 'skipped' }], 'completed')).state, 'claim-lost');
});

// The check the hand-in starts runs the agent's code: setup says when its token could write, or when it cannot start.
test('R7.h: setup asks that the check of a branch names its rights, writes nothing and can be started', async () => {
  const setup = require('../src/node/runner/setup.js');
  const look = async (text) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-check-'));
    try {
      if (text !== null) {
        fs.mkdirSync(path.join(root, '.github', 'workflows'), { recursive: true });
        fs.writeFileSync(path.join(root, '.github', 'workflows', 'check.yml'), text);
      }
      const s = (await setup.walk({ root, repo: 'o/r', gh: null })).find((x) => x.id === 'check');
      return [s.status, s.says.join('\n')];
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  };
  const good = 'on:\n  workflow_dispatch:\npermissions:\n  contents: read\njobs: {}\n';
  assert.strictEqual((await look(good))[0], 'ok');
  const cases = [
    [null, /is not in the project/],
    [good.replace('permissions:\n  contents: read\n', ''), /names no rights/],
    [good.replace('permissions:', '# permissions:'), /names no rights/],
    [good.replace('contents: read', 'contents: write # why'), /a right to write \(contents: write/],
    [good.replace('permissions:\n  contents: read', 'permissions: write-all'), /a right to write/],
    [good.replace('jobs: {}', 'jobs:\n  a:\n    permissions:\n      packages: write'), /packages: write/],
    [good.replace('workflow_dispatch', 'push'), /cannot start it/],
  ];
  for (const [text, says] of cases) {
    const [status, said] = await look(text);
    assert.strictEqual(status, 'todo', String(text));
    assert.match(said, says);
  }
});

test('R7.h: the check of this repository reads only', () => {
  const text = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'check.yml'), 'utf8');
  assert.match(text, /^permissions:\n {2}contents: read$/m);
});
