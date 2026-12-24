// A project without GitHub on this machine, for the tests of the local mode (SPEC R10): a true Git repository, a store, the page, an agent and the program. Whoever
// requires this file has its network shut: a connection to another machine, or git asking the project's remote, fails the test.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { tmp } = require('./tmp.js');
const { sh } = require('./actions.js');
const { DESIGN, bodyOf } = require('./provisional-world.js');
const versions = require('../src/template/versions.js');
const settings = require('../src/settings.js');
const store = require('../src/store/store.js');
const { memory } = require('../src/store/memory.js');
const { remote } = require('../src/store/remote.js');
const { folder } = require('../src/node/local/folder.js');
const { serve } = require('../src/node/local/program.js');
const { none } = require('../src/node/local/none.js');
const { flow } = require('../src/node/local/index.js');

// Nothing of a test leaves the machine: a connection to another one fails the test, and so does a program that would make one.
const left = [];
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...a) {
  const o = Array.isArray(a[0]) ? a[0][0] : a[0];
  if (o && typeof o === 'object' && !o.path && !['127.0.0.1', 'localhost'].includes(o.host)) { left.push(`${o.host}:${o.port}`); throw new Error(`a connection to ${o.host}`); }
  return connect.apply(this, a);
};
const bin = tmp(), asked = path.join(bin, 'asked');
for (const p of ['gh', 'curl', 'ssh', 'leak']) fs.writeFileSync(path.join(bin, p), `#!/bin/sh\necho "${p} $*" >> ${asked}\nexit 1\n`, { mode: 0o755 });
// Where git would ask GitHub, it starts `leak` instead, and it reaches nothing else but files.
Object.assign(process.env, { PATH: `${bin}${path.delimiter}${process.env.PATH}`, GIT_ALLOW_PROTOCOL: 'file:ext' });
for (const k of ['GH_TOKEN', 'GITHUB_TOKEN', 'GITHUB_REPOSITORY']) delete process.env[k];
test.afterEach(() => { assert.deepStrictEqual(left.splice(0), []); assert.ok(!fs.existsSync(asked), fs.existsSync(asked) ? fs.readFileSync(asked, 'utf8') : ''); });

const STORES = {
  memory: async () => { const k = memory(); return { at: (from) => store.open(k, { from }), end: async () => {} }; },
  folder: async (dir) => {
    const at = (from) => store.open(folder(dir, { every: 30 }), { from });
    const program = await serve(at('page'));
    return { at: (from) => (from === 'page' ? remote(program.address) : at(from)), end: () => program.close() };
  },
};

const VALUES = { ...settings.defaults(), visible: 'README.md' };
// A project with a remote that nobody may ask, its base checked out, and the three doors to the store: the page, a command, the program.
async function world(kind, { check = 'test ! -e bad.txt', values = VALUES } = {}) {
  const home = tmp(), dir = path.join(home, 'project'), beside = path.join(home, 'project.issues');
  sh(['init', '-q', '-b', 'main', dir]);
  for (const [k, v] of [['user.name', 'p'], ['user.email', 'p@example.com'], ['remote.origin.url', 'https://github.com/o/r.git'], ['remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*'], [`url.ext::${path.join(bin, 'leak')} .insteadOf`, 'https://github.com/']]) sh(['config', k, v], dir);
  const w = { from: (from) => s.at(from), dir, beside, git: (...a) => sh(a, dir), said: [] };
  w.commit = (files, message) => { for (const [f, t] of Object.entries(files)) { if (t == null) fs.rmSync(path.join(dir, f)); else fs.writeFileSync(path.join(dir, f), t); } w.git('add', '-A'); w.git('commit', '-q', '-m', message); };
  w.commit({ 'README.md': 'the project\n' }, 'base');
  const s = await STORES[kind](beside);
  const merger = none({ dir, folder: beside, check });
  const over = (from, connection) => flow({ store: s.at(from), connection, settings: values });
  Object.assign(w, { store: s.at('command'), page: over('page', none({ dir })), agent: over('command', none({ dir })), program: over('program', merger) });
  w.look = async () => { const out = await w.program.look((t) => w.said.push(t)); return { ...out, said: w.said.splice(0).join('\n') }; };
  w.at = async (n) => { const i = await w.store.read(n); return i.state === 'closed' ? 'closed' : i.labels.filter((l) => l !== 'se:package').sort().join(' '); };
  w.built = (n, text = bodyOf(n)) => ({ body: text });
  // An agent works on the branch of its claim, in the project's own checkout, and leaves the base checked out.
  w.work = (n, files) => { w.git('checkout', '-q', `work/ER1.${n}`); w.commit(files, `Build ${n}`); w.git('checkout', '-q', 'main'); };
  w.stamp = async (n, text, event) => versions.stamp((await w.store.read(n)).body, text, { date: '2026-12-24', event, by: '', what: 'The work.' });
  // Up to a build that waits for the person.
  w.upTo = async (n, files) => {
    await w.agent.act(null, 'create', { body: DESIGN(bodyOf(n)) });
    await w.page.act(n, 'plan');
    await w.agent.act(n, 'pull');
    await w.agent.act(n, 'push', { body: DESIGN(bodyOf(n)) });
    await w.page.act(n, 'bless');
    await w.agent.act(n, 'pull');
    w.work(n, files);
    await w.agent.act(n, 'push', { body: await w.stamp(n, bodyOf(n), 'Built') });
  };
  w.issue = async (n) => { const i = await w.store.read(n); return { ...i, comments: i.comments.map((c) => c.body), from: i.comments.map((c) => c.from) }; };
  w.end = async () => { merger.close(); await s.end(); };
  return w;
}
const within = (kind, run, o) => async () => { const w = await world(kind, o); try { await run(w); } finally { await w.end(); } };

// Runs a command of the built file as somebody does in a plain shell.
const { spawn } = require('node:child_process');
const BUILT = require('./built.js');
function start(cwd, args, env = {}) {
  const own = { ...process.env, ...env };
  for (const k of Object.keys(own)) if (/^CLAUDE|^COPILOT|^AI_AGENT$|^GITHUB_|^FLOW_|^NODE_TEST_CONTEXT$/.test(k) && !(k in env)) delete own[k];
  const child = spawn(process.execPath, [BUILT, ...args], { cwd, env: own });
  const p = { out: '', child, ended: new Promise((ok) => { child.on('close', ok); }) };
  for (const x of [child.stdout, child.stderr]) x.on('data', (d) => { p.out += d; });
  p.says = async (re) => { const end = Date.now() + 15000; while (!re.test(p.out)) { if (Date.now() > end) throw new Error(`it did not say ${re}: ${p.out}`); await new Promise((ok) => { setTimeout(ok, 20); }); } return re.exec(p.out); };
  return p;
}

const command = async (cwd, args, env) => { const p = start(cwd, args, env); return { code: await p.ended, out: p.out }; };

module.exports = { command, STORES, VALUES, world, within, start, DESIGN, bodyOf };
