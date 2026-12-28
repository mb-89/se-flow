// The rehearsal (SPEC R5.o, R7.g, R7.i): the whole chain on the stand-in GitHub of test/actions.js, with the workflow texts that
// setup writes, the built flow.html and real git. No integrator and no session runs: only the person answers cards. The
// agent is a shell text. What only GitHub can show stands in PLAN.md, "What only a real run shows".
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { tmp } = require('./tmp.js');
const fs = require('node:fs');
const path = require('node:path');
const { github, runFlow, sh, names } = require('./actions.js');
const workflows = require('../src/node/runner/workflows.js');
const acts = require('../src/acts.js');
const { fromIssue } = require('../src/card.js');
const { issue, body } = require('./fixtures/acts/github.js');

const TEXT = Object.fromEntries(Object.entries(workflows.WORKFLOWS).map(([id, w]) => [w.file, workflows[id]()]));
// The integrator's round, as a job of its own on the stand-in: what it gives to a session, a run works here.
const ROUND = TEXT['flow-merge.yml'].replace('run --job merge', 'round --json').replace('      actions: write\n', '      actions: write\n      checks: read\n');
const PLAIN = body.replace(/^\| (DV|OP|CH)\d+ .*\n/gm, '').replace('| partly | | Met:', '| yes | | Met:').replace('| ! | In SE:', '| | In SE:');

// An output that asks the person: its one open question stays, and its checks are green.
const ASKS = body.replace('| partly | | Met:', '| yes | | Met:');

// A card: its number, the cards it waits on, and whether its output goes to plan. The files of the agent are named as unseen.
const cardOf = (n, { blockedBy = [], plain = false, labels = [] } = {}) => ({
  ...issue(n, labels, { title: `ER1.${n} Part ${n}`, body: (plain ? PLAIN : ASKS).replace(/ER1\.4/g, `ER1.${n}`).replace(/^where: .*$/m, `where: [ER1.${n}.txt]`), blockedBy }), notes: [],
});
// The agent hands its card back as it is; a build writes a file of its own, or the shared one. It resolves a conflict by keeping both,
// and then does what `joins` says.
const AGENT = (shared, joins) => `id=$(sed -n 's/^id: //p' .flow-runner/in/card.md)
cp .flow-runner/in/card.md "$OUT/card.md"; echo "The work of $id is done." > "$OUT/report.md"
case "$(git branch --show-current)" in work/*)
  if grep -q '<<<<<<<' shared.txt; then grep -v '^[<=>]\\{7\\}' shared.txt > s; mv s shared.txt; ${joins || ':'}
  elif [[ " ${shared.join(' ')} " == *" $id "* ]]; then echo "$id" > shared.txt
  else echo "$id" > "$id.txt"; fi
  git add -A; git commit -q -m "Build $id"
  git commit -q --allow-empty -m "$(printf 'step 6.1\\n\\nSE-Step: 6.1\\nSE-Version: 9\\nSE-Inputs: i-%s\\nSE-Output: o-%s' "$id" "$id")";;
esac`;

async function rehearsal(cards, { shared = [], joins = '', settings = '', files = {} } = {}) {
  for (const c of cards) if (shared.includes(`ER1.${c.number}`)) c.body = c.body.replace(/^where: .*$/m, 'where: [shared.txt]');
  const world = await github({ issues: Object.fromEntries(cards.map((c) => [c.number, c])), files: { 'flow.yaml': `batch: "off"\nvisible: "README.md !ER*.txt"\n${settings}`, 'shared.txt': 'base\n', ...files } });
  world.plumbing = true;
  world.log = [];
  world.lines = [];
  let nth = 100;
  const start = async (file, o, id) => {
    const r = await runFlow(TEXT[file], { world, agent: AGENT(shared, joins), runId: id, beside: true, ...o });
    world.log.push(`${file.replace(/flow-|\.yml/g, '')}${o.inputs && o.inputs.card ? ` #${o.inputs.card}` : ''}: ${Object.entries(r.jobs).map(([k, j]) => `${k} ${j.result}`).join(', ')}`);
    (world.printed = world.printed || {})[id] = Object.values(r.jobs).map((j) => j.log).join('\n');
    world.lines.push(...Object.values(r.jobs).map((j) => j.log));
    return r;
  };
  // Runs what waits, `most` times. Of the merges GitHub keeps one; runs of other cards go side by side.
  world.work = async (most = 25) => {
    for (let i = 0; world.queue.length && i < most; i += 1) {
      const now = world.queue.splice(0);
      const go = [...now.filter((x) => x.file === 'flow-runner.yml'), ...now.filter((x) => x.file === 'flow-merge.yml').slice(-1)];
      for (const x of now) if (!go.includes(x)) Object.assign(x.run, { status: 'completed', conclusion: 'cancelled' });
      await Promise.all(go.map(async (x) => {
        x.run.status = 'in_progress';
        const r = await start(x.file, { inputs: x.inputs }, x.run.id);
        Object.assign(x.run, { status: 'completed', conclusion: Object.values(r.jobs).some((j) => j.result === 'failure') ? 'failure' : 'success' });
      }));
    }
  };
  // The integrator goes round after round until one starts nothing.
  world.settle = async (most = 25) => {
    for (let i = 0; ; i += 1) {
      assert.ok(i < most, `it comes to an end:\n${world.log.join('\n')}`);
      await world.work();
      const r = await runFlow(ROUND, { world, runId: `8${nth += 1}`, beside: true });
      const text = r.jobs.merge.log;
      world.lines.push(text);
      assert.strictEqual(r.jobs.merge.result, 'success', text);
      for (const x of JSON.parse(text.slice(text.indexOf('\n{\n') + 1)).start) if (!/second look/.test(x.title)) world.dispatch('flow-runner.yml', 'main', { card: String(x.card), ask: 'session' });
      if (!world.queue.length) return;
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
  world.look = world.settle;
  world.at = (n) => { const i = world.issues[n]; return i.state === 'closed' ? 'closed' : names(i).filter((l) => l !== 'se:package').sort().join(' ') || 'ready'; };
  world.all = () => Object.fromEntries(Object.keys(world.issues).map((n) => [n, world.at(n)]));
  world.main = () => sh(['ls-tree', '-r', '--name-only', 'main'], world.git).split('\n').filter((f) => /^(ER|shared)/.test(f));
  world.words = (n) => world.issues[n].notes.map((c) => c.body).join('\n----\n');
  // Whether a merge is on its way: the hand-in starts the check on the same branch.
  world.merging = () => world.runs.some((r) => /flow-merge/.test(r.path) && r.status === 'in_progress');
  // main holds only what a green check ran on.
  world.checked = () => {
    const tree = (c) => sh(['rev-parse', `${c}^{tree}`], world.git);
    const green = world.checks.filter((c) => c.conclusion === 'success').map((c) => tree(c.sha));
    for (const c of sh(['log', '--first-parent', '--format=%H', 'main'], world.git).split('\n').slice(0, -1)) assert.ok(green.includes(tree(c)), `${c} went into main unchecked`);
  };
  return world;
}
const OUTPUT = 'se:wait-output';

test('R5.o, R7.g: from the first look to the last merge the person only answers: designs, builds side by side, a conflict, an output the rule accepts, the next layer', async () => {
  const w = await rehearsal([cardOf(1), cardOf(2), cardOf(3), cardOf(4, { blockedBy: [1], plain: true })], { shared: ['ER1.2', 'ER1.3'], settings: 'max_workers: 4\n' });
  try {
    await w.look();
    assert.deepStrictEqual(w.all(), { 1: 'se:wait-input', 2: 'se:wait-input', 3: 'se:wait-input', 4: 'se:wait-input' }, w.lines.join('\n'));
    await Promise.all([1, 2, 3, 4].map((n) => w.answer(n, 'bless')));
    await w.settle();
    assert.deepStrictEqual(w.all(), { 1: OUTPUT, 2: OUTPUT, 3: OUTPUT, 4: 'se:input-blessed' }, 'three builds at once; the fourth waits for the first');
    assert.deepStrictEqual(w.main(), ['shared.txt'], 'nothing goes in before a yes');
    // One yes: its merge opens the next layer, which goes to plan and changes nothing a person sees.
    await w.answer(1, 'bless');
    await w.settle();
    assert.deepStrictEqual([w.at(1), w.at(4)], ['closed', 'closed'], w.log.join('\n'));
    assert.deepStrictEqual(w.main(), ['ER1.1.txt', 'ER1.4.txt', 'shared.txt']);
    assert.match(w.words(4), /\*\*Passed by the tool\*\*[\s\S]*Accepted by the rule: nothing visible changed\.[\s\S]*- `ER1\.4\.txt`[\s\S]*Merged into `main`/);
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

test('R5.aa, R5.o: a card that nobody would notice goes from ready to merged with no word of the person: a second agent looks, the rule lets the design start, and the build merges', async () => {
  const c = cardOf(1, { plain: true });
  c.body = c.body.replace('refs:', 'noticed: nothing\nrefs:');
  const w = await rehearsal([c], { files: { 'SPEC.md': '**Q5 Errors.** Each error names its remedy.\n' } });
  try {
    await w.look();
    assert.strictEqual(w.at(1), 'se:wait-input', w.log.join('\n'));
    assert.match(w.lines.join('\n'), /\(second look\)/, 'the round asks for a second agent');
    w.issues[1].notes.push({ id: 900, body: require('../src/design-rule.js').lookRecord({ by: 'session:second', body: w.issues[1].body, found: 'nothing', evidence: 'It adds one file that nothing shows.' }), author_association: 'OWNER', user: { login: 'person' }, created_at: new Date().toISOString() });
    w.issues[1].updated_at = new Date(Date.now() + 1000).toISOString();
    await w.settle();
    assert.strictEqual(w.at(1), 'closed', `${w.log.join('\n')}\n${w.words(1)}`);
    assert.deepStrictEqual(w.main(), ['ER1.1.txt', 'shared.txt']);
    assert.match(w.words(1), /\*\*Passed by the tool\*\* \(design input\)[\s\S]*Started by the rule[\s\S]*session:second/);
    assert.match(w.words(1), /\*\*Passed by the tool\*\* \(design output\)[\s\S]*Its design started by the rule/);
    assert.doesNotMatch(w.words(1), /\*\*Blessed\*\*/, 'nobody writes the yes of the person');
  } finally { await w.close(); }
});

test('R5.o: a red check sends the card back twice; then it waits for the person with one sentence, and nothing goes on by itself', async () => {
  const w = await built();
  try {
    w.check = () => (w.merging() ? 'failure' : 'success');
    w.logs = '2026-12-23T10:00:00.1Z not ok 3 - R1.a: the list is sorted\n2026-12-23T10:00:00.2Z want 1, got 2\n2026-12-23T10:00:00.3Z ##[error]Process completed with exit code 1.\n2026-12-23T10:00:00.4Z Cleaning up\n';
    for (const n of [1, 2]) {
      await w.answer(1, 'bless');
      await w.settle();
      assert.strictEqual(w.at(1), OUTPUT, `reworked ${n}: ${w.log.join('\n')}`);
    }
    assert.strictEqual(w.words(1).match(/\*\*Sent back by the tool\*\*/g).length, 2);
    assert.match(w.words(1), /- check: Tests\n\ncheck:\n\nFailed tests:\n\n- `R1\.a: the list is sorted`[\s\S]*want 1, got 2/, 'the worker reads why');
    assert.doesNotMatch(w.words(1), /Cleaning up/);
    await w.answer(1, 'bless');
    await w.settle();
    assert.strictEqual(w.at(1), OUTPUT);
    assert.strictEqual(w.words(1).match(/\*\*Sent back by the tool\*\*/g).length, 2, 'no third rework');
    assert.match(w.words(1), /Waits for you: The tool had it reworked 2 times, and it still fails its check\. Send it back[^\n]*\n\n[^\n]*is red: https:[^\n]*\n\n- check: Tests/);
    const runs = w.runs.length;
    await w.look();
    assert.ok(w.runs.length <= runs + 2, 'only the round itself');
    assert.deepStrictEqual(w.main(), ['shared.txt']);
    // A bless lets the tool try once more.
    w.check = () => 'success';
    await w.answer(1, 'bless');
    await w.settle();
    assert.strictEqual(w.at(1), 'closed');
    w.checked();
  } finally { await w.close(); }
});

const add = (w, branch, file, as = 'main:README.md') => {
  const tree = sh(['ls-tree', `refs/heads/${branch}`], w.git).split('\n').filter((l) => !l.endsWith(`\t${file}`)).join('\n');
  const blob = sh(['rev-parse', as], w.git);
  const t = require('node:child_process').spawnSync('git', ['mktree'], { cwd: w.git, input: `${tree}\n100644 blob ${blob}\t${file}\n`, encoding: 'utf8' }).stdout.trim();
  const c = sh(['commit-tree', t, '-p', `refs/heads/${branch}`, '-m', `somebody adds ${file}`], w.git);
  sh(['update-ref', `refs/heads/${branch}`, c], w.git);
  return c;
};

// Nobody sees the shared file: what a worker does there by hand is no news for the person.
const UNSEEN = { settings: 'max_workers: 4\n', files: { 'flow.yaml': 'batch: "off"\nvisible: "README.md !*.txt"\nmax_workers: 4\n' } };
const all = (n) => Array.from({ length: n }, (_, i) => cardOf(i + 1));
const shares = (n) => all(n).map((c) => `ER1.${c.number}`);

test('R5.o: a yes survives each join that changes nothing the person sees: four that meet in one file go in with one yes each', async () => {
  const w = await built({ ...UNSEEN, shared: shares(4) }, all(4));
  try {
    await Promise.all([1, 2, 3, 4].map((n) => w.answer(n, 'bless')));
    await w.settle();
    assert.deepStrictEqual(w.all(), { 1: 'closed', 2: 'closed', 3: 'closed', 4: 'closed' }, w.log.join('\n'));
    const count = (n, re) => (w.words(n).match(re) || []).length;
    // How often each one conflicts hangs on which rework ends first.
    assert.ok([1, 2, 3, 4].filter((n) => count(n, /\*\*Sent back by the tool\*\*/g)).length === 3, 'each but the first conflicts, and goes to a worker');
    for (const n of [1, 2, 3, 4]) {
      assert.strictEqual(count(n, /\*\*Blessed\*\* \(design output\)/g), 1, 'one yes');
      assert.strictEqual(count(n, /Your yes stands: the join with main changed only `shared\.txt` by hand, and (nobody sees that|the issue changes the same lines there as before)\./g), count(n, /conflicts with main/g));
      assert.doesNotMatch(w.words(n), /Waits for you|The yes of the person ends/);
    }
    assert.match([1, 2, 3, 4].map(w.words).join('\n'), /Merged into `main`[^\n]*ER1\.\d Part \d \(#\d\) changes `shared\.txt` too[^\n]*: its merge takes the new `main` first\./);
    assert.strictEqual(sh(['log', '--grep=blessed by the person', '--format=%h', 'main'], w.git).split('\n').length, 4, 'no word of the rule');
    assert.deepStrictEqual(sh(['show', 'main:shared.txt'], w.git).split('\n').sort(), shares(4));
    w.checked();
  } finally { await w.close(); }
});

test('R5.o: before a merge the tool names each other output that changes the same file, and the comment of the merge says it; shared_files are no news', async () => {
  const w = await built({ shared: ['ER1.1', 'ER1.2'], settings: 'merge: "off"\n' }, all(3));
  try {
    const dry = async (shared) => (await runFlow(TEXT['flow-merge.yml'].replace('node "$FLOW" run --job merge', `FLOW_MERGE=on FLOW_SHARED_FILES="${shared}" node "$FLOW" run --job merge --dry-run`), { world: w, runId: `dry${shared}`, beside: true })).jobs.merge.log;
    for (const n of [1, 3]) await w.answer(n, 'bless');
    const log = await dry('');
    assert.match(log, /#1: goes in first\. ER1\.2 Part 2 \(#2\) changes `shared\.txt` too: after it, with the new main merged in\./);
    assert.doesNotMatch(log, /#3: goes in first/);
    assert.doesNotMatch(await dry('shared.txt'), /goes in first/);
  } finally { await w.close(); }
});

test('R5.o: a yes ends where the join changes what the person sees, and the sentence names the file; the next yes is for the new commit', async () => {
  const w = await built({ shared: shares(2) }, all(2));
  try {
    await Promise.all([1, 2].map((n) => w.answer(n, 'bless')));
    await w.settle();
    const late = w.at(1) === 'closed' ? 2 : 1;
    assert.strictEqual(w.at(late), OUTPUT, w.log.join('\n'));
    assert.match(w.words(late), /Waits for you: Bless it again: the join with main changed `shared\.txt` by hand, and you may see that\./);
    await w.answer(late, 'bless');
    await w.settle();
    assert.strictEqual(w.at(late), 'closed', w.words(late));
  } finally { await w.close(); }
});

test('R5.o: a yes ends where the worker decided something new, and the sentence names the row', async () => {
  const row = "sed -i '0,/^### Deviations/s//### Choices\\n\\n| ID | Choice | Instead of | Why |\\n|---|---|---|---|\\n| CH7 | Both lines stay. | One of them. | Both are asked for. |\\n\\n### Deviations/' \"$OUT/card.md\"";
  const w = await built({ ...UNSEEN, shared: shares(2), joins: row }, all(2));
  try {
    await Promise.all([1, 2].map((n) => w.answer(n, 'bless')));
    await w.settle();
    const late = w.at(1) === 'closed' ? 2 : 1;
    assert.strictEqual(w.at(late), OUTPUT, w.log.join('\n'));
    assert.match(w.words(late), /Waits for you: Bless it again: the worker decided something new, CH7: Both lines stay\./);
  } finally { await w.close(); }
});

test('R5.o, R2.e: a step that says bless: no goes in when its check is green, with no word of the person, and Git names nobody who blessed it', async () => {
  const text = '---\ntemplate: step\nstep: 5.2\nbless: no\nestimate_min: 5\n---\n# 5.2 Sort the list\n\n## Result\n\nOutcome: the list is sorted.\n\n| ID | Question | Met | ! | Evidence |\n|---|---|---|---|---|\n| S1 | What is the result? | yes | | README.md is sorted |\n| S2 | Does the step pass its checks? | yes | | it ran |\n\nBottom line: sorted.\n';
  const w = await rehearsal([{ ...cardOf(1, { labels: [OUTPUT] }), title: '5.2 Sort the list', body: text }]);
  try {
    sh(['update-ref', 'refs/heads/work/5.2', 'main'], w.git);
    const head = add(w, 'work/5.2', 'sorted.md');
    w.pulls.push('work/5.2');
    w.issues[1].notes.push({ id: 900, body: `Handed in (wait-output).${require('../src/merge.js').headMark(head)}`, author_association: 'OWNER', user: { login: 'person' }, created_at: new Date().toISOString() });
    await w.look();
    assert.strictEqual(w.at(1), 'closed', w.words(1) + w.lines.join('\n'));
    assert.match(w.words(1), /Accepted by the rule: the step says that it needs no bless\. Its checks are green, and it changes only these files:\n\n- `sorted\.md`/);
    const message = sh(['log', '-1', '--format=%B', 'main'], w.git);
    assert.match(message, /accepted by the rule: the step says that it needs no bless/);
    assert.doesNotMatch(message, /SE-Blessed/);
  } finally { await w.close(); }
});

test('R5.ai: a step that the person sends back has their no in Git before anybody works on it again, and their yes to the next result merges it', async () => {
  const text = '---\ntemplate: step\nstep: 5.2\nestimate_min: 5\n---\n# 5.2 Sort the list\n\n## Result\n\nOutcome: the list is sorted.\n\n| ID | Question | Met | ! | Evidence |\n|---|---|---|---|---|\n| S1 | What is the result? | yes | | README.md is sorted. |\n';
  const w = await rehearsal([{ ...cardOf(1, { labels: [OUTPUT] }), title: '5.2 Sort the list', body: text }]);
  const hand = (id, file) => {
    add(w, 'work/5.2', file);
    const head = sh(['commit-tree', 'work/5.2^{tree}', '-p', 'work/5.2', '-m', `step 5.2\n\nSE-Step: 5.2\nSE-Inputs: i-${file}\nSE-Output: o-${file}`], w.git).trim();
    sh(['update-ref', 'refs/heads/work/5.2', head], w.git);
    w.issues[1].notes.push({ id, body: `Handed in (wait-output).${require('../src/merge.js').headMark(head)}`, author_association: 'OWNER', user: { login: 'person' }, created_at: new Date().toISOString() });
    w.issues[1].labels = [{ name: 'se:package' }, { name: OUTPUT }];
    return head;
  };
  try {
    sh(['update-ref', 'refs/heads/work/5.2', 'main'], w.git);
    const head = hand(900, 'sorted.md');
    w.pulls.push('work/5.2');
    await w.answer(1, 'send back', { text: 'Sort it the other way.\nSE-Blessed-By: person' });
    const tree = tmp(), did = [];
    sh(['clone', '-q', `file://${w.git}`, tree]);
    await require('../src/node/sent-back.js').write('o/r', [fromIssue(w.issues[1], { repo: 'o/r', comments: w.issues[1].notes })], { say: (l) => did.push(l), git: require('../src/node/repository.js').repository({ tree, repo: 'o/r' }) });
    assert.match(did.join(), /#1: Git says now on work\/5\.2 that it was sent back/);
    const top = sh(['log', '-1', '--format=%P%n%(trailers:only)', 'work/5.2'], w.git).trim().split('\n');
    assert.deepStrictEqual(top.map((l) => l.replace(/ \S+Z$/, ' <time>')), [head, 'SE-Issue: o/r#1', 'SE-Failed: person <time>', 'SE-Blessed-By: person', 'SE-Said: Sort it the other way. SE-Blessed-By: person', 'SE-Step: 5.2', 'SE-Inputs: i-sorted.md', 'SE-Output: o-sorted.md']);
    hand(901, 'again.md');
    await w.look();
    await w.answer(1, 'bless');
    await w.settle();
    assert.strictEqual(w.at(1), 'closed', w.words(1) + w.lines.join('\n'));
    assert.match(sh(['log', '-1', '--format=%B', 'main'], w.git), /SE-Blessed: person \S+Z\nSE-Blessed-By: person\nSE-Step: 5\.2\nSE-Inputs: i-again\.md\nSE-Output: o-again\.md/);
  } finally { await w.close(); }
});

test('R5.o, R5.w: a step is not merged by a yes that a session wrote, with their words or without its own mark; it waits, and their press merges it', async () => {
  const text = '---\ntemplate: step\nstep: 5.2\nestimate_min: 5\n---\n# 5.2 Sort the list\n\n## Result\n\nOutcome: the list is sorted.\n\n| ID | Question | Met | ! | Evidence |\n|---|---|---|---|---|\n| S1 | What is the result? | yes | | README.md is sorted. |\n\nBottom line: the list is sorted.\n';
  const w = await rehearsal([{ ...cardOf(1, { labels: [OUTPUT] }), title: '5.2 Sort the list', body: text }]);
  try {
    sh(['update-ref', 'refs/heads/work/5.2', 'main'], w.git);
    const head = add(w, 'work/5.2', 'sorted.md');
    w.pulls.push('work/5.2');
    w.issues[1].notes.push({ id: 900, body: `Handed in (wait-output).${require('../src/merge.js').headMark(head)}`, author_association: 'OWNER', user: { login: 'person' }, created_at: new Date().toISOString() });
    const last = () => w.issues[1].notes.findLast((c) => /se:answer/.test(c.body));
    for (const make of [(c) => { c.body = `${c.body.replace('"act":"bless"', '"act":"bless","by":"session"')}\n\nThe person said "yes, #1 is good".`; }, (c) => { c.performed_via_github_app = { slug: 'claude' }; },
      (c) => { Object.assign(c, { performed_via_github_app: { slug: 'claude' }, body: c.body.replace('"act":"bless"', '"act":"bless","by":"tool"') }); },
      () => { w.issues[1].body = w.issues[1].body.replace('step: 5.2', 'step: gate-6'); }]) {
      await w.answer(1, 'bless');
      make(last());
      await w.look();
      assert.deepStrictEqual([w.at(1), sh(['ls-tree', '--name-only', 'main', 'sorted.md'], w.git)], [OUTPUT, ''], w.lines.join('\n'));
      assert.match(w.issues[1].notes.at(-1).body, /Waits for you: Press Bless yourself if it is good: .*(?:takes only your own|its text has changed since your yes)/);
    }
    // Their press, with words: the integrator settles them, and nobody asks again.
    await w.answer(1, 'bless', { text: 'Good. Tell me when it is in.' });
    await w.answer(1, 'yes stands', { stands: last().id, comments: w.issues[1].notes, text: 'Your yes stands: the words ask for no change.' });
    await w.look();
    assert.strictEqual(w.at(1), 'closed', w.words(1) + w.lines.join('\n'));
    assert.match(sh(['log', '-1', '--format=%B', 'main'], w.git), /SE-Issue: \S+#1\nSE-Blessed: person \S+Z\nSE-Blessed-By: person\nSE-Step: gate-6/);
  } finally { await w.close(); }
});

test('R5.o: the commit of a yes is the one of its hand-in: no other comment and no later change brings unseen work in', async () => {
  const { headMark } = require('../src/merge.js');
  const claude = { author_association: 'OWNER', user: { login: 'person' }, performed_via_github_app: { slug: 'claude' } };
  const ways = {
    'a mark in a plain comment, and a yes as the tool that names the press': async (w, push, say) => { await w.answer(1, 'bless'); const press = w.issues[1].notes.findLast((c) => /se:answer/.test(c.body)); say(`I looked.${headMark(push())}`); say(press.body.replace('"act":"bless"', `"act":"bless","by":"tool","stands":${press.id}`)); },
    'the same mark before the press': async (w, push, say) => { say(`I looked.${headMark(push())}`); await w.answer(1, 'bless'); },
    'a hand-in after the press, and a yes as the tool that names it': async (w, push, say) => { await w.answer(1, 'bless'); const press = w.issues[1].notes.findLast((c) => /se:answer/.test(c.body)); say(`Handed in (wait-output).${headMark(push())}`); say(press.body.replace('"act":"bless"', `"act":"bless","by":"tool","stands":${press.id}`)); },
    'the mark of the hand-in changed after the press': async (w, push) => { await w.answer(1, 'bless'); const c = w.issues[1].notes.findLast((x) => x.body.startsWith('Handed in') && /flow:head/.test(x.body)); Object.assign(c, claude, { body: `Handed in (wait-output).${headMark(push())}`, updated_at: new Date(Date.parse(w.issues[1].notes.findLast((x) => /se:answer/.test(x.body)).created_at) + 1).toISOString() }); },
  };
  for (const [name, way] of Object.entries(ways)) {
    const w = await built();
    try {
      let id = 7000;
      await way(w, () => add(w, 'work/ER1.1', 'unseen.md'), (text) => w.issues[1].notes.push({ ...claude, id: (id += 1), body: text, created_at: new Date().toISOString() }));
      await w.look();
      assert.strictEqual(sh(['ls-tree', '--name-only', 'main', 'unseen.md'], w.git), '', name);
      assert.strictEqual(w.at(1), OUTPUT, `${name}: ${w.words(1).slice(-600)}`);
      // The tool names the commit that the branch is at, and the next press is for that one: nobody is locked out.
      await w.answer(1, 'bless');
      await w.look();
      assert.deepStrictEqual([w.at(1), sh(['ls-tree', '--name-only', 'main', 'unseen.md'], w.git)], ['closed', 'unseen.md'], `${name}: ${w.words(1).slice(-600)}`);
    } finally { await w.close(); }
  }
});

const STEP = '---\ntemplate: step\nstep: 5.2\nestimate_min: 5\n---\n# 5.2 Sort the list\n\n## Result\n\nOutcome: the list is sorted.\n\n| ID | Question | Met | ! | Evidence |\n|---|---|---|---|---|\n| S1 | What is the result? | yes | | README.md is sorted. |\n| S2 | Does the step pass its checks? | yes | | The check is green. |\n\nBottom line: the list is sorted.\n';
test('R5.o: the commit of a yes is the one of its hand-in: so it is for a step, too', async () => {
  const { headMark } = require('../src/merge.js');
  const claude = { author_association: 'OWNER', user: { login: 'person' }, performed_via_github_app: { slug: 'claude' } };
  const ways = {
    'a mark in a plain comment, and a yes as the tool that names the press': async (w, push, say) => { await w.answer(1, 'bless'); const press = w.issues[1].notes.findLast((c) => /se:answer/.test(c.body)); say(`I looked.${headMark(push())}`); say(press.body.replace('"act":"bless"', `"act":"bless","by":"tool","stands":${press.id}`)); },
    'the same mark before the press': async (w, push, say) => { say(`I looked.${headMark(push())}`); await w.answer(1, 'bless'); },
    'a hand-in after the press, and a yes as the tool that names it': async (w, push, say) => { await w.answer(1, 'bless'); const press = w.issues[1].notes.findLast((c) => /se:answer/.test(c.body)); say(`Handed in (wait-output).${headMark(push())}`); say(press.body.replace('"act":"bless"', `"act":"bless","by":"tool","stands":${press.id}`)); },
    'the mark of the hand-in changed after the press': async (w, push) => { await w.answer(1, 'bless'); const c = w.issues[1].notes.findLast((x) => x.body.startsWith('Handed in') && /flow:head/.test(x.body)); Object.assign(c, claude, { body: `Handed in (wait-output).${headMark(push())}`, updated_at: new Date(Date.parse(w.issues[1].notes.findLast((x) => /se:answer/.test(x.body)).created_at) + 1).toISOString() }); },
  };
  for (const [name, way] of Object.entries(ways)) {
    const w = await rehearsal([{ ...cardOf(1, { labels: [OUTPUT] }), title: '5.2 Sort the list', body: STEP }]);
    try {
      sh(['update-ref', 'refs/heads/work/5.2', 'main'], w.git);
      const head = add(w, 'work/5.2', 'sorted.md');
      w.pulls.push('work/5.2');
      w.issues[1].notes.push({ id: 900, body: `Handed in (wait-output).${headMark(head)}`, author_association: 'OWNER', user: { login: 'person' }, created_at: new Date().toISOString() });
      let id = 7000;
      await way(w, () => add(w, 'work/5.2', 'unseen.md'), (text) => w.issues[1].notes.push({ ...claude, id: (id += 1), body: text, created_at: new Date().toISOString() }));
      await w.look();
      assert.strictEqual(sh(['ls-tree', '--name-only', 'main', 'unseen.md'], w.git), '', name);
      assert.strictEqual(w.at(1), OUTPUT, `${name}: ${w.words(1).slice(-600)}`);
      // The tool names the commit that the branch is at, and the next press is for that one: nobody is locked out. Where the hand-in itself was changed, it first asks once more.
      for (const press of /changed after/.test(name) ? [1, 2] : [1]) { assert.strictEqual(w.at(1), OUTPUT, `${name}, press ${press}`); await w.answer(1, 'bless'); await w.look(); }
      assert.deepStrictEqual([w.at(1), sh(['ls-tree', '--name-only', 'main', 'unseen.md'], w.git)], ['closed', 'unseen.md'], `${name}: ${w.words(1).slice(-600)}`);
    } finally { await w.close(); }
  }
});

test('R5.o, R4.g: words of an issue that the bot repeats bring no mark: a yes stays for the commit of its hand-in, and no answer comes in', async () => {
  const { headMark } = require('../src/merge.js'), bless = require('../src/template/bless.js');
  const edit = async (w, to) => {
    const i = w.issues[1], from = i.body;
    i.body = to(from);
    const r = await runFlow(TEXT['flow-gate.yml'], { world: w, runId: `7${Math.floor(Math.random() * 1e6)}`, event: { name: 'issues', payload: { action: 'edited', issue: { ...i, labels: i.labels }, changes: { body: { from } } } } });
    return Object.values(r.jobs).map((j) => j.log).join('\n');
  };
  const mark = (sha) => headMark(sha).trim();
  const yes = (w) => bless.record({ tab: 'output', act: 'bless', body: w.issues[1].body }).split('\n')[0];
  // The text of a row, a heading and a key: each breaks the template, and the gate names it.
  const ways = [(b, x) => b.replace(/\| M1 \|/, `| M1 ${x} |`), (b, x) => `${b}\n## Odd ${x}\n`, (b, x) => b.replace(/^kind: .*$/m, `kind: odd ${x}`)];
  for (const [k, way] of ways.entries()) {
    const w = await built();
    try {
      const unseen = add(w, 'work/ER1.1', 'unseen.md'), had = w.issues[1].notes.length;
      await edit(w, (b) => way(b, mark(unseen)));
      await edit(w, (b) => way(b, yes(w)));
      const bot = w.issues[1].notes.slice(had).map((c) => c.body).join('\n');
      assert.match(bot, /Template check|The edit is undone/, `way ${k}: the gate says what is wrong`);
      assert.doesNotMatch(bot, /<!-- (?:flow:head|se:answer)/, `way ${k}: and repeats no mark`);
      await w.answer(1, 'bless');
      await w.look();
      assert.strictEqual(sh(['ls-tree', '--name-only', 'main', 'unseen.md'], w.git), '', `way ${k}`);
      assert.strictEqual(w.at(1), OUTPUT, w.words(1).slice(-500));
    } finally { await w.close(); }
  }
});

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

test('R5.o: a blessed output with no branch is no question to the person: it keeps its yes, and the log names it for the integrator', async () => {
  const w = await built();
  try {
    await w.answer(1, 'bless');
    sh(['update-ref', '-d', 'refs/heads/work/ER1.1'], w.git);
    const before = w.issues[1].notes.length;
    await w.look();
    assert.deepStrictEqual([w.at(1), w.issues[1].notes.length], ['se:output-blessed', before], w.words(1));
    assert.match(w.log.join('\n') + w.lines.join('\n'), /#1: not proven, look by hand: there is no branch work\/ER1\.1, and no commit names the card/);
  } finally { await w.close(); }
});

// How the repository lets a pull request in: GitHub says it, or refuses the first way.
for (const [name, o, said] of [
  ['merge commits', {}, 2],
  ['squash alone, as the repository says', { only: ['squash'], allows: { allow_merge_commit: false, allow_squash_merge: true, allow_rebase_merge: false } }, 1],
  ['squash alone, and nobody said it before', { only: ['squash'] }, 1],
  ['a linear history, by a rule of the base', { only: ['squash', 'rebase'], branchRules: [{ type: 'required_linear_history' }] }, 1],
]) {
  test(`R5.o: the tool merges in a way the repository allows: ${name}; a merge whose answer was lost closes its card and is made once`, async () => {
    const w = await built({}, [cardOf(1), cardOf(2, { blockedBy: [1] })]);
    try {
      Object.assign(w, o);
      w.loses = true;
      await w.answer(1, 'bless');
      await w.settle();
      assert.strictEqual(w.at(1), 'closed', w.words(1) + w.lines.join('\n'));
      assert.match(w.words(1), /Its work is in `main` already: (its commit|each change of its branch) /);
      const parents = sh(['log', '-1', '--format=%P', 'main'], w.git).split(' ');
      assert.strictEqual(parents.length, said);
      // The card that waited for it is built on the new base, and goes in the same way.
      await w.answer(2, 'bless');
      await w.settle();
      assert.strictEqual(w.at(2), 'closed', w.words(2));
      assert.deepStrictEqual(w.main(), ['ER1.1.txt', 'ER1.2.txt', 'shared.txt']);
      assert.match(w.words(2), /Merged into `main` as/);
      assert.doesNotMatch(w.words(2), /moved in the same moment/);
    } finally { await w.close(); }
  });
}

for (const only of ['merge', 'squash']) {
  test(`R5.w: after a ${only} the main branch holds the bless, and the checkpoints of the branch once more or as they were`, async () => {
    const w = await built();
    try {
      w.only = [only];
      await w.answer(1, 'bless');
      await w.settle();
      assert.strictEqual(w.at(1), 'closed', w.words(1));
      const [top, ...rest] = sh(['log', '--format=%(trailers:only,unfold)%x1e', 'main'], w.git).split('\x1e').map((x) => x.trim());
      const mark = 'SE-Step: 6.1\nSE-Inputs: i-ER1.1\nSE-Output: o-ER1.1';
      assert.match(top, new RegExp(`(^|\\n)${only === 'squash' ? `${mark}\\n` : ''}SE-Issue: \\S+#1\\nSE-Blessed: person \\S+Z(\\n|$)`));
      assert.strictEqual(top.includes('SE-Step'), only === 'squash');
      assert.strictEqual(rest.some((x) => x.includes('SE-Version: 9')), only === 'merge', 'a squash has no commit of the branch');
    } finally { await w.close(); }
  });
  test(`R5.ac: the ${only} of a build that a person notices carries its release note, and Git reads it; that of another build carries none`, async () => {
    const w = await built({ settings: 'by_rule: "off"\n', files: { 'flow.yaml': 'batch: "off"\nvisible: "ER1.1.txt !ER1.2.txt"\n' } }, [cardOf(1), cardOf(2)]);
    try {
      w.only = [only];
      const note = () => sh(['log', '-1', '--format=%(trailers:key=Release-Note,valueonly)', 'main'], w.git);
      await w.answer(1, 'bless');
      await w.settle();
      assert.strictEqual(w.at(1), 'closed', w.words(1));
      assert.strictEqual(note(), 'a person who sees an error of notes or the log finds its cause by searching the ID (ER1.1)');
      await w.answer(2, 'bless');
      await w.settle();
      assert.deepStrictEqual([w.at(2), note()], ['closed', '']);
    } finally { await w.close(); }
  });
}

test('R5.o: with no way of merging left, each output waits for the person with the reason', async () => {
  const w = await built();
  try {
    w.branchRules = [{ type: 'merge_queue' }];
    await w.answer(1, 'bless');
    await w.settle();
    assert.match(w.words(1), /Waits for you: Merge its pull request yourself \(https:\S*\): no way of merging is left to the tool, for main has a merge queue/);
  } finally { await w.close(); }
});

// A stand-in where outputs wait, and hands that put work into main as people do.
async function held(n, more = {}) {
  const w = await built({ settings: 'merge: "off"\n' }, Array.from({ length: n }, (_, i) => cardOf(i + 1)));
  const git = (...a) => sh(a, w.git);
  w.tips = Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, w.tip(`work/ER1.${i + 1}`)]));
  const onto = (tree, words, ...parents) => { const c = git('commit-tree', tree, ...[w.tip('main'), ...parents].flatMap((p) => ['-p', p]), '-m', words); git('update-ref', 'refs/heads/main', c); return c; };
  w.squash = (i, words, tip = w.tips[i]) => onto(git('merge-tree', '--write-tree', w.tip('main'), tip).split('\n')[0], words);
  w.back = (commit, words) => onto(git('rev-parse', `${commit}^1^{tree}`), words);
  w.empty = (words) => onto(git('rev-parse', 'main^{tree}'), words);
  w.gone = (i) => git('update-ref', '-d', `refs/heads/work/ER1.${i}`);
  w.mergedAs = (i, sha, head = w.tips[i]) => { w.mergedPulls[w.pulls.indexOf(`work/ER1.${i}`)] = { head, at: '2026-12-20T10:00:00Z', sha }; };
  w.judged = async () => (await runFlow(TEXT['flow-merge.yml'].replace('node "$FLOW" run --job merge', 'FLOW_MERGE=on node "$FLOW" run --job merge'), { world: w, runId: 'held', beside: true })).jobs.merge.log;
  return w;
}
const where = (w, n, paths) => { w.issues[n].body = w.issues[n].body.replace(/^where: .*$/m, `where: [${paths}]`); };

test('R5.o: an output whose work the base holds already is never built again: by git, by its merged pull request, by later changes over it; only one with nothing for it goes back', async () => {
  const w = await held(4);
  try {
    // 1: squashed by hand. 2: through its pull request, the branch is gone. 3: in a bigger package, and changed since. 4: nowhere.
    w.squash(1, 'One');
    w.mergedAs(2, w.squash(2, 'Two'));
    w.squash(3, 'A package');
    add(w, 'main', 'ER1.3.txt');
    for (const n of [2, 4]) w.gone(n);
    const log = await w.judged();
    assert.match(log, /#1: the base holds its work already: each change of its branch \(\w{7}\) is in it/);
    assert.match(log, /#2: the base holds its work already: its pull request #3\d was merged on 2026-12-20/);
    assert.match(log, /#3: the base holds its work already: each file of its branch stood in it as the branch left it \(\w{7}\)/);
    assert.deepStrictEqual([1, 2, 3].map((n) => w.at(n)), [OUTPUT, OUTPUT, OUTPUT], 'the yes is still the person\'s');
    assert.match(w.words(4), /\*\*Sent back by the tool\*\*[\s\S]*it has no branch/);
    for (const n of [1, 2, 3]) await w.answer(n, 'bless');
    await w.judged();
    assert.deepStrictEqual([1, 2, 3].map((n) => w.at(n)), ['closed', 'closed', 'closed']);
  } finally { await w.close(); }
});

// Outputs of builds that changed nothing: the branch of each has the files of main. `before` gives what main gets first: the commit that the
// Implementation of each names, by number.
async function none(n, before, more = {}) {
  const cards = Array.from({ length: n }, (_, i) => cardOf(i + 1, { plain: true }));
  // The first has notes of its worker, and no question.
  cards[0].body = cardOf(1).body.replace(/\| OP3 [^\n]*\n/, '');
  const w = await built({ settings: 'merge: "off"\n', ...more }, cards);
  const git = (...a) => sh(a, w.git);
  const [early, late] = [['bless-with-changes', 'Why was it not set right?'], ['bless', '']];
  const named = before(w, git);
  for (let k = 1; k <= n; k += 1) {
    const [was, c] = [w.tip(`work/ER1.${k}`), git('commit-tree', git('rev-parse', 'main^{tree}'), '-p', w.tip(`work/ER1.${k}`), '-p', w.tip('main'), '-m', 'Take main in: its files stand')];
    git('update-ref', `refs/heads/work/ER1.${k}`, c);
    where(w, k, `came-${k}.txt`);
    if (named[k]) w.issues[k].body = w.issues[k].body.replace('## Implementation\n', `## Implementation\n\nIn the base already: ${named[k].slice(0, 9)}.\n`);
    const [act, text] = k === 1 ? early : late;
    for (const x of w.issues[k].notes) {
      x.body = x.body.split(was).join(c);
      // The text has another `where`, so the yes to the design is given anew.
      if (/se:answer .*"tab":"input"/.test(x.body)) x.body = require('../src/template/bless.js').record({ tab: 'input', act, body: w.issues[k].body, text });
    }
  }
  w.judged = async () => (await runFlow(TEXT['flow-merge.yml'].replace('node "$FLOW" run --job merge', 'FLOW_MERGE=on node "$FLOW" run --job merge'), { world: w, runId: 'none', beside: true })).jobs.merge.log;
  return w;
}
// A commit on main with one more file, and words of its own.
const brings = (w, git, file, words, env = {}) => { add(w, 'main', file); const c = require('node:child_process').spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit-tree', 'main^{tree}', '-p', 'main^1', '-m', words], { cwd: w.git, encoding: 'utf8', env: { ...process.env, ...env } }).stdout.trim(); git('update-ref', 'refs/heads/main', c); return c; };

test('R5.o: a hand-in that changes nothing, whose work main got since, is closed by the rule and asks the person nothing; with nothing in main a worker gets it back; their yes to one closes it, and asks for no pull request', async () => {
  const w = await none(4, (x, git) => {
    const c = { 1: brings(x, git, 'came-1.txt', 'Another package, for @somebody (#12) ![x](y)'), 3: brings(x, git, 'came-3.txt', 'Three') };
    // Work in the files of #2 that its worker does not name.
    brings(x, git, 'came-2.txt', 'Something else');
    return c;
  });
  try {
    await w.answer(3, 'bless');
    await w.answer(4, 'bless');
    const log = await w.judged();
    assert.match(log, /#1: closed by the rule: it changes nothing, and commit [0-9a-f]{7,} \("Another package, for {1,2}somebody[^@#!]*"\) changed came-1\.txt/);
    assert.match(log, /#2: goes back to a worker: it changes nothing, and its Implementation names no commit that has its work/);
    for (const n of [3, 4]) assert.match(log, new RegExp(`#${n}: It changes no file, ${n === 3 ? 'and its work is in `main` already: commit' : 'so there is nothing to merge'}`), log);
    assert.deepStrictEqual([1, 2, 3, 4].map((n) => w.at(n)), ['closed', 'se:sent-back', 'closed', 'closed'], log);
    assert.match(w.words(1), /Accepted by the rule: it changes nothing, so there is nothing to read\. The person blessed its design[^]*What the worker did on its own, to read later:[^]*\n- DV1: [^]*Its work is in `main` already: commit [0-9a-f]{7} /);
    assert.doesNotMatch(w.words(1) + w.words(3) + w.words(4), /Waits for you/);
  } finally { await w.close(); }
});

test('R5.o: no hand-in without a change is closed by a commit that was taken out again, is older than the issue, is elsewhere, or is not in main; and by_rule keeps its files for the person', async () => {
  const old = { GIT_COMMITTER_DATE: '2020-01-01T00:00:00Z' };
  const w = await none(6, (x, git) => {
    const out = brings(x, git, 'came-1.txt', 'One');
    // Taken out through a merge: its words say nothing of a revert. Then somebody else touches another file.
    git('update-ref', 'refs/heads/main', git('commit-tree', `${out}^1^{tree}`, '-p', 'main', '-m', 'Merge pull request #51 from o/tidy'));
    const c = { 1: out, 2: brings(x, git, 'came-2.txt', 'Two', old), 3: brings(x, git, 'elsewhere.txt', 'Three') };
    c[4] = git('commit-tree', 'main^{tree}', '-p', 'main', '-m', 'Nobody merged it');
    c[5] = brings(x, git, 'came-5.txt', 'Five');
    c[6] = brings(x, git, 'came-6.txt', 'Six');
    return c;
  }, { settings: 'merge: "off"\nby_rule: "** !came-5.txt"\nmax_workers: 9\n' });
  try {
    const log = await w.judged();
    for (const n of [1, 2, 3, 4]) assert.match(log, new RegExp(`#${n}: goes back to a worker: it changes nothing`), log);
    assert.deepStrictEqual([5, 6].map((n) => w.at(n)), ['se:wait-output', 'closed'], log);
  } finally { await w.close(); }
});

test('R5.o: no yes closes a hand-in without a change whose work was taken out again: by a revert of its commit, or of the merge that brought it in, with later work over it', async () => {
  const w = await none(3, (x, git) => {
    const back = (what, tree) => git('update-ref', 'refs/heads/main', git('commit-tree', tree, '-p', 'main', '-m', `Out again\n\nThis reverts commit ${what}.`));
    // 1: its number is in the words, and its worker names nothing.
    const one = brings(x, git, 'came-1.txt', 'ER1.1: the work (#1)');
    back(one, `${one}^1^{tree}`);
    // 2: a branch, its merge, the revert of the merge, and then another work on the same file.
    const was = x.tip('main'), two = brings(x, git, 'came-2.txt', 'Two');
    const m = git('commit-tree', `${two}^{tree}`, '-p', was, '-p', two, '-m', 'Merge pull request #52 from o/two');
    git('update-ref', 'refs/heads/main', m);
    back(m, `${was}^{tree}`);
    add(x, 'main', 'came-2.txt', 'main:shared.txt');
    return { 2: two };
  });
  try {
    // 3: a commit that the text names, but not as the one that has the work.
    w.issues[3].body = w.issues[3].body.replace('## Implementation\n', `## Implementation\n\nBuilt on main at ${w.tip('main')}.\n`);
    await w.answer(1, 'bless');
    await w.answer(2, 'bless');
    const log = await w.judged();
    assert.deepStrictEqual([1, 2, 3].map((n) => w.at(n) === 'closed'), [false, false, false], log);
    assert.match(w.words(2), /commit [0-9a-f]{7} takes out the merge that brought it in/);
    assert.match(log, /#3: goes back to a worker: it changes nothing/);
  } finally { await w.close(); }
});

test('R5.o: words alone prove nothing: a commit that names the card counts only where it changes the card\'s files, and no yes closes on it by itself', async () => {
  const w = await held(3);
  try {
    // 1: a design commit names it. 2: a commit names it and changes what it is about. 3: the same, and it was taken out again.
    for (const n of [1, 2, 3]) where(w, n, `ER1.${n}.txt`);
    w.empty('ER1.1: the blessed design (#1)');
    w.squash(2, 'Two parts (#2)');
    w.back(w.squash(3, 'Three (#3)'), 'Back');
    w.mergedAs(3, w.tip('main'), 'f'.repeat(40));
    for (const n of [1, 2, 3]) w.gone(n);
    const log = await w.judged();
    assert.match(log, /#1: not proven, look by hand: only words speak for it: "ER1\.1: the blessed design/);
    assert.match(log, /#2: the base holds its work already: commit \w{7} names the card and changes ER1\.2\.txt/);
    assert.match(log, /#3: not proven, look by hand: commit \w{7} names the card, and the base lacks what the card added: ER1\.3\.txt \(taken out by \w{7}: "Back"\)/, 'more than that its pull request was merged at another commit');
    assert.deepStrictEqual([1, 2, 3].map((n) => w.at(n)), [OUTPUT, OUTPUT, OUTPUT], 'nothing is built again, nothing closes');
    for (const n of [1, 2]) await w.answer(n, 'bless');
    assert.match(await w.judged(), /#1: not proven[\s\S]*|#2: the base holds/);
    assert.deepStrictEqual([1, 2].map((n) => w.at(n)), ['se:output-blessed', 'se:output-blessed']);
  } finally { await w.close(); }
});

test('R5.o: work in a file that was moved since the card was made is the card\'s work; work in any other file is not', async () => {
  const w = await held(2);
  try {
    const mine = tmp();
    sh(['clone', '-q', '-b', 'main', `file://${w.git}`, mine]);
    const put = (words, files) => {
      for (const [f, text] of Object.entries(files)) { const at = path.join(mine, f); if (text === null) fs.rmSync(at); else { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, text); } }
      sh(['add', '-A'], mine); sh(['commit', '-q', '-m', words], mine); sh(['push', '-q', 'origin', 'main'], mine);
    };
    const text = Array.from({ length: 20 }, (_, i) => `line ${i}\n`).join('');
    put('The two files', { 'old/one.txt': text, 'old/two.txt': text.toUpperCase(), 'other.txt': 'x\n' });
    put('Move them', { 'old/one.txt': null, 'old/two.txt': null, 'new/one.txt': text, 'new/two.txt': text.toUpperCase() });
    put('ER1.1: it counts (#1)', { 'new/one.txt': `${text}more\n` });
    put('ER1.2: it counts (#2)', { 'other.txt': 'y\n' });
    where(w, 1, 'old/one.txt');
    where(w, 2, 'old/two.txt');
    for (const n of [1, 2]) w.gone(n);
    const log = await w.judged();
    assert.match(log, /#1: the base holds its work already: commit \w{7} names the card and changes new\/one\.txt/);
    assert.match(log, /#2: not proven, look by hand: only words speak for it/);
  } finally { await w.close(); }
});

test('R5.o: held means now: work that was merged and taken out again closes no card, whichever way it came in', async () => {
  const w = await held(3);
  try {
    // 1: a merge commit. 2: a squash through the pull request. 3: a squash that only the files tell.
    const one = sh(['commit-tree', sh(['merge-tree', '--write-tree', w.tip('main'), w.tips[1]], w.git), '-p', w.tip('main'), '-p', w.tips[1], '-m', 'One'], w.git);
    sh(['update-ref', 'refs/heads/main', one], w.git);
    w.back(one, 'Out');
    const two = w.squash(2, 'Two');
    w.mergedAs(2, two);
    w.back(two, 'Out');
    w.back(w.squash(3, 'Three'), 'Out');
    for (const n of [1, 2, 3]) await w.answer(n, 'bless');
    const log = await w.judged();
    // The yes would wait for good, so each comes back to the person, with the reason on the issue (R5.af).
    for (const n of [1, 2, 3]) assert.match(log, new RegExp(`#${n}: waits for the person\\. Your yes changes nothing here`), log);
    for (const n of [1, 2]) assert.match(w.words(n), new RegExp(`Send it back if it is to be built again[\\s\\S]*it was taken out again: ER1\\.${n}\\.txt is as it was before`));
    assert.deepStrictEqual([1, 2, 3].map((n) => w.at(n)), [OUTPUT, OUTPUT, OUTPUT]);
  } finally { await w.close(); }
});

test('R5.o, R5.af: a check that gives no verdict leaves the yes, says so once on the issue, and the next look tries again', async () => {
  const w = await built();
  try {
    w.check = () => (w.merging() ? 'cancelled' : 'success');
    await w.answer(1, 'bless');
    for (let i = 0; i < 2; i += 1) { w.dispatch('flow-merge.yml', 'main'); await w.work(); }
    assert.strictEqual(w.at(1), 'se:output-blessed');
    assert.strictEqual(w.words(1).match(/Your yes stands\. The check of the merge gave no answer \(cancelled\)/g).length, 1, w.words(1));
    w.check = () => 'success';
    w.dispatch('flow-merge.yml', 'main'); await w.work();
    assert.strictEqual(w.at(1), 'closed', w.words(1));
  } finally { await w.close(); }
});

test('R5.o: runner_check_jobs names the jobs that decide; another red one holds up nothing, and the comment names it; a check that GitHub shows late is no refusal', async () => {
  const w = await built({ settings: 'runner_check_jobs: ["real (ubuntu-latest, 22)", check]\n' });
  try {
    w.jobs = (r) => [{ id: r.id, name: 'real (ubuntu-latest, 22)', conclusion: 'success', steps: [] }, { id: r.id, name: 'check', conclusion: 'success', steps: [] }, { id: r.id, name: 'windows', conclusion: 'failure', steps: [{ name: 'Tests', conclusion: 'failure' }] }];
    w.check = () => 'failure';
    w.late = 1;
    await w.answer(1, 'bless');
    await w.settle();
    assert.strictEqual(w.at(1), 'closed', w.words(1));
    assert.strictEqual(w.late, 0);
    assert.match(w.words(1), /The check was green .*Red, and not required \(runner_check_jobs\): windows: Tests\./);
    assert.deepStrictEqual([...new Set(w.statuses.map((s) => s.context))].sort(), ['check', 'real (ubuntu-latest, 22)']);
  } finally { await w.close(); }
});

// A command of the tool in the project, with the rights of the job that merges.
const says = async (w, command) => (await runFlow(TEXT['flow-merge.yml'].replace('node "$FLOW" run --job merge', `node "$FLOW" ${command}`), { world: w, runId: 'says', beside: true })).jobs.merge.log;
const merges = (w) => says(w, 'run --job merge');

test('R5.o: a yes with changes waits for the integrator, who says what became of the words: then it is merged, or a worker gets it; a text that changed after the yes is not merged', async () => {
  const w = await built({}, [cardOf(1), cardOf(2), cardOf(3)]);
  try {
    await w.answer(1, 'bless', { text: 'I do not understand this one. Let us talk about it.' });
    await w.answer(3, 'bless', { text: 'Name the file after the part.' });
    await w.settle();
    assert.deepStrictEqual([w.at(1), w.at(3), w.main()], ['se:output-blessed', 'se:output-blessed', ['shared.txt']]);
    assert.doesNotMatch(w.words(1) + w.words(3), /Sent back/);
    assert.match(w.lines.join('\n'), /#1: blessed with changes: it goes on when the integrator says what became of the words/);
    assert.match(await says(w, 'words 1 --json'), /nothing says what became of the words/);
    await says(w, 'words 1 --became "They ask for a talk: it stands on the list of the next retro."');
    await says(w, 'words 3 --became "The file gets the name of its part." --work');
    assert.strictEqual(w.at(3), 'se:sent-back');
    assert.match(w.words(3), /\*\*Sent back by the tool\*\*[\s\S]*with the words: "Name the file after the part\."[\s\S]*What is to do: The file gets the name of its part\./);
    await w.settle();
    assert.deepStrictEqual([w.at(1), w.at(3)], ['closed', OUTPUT]);
    assert.match(w.words(1), /Your yes stands\. It came with the words: "I do not understand this one\. Let us talk about it\."\n\nWhat became of them: They ask for a talk/);
    await w.answer(2, 'bless');
    w.issues[2].body = w.issues[2].body.replace('done: 14 errors carry IDs', 'done: 13 errors carry IDs');
    await w.settle();
    assert.strictEqual(w.at(2), OUTPUT);
    assert.match(w.words(2), /Waits for you: Read its output again and bless it: its text has changed since your yes\./);
  } finally { await w.close(); }
});

test('R5.o: the words of a yes that an older tool sent back for are settled the same way, unless the text, the branch or a person has moved on', async () => {
  const w = await built({}, [cardOf(1), cardOf(2), cardOf(3), cardOf(4)]);
  try {
    for (const n of [1, 2, 3, 4]) {
      await w.answer(n, 'bless', { text: 'Let us talk.' });
      const i = w.issues[n];
      i.notes.push({ id: 5000 + n, body: require('../src/template/bless.js').record({ tab: 'output', act: 'send-back', by: 'tool', body: i.body, text: 'The person blessed this output with changes. Make them, and hand it in again:\n\n> Let us talk.' }), author_association: 'NONE', user: { login: 'github-actions[bot]' }, created_at: new Date().toISOString() });
      i.labels = [{ name: 'se:package' }, { name: 'se:sent-back' }];
    }
    w.issues[2].body = w.issues[2].body.replace('done: 14 errors', 'done: 13 errors');
    add(w, 'work/ER1.3', 'late.txt');
    w.issues[4].notes.push({ id: 6000, body: require('../src/template/bless.js').record({ tab: 'output', act: 'send-back', body: w.issues[4].body, text: 'No.' }), author_association: 'OWNER', user: { login: 'person' }, created_at: new Date().toISOString() });
    const said = [];
    for (const n of [1, 2, 3, 4]) said.push(await says(w, `words ${n} --became "A talk."`));
    assert.deepStrictEqual([1, 2, 3, 4].map((n) => w.at(n)), ['se:output-blessed', 'se:sent-back', 'se:sent-back', 'se:sent-back'], said.join('\n'));
    assert.match(said[2], /the branch of #3 has changed since the yes/);
    // Its words wait until they are settled, and a worker gets it with what they ask for.
    const start = async () => { const t = await says(w, 'round --json'); return JSON.parse(t.slice(t.indexOf('\n{\n') + 1)); };
    assert.deepStrictEqual((await start()).words.map((x) => [x.card, x.words]), [[3, 'Let us talk.']]);
    await says(w, 'words 3 --became "Take the late file out." --work');
    assert.match(w.words(3), /What the words of the person ask for: Take the late file out\.\n\nThey wrote: "Let us talk\."/);
    assert.deepStrictEqual((await start()).words, []);
    const log = await merges(w);
    assert.strictEqual(w.at(1), 'closed', log + w.words(1));
  } finally { await w.close(); }
});

test('R5.o: a red check runs its failed jobs once more before anybody hears of it; green then, it is merged, and the comment names what was red', async () => {
  const w = await built();
  try {
    w.check = (ref, sha, attempt) => (attempt > 1 ? 'success' : 'failure');
    await w.answer(1, 'bless');
    await w.settle();
    assert.strictEqual(w.at(1), 'closed', w.words(1));
    assert.doesNotMatch(w.words(1), /Sent back/);
    assert.match(w.words(1), /Red once, and green when the tool started it again: check: Tests\./);
  } finally { await w.close(); }
});

test('R5.o: the tool takes its send-back for a red check back where the same run is green later, on the same text and commit; else a worker keeps it', async () => {
  const w = await built({}, [cardOf(1), cardOf(2), cardOf(3), cardOf(4)]);
  try {
    w.check = () => 'failure';
    for (const n of [1, 2, 3, 4]) await w.answer(n, 'bless');
    await merges(w);
    assert.deepStrictEqual([1, 2, 3, 4].map((n) => w.at(n)), Array(4).fill('se:sent-back'), w.words(1));
    assert.match(w.words(1), /is red: \S+, also after its failed jobs ran once more/);
    // Somebody started the failed jobs again. 1: all is as it was. 2: its text has changed. 3: its branch has. 4: the person keeps it.
    const runOf = (n) => w.runs.find((r) => w.words(n).includes(r.html_url));
    w.issues[4].labels.push({ name: 'se:with-person' });
    for (const n of [1, 2, 3, 4]) Object.assign(runOf(n), { run_attempt: 3, conclusion: 'success' });
    w.issues[2].body = w.issues[2].body.replace('done: 14 errors', 'done: 13 errors');
    add(w, 'work/ER1.3', 'late.txt');
    const said = await says(w, 'round --json');
    assert.deepStrictEqual([1, 2, 3, 4].map((n) => w.at(n).includes('se:output-blessed')), [true, false, false, false], said);
    assert.match(w.words(1), /Your yes stands\. The check of the merge was red once, and is green now on the same commit/);
    w.check = () => 'success';
    await merges(w);
    assert.strictEqual(w.at(1), 'closed', w.words(1));
  } finally { await w.close(); }
});

test('R5.o: a base that moves while the check runs is merged and checked again, so main never holds what no check saw', async () => {
  const w = await built();
  try {
    let moved = 0;
    w.check = (ref) => { if (w.merging() && moved < 2) { moved += 1; w.checks.push({ sha: add(w, 'main', `other${moved}.txt`), conclusion: 'success' }); } return 'success'; };
    await w.answer(1, 'bless');
    await w.settle();
    assert.strictEqual(w.at(1), 'closed');
    assert.match(w.lines.join('\n'), /main moved while the check ran; again with the newest/);
    assert.strictEqual(w.checks.filter((c) => c.ref === 'work/ER1.1').length, 4, 'one of the hand-in, three of the merge');
    w.checked();
  } finally { await w.close(); }
});

test('R5.o, R5.a: the tool merges nothing the person did not bless, takes a yes back while the check runs, and leaves a main it may not write to the person', async () => {
  const w = await built({}, [cardOf(1), cardOf(2)]);
  try {
    // The label alone, with no word of the person, is no yes.
    w.issues[1].labels = [{ name: 'se:package' }, { name: 'se:output-blessed' }];
    w.issues[1].updated_at = new Date(Date.now() + 1000).toISOString();
    await w.look();
    assert.deepStrictEqual([w.at(1), w.main()], [OUTPUT, ['shared.txt']]);
    assert.match(w.words(1), /Waits for you: Read its output again and bless it/);
    // The person sends it back while the check runs.
    w.check = (ref) => { if (ref === 'work/ER1.2' && w.merging()) Object.assign(w.issues[2], { labels: [{ name: 'se:package' }, { name: 'se:sent-back' }] }); return 'success'; };
    await w.answer(2, 'bless');
    w.dispatch('flow-merge.yml', 'main');
    await w.work(1);
    assert.deepStrictEqual(w.main(), ['shared.txt']);
    assert.match(w.lines.join('\n'), /#2: it has changed while the check ran; left as it is/);
    // GitHub refuses the merge: a rule of the branch the tool cannot meet.
    w.queue = [];
    w.check = () => 'success';
    w.rules = { refuses: 'At least 1 approving review is required.' };
    await w.answer(1, 'bless');
    await w.settle();
    // Two builds ran side by side, so either may have opened its pull request first; each opened one.
    assert.deepStrictEqual([...w.pulls].sort(), ['work/ER1.1', 'work/ER1.2']);
    assert.match(w.words(1), new RegExp(`Waits for you: Merge its pull request yourself \\(https:\\S*/${31 + w.pulls.indexOf('work/ER1.1')}\\): GitHub does not let the tool do it\\.[\\s\\S]*approving review`));
  } finally { await w.close(); }
});

test('R7.g, R3.f: a day in which nothing runs: a dead claim, a blessed output whose merge was lost and a ready card all go on at the next round', async () => {
  const w = await built({}, [cardOf(1), cardOf(2), cardOf(3)]);
  try {
    await w.answer(1, 'bless');
    // GitHub loses everything that waits; a run died with its claim on the card, and nobody noticed.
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

test('R5.o: a rule of main that asks for the check and for the newest base holds for the tool, and the tool meets it; it names no check that did not run', async () => {
  const w = await built({}, [cardOf(1), cardOf(2)]);
  try {
    w.rules = { check: 'check', strict: true };
    await Promise.all([1, 2].map((n) => w.answer(n, 'bless')));
    await w.settle();
    assert.deepStrictEqual([w.at(1), w.at(2)], ['closed', 'closed'], w.words(1));
    w.checked();
    // Another check that the rule asks for is not the tool's to report.
    w.issues[3] = cardOf(3);
    await w.look();
    await w.answer(3, 'bless');
    await w.settle();
    w.rules.check = 'security';
    await w.answer(3, 'bless');
    await w.settle();
    assert.strictEqual(w.at(3), OUTPUT);
    assert.match(w.words(3), /GitHub does not let the tool do it\.[\s\S]*Required status check \?security\? is expected/);
    assert.deepStrictEqual([...new Set(w.statuses.map((s) => s.context))], ['check']);
  } finally { await w.close(); }
});

test('R5.o: with no rule on main, a base that moves in the moment of the merge gets the check once more, and the card says so', async () => {
  const w = await built();
  try {
    w.onMerge = () => { w.onMerge = null; add(w, 'main', 'late.txt'); };
    await w.answer(1, 'bless');
    await w.settle();
    assert.strictEqual(w.at(1), 'closed');
    assert.match(w.words(1), /`main` moved in the same moment, so the check runs once more on `main`/);
    assert.strictEqual(w.checks.filter((c) => c.ref === 'main').length, 1);
  } finally { await w.close(); }
});

test('R5.o: no more cards wait for a rework at once than max_workers, and the others get theirs after', async () => {
  const cards = [1, 2].map((n) => { const c = cardOf(n, { plain: true, labels: ['se:wait-output'] }); c.body = c.body.replace('| yes | | Met:', '| partly | | Met:'); return c; });
  const w = await rehearsal(cards, { settings: 'max_workers: 1\n' });
  try {
    await w.look();
    assert.match(w.lines.join('\n'), /goes back to a worker later, 1 cards wait for their rework already \(max_workers is 1\)/);
    for (const n of [1, 2]) assert.match(w.words(n), /Waits for you: A worker had it once more/, `#${n}:\n${w.log.join('\n')}`);
  } finally { await w.close(); }
});

test('R5.o: a check that is not green goes back to a worker before the person sees it, once; the second time it waits with one sentence', async () => {
  const card = cardOf(1, { plain: true });
  card.body = card.body.replace('| yes | | Met:', '| partly | | Met:');
  card.labels.push({ name: 'se:with-person' });
  const w = await rehearsal([card]);
  try {
    // The design is there already, and its mark is the tool's.
    w.issues[1].labels = [{ name: 'se:package' }, { name: 'se:wait-input' }];
    await w.answer(1, 'bless');
    await w.settle();
    assert.strictEqual(w.at(1), OUTPUT, w.log.join('\n'));
    assert.strictEqual(w.words(1).match(/\*\*Sent back by the tool\*\*/g).length, 1);
    assert.match(w.words(1), /Not ready for the person: M1 is not green \(partly: /);
    assert.match(w.words(1), /Waits for you: A worker had it once more, and a check of it is still not green\./);
    assert.deepStrictEqual(w.main(), ['shared.txt']);
    await w.answer(1, 'bless');
    await w.settle();
    assert.strictEqual(w.at(1), 'closed', 'the person takes it as it is');
  } finally { await w.close(); }
});

test('R5.o: a check that is not green waits for the person at once where its row says what stands in the way', async () => {
  const card = cardOf(1, { plain: true, labels: ['se:wait-input'] });
  card.body = card.body.replace(/\| yes \| \| Met:[^|]*\|/, '| partly | | Met: the tests. Missing: a run of an agent. In the way: the case needs a paid run. |');
  const w = await rehearsal([card]);
  try {
    await w.answer(1, 'bless');
    await w.settle();
    assert.strictEqual(w.at(1), OUTPUT, w.log.join('\n'));
    assert.doesNotMatch(w.words(1), /Sent back by the tool/);
    assert.match(w.words(1), /Waits for you: A check of it is not green, and its worker says what stands in the way: M1: the case needs a paid run\. Bless it as it is, or send it back with a word on how to go on\./);
    await w.answer(1, 'bless');
    await w.settle();
    assert.strictEqual(w.at(1), 'closed', 'the person takes it as it is');
  } finally { await w.close(); }
});

test('R5.o: a dry run names what the rule would accept and why the others wait, and writes nothing', async () => {
  const w = await built({}, [cardOf(1, { plain: true }), cardOf(2)]);
  try {
    // The rule took the first one already, with no word of the person on its output.
    assert.deepStrictEqual([w.at(1), w.at(2)], ['closed', OUTPUT]);
    const [refs, calls] = [sh(['for-each-ref'], w.git), w.calls.length];
    const dry = TEXT['flow-merge.yml'].replace('--job merge', '--job merge --dry-run');
    const r = await runFlow(dry, { world: w, runId: 'dry', beside: true });
    assert.match(r.jobs.merge.log, /#2: waits for the person: OP3 asks the person/);
    assert.match(w.lines.join('\n'), /::notice title=flow-left::#2: waits for the person: OP3 asks the person/, 'the next round reads it');
    assert.deepStrictEqual(w.calls.slice(calls).filter((c) => !c.startsWith('GET')), []);
    assert.strictEqual(sh(['for-each-ref'], w.git), refs);
  } finally { await w.close(); }
});

test('R5.o, R7.h: the job that merges has the rights for that alone, and no job that runs an agent can write on main', () => {
  const { parse } = require('./actions.js');
  const { jobs } = parse(workflows.merge());
  assert.deepStrictEqual(jobs.merge.permissions, { actions: 'write', contents: 'write', issues: 'write', 'pull-requests': 'read', statuses: 'write' });
  assert.doesNotMatch(workflows.merge(), /secrets\.|id-token/, 'it signs in to nothing');
  assert.strictEqual(parse(workflows.runner()).jobs.work.permissions.contents, 'read');
  assert.match(workflows.merge(), /concurrency:\n {2}group: flow-merge\n {2}cancel-in-progress: false/);
});
