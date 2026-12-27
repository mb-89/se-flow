// What goes into main, and what never does (SPEC R5.o): the merge job on real git, one card for each case. GitHub is a stand-in: its issue,
// its comments and its pull request live here, and nothing reaches the network. merge.test.js has the rules one by one; this has the whole way.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { tmp } = require('./tmp.js');
const job = require('../src/node/runner/merge.js');
const merge = require('../src/merge.js');
const bless = require('../src/template/bless.js');
const { defaults } = require('../src/settings.js');
const { body: BODY } = require('./fixtures/acts/github.js');

const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const TRIVIAL = BODY.replace(/^implementation_trivial: .*$/m, 'implementation_trivial: true');
const PLAIN = TRIVIAL.replace(/^\| (DV|OP|CH)\d+ .*\n/gm, '').replace('| partly | | Met:', '| yes | | Met:').replace('| ! | In SE:', '| | In SE:');
const SEEN = PLAIN.replace(/^---\n/, '---\nnoticed: a new line in se status\n');
const OWNER = { author_association: 'OWNER', user: { login: 'person' } }, BOT = { author_association: 'NONE', user: { login: 'github-actions[bot]' } };
let id = 0;
const T = () => { id += 1; return new Date(Date.now() - 3600e3 + id * 1000).toISOString(); };
const says = (who, body) => ({ ...who, created_at: T(), id, body });
const rec = (tab, act, body, by, words) => says(by === 'tool' ? BOT : OWNER, bless.record({ tab, act, body, ...(by ? { by } : {}), ...(act === 'bless' ? { text: words } : { text: 'Do it another way.' }) }));

const CASES = [
  // the case, what differs from an output that nobody notices, whether it goes into main
  ['nobody said yes to the design', {}, false],
  ['the setting by_rule leaves its files to the person', { pre: (b) => [rec('input', 'bless', b)], set: { by_rule: '!se/internal/hub/' } }, false],
  ['by_rule off; the design was blessed', { pre: (b) => [rec('input', 'bless', b)], set: { by_rule: 'off' } }, false],
  ['the output changes a file that a person sees; the design was blessed', { pre: (b) => [rec('input', 'bless', b)], file: 'se/internal/cli/line.go' }, false],
  ['the output changes a text in a file that no person sees', { pre: (b) => [rec('input', 'bless', b)], text: 'package hub\n\nvar A = "a text that somebody reads"\n' }, false],
  ['the design changed after its yes', { pre: () => [rec('input', 'bless', PLAIN.replace('IDs', 'ids') + 'x')], body: PLAIN.replace(/^(\| D1 \|[^\n]*)/m, '$1 changed ') }, false],
  ['the mark with-person, set by the person', { pre: (b) => [rec('input', 'bless', b)], labels: ['se:with-person'] }, false],
  ['the design says that a person notices something, the person blessed it, the output changes only what no person sees', { body: SEEN, pre: (b) => [rec('input', 'bless', b)] }, true],
  ['a session wrote the bless of the design (by: session); nothing a person sees changed', { pre: (b) => [rec('input', 'bless', b, 'session')] }, false],
  ['a session wrote the bless of the design with the words of the person about it; nothing a person sees changed', { pre: (b) => [rec('input', 'bless', b, 'session', 'They said "yes, build #7 as it is".')] }, true],
  ['a session wrote the bless of the OUTPUT (by: session), and it changes what a person sees', { pre: (b) => [rec('input', 'bless', b)], post: (b) => [rec('output', 'bless', b, 'session')], label: 'se:output-blessed', file: 'se/internal/cli/line.go' }, false],
  ['a session wrote the bless of the design, and the output changes what a person sees', { pre: (b) => [rec('input', 'bless', b, 'session')], file: 'se/internal/cli/line.go' }, false],
  ['the rule let the design start, nothing a person sees changed', { pre: (b) => [rec('input', 'bless', b, 'tool')] }, true],
  ['the person blessed the design, nothing a person sees changed', { pre: (b) => [rec('input', 'bless', b)] }, true],
  ['the person sent the output back; a worker handed it in again', { pre: (b) => [rec('input', 'bless', b), rec('output', 'send-back', b)] }, false],
  ['the person sent the output back, and nobody handed it in again', { pre: (b) => [rec('input', 'bless', b), rec('output', 'send-back', b)], label: 'se:sent-back' }, false],
  ['the person sent the design back, and nobody said yes since', { pre: (b) => [rec('input', 'bless', b), rec('input', 'send-back', b)] }, false],
  ['the person sent the output back after the hand-in; the label is late', { pre: (b) => [rec('input', 'bless', b)], post: (b) => [rec('output', 'send-back', b)] }, false],
  ['the person parked it', { pre: (b) => [rec('input', 'bless', b)], labels: ['se:parked'] }, false],
  ['the person blessed the output, and parked it then', { pre: (b) => [rec('input', 'bless', b)], post: (b) => [rec('output', 'bless', b)], label: 'se:output-blessed', labels: ['se:parked'] }, true],
  ['the person blessed the output', { pre: (b) => [rec('input', 'bless', b)], post: (b) => [rec('output', 'bless', b)], label: 'se:output-blessed', file: 'se/internal/cli/line.go' }, true],
];

async function intoMain(o) {
  const dir = tmp(), hub = path.join(dir, 'hub.git'), tree = path.join(dir, 'tree');
  git(dir, 'init', '-q', '--bare', '-b', 'main', hub);
  git(dir, 'clone', '-q', hub, tree);
  git(tree, 'config', 'user.name', 'w'); git(tree, 'config', 'user.email', 'w@example.com');
  fs.mkdirSync(path.join(tree, 'se/internal/hub'), { recursive: true }); fs.mkdirSync(path.join(tree, 'se/internal/cli'), { recursive: true });
  fs.writeFileSync(path.join(tree, 'se/internal/hub/a.go'), 'package hub\n'); fs.writeFileSync(path.join(tree, 'se/internal/cli/line.go'), 'package cli\n');
  git(tree, 'checkout', '-q', '-b', 'main'); git(tree, 'add', '-A'); git(tree, 'commit', '-qm', 'base'); git(tree, 'push', '-q', 'origin', 'main');
  git(tree, 'checkout', '-q', '-b', 'work/ER1.4');
  const file = o.file || 'se/internal/hub/a.go';
  fs.writeFileSync(path.join(tree, file), o.text || `package ${file.split('/')[2]}\n\nfunc B() int { return 2 }\n`);
  git(tree, 'commit', '-qam', 'work'); git(tree, 'push', '-q', 'origin', 'work/ER1.4'); git(tree, 'checkout', '-q', 'main');
  git(tree, 'config', `url.${hub}.insteadOf`, 'https://github.com/o/r.git');
  const head = git(tree, 'rev-parse', 'work/ER1.4'), before = git(hub, 'rev-parse', 'main');
  const body = o.body || PLAIN;
  const comments = [...(o.pre ? o.pre(body) : []), says(OWNER, `Handed in (wait-output).${merge.headMark(head)}`), ...(o.post ? o.post(body) : [])];
  const label = o.label || 'se:wait-output';
  const issue = { ...OWNER, number: 7, title: 'ER1.4: count', body, state: 'open', created_at: T(), updated_at: T(), labels: ['se:package', label, ...(o.labels || [])].map((n) => ({ name: n })) };
  const said = [];
  const has = (l) => issue.labels.some((x) => x.name === l);
  const request = async (method, p, b) => {
    if (method === 'GET' && /^issues\/7$/.test(p)) return issue;
    if (method === 'GET' && /comments/.test(p)) return comments;
    if (method === 'POST' && /comments/.test(p)) { const c = says(BOT, b.body); comments.push(c); return c; }
    if (method === 'POST' && /labels/.test(p)) { for (const l of b.labels) if (!has(l)) issue.labels.push({ name: l }); return issue.labels; }
    if (method === 'DELETE' && /labels/.test(p)) { const l = decodeURIComponent(p.split('/').pop()); issue.labels = issue.labels.filter((x) => x.name !== l); return issue.labels; }
    if (method === 'PATCH') { Object.assign(issue, b); return issue; }
    if (method === 'GET') return [];
    throw new Error(`the stand-in has no ${method} ${p}`);
  };
  const gh = {
    issue: async () => issue, comments: async () => comments.slice(),
    api: async (method, p, b) => {
      const q = p.replace(/^repos\/o\/r\/?/, '');
      if (method === 'GET' && /^issues\?/.test(q)) return issue.state === 'open' && has(decodeURIComponent(/labels=([^&]*)/.exec(q)[1]).split(',')[1]) ? [issue] : [];
      if (method === 'GET' && /events/.test(q)) return (o.labels || []).includes('se:with-person') && /page=1$/.test(q) ? [{ event: 'labeled', label: { name: 'se:with-person' }, actor: { login: 'person' }, created_at: T() }] : [];
      if (method === 'GET' && /pulls\?state=open/.test(q)) return [{ number: 70, html_url: 'P', head: { sha: git(hub, 'rev-parse', 'work/ER1.4') } }];
      if (method === 'GET' && q === '') return { default_branch: 'main', allow_merge_commit: true, allow_squash_merge: true, allow_rebase_merge: true };
      if (method === 'PUT' && /pulls\/70\/merge/.test(q)) {
        const t = git(hub, 'merge-tree', '--write-tree', 'main', b.sha);
        const c = git(hub, '-c', 'user.name=g', '-c', 'user.email=g@x', 'commit-tree', t, '-p', 'main', '-p', b.sha, '-m', b.commit_title);
        git(hub, 'update-ref', 'refs/heads/main', c); return { sha: c, merged: true };
      }
      if (method === 'POST' && /statuses/.test(q)) return {};
      if (method === 'GET') return [];
      return request(method, q, b);
    },
    dispatch: async () => ({ workflow_run_id: 9 }), run: async () => ({ id: 9, status: 'completed', conclusion: 'success', html_url: 'C' }), runs: async () => [], jobs: async () => [{ id: 1, name: 'check', conclusion: 'success' }], annotations: async () => [], variables: async () => [],
  };
  const out = await job.look({ repo: 'o/r', tree, token: '', gh, settings: { ...defaults, visible: '**/*.md se/internal/cli/', by_rule: 'on', merge: 'on', runner_base: 'main', runner_check: 'check.yml', after_merge: '', ...o.set }, request, say: (t) => said.push(t), quiet: (t) => said.push(t), sleep: async () => {}, wait: async () => {} });
  assert.ok(!out.failed, said.join('\n'));
  return { into: git(hub, 'rev-parse', 'main') !== before, said: said.join('\n') };
}

for (const [name, o, want] of CASES) {
  test(`R5.o: ${name}: ${want ? 'it goes into main' : 'it stays out of main'}`, async () => {
    const { into, said } = await intoMain(o);
    assert.strictEqual(into, want, said);
  });
}

test('R5.af: an output that conflicts with main: joined by hand and handed in with `joined`, one yes is enough; without it, or with another commit beside the join, it is not', async () => {
  const { repository } = require('../src/node/repository.js');
  const joined = require('../src/commands/joined.js');
  const write = require('../src/node/github-write.js');
  const dir = tmp(), hub = path.join(dir, 'hub.git'), tree = path.join(dir, 'tree');
  git(dir, 'init', '-q', '--bare', '-b', 'main', hub); git(dir, 'clone', '-q', hub, tree);
  git(tree, 'config', 'user.name', 'w'); git(tree, 'config', 'user.email', 'w@example.com');
  const put = (text, message) => { fs.writeFileSync(path.join(tree, 'a.txt'), text); git(tree, 'add', '-A'); git(tree, 'commit', '-qm', message); };
  git(tree, 'checkout', '-q', '-b', 'main'); put('one\n', 'base'); git(tree, 'push', '-q', 'origin', 'main');
  git(tree, 'checkout', '-q', '-b', 'work/ER1.4'); put('one of the card\n', 'work'); git(tree, 'push', '-q', 'origin', 'work/ER1.4');
  const had = git(tree, 'rev-parse', 'HEAD');
  git(tree, 'checkout', '-q', 'main'); put('one of main\n', 'main moves'); git(tree, 'push', '-q', 'origin', 'main'); git(tree, 'checkout', '-q', 'work/ER1.4');
  const notes = [says(OWNER, `Handed in (wait-output).${merge.headMark(had)}`)];
  const issue = { ...OWNER, number: 7, title: 'ER1.4: count', body: PLAIN, state: 'open', labels: ['se:package', 'se:wait-output'].map((name) => ({ name })) };
  const was = write.client;
  write.client = () => ({ repo: { full: 'o/r' }, request: async (method, p, b) => { if (method === 'POST') { notes.push(says(OWNER, b.body)); return {}; } return /comments/.test(p) ? notes : issue; } });
  delete require.cache[require.resolve('../src/commands/joined.js')];
  const again = require('../src/commands/joined.js');
  const run = () => again.run(['7', '--how', 'Both lines stay: main has the first one.'], repository({ tree, repo: 'o/r' }));
  const log = console.log; console.log = () => {};
  try {
    await assert.rejects(run, /is at .*the commit of its hand-in/);
    assert.throws(() => git(tree, 'merge', '-q', 'main'));
    put('one of main\none of the card\n', 'join main'); git(tree, 'push', '-q', 'origin', 'work/ER1.4');
    await run();
    const tip = git(tree, 'rev-parse', 'HEAD');
    assert.match(notes[1].body, /^Handed in \(wait-output\)\. Its branch has the newest `main` now[\s\S]*Joined by hand: `a\.txt`\. Both lines stay/);
    assert.strictEqual(merge.blessedHead([...notes, rec('output', 'bless', PLAIN)]), tip, 'the yes that comes is for the join');
    put('and more\n', 'something new'); git(tree, 'push', '-q', 'origin', 'work/ER1.4');
    await assert.rejects(run, /has more than joins with main since its hand-in/);
    assert.strictEqual(notes.length, 2);
  } finally { console.log = log; write.client = was; assert.ok(joined); }
});
