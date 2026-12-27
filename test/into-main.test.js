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

async function world(o) {
  const dir = tmp(), hub = path.join(dir, 'hub.git'), tree = path.join(dir, 'tree');
  git(dir, 'init', '-q', '--bare', '-b', 'main', hub);
  git(dir, 'clone', '-q', hub, tree);
  git(tree, 'config', 'user.name', 'w'); git(tree, 'config', 'user.email', 'w@example.com');
  fs.mkdirSync(path.join(tree, 'se/internal/hub'), { recursive: true }); fs.mkdirSync(path.join(tree, 'se/internal/cli'), { recursive: true });
  fs.writeFileSync(path.join(tree, 'se/internal/hub/a.go'), 'package hub\n'); fs.writeFileSync(path.join(tree, 'se/internal/cli/line.go'), 'package cli\n');
  for (const [f, t] of Object.entries(o.files || {})) fs.writeFileSync(path.join(tree, f), t);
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
  const settings = { ...defaults, visible: '**/*.md se/internal/cli/', by_rule: 'on', merge: 'on', runner_base: 'main', runner_check: 'check.yml', after_merge: '', ...o.set };
  const w = { hub, tree, head, issue, comments, said, gh, request, settings, into: () => git(hub, 'rev-parse', 'main') !== before };
  w.look = async () => {
    said.length = 0;
    w.out = await job.look({ repo: 'o/r', tree, token: '', gh, settings, request, say: (t) => said.push(t), quiet: (t) => said.push(t), sleep: async () => {}, wait: async () => {} });
    assert.ok(!w.out.failed, said.join('\n'));
    return said.join('\n');
  };
  return w;
}
async function intoMain(o) {
  const w = await world(o);
  const said = await w.look();
  return { into: w.into(), said };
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

// ---------- the test of the merge (the setting merge_test) ----------

const tested = require('../src/commands/tested.js');
// How a test command hands its counts over: ran, failed, not run, and why none ran.
const counts = (ran, failed = 0, not_run = 0, why) => `echo '${JSON.stringify({ ran, passed: ran - failed, failed, not_run, why })}' > "$FLOW_RESULT"`;
const BLESSED = { pre: (b) => [rec('input', 'bless', b)], post: (b) => [rec('output', 'bless', b)], label: 'se:output-blessed', file: 'se/internal/cli/line.go' };
// A project whose base names the test. `main` moves once after the work began, so that the merge has a join to make.
async function testing(command, o = {}) {
  const w = await world({ ...BLESSED, ...o, set: { merge_test: command, ...o.set } });
  w.starts = [];
  const { dispatch } = w.gh;
  w.gh.dispatch = async (...a) => { w.starts.push(a[0]); return dispatch(...a); };
  w.main = (files, message = 'main moves') => {
    git(w.tree, 'checkout', '-q', 'main'); git(w.tree, 'pull', '-q', 'origin', 'main');
    for (const [f, t] of Object.entries(files)) fs.writeFileSync(path.join(w.tree, f), t);
    git(w.tree, 'add', '-A'); git(w.tree, 'commit', '-qm', message); git(w.tree, 'push', '-q', 'origin', 'main');
    return git(w.tree, 'rev-parse', 'main');
  };
  w.base = w.main({ 'flow.yaml': `merge_test: ${JSON.stringify(command)}\nvisible: "**/*.md se/internal/cli/"\n` });
  w.into = () => git(w.hub, 'merge-base', w.head, 'main') === w.head;
  w.lines = [];
  w.run = async (env = {}) => {
    const log = console.log; console.log = (t) => w.lines.push(t);
    try { return await tested.run(['7'], { request: w.request, gh: w.gh, repo: 'o/r', dir: w.tree, env }); } finally { console.log = log; }
  };
  w.records = () => w.comments.filter((c) => /^<!-- flow:tested /.test(c.body));
  return w;
}

test('R5.o: with merge_test nothing merges without a recorded green test; the look says why and what to run, writes nothing and starts no check; the record of the same join lets it in', async () => {
  const w = await testing('test -f flow.yaml && grep -q "func B" se/internal/cli/line.go && test "$(git rev-parse origin/main)" != "$(git rev-parse HEAD)" && test "$(git rev-parse HEAD)" = "$FLOW_COMMIT" && git reset -q --soft "$FLOW_BASE" && git diff --cached --name-only && test -z "$(git ls-files -o)" && ' + counts(4, 0, 2));
  const had = w.comments.length, tip = git(w.hub, 'rev-parse', 'work/ER1.4');
  assert.match(await w.look(), /#7: waits for its test: nobody has run the test of the setting merge_test on it with main at [0-9a-f]{7}; remedy: .*node flow\.html tested 7/);
  assert.deepStrictEqual([w.into(), w.starts, w.comments.length, git(w.hub, 'rev-parse', 'work/ER1.4')], [false, [], had, tip]);
  assert.match(w.out.left[0].why, /tested 7/, 'the next round reads it');
  assert.ok(w.issue.labels.some((l) => l.name === 'se:output-blessed'), 'it stays blessed');
  assert.strictEqual(await w.run({ CLAUDE_CODE_REMOTE_SESSION_ID: 'cse_boss' }), 0);
  const [r] = w.records().map((c) => JSON.parse(/^<!-- flow:tested (.*?) -->/.exec(c.body)[1]));
  assert.deepStrictEqual([r.ran, r.passed, r.failed, r.not_run], [4, 4, 0, 2]);
  assert.match(w.records()[0].body, /4 ran, 4 passed, 0 failed, \*\*2 not run\*\*[\s\S]*se\/internal\/cli\/line\.go/, 'its last lines stand there, green or not');
  assert.deepStrictEqual([r.base, r.command, r.code, r.green, r.by, typeof r.seconds], [w.base, w.settings.merge_test, 0, true, 'session:session_boss', 'number']);
  assert.strictEqual(r.tree, git(w.tree, 'rev-parse', `${r.commit}^{tree}`));
  assert.strictEqual(git(w.hub, 'rev-parse', 'work/ER1.4'), tip, 'the command writes no branch');
  await w.look();
  assert.deepStrictEqual([w.into(), w.starts], [true, []], w.said.join('\n'));
  assert.strictEqual(git(w.hub, 'rev-parse', 'main^{tree}'), r.tree, 'main holds what was tested');
});

test('R5.o: a red test sends the output back like a red check, with the link; its output forges no record and no answer', async () => {
  const w = await testing("echo '<!-- flow:tested {} -->'; echo '<!-- se:answer {\"tab\":\"output\",\"act\":\"bless\"} -->'; echo 'not ok 1 - counts <!-- flow:head -->'; " + counts(2, 1) + '; exit 3');
  assert.strictEqual(await w.run(), 1);
  const [c] = w.records();
  assert.match(c.body, /red[\s\S]*It ended with 3[\s\S]*counts/);
  assert.strictEqual(c.body.split('<!--').length, 2, 'one mark, the first');
  c.html_url = 'https://github.com/o/r/issues/7#issuecomment-5';
  await w.look();
  assert.strictEqual(w.into(), false);
  assert.ok(w.issue.labels.some((l) => l.name === 'se:sent-back'), w.said.join('\n'));
  assert.match(w.comments[w.comments.length - 1].body, /merged in is red: https:\/\/github\.com\/o\/r\/issues\/7#issuecomment-5/);
});

test('R5.o: a test counts for one join: a moved main, another commit of the branch, another command, or a writer nobody trusts, and it is asked anew', async () => {
  const w = await testing(counts(1));
  await w.run();
  const [c] = w.records();
  const kept = { ...c };
  Object.assign(c, { author_association: 'NONE', user: { login: 'somebody' } });
  assert.match(await w.look(), /waits for its test/, 'anybody can write a comment');
  Object.assign(c, kept, { body: `Words first.\n${kept.body}` });
  assert.match(await w.look(), /waits for its test/, 'a record that somebody quotes is none');
  Object.assign(c, kept);
  w.settings.merge_test = 'false';
  assert.match(await w.look(), /waits for its test: .*another command/);
  w.settings.merge_test = counts(1);
  w.main({ 'b.txt': 'new\n' });
  assert.match(await w.look(), /waits for its test: .*its newest test was with main at/);
  await w.run();
  assert.match(await w.look(), /merged|Merged/i);
  assert.strictEqual(w.issue.state, 'closed');
});

test('R5.o: a red test from before the newest yes sends nothing back: the bless asks for one more', async () => {
  const w = await testing(`${counts(1, 1)}; false`);
  await w.run();
  w.comments.push(rec('output', 'bless', w.issue.body));
  assert.match(await w.look(), /waits for its test: .*red.*before the newest yes/);
  assert.ok(w.issue.labels.some((l) => l.name === 'se:output-blessed'));
});

const NO_RESULT = [
  ['exit 0 and nothing ran', counts(0), /nothing ran/],
  ['exit 0 and no counts', 'true', /no counts/],
  ['a red exit and no counts', 'exit 1', /no counts/],
  ['counts that no program can read', 'echo hello > "$FLOW_RESULT"', /no counts/],
  ['counts that do not fit each other', `echo '{"ran":5,"passed":3,"failed":1,"not_run":0}' > "$FLOW_RESULT"`, /do not fit/],
  ['a count that is missing', `echo '{"ran":5,"passed":5,"failed":0}' > "$FLOW_RESULT"`, /do not fit/],
  ['nothing ran, with a reason and a red exit', `${counts(0, 0, 0, 'only words changed')}; exit 1`, /nothing ran/],
  ['a command that is not there', 'no-such-program-of-flow', /127/],
];
for (const [name, command, why] of NO_RESULT) {
  test(`R5.o: ${name}: no result, so nothing merges and nothing goes back, and the look says why`, async () => {
    const w = await testing(command);
    assert.strictEqual(await w.run(), 1);
    const [c] = w.records();
    assert.match(c.body, /no result/);
    assert.match(c.body, why);
    const said = await w.look();
    assert.match(said, /#7: waits for its test: .*has no result: .*tested 7/);
    assert.match(said, why);
    assert.deepStrictEqual([w.into(), w.starts, w.records().length, w.issue.labels.some((l) => l.name === 'se:output-blessed')], [false, [], 1, true]);
  });
}

test('R5.o: nothing ran, and the command says why no test uses the change: it goes in, and the record shows the reason', async () => {
  const w = await testing(counts(0, 0, 0, 'no test uses se/internal/cli --' + '> <b>'));
  assert.strictEqual(await w.run(), 0);
  assert.match(w.records()[0].body, /0 ran[\s\S]*no test uses se\/internal\/cli/);
  await w.look();
  assert.strictEqual(w.into(), true);
});

test('R5.o: a failed test is red whatever the exit says; so is a red exit after tests that passed', async () => {
  for (const command of [counts(3, 1), `${counts(3)}; exit 2`]) {
    const w = await testing(command);
    assert.strictEqual(await w.run(), 1);
    await w.look();
    assert.ok(w.issue.labels.some((l) => l.name === 'se:sent-back'), w.said.join('\n'));
  }
});

test('R5.o: on GitHub, with no setting, or for an issue with no yes the command refuses with a remedy and writes nothing', async () => {
  const w = await testing(counts(1), { post: () => [], label: 'se:wait-output' });
  await assert.rejects(w.run({ GITHUB_ACTIONS: 'true' }), /GitHub.*remedy: /s);
  await assert.rejects(w.run(), /nothing to test.*#7.*remedy: /s);
  w.main({ 'flow.yaml': 'visible: "**/*.md"\n' });
  await assert.rejects(w.run(), /merge_test.*remedy: /s);
  assert.deepStrictEqual(w.records(), []);
});

test('R5.o: the command of the test comes from main, never from the branch of the issue or the files of the checkout', async () => {
  const w = await testing(counts(1));
  fs.writeFileSync(path.join(w.tree, 'flow.yaml'), 'merge_test: "exit 9"\n');
  assert.strictEqual(await w.run(), 0);
  assert.match(w.records()[0].body, /"code":0/);
});

test('R5.o: private data in the output of a red test stays out of the record, and the record is written', async () => {
  const w = await testing(`echo "mail jane.doe@${'corp-mail'}.com"; ${counts(1, 1)}; exit 1`.replace('jane.doe@', "jane.doe'@'"));
  assert.strictEqual(await w.run(), 1);
  assert.strictEqual(w.records().length, 1);
  assert.doesNotMatch(w.records()[0].body, /jane\.doe@/);
});

// ---------- the setting judgement ----------

const rule = require('../src/design-rule.js');
const SHOWN = 'se/internal/cli/line.go';
const DESIGNED = (b) => [rec('input', 'bless', b), says(OWNER, 'Claimed by it.\n\n<!-- flow:claim {"owner":"session:worker"} --' + '>')];
const ON = 'visible: "**/*.md se/internal/cli/"\njudgement: "on"\n';
// An output that the person may see, in a project whose base has the setting on. `found`: what a second agent said of its commit.
async function read58({ found, yaml = ON, set = {}, more = [], ...o } = {}) {
  const w = await world({ file: SHOWN, files: { 'flow.yaml': yaml }, pre: DESIGNED, ...o, set: { judgement: 'on', ...set } });
  w.word = (f, evidence = 'Is the new line right for you?', by = 'session:reader', head = w.head) => w.comments.push(says(OWNER, require('../src/answers.js').marked(rule.lookRecord({ by, body: w.issue.body, head, found: f, evidence, changed: `${SHOWN}: one function more` }))));
  if (found) w.word(found);
  w.puts = []; w.checks = 0;
  const { api, dispatch } = w.gh;
  w.gh.api = async (m, p, b) => { if (m === 'PUT') { w.puts.push(b); if (w.refuse) throw Object.assign(new Error('Resource not accessible'), { status: 403 }); } return api(m, p, b); };
  w.gh.dispatch = async (...a) => { w.checks += 1; return dispatch(...a); };
  w.is = () => w.issue.labels.map((l) => l.name).filter((l) => /wait-output|sent-back|blessed/.test(l)).join();
  w.last = () => w.comments[w.comments.length - 1].body;
  w.at = w.comments.length;
  return w;
}

test('R5.o: judgement on: a result that the person may see waits for a reader, and its `nothing` takes it into main in the name of the tool', async () => {
  const w = await read58();
  assert.match(await w.look(), /#7: a second agent reads it first: a person may see what it changes: se\/internal\/cli\/line\.go/);
  assert.deepStrictEqual([w.into(), w.comments.length, w.is()], [false, w.at, 'se:wait-output'], 'nothing is written, and it stays in the list of the person');
  assert.match(w.out.left[0].why, /^a second agent reads it first/, 'the round hears it');
  w.word('nothing', 'It is the function of D1, and no text changed.');
  const said = await w.look();
  assert.ok(w.into(), said);
  const records = require('../src/answers.js').records(w.comments), pass = records[records.length - 1];
  assert.deepStrictEqual([pass.by, pass.act, pass.reader], ['tool', 'bless', 'session:reader']);
  assert.match(pass.text, /without the person.*no yes of the person[\s\S]*It is the function of D1/);
  assert.match(w.puts[0].commit_message, /^The output of the card 7, not read by the person: a second agent \(session:reader\) read it/);
});

test('R5.o: judgement on: `seen` asks the person that one point, `fix` gives a worker the evidence, and neither goes in', async () => {
  const w = await read58({ found: 'seen' });
  await w.look();
  assert.deepStrictEqual([w.into(), w.is()], [false, 'se:wait-output']);
  assert.strictEqual(merge.waitsFor(w.comments), 'Is the new line right for you?');
  const n = w.comments.length;
  await w.look();
  assert.strictEqual(w.comments.length, n, 'asked once');
  const f = await read58({ found: 'fix' });
  await f.look();
  assert.deepStrictEqual([f.into(), f.is()], [false, 'se:sent-back']);
  assert.match(f.last(), /"by":"tool"[\s\S]*Sent back by the tool[\s\S]*Is the new line right[\s\S]*no answer of the person/);
});

test('R5.o: a yes that came meanwhile does not put a result in with a fault that agents know; with the setting off all is as today', async () => {
  const done = { label: 'se:output-blessed', post: (b) => [rec('output', 'bless', b)] };
  const w = await read58({ ...done, found: 'fix' });
  await w.look();
  assert.deepStrictEqual([w.into(), w.is(), w.checks], [false, 'se:sent-back', 0]);
  assert.ok(require('../src/answers.js').records(w.comments).pop().rows, 'their yes may stand for what comes back');
  const off = await read58({ ...done, found: 'fix', yaml: 'depth: 2\n', set: { judgement: 'off' } });
  await off.look();
  assert.ok(off.into());
});

test('R5.o: the setting judgement counts only as it stands on the base branch, and by_rule off ends it', async () => {
  for (const [name, o] of [['the checkout alone', { yaml: 'depth: 2\n' }], ['a base that nobody can read', { yaml: 'judgement: "yes"\n' }], ['by_rule off', { set: { by_rule: 'off' } }], ['it leaves the file to the person', { yaml: 'judgement: "!se/internal/cli/"\n' }], ['and with it off', { set: { judgement: 'off' } }]]) {
    const w = await read58({ found: 'nothing', ...o });
    const said = await w.look();
    assert.deepStrictEqual([w.into(), w.comments.length], [false, w.at], `${name}: ${said}`);
    assert.match(said, /#7: waits for the person: /, name);
  }
});

test('R5.o: judgement on: a setting, a design that nobody read, and a group with an issue that the person sent back stay theirs', async () => {
  const lock = await read58({ found: 'nothing', file: 'flow.yaml', text: 'judgement: "on"\nvisible: "!**"\n' });
  assert.match(await lock.look(), /waits for the person: it changes a setting or a lock: flow\.yaml/);
  const never = await read58({ found: 'nothing', pre: (b) => [rec('input', 'bless', b, 'tool')] });
  assert.match(await never.look(), /they have read neither its design nor the result/);
  const w = await read58({ found: 'nothing' });
  const { api, comments } = w.gh;
  const other = { ...w.issue, number: 9, title: 'ER1.9: another', labels: ['se:package', 'se:build'].map((name) => ({ name })) };
  w.gh.api = async (m, p, b) => (/issues\?state=open&labels=se%3Apackage&/.test(p) ? [w.issue, other] : api(m, p, b));
  w.gh.comments = async (n) => (n === 9 ? [rec('output', 'send-back', PLAIN)] : comments(n));
  assert.match(await w.look(), /#7: waits for the person: the person sent back #9 of its group ER1, and that is not done yet/);
  assert.deepStrictEqual([lock.into(), never.into(), w.into()], [false, false, false]);
});

test('R5.o: judgement on: a yes that does not count asks nobody, and a branch that does not fit the hand-in goes to a worker', async () => {
  const w = await read58({ label: 'se:output-blessed', post: (b) => [rec('output', 'bless', b, 'session')] });
  await w.look();
  assert.deepStrictEqual([w.into(), w.is(), merge.waitsFor(w.comments)], [false, 'se:wait-output', '']);
  assert.match(await w.look(), /a second agent reads it first/);
  const b = await read58({ label: 'se:output-blessed', post: (x) => [rec('output', 'bless', x)] });
  git(b.tree, 'checkout', '-q', 'work/ER1.4'); fs.writeFileSync(path.join(b.tree, SHOWN), 'package cli\n\nvar X = 1\n'); git(b.tree, 'commit', '-qam', 'later'); git(b.tree, 'push', '-q', 'origin', 'work/ER1.4'); git(b.tree, 'checkout', '-q', 'main');
  await b.look();
  assert.deepStrictEqual([b.into(), b.is()], [false, 'se:sent-back']);
  assert.match(b.last(), /commits came to its branch after the hand-in/);
});

test('R5.o: judgement on: what only a click in GitHub can do is said once, asks nothing about the result, and runs no second check', async () => {
  const w = await read58({ label: 'se:output-blessed', post: (b) => [rec('output', 'bless', b)] });
  w.refuse = true;
  await w.look();
  assert.deepStrictEqual([w.is(), merge.waitsFor(w.comments), merge.stopped(w.comments).who, w.checks], ['se:output-blessed', '', 'person', 1]);
  const n = w.comments.length;
  assert.match(await w.look(), /Only a person can do this in GitHub: /);
  assert.deepStrictEqual([w.checks, w.comments.length], [1, n]);
  w.refuse = false;
  w.comments.push(says(BOT, require('../src/answers.js').marked(`${merge.ONCE}the merge looks again.`)));
  await w.look();
  assert.ok(w.into());
});

test('R5.p: judgement on: after a join by hand a second agent reads what changed, and the yes of the person stands with its word', async () => {
  const w = await read58({ post: (b) => [rec('output', 'bless', b), says(BOT, bless.record({ tab: 'output', act: 'send-back', by: 'tool', body: b, text: 'It conflicts.', rows: bless.rowsOf(b), conflict: true }))] });
  git(w.tree, 'checkout', '-q', 'work/ER1.4');
  fs.writeFileSync(path.join(w.tree, SHOWN), 'package cli\n\nfunc B() int { return 3 }\n');
  git(w.tree, 'commit', '-qam', 'join main'); git(w.tree, 'push', '-q', 'origin', 'work/ER1.4');
  const tip = git(w.tree, 'rev-parse', 'HEAD');
  git(w.tree, 'checkout', '-q', 'main');
  w.comments.push(says(OWNER, `Handed in (wait-output).${merge.headMark(tip)}`));
  const n = w.comments.length;
  assert.match(await w.look(), /#7: a second agent reads it first: the join with main changed .*line\.go.* by hand, and you may see that/);
  assert.deepStrictEqual([w.into(), w.comments.length], [false, n], 'nobody is asked');
  w.word('nothing', 'The join takes the number of main.', 'session:worker', tip);
  assert.match(await w.look(), /a second agent reads it first/, 'the word of its own worker counts for nothing');
  w.word('nothing', 'The join takes the number of main.', 'session:reader', tip);
  const said = await w.look();
  assert.ok(w.into(), said);
  assert.ok(w.comments.some((c) => /Your yes stands: .*A second agent \(session:reader\) read what changed/.test(c.body)));
  assert.match(w.puts[0].commit_message, /blessed by the person; a second agent \(session:reader\) read what changed since/);
});
