// The rehearsal (SPEC R5.o, R7.g, R7.i): the whole chain on the stand-in GitHub of test/actions.js, with the workflow texts that
// setup writes, the built flow.html and real git. No integrator and no session runs: only the person answers cards. The
// agent is a shell text. What only GitHub can show stands in PLAN.md, "What only a real run shows".
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { github, runFlow, sh, names } = require('./actions.js');
const workflows = require('../src/node/runner/workflows.js');
const acts = require('../src/acts.js');
const { fromIssue } = require('../src/card.js');
const { issue, body } = require('./fixtures/acts/github.js');

const TEXT = Object.fromEntries(Object.entries(workflows.WORKFLOWS).map(([id, w]) => [w.file, workflows[id]()]));
const PLAIN = body.replace(/^implementation_trivial: .*$/m, 'implementation_trivial: true').replace(/^\| (DV|OP|CH)\d+ .*\n/gm, '').replace('| partly | | Met:', '| yes | | Met:').replace('| ! | In SE:', '| | In SE:').replace(/\| D4 \|[^\n]*/, '| D4 | Will the implementation be trivial? | yes | | nothing is open |');

// A card: its number, the cards it waits on, and whether its build is trivial.
const cardOf = (n, { blockedBy = [], trivial = false, labels = [] } = {}) => ({
  ...issue(n, labels, { title: `ER1.${n} Part ${n}`, body: (trivial ? PLAIN : body).replace(/ER1\.4/g, `ER1.${n}`), blockedBy }), notes: [],
});
// The agent hands its card back as it is; a build writes a file of its own, or the shared one. It resolves a conflict by keeping both.
const AGENT = (shared) => `id=$(sed -n 's/^id: //p' .flow-runner/in/card.md)
cp .flow-runner/in/card.md "$OUT/card.md"; echo "The work of $id is done." > "$OUT/report.md"
case "$(git branch --show-current)" in work/*)
  if grep -q '<<<<<<<' shared.txt; then grep -v '^[<=>]\\{7\\}' shared.txt > s; mv s shared.txt
  elif [[ " ${shared.join(' ')} " == *" $id "* ]]; then echo "$id" > shared.txt
  else echo "$id" > "$id.txt"; fi
  git add -A; git commit -q -m "Build $id";;
esac`;

async function rehearsal(cards, { shared = [], settings = '', files = {} } = {}) {
  const world = await github({ issues: Object.fromEntries(cards.map((c) => [c.number, c])), files: { 'flow.yaml': `batch: "off"\nruns_per_hour: 60\n${settings}`, 'shared.txt': 'base\n', ...files } });
  world.plumbing = true;
  world.log = [];
  world.lines = [];
  let nth = 100;
  const start = async (file, o, id) => {
    const r = await runFlow(TEXT[file], { world, agent: AGENT(shared), runId: id, beside: true, ...o });
    world.log.push(`${file.replace(/flow-|\.yml/g, '')}${o.inputs && o.inputs.card ? ` #${o.inputs.card}` : ''}: ${Object.entries(r.jobs).map(([k, j]) => `${k} ${j.result}`).join(', ')}`);
    world.lines.push(...Object.values(r.jobs).map((j) => j.log));
    for (let i = 0; i < r.looks; i += 1) world.dispatch('flow-next.yml', 'main');
    return r;
  };
  // Runs all that waits, until nothing does. Of the looks and of the merges GitHub keeps one; runs of other cards go side by side.
  world.settle = async (most = 25) => {
    for (let i = 0; world.queue.length; i += 1) {
      assert.ok(i < most, `it comes to an end:\n${world.log.join('\n')}`);
      const now = world.queue.splice(0);
      const last = (f) => now.filter((x) => x.file === f).slice(-1);
      const go = [...now.filter((x) => x.file === 'flow-runner.yml'), ...last('flow-next.yml'), ...last('flow-merge.yml')];
      for (const x of now) if (!go.includes(x)) Object.assign(x.run, { status: 'completed', conclusion: 'cancelled' });
      await Promise.all(go.map(async (x) => {
        x.run.status = 'in_progress';
        const r = await start(x.file, { inputs: x.inputs }, x.run.id);
        Object.assign(x.run, { status: 'completed', conclusion: Object.values(r.jobs).some((j) => j.result === 'failure') ? 'failure' : 'success' });
      }));
    }
  };
  // The person answers on the page: the page writes the act, and GitHub tells the gate of the label.
  world.answer = async (n, act, o = {}) => {
    const i = world.issues[n];
    const card = fromIssue(i, { comments: i.notes });
    const { steps, to } = acts.steps(card, act, { role: 'person', ...o });
    for (const s of steps) {
      if (/comments$/.test(s.path)) i.notes.push({ id: 1000 + (nth += 1), body: s.body.body, author_association: 'OWNER', user: { login: 'person' }, created_at: new Date(Date.now() + world.shift).toISOString() });
      else if (s.method === 'POST') i.labels.push(...s.body.labels.map((name) => ({ name })));
      else i.labels = i.labels.filter((l) => l.name !== decodeURIComponent(s.path.split('/').pop()));
    }
    i.updated_at = new Date(Date.now() + world.shift).toISOString();
    const label = acts.labelOf(to);
    await start('flow-gate.yml', { event: { name: 'issues', payload: { action: 'labeled', issue: i, label: { name: label } } } }, `9${nth}`);
  };
  world.look = async () => { world.dispatch('flow-next.yml', 'main'); await world.settle(); };
  world.at = (n) => { const i = world.issues[n]; return i.state === 'closed' ? 'closed' : names(i).filter((l) => l !== 'se:package').sort().join(' ') || 'ready'; };
  world.all = () => Object.fromEntries(Object.keys(world.issues).map((n) => [n, world.at(n)]));
  world.main = () => sh(['ls-tree', '-r', '--name-only', 'main'], world.git).split('\n').filter((f) => /^(ER|shared)/.test(f));
  world.words = (n) => world.issues[n].notes.map((c) => c.body).join('\n----\n');
  // main holds only commits that a green check ran on.
  world.checked = () => {
    const green = world.checks.filter((c) => c.conclusion === 'success').map((c) => c.sha);
    for (const c of sh(['log', '--first-parent', '--format=%H', 'main'], world.git).split('\n').slice(0, -1)) assert.ok(green.includes(c), `${c} went into main unchecked`);
  };
  return world;
}
const OUTPUT = 'se:wait-output';

test('R5.o, R7.g: from the first look to the last merge the person only answers: designs, builds side by side, a conflict, a trivial output, the next layer', async () => {
  const w = await rehearsal([cardOf(1), cardOf(2), cardOf(3), cardOf(4, { blockedBy: [1], trivial: true })], { shared: ['ER1.2', 'ER1.3'], settings: 'max_workers: 4\n' });
  try {
    await w.look();
    assert.deepStrictEqual(w.all(), { 1: 'se:wait-input', 2: 'se:wait-input', 3: 'se:wait-input', 4: 'se:wait-input' }, w.lines.join('\n'));
    await Promise.all([1, 2, 3, 4].map((n) => w.answer(n, 'bless')));
    await w.settle();
    assert.deepStrictEqual(w.all(), { 1: OUTPUT, 2: OUTPUT, 3: OUTPUT, 4: 'se:input-blessed' }, 'three builds at once; the fourth waits for the first');
    assert.deepStrictEqual(w.main(), ['shared.txt'], 'nothing goes in before a yes');
    // One yes: its merge opens the next layer, which is trivial and needs no word more.
    await w.answer(1, 'bless');
    await w.settle();
    assert.deepStrictEqual([w.at(1), w.at(4)], ['closed', 'closed'], w.log.join('\n'));
    assert.deepStrictEqual(w.main(), ['ER1.1.txt', 'ER1.4.txt', 'shared.txt']);
    assert.match(w.words(4), /\*\*Passed by the tool\*\*[\s\S]*Merged into `main`/);
    // Two that changed the same file: the first goes in, the second is reworked and comes back to the person.
    await Promise.all([2, 3].map((n) => w.answer(n, 'bless')));
    await w.settle();
    assert.deepStrictEqual([w.at(2), w.at(3)].sort(), ['closed', OUTPUT].sort(), w.log.join('\n'));
    const late = w.at(2) === 'closed' ? 3 : 2;
    assert.match(w.words(late), /\*\*Sent back by the tool\*\*[\s\S]*conflicts with main[\s\S]*`shared\.txt`/);
    await w.answer(late, 'bless');
    await w.settle();
    assert.strictEqual(w.at(late), 'closed', w.words(late));
    assert.deepStrictEqual(sh(['show', 'main:shared.txt'], w.git).split('\n').sort(), ['ER1.2', 'ER1.3']);
    w.checked();
    assert.deepStrictEqual(w.refused, [], 'each job has the rights it needs');
    assert.strictEqual(sh(['for-each-ref', '--format=%(refname)', 'refs/heads/flow-merge'], w.git), '', 'no trial branch stays');
  } finally { await w.close(); }
});

// A card whose output waits, built by the tool itself.
async function built(o = {}, cards = [cardOf(1)]) {
  const w = await rehearsal(cards, o);
  await w.look();
  for (const c of cards) await w.answer(c.number, 'bless');
  await w.settle();
  return w;
}

test('R5.o: a red check sends the card back twice; then it waits for the person with one sentence, and nothing goes on by itself', async () => {
  const w = await built();
  try {
    w.check = (ref) => (ref.startsWith('flow-merge/') ? 'failure' : 'success');
    for (const n of [1, 2]) {
      await w.answer(1, 'bless');
      await w.settle();
      assert.strictEqual(w.at(1), OUTPUT, `reworked ${n}: ${w.log.join('\n')}`);
    }
    assert.strictEqual(w.words(1).match(/\*\*Sent back by the tool\*\*/g).length, 2);
    await w.answer(1, 'bless');
    await w.settle();
    assert.strictEqual(w.at(1), OUTPUT);
    assert.strictEqual(w.words(1).match(/\*\*Sent back by the tool\*\*/g).length, 2, 'no third rework');
    assert.match(w.words(1), /Waits for you: The tool had it reworked 2 times, and it still fails its check\. Send it back[^\n]*\n\n[^\n]*is red: https:[^\n]*\n\n- check: Tests/);
    const runs = w.runs.length;
    await w.look();
    assert.ok(w.runs.length <= runs + 2, 'only the look itself');
    assert.deepStrictEqual(w.main(), ['shared.txt']);
    // A bless lets the tool try once more.
    w.check = () => 'success';
    await w.answer(1, 'bless');
    await w.settle();
    assert.strictEqual(w.at(1), 'closed');
    w.checked();
  } finally { await w.close(); }
});

const add = (w, branch, file) => {
  const tree = sh(['ls-tree', `refs/heads/${branch}`], w.git);
  const blob = sh(['rev-parse', 'main:README.md'], w.git);
  const t = require('node:child_process').spawnSync('git', ['mktree'], { cwd: w.git, input: `${tree}\n100644 blob ${blob}\t${file}\n`, encoding: 'utf8' }).stdout.trim();
  const c = sh(['commit-tree', t, '-p', `refs/heads/${branch}`, '-m', `somebody adds ${file}`], w.git);
  sh(['update-ref', `refs/heads/${branch}`, c], w.git);
  return c;
};

test('R5.o: a branch that got commits after the hand-in is not what the person blessed: it waits, says so, and the next yes is for the new commit', async () => {
  const w = await built();
  try {
    add(w, 'work/ER1.1', 'late.txt');
    await w.answer(1, 'bless');
    await w.settle();
    assert.deepStrictEqual([w.at(1), w.main()], [OUTPUT, ['shared.txt']]);
    assert.match(w.words(1), /Waits for you: Look at its branch and bless it once more: commits came to it after the hand-in you blessed\./);
    await w.answer(1, 'bless');
    await w.settle();
    assert.strictEqual(w.at(1), 'closed', w.words(1));
    assert.match(sh(['ls-tree', '--name-only', 'main'], w.git), /late\.txt/);
  } finally { await w.close(); }
});

test('R5.o: a yes with changes goes back for the changes first; a text that changed after the yes is not merged', async () => {
  const w = await built({}, [cardOf(1), cardOf(2)]);
  try {
    await w.answer(1, 'bless', { text: 'Name the file after the part.' });
    await w.settle();
    assert.deepStrictEqual([w.at(1), w.main()], [OUTPUT, ['shared.txt']]);
    assert.match(w.words(1), /\*\*Sent back by the tool\*\*[\s\S]*with changes[\s\S]*> Name the file after the part\./);
    await w.answer(1, 'bless');
    await w.answer(2, 'bless');
    w.issues[2].body = w.issues[2].body.replace('done: 14 errors carry IDs', 'done: 13 errors carry IDs');
    await w.settle();
    assert.deepStrictEqual([w.at(1), w.at(2)], ['closed', OUTPUT]);
    assert.match(w.words(2), /Waits for you: Read its output again and bless it: its text has changed since your yes\./);
  } finally { await w.close(); }
});

test('R5.o: a base that moves while the check runs is merged and checked again, so main never holds what no check saw', async () => {
  const w = await built();
  try {
    let moved = 0;
    w.check = (ref) => { if (ref.startsWith('flow-merge/') && moved < 2) { moved += 1; w.checks.push({ sha: add(w, 'main', `other${moved}.txt`), conclusion: 'success' }); } return 'success'; };
    await w.answer(1, 'bless');
    await w.settle();
    assert.strictEqual(w.at(1), 'closed');
    assert.match(w.lines.join('\n'), /main moved while the check ran; again with the newest/);
    assert.strictEqual(w.checks.filter((c) => /^flow-merge/.test(c.ref)).length, 3);
    w.checked();
  } finally { await w.close(); }
});

test('R5.o, R5.a: the tool merges nothing the person did not bless, takes a yes back while the check runs, and leaves a main it may not write to the person', async () => {
  const w = await built({}, [cardOf(1), cardOf(2)]);
  try {
    // The label alone, with no word of the person, is no yes.
    w.issues[1].labels = [{ name: 'se:package' }, { name: 'se:output-blessed' }];
    await w.look();
    assert.deepStrictEqual([w.at(1), w.main()], [OUTPUT, ['shared.txt']]);
    assert.match(w.words(1), /Waits for you: Read its output again and bless it/);
    // The person sends it back while the check runs.
    w.check = (ref) => { if (ref === 'flow-merge/2') Object.assign(w.issues[2], { labels: [{ name: 'se:package' }, { name: 'se:sent-back' }] }); return 'success'; };
    await w.answer(2, 'bless');
    w.queue = w.queue.filter((x) => x.file === 'flow-merge.yml');
    const first = w.queue.splice(0, 1);
    w.queue.push(...first);
    await w.settle(1).catch(() => {});
    assert.deepStrictEqual(w.main(), ['shared.txt']);
    assert.match(w.lines.join('\n'), /#2: it has changed while the check ran; left as it is/);
    // GitHub refuses the push into main: a rule of the branch.
    w.queue = [];
    w.check = () => 'success';
    require('node:fs').writeFileSync(`${w.git}/hooks/update`, '#!/bin/sh\n[ "$1" = refs/heads/main ] && { echo "a rule of main"; exit 1; }; exit 0\n', { mode: 0o755 });
    await w.answer(1, 'bless');
    await w.settle();
    assert.match(w.words(1), /Waits for you: Merge its pull request yourself: GitHub does not let the tool write on main\./);
  } finally { await w.close(); }
});

test('R7.g, R3.f: a day in which nothing runs: a dead claim, a blessed output whose merge was lost and a ready card all go on at the next look', async () => {
  const w = await built({}, [cardOf(1), cardOf(2), cardOf(3)]);
  try {
    await w.answer(1, 'bless');
    // GitHub loses everything that waits; a run died with its claim on the card, and its last job never asked for a look.
    w.queue = [];
    w.issues[2].labels = [{ name: 'se:package' }, { name: 'se:build' }, { name: 'se:runner' }];
    w.issues[2].notes.push({ id: 5000, body: 'Claimed by the runner (build).\n\n<!-- flow:claim {"owner":"run:6999/1"} -->', author_association: 'NONE', user: { login: 'github-actions[bot]' }, created_at: new Date().toISOString() });
    w.runs.push({ id: 6999, path: '.github/workflows/flow-runner.yml', status: 'completed', conclusion: 'failure', run_attempt: 1, created_at: new Date().toISOString(), display_title: 'flow-runner #2 by-itself' });
    w.shift = 26 * 3600000;
    await w.look();
    assert.deepStrictEqual([w.at(1), w.at(2)], ['closed', OUTPUT], w.log.join('\n') + w.lines.join('\n'));
    assert.match(w.words(2), /its run ended without a hand-in/);
  } finally { await w.close(); }
});

test('R5.o, R7.h: the job that merges has the rights for that alone, and no job that runs an agent can write on main', () => {
  const { parse } = require('./actions.js');
  const { jobs } = parse(workflows.merge());
  assert.deepStrictEqual(jobs.merge.permissions, { actions: 'write', contents: 'write', issues: 'write' });
  assert.doesNotMatch(workflows.merge(), /secrets\.|id-token/, 'it signs in to nothing');
  assert.strictEqual(parse(workflows.runner()).jobs.work.permissions.contents, 'read');
  assert.match(workflows.merge(), /concurrency:\n {2}group: flow-merge\n {2}cancel-in-progress: false/);
});
