// The file by which an agent such as Copilot learns how a project without GitHub issues is run (SPEC R10.j). `setup` shows it, and writes it with --write
// where the project has none: what somebody wrote there stays.
//
//   instructions(root, tool, write, home) -> { file, text, status: 'there' | 'to write' | 'written' }
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const FILE = '.github/copilot-instructions.md';

// Where the tool is, as the project may keep it: a path beside it, or below the home folder, for no file of a project names a user of a machine.
function placeOf(root, tool, home) {
  const from = (dir) => path.relative(dir, tool).split(path.sep).join('/');
  const out = (p) => p.startsWith('..') || path.isAbsolute(p);
  if (!out(from(path.dirname(root)))) return from(root);
  return home && !out(from(home)) ? `~/${from(home)}` : tool;
}

function instructions(root, tool, write = false, home = os.homedir()) {
  const at = placeOf(root, path.resolve(tool), home), run = `node ${/\s/.test(at) ? `"${at}"` : at}`;
  const text = `The issues of this project are run with the tool \`${run} <command>\`. Before any work, run \`${run} how agent\` and follow it.\n`;
  const file = path.join(root, FILE);
  if (fs.existsSync(file)) return { file: FILE, text, status: 'there' };
  if (!write) return { file: FILE, text, status: 'to write' };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Another program may have made it in this moment: it stays too.
  try { fs.writeFileSync(file, text, { flag: 'wx' }); } catch (e) { if (e.code !== 'EEXIST') throw e; return { file: FILE, text, status: 'there' }; }
  return { file: FILE, text, status: 'written' };
}

module.exports = { FILE, instructions };
