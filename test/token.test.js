// Where the token comes from (src/node/token.js), and how often a program starts for it: with no token in the environment
// `gh auth token` gives it, and a program start takes long on some machines. So git counts too: no command here needs it.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const child = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { project } = require('./project.js');
const { tmp } = require('./tmp.js');

// A gh with a sign-in; the starts of gh and of git are counted: `gives(token)` signs another account in.
function signedIn(token) {
  const dir = tmp();
  const at = path.join(dir, 'token');
  const gh = {
    env: { GH_CONFIG_DIR: dir, GH_TOKEN: '', GITHUB_TOKEN: '' },
    gives(t) { fs.writeFileSync(at, t); fs.writeFileSync(path.join(dir, 'hosts.yml'), `user: ${t}\n${'#'.repeat(gh.nth += 1)}`); },
    nth: 0,
    starts() { const log = path.join(dir, 'log'); const n = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').length : 0; fs.rmSync(log, { force: true }); return n; },
  };
  fs.writeFileSync(path.join(dir, 'gh'), `#!/bin/sh\nprintf x >> '${dir}/log'\ncat '${at}'\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'git'), `#!/bin/sh\nprintf x >> '${dir}/log'\nPATH='${process.env.PATH}' exec git "$@"\n`, { mode: 0o755 });
  gh.env.PATH = `${dir}:${process.env.PATH}`;
  gh.gives(token);
  return gh;
}
const posix = { skip: process.platform === 'win32' };

test('R3.g: a command that asks GitHub starts one program, gh, and an answer of the copy none, while the sign-in of gh is the same', posix, () => {
  const p = project();
  const gh = signedIn('a');
  const env = { ...gh.env, FLOW_CACHE: tmp() };
  // [the programs started, whether the copy answered]
  const ask = (args, more = {}) => { const r = p.flow([...args, '--json'], { ...env, ...more }); assert.strictEqual(r.status, 0, r.stderr); const j = JSON.parse(r.stdout); return [gh.starts(), args[0] === 'pull' ? j.read.requests === 0 : j.age !== undefined]; };
  const pull = ['pull', '--as', 'agent'];
  assert.deepStrictEqual(ask(pull), [1, false]);
  assert.deepStrictEqual([ask(pull), ask(['help', '1']), ask(['moves', '1', '--as', 'runner'])], [[0, true], [0, true], [0, true]]);
  gh.gives('b');
  assert.deepStrictEqual([ask(pull), ask(pull)], [[1, false], [0, true]], 'another account');
  gh.gives('b');
  assert.deepStrictEqual([ask(pull), ask(pull)], [[1, true], [0, true]], 'the same account, signed in again');
  // A session with a token of its own: this user owns the copy, and still it is not for that token.
  assert.deepStrictEqual(ask(pull, { GH_TOKEN: 'fewer rights' }), [0, false]);
  assert.deepStrictEqual([ask(pull), ask(pull)], [[1, false], [0, true]], 'and the other way round');
});

test('R8.d, R6.g: the MCP server and a round start one program, gh, once, whatever they ask', posix, () => {
  const p = project();
  const gh = signedIn('a');
  const call = (id, name, args) => JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
  const roles = { integrator: [['round', {}], ['settings', {}], ['round', {}]], agent: [['pull', {}], ['help', { card: '1' }], ['claim', { card: '1' }], ['moves', { card: '1' }]] };
  for (const [role, calls] of Object.entries(roles)) {
    const input = [['how', { role }], ...calls].map(([name, args], k) => call(k, name, args)).join('\n');
    const r = child.spawnSync(process.execPath, ['.flow/flow.html', 'mcp'], { cwd: p.root, encoding: 'utf8', input: `${input}\n`, env: { ...p.env, ...gh.env } });
    const said = r.stdout.trim().split('\n').map((l) => JSON.parse(l)).filter((m) => m.result);
    assert.deepStrictEqual(said.map((m) => !!m.result.isError), Array(calls.length + 1).fill(false), r.stdout + r.stderr);
    assert.strictEqual(gh.starts(), 1, role);
  }
  assert.strictEqual(p.flow(['round', '--json'], gh.env).status, 0);
  assert.strictEqual(gh.starts(), 1);
});

test('R8.d: a server that lives on asks gh again when its sign-in changes, and when it had none', (t) => {
  const { tokenOf, need } = require('../src/node/token.js');
  const dir = tmp();
  const env = { GH_CONFIG_DIR: dir };
  let gives = '';
  const ran = t.mock.method(child, 'execFileSync', () => { if (!gives) throw new Error('not signed in'); return `${gives}\n`; });
  const starts = () => ran.mock.callCount();
  assert.throws(() => need(env), /no GitHub token: .*; expected .*; remedy: /);
  gives = 'a';
  fs.writeFileSync(path.join(dir, 'hosts.yml'), 'user: a');
  assert.deepStrictEqual([tokenOf(env), tokenOf(env), starts()], ['a', 'a', 2]);
  gives = 'bb';
  fs.writeFileSync(path.join(dir, 'hosts.yml'), 'user: bb');
  assert.deepStrictEqual([tokenOf(env), tokenOf(env), starts()], ['bb', 'bb', 3]);
  assert.deepStrictEqual([tokenOf({ ...env, GITHUB_TOKEN: 'mine' }), starts()], ['mine', 3], 'the environment comes first');
});
