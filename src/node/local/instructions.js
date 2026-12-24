// The file by which an agent such as Copilot learns how a project without GitHub issues is run (SPEC R10.j). `setup` shows it, and writes it with --write
// where the project has none: what somebody wrote there stays.
//
//   instructions(root, tool, write, home) -> { file, text, status: 'there' | 'to write' | 'written' }
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const FILE = '.github/copilot-instructions.md';

// Where the tool is, as a shell takes it and as a project may keep it: in the project, beside it, or below the home folder. No file of a project names a user of
// a machine, so a way from outside the home folder into it is said from there.
const plain = (p) => (/^[\w./@+-]+$/.test(p) ? p : `"${p}"`);
function placeOf(root, tool, home) {
  const from = (dir, to = tool) => path.relative(dir, to).split(path.sep).join('/'), inside = (p) => !!p && !p.startsWith('..') && !path.isAbsolute(p);
  if (inside(from(root))) return plain(from(root));
  const [toolThere, projectThere] = [tool, root].map((x) => !!home && inside(from(home, x)));
  if (inside(from(path.dirname(root))) && !(toolThere && !projectThere)) return plain(from(root));
  // A shell reads ~ only outside the quotation marks.
  return toolThere ? `~/${plain(from(home))}` : plain(tool.split(path.sep).join('/'));
}

const kind = (p) => { try { return fs.lstatSync(p); } catch (e) { return null; } };
function instructions(root, tool, write = false, home = os.homedir()) {
  const run = `node ${placeOf(root, path.resolve(tool), home)}`;
  const text = `The issues of this project are run with the tool \`${run} <command>\`. Before any work, run \`${run} how agent\` and follow it.\n`;
  const file = path.join(root, FILE);
  const dir = kind(path.dirname(file));
  if (dir && !dir.isDirectory()) throw new Error(`${path.dirname(FILE)} is no folder of the project, but ${dir.isSymbolicLink() ? 'a link' : 'a file'}; expected a folder, or none; remedy: put these words yourself where your agent reads them: ${text.trim()}`);
  if (kind(file)) return { file: FILE, text, status: 'there' };
  if (!write) return { file: FILE, text, status: 'to write' };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Another program may have made it in this moment: it stays too.
  try { fs.writeFileSync(file, text, { flag: 'wx' }); } catch (e) { if (e.code !== 'EEXIST') throw e; return { file: FILE, text, status: 'there' }; }
  return { file: FILE, text, status: 'written' };
}

module.exports = { FILE, instructions };
