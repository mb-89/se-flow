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
  assert.deepStrictEqual(by.hello.result.capabilities, { tools: {} });
  assert.strictEqual(by.hello.result.serverInfo.version, require('../package.json').version);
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
  assert.deepStrictEqual(all.filter((t) => !t.annotations.readOnlyHint).map((t) => t.name).sort(), ['claim', 'end_dead_claims', 'new', 'push', 'release', 'start', 'start_sweep']);
});

test('R5.a, R8.d: the acts of the person are no tools, and no tool can act as the person', () => {
  const reserved = def.commands.filter((c) => c.reserved).map((c) => c.cmd.split(' ')[0]);
  assert.deepStrictEqual(reserved.sort(), ['bless', 'park', 'send-back', 'urgent']);
  const names = tools.list().map((t) => t.name);
  for (const n of [...reserved.map((x) => x.replace(/-/g, '_')), 'setup', 'run', 'sweep', 'gate', 'serve', 'mcp']) assert.ok(!names.includes(n), n);
  assert.throws(() => tools.list([{ name: 'bless', tool: { input: {}, args: () => [] } }]), /bless.*the person's.*remedy: /);
  // Outside a Claude session too: the server speaks for an agent, whatever its environment says.
  const p = project();
  const { by } = talk(p, [call(1, 'bless', { card: '8' }), call(2, 'claim', { card: '1', as: 'person' }), call(3, 'claim', { card: '1' })], { CLAUDECODE: '' });
  assert.match(by[1].error.message, /no tool "bless".*remedy: /);
  assert.match(said(by[2]), /"as".*remedy: /);
  assert.strictEqual(by[2].result.isError, true);
  assert.match(p.writes().find((w) => /comments/.test(w.path)).body.body, /^Claimed by [\s\S]*"owner":"session:session_me"/);
  assert.strictEqual(p.writes().filter((w) => /comments/.test(w.path)).length, 1, 'only the claim that was asked for');
});

test('R8.d: a call runs the command and gives its answer; a refusal is an error with its remedy; the calls go one after the other', () => {
  const p = project();
  const { by, lines } = talk(p, [call(1, 'propose', {}), call(2, 'moves', { card: 'x' }), call(3, 'why', {}), call(4, 'waiting', {}), call(5, 'how', { role: 'integrator' }), call(6, 'end_dead_claims', {}), call(7, 'check', { file: 'card.md', state: 'wait-input' }), call(8, 'moves', { card: 8 })]);
  assert.deepStrictEqual(lines.map((l) => l.id), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.strictEqual(JSON.parse(said(by[1])).repo, 'o/r');
  assert.deepStrictEqual([by[2].result.isError, by[3].result.isError, by[1].result.isError], [true, true, false]);
  assert.match(said(by[2]), /"x" is no card number.*remedy: /);
  assert.match(said(by[3]), /why.*"card".*remedy: /);
  assert.strictEqual(JSON.parse(said(by[4])).next.card.number, 8);
  assert.match(said(by[5]), /^integrator: /);
  assert.match(said(by[6]), /#7.*run 5 is gone.*released/);
  assert.match(said(by[6]), /#9: held by session:session_me/);
  assert.ok(Array.isArray(JSON.parse(said(by[7])).problems));
  assert.strictEqual(JSON.parse(said(by[8])).state, 'wait-input', 'a number does as well as its text');
});

test('R8.d: a tool that hands a file in takes it from the project or the temp folder only', () => {
  const p = project();
  fs.symlinkSync('/etc/hostname', path.join(p.root, 'link.md'));
  const { by } = talk(p, [call(1, 'push', { card: '9', file: '/etc/hostname' }), call(2, 'push', { card: '9', file: 'link.md' }), call(3, 'new', { kind: 'work-item', file: '../../etc/hostname' }), call(4, 'push', { card: '9', file: 'card.md' })], { TMPDIR: p.beside });
  for (const i of [1, 2, 3]) assert.match(said(by[i]), /expected a file of the project or of the temp folder.*remedy: /, String(i));
  assert.strictEqual(by[4].result.isError, false, said(by[4]));
  assert.ok(p.writes().every((w) => !/hostname/.test(JSON.stringify(w))));
});

test('R7.d: start_sweep starts the one sweep propose names, and no second one beside it', () => {
  const p = project();
  const { by } = talk(p, [call(1, 'start_sweep', { cards: '1 2' }), call(2, 'start_sweep', { cards: 'main' })]);
  assert.strictEqual(by[1].result.isError, false, said(by[1]));
  assert.deepStrictEqual(p.writes().map((w) => [w.repo, w.path, w.body.inputs]), [['o/r', 'actions/workflows/flow-sweep.yml/dispatches', { cards: '1 2' }]]);
  assert.match(said(by[2]), /"main".*remedy: /);
});
