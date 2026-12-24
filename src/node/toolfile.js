// The tool file: what it says of itself, and the copy that a project of before holds at FILE (SPEC R9.e). Its sessions run that one until setup has
// written the server and the workflows that take the tool from se-flow (src/node/pulled.js, workflows.js).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { FILE } = require('../manifest.js');
const pull = require('./pulled.js');

// What a file says of itself: { version, build, built }, or null where it is no flow.html. The manifest block holds the
// version; `built` is the time of the commit it was built from ('' where the build knew none, or the file is from
// before the mark).
function about(text) {
  const m = /<script type="application\/json" id="flow-manifest">(.*?)<\/script>/.exec(text || '');
  if (!m) return null;
  try {
    const { version, build = '' } = JSON.parse(m[1]);
    return { version, build, built: (/<meta name="flow-built" content="([^"]*)">/.exec(text) || [])[1] || '' };
  } catch (e) {
    return null;
  }
}

const read = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch (e) { return ''; } };
const name = (a) => `version ${a.version}${a.build ? `, build ${a.build}` : ''}${a.built ? `, built from the commit of ${a.built}` : ''}`;
const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// The file in the project against the one that runs: 'same', 'older', 'newer', or 'other' where neither the version nor
// the time tells.
function compare(there, running) {
  const numbers = (v) => v.split('.').map(Number);
  const [a, b] = [numbers(there.version), numbers(running.version)];
  const d = [0, 1, 2].map((i) => order(a[i], b[i])).find(Boolean) || (there.built && running.built ? order(there.built, running.built) : !there.built && running.built ? -1 : 0);
  return d < 0 ? 'older' : d > 0 ? 'newer' : 'other';
}

// The file of the project that this process runs, as Git names its content: the SHA of its blob; '' where another file runs, or
// the sources. A server keeps what it loaded while its checkout moves on, so `mcp` asks at its start.
let blob = null;
// What the file that runs says of itself, where it is the one that this machine pulled: another session may put a newer one there.
let pulled = null;
function running(root, file = process.argv[1]) {
  if (blob !== null) return blob;
  if (file && path.resolve(file) === pull.at()) pulled = about(read(file));
  try {
    const at = path.join(root, FILE);
    const text = fs.realpathSync(at) === fs.realpathSync(file) ? fs.readFileSync(at) : null;
    blob = text ? crypto.createHash('sha1').update(`blob ${text.length}\0`).update(text).digest('hex') : '';
  } catch (e) { blob = ''; }
  return blob;
}

// Whether there is a newer tool than the one that runs (SPEC R6.e): at se-flow, or, where the project holds one, on the branch `ref`. A session takes that
// with its checkout, so one that differs came to the branch after it. One small question, the list of the folder, through the saved copy, so its ETag
// makes an unchanged answer free. Without an answer nothing is said.
async function isOld({ api, save }, repo, ref, root) {
  const mine = running(root);
  if (pulled) return pull.newer(pulled, { about, compare });
  if (!mine || !api) return false;
  const [folder, name] = [path.posix.dirname(FILE), path.posix.basename(FILE)];
  try {
    const there = (await api('GET', `repos/${repo}/contents/${folder}?ref=${encodeURIComponent(ref)}`)).find((f) => f.name === name);
    if (save) save();
    // The project holds none any more: its next session takes the newest from se-flow.
    return !there || there.sha !== mine;
  } catch (e) { return e.status === 404; }
}

// What a job says, which takes the tool from se-flow, where the project still holds another one for its sessions, or ''. It names both builds.
function differ(root, running) {
  const [jobs, sessions] = [read(running), read(path.join(root, FILE))];
  if (!about(jobs) || !about(sessions) || jobs === sessions) return '';
  const of = (text) => { const a = about(text); return a.build ? `build ${a.build}` : `version ${a.version}, with no build named`; };
  const is = { newer: 'a newer', older: 'an older', other: 'another' }[compare(about(jobs), about(sessions))];
  return `The jobs of the workflows run ${is} flow.html (${of(jobs)}) than the sessions, which run ${FILE} of the project (${of(sessions)}); remedy: node flow.html setup --write, commit what it writes, and git rm ${FILE}: then both take the tool from se-flow.`;
}

// Whether git leaves the file out of the project's commits (a .gitignore that names flow.html).
const ignored = (root, file = FILE) => spawnSync('git', ['-C', root, 'check-ignore', '-q', '--no-index', file]).status === 0;

// setup's step: { status, says }.
function look({ root, dev }) {
  const says = [`No project needs the tool in Git: a session pulls it from ${dev} once, when its server starts, and a job when it begins.`];
  if (!fs.existsSync(path.join(root, FILE))) return { status: 'ok', says };
  return { status: 'todo', says: [...says, `${FILE} can go: once .mcp.json and the workflows are as setup writes them, nothing runs it. Remedy: git rm ${FILE}, in the same pull request. Until then all goes on with it.`] };
}

// A text for a person or an agent names the file as it was run: `node flow.html` stands for that everywhere in the code.
function asRun(text, file = process.argv[1], cwd = process.cwd()) {
  if (!file || !file.endsWith('.html')) return text;
  const near = path.relative(cwd, file);
  const at = near.startsWith('..') ? path.resolve(cwd, file) : near;
  const quoted = (x) => (/\s/.test(x) ? `"${x}"` : x);
  // From outside a project only FLOW_PROJECT says which one is meant, so the next command needs it too.
  const { FLOW_PROJECT: of, GITHUB_ACTIONS: job } = process.env;
  const out = of && job !== 'true' && path.relative(of, cwd).startsWith('..') && path.resolve(cwd, file) !== path.resolve(of, FILE);
  return String(text).split('node flow.html').join(`${out ? `FLOW_PROJECT=${quoted(path.resolve(of))} ` : ''}node ${quoted(at)}`);
}

module.exports = { about, differ, running, isOld, compare, look, ignored, asRun };
