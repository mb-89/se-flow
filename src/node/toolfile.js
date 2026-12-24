// The tool file in a project (SPEC R9.d): the sessions of a project, the integrator and its workers, run flow.html from
// the project's checkout at PATH, so no start of a session downloads it. `setup --write` puts it there; `setup` says
// when it is older than the file that runs. The jobs of the workflows take the same file, from the default branch (workflows.js).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { FILE, RECORD } = require('../manifest.js');
const { pinIn } = require('./pin.js');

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
let blob = null, sha256 = '';
function running(root, file = process.argv[1]) {
  if (blob !== null) return blob;
  try {
    const at = path.join(root, FILE);
    const text = fs.realpathSync(at) === fs.realpathSync(file) ? fs.readFileSync(at) : null;
    sha256 = text ? crypto.createHash('sha256').update(text).digest('hex') : '';
    blob = text ? crypto.createHash('sha1').update(`blob ${text.length}\0`).update(text).digest('hex') : '';
  } catch (e) { blob = ''; }
  return blob;
}

// Whether the branch `ref` holds another tool than the one that runs (SPEC R6.e). A session takes the tool with its checkout, so
// one that differs came to the branch after it. One small question, the list of the folder, through the saved copy, so its ETag
// makes an unchanged answer free. Without an answer nothing is said.
async function isOld({ api, save }, repo, ref, root) {
  const mine = running(root);
  if (!mine || !api) return false;
  const [folder, name] = [path.posix.dirname(FILE), path.posix.basename(FILE)];
  try {
    const at = (x) => `repos/${repo}/contents/${x}?ref=${encodeURIComponent(ref)}`;
    const all = await api('GET', at(folder)), there = all.find((f) => f.name === name);
    // Where the project names the tool, the branch says which.
    const pin = !there && all.some((f) => f.name === path.posix.basename(RECORD)) && pinIn(JSON.parse(Buffer.from((await api('GET', at(RECORD))).content, 'base64').toString()));
    if (save) save();
    return there ? there.sha !== mine : !!pin && pin.sha256 !== sha256;
  } catch (e) { return false; }
}

// What a job of an older workflow file, which downloads its tool, says where that is not the one that the sessions of the project run, or ''. It names both builds.
function differ(root, running) {
  const [jobs, sessions] = [read(running), read(path.join(root, FILE))];
  if (!about(jobs) || !about(sessions) || jobs === sessions) return '';
  const of = (text) => { const a = about(text); return a.build ? `build ${a.build}` : `version ${a.version}, with no build named`; };
  const is = { newer: 'a newer', older: 'an older', other: 'another' }[compare(about(jobs), about(sessions))];
  return `The jobs of the workflows run ${is} flow.html (${of(jobs)}) than the sessions, which run ${FILE} of the project (${of(sessions)}); remedy: node flow.html setup --write, and commit the workflows it writes: they take the project's own file.`;
}

// Whether git leaves the file out of the project's commits (a .gitignore that names flow.html).
const ignored = (root, file = FILE) => spawnSync('git', ['-C', root, 'check-ignore', '-q', '--no-index', file]).status === 0;

// setup's step: { status, says }. `running`: the path of the flow.html that runs, or null (from the sources).
function look({ root, running, write = false, dev }) {
  const at = path.join(root, FILE);
  const mine = read(running);
  const theirs = read(at);
  const [me, there] = [about(mine), about(theirs)];
  const out = { status: 'ok', says: [] };
  const exists = fs.existsSync(at);
  const how = `The sessions run it as node ${FILE} <command>, so none downloads the tool.`;
  if (!me) {
    out.status = 'unknown';
    out.says.push(`Setup runs from the sources, so it has no file to put at ${FILE}. Remedy: run setup from flow.html.`);
    return out;
  }
  const is = theirs === mine ? 'same' : there ? compare(there, me) : exists ? 'broken' : 'missing';
  if (is === 'same') {
    out.says.push(`${FILE}: ${name(me)}, the same as the one that runs. ${how}`);
    if (running && fs.realpathSync(running) === fs.realpathSync(at)) out.says.push(`It is the one that runs, so setup cannot say whether there is a newer one. To look: take ${dev} into a folder outside the project, and run its setup here.`);
  } else if (is === 'newer') {
    out.status = 'todo';
    out.says.push(`${FILE} is ${name(there)}: newer than the one that runs (${name(me)}), so setup leaves it. Remedy: run setup with node ${FILE} setup.`);
  } else {
    const cause = { missing: `${FILE} is missing`, broken: `${FILE} is no flow.html`, older: `${FILE} is ${name(there || me)}: older than the one that runs (${name(me)})`, other: `${FILE} is another build of ${name(there || me)} than the one that runs` }[is];
    if (write) {
      fs.mkdirSync(path.dirname(at), { recursive: true });
      fs.copyFileSync(running, at);
      out.status = 'wrote';
      out.says.push(`${cause}: written, ${name(me)}. Commit it. ${how}`);
    } else {
      out.status = 'todo';
      out.says.push(`${cause}; setup --write puts this one there. ${how}`);
    }
  }
  if (ignored(root)) {
    out.status = 'todo';
    out.says.push(`Git leaves ${FILE} out (.gitignore), so no session gets it. Remedy: add the line !${FILE} to .gitignore.`);
  }
  return out;
}

// A text for a person or an agent names the file as it was run: `node flow.html` stands for that everywhere in the code.
function asRun(text, file = process.argv[1], cwd = process.cwd()) {
  if (!file || !file.endsWith('.html')) return text;
  const near = path.relative(cwd, file);
  const at = near.startsWith('..') ? path.resolve(cwd, file) : near;
  return String(text).split('node flow.html').join(`node ${/\s/.test(at) ? `"${at}"` : at}`);
}

module.exports = { about, differ, running, isOld, about, compare, look, ignored, asRun };
