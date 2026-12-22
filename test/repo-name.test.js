// The repository of a command (SPEC R8.e): --repo, else GITHUB_REPOSITORY, else the project's remote. And what `how`
// prints runs as it is printed.
const test = require('node:test');
const assert = require('node:assert');
const { project } = require('./project.js');
const { repoOf } = require('../src/node/github-write.js');

test('R8.e: a command with no --repo works on the project\'s repository, from its Git remote', () => {
  const p = project();
  const repo = (...a) => { const r = p.flow([...a, '--json']); assert.strictEqual(r.status, 0, r.stderr); return JSON.parse(r.stdout).repo; };
  assert.strictEqual(repo('pull', '--as', 'agent'), 'o/r');
  assert.strictEqual(repo('propose'), 'o/r');
  assert.strictEqual(repo('waiting'), 'o/r');
  for (const args of [['help', '1'], ['moves', '1'], ['watch', '--run', '1234567'], ['start', '1'], ['run', '--stage', 'watchdog'], ['end-dead-claims'], ['round']]) {
    const r = p.flow(args);
    assert.strictEqual(r.status, 0, `${args.join(' ')}: ${r.stderr}`);
  }
  assert.ok(p.writes().length && p.writes().every((w) => w.repo === 'o/r'));
  // A folder below the top is in the project too; the proxy of a cloud session has an address of its own.
  assert.strictEqual(repoOf(null, {}, project({ remote: 'http://local@127.0.0.1:9/git/o/two' }).root).full, 'o/two');
  assert.strictEqual(repoOf('a/b', { GITHUB_REPOSITORY: 'c/d' }, p.root).full, 'a/b');
  assert.strictEqual(repoOf(null, { GITHUB_REPOSITORY: 'c/d' }, p.root).full, 'c/d');
});

test('R8.e: each form of a GitHub remote gives owner/name, and another remote gives none', () => {
  // SE finds the file that se-flow writes for a repository only when both find the same name: this is the table of SE's test
  // too (se/internal/issues/host_test.go).
  for (const [remote, want] of Object.entries({
    'git@github.com:mb-89/SE.git': 'mb-89/SE',
    'https://github.com/mb-89/SE': 'mb-89/SE',
    'https://github.com/mb-89/SE.git': 'mb-89/SE',
    'ssh://git@github.com/mb-89/SE.git': 'mb-89/SE',
    'https://x@github.com/mb-89/SE/': 'mb-89/SE',
    'git@github.com:mb-89/se.v2': 'mb-89/se.v2',
    'http://local_proxy@127.0.0.1:4567/git/mb-89/SE': 'mb-89/SE',
    'http://127.0.0.1:4567/git/mb-89/SE.git/': 'mb-89/SE',
    'https://gitlab.com/mb-89/SE.git': '',
    '/srv/git/SE.git': '',
    'https://github.com/mb-89': '',
    '': '',
  })) {
    const { root } = project({ remote });
    if (want) assert.strictEqual(repoOf(null, {}, root).full, want, remote);
    else assert.throws(() => repoOf(null, {}, root), /no repository.*remedy: /, remote);
  }
});

test('R8.b, R8.e: with no remote the refusal names what to do', () => {
  const p = project({ remote: '' });
  for (const args of [['pull', '--as', 'agent'], ['propose'], ['watch', '--run', '7'], ['end-dead-claims']]) {
    const r = p.flow(args);
    assert.strictEqual(r.status, 1, args.join(' '));
    assert.match(r.stderr, /no repository.*expected owner\/name; remedy: give --repo owner\/name/, args.join(' '));
  }
});

// What stands for a value in a printed command, as the project of the tests has it.
const FILL = { '<n>': '1', '<file>': 'card.md', '<cards>': "'1'", '<run or ask>': '1234567', '<your session id>': 'x', '<kind>': 'work-item', '<role>': 'agent', '<commit>': 'abc1234', '<files>': "'a b'" };
test('R8.e: each command that how prints for a session runs as it is printed, in the project', () => {
  const seen = new Set();
  for (const role of ['agent']) {
    const text = project().flow(['how', role]).stdout;
    const lines = [...text.matchAll(/^ +mcp__flow__\w+: (node .*)$/gm)].map((m) => m[1]);
    const named = new Set(text.match(/mcp__flow__\w+/g));
    assert.strictEqual(lines.length, named.size, `${role}: each tool it names, once`);
    assert.ok(lines.length >= 2, role);
    for (const line of lines) {
      if (seen.has(line)) continue;
      seen.add(line);
      // Card 9 is the session's own: it hands that one in, and gives it up.
      const own = /flow\.html (push|release) /.test(line);
      const run = line.replace(/<[^>]+>/g, (x) => { assert.ok(FILL[x], `${line}: ${x}`); return own && x === '<n>' ? '9' : / look /.test(line) && x === '<n>' ? '8' : FILL[x]; });
      const r = project().sh(run);
      assert.strictEqual(r.status, 0, `${run}: ${r.stderr}${r.stdout}`);
    }
    // No other command of the tool stands in the text for a session.
    for (const m of text.match(/node \S*flow\.html [a-z][a-z-]*/g) || []) assert.ok(lines.some((l) => l.startsWith(m)), `${role}: ${m}`);
  }
  assert.ok(seen.size >= 8, [...seen].join('\n'));
});

test('R8.e: a text names the file as it was run', () => {
  const p = project();
  assert.match(p.flow(['help']).stdout, /node \.flow\/flow\.html <command>/);
  assert.match(p.flow(['moves', 'x']).stderr + p.flow(['nope']).stderr, /remedy: node \.flow\/flow\.html help/);
});

test('R5.j, R8.a: waiting lists what waits for the person, and says so; pull --as person stays as its older spelling', () => {
  const p = project();
  const [a, b] = [p.flow(['waiting', '--json']), p.flow(['pull', '--as', 'person', '--json'])].map((r) => { const x = JSON.parse(r.stdout); delete x.read; return x; });
  assert.deepStrictEqual(a, b);
  assert.strictEqual(a.next.card.number, 8);
  assert.match(p.flow(['waiting', '--as', 'agent']).stderr, /--as is unknown/);
  assert.deepStrictEqual(p.writes(), []);
});
