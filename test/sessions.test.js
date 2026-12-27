// What setup puts into a project for its three agents (SPEC R9.f): the server, the agent files, the rules, and the draft of
// the person's own words.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const def = require('../flow.json');
const roles = require('../src/roles.js');
const tools = require('../src/node/tools.js');
const sessions = require('../src/node/sessions.js');
const { project } = require('./project.js');

const LOCK = ['mcp__flow__chat_yes', 'Bash(node *flow.html chat-yes *)'];
const NO = { GH_TOKEN: '', GITHUB_TOKEN: '' };
const setup = (p, ...a) => { const r = p.flow(['setup', '--json', ...a], NO); assert.strictEqual(r.status, 0, r.stderr); return JSON.parse(r.stdout).steps; };
const step = (steps, id) => steps.find((s) => s.id === id);
const json = (p, rel) => JSON.parse(p.read(rel));
const AGENTS = ['dispatcher', 'integrator', 'worker'].map((n) => `.claude/agents/${n}.md`);

test('R9.f: setup says what the agents need and writes nothing; with --write the next look says done', () => {
  const p = project();
  const first = step(setup(p), 'sessions');
  assert.strictEqual(first.status, 'todo');
  for (const f of ['.mcp.json', '.claude/settings.json', ...AGENTS]) {
    assert.ok(first.says.some((l) => l.startsWith(f)), f);
    assert.ok(!fs.existsSync(path.join(p.root, f)), f);
  }
  assert.strictEqual(step(setup(p, '--write'), 'sessions').status, 'wrote');
  const again = step(setup(p), 'sessions');
  assert.strictEqual(again.status, 'ok', again.says.join('\n'));
  const texts = ['.mcp.json', '.claude/settings.json', ...AGENTS].map(p.read);
  setup(p, '--write');
  assert.deepStrictEqual(['.mcp.json', '.claude/settings.json', ...AGENTS].map(p.read), texts, 'a second time changes nothing');
});

test('R9.f, R8.d: the server that .mcp.json names starts as Claude Code starts it, and lists the tools', { skip: process.platform === 'win32' && 'the curl of the tests is a shell script' }, () => {
  const p = project();
  setup(p, '--write');
  const s = json(p, '.mcp.json').mcpServers.flow;
  // Claude Code fills ${CLAUDE_PROJECT_DIR:-.} in the file, and names the folder to the server.
  const args = s.args.map((a) => a.replace('${CLAUDE_PROJECT_DIR:-.}', p.root));
  const r = spawnSync(s.command, args, { cwd: '/', encoding: 'utf8', env: { ...p.env, CLAUDE_PROJECT_DIR: p.root }, input: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"how","arguments":{"role":"integrator"}}}\n{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"round","arguments":{}}}\n' });
  const [list, , , done] = r.stdout.trim().split('\n').map((l) => JSON.parse(l).result);
  assert.strictEqual(list.tools.length, tools.list().length);
  assert.strictEqual(JSON.parse(done.content[0].text).repo, 'o/r', 'it works in the project');
});

test('R9.f: the allow rules name each tool one by one, with no wildcard; the deny rules hold the person\'s acts', () => {
  const p = project();
  setup(p, '--write');
  const { allow, deny } = json(p, '.claude/settings.json').permissions;
  assert.match(step(setup(p), 'sessions').says.join(' '), /In a cloud session the allow rules do not count/);
  assert.ok(allow.every((r) => /^mcp__(flow|claude-code-remote)__[a-z_]+$/.test(r)), allow.join(' '));
  assert.deepStrictEqual(allow.filter((r) => r.startsWith('mcp__flow__')), tools.list().map((t) => `mcp__flow__${t.name}`).filter((t) => t !== 'mcp__flow__chat_yes'));
  // Each tool the three roles' texts name is allowed, and each session tool that is allowed is named there.
  const named = new Set(Object.keys(roles.STOPS).flatMap((r) => roles.text(roles.how(r, require('../src/settings.js').defaults())).match(/mcp__[\w-]+__[a-z_]+/g)));
  for (const n of named) assert.strictEqual(allow.includes(n), !/archive|delete/.test(n), n);
  for (const r of allow.filter((x) => /remote/.test(x))) assert.ok(named.has(r), `${r} is used`);
  assert.ok(!allow.some((r) => /delete|archive|update_trigger|fire/.test(r)));
  for (const c of def.commands.filter((x) => x.reserved)) assert.ok(deny.includes(`Bash(node *flow.html ${c.cmd.split(' ')[0]} *)`), c.cmd);
  assert.deepStrictEqual(deny.slice(-2), LOCK, 'and what only a setting of the person opens');
  assert.strictEqual(deny.length, def.commands.filter((x) => x.reserved).length + LOCK.length);
});

test('R9.f, R5.ah: setup locks the yes in the chat, puts the lock back while the setting is off, and leaves it open once the person opened it', () => {
  const p = project();
  setup(p, '--write');
  const rules = () => json(p, '.claude/settings.json').permissions;
  const open = () => { const now = json(p, '.claude/settings.json'); now.permissions.deny = now.permissions.deny.filter((r) => !LOCK.includes(r)); fs.writeFileSync(path.join(p.root, '.claude/settings.json'), JSON.stringify(now)); };
  open();
  setup(p, '--write');
  assert.ok(LOCK.every((r) => rules().deny.includes(r)), 'the setting is off');
  fs.writeFileSync(path.join(p.root, 'flow.yaml'), `${fs.existsSync(path.join(p.root, 'flow.yaml')) ? p.read('flow.yaml') : ''}\nchat_yes: on\n`);
  assert.match(step(setup(p), 'sessions').says.join('\n'), /chat_yes is on, and .* still locks it.*take .* out/);
  setup(p, '--write');
  assert.ok(LOCK.every((r) => rules().deny.includes(r)), 'setup takes no lock away itself');
  open();
  setup(p, '--write');
  assert.ok(!LOCK.some((r) => rules().deny.includes(r)) && rules().allow.includes(LOCK[0]));
  assert.strictEqual(rules().deny.length, def.commands.filter((x) => x.reserved).length, 'the acts of the person stay locked');
});

test('R5.o: setup says how the merge goes in, and names it where no way fits', async () => {
  const at = async (repo, rules) => {
    const p = project();
    const gh = { labels: async () => [], variables: async () => [], secrets: async () => [], hasBranch: async () => true, defaultBranch: async () => 'main', api: async (m, path) => (/rules\/branches\/main/.test(path) ? rules : /^repos\/o\/r$/.test(path) ? repo : []) };
    const s = step(await require('../src/node/runner/setup.js').walk({ root: p.root, repo: 'o/r', gh }), 'merge');
    return `${s.status}: ${s.says.join('\n')}`;
  };
  const squash = { allow_merge_commit: false, allow_squash_merge: true, allow_rebase_merge: false };
  assert.match(await at({}, []), /^unknown: [\s\S]*It merges by merge\./);
  assert.match(await at(squash, []), /It merges by squash, for the repository allows only squash\./);
  assert.match(await at({}, [{ type: 'pull_request', parameters: { allowed_merge_methods: ['rebase'] } }]), /It merges by rebase, for a rule of main allows only rebase\./);
  assert.match(await at({ ...squash, allow_squash_merge: false, allow_merge_commit: true }, [{ type: 'required_linear_history' }]), /^todo: [\s\S]*No way of merging is left to the tool, for the repository allows only merge; a rule of main asks for a linear history: .*remedy: /);
});

test('R9.f: a GitHub that does not answer costs no file of the project', async () => {
  const p = project();
  const gh = { labels: async () => { throw new Error('API rate limit exceeded'); }, variables: async () => [], secrets: async () => [] };
  const steps = await require('../src/node/runner/setup.js').walk({ root: p.root, repo: 'o/r', gh, write: true });
  assert.ok(fs.existsSync(path.join(p.root, '.mcp.json')));
  assert.match(step(steps, 'labels').says.join(' '), /rate limit exceeded.*Remedy: /);
});

test('R9.f: setup merges: what the project has stays; only the wildcard rules that Auto mode drops go', () => {
  const settings = { model: 'opus', env: { A: '1' }, permissions: { allow: ['Bash(ls:*)', 'Bash(node:*)', 'Bash(npm:*)', 'Bash(node /tmp/flow.html:*)', 'Bash(git:*)', 'Bash(gh api:*)', 'mcp__claude-code-remote__send_message'], deny: ['Read(.env)'], ask: ['Bash(git push *)'] }, hooks: { Stop: [] } };
  const p = project({ files: { '.claude/settings.json': JSON.stringify(settings), '.mcp.json': JSON.stringify({ mcpServers: { other: { command: 'x' } }, more: 1 }) } });
  const said = step(setup(p), 'sessions').says.join('\n');
  assert.match(said, /Bash\(node:\*\).*does nothing in Auto mode/);
  assert.match(said, /Bash\(git:\*\), Bash\(gh api:\*\).*any write.*setup leaves them/);
  assert.deepStrictEqual(json(p, '.claude/settings.json'), settings, 'the look writes nothing');
  setup(p, '--write');
  const now = json(p, '.claude/settings.json');
  assert.deepStrictEqual([now.model, now.env, now.hooks, now.permissions.ask], [settings.model, settings.env, settings.hooks, settings.permissions.ask]);
  assert.deepStrictEqual(now.permissions.deny[0], 'Read(.env)');
  assert.deepStrictEqual(now.permissions.allow.slice(0, 4), ['Bash(ls:*)', 'Bash(git:*)', 'Bash(gh api:*)', 'mcp__claude-code-remote__send_message']);
  assert.strictEqual(now.permissions.allow.filter((r) => /send_message/.test(r)).length, 1);
  assert.deepStrictEqual([json(p, '.mcp.json').mcpServers.other, json(p, '.mcp.json').more], [{ command: 'x' }, 1]);
});

test('R9.f: setup takes out what it once wrote and no agent needs: rules, the environment with the path of a container; what is the project\'s own stays', () => {
  const old = ['list_events', 'list_triggers', 'create_trigger', 'subscribe_pr_activity', 'unsubscribe_pr_activity'].map((t) => `mcp__claude-code-remote__${t}`);
  const settings = { env: { NODE_USE_ENV_PROXY: '1', NODE_EXTRA_CA_CERTS: '/root/.ccr/ca-bundle.crt' }, permissions: { allow: [...old, 'mcp__flow__gone', 'mcp__mine__x', 'mcp__claude-code-remote__archive_session'] } };
  const at = (env) => { const p = project({ files: { '.claude/settings.json': JSON.stringify({ ...settings, env }) } }); setup(p, '--write'); return p; };
  const p = at(settings.env);
  const now = json(p, '.claude/settings.json');
  assert.strictEqual(now.env, undefined);
  assert.doesNotMatch(p.read('.claude/settings.json'), /\/root|\/tmp|\/home/);
  assert.deepStrictEqual(now.permissions.allow.slice(0, 2), ['mcp__mine__x', 'mcp__claude-code-remote__archive_session'], 'a rule the project set itself');
  assert.ok(!now.permissions.allow.some((r) => old.includes(r) || r === 'mcp__flow__gone'));
  assert.deepStrictEqual(json(at({ A: '1', NODE_EXTRA_CA_CERTS: '/my/ca' }), '.claude/settings.json').env, { A: '1', NODE_EXTRA_CA_CERTS: '/my/ca' });
  assert.strictEqual(json(p, '.mcp.json').mcpServers.flow.timeout, 600000);
  assert.strictEqual(step(setup(p), 'sessions').status, 'ok', 'a second look finds nothing to do');
});

test('R9.f: setup leaves what it cannot read or did not write, and says so', () => {
  const p = project({ files: { '.claude/settings.json': '{ "a": 1, }', '.mcp.json': JSON.stringify({ mcpServers: { flow: { command: 'mine' } } }), '.claude/agents/worker.md': 'My own worker.' } });
  const s = step(setup(p, '--write'), 'sessions');
  assert.strictEqual(s.status, 'todo');
  assert.deepStrictEqual([p.read('.claude/settings.json'), p.read('.claude/agents/worker.md'), json(p, '.mcp.json').mcpServers.flow.command], ['{ "a": 1, }', 'My own worker.', 'mine']);
  assert.match(s.says.join('\n'), /settings\.json is no JSON.*remedy: /i);
  assert.match(s.says.join('\n'), /worker\.md is not setup's.*remedy: /i);
  assert.match(s.says.join('\n'), /another server named flow.*remedy: /i);
  assert.ok(fs.existsSync(path.join(p.root, '.claude/agents/dispatcher.md')), 'the rest is written');
  // An older text of setup's own is replaced.
  fs.writeFileSync(path.join(p.root, AGENTS[0]), p.read(AGENTS[0]) + '\nold');
  assert.match(step(setup(p), 'sessions').says.join('\n'), /dispatcher\.md: setup --write brings it up to date/);
  setup(p, '--write');
  assert.doesNotMatch(p.read(AGENTS[0]), /old$/);
});

test('R9.f: each agent file only starts its role; the server keeps it to the role', () => {
  const p = project();
  setup(p, '--write');
  const [dispatcher, integrator, worker] = AGENTS.map(p.read);
  assert.match(dispatcher, /mcp__flow__how with role dispatcher/);
  assert.match(integrator, /mcp__flow__how with role integrator/);
  assert.match(worker, /mcp__flow__how with role agent/);
  for (const t of [dispatcher, integrator, worker]) {
    assert.doesNotMatch(t, /\/tmp\/|curl/);
    assert.match(t, /^---\nname: /);
  }
});

test('R9.g: the words of the person come as a draft in a file of its own, and count only once they stand in CLAUDE.md', () => {
  const p = project({ files: { 'CLAUDE.md': '# Mine\n' } });
  const s = step(setup(p, '--write'), 'work-model');
  assert.strictEqual(s.status, 'todo');
  assert.strictEqual(p.read('CLAUDE.md'), '# Mine\n', 'setup never writes it there');
  const draft = p.read(sessions.DRAFT);
  assert.match(draft, /^Draft\. .*only once you have read it, corrected it, and put it into CLAUDE\.md yourself/);
  for (const re of [/I start one agent, the dispatcher/, /one integrator/, /starts workers/, /ends dead claims/, /has the tool merge/, /Only I bless, send back, park, mark urgent/]) assert.match(draft, re);
  assert.match(s.says.join(' '), /setup does not/);
  fs.writeFileSync(path.join(p.root, sessions.DRAFT), 'changed by the person');
  setup(p, '--write');
  assert.strictEqual(p.read(sessions.DRAFT), 'changed by the person', 'a draft the person works on stays');
  fs.writeFileSync(path.join(p.root, 'CLAUDE.md'), `# Mine\n\n${sessions.HEADING}\n\nMy words.\n`);
  assert.strictEqual(step(setup(p), 'work-model').status, 'ok');
});

test('R9.d, R7.d: setup writes down whether the project has a sign-in, where a round reads it', async () => {
  const signIn = require('../src/node/runner/sign-in.js');
  const p = project();
  const says = () => JSON.parse(p.flow(['setup', '--json', '--repo', 'o/r'], { GH_TOKEN: '' }).stdout).steps.find((s) => s.id === 'sign-in');
  assert.match(says().says[0], /cannot read .*--sign-in yes, or --sign-in no/);
  const r = p.flow(['setup', '--write', '--sign-in', 'no', '--repo', 'o/r'], { GH_TOKEN: '' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(signIn.read(p.root).sign_in, false);
  assert.match(says().says[0], /no sign-in .*starts no run/);
  assert.match(p.flow(['setup', '--sign-in', 'maybe']).stderr, /expected yes or no; remedy: /);
});
