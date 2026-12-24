// The manifest of the file (PLAN.md "How SE takes the file in"; card B1): what a loader needs to know before it runs
// the file. The build puts it into the page as a block of JSON (build.js), `manifest` prints it, and `serve` answers it.
// Everything comes from flow.json and package.json. Shared: runs in node and in the browser.
const def = require('./definition.js');

// The version of the loader contract this file meets (contract/flow.cue #Manifest.loader).
const LOADER = 1;

// Where a project keeps the file for its sessions (src/node/toolfile.js writes and checks it).
const FILE = '.flow/flow.html';
// What setup writes down about a project; and what gets the tool where that names an address in place of the file (src/node/pin.js).
const RECORD = '.flow/setup.json';
const TAKE = '.flow/take.cjs';

// The tool as an MCP server (SPEC R8.d): its name in .mcp.json, and the full name of a command's tool there.
const SERVER = 'flow';
const toolName = (command) => `mcp__${SERVER}__${command.replace(/-/g, '_')}`;

// `build`: the hash that tells two builds of one version apart (build.js).
function make(version, name, build) {
  return {
    name: name || 'se-flow',
    version,
    ...(build ? { build } : {}),
    loader: LOADER,
    // How a loader runs the file: `node <file> serve`, one JSON request per line in, one answer per line out.
    serve: { run: ['node', '<file>', 'serve'], protocol: 'json-lines', request: { id: 'any', cmd: 'string', args: ['string'], stdin: 'string, optional' }, answer: { id: 'the request\'s', ok: 'boolean', exit: 'number', answer: 'the --json answer', text: 'the text answer', error: 'the refusal' } },
    commands: def.commands.map((c) => ({ name: c.cmd.split(' ')[0], usage: c.cmd, who: c.who, says: c.says, json: !!c.json })),
  };
}

module.exports = { make, LOADER, FILE, RECORD, TAKE, SERVER, toolName };
