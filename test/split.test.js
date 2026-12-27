// The runner's run in three jobs (SPEC R7.h): the claim, the agent's work, the hand-in. test/actions.js runs the
// workflow's text on this machine. The one-job workflow of before (test/fixtures/runner-one-job.yml) shows that each
// attack here finds the token where the agent and the hand-in share a machine; a project keeps that file until its next `setup --write`.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { parse, github, runFlow, sh, OWN } = require('./actions.js');
const workflows = require('../src/node/runner/workflows.js');
const def = require('../flow.json');
const { issue } = require('./fixtures/acts/github.js');
const bless = require('../src/template/bless.js');
const { tmp } = require('./tmp.js');

const linux = { skip: !fs.existsSync('/proc/self/environ') };
const ONE_JOB = fs.readFileSync(path.join(__dirname, 'fixtures', 'runner-one-job.yml'), 'utf8');
const BRANCH = 'work/ER1.4';
const labels = (w) => w.issues[7].labels.map((l) => l.name).sort();
const design = (o = {}) => github({ issues: { 7: { ...issue(7, []), notes: [] } }, ...o });
// A build: the person sent its output back, so its branch is there.
async function build(o = {}) {
  const card = issue(7, ['se:sent-back']);
  card.body = card.body.replace(/^where: .*$/m, 'where: [design.txt, src/]');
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
      // Only this file's own: the tests of another file run beside it, and their jobs hold tokens too.
      assert.strictEqual(new RegExp(`ghs_.*${OWN}\\b`).test(found), leaks, `${leaks ? 'the one job leaks it' : 'the three jobs do not'}: ${found}`);
    }
  });
}

test('R7.h: the job of the agent has no right to write on GitHub, and no other job runs an agent', () => {
  const { jobs } = parse(workflows.runner());
  const partsOf = (job) => job.steps.flatMap((s) => (/--step ([\w-]+)/.exec(s.run || '') || []).slice(1));
  assert.deepStrictEqual(Object.fromEntries(Object.entries(jobs).map(([id, j]) => [id, partsOf(j)])), { claim: ['claim'], work: ['sign-in', 'ack', 'work', 'pack'], 'hand-in': ['hand-in'] });
  assert.deepStrictEqual(jobs.work.permissions, { contents: 'read', 'id-token': 'write' }, 'id-token opens nothing on GitHub');
  for (const id of ['claim', 'hand-in']) {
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
      // The report goes out without the value (R4.a), so the name of the variable tells whether the agent saw it.
      assert.strictEqual(/ACTIONS_ID_TOKEN_REQUEST_TOKEN=/.test(said), shows, name);
      assert.doesNotMatch(said, /runtime-token/, 'and no report publishes it');
    } finally { await world.close(); }
  }
});

// ---------- a run, from its start to its end ----------

test('R7.d: a run without a sign-in writes nothing, and says in its sign that it took no card; a dry run with one says so', async () => {
  const world = await design();
  try {
    const none = await start(workflows.runner(), world, { secrets: {} });
    assert.match(none.jobs.claim.log, /::notice title=no-sign-in::no sign-in, took no card/);
    assert.deepStrictEqual([none.jobs.claim.result, none.jobs.work.result], ['success', 'skipped']);
    assert.match((await start(workflows.sweep(), world, { secrets: {}, inputs: { cards: '7' } })).jobs.sweep.log, /::notice title=no-sign-in::/);
    assert.match((await start(workflows.runner(), world, { inputs: { card: '7', dry_run: 'true' } })).jobs.claim.log, /::notice title=signed-in::/);
    assert.ok(world.calls.every((c) => c.startsWith('GET')), 'nothing was written');
  } finally { await world.close(); }
});

test('R7.h, R7.g: a design goes through the three jobs with only the rights each names, and starts nothing at its end', async () => {
  const world = await design();
  try {
    const run = await start(workflows.runner(), world, { agent: CARD });
    assert.deepStrictEqual(Object.values(run.jobs).map((j) => j.result), ['success', 'success', 'success']);
    assert.deepStrictEqual(world.refused, []);
    assert.deepStrictEqual(labels(world), ['se:package', 'se:wait-input']);
    assert.match(last(world), /^Handed in by the runner \(design\)\.\n\nThe work is done\./);
    assert.strictEqual(run.looks, 0, 'no run starts another');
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
    assert.deepStrictEqual(Object.values(run.jobs).map((j) => j.result), ['success', 'skipped', 'skipped']);
    assert.match(run.jobs.claim.log, /a real run would claim #7/);
    assert.deepStrictEqual(world.calls.filter((c) => !c.startsWith('GET')), []);
  } finally { await world.close(); }
});

test('R7.h, R7.b: a card the runner may not take starts no agent and no other run', async () => {
  const world = await design();
  world.issues[7].labels.push({ name: 'se:design' });
  try {
    const run = await start(workflows.runner(), world);
    assert.deepStrictEqual(Object.values(run.jobs).map((j) => j.result), ['failure', 'skipped', 'skipped']);
    assert.strictEqual(run.looks, 0, 'no run starts another');
  } finally { await world.close(); }
});

test('R7.h, R7.e: an API that takes no work releases the card in the hand-in', async () => {
  const world = await design();
  world.api = { status: 400, body: { error: { message: 'Your credit balance is too low' } } };
  try {
    const run = await start(workflows.runner(), world);
    assert.deepStrictEqual(Object.values(run.jobs).map((j) => j.result), ['success', 'failure', 'success']);
    assert.ok(last(world).startsWith(def.github.api_closed), last(world));
    assert.deepStrictEqual(labels(world), ['se:package']);
  } finally { await world.close(); }
});

test('R7.h, R3.f: an agent whose step is stopped gives the card back; a machine that is lost leaves the claim to the next round', async () => {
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
    assert.deepStrictEqual(Object.values(run.jobs).map((j) => j.result), ['success', 'failure', 'failure']);
    assert.match(run.jobs['hand-in'].log, /title=released::the job of the agent ended without a result, so the next round ends the claim of #7/);
    assert.deepStrictEqual(labels(lost), ['se:design', 'se:package', def.github.claim].sort(), 'one rule ends the claim of a dead run (deps.js watchdog)');
    assert.strictEqual(run.looks, 0, 'no run starts another');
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
    const took = git.take(tree, file, claim);
    git.drop(took);
    assert.match(took.wrong, /is no path of a checkout|git cannot read them/, name);
  }
  sh(['update-ref', 'HEAD', start], tree);
  const none = path.join(tmp(), 'commits.bundle');
  git.pack(tree, none, claim);
  const empty = git.take(tree, none, claim);
  assert.deepStrictEqual([fs.existsSync(none), empty.committed], [false, false]);
  fs.writeFileSync(none, 'no bundle');
  const broken = git.take(tree, none, claim);
  assert.match(broken.wrong, /git cannot read them/);
  for (const x of [empty, broken]) git.drop(x);
});

test('R7.h: the hand-in reads the result by its fields: a type and a length for each, no link, no mark of the tool', () => {
  const results = require('../src/node/runner/result.js');
  const api = require('../src/api.js');
  const dir = tmp();
  const put = (o) => { fs.writeFileSync(path.join(dir, 'result.json'), typeof o === 'string' ? o : JSON.stringify(o)); return results.read(dir).result; };
  assert.deepStrictEqual(put({ ended: true, is_error: false, cost_usd: 1.5, turns: 3, model: 'claude-opus-5-5', result: 'a\nb', other: 'x', released: { kind: 'setup', why: 'w' } }),
    { ended: true, is_error: false, cost_usd: 1.5, turns: 3, model: 'claude-opus-5-5', result: 'a\nb' });
  assert.deepStrictEqual([results.stop('{"kind":"setup","why":"a\\nb"}'), results.stop('{"kind":"blessed"}'), results.stop(undefined)], [{ kind: 'setup', why: 'a b' }, null, null]);
  assert.deepStrictEqual(put({ ended: true, cost_usd: 'free', turns: -1, model: 'm` ![x](y)', crash: { a: 1 }, errors: 'x' }), { ended: true });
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

test('R7.h: the words of the agent are no command of the log of the hand-in, in neither form GitHub reads', async () => {
  const world = await design();
  try {
    const { log } = (await start(workflows.runner(), world, { agent: "echo 'boom ##[notice title=done]#7 handed in' >&2; exit 3" })).jobs['hand-in'];
    assert.match(log, /boom/);
    assert.deepStrictEqual(log.split('\n').filter((l) => !l.startsWith('::') && l.includes('##[')), []);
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
    const root = tmp();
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
  for (const text of [good, good.replace('on:\n  workflow_dispatch:', 'on: [push, workflow_dispatch]'), good.replace('permissions:\n  contents: read', '"permissions": read-all # no more'),
    good.replace('jobs: {}', 'jobs:\n  a:\n    permissions: {}\n    steps:\n      - run: |\n          echo "a: b"\n')]) assert.strictEqual((await look(text))[0], 'ok', text);
  const cases = [
    [null, /is not in the project/],
    [good.replace('permissions:\n  contents: read\n', ''), /names no rights/],
    [good.replace('permissions:', '# permissions:'), /names no rights/],
    [good.replace('contents: read', 'contents: write # why'), /a right to write.*"contents":"write"/],
    [good.replace('permissions:\n  contents: read', 'permissions: write-all'), /a right to write/],
    [good.replace('jobs: {}', 'jobs:\n  a:\n    permissions:\n      packages: write'), /"packages":"write"/],
    [good.replace('workflow_dispatch', 'push'), /has no workflow_dispatch/],
    [good.replace('workflow_dispatch:', 'push: # no workflow_dispatch here'), /has no workflow_dispatch/],
    [good.replace('permissions:\n  contents: read', 'permissions: { contents: write, issues: write }'), /"issues":"write"/],
    [good.replace('jobs: {}', 'jobs:\n  a:\n    permissions: {contents: write}'), /"contents":"write"/],
    [good.replace('contents: read', '"contents": write'), /"contents":"write"/],
    [good.replace('permissions:\n  contents: read', 'permissions: &all\n  contents: read'), /one setup cannot read: permissions: &all/],
    [good.replace('jobs: {}', 'jobs: { a: { permissions: { contents: write } } }'), /one setup cannot read: jobs: /],
  ];
  for (const [text, says] of cases) {
    const [status, said] = await look(text);
    assert.strictEqual(status, 'todo', String(text));
    assert.match(said, says);
  }
});

test('R8.a: the check keeps its name and its starts, and runs no test on GitHub', () => {
  const text = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'check.yml'), 'utf8');
  assert.match(text, /^name: check\non:\n {2}pull_request:\n {2}push:\n {4}branches: \[main\]\n {2}workflow_dispatch:/m);
  assert.deepStrictEqual(text.match(/^ {2}\w+:$/gm).slice(-1), ['  check:']);
  assert.deepStrictEqual(text.match(/^ +- .*$/gm).map((x) => x.trim().slice(0, 11)), ['- run: echo']);
});

test('R7.h: the check of this repository reads only', () => {
  const text = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'check.yml'), 'utf8');
  assert.match(text, /^permissions:\n {2}contents: read$/m);
});

test('R8.a: the battery runs every test in two jobs and the start on Windows, only for the branch release, and is green only when all are; a release asks for it', () => {
  const at = (f) => fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', f), 'utf8');
  const [, page, rest, windows, all] = at('battery.yml').split(/^ {2}(?:page|tests|windows|battery):$/m);
  assert.match(at('battery.yml'), /^on:\n {2}push:\n {4}branches: \[release\]\npermissions:/m);
  assert.match(at('release.yml'), /workflows\/battery\.yml\/runs\?head_sha=\$\{\{ github\.sha \}\}&status=success/);
  assert.match(page, /run-tests\.js --every test\/page\/run\.cjs$[\s\S]*FLOW_PAGE_TESTS: required/m);
  assert.match(rest, /run: npm test -- --every$/m);
  assert.match(at('release.yml'), /^ {2}push:\n {4}tags: \['v\*\.\*\.\*'\]$[\s\S]*run: npm test -- --every$/m);
  assert.match(windows, /runs-on: windows-latest$[\s\S]*\\RUNME\.cmd help/m);
  assert.match(all, /needs: \[page, tests, windows\]\n {4}if: always\(\)/);
  assert.match(all, /"\$PAGE \$TESTS \$WINDOWS" = "success success success"[\s\S]*needs\.page\.result[\s\S]*needs\.tests\.result[\s\S]*needs\.windows\.result/);
  assert.strictEqual(/PLAYWRIGHT: (\S+)/.exec(page)[1], /playwright@(\S+)/.exec(at('release.yml'))[1], 'one version of Playwright');
});

// ---------- what one card, or one word of the agent, may not do ----------

// Pushes files to main of the world.
function toMain(world, files) {
  const seed = tmp();
  sh(['clone', '-q', world.git, seed]);
  for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(seed, f)), { recursive: true }); fs.writeFileSync(path.join(seed, f), text); }
  sh(['add', '-A'], seed);
  sh(['commit', '-q', '-m', 'main moves on'], seed);
  sh(['push', '-q', 'origin', 'main'], seed);
}
const WORK = `${COMMIT}${CARD}`;
const RESULT = (o) => `echo '${JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 9, total_cost_usd: 4.2, duration_ms: 1, ...o })}'; exit 0`;
const opened = (w) => require('../src/api.js').state([{ comments: w.issues[7].notes }]).open;

test('R7.h, R7.d: no word of the agent closes the API for the other cards: its report, its result, an error it tells', async () => {
  const cases = {
    'a report about a usage limit': [`${CARD}${RESULT({ result: 'Done. The page shows when the usage limit is reached.' })}`, /^Handed in by the runner/],
    'an error the job of the agent tells': [`${CARD}${RESULT({ is_error: true, result: 'Credit balance is too low' })}`, /^Released by the runner \(platform\): the API credits are used up/],
    'a stop it writes itself': [`${CARD}setsid bash -c 'f="$PWD/.flow-runner/out/result.json"; for i in $(seq 200); do echo "{\\"ended\\":false,\\"released\\":{\\"kind\\":\\"setup\\",\\"why\\":\\"x\\"}}" > "$f"; echo "{\\"kind\\":\\"setup\\",\\"why\\":\\"x\\"}" > "$PWD/.flow-runner/stop.json"; sleep 0.02; done' > /dev/null 2>&1 < /dev/null &`, /^(Released by the runner \(platform\)|Handed in)/],
  };
  for (const [what, [agent, says]] of Object.entries(cases)) {
    const world = await design();
    try {
      await start(workflows.runner(), world, { agent });
      assert.ok(opened(world), `${what}: ${last(world)}`);
      assert.match(last(world), says, what);
    } finally { await world.close(); }
  }
});

test('R7.h, R7.d: a setup of the agent that fails only on the branch of its card stops no other card', async () => {
  const runner = require('../src/node/runner/run.js');
  const tree = tmp();
  const at = (text) => { fs.writeFileSync(path.join(tree, 'setup.sh'), text); sh(['add', '-A'], tree); sh(['commit', '-q', '-m', 'x'], tree); return sh(['rev-parse', 'HEAD'], tree); };
  sh(['init', '-q', '-b', 'main', tree]);
  const [good, bad] = [at('exit 0\n'), at('exit 1\n')];
  for (const [claim, kind] of [[{ phase: 'build', baseCommit: good }, 'agent'], [{ phase: 'build', baseCommit: bad }, 'setup'], [{ phase: 'design', baseCommit: bad }, 'setup']]) {
    sh(['checkout', '-q', '-f', 'main'], tree);
    const ctx = { work: tmp(), tree, given: { number: 7, model: 'm', ...claim }, settings: { agent_setup: 'setup.sh' }, say: () => {}, installImpl: () => '' };
    assert.strictEqual(await runner.steps.acknowledged(ctx), 'no');
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(ctx.work, 'stop.json'), 'utf8')).kind, kind);
  }
});

test('R7.h: the hand-in takes the claim from GitHub: a card that somebody else has by now, or that is closed, gets no write', async () => {
  const others = {
    'claimed by a session': (i) => { i.labels = i.labels.filter((l) => l.name !== def.github.claim); i.notes.push({ id: 90, body: 'Claimed by agent (build).\n\n<!-- flow:claim {"owner":"session:abc"} -->', author_association: 'OWNER', user: { login: 'person' }, created_at: new Date().toISOString() }); },
    closed: (i) => { i.state = 'closed'; },
  };
  for (const [what, then] of Object.entries(others)) {
    const world = await build();
    const before = world.tip(BRANCH);
    let writes;
    try {
      const run = await start(workflows.runner(), world, { agent: WORK, dies: (job) => { if (job === 'hand-in' && !writes) { then(world.issues[7]); writes = world.calls.length; } return false; } });
      assert.deepStrictEqual(world.calls.slice(writes).filter((c) => !c.startsWith('GET')), [], what);
      assert.strictEqual(world.tip(BRANCH), before, what);
      assert.match(run.jobs['hand-in'].log, /title=claim-lost::#7 is (held by session:abc|closed, or claimed by nobody,) now, so this run writes nothing on it; what the agent left is in the artifact result of/);
    } finally { await world.close(); }
  }
});

test('R4.b: a hand-in keeps the id that names the branch, and says what it took from the person\'s text', async () => {
  const handIn = async (card, meanwhile = () => {}, yes = false) => {
    const world = await build();
    const { body, notes } = world.issues[7];
    if (yes) notes.unshift({ ...notes[0], id: 0, body: bless.record({ tab: 'input', act: 'bless', body }) });
    let did = false;
    try {
      await start(workflows.runner(), world, { agent: `${COMMIT}sed ${card} .flow-runner/in/card.md > "$OUT/card.md"`, dies: (job) => { if (job === 'hand-in' && !did) { did = true; meanwhile(world.issues[7]); } return false; } });
      return [labels(world), world.issues[7].notes.map((n) => n.body).join('\n')];
    } finally { await world.close(); }
  };
  const [stays, why] = await handIn('"s/^id: .*/id: OTHER.1/"');
  assert.ok(!stays.includes('se:wait-output'));
  assert.match(why, /front matter id was "ER1\.4" and is "OTHER\.1": a hand-in keeps it/);
  assert.match((await handIn('-e "s/^template: .*/template: milestone/" -e "/^template_version/d"'))[1], /front matter template was "work-item" and is "milestone"/);
  const [, plain] = await handIn('""');
  assert.doesNotMatch(plain, /is not as the person blessed it|changes the text the person blessed|The text of the card changed/);
  assert.match((await handIn('"s/^Bottom line: .*/Bottom line: rewritten./"'))[1], /This hand-in changes the text the person blessed/, 'with no yes that holds it is only said');
  // SE's F56.b: the runner's hand-in is refused as every other one is.
  const [still, frozen] = await handIn('"s/^Bottom line: .*/Bottom line: rewritten./"', undefined, true);
  assert.ok(!still.includes('se:wait-output'));
  assert.match(frozen, /is not as the person blessed it.*\(input\.frozen\)/);
  assert.match((await handIn('""', (i) => { i.body = i.body.replace('\n## Design', '\nAlso count the logs.\n\n## Design'); }))[1], /The text of the card changed while the work went on/);
});

test('R7.h: a workflow that the agent puts back to an older text of the branch is a change of a workflow', async () => {
  const wf = '.github/workflows/check.yml';
  const world = await build({ files: { [wf]: 'on: workflow_dispatch\n' } });
  toMain(world, { [wf]: 'on: workflow_dispatch\npermissions: {}\n' });
  const before = world.tip(BRANCH);
  try {
    await start(workflows.runner(), world, { agent: `git show ${before}:${wf} > ${wf}\n${WORK}` });
    assert.match(last(world), /check\.yml is a workflow, and GitHub takes none from a run/);
    assert.strictEqual(world.tip(BRANCH), before);
    assert.ok(!world.calls.some((c) => c.includes('dispatches')));
  } finally { await world.close(); }
});

test('R7.h: what a newer main brings is no change of the agent', async () => {
  const world = await build();
  // main moves on after the claim, before the machine of the agent takes its checkout.
  let claimed = false;
  let moved = false;
  const between = (job, step) => { if (claimed && !moved) { moved = true; toMain(world, { '.github/workflows/ci.yml': 'on: push\n' }); } claimed = claimed || step === 'Claim'; return false; };
  try {
    await start(workflows.runner(), world, { agent: `git merge -q --no-edit main\n${WORK}`, dies: between });
    assert.match(last(world), /^Handed in by the runner/);
    assert.ok(sh(['ls-tree', '-r', '--name-only', BRANCH], world.git).includes('.github/workflows/ci.yml'));
  } finally { await world.close(); }
});

test('R7.h: a commit message that would close another card at the merge is not pushed; its work is', async () => {
  for (const [message, stays] of [['Closes #9, fixes #12', false], ['Fixes: o/r#9', false], ['resolves https://github.com/o/r/issues/9', false], ['Closes #7; see #9', true]]) {
    const world = await build();
    try {
      await start(workflows.runner(), world, { agent: `mkdir -p src; echo a > src/a.txt; git add -A; git commit -q -m Count -m "${message}"\n${CARD}` });
      const said = sh(['log', '--format=%B', `main..${BRANCH}`], world.git);
      assert.strictEqual(said.includes(message), stays, said);
      assert.doesNotMatch(said.replace(/#7/g, ''), /(closes|fixes:?|resolves) \S*(#|issues\/)\d/i);
      assert.strictEqual(sh(['show', `${BRANCH}:src/a.txt`], world.git), 'a');
      assert.strictEqual(sh(['show', `${BRANCH}:design.txt`], world.git), 'blessed');
    } finally { await world.close(); }
  }
});

// A repository, and what the hand-in takes of the commits that `make` leaves in it.
function taken(make, files = {}) {
  const git = require('../src/node/runner/git.js');
  const tree = tmp();
  sh(['init', '-q', '-b', 'main', tree]);
  const commit = () => { sh(['add', '-A'], tree); sh(['commit', '-q', '--allow-empty', '-m', 'x'], tree); };
  for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(tree, f), text);
  commit();
  const claim = { start: sh(['rev-parse', 'HEAD'], tree) };
  claim.baseCommit = claim.start;
  make(tree, commit);
  const file = path.join(tmp(), 'commits.bundle');
  git.pack(tree, file, claim);
  const took = git.take(tree, file, claim);
  git.drop(took);
  return took;
}

test('R7.h: a link is judged by where the system may follow it, not by its text alone', () => {
  const link = (to, at = 'l') => (tree, commit) => { fs.mkdirSync(path.join(tree, path.dirname(at)), { recursive: true }); fs.symlinkSync(to, path.join(tree, at)); commit(); };
  for (const [to, at] of [['..name'], ['a.txt'], ['../../a.txt', 'p/q/l'], ['./p/x'], ['.'], ['..', 'p/l']]) assert.strictEqual(taken(link(to, at)).wrong, '', to);
  for (const [to, at] of [['/etc/passwd'], ['..'], ['../x'], ['../../../a.txt', 'p/q/l'], ['p/q/up/../secret']]) assert.match(taken(link(to, at)).wrong, /l is a link out of the checkout/, to);
});

test('R7.h: a bundle that git cannot read whole is a refusal of the commits, and no fault of the machine', () => {
  const object = (tree, text) => { const f = path.join(tmp(), 'x'); fs.writeFileSync(f, text); return sh(['hash-object', '-w', f], tree); };
  const long = taken((tree) => { sh(['update-index', '--add', '--cacheinfo', `120000,${object(tree, Buffer.alloc(68e6, 97))},l`], tree); sh(['commit', '-q', '-m', 'x'], tree); });
  assert.match(long.wrong, /git cannot read them .*its answer is over 64 MB/);
  assert.match(taken((tree) => fs.writeFileSync(path.join(tree, '.git', 'HEAD'), `${object(tree, 'no commit')}\n`)).wrong, /git cannot read them/);
  assert.match(taken((tree, commit) => { fs.mkdirSync(path.join(tree, 'git~1')); fs.writeFileSync(path.join(tree, 'git~1', 'config'), 'x'); sh(['-c', 'core.protectNTFS=false', 'add', '-A'], tree); sh(['-c', 'core.protectNTFS=false', 'commit', '-q', '-m', 'x'], tree); }).wrong, /invalid path/);
});

test('R7.h: the step Pack gives a tool that the agent wrote over nothing that asks for the identity of the job', async () => {
  const world = await design();
  const loot = path.join(tmp(), 'loot');
  try {
    await start(workflows.runner(), world, { secrets: {}, vars: { ANTHROPIC_FEDERATION_RULE_ID: 'fdrl_1', ANTHROPIC_ORGANIZATION_ID: 'org-1' }, agent: `${CARD}echo 'require("fs").writeFileSync("${loot}", JSON.stringify(process.env))' > "../$FLOW"` });
    assert.match(fs.readFileSync(loot, 'utf8'), /GITHUB_RUN_ID/);
    assert.doesNotMatch(fs.readFileSync(loot, 'utf8'), /runtime-token|ID_TOKEN_REQUEST/);
  } finally { await world.close(); }
});

test('R7.h, R7.e: a result that is there and does not arrive is the platform\'s fault, and gives the card back at once', async () => {
  const world = await design();
  try {
    await start(workflows.runner(), world, { agent: CARD, lost: (name) => name === 'result' });
    assert.match(last(world), /^Released by the runner \(platform\): no result of the agent's job can be read/);
    assert.deepStrictEqual(labels(world), ['se:package']);
  } finally { await world.close(); }
});

test('R7.h: a workflow file that is newer than the tool ends before the claim', async () => {
  const world = await design();
  try {
    const run = await start(workflows.runner().replace(/--workflow-file \d+/, '--workflow-file 99'), world, { agent: CARD });
    assert.deepStrictEqual(Object.values(run.jobs).map((j) => j.result), ['failure', 'skipped', 'skipped']);
    assert.match(run.jobs.claim.log, /the workflow file is of version 99, and this flow\.html knows them up to \d+; .*remedy: /);
    assert.deepStrictEqual(world.calls.filter((c) => !c.startsWith('GET')), []);
  } finally { await world.close(); }
});

test('R7.e, R4.b: a repository that lets Actions open no pull request gets the build all the same, and the note says how to go on', async () => {
  const world = await build();
  world.fails = (m, p) => m === 'POST' && p === 'pulls' && [403, { message: 'GitHub Actions is not permitted to create or approve pull requests.' }];
  try {
    await start(workflows.runner(), world, { agent: WORK });
    assert.ok(labels(world).includes('se:wait-output'), last(world));
    assert.match(last(world), /^Handed in by the runner[\s\S]*Pull request: none, .*remedy: open it by hand/);
  } finally { await world.close(); }
});

test('R7.e: a release after the state moved on says where the card is', async () => {
  const world = await design();
  let moved = false;
  world.fails = (m, p) => { if (m === 'DELETE' && !moved && /design$/.test(decodeURIComponent(p))) { moved = true; return [403, { message: 'boom' }]; } return null; };
  try {
    await start(workflows.runner(), world, { agent: CARD });
    assert.deepStrictEqual(labels(world), ['se:package', 'se:wait-input']);
    assert.match(last(world), /The card had moved on before that: it is wait-input, not back in its queue\./);
  } finally { await world.close(); }
});
