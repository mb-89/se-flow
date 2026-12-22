// A cloud session claims a build with git: its proxy refuses GitHub's API for commits and branches (SPEC R4.b).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { git } = require('../src/node/runner/git.js');
const { client } = require('../src/node/github-write.js');
const acts = require('../src/acts.js');
const bless = require('../src/template/bless.js');
const { issue, body } = require('./fixtures/acts/github.js');
const { tmp } = require('./tmp.js');

const SESSION = { CLAUDE_CODE_REMOTE_SESSION_ID: 'cse_1', PATH: process.env.PATH };
const REFUSAL = 'Write access to this GitHub API path is not permitted through this proxy.';

// A repository o/r with one commit on main, a checkout of it, and a GitHub that refuses what the proxy refuses.
function world() {
  const top = tmp(), bare = path.join(top, 'git/o/r.git'), work = path.join(top, 'work');
  git(['init', '-q', '--bare', '-b', 'main', bare]);
  git(['init', '-q', '-b', 'main', work]);
  const w = (...a) => git(a, { cwd: work });
  w('config', 'user.name', 'A Worker'); w('config', 'user.email', 'worker@example.com');
  fs.writeFileSync(path.join(work, 'a.txt'), 'a\n');
  w('add', '.'); w('commit', '-q', '-m', 'one'); w('remote', 'add', 'origin', bare); w('push', '-q', 'origin', 'main');
  // A hook of the project that refuses each push: the claim runs none.
  fs.writeFileSync(path.join(work, '.git/hooks/pre-push'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const b = (...a) => git(a, { cwd: bare });
  const calls = [];
  const fetch = async (url, o = {}) => {
    const method = o.method || 'GET', p = String(url).replace(/^.*\/repos\/o\/r\//, '');
    calls.push(`${method} ${p}`);
    const say = (status, x) => ({ status, ok: status < 300, headers: { get: () => null }, text: async () => JSON.stringify(x), json: async () => x });
    if (method !== 'GET') return say(403, { message: REFUSAL });
    let m = /^git\/ref\/heads\/(.+)$/.exec(p);
    if (m) { try { return say(200, { object: { sha: b('rev-parse', '--verify', '-q', `refs/heads/${m[1]}`) } }); } catch (e) { return say(404, { message: 'Not Found' }); } }
    m = /^git\/commits\/(\w+)$/.exec(p);
    if (m) return say(200, { sha: m[1], tree: { sha: b('rev-parse', `${m[1]}^{tree}`) } });
    if (p.startsWith('commits?sha=')) return say(200, b('log', '--format=%s', decodeURIComponent(/sha=([^&]+)/.exec(p)[1])).split('\n').map((message) => ({ commit: { message } })));
    throw new Error(`no answer for ${method} ${p}`);
  };
  const door = (env) => client({ repo: 'o/r', token: 't', fetch, wait: async () => {}, env: { ...env, FLOW_PROJECT: work } });
  return { work, b, w, calls, door };
}
const gitSteps = () => {
  const c = acts.cardOf(issue(12, ['se:input-blessed']));
  return acts.steps(c, 'pull', { role: 'agent', comments: [{ id: 1, body: bless.record({ tab: 'input', act: 'bless', body }), author_association: 'OWNER', user: { login: 'person' } }], owner: 'session:x' }).steps.filter((s) => /^(git\/|commits\?)/.test(s.path));
};

test('R4.b: in a cloud session a claim makes the branch of its build with git push, and no hook runs', async () => {
  const { b, door, calls, w } = world();
  const { request, repo } = door(SESSION);
  await acts.perform(gitSteps(), request, { repo });
  const branch = acts.branchOf(acts.cardOf(issue(12, [])));
  assert.strictEqual(b('rev-parse', `${branch}^`), b('rev-parse', 'main'));
  assert.strictEqual(b('rev-parse', `${branch}^{tree}`), b('rev-parse', 'main^{tree}'));
  assert.match(b('log', '-1', '--format=%an %B', branch), /^A Worker .*: the blessed design \(#12\)\n\n[\s\S]{40}/);
  assert.ok(calls.every((c) => c.startsWith('GET ')), calls.join('\n'));
  assert.strictEqual(w('status', '--porcelain', '-uno'), '');
  assert.strictEqual(w('rev-parse', '--abbrev-ref', 'HEAD'), 'main');
});

test('R4.b: the branch of an earlier claim gets the commit on its tip, which the checkout need not have', async () => {
  const { b, door } = world();
  const branch = acts.branchOf(acts.cardOf(issue(12, [])));
  const tip = b('-c', 'user.name=B', '-c', 'user.email=b@example.com', 'commit-tree', 'main^{tree}', '-p', 'main', '-m', 'earlier work');
  b('update-ref', `refs/heads/${branch}`, tip);
  const { request, repo } = door(SESSION);
  await acts.perform(gitSteps(), request, { repo });
  assert.strictEqual(b('rev-parse', `${branch}^`), tip);
});

test('R4.b: a push never replaces a branch that moved, and the claim says so', async () => {
  const { b, door } = world();
  const { request } = door(SESSION);
  const main = b('rev-parse', 'main');
  const mine = await request('POST', 'git/commits', { message: 'mine', tree: b('rev-parse', 'main^{tree}'), parents: [main] });
  const other = b('-c', 'user.name=B', '-c', 'user.email=b@example.com', 'commit-tree', 'main^{tree}', '-p', 'main', '-m', 'other');
  b('update-ref', 'refs/heads/work/X1', other);
  await assert.rejects(request('POST', 'git/refs', { ref: 'refs/heads/work/X1', sha: mine.sha }), /rejected|fetch first/);
  await assert.rejects(request('PATCH', 'git/refs/heads/work/X1', { sha: mine.sha }), /rejected|fetch first/);
  assert.strictEqual(b('rev-parse', 'work/X1'), other);
});

test('R4.b: a workflow, a terminal and a checkout of another repository keep to the API', async () => {
  const { door, w } = world();
  const ask = (env) => door(env).request('POST', 'git/refs', { ref: 'refs/heads/x', sha: 'a' });
  await assert.rejects(ask({ PATH: process.env.PATH }), /403/);
  await assert.rejects(ask({ ...SESSION, GITHUB_ACTIONS: 'true' }), /403/);
  w('remote', 'set-url', 'origin', 'https://github.com/o/other.git');
  await assert.rejects(ask(SESSION), /403/);
});

test('R4.b: the commit of the checkout\'s branch is read from the project\'s own checkout only', () => {
  const { localTip } = require('../src/node/github-write.js');
  const { work, w } = world();
  w('branch', 'work/X1');
  assert.strictEqual(localTip('o/r', 'work/X1', { FLOW_PROJECT: work }), w('rev-parse', 'work/X1'));
  assert.deepStrictEqual([localTip('o/r', 'work/X2', { FLOW_PROJECT: work }), localTip('o/other', 'work/X1', { FLOW_PROJECT: work })], ['', '']);
});
