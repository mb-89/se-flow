// The flow without GitHub (SPEC R10.e, R10.f, R10.g): one issue goes the whole way over each store, with the acts, the order and the merge that a
// project on GitHub has, and with a real Git repository and a real check. Nothing may leave the machine.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { tmp } = require('./tmp.js');
const { sh } = require('./actions.js');
const { DESIGN, bodyOf, start: github } = require('./provisional-world.js');
const act = require('../src/node/act.js');
const reader = require('../src/node/github.js');
const pull = require('../src/pull.js');
const { cardOf } = require('../src/acts.js');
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

// The same script on GitHub: the fake of the other tests, with the acts, the reader and the merge as a project there has them.
async function onGitHub() {
  const g = await github([], { setting: 'off' });
  const how = { request: g.request, repo: { owner: 'o', name: 'r', full: 'o/r' }, env: {} };
  const as = (role) => {
    const run = async (n, name, o = {}) => {
      const out = await act.run(n, name, { role, base: 'main', provisional: 'off', ...(name === 'push' ? { built: { nothing: false, local: () => '' } } : {}), ...o }, how);
      // The person writes with their own sign-in.
      if (role === 'person') for (const c of g.issues[n].notes.filter((x) => /^<!-- se:answer/.test(x.body) && !/"by":/.test(x.body))) Object.assign(c, { author_association: 'OWNER', user: { login: 'person' } });
      return out;
    };
    return { act: run, next: async () => pull.pull({ role, settings: VALUES, plan: (await reader.read('o/r', (m, p, b) => g.request(m, p.replace(/^repos\/o\/r\//, ''), b))).plan }) };
  };
  return {
    agent: as('agent'), page: as('person'), end: () => g.close(), at: async (n) => g.at(n), git: (...a) => sh(a, g.git), work: (n, files) => g.write(n, files),
    stamp: async (n, text, event) => versions.stamp(g.issues[n].body, text, { date: '2026-12-24', event, by: '', what: 'The work.' }),
    look: async () => ({ said: await g.look({ provisional: 'off' }) }),
    issue: async (n) => { const i = g.issues[n]; return { number: n, title: i.title, body: i.body, state: i.state, reason: i.state_reason || null, labels: cardOf(i).labels, blockedBy: i.blockedBy || [], comments: i.notes.map((c) => c.body) }; },
  };
}

// ---------- the whole way ----------

async function wholeWay(w) {
  const states = [], seen = async (what) => states.push(`${what}: ${await w.at(1)}`);
  const design = DESIGN(bodyOf(1));
  const put = await w.agent.act(null, 'create', { body: design });
  assert.strictEqual(put.number, 1);
  await seen('put in');
  assert.strictEqual((await w.agent.next()).next, null, 'nobody planned it yet');
  await w.page.act(1, 'plan');
  await seen('planned');
  const first = (await w.agent.next()).next;
  assert.deepStrictEqual([first.card.number, first.move.to], [1, 'design']);
  await w.agent.act(1, 'pull', { by: 'a worker' });
  await seen('claimed');
  assert.strictEqual((await w.agent.next()).next, null, 'one at a time');
  await w.agent.act(1, 'push', { body: design });
  await seen('designed');
  assert.strictEqual((await w.page.next()).next.card.number, 1, 'it waits for the person');
  await w.page.act(1, 'bless');
  await seen('blessed');
  const build = async (text) => {
    const { next } = await w.agent.next();
    assert.deepStrictEqual([next.card.number, next.move.to], [1, 'build']);
    assert.strictEqual((await w.agent.act(1, 'pull', { by: 'a worker' })).branch, 'work/ER1.1');
    await seen('claimed');
    w.work(1, { 'README.md': text });
    await w.agent.act(1, 'push', { body: await w.stamp(1, bodyOf(1), 'Built') });
    await seen('built');
    const early = await w.look();
    assert.strictEqual(w.git('log', '--format=%s', 'main'), 'base', `nothing goes in before the yes: ${early.said}`);
  };
  await build('the project, with too many words\n');
  await w.page.act(1, 'send back', { text: 'Say it shorter.' });
  await seen('sent back');
  await build('the project, shorter\n');
  assert.strictEqual((await w.page.next()).next.card.number, 1);
  await w.page.act(1, 'bless');
  await seen('blessed');
  const { said } = await w.look();
  assert.strictEqual(await w.at(1), 'closed', said);
  await seen('merged');
  return { states, issue: await w.issue(1), log: w.git('log', '--first-parent', '--format=%s%n%b', 'main'), text: w.git('show', 'main:README.md') };
}

const results = {};
for (const kind of Object.keys(STORES)) {
  test(`R10.g: ${kind}: one issue goes the whole way, from its text over a send-back to the merge`, within(kind, async (w) => {
    const r = results[kind] = await wholeWay(w);
    assert.deepStrictEqual(r.states, ['put in: se:backlog', 'planned: ', 'claimed: se:design', 'designed: se:wait-input', 'blessed: se:input-blessed', 'claimed: se:build', 'built: se:wait-output', 'sent back: se:sent-back', 'claimed: se:build', 'built: se:wait-output', 'blessed: se:output-blessed', 'merged: closed']);
    assert.strictEqual(fs.readFileSync(path.join(w.dir, 'README.md'), 'utf8'), 'the project, shorter\n', 'the files of the checkout moved with the base');
    assert.strictEqual(w.git('status', '--porcelain'), '');
    assert.strictEqual(w.git('for-each-ref', 'refs/remotes'), '', 'no branch of the remote is there');
    assert.strictEqual(w.git('config', 'remote.origin.url'), 'https://github.com/o/r.git');
    assert.match(r.log, /^Merge work\/ER1\.1: .*\n[\s\S]*blessed by the person/);
    const { comments, from } = r.issue;
    assert.deepStrictEqual(from.filter((x, k) => /se:answer/.test(comments[k])), ['page', 'page', 'page'], 'each answer says where it came from');
    delete r.issue.from;
  }));
}
test('R10.g: GitHub: the same script goes the same way', async () => { const w = await onGitHub(); try { results.GitHub = await wholeWay(w); } finally { await w.end(); } });

// The same words with the same name for each commit, time and check, in the order in which they come. Who has the issues names the project and the check.
function plain(x) {
  const names = new Map();
  return JSON.parse(JSON.stringify(x).replace(/\d{4}-\d\d-\d\d(T[\d:.]+Z)?/g, 'TIME').replace(/https:\/\/github\.com\/o\/r\/actions\/runs\/\d+|checks\/\d+\.log/g, 'CHECK').replace(/\blocal\/project#|\bo\/r#/g, 'PROJECT#')
    .replace(/\b[0-9a-f]{40}\b|`[0-9a-f]{7}`/g, (m) => { const k = m.replace(/`/g, '').slice(0, 7); if (!names.has(k)) names.set(k, `commit ${names.size + 1}`); return names.get(k); }));
}
test('R10.g: the issue, its labels, its comments and the base are the same over each store and on GitHub', () => {
  const FIELDS = ['number', 'title', 'body', 'state', 'reason', 'labels', 'blockedBy', 'comments'];
  const [first, ...others] = ['GitHub', 'memory', 'folder'].map((k) => plain({ ...results[k], issue: Object.fromEntries(FIELDS.map((f) => [f, results[k].issue[f]])) }));
  assert.ok(first.issue.comments.length > 8);
  for (const o of others) assert.deepStrictEqual(o, first);
});

// ---------- the yes ----------

test('R10.c: no command gives a yes of the person, whatever its environment says', within('folder', async (w) => {
  await w.agent.act(null, 'create', { body: DESIGN(bodyOf(1)) });
  await w.page.act(1, 'plan');
  await w.agent.act(1, 'pull');
  await w.agent.act(1, 'push', { body: DESIGN(bodyOf(1)) });
  const was = await w.store.read(1);
  for (const env of [{}, { COPILOT_CLI: '1', COPILOT_AGENT_SESSION_ID: 'x' }, { AI_AGENT: 'github_copilot_vscode_agent' }, { TERM: 'xterm' }]) {
    await assert.rejects(w.agent.act(1, 'bless', { role: 'person', env }), /this comes from the command, and that is no person; expected the agent; remedy: the person makes the move on the page/);
    for (const name of ['bless', 'send back', 'park', 'urgent', 'backlog']) await assert.rejects(w.agent.act(1, name, { text: 'why not', env }), /of person, not of agent/, name);
  }
  await assert.rejects(w.program.act(1, 'bless'), /of person, not of tool/);
  assert.deepStrictEqual(await w.store.read(1), was, 'nothing is written');
}));

// ---------- two at once ----------

for (const kind of Object.keys(STORES)) {
  test(`R10.a: ${kind}: two that claim, answer or write at the same moment never both do`, within(kind, async (w) => {
    const all = await Promise.all([1, 2, 3].map((n) => w.agent.act(null, 'create', { body: DESIGN(bodyOf(n)) })));
    assert.deepStrictEqual(all.map((x) => x.number).sort(), [1, 2, 3], 'each new issue has its own number');
    await w.page.act(1, 'plan');
    const claims = await Promise.allSettled([1, 2, 3].map((k) => w.agent.act(1, 'pull', { by: `worker ${k}`, owner: `session:${k}` })));
    assert.strictEqual(claims.filter((x) => x.status === 'fulfilled').length, 1);
    for (const x of claims.filter((y) => y.status === 'rejected')) assert.match(x.reason.message, /has changed since it was read|was claimed by session:\d|no move "pull"/);
    const i = await w.store.read(1);
    assert.deepStrictEqual([i.comments.length, i.labels.filter((l) => l === 'se:design').length], [1, 1], 'and the others left no word');
  }));
}

test('R10.a: an answer whose issue changed since it was read is not written, and leaves nothing behind', within('folder', async (w) => {
  await w.agent.act(null, 'create', { body: DESIGN(bodyOf(1)) });
  await w.page.act(1, 'plan');
  await w.agent.act(1, 'pull');
  await w.agent.act(1, 'push', { body: DESIGN(bodyOf(1)) });
  const { door } = require('../src/store/door.js'), acts = require('../src/acts.js');
  const request = door(w.store.from && store.open(folder(w.beside), { from: 'page' }), none({ dir: w.dir }));
  const card = acts.cardOf(await request('GET', 'issues/1'));
  await w.agent.act(1, 'attach', { text: 'A find.' });
  const was = await w.store.read(1);
  await assert.rejects(acts.perform(acts.steps(card, 'bless', { role: 'person' }).steps, request), /#1 has changed since it was read, so nothing was written/);
  assert.deepStrictEqual(await w.store.read(1), was);
}));

// ---------- the check and the merge ----------

test('R10.f: a red check merges nothing: the issue goes back with what the check said, and comes in once it is green', within('folder', async (w) => {
  await w.upTo(1, { 'README.md': 'more\n', 'bad.txt': 'x\n' });
  await w.page.act(1, 'bless');
  const r = await w.look();
  assert.strictEqual(await w.at(1), 'se:sent-back', r.said);
  assert.strictEqual(w.git('log', '--format=%s', 'main'), 'base');
  const said = (await w.store.read(1)).comments.pop();
  assert.match(said.body, /merged in is red: checks\/1\.log, also after its failed jobs ran once more[\s\S]*The command ended with 1/);
  assert.strictEqual(said.from, 'program');
  assert.ok(fs.existsSync(path.join(w.beside, 'checks', '1.log')));
  await w.agent.act(1, 'pull');
  // The same commit once more is no work.
  await assert.rejects(w.agent.act(1, 'push', { body: await w.stamp(1, bodyOf(1), 'Rebuilt') }), (e) => /the branch work\/ER1\.1 holds no work of this build; .*remedy: git commit your work on the branch work\/ER1\.1/.test(e.message) && !/git push|origin|GitHub/.test(e.message));
  w.work(1, { 'bad.txt': null });
  await w.agent.act(1, 'push', { body: await w.stamp(1, bodyOf(1), 'Rebuilt') });
  await w.page.act(1, 'bless');
  assert.strictEqual((await w.look()).changed, 1);
  assert.strictEqual(await w.at(1), 'closed');
}));

test('R10.f: the check runs on the work with the newest base in it, and a conflict goes back to a worker', within('folder', async (w) => {
  await w.upTo(1, { 'README.md': 'one\n' });
  await w.upTo(2, { 'a.txt': 'two\n' });
  await w.upTo(3, { 'README.md': 'three\n' });
  for (const n of [1, 2, 3]) await w.page.act(n, 'bless');
  const r = await w.look();
  assert.deepStrictEqual([await w.at(1), await w.at(2), await w.at(3)], ['closed', 'closed', 'se:sent-back'], r.said);
  assert.match((await w.store.read(3)).comments.pop().body, /conflicts with main[\s\S]*README\.md/);
  assert.strictEqual(w.git('show', 'main:README.md'), 'one');
  assert.strictEqual(w.git('show', 'main:a.txt'), 'two');
}));

test('R10.f: a base that moves while the check runs is checked again, and one with open changes of the person stays as it is', within('folder', async (w) => {
  await w.upTo(1, { 'README.md': 'one\n' });
  await w.page.act(1, 'bless');
  // The first check makes a commit in the project, as somebody at work there would.
  const flag = path.join(w.beside, 'moved');
  const own = none({ dir: w.dir, folder: w.beside, check: `[ -e "${flag}" ] || { touch "${flag}"; cd "${w.dir}" && echo x > by-hand.txt && git add by-hand.txt && git commit -q -m "By hand"; }` });
  const program = flow({ store: store.open(folder(w.beside), { from: 'program' }), connection: own, settings: VALUES });
  fs.writeFileSync(path.join(w.dir, 'README.md'), 'my own words, not committed\n');
  const said = [];
  try {
    assert.deepStrictEqual((await program.look((t) => said.push(t))).changed, 0, said.join('\n'));
    assert.match(said.join('\n'), /main moved [\s\S]*#1: left as it is, main is checked out in .*expected no change there that is not committed, .*; remedy: /);
    assert.strictEqual(fs.readFileSync(path.join(w.dir, 'README.md'), 'utf8'), 'my own words, not committed\n');
    assert.strictEqual(await w.at(1), 'se:output-blessed', 'the yes stands');
    w.git('checkout', '-q', '--', 'README.md');
    assert.strictEqual((await program.look((t) => said.push(t))).changed, 1, said.join('\n'));
  } finally { own.close(); }
  assert.deepStrictEqual([w.git('show', 'main:README.md'), w.git('show', 'main:by-hand.txt')], ['one', 'x']);
}));

test('R10.f: an output that nobody sees goes in by the rule, as on GitHub, and the record says that the tool wrote it', within('memory', async (w) => {
  await w.upTo(1, { 'f.js': 'let a = 1;\n' });
  const r = await w.look();
  assert.strictEqual(await w.at(1), 'closed', r.said);
  const yes = (await w.store.read(1)).comments.filter((c) => /se:answer/.test(c.body)).pop();
  assert.strictEqual(yes.from, 'program');
  assert.match(yes.body, /"by":"tool"[\s\S]*Accepted by the rule/);
}));

test('R10.f: the check has a fresh copy with no remote, and leaves nothing behind', within('memory', async (w) => {
  const out = path.join(w.beside, 'seen');
  const own = none({ dir: w.dir, folder: w.beside, check: `{ pwd; git remote; git status --porcelain; } > "${out}"` });
  try {
    own.sync();
    const { workflow_run_id: id } = await own.request('POST', 'actions/workflows/check/dispatches', { ref: 'main' });
    await own.quiet();
    assert.strictEqual((await own.request('GET', `actions/runs/${id}`)).conclusion, 'success');
  } finally { own.close(); }
  const [where, ...rest] = fs.readFileSync(out, 'utf8').trim().split('\n');
  assert.deepStrictEqual(rest, []);
  assert.ok(!fs.existsSync(where));
}));

// What the person has in their folder when the merge comes: it stays, the yes stands, and the next look merges.
const HELD = {
  'a file of theirs that git ignores': { files: { 'x.txt': 'of the work\n' }, before: (w) => { fs.appendFileSync(path.join(w.dir, '.git/info/exclude'), 'x.txt\n'); fs.writeFileSync(path.join(w.dir, 'x.txt'), 'mine\n'); }, stays: (w) => assert.strictEqual(fs.readFileSync(path.join(w.dir, 'x.txt'), 'utf8'), 'mine\n'), after: (w) => fs.rmSync(path.join(w.dir, 'x.txt')) },
  'a change that is not committed, where their git puts such a change away by itself': { files: { 'README.md': 'one\n' }, before: (w) => { w.git('config', 'merge.autostash', 'true'); fs.writeFileSync(path.join(w.dir, 'README.md'), 'mine\n'); }, stays: (w) => { assert.strictEqual(fs.readFileSync(path.join(w.dir, 'README.md'), 'utf8'), 'mine\n'); assert.strictEqual(w.git('stash', 'list'), ''); }, after: (w) => w.git('checkout', '-q', '--', 'README.md') },
  'a rebase of the base': {
    files: { 'README.md': 'one\n' }, before: (w) => { w.git('branch', 'other'); w.commit({ 'c.txt': 'mine\n' }, 'Mine'); w.git('checkout', '-q', 'other'); w.commit({ 'c.txt': 'theirs\n' }, 'Theirs'); w.git('checkout', '-q', 'main'); assert.throws(() => w.git('rebase', 'other')); },
    stays: (w) => assert.ok(fs.existsSync(path.join(w.dir, '.git/rebase-merge'))), after: (w) => { w.git('rebase', '--abort'); assert.strictEqual(w.git('symbolic-ref', '--short', 'HEAD'), 'main'); },
  },
};
for (const [name, c] of Object.entries(HELD)) {
  test(`R10.f: the merge waits for ${name}`, within('memory', async (w) => {
    await w.upTo(1, c.files);
    await w.page.act(1, 'bless');
    c.before(w);
    const main = w.git('rev-parse', 'main');
    const { said } = await w.look();
    c.stays(w);
    assert.strictEqual(w.git('rev-parse', 'main'), main);
    assert.strictEqual(await w.at(1), 'se:output-blessed', said);
    assert.match(said, /left as it is, main is .*expected .*remedy: .*the next look tries again/);
    c.after(w);
    const again = await w.look();
    assert.strictEqual(await w.at(1), 'closed', again.said);
    // The same commit was green already, so it is not tested twice.
    assert.strictEqual(fs.readdirSync(path.join(w.beside, 'checks')).length, 1);
  }));
}

test('R10.f: a setting of the person for merges changes nothing, and a worktree whose folder is gone holds nothing up', within('memory', async (w) => {
  await w.upTo(1, { 'README.md': 'one\n' });
  await w.page.act(1, 'bless');
  w.git('config', 'branch.main.mergeoptions', '--squash');
  const other = path.join(tmp(), 'gone');
  w.git('worktree', 'add', '-q', '-b', 'other', other);
  fs.rmSync(other, { recursive: true });
  const { said } = await w.look();
  assert.strictEqual(await w.at(1), 'closed', said);
  assert.strictEqual(w.git('show', 'main:README.md'), 'one');
  assert.strictEqual(w.git('status', '--porcelain'), '');
}));

test('R10.f: work that is handed in or blessed while the check of another issue runs is judged as it is then', within('folder', async (w) => {
  await w.upTo(1, { 'README.md': 'one\n' });
  await w.upTo(2, { 'a.txt': 'two\n' });
  await w.page.act(2, 'send back', { text: 'Again.' });
  await w.page.act(1, 'bless');
  let ready;
  const flag = path.join(w.beside, 'go');
  const own = none({ dir: w.dir, folder: w.beside, check: `while [ ! -e "${flag}" ]; do sleep 0.05; done` });
  const program = flow({ store: store.open(folder(w.beside), { from: 'program' }), connection: own, settings: VALUES });
  const said = [];
  const request = own.request;
  own.request = async (m, p, b) => { if (/dispatches$/.test(p) && ready) { ready(); ready = null; } return request(m, p, b); };
  const started = new Promise((ok) => { ready = ok; });
  try {
    const looking = program.look((t) => said.push(t));
    await started;
    await w.agent.act(2, 'pull');
    w.work(2, { 'a.txt': 'two, again\n' });
    await w.agent.act(2, 'push', { body: await w.stamp(2, bodyOf(2), 'Rebuilt') });
    await w.page.act(2, 'bless');
    await w.upTo(3, { 'b.txt': 'three\n' });
    await w.page.act(3, 'bless');
    fs.writeFileSync(flag, '');
    await looking;
  } finally { own.close(); }
  assert.deepStrictEqual([await w.at(1), await w.at(2), await w.at(3)], ['closed', 'closed', 'closed'], said.join('\n'));
  assert.strictEqual(w.git('show', 'main:a.txt'), 'two, again');
}));

// What somebody does with git in the project while the check of #1 runs: `during` once, in the first check. Answers a look.
function during(w, does) {
  const own = none({ dir: w.dir, folder: w.beside, check: 'true' }), request = own.request;
  let once = does;
  own.request = async (m, p, b) => { const r = await request(m, p, b); if (/dispatches$/.test(p) && once) { const f = once; once = null; f(); } return r; };
  const program = flow({ store: w.from('program'), connection: own, settings: VALUES });
  return { look: async () => { const said = []; await program.look((t) => said.push(t)); return said.join('\n'); }, end: () => own.close() };
}
const DURING = {
  'takes a commit out of the base': { start: (w) => w.commit({ 'dropped.txt': 'x\n' }, 'To drop'), does: (w) => w.git('reset', '-q', '--hard', 'HEAD~1'), then: (w) => assert.throws(() => w.git('show', 'main:dropped.txt')) },
  'puts a commit on the work branch': { does: (w) => { w.work(1, { 'a.txt': 'late\n' }); }, stays: 'se:wait-output', then: () => {} },
  'takes the work branch away': { does: (w) => w.git('branch', '-q', '-m', 'work/ER1.1', 'kept'), back: (w) => w.git('branch', '-q', '-m', 'kept', 'work/ER1.1'), then: () => {} },
};
for (const [name, c] of Object.entries(DURING)) {
  test(`R10.f: while a check runs, somebody ${name}: nothing goes in that was not checked, and the yes is not lost`, within('memory', async (w) => {
    await w.upTo(1, { 'README.md': 'one\n' });
    if (c.start) c.start(w);
    await w.page.act(1, 'bless');
    const main = () => w.git('log', '--format=%s', 'main');
    const d = during(w, () => c.does(w));
    try {
      const said = await d.look();
      assert.strictEqual(await w.at(1), 'se:output-blessed', said);
      assert.doesNotMatch(main(), /Merge/);
      if (c.back) c.back(w);
      const again = await d.look();
      assert.strictEqual(await w.at(1), c.stays || 'closed', again);
      c.then(w);
    } finally { d.end(); }
  }));
}

test('R10.f: a merge that the person takes back holds up no later one, and a base that was repaired lets the same work in', within('memory', async (w) => {
  await w.upTo(1, { 'README.md': 'one\n' });
  await w.upTo(2, { 'a.txt': 'two\n' });
  await w.page.act(1, 'bless');
  await w.look();
  w.git('reset', '-q', '--hard', 'main~1');
  await w.page.act(2, 'bless');
  assert.strictEqual(await w.at(2), 'se:output-blessed');
  const { said } = await w.look();
  assert.strictEqual(await w.at(2), 'closed', said);
  assert.strictEqual(w.git('show', 'main:README.md'), 'the project');
  // Red by a fault of the base; the worker changes nothing.
  w.commit({ 'bad.txt': 'x\n' }, 'A fault');
  await w.upTo(3, { 'f.js': 'let a = 1;\n' });
  await w.look();
  assert.strictEqual(await w.at(3), 'se:sent-back');
  w.commit({ 'bad.txt': null }, 'Repaired');
  await w.agent.act(3, 'pull');
  await w.agent.act(3, 'push', { body: await w.stamp(3, bodyOf(3), 'Rebuilt'), built: { nothing: true } });
  const last = await w.look();
  assert.strictEqual(await w.at(3), 'closed', last.said);
}));

test('R10.f: a work branch may get a name below that of one that is gone', within('memory', async (w) => {
  const c = none({ dir: w.dir, folder: w.beside, check: 'true' });
  try {
    w.git('branch', 'work/x');
    c.sync();
    w.git('branch', '-D', 'work/x');
    w.git('branch', 'work/x/y');
    c.sync();
    assert.strictEqual((await c.request('GET', 'branches/work/x/y')).commit.sha, w.git('rev-parse', 'main'));
    await assert.rejects(c.request('GET', 'branches/work/x'), /is not there/);
  } finally { c.close(); }
}));

test('R10.f: a project with only its newest commits is refused with the cause', within('memory', async (w) => {
  w.commit({ 'a.txt': 'x\n' }, 'More');
  const dir = path.join(tmp(), 'short');
  sh(['clone', '-q', '--depth', '1', `file://${w.dir}`, dir]);
  const c = none({ dir, folder: `${dir}.issues`, check: 'true' });
  assert.throws(() => c.sync(), /only the newest commits; expected .*; remedy: git fetch --unshallow/);
  c.close();
}));

test('R10.f: a check that leaves a program behind ends all the same, and one that is stopped with the program judges nothing', within('memory', async (w) => {
  await w.upTo(1, { 'README.md': 'one\n' });
  await w.page.act(1, 'bless');
  const pid = path.join(w.beside, 'pid');
  const hides = none({ dir: w.dir, folder: w.beside, check: `setsid sh -c 'echo $$ > "${pid}"; exec sleep 30' & while [ ! -s "${pid}" ]; do sleep 0.02; done; sleep 30 & true` });
  try {
    hides.sync();
    const t = Date.now(), { workflow_run_id: id } = await hides.request('POST', 'actions/workflows/check/dispatches', { ref: 'main' });
    await hides.quiet();
    assert.ok(Date.now() - t < 10000);
    assert.strictEqual((await hides.request('GET', `actions/runs/${id}`)).conclusion, 'success');
  } finally { hides.close(); process.kill(Number(fs.readFileSync(pid, 'utf8')), 'SIGKILL'); }
  const slow = none({ dir: w.dir, folder: w.beside, check: 'sleep 30' }), said = [];
  const looking = flow({ store: w.from('program'), connection: slow, settings: VALUES }).look((t) => said.push(t));
  setTimeout(() => slow.close(), 500);
  await looking;
  assert.strictEqual(await w.at(1), 'se:output-blessed', said.join('\n'));
  assert.match(said.join('\n'), /#1: left as it is, the program is ending; expected .*remedy: /);
}));

test('R10.a, R10.f: an issue that nobody can read still blocks what waits for it, and is named', within('folder', async (w) => {
  await w.upTo(1, { 'README.md': 'one\n' });
  const blocked = (n) => bodyOf(n).replace('blocked_by: []', 'blocked_by: ["#1"]');
  await w.agent.act(null, 'create', { body: DESIGN(blocked(2)) });
  await w.page.act(2, 'plan');
  await w.agent.act(2, 'pull');
  await w.agent.act(2, 'push', { body: DESIGN(blocked(2)) });
  await w.page.act(2, 'bless');
  const builds = async () => (await w.agent.next()).order.map((x) => x.card.number);
  assert.deepStrictEqual(await builds(), [], '#2 waits for #1');
  const file = path.join(w.beside, '1.md'), text = fs.readFileSync(file, 'utf8');
  for (const change of [() => fs.writeFileSync(file, text.replace('state: open', 'state: opn')), () => fs.rmSync(file)]) {
    change();
    assert.deepStrictEqual(await builds(), [], 'and still does');
  }
  fs.writeFileSync(file, text.replace('state: open', 'state: opn'));
  assert.match((await w.look()).said, /#1: cannot be read.*the state is "opn"; expected .*remedy: /);
  fs.writeFileSync(file, text);
  await w.page.act(1, 'bless');
  await w.look();
  assert.deepStrictEqual(await builds(), [2]);
}));

test('R10.f: a project without the base branch is refused with the cause', within('memory', async (w) => {
  const c = none({ dir: w.dir, folder: w.beside, check: 'true', base: 'trunk' });
  assert.throws(() => c.sync(), /the project has no branch trunk; expected .*; remedy: .*runner_base/);
  c.close();
}));

// ---------- the command ----------

// Runs the built file as a person does at their own terminal.
const { spawn } = require('node:child_process');
const BUILT = require('./built.js');
function start(cwd, args, env = {}) {
  const own = { ...process.env, ...env };
  for (const k of Object.keys(own)) if (/^CLAUDE|^GITHUB_|^FLOW_|^NODE_TEST_CONTEXT$/.test(k) && !(k in env)) delete own[k];
  const child = spawn(process.execPath, [BUILT, 'local', ...args], { cwd, env: own });
  const p = { out: '', child, ended: new Promise((ok) => { child.on('close', ok); }) };
  for (const x of [child.stdout, child.stderr]) x.on('data', (d) => { p.out += d; });
  p.says = async (re) => { const end = Date.now() + 15000; while (!re.test(p.out)) { if (Date.now() > end) throw new Error(`it did not say ${re}: ${p.out}`); await new Promise((ok) => { setTimeout(ok, 20); }); } return re.exec(p.out); };
  return p;
}

test('R10.d, R10.f: the command gives the page its address, and merges what the person blesses there', within('folder', async (w) => {
  w.commit({ 'flow.yaml': 'visible: README.md\n' }, 'settings');
  await w.upTo(1, { 'README.md': 'one\n' });
  const p = start(w.dir, ['--check', 'test ! -e bad.txt', '--port', '0']);
  try {
    const [, address] = await p.says(/as you do: (http:\S+)/);
    const page = flow({ store: remote(address), connection: none({ dir: w.dir }), settings: VALUES });
    await page.act(1, 'bless');
    const end = Date.now() + 20000;
    while (await w.at(1) !== 'closed') { if (Date.now() > end) throw new Error(p.out); await new Promise((ok) => { setTimeout(ok, 50); }); }
    assert.strictEqual(w.git('show', 'main:README.md'), 'one');
  } finally { p.child.kill('SIGINT'); }
  assert.strictEqual(await p.ended, 0, p.out);
  assert.ok(!fs.existsSync(path.join(w.beside, 'lock')));
}));

test('R10.d: the command starts neither without a check nor in the session of an agent', within('memory', async (w) => {
  const none_ = start(w.dir, []);
  assert.strictEqual(await none_.ended, 1);
  assert.match(none_.out, /no check is named.*expected .*remedy: node \S*flow\.html local --check/);
  const agent = start(w.dir, ['--check', 'true'], { CLAUDE_CODE_SESSION_ID: 'x' });
  assert.strictEqual(await agent.ended, 1);
  assert.match(agent.out, /this runs in a Claude Code session, and a person's acts are the person's/);
}));

test('R10.d: Ctrl+C, or a window that closes, ends the program with its check', async () => {
  for (const [signal, more] of [['SIGINT', []], ['SIGHUP', []], ['SIGTERM', ['--once']]]) {
    const w = await world('folder');
    try {
      w.commit({ 'flow.yaml': 'visible: README.md\n' }, 'settings');
      await w.upTo(1, { 'README.md': 'one\n' });
      await w.page.act(1, 'bless');
      const seen = path.join(w.beside, 'seen');
      const p = start(w.dir, ['--check', `pwd > "${seen}.new"; mv "${seen}.new" "${seen}"; sleep 30`, '--port', '0', ...more]);
      const until = Date.now() + 15000;
      while (!fs.existsSync(seen)) { if (Date.now() > until) throw new Error(p.out); await new Promise((ok) => { setTimeout(ok, 30); }); }
      p.child.kill(signal);
      assert.strictEqual(await p.ended, more.length ? 1 : 0, p.out);
      assert.ok(!fs.existsSync(fs.readFileSync(seen, 'utf8').trim()), 'the copy of the check is gone');
      assert.strictEqual(await w.at(1), 'se:output-blessed', p.out);
    } finally { await w.end(); }
  }
});
