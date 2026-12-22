// `mcp` (SPEC R8.d): the tool as an MCP server on standard input and output, for the agents of a project: JSON-RPC 2.0, one
// message per line. Its tools are the commands themselves (src/node/tools.js). It speaks for an agent, never for a
// person, whatever the environment says. The calls run one after the other; a ping gets its answer meanwhile.
const readline = require('readline');
const { asRun } = require('../node/toolfile.js');

// The protocol's revisions this server speaks, newest first; the handshake is the same in all of them.
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const HOW = 'The flow of this project: its cards are GitHub issues. Ask how with your role first. Where a text names a command, node flow.html <command>, call the tool of that name here. The acts that are the person\'s (bless, send back, park, urgent) are no tools: ask the person.';

// The answer to one message, or null for a notification.
async function answer(m) {
  const tools = require('../node/tools.js');
  const ok = (result) => ({ jsonrpc: '2.0', id: m.id, result });
  const no = (code, message) => ({ jsonrpc: '2.0', id: m && m.id !== undefined ? m.id : null, error: { code, message } });
  if (!m || typeof m !== 'object' || typeof m.method !== 'string') return no(-32600, 'the message is no request; expected JSON-RPC 2.0 with a method; remedy: fix the request');
  if (m.id === undefined) return null;
  const p = m.params || {};
  if (m.method === 'ping') return ok({});
  if (m.method === 'initialize') {
    const { name, version } = require('../version.js');
    return ok({ protocolVersion: VERSIONS.includes(p.protocolVersion) ? p.protocolVersion : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name, version }, instructions: HOW });
  }
  if (m.method === 'tools/list') return ok({ tools: tools.list().map(({ command, ...t }) => t) });
  if (m.method === 'tools/call') {
    const names = tools.list().map((t) => t.name);
    if (!names.includes(p.name)) return no(-32602, `there is no tool "${p.name}"; expected one of ${names.join(', ')}; remedy: call one of them, or ask the person where the act is theirs`);
    const r = await tools.call(p.name, p.arguments);
    return ok({ content: [{ type: 'text', text: asRun(r.text) }], isError: r.refused });
  }
  return no(-32601, `this server has no method "${m.method}"; expected initialize, ping, tools/list or tools/call; remedy: use one of them`);
}

module.exports = {
  name: 'mcp',
  answer,
  async run(args) {
    if (args.length) throw new Error(`mcp takes no arguments, got ${args.join(' ')}; expected an MCP client on standard input; remedy: name it in .mcp.json (node flow.html setup)`);
    // Claude Code names the project's folder; a server it starts elsewhere works there all the same.
    if (process.env.CLAUDE_PROJECT_DIR) process.chdir(process.env.CLAUDE_PROJECT_DIR);
    process.env.CLAUDECODE = process.env.CLAUDECODE || '1';
    const write = process.stdout.write.bind(process.stdout);
    const say = (x) => { if (x) write(JSON.stringify(x) + '\n'); };
    let last = Promise.resolve();
    for await (const line of readline.createInterface({ input: process.stdin, crlfDelay: Infinity })) {
      if (!line.trim()) continue;
      let m;
      try { m = JSON.parse(line); } catch (e) {
        say({ jsonrpc: '2.0', id: null, error: { code: -32700, message: `the line is no JSON (${e.message}); expected one message per line; remedy: send one JSON object per line` } });
        continue;
      }
      if (m && m.method === 'tools/call') last = last.then(async () => say(await answer(m)));
      else say(await answer(m));
    }
    await last;
    return 0;
  },
};
