// Provisional work (SPEC R5.y, R5.z), rehearsed with real git: sessions claim and hand in, the integrator runs its one command, the person
// answers, and the job of flow-merge, with the workflow text that setup writes, moves each issue's own work to main.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { github, runFlow, sh, names, OWN } = require('./actions.js');
const { tmp } = require('./tmp.js');
const workflows = require('../src/node/runner/workflows.js');
const acts = require('../src/acts.js');
const act = require('../src/node/act.js');
const template = require('../src/template/index.js');
const versions = require('../src/template/versions.js');
const provisional = require('../src/provisional.js');
const { repository } = require('../src/node/repository.js');
const { shared } = require('../src/node/shared.js');
const { sync } = require('../src/node/provisional.js');
const { fromIssue } = require('../src/card.js');
const { mk, world: plans } = require('./helpers.js');
const pull = require('../src/pull.js');
const { issue, handedIn: body } = require('./fixtures/acts/github.js');

const MERGE = workflows.merge();
const DEV = 'provisional/dev';
const PLAIN = body.replace(/^\| (DV|OP|CH)\d+ .*\n/gm, '').replace('| partly | | Met:', '| yes | | Met:').replace('| ! | In SE:', '| | In SE:');
const ASKS = PLAIN.replace(/(### Open points\n\n\|[^\n]*\n\|[^\n]*\n)/, '$1| OP1 | Which name does the command get? | Two fit. | decision | `count` or `tally` | `count` | |\n');
const DESIGN = (b) => b.slice(0, b.indexOf('## Implementation'));
const bodyOf = (n, asks) => (asks ? ASKS : PLAIN).replace(/ER1\.4/g, `ER1.${n}`).replace(/^blocked_by: .*$/m, 'blocked_by: []').replace(/^where: .*$/m, 'where: [a.txt, b.txt, c.txt, shared.txt]');
const CHOICE = '### Choices\n\n| ID | Choice | Instead of | Why |\n|---|---|---|---|\n| CH1 | OP1: `count` | `tally` | It is the shorter word. |\n\n';
const deciding = (b) => b.replace(/(## Implementation[\s\S]*?)(### Deviations)/, `$1${CHOICE}$2`);

async function start(cards, { setting = 'on' } = {}) {
  const issues = Object.fromEntries(cards.map(({ n, asks, blockedBy = [], state = 'se:wait-input', text }) => [n, { ...issue(n, [state], { title: `Part ${n}`, body: text || DESIGN(bodyOf(n, asks)), blockedBy }), notes: [] }]));
  const w = await github({ issues, files: { 'flow.yaml': `batch: "off"\nmerge: "on"\nprovisional: "${setting}"\nrunner_check: check.yml\nvisible: "README.md"\n`, 'shared.txt': 'one\ntwo\nthree\n' } });
  w.plumbing = true;
  w.tokens.session = { issues: 'write', contents: 'write', 'pull-requests': 'write', actions: 'write' };
  const request = (method, p, b) => new Promise((ok, no) => {
    const r = http.request({ host: '127.0.0.1', port: w.port, path: `/repos/o/r/${p}`, method, headers: { authorization: 'Bearer session' } }, (res) => {
      let t = ''; res.on('data', (d) => { t += d; }); res.on('end', () => { const j = JSON.parse(t); if (res.statusCode < 300) ok(j); else no(Object.assign(new Error(j.message), { status: res.statusCode })); });
    });
    r.on('error', no); r.end(b ? JSON.stringify(b) : undefined);
  });
  const repo = { owner: 'o', name: 'r', full: 'o/r' };
  const tree = tmp();
  sh(['clone', '-q', `file://${w.git}`, tree]);
  const open = () => shared(repository({ tree, repo: 'o/r' }), { base: 'main', branch: DEV });
  const how = { request, repo, shared: open, env: {} };
  const opts = { role: 'agent', base: 'main', provisional: setting, provisional_branch: DEV };
  let nth = 0;
  // A worker writes files on the branch of its claim, in a checkout of its own.
  w.write = (n, files, more = () => {}) => {
    const mine = tmp();
    sh(['clone', '-q', '-b', `work/ER1.${n}`, `file://${w.git}`, mine]);
    more(mine);
    for (const [f, t] of Object.entries(files)) fs.writeFileSync(path.join(mine, f), t);
    sh(['add', '-A'], mine); sh(['commit', '-q', '-m', `Build ${n}, ${nth += 1}`], mine); sh(['push', '-q', 'origin', `work/ER1.${n}`], mine);
  };
  w.claim = (n) => act.run(n, 'pull', { ...opts, by: 'a worker session' }, how);
  w.push = (n, text) => act.run(n, 'push', { ...opts, body: versions.stamp(issues[n].body, text, { date: '2026-12-23', event: 'Built', by: '', what: 'The work.' }), built: { nothing: false, local: () => '' } }, how);
  w.build = async (n, files, text) => { const r = await w.claim(n); w.write(n, files); await w.push(n, text || bodyOf(n)); return r; };
  w.sync = () => sync(open(), { request, repo: 'o/r' });
  w.answer = async (n, name, o = {}) => {
    const i = issues[n];
    const plan = acts.steps(fromIssue(i, { comments: i.notes }), name, { role: 'person', ...o });
    for (const s of plan.steps) {
      await request(s.method, s.path, s.body);
      if (/comments$/.test(s.path)) Object.assign(i.notes[i.notes.length - 1], { author_association: 'OWNER', user: { login: 'person' } });
    }
  };
  w.merge = async () => { const r = await runFlow(MERGE, { world: w, runId: `5${nth += 1}`, beside: true }); assert.strictEqual(r.jobs.merge.result, 'success', r.jobs.merge.log); return r.jobs.merge.log; };
  w.files = (ref) => sh(['ls-tree', '-r', '--name-only', ref], w.git).split('\n').filter((f) => /\.txt$/.test(f));
  w.show = (ref, f) => sh(['show', `${ref}:${f}`], w.git);
  w.at = (n) => (issues[n].state === 'closed' ? 'closed' : names(issues[n]).filter((l) => l !== 'se:package').sort().join(' '));
  w.words = (n) => issues[n].notes.map((c) => c.body).join('\n----\n');
  w.log = (ref) => sh(['log', '--first-parent', '--format=%s', ref], w.git).split('\n');
  return w;
}

test('R5.y, R5.z: a design that waits is built on the shared branch, its worker decides the open points, others build on it, and main gets each issue\'s own work after its bless', async () => {
  const w = await start([{ n: 1, asks: true }, { n: 2, blockedBy: [1] }, { n: 3 }]);
  try {
    const got = await w.claim(1);
    assert.match(got.provisional, /^Provisional: the person has not said yes to its design\. Its branch starts from `provisional\/dev`/);
    assert.strictEqual(w.at(1), 'se:build se:provisional');
    assert.doesNotMatch(w.words(1), /[Bb]lessed/);
    assert.match(sh(['log', '-1', '--format=%s', 'work/ER1.1'], w.git), /the provisional design/);
    await assert.rejects(w.claim(2), /open blockers #1/, 'its blocker is not handed in');
    w.write(1, { 'a.txt': 'a\n' });
    await assert.rejects(w.push(1, bodyOf(1, true)), /open point OP1 of the design .*decide it yourself.*### Choices/s);
    assert.deepStrictEqual(w.log(DEV), ['base'], 'a refused hand-in joins nothing');
    await w.push(1, deciding(bodyOf(1, true)));
    assert.strictEqual(w.at(1), 'se:provisional se:wait-output');
    assert.strictEqual(w.log(DEV)[0], 'Provisional ER1.1 #1');
    assert.match(sh(['log', '-1', '--format=%b', DEV], w.git), /Provisional decisions:\n- OP1: `count`; instead of `tally`; why: It is the shorter word/);

    const two = await w.claim(2);
    assert.match(two.provisional, /it stands on #1, handed in and not merged yet/);
    assert.ok(w.files('work/ER1.2').includes('a.txt'), 'the work it stands on is there');
    w.write(2, { 'a.txt': 'a\nb\n' });
    await w.push(2, bodyOf(2));
    assert.match(w.words(2), /cannot go into main alone\. Bless it together with #1, which must go in first/);
    assert.deepStrictEqual(provisional.firstOf(w.issues[2].notes), [1]);
    await w.build(3, { 'c.txt': 'c\n' });
    assert.deepStrictEqual(provisional.firstOf(w.issues[3].notes), []);
    assert.deepStrictEqual(w.files('main'), ['shared.txt'], 'nothing provisional is in main');

    // No rule accepts it, and no bless of the output alone.
    await w.merge();
    assert.deepStrictEqual([1, 2, 3].map(w.at), Array(3).fill('se:provisional se:wait-output'));
    // One yes for the design, the decisions and the result.
    await w.answer(3, 'bless');
    assert.strictEqual(w.at(3), 'se:output-blessed');
    assert.match(w.words(3), /\*\*Blessed\*\* \(design, its decisions and the output\)/);
    await w.merge();
    assert.strictEqual(w.at(3), 'closed');
    assert.deepStrictEqual(w.files('main'), ['c.txt', 'shared.txt'], 'its own work alone, though its branch held that of #1 and #2');
    // The second of a group waits for the first.
    await w.answer(2, 'bless');
    assert.match(await w.merge(), /#2: waits until what it depends on is merged/);
    await w.answer(1, 'bless');
    await w.merge();
    assert.deepStrictEqual([1, 2].map(w.at), ['closed', 'closed'], w.words(2));
    assert.strictEqual(w.show('main', 'a.txt'), 'a\nb');
    // The shared branch takes main in, and nothing is left on it.
    const r = await w.sync();
    assert.deepStrictEqual(r.live, []);
    assert.strictEqual(sh(['diff', '--stat', 'main', DEV], w.git), '');
  } finally { await w.close(); }
});

test('R5.z: a no takes the work out of the shared branch and names what stands on it; the rework gets its work back, and nothing is built twice', async () => {
  const w = await start([{ n: 1, asks: true }, { n: 2, blockedBy: [1] }]);
  try {
    await w.build(1, { 'a.txt': 'a\n', 'shared.txt': 'ONE\ntwo\nthree\n' }, deciding(bodyOf(1, true)));
    await w.build(2, { 'b.txt': 'b\n', 'shared.txt': 'ONE\ntwo\nTHREE\n' });
    await w.answer(1, 'send back', { lines: { CH1: 'send-back' }, notes: { CH1: 'Take the other option: `tally`' }, built: ['#2'] });
    assert.match(w.words(1), /built on it, so look at them too: #2/);
    assert.strictEqual(w.at(1), 'se:provisional se:sent-back');
    const out = await w.sync();
    assert.match(out.did.join('\n'), /#1 went out of provisional\/dev, for it was sent back\. Look at what stands on it: #2\./);
    assert.deepStrictEqual(w.files(DEV), ['b.txt', 'shared.txt']);
    assert.strictEqual(w.show(DEV, 'shared.txt'), 'one\ntwo\nTHREE');
    assert.deepStrictEqual((await w.sync()).did, [], 'a second run changes nothing');

    await w.claim(1);
    assert.deepStrictEqual(w.files('work/ER1.1'), ['a.txt', 'b.txt', 'shared.txt'], 'the work is back, on the newest shared branch');
    w.write(1, { 'a.txt': 'tally\n' });
    await w.push(1, deciding(bodyOf(1, true)).replace('OP1: `count` | `tally`', 'OP1: `tally` | `count`'));
    assert.strictEqual(w.show(DEV, 'shared.txt'), 'ONE\ntwo\nTHREE');
    for (const n of [1, 2]) await w.answer(n, 'bless');
    await w.merge();
    assert.deepStrictEqual([1, 2].map(w.at), ['closed', 'closed'], w.words(1) + w.words(2));
    assert.strictEqual(w.show('main', 'a.txt'), 'tally');
    assert.strictEqual(w.show('main', 'shared.txt'), 'ONE\ntwo\nTHREE');
  } finally { await w.close(); }
});

test('R4.f, R5.z: a provisional build is held to its design before its work joins; what others did on the shared branch is no change of its own', async () => {
  const w = await start([{ n: 1 }, { n: 2 }]);
  try {
    await w.build(1, { 'a.txt': 'a\n' });
    const at = w.log(DEV).length;
    await w.claim(2);
    w.write(2, { 'b.txt': 'b\n', 'out.txt': 'x\n' });
    await assert.rejects(w.push(2, bodyOf(2)), (e) => /`out\.txt` changed, and `where` does not name it/.test(e.message) && !/a\.txt` changed/.test(e.message));
    assert.strictEqual(w.log(DEV).length, at, 'a refused hand-in joins nothing');
    assert.strictEqual(w.at(2), 'se:build se:provisional');
    w.write(2, {}, (mine) => sh(['rm', '-q', 'out.txt'], mine));
    await w.push(2, bodyOf(2));
    assert.match(w.issues[2].body, /### Changes\n\n- `b\.txt` \+1 -0\n/, 'its own changes alone');
    assert.strictEqual(w.log(DEV)[0], 'Provisional ER1.2 #2');
  } finally { await w.close(); }
});

test('R5.o, R5.z: a blessed work that conflicts with main and is reworked asks for a second yes, and main gets the rework, not the work of before', async () => {
  const w = await start([{ n: 1 }]);
  try {
    await w.build(1, { 'shared.txt': 'ONE\ntwo\nthree\n' });
    const mine = tmp();
    sh(['clone', '-q', `file://${w.git}`, mine]);
    fs.writeFileSync(path.join(mine, 'shared.txt'), 'uno\ntwo\nthree\n');
    sh(['commit', '-q', '-am', 'By hand'], mine); sh(['push', '-q', 'origin', 'main'], mine);
    await w.answer(1, 'bless');
    await w.merge();
    assert.strictEqual(w.at(1), 'se:sent-back', w.words(1));
    await w.claim(1);
    w.write(1, { 'shared.txt': 'ONE uno\ntwo\nthree\n' }, (at) => { try { sh(['merge', '-q', 'origin/main'], at); } catch (e) { /* the files that follow solve it */ } });
    await w.push(1, bodyOf(1));
    await w.merge();
    assert.strictEqual(w.at(1), 'se:wait-output', w.words(1));
    assert.match(w.words(1), /Waits for you: Bless it again: /);
    await w.answer(1, 'bless');
    await w.merge();
    await w.sync();
    await w.merge();
    assert.strictEqual(w.show('main', 'shared.txt'), 'ONE uno\ntwo\nthree', `${w.at(1)}\n${w.words(1)}`);
    assert.strictEqual(w.at(1), 'closed');
  } finally { await w.close(); }
});

test('R5.z: work that a later issue changed stays when it is sent back, and its rework goes on top', async () => {
  const w = await start([{ n: 1 }, { n: 2, blockedBy: [1] }]);
  try {
    await w.build(1, { 'a.txt': 'a\n' });
    await w.build(2, { 'a.txt': 'ab\n' });
    await w.answer(1, 'send back', { text: 'Shorter.' });
    assert.match((await w.sync()).did.join('\n'), /#1 was sent back and stays on provisional\/dev: #2 changed the same lines \(a\.txt\)/);
    await w.claim(1);
    assert.strictEqual(w.show('work/ER1.1', 'a.txt'), 'ab');
    w.write(1, { 'a.txt': 'ab!\n' });
    await w.push(1, bodyOf(1));
    await w.answer(1, 'bless');
    const log = await w.merge();
    assert.match(log, /#1: .*it goes into main after #2: bless it too/s);
    assert.deepStrictEqual(provisional.firstOf(w.issues[1].notes), [2]);
  } finally { await w.close(); }
});

test('R5.z: work whose check is red without the others waits for them as one group, and is not checked again until they are in', async () => {
  const w = await start([{ n: 1 }, { n: 2 }]);
  try {
    await w.build(1, { 'a.txt': 'a\n' });
    await w.build(2, { 'b.txt': 'b\n' });
    w.check = (ref, sha) => { const all = w.files(sha); return all.includes('b.txt') && !all.includes('a.txt') ? 'failure' : 'success'; };
    await w.answer(2, 'bless');
    assert.match(await w.merge(), /#2: its check is red with main alone .*it goes into main after #1: bless it too/);
    const checks = w.checks.length;
    await w.merge();
    assert.strictEqual(w.checks.length, checks);
    assert.strictEqual(w.words(2).match(/Bless it together with #1/g).length, 1);
    await w.answer(1, 'bless');
    await w.merge();
    await w.merge();
    assert.deepStrictEqual([1, 2].map(w.at), ['closed', 'closed']);
    assert.deepStrictEqual(w.files('main'), ['a.txt', 'b.txt', 'shared.txt']);
  } finally { await w.close(); }
});

test('R5.z: work that somebody merged there by hand goes to its issue: its decisions, for one review; then its own work goes to main', async () => {
  const w = await start([{ n: 1, state: 'se:backlog' }, { n: 2 }]);
  try {
    await w.sync();
    const mine = tmp();
    sh(['clone', '-q', '-b', DEV, `file://${w.git}`, mine]);
    const by = (n, file, message) => {
      sh(['checkout', '-q', '-b', `provisional/${n}`, DEV], mine);
      fs.writeFileSync(path.join(mine, file), `${n}\n`);
      sh(['add', '-A'], mine); sh(['commit', '-q', '-m', `Work ${n}`], mine);
      sh(['checkout', '-q', DEV], mine); sh(['merge', '-q', '--no-ff', '-m', message, `provisional/${n}`], mine);
    };
    by(2, 'b.txt', 'Provisional ER1.2 #2');
    by(1, 'a.txt', 'Provisional ER1.1 #1\n\nWhat the owner sees: nothing.\n\nProvisional decisions:\n- The word is `count`; instead of `tally`; why: it is shorter; if no: one line changes.\n- The table stays. Instead of: a list | or text.\n  Why: "one form". With a no: it goes.\n');
    sh(['push', '-q', 'origin', DEV], mine);
    const r = await w.sync();
    assert.match(r.did.join('\n'), /#1 waits for the person, provisional, with 2 decisions from its commit/);
    assert.strictEqual(w.at(1), 'se:provisional se:wait-output');
    const text = w.issues[1].body;
    assert.deepStrictEqual(template.gaps(text, 'wait-output', { trace: null }), []);
    assert.match(text, /\| CH1 \| The word is `count` \| `tally` \| it is shorter\. If no: one line changes \|\n\| CH2 \| The table stays \| a list \\\| or text \| "one form"\. If no: it goes \|/);
    assert.deepStrictEqual((await w.sync()).did, []);
    await w.answer(1, 'bless');
    await w.merge();
    assert.strictEqual(w.at(1), 'closed', w.words(1));
    assert.deepStrictEqual(w.files('main'), ['a.txt', 'shared.txt']);
  } finally { await w.close(); }
});

test('R5.z: a handed-in build with a blessed design joins too, so that others go on; main moves in the meantime', async () => {
  const w = await start([{ n: 1, state: 'se:wait-output', text: bodyOf(1) }, { n: 2, blockedBy: [1] }]);
  try {
    sh(['branch', 'work/ER1.1', 'main'], w.git);
    w.write(1, { 'a.txt': 'a\n' });
    await assert.rejects(w.claim(2), /#2 waits for #1, handed in and not on provisional\/dev.*node flow\.html provisional/);
    assert.match((await w.sync()).did.join('\n'), /#1 joined provisional\/dev/);
    await w.claim(2);
    assert.deepStrictEqual(w.files('work/ER1.2'), ['a.txt', 'shared.txt']);
    const mine = tmp();
    sh(['clone', '-q', `file://${w.git}`, mine]);
    fs.writeFileSync(path.join(mine, 'new.txt'), 'new\n');
    sh(['add', '-A'], mine); sh(['commit', '-q', '-m', 'By hand'], mine); sh(['push', '-q', 'origin', 'main'], mine);
    assert.match((await w.sync()).did.join('\n'), /main came into provisional\/dev/);
    assert.ok(w.files(DEV).includes('new.txt'));
  } finally { await w.close(); }
});

test('R5.y: a branch that holds the provisional work of another issue does not go into main', async () => {
  const w = await start([{ n: 1 }, { n: 2, state: 'se:wait-output', text: bodyOf(2) }]);
  try {
    await w.build(1, { 'a.txt': 'a\n' });
    sh(['branch', 'work/ER1.2', DEV], w.git);
    w.write(2, { 'b.txt': 'b\n' });
    w.issues[2].notes.push({ id: 1, body: `Handed in (wait-output).${require('../src/merge.js').headMark(w.tip('work/ER1.2'))}`, author_association: 'NONE', user: { login: 'github-actions[bot]' }, created_at: new Date().toISOString() });
    w.pulls.push('work/ER1.2');
    await w.answer(2, 'bless');
    assert.match(await w.merge(), /#2: its branch holds the work of #1, which is not in main/);
    assert.deepStrictEqual(w.files('main'), ['shared.txt']);
    // The one command gives it its place, and then its own work goes alone.
    await w.sync();
    await w.merge();
    assert.strictEqual(w.at(2), 'closed', w.words(2));
    assert.deepStrictEqual(w.files('main'), ['b.txt', 'shared.txt']);
  } finally { await w.close(); }
});

test('R5.y: a decision is read however its writer set the stops, and its message reads back as it was', () => {
  const said = provisional.read('Title\n\nWhat the person sees: a word;\na line.\n\nProvisional decisions:\n- A stays. Instead of: B, which goes.\n  Why: "one form", and C. With a no: D.\n- The names pag-007; instead of the names form/... of the design. The register is newer. If no: nothing.\n- E; instead of F. If no: G.\n\nCo-Authored-By: X\n');
  assert.deepStrictEqual(said, { sees: 'a word; a line', decisions: [
    { choice: 'A stays', instead: 'B, which goes', why: '"one form", and C. If no: D' },
    { choice: 'The names pag-007', instead: 'the names form/... of the design', why: 'The register is newer. If no: nothing' },
    { choice: 'E', instead: 'F', why: 'If no: G' },
  ] });
  const text = deciding(bodyOf(1, true));
  assert.deepStrictEqual(provisional.read(provisional.message({ number: 1 }, 'ER1.1', text)).decisions, [{ choice: 'OP1: `count`', instead: '`tally`', why: 'It is the shorter word' }]);
  assert.deepStrictEqual(provisional.read('Title\n\nNo word of it.').decisions, []);
});

test('R5.y: nothing but the bless of the person takes provisional work on: no rule, no close, and an end of the claim puts the design back', async () => {
  const yes = { id: 1, body: require('../src/template/bless.js').record({ tab: 'output', act: 'bless', body: bodyOf(1) }), author_association: 'OWNER', user: { login: 'person' }, created_at: '2026-12-22T10:00:00Z' };
  const card = (state, notes = []) => fromIssue(issue(1, [state, 'se:provisional'], { body: bodyOf(1) }), { comments: notes });
  assert.throws(() => acts.steps(card('se:wait-output'), 'pass', { role: 'tool', text: 'x' }), /is provisional: .*yes of the person/);
  assert.throws(() => acts.steps(card('se:output-blessed', [yes]), 'merge', { role: 'tool', text: 'x', comments: [yes] }), /is provisional/, 'a yes that was not for its design');
  const back = acts.steps(card('se:build'), 'lease ends', { role: 'tool', comments: [], note: 'It ended.' });
  assert.strictEqual(back.to, 'wait-input');
  // A step has no design that could wait: it is ready again.
  const step = fromIssue(issue(1, ['se:build', 'se:provisional'], { body: '---\ntemplate: step\nstep: 5.1\nestimate_min: 5\n---\n# 5.1 x\n' }));
  assert.strictEqual(acts.steps(step, 'lease ends', { role: 'tool', comments: [], note: 'It ended.' }).to, 'ready');
  assert.ok(back.steps.some((s) => s.method === 'DELETE' && /provisional/.test(s.path)));
});

test('R3.b, R5.y: the setting lets a session build a design that waits, never a run of the API box, and never a design for a human or a parked one', () => {
  const on = { provisional: 'on' };
  const cards = [mk(1, ['se:wait-input']), mk(2, ['se:wait-input', 'se:with-person']), mk(3, ['se:wait-input', 'se:parked']), mk(4, ['se:wait-output']), mk(5, ['se:wait-input'], { blockedBy: [4] }), mk(6, ['se:wait-input'], { blockedBy: [1] })];
  const of = (role, section) => pull.order(Object.assign({ role }, plans(cards, section))).order.map((x) => x.card.number).sort();
  assert.deepStrictEqual(of('agent', on), [1, 5]);
  assert.deepStrictEqual(of('runner', on), []);
  assert.deepStrictEqual(of('agent', {}), []);
  // The high mark stops new designs, and no provisional build.
  const more = Array.from({ length: 12 }, (_, i) => mk(10 + i, ['se:wait-output']));
  const o = pull.order(Object.assign({ role: 'agent' }, plans([mk(1, ['se:wait-input']), mk(9, []), ...more], on)));
  assert.deepStrictEqual(o.order.map((x) => x.card.number), [1]);
});
