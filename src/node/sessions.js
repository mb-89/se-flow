// What a project needs for its three agents (SPEC R9.f, R9.g): the dispatcher, the integrator and the workers. `setup` says
// what is missing, and `setup --write` writes it:
//   .mcp.json               the flow tool as an MCP server (src/commands/mcp.js)
//   .claude/agents/*.md     one file for each agent; it only starts its role, `how` holds the procedure
//   .claude/settings.json   allow rules for the tools the roles' texts name, one by one; deny rules for the person's acts
//   DRAFT                   the work model in the person's words, for them to read, correct and put into CLAUDE.md
// It merges: a key it did not write stays, and a file it cannot read or did not write is left and named.
'use strict';
const fs = require('fs');
const path = require('path');
const def = require('../definition.js');
const roles = require('../roles.js');
const tools = require('./tools.js');
const { defaults } = require('../settings.js');
const { ignored } = require('./toolfile.js');
const { START, MARK } = require('./pulled.js');
const { FILE, SERVER, toolName } = require('../manifest.js');

const MCP = '.mcp.json';
const SETTINGS = '.claude/settings.json';
const DRAFT = '.flow/work-model-draft.md';
const HEADING = '## Who works here';

// The server pulls the tool and runs it (src/node/pulled.js). `timeout`: how long one call may take, in ms (Claude Code's
// page mcp, "Time limits on MCP tool calls"). A cloud session ended calls after 60 s all the same, so `round` answers before (round.js).
const ENTRY = { command: 'node', args: ['-e', START, 'mcp'], timeout: 600000 };

// The tools a role's text names: what it needs, and nothing else.
const named = (...of) => [...new Set(of.flatMap((r) => roles.text(roles.how(r, defaults())).match(/mcp__[a-z-]+__[a-z_]+/g)))];
const flowTools = () => tools.list().map((t) => toolName(t.command));
// What ends a session or takes away a scheduled task gets no rule: the check of Auto mode looks at each one.
const CHECKED = /__(archive_session|delete_trigger)$/;
const sessionTools = () => named(...Object.keys(roles.STOPS)).filter((t) => !t.startsWith(toolName('')) && !CHECKED.test(t));

// The rules (Claude Code's pages, permission-modes: a rule that names a tool counts in Auto mode, a wildcard on an
// interpreter is dropped). The deny rules stop the command as an agent usually writes it, and the tool refuses it too
// (act.js roleOf); neither is a wall around the program.
// What a setting of the person opens (`setting` in flow.json) is locked like their acts, as a tool too, until that setting is on. Then setup leaves both
// lists as the person has them: they take the lock out themselves. A session may change these files, so it is a rule and no wall.
const nameOf = (c) => c.cmd.split(' ')[0];
const inShell = (c) => `Bash(node *flow.html ${nameOf(c)} *)`;
const locks = (values) => def.commands.filter((c) => c.setting && values[c.setting] !== 'on').flatMap((c) => [toolName(nameOf(c)), inShell(c)]);
const allow = (values = defaults()) => [...sessionTools(), ...flowTools()].filter((r) => !locks(values).includes(r));
const deny = (values = defaults()) => [...def.commands.filter((c) => c.reserved).map(inShell), ...locks(values)];
// Rules that setup once asked for, and that Auto mode drops.
const DROPPED = ['Bash(node:*)', 'Bash(npm:*)', 'Bash(node /tmp/flow.html:*)', 'Bash(sh RUNME.cmd:*)', 'Bash(curl -fsSL -o /tmp/flow.html https://mb-89.github.io/se-flow/dev/)'];
// The tools of a session that setup once allowed, and that no agent's steps name any more.
const UNUSED = ['list_events', 'list_triggers', 'create_trigger', 'subscribe_pr_activity', 'unsubscribe_pr_activity'].map((t) => `mcp__claude-code-remote__${t}`);
// The environment that setup once asked for: the tool finds the proxy and its CAs by itself, and the path is one of a container.
const OLD_ENV = { NODE_USE_ENV_PROXY: '1', NODE_EXTRA_CA_CERTS: '/root/.ccr/ca-bundle.crt' };
// Rules that setup once asked for, and that let more through than the three agents need.
const WIDE = ['Bash(git:*)', 'Bash(gh api:*)'];

const BY = '<!-- Written by se-flow (setup --write). It only starts the role: change the procedure in se-flow, not here. --' + '>';
// `as`: the role in flow.json. The server keeps the agent to that role's tools (src/commands/mcp.js): a session that another one
// starts reads this file as a text, so a list of tools in it would hold nobody.
const AGENTS = {
  dispatcher: { as: 'dispatcher', says: 'The one agent the person starts and talks to. It keeps one integrator for each repository with work, and stays free.', text: 'You are the dispatcher: the one agent the person talks to. You stay free for them, and work no card yourself, but a step of the process that is done with them.' },
  integrator: { as: 'integrator', model: 'opus', says: 'The integrator of this repository: it keeps the loop running and starts the workers. The dispatcher starts it as a session of its own.', text: 'You are the integrator of this repository. You keep its loop running until no work is left for some hours, or the person closes you.' },
  worker: { as: 'agent', says: 'A worker on one card of this repository. The integrator starts a session with it for each card.', text: 'You are a worker. Your prompt names your card, its phase, and the integrator\'s session.' },
};
function agentFile(name) {
  const a = AGENTS[name];
  return `---\nname: ${name}\ndescription: ${a.says}\n${a.model ? `model: ${a.model}\n` : ''}---\n\n${BY}\n\n${a.text}\n\nCall ${toolName('how')} with role ${a.as} and follow it. It is the one source of your steps.\nThe session has no such tool? Say so in one sentence, and stop: the project needs se-flow's setup.\n`;
}

// The statement is the person's, so setup writes a draft beside the project's texts and never into CLAUDE.md: Claude Code
// gives CLAUDE.md to the check of Auto mode as the word of the project's owner (auto-mode-config).
const WORK_MODEL = `Draft. Written by se-flow for the owner of this project. It counts only once you have read it, corrected it, and put it into CLAUDE.md yourself (from the heading on).

${HEADING}

I start one agent, the dispatcher, and talk to it.

- The dispatcher, by itself: looks for work when I speak to it, starts, wakes or replaces one integrator for each repository
  with work, puts in the cards I ask for, and tells me what waits for me.
- The integrator, by itself: starts workers and runs for the cards that the flow tool names, ends dead claims, and
  has the tool merge what has my yes or what the rule accepts, once its checks are green. It closes itself when there is no
  work for some hours.
- A worker, by itself: claims its one card, pushes its branch \`work/<id>\`, hands the card in and opens its pull request.
- Nothing else runs by itself: once the integrator has closed itself, the work goes on when I tell the dispatcher.
- Only I bless, send back, park, mark urgent, plan a card out of the backlog, and answer the questions on a card. No agent
  does it for me or answers in my place.
- When a call of an agent is refused, it tells me once, in one sentence, and goes on with the rest.
`;

const at = (root, rel) => path.join(root, rel);
const read = (root, rel) => { try { return fs.readFileSync(at(root, rel), 'utf8'); } catch (e) { return null; } };
function put(root, rel, text) {
  fs.mkdirSync(path.dirname(at(root, rel)), { recursive: true });
  fs.writeFileSync(at(root, rel), text);
}
const isMap = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

// The step of the agents: { status, says }.
function look({ root, write = false }) {
  const says = [];
  let [open, wrote] = [false, false];
  const left = (text) => { open = true; says.push(text); };
  // One file: its text now and the one it needs; `what` says the change.
  const change = (rel, text, what) => {
    if (write) { put(root, rel, text); wrote = true; says.push(`${rel}: written (${what}). Commit it.`); } else left(`${rel}: setup --write ${what}.`);
  };
  // A JSON file with `edit` applied to it: `edit` answers what it did, or nothing.
  const merge = (rel, edit) => {
    const text = read(root, rel);
    let now = {};
    if (text !== null) try { now = JSON.parse(text); } catch (e) { now = null; }
    if (!isMap(now)) return left(`${rel} is no JSON map, so setup leaves it; remedy: correct the file, then run setup again.`);
    const what = edit(now);
    if (what) change(rel, `${JSON.stringify(now, null, 2)}\n`, what);
    return undefined;
  };

  merge(MCP, (now) => {
    const all = now.mcpServers === undefined ? (now.mcpServers = {}) : now.mcpServers;
    if (!isMap(all)) { left(`${MCP}: mcpServers is no map, so setup leaves it; remedy: correct the file.`); return ''; }
    const mine = all[SERVER];
    if (mine && mine.command === ENTRY.command && JSON.stringify(mine.args) === JSON.stringify(ENTRY.args)) {
      if (mine.timeout !== undefined) return '';
      mine.timeout = ENTRY.timeout;
      return `gives a call of the server ${SERVER} ${ENTRY.timeout / 60000} minutes`;
    }
    // What setup wrote before: the file of the project, or an older line.
    const [first, code] = mine && mine.command === ENTRY.command && Array.isArray(mine.args) ? mine.args.map(String) : [];
    if (first && mine.args[mine.args.length - 1] === 'mcp' && (first.endsWith(`/${FILE}`) || (first === '-e' && code.includes(MARK)))) { Object.assign(mine, { timeout: ENTRY.timeout, ...mine, args: ENTRY.args }); return `has the server ${SERVER} pull the tool from se-flow`; }
    if (mine) { left(`${MCP} has another server named ${SERVER}, so setup leaves it; remedy: give that one another name, or set its command to ${JSON.stringify(ENTRY)}.`); return ''; }
    all[SERVER] = ENTRY;
    return `names the flow tool as the MCP server ${SERVER}`;
  });

  for (const name of Object.keys(AGENTS)) {
    const rel = `.claude/agents/${name}.md`;
    const now = read(root, rel);
    if (now === agentFile(name)) continue;
    if (now !== null && !now.includes(BY)) left(`${rel} is not setup's, so setup leaves it; remedy: look what it does beyond starting its role, then remove it and run setup --write.`);
    else change(rel, agentFile(name), now === null ? `starts the ${name}` : 'brings it up to date');
  }

  merge(SETTINGS, (now) => {
    const p = now.permissions === undefined ? (now.permissions = {}) : now.permissions;
    if (!isMap(p) || ['allow', 'deny'].some((k) => p[k] !== undefined && !Array.isArray(p[k]))) { left(`${SETTINGS}: its permissions are no lists of rules, so setup leaves it; remedy: correct the file.`); return ''; }
    const had = p.allow || [];
    // A settings file that cannot be read opens nothing.
    let values = defaults();
    try { values = require('./project.js').load(root).values; } catch (e) { /* the step of the settings says it */ }
    // A file that setup never wrote gets the lock, whatever this copy says: only the person takes it out.
    if (!deny(defaults()).some((r) => (p.deny || []).includes(r))) values = { ...values, ...Object.fromEntries(def.commands.filter((c) => c.setting).map((c) => [c.setting, 'off'])) };
    const wanted = allow(values);
    const still = locks(defaults()).filter((r) => !locks(values).includes(r) && (p.deny || []).includes(r));
    if (still.length) says.push(`The setting ${def.commands.filter((c) => c.setting && values[c.setting] === 'on').map((c) => c.setting).join(', ')} is on, and ${SETTINGS} still locks it. Only you open that: take ${still.join(' and ')} out of its deny list yourself; setup does not, and does not put them back while the setting is on.`);
    const gone = had.filter((r) => DROPPED.includes(r));
    const spare = had.filter((r) => !wanted.includes(r) && (UNUSED.includes(r) || r.startsWith(toolName(''))));
    const env = isMap(now.env) ? Object.keys(OLD_ENV).filter((k) => now.env[k] === OLD_ENV[k]) : [];
    const more = wanted.filter((r) => !had.includes(r));
    const no = deny(values).filter((r) => !(p.deny || []).includes(r));
    const wide = had.filter((r) => WIDE.includes(r));
    if (wide.length) says.push(`${SETTINGS} allows ${wide.join(', ')}: any write with your sign-in, a comment in your name or a forced push too, and no check looks at it. The agents need neither rule. You decide: setup leaves them.`);
    if (![gone, spare, env, more, no].some((x) => x.length)) return '';
    for (const k of env) delete now.env[k];
    if (env.length && !Object.keys(now.env).length) delete now.env;
    Object.assign(p, { allow: had.filter((r) => !gone.includes(r) && !spare.includes(r)).concat(more), deny: (p.deny || []).concat(no) });
    return [more.length && `allows ${more.join(', ')}`, no.length && `denies ${no.join(', ')}`, gone.length && `takes out ${gone.join(', ')}, which does nothing in Auto mode`, spare.length && `takes out ${spare.join(', ')}, which no agent needs any more`, env.length && `takes out ${env.join(' and ')} of env, which the tool needs no more`].filter(Boolean).join('; ');
  });

  const out = [MCP, SETTINGS, '.claude/agents/worker.md'].filter((f) => ignored(root, f));
  if (out.length) left(`Git leaves ${out.join(', ')} out (.gitignore), so no session gets it; remedy: take it out of .gitignore.`);
  if (!open && !wrote) says.push(`The server, the agent files and the rules are in place.`);
  return { status: open ? 'todo' : wrote ? 'wrote' : 'ok', says };
}

// The step of the work model: the person's to end.
function lookAtModel({ root, write = false }) {
  if ((read(root, 'CLAUDE.md') || '').split('\n').includes(HEADING)) return { status: 'ok', says: [`CLAUDE.md says who works here ("${HEADING}").`] };
  const says = [];
  if (read(root, DRAFT) === null && write) { put(root, DRAFT, WORK_MODEL); says.push(`${DRAFT}: written.`); }
  says.push(read(root, DRAFT) === null ? `setup --write puts a draft at ${DRAFT}: who starts whom, and what each agent may do by itself.` : `${DRAFT} is a draft of who starts whom, and what each agent may do by itself.`,
    `It is your statement, and the check of Auto mode reads it as yours: read it, correct it, and put it into CLAUDE.md yourself under "${HEADING}"; setup does not.`);
  return { status: 'todo', says };
}

const files = () => [MCP, SETTINGS, ...Object.keys(AGENTS).map((n) => `.claude/agents/${n}.md`), DRAFT];

module.exports = { look, lookAtModel, allow, deny, agentFile, files, DRAFT, HEADING, DROPPED, WIDE };
