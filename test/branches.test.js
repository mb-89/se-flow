// The cleanup of branches (SPEC R4.b, R9.d; src/node/branches.js), with real git on bare repositories of this machine. GitHub's
// answers come from a stand-in. What only GitHub can show stands in PLAN.md, "What only a real run shows".
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { sh, github, runFlow } = require('./actions.js');
const { tmp } = require('./tmp.js');
const { issue, body } = require('./fixtures/acts/github.js');
const branches = require('../src/node/branches.js');
const command = require('../src/commands/branches.js');
const workflows = require('../src/node/runner/workflows.js');

const DAY = 86400000;
const OLD = new Date(Date.now() - 9 * DAY).toISOString();
// Commits of nine days ago: what is new stays unless it is named.
const old = (args, cwd, at = OLD) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } });
  assert.strictEqual(r.status, 0, r.stderr);
  return r.stdout.trim();
};
const card = (n, labels) => issue(n, labels, { title: `ER1.${n} Part ${n}`, body: body.replace(/ER1\.4/g, `ER1.${n}`) });

// A repository `git` with a checkout `tree`. main holds the work of `merged`; each of `own` has a commit that main lacks.
// `pushes`: the pushes git took, by the number of refs in each.
function world({ merged = [], own = [], pulls = [], issues = [], settings = {} } = {}) {
  const git = tmp();
  old(['init', '-q', '--bare', '-b', 'main', git]);
  const tree = tmp();
  old(['init', '-q', '-b', 'main', tree]);
  const commit = (text) => old(['commit', '-q', '--allow-empty', '-m', text], tree);
  commit('base');
  for (const b of merged) { commit(`work of ${b}`); old(['update-ref', `refs/heads/${b}`, 'HEAD'], tree); }
  commit('the newest of main');
  for (const b of own) { old(['checkout', '-q', '--detach', 'main'], tree); commit(`own work of ${b}`); old(['update-ref', `refs/heads/${b}`, 'HEAD'], tree); }
  old(['checkout', '-q', 'main'], tree);
  old(['push', '-q', git, 'refs/heads/*:refs/heads/*'], tree);
  for (const b of [...merged, ...own]) old(['update-ref', '-d', `refs/heads/${b}`], tree);
  old(['remote', 'add', 'origin', git], tree);
  const log = path.join(git, 'pushes');
  const hook = (name, text) => fs.writeFileSync(path.join(git, 'hooks', name), `#!/bin/bash\n${text}\n`, { mode: 0o755 });
  hook('pre-receive', `wc -l >> ${log}`);
  const asked = [];
  const request = async (method, p) => {
    asked.push(`${method} ${p}`);
    assert.strictEqual(method, 'GET', 'nothing is written through the API');
    if (p === '/repos/o/r') return { default_branch: 'main' };
    if (/^pulls\?state=open/.test(p)) return pulls;
    if (/^issues\?state=open/.test(p)) return issues;
    throw new Error(`not asked for here: ${p}`);
  };
  const ctx = { tree, repo: 'o/r', request, settings: { runner_base: 'main', provisional_branch: 'provisional/dev', ...settings }, wait: async () => {} };
  const at = (ref) => { const r = spawnSync('git', ['rev-parse', '-q', '--verify', ref], { cwd: git, encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : ''; };
  return {
    git, tree, ctx, request, asked, hook, log,
    heads: () => old(['for-each-ref', '--format=%(refname:lstrip=2)', 'refs/heads'], git).split('\n'),
    tags: () => old(['for-each-ref', '--format=%(refname:lstrip=2)', 'refs/tags'], git).split('\n').filter(Boolean),
    tip: (b) => at(`refs/heads/${b}`), tag: (t) => at(`refs/tags/${t}`),
    pushes: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map(Number) : []),
    // Somebody pushes to a branch.
    move: (b) => { const c = old(['commit-tree', `refs/heads/${b}^{tree}`, '-p', `refs/heads/${b}`, '-m', 'more'], git); old(['update-ref', `refs/heads/${b}`, c], git); return c; },
    look: (names) => branches.look(ctx, names),
    clear: async (names) => branches.remove(ctx, await branches.look(ctx, names)),
  };
}
const pull = (ref, more = {}) => ({ number: 31, head: { ref, repo: { full_name: 'O/R' } }, base: { ref: 'main' }, ...more });
const row = (r, b) => r.branches.find((x) => x.branch === b);
const gone = (r) => r.branches.filter((x) => x.done === 'gone').map((x) => x.branch).sort();

test('R4.b: a branch that main holds goes, with no tag; one with work of its own stays until somebody names it', async () => {
  const w = world({ merged: ['done/1', 'done/2'], own: ['mine'] });
  const r = await w.clear([]);
  assert.deepStrictEqual(gone(r), ['done/1', 'done/2']);
  assert.deepStrictEqual([w.heads(), w.tags()], [['main', 'mine'], []]);
  assert.match(row(r, 'mine').why, /1 commit that main does not have/);
  assert.match(branches.lines(r).join('\n'), /`done\/1` at [0-9a-f]{40}: main holds its work/, 'the commit brings it back');
});

test('R4.b: a named branch with work of its own goes, stands as a tag, and one command brings it back', async () => {
  const w = world({ own: ['mine', 'other'] });
  const was = w.tip('mine');
  const r = await w.clear(['mine']);
  assert.deepStrictEqual([gone(r), row(r, 'mine').tag], [['mine'], 'archive/mine']);
  assert.deepStrictEqual([w.heads(), w.tags(), w.tag('archive/mine')], [['main', 'other'], ['archive/mine'], was]);
  assert.deepStrictEqual(await branches.back(w.ctx, 'mine'), { branch: 'mine', commit: was, tag: 'archive/mine' });
  assert.deepStrictEqual([w.tip('mine'), w.tags()], [was, ['archive/mine']], 'the tag stays');
  w.move('mine');
  await assert.rejects(branches.back(w.ctx, 'mine'), /mine is there already.*expected.*remedy: /, 'newer work is not overwritten');
  await assert.rejects(branches.back(w.ctx, 'never'), /no tag archive\/never.*expected.*remedy: /);
});

test('R4.b: the tag is there before the branch goes: where GitHub refuses the tag, the branch stays', async () => {
  const w = world({ own: ['mine', 'other'] });
  w.hook('update', 'case "$1" in refs/tags/archive/mine) exit 1;; esac');
  const r = await w.clear(['mine', 'other']);
  assert.deepStrictEqual([gone(r), w.heads(), w.tags()], [['other'], ['main', 'mine'], ['archive/other']]);
  assert.match(row(r, 'mine').why, /no tag archive\/mine could be made/);
});

test('R4.b: a tag of that name with another commit stays as it is: the branch gets a tag of its own, and the way back asks which one', async () => {
  const w = world({ own: ['mine'] });
  const first = w.tip('mine');
  await w.clear(['mine']);
  await branches.back(w.ctx, 'mine');
  const second = w.move('mine');
  const r = await w.clear(['mine']);
  const tag = `archive/mine@${second.slice(0, 12)}`;
  assert.deepStrictEqual([gone(r), row(r, 'mine').tag], [['mine'], tag]);
  assert.deepStrictEqual([w.tag('archive/mine'), w.tag(tag)], [first, second], 'both are there');
  await assert.rejects(branches.back(w.ctx, 'mine'), new RegExp(`${first.slice(0, 12)}.*${second.slice(0, 12)}.*remedy: .*--commit`));
  assert.strictEqual((await branches.back(w.ctx, 'mine', first.slice(0, 12))).commit, first);
  assert.strictEqual(w.tip('mine'), first);
  // The same commit again needs no second tag.
  assert.deepStrictEqual([row(await w.clear(['mine']), 'mine').tag, w.tags().length], ['archive/mine', 2]);
});

test('R4.b: the main branch, the shared branch, both branches of an open pull request and the branch of an open issue stay, also when they are named', async () => {
  const names = ['provisional/dev', 'in-review', 'under-it', 'work/ER1.4', 'work/ER1.5', 'work/ER1.6', 'forked'];
  const w = world({
    merged: names, issues: [card(4, ['se:build']), card(5, [])],
    pulls: [pull('in-review', { base: { ref: 'under-it' } }), pull('forked', { head: { ref: 'forked', repo: { full_name: 'x/r' } } }), pull('gone', { head: { ref: 'gone', repo: null } })],
  });
  for (const ask of [[], ['main', ...names]]) {
    const seen = await w.look(ask);
    assert.deepStrictEqual(seen.branches.filter((x) => x.goes).map((x) => x.branch).sort(), ['forked', 'work/ER1.6'], 'a fork has branches of its own');
    assert.match(row(seen, 'in-review').why, /#31 is open/);
    assert.match(row(seen, 'under-it').why, /#31 goes into it/);
    assert.match(row(seen, 'work/ER1.4').why, /#4 is claimed/);
    assert.match(row(seen, 'work/ER1.5').why, /#5 is open/);
    assert.match(row(seen, 'main').why, /work goes into it/);
  }
  await w.clear(['main', ...names]);
  assert.deepStrictEqual(w.heads(), ['in-review', 'main', 'provisional/dev', 'under-it', 'work/ER1.4', 'work/ER1.5']);
});

test('R4.b: a branch at the tip of main, or with a commit of the last day, stays until it is named: a session may use it', async () => {
  const w = world({ merged: ['done'] });
  old(['update-ref', 'refs/heads/just-made', 'refs/heads/main'], w.git);
  // main went on today, twice; one branch began in between.
  for (const b of ['refs/heads/today', '']) {
    old(['update-ref', 'refs/heads/main', old(['commit-tree', 'main^{tree}', '-p', 'main', '-m', 'today'], w.git, new Date().toISOString())], w.git);
    if (b) old(['update-ref', b, 'refs/heads/main'], w.git);
  }
  old(['update-ref', 'refs/heads/at-tip', 'refs/heads/main'], w.git);
  const r = await w.look([]);
  assert.deepStrictEqual(r.branches.filter((x) => x.goes).map((x) => x.branch), ['done', 'just-made']);
  assert.match(row(r, 'at-tip').why, /at the tip of main/);
  assert.match(row(r, 'today').why, /newest commit.*a session may use it/);
  assert.deepStrictEqual((await w.look(['today', 'at-tip'])).branches.filter((x) => x.goes).length, 2);
});

test('R4.b: a branch that moved since the look stays, before the deletion and in the middle of it, and the others go', async () => {
  const w = world({ merged: ['a', 'b', 'c'] });
  const seen = await w.look([]);
  const list = seen.branches.filter((x) => x.goes).map((x) => `${x.branch}:${x.commit}`);
  const moved = w.move('b');
  const late = await w.look(list);
  assert.deepStrictEqual([row(late, 'b').goes, /it moved since the look/.test(row(late, 'b').why)], [false, true]);
  // The look of before, as if the push came right after it.
  const r = await branches.remove(w.ctx, seen);
  assert.deepStrictEqual([gone(r), w.heads(), w.tip('b')], [['a', 'c'], ['b', 'main'], moved]);
  assert.match(row(r, 'b').why, /it moved since the look/);
});

test('R4.b: one push takes them all; one that GitHub refuses among many stops and hides no other', async () => {
  const many = Array.from({ length: 40 }, (_, i) => `done/${i}`);
  const all = world({ merged: many });
  assert.strictEqual(gone(await all.clear([])).length, 40);
  assert.deepStrictEqual(all.pushes(), [40], 'one push for all');
  // A hook for one branch, and one for the whole push, as GitHub's rules may judge either way.
  for (const [name, text] of [['update', '[ "$1" != refs/heads/done/7 ]'], ['pre-receive', 'if grep -q " refs/heads/done/7$"; then echo "a rule holds done/7"; exit 1; fi']]) {
    const w = world({ merged: many });
    w.hook(name, text);
    const r = await w.clear([]);
    assert.deepStrictEqual([gone(r).length, w.heads()], [39, ['done/7', 'main']], name);
    assert.deepStrictEqual([row(r, 'done/7').done, row(r, 'done/7').refused], ['stays', true]);
    assert.match(row(r, 'done/7').why, /GitHub refused it: .*(hook declined|a rule holds done\/7)/);
  }
  // A repository may let only a few refs into one push.
  const few = world({ merged: many });
  few.hook('pre-receive', '[ $(wc -l) -le 5 ]');
  assert.strictEqual(gone(await few.clear([])).length, 40);
});

test('R4.b: a lost connection says so, and the answer tells what is there afterwards', async () => {
  const w = world({ merged: ['a'], own: ['mine'] });
  const seen = await w.look(['a', 'mine']);
  // git finds no repository from the first push on.
  old(['remote', 'set-url', '--push', 'origin', path.join(w.git, 'nowhere')], w.tree);
  const r = await branches.remove(w.ctx, seen);
  assert.deepStrictEqual([gone(r), w.heads()], [[], ['a', 'main', 'mine']]);
  for (const b of ['a', 'mine']) assert.match(row(r, b).why, /no answer|could be made/);
});

test('R4.b: the name of a branch is text: no shell runs it, no option is read from it, and nothing breaks out of the report', async () => {
  const mark = path.join(tmp(), 'ran');
  const names = [`$(touch\${IFS}${mark})`, `;touch\${IFS}${mark};`, '`id`', '-delete', "a'b\"c", '+plus', 'über/ä', '<img/src=x>', 'a|b', '47'];
  const w = world({ own: names });
  const r = await w.clear(names);
  assert.deepStrictEqual([gone(r), w.heads(), w.tags().length], [[...names].sort(), ['main'], names.length]);
  assert.ok(!fs.existsSync(mark));
  const text = branches.lines(r).join('\n');
  assert.ok(text.includes('`` `id` ``') && text.includes('`<img/src=x>`'), text);
  for (const n of names) assert.strictEqual((await branches.back(w.ctx, n)).branch, n);
  assert.deepStrictEqual(branches.entries('a:b c').map((x) => x.bad), [true, false], 'what is no name of a branch is said, and goes to no git');
});

test('R4.b: a list over the limit of GitHub for one start goes in several, whole and in order', () => {
  const list = Array.from({ length: 3000 }, (_, i) => `über/${'x'.repeat(i % 90)}/${i}:${'a'.repeat(40)}`);
  const parts = branches.inputs(list);
  assert.ok(parts.length > 1);
  for (const p of parts) assert.ok(JSON.stringify(p).length <= 65535 && Buffer.byteLength(JSON.stringify(p)) <= 65535 && p.delete === 'true');
  assert.deepStrictEqual(parts.flatMap((p) => p.branches.split(' ')), list);
  assert.strictEqual(branches.inputs(list.slice(0, 200)).length, 1, 'the 200 of the day SE cleared go in one');
});

// ---------- the command ----------

async function run(w, args, gh = {}) {
  const starts = [], said = [];
  const deps = { ctx: () => w.ctx, gh: () => ({ dispatch: async (file, ref, inputs) => { starts.push({ file, ref, inputs }); return { workflow_run_id: 7000 + starts.length }; }, ...gh }) };
  const log = console.log;
  console.log = (t) => said.push(t);
  try { return { code: await command.run(args, deps), said: said.join('\n'), starts }; } finally { console.log = log; }
}

test('R4.b: the command only shows, until it is told to delete; then the workflow gets each branch with the commit that was seen', async () => {
  const w = world({ merged: ['done', '47'], own: ['mine'] });
  const before = [w.heads(), w.tags()];
  const shown = await run(w, []);
  assert.deepStrictEqual([shown.starts, w.pushes()], [[], []]);
  assert.match(shown.said, /Would go[\s\S]*`done`[\s\S]*Stay[\s\S]*`mine`[\s\S]*Nothing is deleted.*--delete/);
  const named = JSON.parse((await run(w, ['mine', 'nothing', '--json'])).said);
  assert.deepStrictEqual([named.branches.map((x) => [x.branch, x.goes, x.tag]), named.deletes], [[['mine', true, 'archive/mine'], ['nothing', false, null]], false]);
  const r = await run(w, ['--delete']);
  assert.deepStrictEqual(r.starts, [{ file: 'flow-branches.yml', ref: 'main', inputs: { branches: `47:${w.tip('47')} done:${w.tip('done')}`, delete: 'true' } }]);
  assert.match(r.said, /actions\/runs\/7001/);
  // A name that is a number is no value of the flag before it.
  assert.strictEqual((await run(w, ['--delete', '47'])).starts[0].inputs.branches, `47:${w.tip('47')}`);
  assert.deepStrictEqual((await run(w, ['--delete', 'main', 'nothing'])).starts, [], 'nothing may go, so nothing starts');
  assert.deepStrictEqual([w.heads(), w.tags()], before, 'the session deletes nothing itself');
});

test('R4.b: the command reads a long list from a file, and starts as many runs as it needs', async () => {
  const names = Array.from({ length: 700 }, (_, i) => `done/${'n'.repeat(60)}/${i}`);
  const w = world();
  const first = old(['rev-list', '--max-parents=0', 'main'], w.git);
  fs.appendFileSync(path.join(w.git, 'packed-refs'), names.map((n) => `${first} refs/heads/${n}\n`).sort().join(''));
  const file = path.join(tmp(), 'list');
  fs.writeFileSync(file, `${names.join('\n')}\n`);
  const r = await run(w, ['--list', file, '--delete']);
  assert.strictEqual(r.starts.length, 2);
  assert.strictEqual(r.starts.flatMap((s) => s.inputs.branches.split(' ')).length, 700);
});

test('R4.b, R8.b: a project without the workflow, and a contradiction, are refused with the remedy', async () => {
  const w = world({ merged: ['done'] });
  await assert.rejects(run(w, ['--delete'], { dispatch: async () => { throw Object.assign(new Error('GitHub answers 404: Not Found'), { status: 404 }); } }), /expected flow-branches\.yml on main; remedy: .*setup --write/);
  await assert.rejects(run(w, ['--back', 'done', '--delete']), /--back.*--delete.*expected.*remedy: /);
  await assert.rejects(run(w, ['--commit', 'abc']), /--commit.*expected.*remedy: /);
});

// ---------- the workflow ----------

test('R9.d, R4.b: the workflow that setup writes shows by itself, deletes when told, and has no more rights than that; a name in its input is no code', async () => {
  const text = workflows.branches();
  assert.match(text, /^on:\n {2}workflow_dispatch:/m);
  assert.doesNotMatch(text.split('\njobs:')[1], /inputs\./, 'no input stands in the text of a step');
  const world2 = await github({ issues: { 4: { ...card(4, ['se:build']), notes: [] } } });
  try {
    const seed = tmp();
    old(['clone', '-q', world2.git, seed]);
    const tip = (b) => old(['rev-parse', `refs/heads/${b}`], world2.git);
    old(['commit', '-q', '--allow-empty', '-m', 'done'], seed);
    const evil = '$(touch${IFS}ran)';
    old(['push', '-q', 'origin', 'HEAD:refs/heads/done', 'HEAD:refs/heads/work/ER1.4'], seed);
    old(['commit', '-q', '--allow-empty', '-m', 'main goes on'], seed);
    old(['push', '-q', 'origin', 'HEAD:refs/heads/main'], seed);
    old(['commit', '-q', '--allow-empty', '-m', 'own'], seed);
    old(['push', '-q', 'origin', `HEAD:refs/heads/${evil}`, 'HEAD:refs/heads/moved'], seed);
    const all = `done work/ER1.4:${tip('work/ER1.4')} ${evil}:${tip(evil)} moved:${tip('done')} main`;
    const go = async (inputs, id) => (await runFlow(text, { world: world2, inputs, runId: id })).jobs.branches;
    const heads = () => sh(['for-each-ref', '--format=%(refname:lstrip=2)', 'refs/heads', 'refs/tags'], world2.git).split('\n');
    const before = heads();
    const shown = await go({ branches: all, delete: false }, '1');
    assert.deepStrictEqual([shown.result, heads()], ['success', before], shown.log);
    assert.match(shown.log, /Would go[\s\S]*`done`/);
    const r = await go({ branches: all, delete: true }, '2');
    assert.strictEqual(r.result, 'success', r.log);
    assert.deepStrictEqual(heads(), ['main', 'moved', 'work/ER1.4', `archive/${evil}`]);
    assert.match(r.log, /Gone[\s\S]*Stay[\s\S]*#4 is claimed/);
    assert.deepStrictEqual(world2.refused, [], 'the job has the rights it needs');
  } finally { await world2.close(); }
});

test('R9.d: setup names the older cleanups of a project, and deletes none', async () => {
  const setup = require('../src/node/runner/setup.js');
  const dir = tmp();
  fs.mkdirSync(path.join(dir, '.github', 'workflows'), { recursive: true });
  const at = (f) => path.join(dir, '.github', 'workflows', f);
  for (const f of ['branch-cleanup.yml', 'clean-branches.yml']) fs.writeFileSync(at(f), 'old');
  const steps = await setup.walk({ root: dir, repo: 'o/r', gh: null, write: true });
  const says = steps.find((s) => s.id === 'old-workflows').says.join('\n');
  for (const f of ['branch-cleanup.yml', 'clean-branches.yml']) { assert.match(says, new RegExp(`${f}: an older cleanup of branches.*flow-branches`)); assert.ok(fs.existsSync(at(f))); }
  assert.strictEqual(fs.readFileSync(at('flow-branches.yml'), 'utf8'), workflows.branches());
});
