// The tools an agent gets (SPEC R8.d): the commands of src/commands/index.js that say how a tool calls them. A command's
// module holds, beside `name` and `run`:
//   tool: { input: { <name>: JSON schema }, needs: [names], args: (input) => the command's arguments,
//           writes: 'what it writes' (none: it only reads), text: true where the answer is a text and no JSON }
// What a tool says comes from flow.json's `commands`. The acts that are the person's (`reserved` there) are never a tool.
//   list({ role, commands, repo })  the tools as the MCP server lists them, each with its `command`; of one role (flow.json's
//                      `tools`), or of all
//   whose(command)     the roles that have it
//   call(name, input)  runs one: { text, refused }
//   lines(names)       each tool as the command a person types: "mcp__flow__help: node flow.html help <n> --json"
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const def = require('../definition.js');
const { toolName } = require('../manifest.js');

// The commands require this module for `how`, so the table is read when it is needed.
const table = () => require('../commands/index.js');
const entryOf = (c) => def.commands.find((x) => x.cmd.split(' ')[0] === c.name);
const short = (c) => toolName(c.name).slice(toolName('').length);

const whose = (command) => Object.keys(def.tools).filter((r) => def.tools[r].includes(command));

function list({ role, commands = table(), repo } = {}) {
  return commands.filter((c) => c.tool && (!role || def.tools[role].includes(c.name))).map((c) => {
    const entry = entryOf(c);
    if (!entry || entry.reserved) throw new Error(`the command ${c.name} names itself a tool, and ${entry ? 'it is an act of the person\'s' : 'flow.json does not list it'}; expected a command an agent may run; remedy: take "tool" out of src/commands/${c.name}.js`);
    const reads = !c.tool.writes;
    return {
      name: short(c), command: c.name,
      description: `${entry.says} ${reads ? 'It writes nothing.' : `Writes: ${c.tool.writes}.`}${repo ? ` Repository: ${repo}.` : ''}`,
      inputSchema: { type: 'object', properties: Object.fromEntries(Object.entries(c.tool.input).map(([k, { sample, instead, ...schema }]) => [k, schema])), required: c.tool.needs || [], additionalProperties: false },
      annotations: { title: `se-flow: ${c.name}`, readOnlyHint: reads, destructiveHint: false, openWorldHint: true },
    };
  });
}

// A hand-in is read from the project or the temp folder: a tool that puts a file's text on GitHub reads no other one.
function inside(file) {
  const at = path.resolve(file);
  let real;
  try { real = fs.realpathSync(at); } catch (e) { throw new Error(`cannot read ${file} (${e.code}); expected a file of the project or of the temp folder; remedy: check the path`); }
  const roots = [process.cwd(), os.tmpdir()].map((d) => fs.realpathSync(d) + path.sep);
  if (!roots.some((r) => real.startsWith(r))) throw new Error(`${file} is ${real}; expected a file of the project or of the temp folder; remedy: write the text to a file there and name it`);
  return real;
}

// The input as the command takes it, or a refusal that names what is wrong.
function checked(c, input) {
  const { input: known, needs = [] } = c.tool;
  const out = {};
  const refuse = (cause, expected) => { throw new Error(`${c.name}: ${cause}; expected ${expected}; remedy: call it again with that`); };
  for (const [k, v] of Object.entries(input || {})) {
    const s = known[k];
    if (!s && known.card && /^(n|number|issue|id)$/.test(k)) refuse(`it takes no "${k}"`, '"card": every tool names a card so');
    if (!s) refuse(`it takes no "${k}"`, Object.keys(known).map((x) => `"${x}"`).join(', ') || 'no input');
    const value = s.type === 'string' && typeof v === 'number' ? String(v) : v;
    if (typeof value !== s.type) refuse(`"${k}" is ${JSON.stringify(v)}`, `a ${s.type}`);
    if (s.enum && !s.enum.includes(value)) refuse(`"${k}" is "${value}"`, (s.instead || {})[value] ? `"${s.instead[value]}", which is the name for a ${value}` : `one of ${s.enum.join(', ')}`);
    out[k] = s.format === 'path' ? inside(value) : value;
  }
  for (const k of needs) if (out[k] === undefined) refuse(`"${k}" is missing`, `"${k}": ${known[k].description}`);
  return out;
}

// `role`: of the server. The dispatcher claims nothing but a step with the person (SPEC R8.f).
const argv = (c, input, role) => [...c.tool.args(input, role).map(String), ...(c.tool.text ? [] : ['--json'])];

async function call(name, input, role) {
  const c = table().find((x) => x.tool && short(x) === name);
  let r;
  try { r = await require('../commands/serve.js').caught(c, argv(c, checked(c, input), role)); } catch (e) { return { text: e.message, refused: true }; }
  let text = r.out;
  // The answer in one line: an agent pays for each space.
  if (!c.tool.text) try { text = JSON.stringify(JSON.parse(r.out)); } catch (e) { /* no JSON: as it is */ }
  // `check` ends with 1 where the card has problems: that is its answer.
  return { text: [text, r.err].filter(Boolean).join('\n'), refused: r.exit !== 0 && !r.out };
}

function lines(names, role) {
  return table().filter((c) => c.tool && names.includes(toolName(c.name))).map((c) => {
    const { input, needs = [] } = c.tool;
    const args = argv(c, Object.fromEntries((c.tool.shown || needs).map((k) => [k, input[k].sample])), role);
    return `${toolName(c.name)}: node flow.html ${[c.name, ...args].join(' ')}`;
  });
}

module.exports = { list, call, lines, whose };
