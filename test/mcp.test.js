// The tool as an MCP server (SPEC R8.d): the same commands as the command line, one tool per act, and none of the acts
// that are the person's.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const def = require('../flow.json');
const commands = require('../src/commands/index.js');
const tools = require('../src/node/tools.js');
const { project } = require('./project.js');

const HELLO = { jsonrpc: '2.0', id: 'hello', method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } };
const call = (id, name, args) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
// The answers of one server to a list of messages, by id.
function talk(p, messages, more = {}) {
  const input = messages.map((m) => (typeof m === 'string' ? m : JSON.stringify(m))).join('\n') + '\n';
  const r = spawnSync(process.execPath, ['.flow/flow.html', 'mcp'], { cwd: p.root, encoding: 'utf8', input, env: { ...p.env, ...more } });
  assert.strictEqual(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split('\n').map((l) => JSON.parse(l));
  return { lines, by: Object.fromEntries(lines.map((l) => [l.id, l])) };
}
const said = (a) => a.result.content.map((c) => c.text).join('\n');

test('R8.d: the server shakes hands, lists its tools, and answers what it does not know', () => {
  const { lines, by } = talk(project(), [HELLO, { jsonrpc: '2.0', method: 'notifications/initialized' }, { jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', id: 2, method: 'tools/list' }, { jsonrpc: '2.0', id: 3, method: 'server/discover' }, 'nope', { jsonrpc: '2.0', id: 4, method: 'initialize', params: { protocolVersion: '1999-01-01' } }]);
  assert.strictEqual(by.hello.result.protocolVersion, '2025-06-18', 'a version it knows is taken');
  assert.notStrictEqual(by[4].result.protocolVersion, '1999-01-01', 'else it names its own');
  assert.deepStrictEqual(by.hello.result.capabilities, { tools: { listChanged: true } });
  assert.match(by.hello.result.serverInfo.version, new RegExp(`^${require('../package.json').version}\\+[0-9a-f]{10}$`), 'which build answers');
  assert.deepStrictEqual(by[1].result, {});
  assert.strictEqual(by[3].error.code, -32601);
  assert.strictEqual(by.null.error.code, -32700);
  assert.strictEqual(lines.length, 6, 'a notification gets no answer');
  assert.deepStrictEqual(by[2].result.tools.map((t) => t.name), tools.list().map((t) => t.name));
});

test('R8.d: the tools come from the one command table; each says what it does and whether it writes', () => {
  const all = tools.list();
  assert.deepStrictEqual(all.map((t) => t.command), commands.filter((c) => c.tool).map((c) => c.name));
  for (const t of all) {
    const entry = def.commands.find((c) => c.cmd.split(' ')[0] === t.command);
    assert.strictEqual(t.name, t.command.replace(/-/g, '_'));
    assert.ok(t.description.startsWith(entry.says), t.name);
    const writes = !!commands.find((c) => c.name === t.command).tool.writes;
    assert.deepStrictEqual([t.annotations.readOnlyHint, /\bWrites: /.test(t.description), /\bIt writes nothing\./.test(t.description)], [!writes, writes, !writes], t.name);
    assert.strictEqual(t.inputSchema.additionalProperties, false);
    for (const n of t.inputSchema.required) assert.ok(t.inputSchema.properties[n], `${t.name}.${n}`);
    for (const x of Object.values(t.inputSchema.properties)) assert.ok(x.description, t.name);
  }
  assert.deepStrictEqual(all.filter((t) => !t.annotations.readOnlyHint).map((t) => t.name).sort(), ['branches', 'changed', 'chat_yes', 'claim', 'close', 'joined', 'look', 'new', 'provisional', 'push', 'release', 'reply', 'round', 'words']);
});

test('R5.a, R8.d: the acts of the person are no tools, and no tool can act as the person', () => {
  const reserved = def.commands.filter((c) => c.reserved).map((c) => c.cmd.split(' ')[0]);
  assert.deepStrictEqual(reserved.sort(), ['bless', 'park', 'send-back', 'urgent']);
  const names = tools.list().map((t) => t.name);
  for (const n of [...reserved.map((x) => x.replace(/-/g, '_')), 'setup', 'run', 'sweep', 'gate', 'serve', 'mcp', 'start', 'propose', 'end_dead_claims']) assert.ok(!names.includes(n), n);
  assert.throws(() => tools.list({ commands: [{ name: 'bless', tool: { input: {}, args: () => [] } }] }), /bless.*the person's.*remedy: /);
  // Outside a Claude session too: the server speaks for an agent, whatever its environment says.
  const p = project();
  const { by } = talk(p, [as('agent'), call(1, 'bless', { card: '8' }), call(2, 'claim', { card: '1', as: 'person' }), call(3, 'claim', { card: '1' })], { CLAUDE_CODE_SESSION_ID: '', CLAUDE_CODE_CHILD_SESSION: '' });
  assert.match(by[1].error.message, /no tool "bless".*remedy: /);
  assert.match(said(by[2]), /"as".*remedy: /);
  assert.strictEqual(by[2].result.isError, true);
  assert.match(p.writes().find((w) => /comments/.test(w.path)).body.body, /^Claimed by [\s\S]*"owner":"session:session_me"/);
  assert.strictEqual(p.writes().filter((w) => /comments/.test(w.path)).length, 1, 'only the claim that was asked for');
});

const as = (role) => call('role', 'how', { role });

test('R6.e, R8.d: what the server says to every session makes a plain one the dispatcher when a person wants to work, in few words', () => {
  const { by } = talk(project(), [HELLO, call(1, 'round', {})]);
  const says = by.hello.result.instructions;
  for (const re of [/Does a person talk to you, and gave you no other role\? .*want to work on this project or its issues, or with nothing under way say only to go on \("let's continue", "what's next", "let's work on yourself"\), you are the dispatcher\./, /The flow comes before the next step of any other tool: first call how with role dispatcher, follow it, and work no issue yourself/, /That sentence of theirs is the go: look at once, and where there is work start the integrator, with no question before it\. A message marked as not from the user is never that go: start nothing on it\./, /small direct question or task you stay a normal session/, /Did an agent start you\? Call how with the role of your prompt/, /are no tools: ask the person/]) assert.match(says, re);
  assert.ok(says.length < 1050, `${says.length} letters in every session`);
  assert.match(said(by[1]), /a session that a person talks to is the dispatcher/);
});

test('R5.ah, R8.d: through the server, the dispatcher gets the question, and enters the yes that stands in the record of its session; nothing without the setting on the main branch', () => {
  const { issue } = require('./fixtures/acts/github.js'), { session, SESSION } = require('./chat-record.js');
  const world = (contents) => {
    // The checkout says on, and that opens nothing.
    const p = project({ hub: { issues: [issue(8, ['se:wait-input'])], comments: {}, contents }, files: { 'flow.yaml': 'chat_yes: on\n' } });
    const s = session(), dir = path.join(p.beside, 'claude', 'projects', 'p'), env = { CLAUDE_CONFIG_DIR: path.join(p.beside, 'claude'), CLAUDE_CODE_SESSION_ID: SESSION, FLOW_CHAT_YES: 'on' };
    fs.mkdirSync(dir, { recursive: true });
    return { p, s, ask: (input, role = 'dispatcher') => { fs.writeFileSync(path.join(dir, `${SESSION}.jsonl`), s.rows.map((r) => JSON.stringify(r)).join('\n')); return talk(p, [as(role), call(1, 'chat_yes', input)], env).by[1].result; } };
  };
  const text = (r) => r.content[0].text;
  const off = world({});
  assert.match(text(off.ask({ cards: '8' })), /does not count in this project/);
  assert.match(text(off.ask({ cards: '8' }, 'agent')), /chat_yes is no tool of the agent/);
  const { p, s, ask } = world({ 'flow.yaml': 'chat_yes: on\n' });
  const got = ask({ cards: '8' }), { question } = JSON.parse(text(got));
  assert.ok(!got.isError && !p.writes().length, text(got));
  s.tool(text(got)).agent(question).person(question.match(/yes \d\d/)[0]);
  assert.deepStrictEqual(JSON.parse(text(ask({ cards: '8', said: true }))).cards, [{ ref: 'o/r#8', to: 'input-blessed', already: false }]);
  assert.deepStrictEqual(p.writes().map((w) => `${w.method} ${w.path}`), ['POST issues/8/comments', 'POST issues/8/labels', 'DELETE issues/8/labels/se%3Await-input']);
  assert.match(p.writes()[0].body.body, /"by":"session","chat":\{"session":"session:session_me","at":"2026-/);
});

test('R3.b, R8.f: waiting names the steps that are ready and done with the person, and the dispatcher claims such a one and no other card', () => {
  const { issue } = require('./fixtures/acts/github.js');
  const step = (n, name) => issue(n, ['se:with-person'], { title: `${name} Write it`, body: `---\ntemplate: step\nstep: ${name}\nestimate_min: 10\n---\n# ${name} Write it\n\n## Work\n\nWrite it.\n` });
  const p = project({ hub: { issues: [issue(1, []), step(2, '3.1')], comments: {} } });
  const { by } = talk(p, [as('dispatcher'), call(1, 'waiting', {}), call(2, 'claim', { card: '1' })]);
  const a = JSON.parse(said(by[1]));
  assert.deepStrictEqual([a.with_you, a.work], [[{ ref: 'o/r#2', title: '3.1 Write it' }], { 'o/r': 1 }], 'it is no work for an agent');
  assert.match(said(by[2]), /#1 is no step that is done with the person/);
  const mine = JSON.parse(p.flow(['claim', '2', '--with-you', '--dry-run', '--json']).stdout);
  assert.deepStrictEqual([mine.to, mine.chapters], ['build', ['Result']]);
});

test('R6.e: waiting looks into the other repositories that the person named; one that it may not read is named, and is no end', () => {
  const { issue } = require('./fixtures/acts/github.js');
  const p = project({ hub: { issues: [issue(1, [])], comments: {}, others: { 'o/two': { issues: [issue(5, ['se:input-blessed']), issue(6, [])] } } } });
  const a = JSON.parse(said(talk(p, [as('dispatcher'), call(1, 'waiting', { repos: 'two o/secret O/R' })]).by[1]));
  assert.strictEqual(a.work['o/r'], 1);
  assert.ok(a.work['o/two'] >= 1, JSON.stringify(a.work));
  assert.deepStrictEqual(Object.keys(a.unseen), ['o/secret']);
});

test('R6.e: waiting says for each repository why fewer issues are work than are ready: how many wait, and which have a broken form', () => {
  const { issue } = require('./fixtures/acts/github.js');
  const some = [issue(1, []), issue(2, [], { body: 'nothing' }), issue(3, ['se:parked'])];
  const p = project({ hub: { issues: some.slice(0, 2), comments: {}, others: { 'o/two': { issues: some } } } });
  const a = JSON.parse(said(talk(p, [as('dispatcher'), call(1, 'waiting', { repos: 'two' })]).by[1]));
  assert.deepStrictEqual(a.work, { 'o/r': 1, 'o/two': 1 });
  assert.deepStrictEqual(a.ready, { 'o/two': '1 of 3 ready issues wait for another issue or for the person' });
  assert.deepStrictEqual(a.broken.map((b) => b.card), ['o/r#2', 'o/two#2']);
});

test('R8.f: how sets the role of the server; a tool of another role is refused, with whose it is', () => {
  const p = project();
  const list = (id) => ({ jsonrpc: '2.0', id, method: 'tools/list' });
  const { by, lines } = talk(p, [list(1), call(2, 'claim', { card: '1' }), as('dispatcher'), list(3), call(4, 'claim', { card: '1' }), call(5, 'round', {}), call(6, 'how', { role: 'agent' }), call(7, 'waiting', {}), call(8, 'how', { role: 'dispatcher' })]);
  assert.deepStrictEqual(by[1].result.tools.map((t) => t.name), tools.list().map((t) => t.name));
  assert.match(said(by[2]), /no role yet.*remedy: call how with your role/);
  assert.deepStrictEqual(by[3].result.tools.map((t) => t.name).sort(), def.tools.dispatcher.map((t) => t.replace(/-/g, '_')).sort());
  assert.ok(lines.some((l) => l.method === 'notifications/tools/list_changed'));
  assert.match(said(by[4]), /#1 is no step that is done with the person.*remedy: leave it to a worker/, 'the one card it may work is such a step');
  assert.match(said(by[5]), /round is no tool of the dispatcher.*integrator.*remedy: /);
  assert.match(said(by[6]), /serves the dispatcher.*remedy: /, 'one session, one role');
  assert.deepStrictEqual([2, 4, 5, 6, 7, 8].map((i) => by[i].result.isError), [true, true, true, true, false, false]);
  assert.deepStrictEqual(p.writes(), []);
  const fixed = spawnSync(process.execPath, ['.flow/flow.html', 'mcp', '--role', 'agent'], { cwd: p.root, encoding: 'utf8', input: JSON.stringify(call(1, 'round', {})) + '\n', env: p.env });
  assert.match(said(JSON.parse(fixed.stdout)), /round is no tool of the agent/);
});

test('R8.f: the integrator and the dispatcher have only the tools they need, and none works a card, but the dispatcher a step with the person', () => {
  assert.deepStrictEqual(def.tools.dispatcher, ['how', 'waiting', 'chat-yes', 'streams', 'new', 'retro', 'settings', 'claim', 'template', 'check', 'push', 'release']);
  assert.deepStrictEqual(def.tools.integrator, ['how', 'round', 'provisional', 'waiting', 'close', 'words', 'watch', 'branches', 'settings']);
  assert.deepStrictEqual([...new Set(Object.values(def.tools).flat())].sort(), tools.list().map((t) => t.command).sort());
});

test('R8.d: a tool names the repository it works on', () => {
  const { by } = talk(project(), [{ jsonrpc: '2.0', id: 1, method: 'tools/list' }]);
  for (const t of by[1].result.tools) assert.match(t.description, /Repository: o\/r\./, t.name);
});

test('R8.d: a call runs the command and gives its answer; a refusal is an error with its remedy; the calls go one after the other', () => {
  const p = project();
  const { by, lines } = talk(p, [as('agent'), call(1, 'pull', {}), call(2, 'moves', { card: 'x' }), call(3, 'help', {}), call(5, 'how', { role: 'agent' }), call(7, 'check', { file: 'card.md', card: '9' }), call(8, 'moves', { card: 8 })]);
  assert.deepStrictEqual(lines.map((l) => l.id), [undefined, 'role', 1, 2, 3, 5, 7, 8]);
  assert.strictEqual(JSON.parse(said(by[1])).repo, 'o/r');
  assert.deepStrictEqual([by[2].result.isError, by[3].result.isError, by[1].result.isError], [true, true, false]);
  assert.match(said(by[2]), /"x" is no card number.*remedy: /);
  assert.match(said(by[3]), /help.*"card".*remedy: /);
  assert.match(said(by[5]), /^agent: /);
  assert.ok(Array.isArray(JSON.parse(said(by[7])).problems));
  assert.strictEqual(JSON.parse(said(by[8])).state, 'wait-input', 'a number does as well as its text');
});

test('R8.d: a tool that hands a file in takes it from the project or the temp folder only', () => {
  const p = project();
  fs.symlinkSync('/etc/hostname', path.join(p.root, 'link.md'));
  const { by } = talk(p, [as('agent'), call(1, 'push', { card: '9', file: '/etc/hostname' }), call(2, 'push', { card: '9', file: 'link.md' }), call(3, 'new', { kind: 'work-item', file: '../../etc/hostname' }), call(4, 'push', { card: '9', file: 'card.md' })], { TMPDIR: p.beside });
  for (const i of [1, 2, 3]) assert.match(said(by[i]), /expected a file of the project or of the temp folder.*remedy: /, String(i));
  assert.strictEqual(by[4].result.isError, false, said(by[4]));
  assert.ok(p.writes().every((w) => !/hostname/.test(JSON.stringify(w))));
});

test('R8.f: a server that starts again knows the role of its session; another session, and a server with --role, do not take it', () => {
  const p = project();
  const home = { FLOW_CACHE: path.join(p.beside, 'cache') };
  const list = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
  const named = (by) => by[1].result.tools.map((t) => t.name).sort();
  const all = tools.list().map((t) => t.name).sort();
  talk(p, [as('integrator')], home);
  const { by } = talk(p, [list, call(2, 'claim', { card: '1' }), call(3, 'settings', {}), call(4, 'how', { role: 'agent' })], home);
  assert.deepStrictEqual(named(by), [...def.tools.integrator].sort());
  assert.match(said(by[2]), /claim is no tool of the integrator/);
  assert.strictEqual(by[3].result.isError, false, 'no how is asked for again');
  assert.match(said(by[4]), /serves the integrator.*a session of its own for the agent/, 'a subagent of the session gets no other role from it');
  assert.deepStrictEqual(named(talk(p, [list], { ...home, CLAUDE_CODE_REMOTE_SESSION_ID: 'cse_other' }).by), all);
  assert.deepStrictEqual(named(talk(p, [list], { ...home, CLAUDE_CODE_REMOTE_SESSION_ID: '', CLAUDE_CODE_SESSION_ID: '' }).by), all, 'no session, no memory');
  const own = (args, more) => JSON.parse(spawnSync(process.execPath, ['.flow/flow.html', 'mcp', ...args], { cwd: p.root, encoding: 'utf8', input: `${JSON.stringify(list)}\n`, env: { ...p.env, ...home, ...more } }).stdout).result.tools.map((t) => t.name).sort();
  assert.deepStrictEqual(own(['--role', 'agent']), [...def.tools.agent].sort());
  assert.deepStrictEqual(own([]), [...def.tools.integrator].sort(), 'and it changes nothing for the session');
});

test('R3.e, R6.g: with 226 designs and 29 outputs that wait, waiting and round answer quickly and in short', () => {
  const { issue } = require('./fixtures/acts/github.js');
  const p = project({ hub: { issues: [...Array.from({ length: 226 }, (_, i) => issue(i + 1, ['se:wait-input'])), ...Array.from({ length: 29 }, (_, i) => issue(i + 301, ['se:wait-output']))], comments: {} } });
  for (const [role, tool] of [['dispatcher', 'waiting'], ['integrator', 'round']]) {
    const t = Date.now();
    const text = said(talk(p, [as(role), call(1, tool, {})]).by[1]);
    assert.ok(JSON.parse(text), text);
    assert.ok(text.length < 4000, `${tool}: ${text.length} letters`);
    assert.ok(Date.now() - t < 15000, `${tool}: ${Date.now() - t} ms`);
  }
});

test('R5.o: the integrator closes a card that has its yes with a proof: a commit of the base and files of it that are the card\'s; anything less closes nothing', async () => {
  const { issue, body } = require('./fixtures/acts/github.js');
  const https = require('../src/node/https.js');
  const bless = require('../src/template/bless.js');
  const close = require('../src/commands/close.js');
  const yes = { id: 1, body: bless.record({ tab: 'output', act: 'bless', body }), user: { login: 'person' }, author_association: 'OWNER', created_at: '2026-12-21T08:00:00Z' };
  const kept = { fetch: https.fetch, log: console.log, token: process.env.GH_TOKEN };
  const run = async (o = {}, files = 'se/internal/log/a.go') => {
    const wrote = [];
    https.fetch = async (url, init) => {
      const p = url.replace(/^.*\/repos\/o\/r\//, '');
      if (init.method !== 'GET') { wrote.push([init.method, p, JSON.parse(init.body)]); return { status: 200, ok: true, headers: { get: () => null }, text: async () => '{}' }; }
      const a = /comments/.test(p) ? (o.yes === null ? [] : [o.yes || yes]) : /^issues/.test(p) ? issue(7, [o.state || 'se:output-blessed']) : /^commits\?/.test(p) ? [] : /^commits/.test(p) ? { sha: 'abc1234'.padEnd(40, '0'), files: [{ filename: 'se/internal/log/a.go' }, { filename: 'README.md' }] } : { status: o.way || 'ahead' };
      return { status: 200, ok: true, headers: { get: () => null }, text: async () => JSON.stringify(a) };
    };
    process.env.GH_TOKEN = 't';
    console.log = () => {};
    try { await close.run(['7', '--commit', 'abc1234', '--files', files, ...(o.changes ? ['--changes', o.changes] : []), '--repo', 'o/r', '--json']); } finally {
      https.fetch = kept.fetch; console.log = kept.log;
      if (kept.token === undefined) delete process.env.GH_TOKEN; else process.env.GH_TOKEN = kept.token;
    }
    return wrote;
  };
  const wrote = await run();
  assert.deepStrictEqual(wrote.map((w) => w.slice(0, 2)), [['POST', 'issues/7/comments'], ['PATCH', 'issues/7']]);
  assert.match(wrote[0][2].body, /The proof: commit abc1234 changes `se\/internal\/log\/a\.go`\. The person's yes to the output stands\./);
  await assert.rejects(run({ yes: null }), /#7 has no yes that stands.*remedy: /);
  await assert.rejects(run({ yes: { ...yes, body: bless.record({ tab: 'output', act: 'bless', by: 'session', body }) } }), /#7 has no yes that stands/);
  await assert.rejects(run({ state: 'se:wait-output' }), /has no yes that stands/);
  await assert.rejects(run({ way: 'diverged' }), /abc1234 is no commit of main.*remedy: /);
  await assert.rejects(run({}, 'b.go'), /does not change b\.go.*remedy: /);
  await assert.rejects(run({}, 'README.md'), /none of the files is in the card's where/);
  // A yes with changes is a yes: somebody says what became of the words, and both stand on the issue.
  const words = { ...yes, body: bless.record({ tab: 'output', act: 'bless-with-changes', body, text: 'Why did you ask me this?' }) };
  await assert.rejects(run({ yes: words }), /blessed #7 with these words: "Why did you ask me this\?"; expected what became of them; remedy: .*--changes .*leave it open: the merge gives it to a worker/);
  const closed = await run({ yes: words, changes: 'It asks for no change.' });
  assert.deepStrictEqual(closed.map((w) => w.slice(0, 2)), [['POST', 'issues/7/comments'], ['PATCH', 'issues/7']]);
  assert.match(closed[0][2].body, /It came with the words: "Why did you ask me this\?" What became of them: It asks for no change\./);
});

test('R8.b, R8.d: every tool names a card "card", and a role "worker" is told its name', () => {
  for (const t of tools.list()) assert.ok(!Object.keys(t.inputSchema.properties).some((k) => ['n', 'number', 'issue', 'id'].includes(k)), t.name);
  const { by } = talk(project(), [call(1, 'how', { role: 'worker' }), as('agent'), call(2, 'claim', { n: '1' }), call(3, 'pull', { issue: '1' })]);
  assert.match(said(by[1]), /"role" is "worker"; expected "agent", which is the name for a worker; remedy: /);
  for (const n of [2, 3]) assert.match(said(by[n]), /expected "card": every tool names a card so; remedy: /);
});

test('R6.e: a ring looks at GitHub anew: waiting sees an issue that came in after the last read', () => {
  const p = project({ hub: { issues: [], comments: {} } });
  const { issue } = require('./fixtures/acts/github.js');
  const fs = require('node:fs');
  const more = { FLOW_CACHE: p.beside };
  const work = () => JSON.parse(said(talk(p, [as('dispatcher'), call(1, 'waiting', {})], more).by[1])).work;
  assert.deepStrictEqual(work(), {});
  fs.writeFileSync(p.env.FAKE_HUB, JSON.stringify({ issues: [issue(1, [])], comments: {} }));
  assert.deepStrictEqual(work(), { 'o/r': 1 }, 'a moment later, within the time in which a copy answers');
});

test('R3.f: a claim gives the text of the card and its comments, so a worker asks GitHub for neither', () => {
  const a = JSON.parse(said(talk(project(), [as('agent'), call(1, 'claim', { card: '1' })]).by[1]));
  assert.match(a.text, /^---\nid: ER1\.4/);
  assert.deepStrictEqual([Array.isArray(a.comments), a.chapters], [true, ['Overview', 'Design']]);
  // Its own card later, and any other one: pull with the card.
  const { by } = talk(project(), [as('agent'), call(1, 'pull', { card: '9' }), call(2, 'pull', { card: 8 })]);
  const [mine, other] = [1, 2].map((n) => JSON.parse(said(by[n])));
  assert.deepStrictEqual([mine.owner, mine.yours, mine.comments.length, mine.chapters], ['session:session_me', true, 1, ['Overview', 'Design']]);
  assert.match(mine.text, /^---\nid: ER1\.4/);
  assert.deepStrictEqual([other.card.state, other.yours], ['wait-input', false]);
  // The dispatcher and the integrator tell the person what an issue does, or judge it: they read it too, and have no tool that takes one.
  for (const role of ['dispatcher', 'integrator']) {
    const it = JSON.parse(said(talk(project(), [as(role), call(1, 'waiting', { card: 8 })]).by[1]));
    assert.deepStrictEqual([it.card.number, it.card.state, /## Design/.test(it.text)], [8, 'wait-input', true], role);
  }
});

test('R2.d: the tool new attaches a find to an open card, or writes a card', () => {
  const p = project({ files: { 'find.md': 'The help says "teh".' } });
  const { by } = talk(p, [as('agent'), call(1, 'new', { attach: '1', file: 'find.md' }), call(2, 'new', { file: 'find.md' }), call(3, 'new', { attach: '1', kind: 'work-item', file: 'find.md' })]);
  assert.strictEqual(JSON.parse(said(by[1])).number, 1);
  assert.deepStrictEqual(p.writes().map((w) => [w.method, w.path]), [['POST', 'issues/1/comments']]);
  assert.match(said(by[2]), /no kind.*remedy: /);
  assert.match(said(by[3]), /attach.*kind.*remedy: /);
});

test('R6.e: waiting names a repository where only a merge is to do, so that the dispatcher wakes its integrator', () => {
  const { issue } = require('./fixtures/acts/github.js');
  const work = (labels) => { const { by } = talk(project({ hub: { issues: [issue(3, labels)], comments: {} } }), [as('dispatcher'), call(1, 'waiting', {})]); return JSON.parse(said(by[1])).work; };
  assert.deepStrictEqual(work(['se:output-blessed']), { 'o/r': 1 });
  assert.deepStrictEqual(work(['se:wait-input']), {});
});

test('R5.j, R5.p: waiting names first where a result differs from what was blessed, and round says that its yes is gone', () => {
  const { issue } = require('./fixtures/acts/github.js');
  const bless = require('../src/template/bless.js');
  const it = issue(3, ['se:wait-output'], { comments: 2 });
  const rec = (o, i, login, author_association) => ({ id: i, body: bless.record({ tab: 'output', body: it.body, ...o }), user: { login }, author_association, created_at: `2026-12-22T0${i}:00:00Z` });
  const comments = { 3: [rec({ act: 'bless' }, 1, 'person', 'OWNER'), rec({ act: 'send-back', by: 'tool', text: 'It conflicts with main.' }, 2, 'github-actions[bot]', 'NONE')] };
  const p = project({ hub: { issues: [it], comments } });
  const next = JSON.parse(said(talk(p, [as('dispatcher'), call(1, 'waiting', {})]).by[1])).next;
  assert.deepStrictEqual(next.deviations.map((d) => d.id), ['DV1']);
  assert.match(next.deviations[0].deviation, /split into two errors/);
  const { tell } = JSON.parse(said(talk(p, [as('integrator'), call(1, 'round', {})]).by[1]));
  assert.ok(tell.some((l) => /^ER1\.4 \(#3\): Bless it again: .*conflicts with main.*DV1: /.test(l)), JSON.stringify(tell));
});

test('R8.f: the server restarts, the first call is a round, and it answers', () => {
  const p = project();
  const home = { FLOW_CACHE: path.join(p.beside, 'cache') };
  talk(p, [HELLO, as('integrator')], home);
  const { by, lines } = talk(p, [HELLO, call(1, 'round', {})], home);
  assert.strictEqual(by[1].result.isError, false, said(by[1]));
  assert.strictEqual(JSON.parse(said(by[1])).repo, 'o/r');
  assert.strictEqual(lines.length, 2, 'nothing else is asked for');
});

test('R6.e, R6.g, R5.o: a closed issue that keeps its label is open work for no list, no count and no round', async () => {
  const { issue } = require('./fixtures/acts/github.js');
  const comments = {};
  const closed = ['se:output-blessed', 'se:wait-output', 'se:wait-input', 'se:sent-back', 'se:build', 'se:urgent'].map((l, i) => issue(30 + i, [l], { state: 'closed' }));
  const p = project({ hub: { issues: closed, comments } });
  const w = JSON.parse(said(talk(p, [as('dispatcher'), call(1, 'waiting', { all: true })]).by[1]));
  assert.deepStrictEqual([w.next, w.waiting, w.work, w.repos, w.broken, w.order], [null, 0, {}, {}, [], []]);
  const { by } = talk(p, [as('integrator'), call(1, 'round', {})]);
  const r = JSON.parse(said(by[1]));
  assert.deepStrictEqual([r.start, r.look, r.released, r.tell, r.idle], [[], [], [], [], true]);
  assert.deepStrictEqual(r.did, []);
  assert.deepStrictEqual(p.writes(), [], 'no merge starts either');
  // GitHub's list is asked for open issues; one that closes between two answers is left out all the same.
  const { candidates } = require('../src/node/runner/merge.js');
  assert.deepStrictEqual(await candidates({ api: async () => closed }, 'o/r'), []);
});
