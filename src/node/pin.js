// A project that does not hold the tool (SPEC R9.h): it names an address and the SHA-256 of the file there, and a small script gets that file, checks
// it and runs it. Both stand in Git, the file does not. Also the reader and the writer of the record that setup keeps in the project.
//
//   record(root), note(root, more)   that record, and more keys in it
//   pinOf(root)                      { url, sha256 } or null, where the project holds the tool itself
//   pinIn(record)                    the same of a record that was read elsewhere
//   look({ root, running, write, pin, dev })  setup's step, or null where the project holds the tool. pin: the address asked for, or 'off'
'use strict';
const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');
const { spawnSync } = require('child_process');
const { FILE, TAKE, RECORD } = require('../manifest.js');

const IGNORE = `${path.posix.dirname(FILE)}/.gitignore`;
const NAME = path.posix.basename(FILE);
// Followed to https addresses alone, and ended before Claude Code gives up on the start of a server (30 s).
const CURL = ['-fsSL', '--proto', '=https', '--proto-redir', '=https', '--max-time', '25'];
const RUNS = `// Written by se-flow (setup --pin). It gets the tool that ${RECORD} names and runs it: node ${TAKE} <command>.
// With --to <file> it only puts it there. A file with another SHA-256 than the one named never runs.
'use strict';
const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');
const { spawnSync } = require('child_process');
const stop = (cause, expected, remedy) => { console.error('flow: ' + cause + '; expected ' + expected + '; remedy: ' + remedy); process.exit(1); };
const hash = (file) => { try { return createHash('sha256').update(fs.readFileSync(file)).digest('hex'); } catch (e) { return ''; } };
let tool = {};
try { tool = JSON.parse(fs.readFileSync(path.join(__dirname, '${path.posix.basename(RECORD)}'), 'utf8')).tool || {}; } catch (e) { /* it names none */ }
if (!/^https:\\/\\/\\S+$/.test(tool.url) || !/^[0-9a-f]{64}$/.test(tool.sha256)) stop('${RECORD} names no tool', '"tool" with its "url" (https) and its "sha256"', 'setup --write --pin <address>, and commit what it writes');
const only = process.argv[2] === '--to';
const at = only ? path.resolve(process.argv[3]) : path.join(__dirname, '${NAME}');
if (hash(at) !== tool.sha256) {
  const part = at + '.' + process.pid;
  const r = spawnSync('curl', ${JSON.stringify(CURL)}.concat('-o', part, tool.url), { encoding: 'utf8' });
  const got = hash(part);
  if (r.status !== 0 || got !== tool.sha256) fs.rmSync(part, { force: true });
  if (r.status !== 0) stop(tool.url + ' did not come (' + (r.error ? r.error.message : r.stderr.trim()) + '), and no file runs', 'the tool of this project', 'let this machine reach the address (a cloud session: the network access of its environment), then start again');
  if (got !== tool.sha256) stop(tool.url + ' gives a file with the SHA-256 ' + got + ', and it does not run', tool.sha256, 'the address holds another version now: run setup --write --pin <address> with the version you want, and commit ${RECORD}');
  fs.renameSync(part, at);
}
if (!only) { process.argv.splice(1, 1, at); require(at); }
`;

const at = (root, rel) => path.join(root, rel);
const read = (root, rel) => { try { return fs.readFileSync(at(root, rel), 'utf8'); } catch (e) { return ''; } };
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

function record(root) { try { return JSON.parse(read(root, RECORD)) || {}; } catch (e) { return {}; } }
function note(root, more) {
  fs.mkdirSync(path.dirname(at(root, RECORD)), { recursive: true });
  fs.writeFileSync(at(root, RECORD), `${JSON.stringify({ ...record(root), ...more }, null, 2)}\n`);
}
const pinIn = ({ tool }) => (tool && tool.url && tool.sha256 ? { url: tool.url, sha256: tool.sha256 } : null);
const pinOf = (root) => pinIn(record(root));

// The bytes at an address, by the program that the script of the project uses too: it knows the proxy of the machine.
function get(url) {
  const r = spawnSync('curl', [...CURL, url], { maxBuffer: 32 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`${url} did not come (${r.error ? r.error.message : String(r.stderr).trim()}); expected the file of the tool; remedy: name the flow.html of a release, which this machine can reach`);
  return r.stdout;
}

function look({ root, running, write = false, pin = '', dev }) {
  const now = pinOf(root);
  const own = { [TAKE]: RUNS, [IGNORE]: `${NAME}\n` };
  if (pin === 'off') {
    if (write && now) {
      note(root, { tool: undefined });
      for (const [rel, text] of Object.entries(own)) if (read(root, rel) === text) fs.rmSync(at(root, rel));
    }
    return null;
  }
  if (!pin && !now) return null;
  if (!running) return { status: 'unknown', says: [`Setup runs from the sources, so it cannot say whether the project names this tool. Remedy: run setup from flow.html.`] };
  const mine = fs.readFileSync(running), sha256 = hash(mine);
  const says = [];
  let status = 'ok';
  const todo = (text) => { status = 'todo'; says.push(text); };
  let want = now;
  if (pin) {
    if (!/^https:\/\/\S+$/.test(pin)) throw new Error(`--pin is "${pin}"; expected an address that starts with https://, or off; remedy: name the flow.html of a release`);
    const there = hash(get(pin));
    if (there !== sha256) throw new Error(`${pin} gives another file than the one that runs (SHA-256 ${there}, and ${sha256}); expected the same, for this setup writes the files that fit to it; remedy: take the file from that address and run its setup`);
    want = { url: pin, sha256 };
  }
  const moved = JSON.stringify(want) !== JSON.stringify(now);
  const old = Object.keys(own).filter((rel) => read(root, rel) !== own[rel]);
  if (!moved && !old.length) says.push(`${RECORD} names the tool, ${want.url}, and ${TAKE} gets it and checks it.`);
  else if (write) {
    if (moved) note(root, { tool: want });
    for (const rel of old) { fs.mkdirSync(path.dirname(at(root, rel)), { recursive: true }); fs.writeFileSync(at(root, rel), own[rel]); }
    if (want.sha256 === sha256 && fs.realpathSync(running) !== path.resolve(root, FILE)) fs.copyFileSync(running, at(root, FILE));
    status = 'wrote';
    says.push(`${[moved && RECORD, ...old].filter(Boolean).join(', ')}: written. Commit them. The project names the tool, ${want.url}, and holds no copy in Git; ${TAKE} gets it and checks it.`);
  } else todo(`setup --write writes ${[moved && RECORD, ...old].filter(Boolean).join(', ')}: the project names the tool, ${want.url}, and holds no copy in Git.`);
  if (want.sha256 !== sha256) todo(`The project names another file than the one that runs. To move it to this one: setup --write --pin <its address>.`);
  if (want.url === dev) says.push('That address changes with each change of se-flow. Then no session and no job starts here until the pin has moved. The address of a release stays as it is.');
  if (spawnSync('git', ['-C', root, 'ls-files', '--error-unmatch', FILE]).status === 0) todo(`Git still holds ${FILE}. Remedy: git rm --cached ${FILE}, and commit it.`);
  return { status, says };
}

module.exports = { record, note, pinIn, pinOf, look, RUNS, IGNORE };
