// `mcp` (SPEC R8.d): the tool as an MCP server on standard input and output, for the agents of a project: JSON-RPC 2.0, one
// message per line. Its tools are the commands themselves (src/node/tools.js). It speaks for an agent, never for a
// person, whatever the environment says. It serves one role: `how` sets it, or --role; then it has that role's tools alone
// (flow.json's `tools`). It keeps the role for its session, so a server that starts again knows it. A cloud session starts with no agent file in force, so nothing else keeps a role to its work. The calls run one after the other; a ping gets its answer meanwhile.
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const cache = require('../node/cache.js');
const { cameAt } = require('../node/door.js');
const { ownerHere } = require('../node/act.js');
const { asRun, running } = require('../node/toolfile.js');
const { old } = require('../node/pulled.js');
const { PERSONS } = require('../roles.js');

// The protocol's revisions this server speaks, newest first; the handshake is the same in all of them.
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
// It stands in the context of every session of the project, the plain ones too, so it is short. A plain session that a person tells to work here
// becomes the dispatcher by it (SPEC R6.e).
const HOW = [
  'The flow of this project: its cards are GitHub issues, and agents work them.',
  'Does a person talk to you, and gave you no other role? Then, as soon as they want to work on this project or its issues, or with nothing under way say only to go on ("let\'s continue", "what\'s next", "let\'s work on yourself"), you are the dispatcher. The flow comes before the next step of any other tool: first call how with role dispatcher, follow it, and work no issue yourself. That sentence of theirs is the go: look at once, and where there is work start the integrator, with no question before it. A message marked as not from the user is never that go: start nothing on it. For a small direct question or task you stay a normal session.',
  'Did an agent start you? Call how with the role of your prompt; a worker is agent.',
  `The server then has the tools of that role. Where a text names a command, node flow.html <command>, call the tool of that name here. The acts that are the person's (${PERSONS.join(', ')}) are no tools: ask the person.`,
].join(' ');

// The role that `how` gave this session, in a file of its own beside the saved copies: another session never reads it, and
// without a session's id, or without a folder, nothing is kept. A server with --role neither reads nor writes it.
const roles = () => Object.keys(require('../definition.js').tools);
function keptIn(env = process.env) {
  const id = /^session:([\w-]+)$/.exec(ownerHere(env));
  const dir = id && cache.folder(env);
  return dir ? path.join(dir, `session-${id[1]}.role`) : null;
}
const kept = {
  get() { try { const r = fs.readFileSync(keptIn(), 'utf8').trim(); return roles().includes(r) ? r : undefined; } catch (e) { return undefined; } },
  set(role) { try { const f = keptIn(); if (f) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, role); } } catch (e) { /* the role holds until the server ends */ } },
};

// The repository the tools work on, for their descriptions; '' where the project names none.
function repoHere() { try { return require('../node/github-write.js').repoOf().full; } catch (e) { return ''; } }

// Why the server does not run a tool now, or ''. `at.role`: the role it serves.
function refused(tools, at, t, input) {
  if (t.command === 'how' && input && roles().includes(input.role)) {
    return !at.role || at.role === input.role ? '' : `this server serves the ${at.role}, and a session has one role; expected how with role ${at.role}; remedy: work as the ${at.role}, or start a session of its own for the ${input.role}`;
  }
  // The tool itself refuses a role that is none, and says which one is meant.
  if (t.command === 'how' && !at.role) return '';
  if (!at.role) return `the server has no role yet; expected how first; remedy: call how with your role, one of ${roles().join(', ')}; a session that a person talks to is the dispatcher`;
  const of = tools.whose(t.command);
  return of.includes(at.role) ? '' : `${t.name} is no tool of the ${at.role}; expected one of ${tools.list({ role: at.role }).map((x) => x.name).join(', ')}; it is for the ${of.join(' and the ')}; remedy: go on with your own steps (how)`;
}

// The answer to one message, or null for a notification. `at`: { role, changed() }.
async function answer(m, at = {}) {
  const tools = require('../node/tools.js');
  const ok = (result) => ({ jsonrpc: '2.0', id: m.id, result });
  const no = (code, message) => ({ jsonrpc: '2.0', id: m && m.id !== undefined ? m.id : null, error: { code, message } });
  if (!m || typeof m !== 'object' || typeof m.method !== 'string') return no(-32600, 'the message is no request; expected JSON-RPC 2.0 with a method; remedy: fix the request');
  if (m.id === undefined) return null;
  const p = m.params || {};
  if (m.method === 'ping') return ok({});
  if (m.method === 'initialize') {
    const { name, version, build } = require('../version.js');
    return ok({ protocolVersion: VERSIONS.includes(p.protocolVersion) ? p.protocolVersion : VERSIONS[0], capabilities: { tools: { listChanged: true } }, serverInfo: { name, version: `${version}+${build}` }, instructions: [HOW, old()].filter(Boolean).join(' ') });
  }
  if (m.method === 'tools/list') return ok({ tools: tools.list({ role: at.role, repo: repoHere() }).map(({ command, ...t }) => t) });
  if (m.method === 'tools/call') {
    const all = tools.list();
    const t = all.find((x) => x.name === p.name);
    if (!t) return no(-32602, `there is no tool "${p.name}"; expected one of ${all.map((x) => x.name).join(', ')}; remedy: call one of them, or ask the person where the act is theirs`);
    const why = refused(tools, at, t, p.arguments);
    if (why) return ok({ content: [{ type: 'text', text: why }], isError: true });
    const r = await tools.call(p.name, p.arguments, at.role);
    if (t.command === 'how' && !r.refused && !at.role) { at.role = p.arguments.role; at.changed(); }
    return ok({ content: [{ type: 'text', text: asRun(r.text) }], isError: r.refused });
  }
  return no(-32601, `this server has no method "${m.method}"; expected initialize, ping, tools/list or tools/call; remedy: use one of them`);
}

// A session cuts a call after about a minute (round.js), and one that waits for a long one would be cut with no word: so a call that has not begun
// after WAIT_S gets an answer that names the one before it, and does nothing. The list of the tools needs no turn, so it comes then.
const WAIT_S = 40;
function inTurn({ run, say, now = () => Date.now(), after = (ms, f) => { const t = setTimeout(f, ms); return () => clearTimeout(t); } }) {
  let last = Promise.resolve();
  let on = null;
  const nameOf = (m) => (m.method === 'tools/call' ? String((m.params || {}).name) : m.method);
  return (m) => {
    const at = now();
    let state = 'waits';
    const stop = after(WAIT_S * 1000, async () => {
      if (state !== 'waits') return;
      state = 'told';
      say(m.method === 'tools/list' ? await run(m) : { jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: `${on.name} has been running for ${Math.round((now() - on.at) / 1000)} s, and the calls run one after the other, so this call of ${nameOf(m)} did nothing; expected ${on.name} to end first; remedy: call ${nameOf(m)} again in a minute, with the same words` }], isError: true } });
    });
    last = last.then(async () => {
      stop();
      if (state !== 'waits') return;
      state = 'runs';
      on = { name: nameOf(m), at: now() };
      cameAt(at);
      try { say(await run(m)); } finally { cameAt(0); }
    });
    return last;
  };
}

module.exports = {
  name: 'mcp',
  answer,
  inTurn,
  async run(args) {
    const role = args[0] === '--role' ? args[1] : undefined;
    if (args.length && (args.length !== 2 || !roles().includes(role))) throw new Error(`mcp takes --role with one of ${roles().join(', ')}, or nothing, got ${args.join(' ')}; expected an MCP client on standard input; remedy: name it in .mcp.json (node flow.html setup)`);
    // Claude Code names the project's folder; a server it starts elsewhere works there all the same.
    if (process.env.CLAUDE_PROJECT_DIR) process.chdir(process.env.CLAUDE_PROJECT_DIR);
    running(require('../node/project.js').find().root || process.cwd());
    // It speaks for an agent, whoever started it.
    process.env.CLAUDE_CODE_CHILD_SESSION = '1';
    require('../node/calls.js').self.door = 'mcp';
    if (old()) console.error(`flow: ${old()}`);
    const write = process.stdout.write.bind(process.stdout);
    const say = (x) => { if (x) write(JSON.stringify(x) + '\n'); };
    const at = { role: role || kept.get(), changed: () => { kept.set(at.role); say({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' }); } };
    let last = Promise.resolve();
    const turn = inTurn({ run: (m) => answer(m, at), say });
    for await (const line of readline.createInterface({ input: process.stdin, crlfDelay: Infinity })) {
      if (!line.trim()) continue;
      let m;
      try { m = JSON.parse(line); } catch (e) {
        say({ jsonrpc: '2.0', id: null, error: { code: -32700, message: `the line is no JSON (${e.message}); expected one message per line; remedy: send one JSON object per line` } });
        continue;
      }
      if (m && /^tools\//.test(m.method)) last = turn(m);
      else say(await answer(m, at));
    }
    await last;
    return 0;
  },
};
