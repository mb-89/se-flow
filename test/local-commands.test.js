// The commands of the agent in a project with no connection to GitHub (SPEC R10.i): the whole loop as somebody types it in a plain shell, with the built file.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { tmp } = require('./tmp.js');
const { command, within, DESIGN, bodyOf } = require('./local-world.js');
const { WORDS } = require('../src/node/local/words.js');
const index = require('../src/commands/index.js');
const roles = require('../src/roles.js');
const def = require('../flow.json');

const FILE = 'connection: none\nvisible: README.md\n';
// The agent of the test: a file for each text, and the answer of each command.
function agentOf(w, env = { COPILOT_CLI: '1' }) {
  const at = tmp();
  let n = 0;
  const run = (...args) => command(w.dir, args, env);
  return {
    run, file: (text) => { const f = path.join(at, `${n += 1}.md`); fs.writeFileSync(f, text); return f; },
    async json(...args) { const r = await run(...args, '--json'); assert.strictEqual(r.code, 0, `${args.join(' ')}: ${r.out}`); return JSON.parse(r.out); },
    async no(re, ...args) { const r = await run(...args); assert.strictEqual(r.code, 1, `${args.join(' ')}: ${r.out}`); assert.match(r.out, re); assert.match(r.out, /expected .*remedy: /s); },
  };
}

test('R10.i: an agent in a plain shell does its whole loop with the commands: put in, claim, design, hand in, build, and again after a no', within('folder', async (w) => {
  w.commit({ 'flow.yaml': FILE }, 'settings');
  const short = (b) => b.replace(/^where: .*$/m, 'where: [README.md]');
  const a = agentOf(w), design = short(DESIGN(bodyOf(1)));
  assert.match((await a.json('pull', '--as', 'agent')).then, /^There is no issue yet\. Did the person ask for something\? Then put it in: step 3 of/);
  assert.strictEqual((await a.run('waiting')).out, 'Nothing waits for the person.\n');
  assert.match((await a.run('check', a.file('---\ntemplate: milestone\n---\n# M1 First\n'))).out, /^It fits\./);
  const m = await a.json('new', 'milestone', a.file('---\ntemplate: milestone\n---\n# M1 First\n'));
  assert.match(m.then, /It is a milestone.*new work-item <file> --plan 1$/);
  assert.match((await a.run('moves', '1')).out, /a milestone, which has no state: it is met when all it waits for is done\n$/);
  assert.match((await a.run('check', a.file(design))).out, /^It fits\. Next: node \S+ new <kind> <file>\n$/);
  const put = await a.json('new', 'work-item', a.file(design), '--plan', String(m.number));
  assert.deepStrictEqual([put.number, put.steps, /claim 2$/.test(put.then)], [2, undefined, true]);
  const { next } = await a.json('pull', '--as', 'agent');
  assert.deepStrictEqual([next.card.number, next.move.to], [2, 'design']);
  const claimed = await a.json('claim', '2');
  assert.match(claimed.then, /^Next: take the text of the issue \("text" in the answer with --json\) .*Write the chapter Design\. This project asks for no tests in it\./);
  assert.deepStrictEqual([claimed.to, claimed.text, claimed.chapters], ['design', design, ['Overview', 'Design']]);
  assert.strictEqual((await a.json('pull', '--as', 'agent', '--card', '2')).yours, true, 'it knows its own claim, though no variable names the session');
  await a.json('check', a.file(design), '--card', '2');
  assert.strictEqual((await a.json('push', '2', a.file(design))).to, 'wait-input');
  assert.match((await a.run('waiting')).out, /ER1\.1 .*#2/);
  const nothing = await a.json('pull', '--as', 'agent');
  assert.strictEqual(nothing.next, null);
  assert.match(nothing.then, /^The person has #2 on their page\. Look again with .* once a minute/);
  await w.page.act(2, 'bless');
  const build = await a.json('claim', '2');
  assert.deepStrictEqual([build.to, build.branch], ['build', 'work/ER1.1']);
  assert.match(build.then, /^Next: git switch work\/ER1\.1, git merge main, and do the work there\..*Implementation and Field report, and keep the others/);
  const text = await w.stamp(2, short(bodyOf(1)), 'Built');
  await a.no(/the branch work\/ER1\.1 holds no work of this build; .*remedy: commit your work on the branch work\/ER1\.1 \(git refuses the commit\? Ask the person: .*\), then push #2 again/s, 'push', '2', a.file(text));
  w.work(1, { 'README.md': 'one\n' });
  assert.strictEqual((await a.json('push', '2', a.file(text))).to, 'wait-output');
  assert.match((await a.run('waiting')).out, /ER1\.1 .*#2/);
  await w.page.act(2, 'send back', { text: 'Shorter.' });
  // The words of the person come first.
  assert.match((await a.json('claim', '2')).then, /^The person sent it back: "Shorter\."\. Do that first\./);
  assert.strictEqual((await a.json('release', '2', '--why', 'It needs more time.')).to, 'sent-back');
  await a.json('claim', '2');
  await a.json('release', '2', '--asks', 'Is one word enough? I propose yes.');
  assert.match((await w.store.read(2)).comments.pop().body, /Waits for you: Is one word enough\?/);
  assert.match((await a.run('waiting')).out, /Asks you now: Is one word enough\? I propose yes\./);
  await w.page.act(2, 'bless', { text: 'Two would do too.' });
  assert.match((await a.json('claim', '2')).then, /^The person said yes to your question "Is one word enough\? I propose yes\.": go on where you stopped\. With their yes they said: "Two would do too\."/);
  await a.json('push', '2', a.file(await w.stamp(2, text, 'Built')), '--nothing-changed');
  await w.page.act(2, 'bless');
  assert.match((await a.run('pull', '--as', 'agent')).out, /#2 has the yes, and the program merges it/);
  await w.look();
  assert.strictEqual(await w.at(2), 'closed');
  assert.match((await a.run('pull', '--as', 'agent')).out, /Merged: #2\. Nothing is left for you now: tell the person, and end\./);
}));

test('R10.i: a design that comes back is to change, and of a step only its result is to be written', within('folder', async (w) => {
  w.commit({ 'flow.yaml': FILE }, 'settings');
  const a = agentOf(w), step = '---\ntemplate: step\ntemplate_version: 1\nstep: gate-1\nwith_person:\nafter:\nbless:\nserves:\nblocked_by:\nrefs:\nestimate_min: 5\n---\n# S1 Read it\n\n## Versions\n\n| Version | Date | Event | By | What changed |\n| --- | --- | --- | --- | --- |\n| v1 | 2026-12-01 | Card |  | A new step |\n';
  const design = DESIGN(bodyOf(1));
  await w.agent.act(null, 'create', { body: design });
  await w.page.act(1, 'plan');
  await a.json('claim', '1');
  await a.json('push', '1', a.file(design));
  await w.page.act(1, 'send back', { text: 'Use another way.' });
  const back = (await a.json('claim', '1')).then;
  assert.match(back, /^The person sent it back: "Use another way\."\. Do that first, in the Design\. Next: /);
  assert.doesNotMatch(back, /as it was blessed|Deviations/);
  await a.json('new', 'step', a.file(step));
  assert.match((await a.json('claim', '2')).then, /Fill the chapter Result, and keep the others\./);
}));

test('R10.i: an agent answers a comment of the person, and what it may not do is refused with who may', within('folder', async (w) => {
  w.commit({ 'flow.yaml': FILE }, 'settings');
  await w.upTo(1, { 'README.md': 'one\n' });
  await w.page.request('POST', 'issues/1/comments', { body: 'Why this word?' });
  const a = agentOf(w);
  assert.strictEqual((await a.json('reply', '1')).comment, 'Why this word?');
  assert.deepStrictEqual((await a.json('waiting')).work, { 'local/project': 1 }, 'the look says that a comment waits for an answer');
  await a.json('reply', '1', '--text', 'It is the shortest one that says it.');
  assert.deepStrictEqual((await a.json('waiting')).work, {});
  const was = await w.store.read(1);
  for (const c of ['bless', 'send-back', 'park', 'urgent']) await a.no(/is an act of the person, and this comes from a command.*the person does it on the page/s, c, '1', ...(c === 'send-back' ? ['--text', 'x'] : []));
  for (const c of [['push', '1', 'x', '--as', 'person'], ['claim', '1', '--as', 'person'], ['new', 'work-item', 'x', '--as', 'tool']]) await a.no(/this comes from a command, and a command is no (person|tool) here/, ...c.map((x) => (x === 'x' ? a.file(bodyOf(1)) : x)));
  // Also at a terminal that no variable tells from one of the person.
  const bare = agentOf(w, {});
  await bare.no(/an act of the person/, 'bless', '1');
  assert.deepStrictEqual(await w.store.read(1), was);
}));

test('R10.i: what needs GitHub says so, starts no program, and asks for no token', within('folder', async (w) => {
  w.commit({ 'flow.yaml': FILE }, 'settings');
  // A token in the environment changes nothing.
  const a = agentOf(w, { GH_TOKEN: 'a-token', GITHUB_REPOSITORY: 'o/r' });
  const names = def.commands.map((c) => c.cmd.split(' ')[0]);
  const github = names.filter((n) => !index.WITHOUT.includes(n) && !['bless', 'send-back', 'park', 'urgent'].includes(n));
  assert.ok(github.length > 10);
  for (let k = 0; k < github.length; k += 4) await Promise.all(github.slice(k, k + 4).map((c) => a.no(new RegExp(`${c} needs GitHub, and this project has no connection to it`), c, '1')));
  await a.no(/the repository o\/other needs GitHub/, 'pull', '--as', 'agent', '--repo', 'o/other');
  const { out } = await a.run('help');
  assert.match(out, /An agent starts with: node \S+ how agent/);
  for (const n of github) assert.doesNotMatch(out, new RegExp(`^  ${n}\\b`, 'm'));
  for (const n of index.WITHOUT) assert.match(out, new RegExp(`^  ${n}\\b`, 'm'));
}));

test('R10.i: the texts for the agent of such a project send it nowhere else, and those of a project on GitHub are as they were', async () => {
  const worker = require('../src/template/worker.js'), { said } = require('../src/node/local/words.js');
  const none = { ...require('../src/settings.js').defaults(), connection: 'none' };
  const how = said(roles.text(roles.how('agent', none, 'local/x')));
  for (const [name, t] of [['worker', said(worker)], ['how', how]]) {
    assert.doesNotMatch(t, /git push|pull request|the integrator|send_message|mcp__|mb-89|github\.com/i, name);
    assert.deepStrictEqual(t.split('\n').filter((l) => /GitHub/.test(l) && !/no GitHub issues/.test(l)), [], name);
  }
  // Each text that is said in another way is still there to be said.
  const { all } = { all: [worker, roles.text(roles.how('agent', none)), require('../src/live.js').gaps(bodyOf(1).replace('| M1 | Does a real session reach the new part, not only a test? | yes | |', '| M1 | Does a real session reach the new part, not only a test? | no | | needs a live session')).join('\n'), require('../src/blockers.js').LINK, ...require('../src/definition.js').commands.map((c) => c.says)].join('\n') };
  for (const [t] of WORDS) assert.ok(all.includes(t), t);
  assert.throws(() => roles.how('integrator', none), /the integrator works on GitHub.*remedy: node flow\.html how agent/);
  assert.match(roles.text(roles.how('agent', require('../src/settings.js').defaults())), /Started by the integrator/);
});

test('R10.f, R10.i: no slip in the settings, no older branch or worktree and no variable opens the way to GitHub', within('folder', async (w) => {
  const a = agentOf(w, { GH_TOKEN: 'a-token', GITHUB_REPOSITORY: 'o/r' });
  const SLIPS = ['connection: maybe\n', 'Connection: none\n', 'connection none\n', 'conection: none\n', 'connection: None\n', 'connection: off\n', '"connection": none\nno_such: 1\n', 'connection : none\nno_such: 1\n', '{connection: none}\n', 'connection: none\nno_such: 1\n', 'flow:\n  connection: none\nno_such: 1\n'];
  for (const text of SLIPS) {
    fs.writeFileSync(path.join(w.dir, 'flow.yaml'), text);
    await Promise.all([['close', '1'], ['moves', '1']].map((c) => a.no(/setting|settings|connection/, ...c)));
    assert.doesNotMatch((await a.run('claim', '1')).out, /GitHub \(|token/);
  }
  fs.writeFileSync(path.join(w.dir, 'flow.yaml'), FILE);
  fs.writeFileSync(path.join(w.dir, 'se.yaml'), 'components:\n  flow:\n    depth: 2\n');
  await a.no(/flow\.yaml says connection: none, and the section flow in se\.yaml counts/, 'moves', '1');
  fs.rmSync(path.join(w.dir, 'se.yaml'));
  // A worktree from before the setting has the main checkout's; a branch from before it is refused, for the issues are there.
  const old = path.join(tmp(), 'old');
  w.git('worktree', 'add', '-q', '-b', 'older', old);
  await w.agent.act(null, 'create', { body: DESIGN(bodyOf(1)) });
  const there = (cwd, args, env = {}) => command(cwd, args, { GH_TOKEN: 'a-token', GITHUB_REPOSITORY: 'o/r', ...env });
  assert.strictEqual(JSON.parse((await there(old, ['moves', '1', '--json'])).out).state, 'backlog');
  const nested = path.join(w.dir, 'part');
  fs.mkdirSync(nested);
  fs.writeFileSync(path.join(nested, 'flow.yaml'), 'depth: 1\n');
  for (const [cwd, env] of [[nested, {}], [w.dir, { FLOW_PROJECT: tmp() }], [w.dir, { GIT_DIR: path.join(tmp(), 'x') }]]) assert.strictEqual(JSON.parse((await there(cwd, ['moves', '1', '--json'], env)).out).state, 'backlog', JSON.stringify(env));
  fs.rmSync(path.join(w.dir, 'flow.yaml'));
  await a.no(/the issues of this project are in \S+project\.issues, and the settings here do not say so; expected .*remedy: take the newest base branch/, 'moves', '1');
}));

// Whether a folder counts as a project without GitHub: its main checkout, null for GitHub, or the refusal.
const { here } = require('../src/node/local/here.js');
const says = (dir, env = {}) => { try { const h = here(dir, env); return h && h.root; } catch (e) { assert.match(e.message, /expected .*remedy: /s); return e.message.split(';')[0]; } };
const { sh } = require('./actions.js');
const put = (dir, files) => { for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); } };
const repo = (dir, files) => { sh(['init', '-q', '-b', 'main', dir]); put(dir, files); sh(['add', '-A'], dir); sh(['commit', '-q', '-m', 'x'], dir); return dir; };

test('R10.f: a link, a worktree, a submodule and a bare repository: each has its own project, or a refusal', () => {
  const at = tmp(), p = repo(path.join(at, 'p'), { 'old.txt': 'x' });
  sh(['branch', 'old'], p);
  put(p, { 'flow.yaml': FILE, 'sub/x': '' });
  sh(['add', '-A'], p); sh(['commit', '-q', '-m', 'none'], p);
  fs.symlinkSync(p, path.join(at, 'link'));
  fs.symlinkSync(path.join(p, 'sub'), path.join(at, 'link-sub'));
  sh(['worktree', 'add', '-q', path.join(at, 'w'), 'old'], p);
  for (const d of ['p', 'p/sub', 'link', 'link-sub', 'w']) assert.strictEqual(says(path.join(at, d)), p, d);
  // A bare repository has no checkout beside which the issues could be.
  sh(['clone', '-q', '--bare', p, path.join(at, 'b.git')]);
  for (const b of ['main', 'old']) sh(['worktree', 'add', '-q', path.join(at, `b-${b}`), b], path.join(at, 'b.git'));
  for (const b of ['main', 'old']) assert.match(says(path.join(at, `b-${b}`)), /has no main checkout/, b);
  assert.deepStrictEqual(fs.readdirSync(at).filter((f) => f.endsWith('.issues')), []);
  // A submodule is another project, and its older worktree finds its checkout.
  const outer = repo(path.join(at, 'outer'), { 'flow.yaml': FILE }), lib = repo(path.join(at, 'lib'), { a: 'x' });
  sh(['-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', lib, 'lib'], outer);
  assert.strictEqual(says(path.join(outer, 'lib')), null);
  sh(['worktree', 'add', '-q', '-b', 'older', path.join(at, 'lib-w')], path.join(outer, 'lib'));
  put(path.join(outer, 'lib'), { 'flow.yaml': FILE });
  assert.strictEqual(says(path.join(at, 'lib-w')), path.join(outer, 'lib'));
});

test('R10.f: a project on GitHub stays one, whatever else its files say of a connection', () => {
  const at = tmp(), github = { 'flow.yaml': ['connection: github\n', 'connection: github\nno_such: 1\n', '# our connection: slow\nno_such: 1\n', 'depth: 1 # connection none\nno_such: 1\n', 'runner_check: connection\nno_such: 1\n', 'tasks: |\n  x\n'],
    'se.yaml': ['components:\n  db:\n    connection: postgres://x\n  flow:\n    no_such: 1\n', 'components:\n  db:\n    connection: none\n'] };
  let n = 0;
  for (const [name, texts] of Object.entries(github)) for (const t of texts) assert.strictEqual(says(repo(path.join(at, `g${n += 1}`), { [name]: t })), null, t);
  // The flow.yaml of another tool beside the section of se.yaml.
  const both = repo(path.join(at, 'both'), { 'se.yaml': 'components:\n  flow:\n    depth: 1\n', 'flow.yaml': 'tasks: |\n  connection to the server\n' });
  put(both, { 'flow.yaml': 'tasks: |\n  x\n' });
  assert.strictEqual(says(both), null);
  assert.strictEqual(require('../src/node/project.js').load(both).values.depth, 1);
  ['components:\n  flow:\n    connection: None\n', 'components: {flow: {connection: None}}\n', 'components:\n  se:\n    flow: on\n  flow:\n    connection: None\n',
    'components:\n  se:\n    flow: on\n  flow:\n    connection: none\n    no_such: 1\n', 'components:\n  Flow:\n    connection: none\n   x: 1\n', 'components:\n  flow:\n    connection none\n',
  ].forEach((t, k) => assert.match(says(repo(path.join(at, `slip${k}`), { 'se.yaml': t })), /connection|setting/, t));
  // A folder of that name with other things in it says nothing.
  put(path.join(at, 'g1.issues'), { 'notes.md': 'x' });
  assert.strictEqual(says(path.join(at, 'g1')), null);
  assert.strictEqual(says(at), null, 'no repository at all');
});

test('R10.i: the commands and the program have one base, and the agent keeps its claim over a new session', within('folder', async (w) => {
  w.commit({ 'flow.yaml': FILE }, 'settings');
  w.git('branch', 'other');
  await w.agent.act(null, 'create', { body: DESIGN(bodyOf(1)) });
  await w.page.act(1, 'plan');
  const a = agentOf(w, { FLOW_RUNNER_BASE: 'other', FLOW_CONNECTION: 'github', CLAUDE_CODE_SESSION_ID: 'one' }), b = agentOf(w, { GITHUB_ACTIONS: 'true', GITHUB_RUN_ID: '5' });
  const s = Object.fromEntries((await a.json('settings')).settings.map((x) => [x.id, [x.value, x.source]]));
  assert.deepStrictEqual([s.runner_base, s.connection, s.provisional], [['main', 'default'], ['none', 'flow.yaml'], ['off', 'connection: none']]);
  await a.no(/the base is other, and the program merges into main; expected one base/, 'claim', '1', '--base', 'other');
  await a.json('claim', '1');
  assert.match((await b.run('pull', '--as', 'agent')).out, /#1 is claimed: go on with it, or give it back with .*release <number>/);
  // A machine whose jobs asked GitHub before counts them, and says nothing of that here.
  const counted = { GITHUB_ACTIONS: 'true', XDG_CACHE_HOME: tmp() };
  require('node:child_process').execFileSync(process.execPath, ['-e', `require(${JSON.stringify(path.join(__dirname, '../src/node/calls.js'))}).count({ conditional: false, unchanged: false })`], { env: { ...process.env, FLOW_CACHE: '', ...counted } });
  assert.doesNotMatch((await agentOf(w, counted).run('moves', '1')).out, /asked GitHub/);
  await b.json('release', '1');
  // What a check says of an issue that is there is no word to put it in again.
  assert.strictEqual((await b.run('check', '--issue', '1')).out, 'It fits.\n');
  // The texts of the answers name neither a remote nor an integrator.
  await w.upTo(2, { 'README.md': 'one\n' });
  await w.page.act(2, 'send back', { text: 'Again.' });
  await a.json('claim', '2');
  const waits = bodyOf(2).replace(/^\| M1 \|.*$/m, '| M1 | Does a real session reach the new part, not only a test? | no | | It needs a live session. |');
  for (const args of [['moves', '2'], ['moves', '2', '--json'], ['how', 'agent', '--json'], ['check', a.file(waits), '--card', '2'], ['check', a.file(waits), '--card', '2', '--json']]) {
    const { out } = await a.run(...args);
    assert.doesNotMatch(out, /pull request|push the branch|git push|message the integrator/, args.join(' '));
  }
}));

test('R10.h: a worker in another worktree of the project has the same issues', within('folder', async (w) => {
  w.commit({ 'flow.yaml': FILE }, 'settings');
  const other = path.join(tmp(), 'another-name');
  w.git('worktree', 'add', '-q', '-b', 'side', other);
  await w.agent.act(null, 'create', { body: DESIGN(bodyOf(1)) });
  const r = await command(other, ['moves', '1', '--json'], {});
  assert.strictEqual(JSON.parse(r.out).state, 'backlog', r.out);
  assert.ok(!fs.existsSync(`${other}.issues`));
}));

test('R10.j: setup shows a person the file for an agent, writes it only when told, and never over one that is there', within('folder', async (w) => {
  w.commit({ 'flow.yaml': FILE }, 'settings');
  const at = path.join(w.dir, '.github', 'copilot-instructions.md'), setup = (...a) => command(w.dir, ['setup', ...a], {});
  const shown = await setup();
  assert.strictEqual(shown.code, 0, shown.out);
  assert.ok(!fs.existsSync(at), 'shown is not written');
  for (const env of [{ COPILOT_CLI: '1' }, { CLAUDE_CODE_SESSION_ID: 'x' }]) {
    const r = await command(w.dir, ['setup', '--write'], env);
    assert.strictEqual(r.code, 1);
    assert.match(r.out, /what a project tells its agents is the person's to say; expected .*remedy: /);
  }
  assert.ok(!fs.existsSync(at));
  const done = await setup('--write');
  const text = fs.readFileSync(at, 'utf8');
  assert.ok(shown.out.includes(text) && done.out.includes(text), 'the person reads what is written');
  assert.strictEqual(text.trim().split(/(?<=\.) (?=[A-Z])/).length, 2);
  // An agent that does what it says gets its steps.
  const [, run] = /run `node (.+?) how agent`/.exec(text);
  assert.match(require('node:child_process').execFileSync('sh', ['-c', `node ${run} how agent`], { cwd: w.dir, encoding: 'utf8' }), /Procedure alone:/);
  assert.deepStrictEqual(w.git('status', '--porcelain', '-uall').split('\n'), ['?? .github/copilot-instructions.md'], 'and nothing else');
  fs.writeFileSync(at, 'My own words.\n');
  assert.match((await setup('--write')).out, /is there already and stays as it is/);
  assert.strictEqual(fs.readFileSync(at, 'utf8'), 'My own words.\n');
}));

test('R10.j: setup in a part of a bigger repository, for another folder, and beside something that is no folder', async () => {
  const at = tmp(), big = repo(path.join(at, 'big'), { 'proj/flow.yaml': FILE }), other = path.join(at, 'other');
  fs.mkdirSync(other);
  const files = (d) => fs.readdirSync(d, { recursive: true }).filter((f) => !/^\.git(\/|$)/.test(f)).sort();
  assert.match((await command(path.join(big, 'proj'), ['setup', '--write'], {})).out, /Written: \.github\/copilot-instructions\.md/);
  assert.deepStrictEqual(files(big), ['.github', '.github/copilot-instructions.md', 'proj', 'proj/flow.yaml'], 'nothing of GitHub came');
  const { instructions } = require('../src/node/local/instructions.js');
  for (const make of [(p) => fs.writeFileSync(p, 'x'), (p) => fs.symlinkSync(other, p)]) {
    const root = fs.mkdtempSync(path.join(at, 'r-'));
    make(path.join(root, '.github'));
    assert.throws(() => instructions(root, '/x/flow.html', true), /\.github is no folder of the project, but a (file|link); expected .*; remedy: /);
  }
  assert.deepStrictEqual(files(other), []);
  const root = fs.mkdtempSync(path.join(at, 'r-'));
  fs.mkdirSync(path.join(root, '.github'));
  fs.symlinkSync(path.join(at, 'nowhere'), path.join(root, '.github', 'copilot-instructions.md'));
  for (const write of [false, true]) assert.strictEqual(instructions(root, '/x/flow.html', write).status, 'there');
});

test('R10.j: the file names the tool by a path that holds no name of a user', () => {
  const { instructions } = require('../src/node/local/instructions.js');
  const said = (root, tool, home) => /tool `node (.+?) <command>`/.exec(instructions(root, tool, false, home).text)[1];
  const root = path.join(tmp(), 'ann', 'work', 'project'), home = path.dirname(path.dirname(root));
  assert.strictEqual(said(root, path.join(root, 'tools', 'flow.html'), home), 'tools/flow.html');
  assert.strictEqual(said(root, path.join(root, '..', 'flow.html'), home), '../flow.html');
  assert.strictEqual(said(root, path.join(home, '.cache', 'se-flow', 'flow.html'), home), '~/.cache/se-flow/flow.html');
  assert.strictEqual(said(root, path.join(home, 'My Tools', 'flow.html'), home), '~/"My Tools/flow.html"');
  assert.strictEqual(said(path.join(home, '..', 'project'), path.join(home, 'flow.html'), home), '~/flow.html');
});
