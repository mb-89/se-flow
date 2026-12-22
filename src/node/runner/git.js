// The runner's git (SPEC R4.b, R7.h). A design needs no branch. A build works on `work/<id>`: the branch the claim made
// (card A3), with the base merged in (`prepare`). The agent commits; its commits leave its checkout as one bundle
// (`pack`). The hand-in reads the bundle as data (`take`): into a bare repository of its own, with no hook, no setting and no
// file of the agent's checkout, and never checked out. It pushes from there.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { again } = require('../door.js');

const BOT = 'github-actions[bot]';
const BOT_EMAIL = '41898282+github-actions[bot]@users.noreply.github.com';

function git(args, { cwd, env } = {}) {
  const r = spawnSync('git', args, { cwd, env: env || process.env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw Object.assign(new Error(`git did not start (${r.error.message}); expected git on this machine; remedy: install it`), { fault: 'platform' });
  if (r.status !== 0) throw new Error(`git ${args.slice(0, 3).join(' ')}: ${(r.stderr || r.stdout || '').trim()}`);
  return r.stdout.trim();
}

// The work folder is inside the checkout, so the agent may write there; git is told to leave it out.
function keepOut(tree, work) {
  const inside = path.relative(path.resolve(tree), path.resolve(work));
  if (inside.startsWith('..') || path.isAbsolute(inside)) return;
  const exclude = path.resolve(tree, git(['rev-parse', '--git-path', 'info/exclude'], { cwd: tree }));
  fs.mkdirSync(path.dirname(exclude), { recursive: true });
  fs.appendFileSync(exclude, `/${inside.split(path.sep).join('/')}/\n`);
}

// The environment of one git command that talks to GitHub with the token; the checkout keeps no credentials.
function withToken(token) {
  if (!token) return process.env;
  const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
  return { ...process.env, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader', GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${basic}` };
}

// Where the card's branch stands on GitHub, or '' where there is none; its commits come into the checkout.
function tip(tree, branch, token = '') {
  const env = withToken(token);
  if (!git(['ls-remote', '--heads', 'origin', `refs/heads/${branch}`], { cwd: tree, env })) return '';
  git(['fetch', '-q', 'origin', `refs/heads/${branch}`], { cwd: tree, env });
  return git(['rev-parse', 'FETCH_HEAD'], { cwd: tree });
}

// Puts the checkout on the card's branch: its start, with the base merged in. A conflict stays open for the agent to
// resolve. It asks GitHub nothing: the checkout has every branch.
function prepare(tree, { branch, start, baseCommit }) {
  git(['config', 'user.name', BOT], { cwd: tree });
  git(['config', 'user.email', BOT_EMAIL], { cwd: tree });
  git(['checkout', '-q', '-B', branch, start], { cwd: tree });
  try { git(['merge', '-q', '--no-edit', '-m', `Merge the base into ${branch}`, baseCommit], { cwd: tree }); } catch (e) { /* the agent's to resolve */ }
}

// The agent's commits as one file. No file where there is none.
function pack(tree, file, { start, baseCommit }) {
  fs.rmSync(file, { force: true });
  try { git(['bundle', 'create', '-q', file, 'HEAD', '--not', start, baseCommit], { cwd: tree }); } catch (e) {
    if (!/empty bundle/.test(e.message)) throw e;
  }
}

// The most a bundle may hold. GitHub refuses a single file of more than 100 MB.
const MOST_MB = 50;
const WORKFLOW = /^\.github\/workflows\//i;

// A name or a message of the agent's making, as it may stand in a comment and in a log.
const plain = (x) => x.replace(/[^\w./:'() -]+/g, '?').slice(0, 300);

// What the agent changed that the runner does not push: a sentence for each. A file that came with the base is not the agent's.
function odd(clean, commit, { start, baseCommit }) {
  // Each changed file: { mode, blob, file }.
  const since = (from) => {
    const parts = git(['diff-tree', '-r', '-z', '--no-renames', from, commit], { cwd: clean }).split('\0');
    return parts.flatMap((p, i) => (i % 2 ? [{ mode: parts[i - 1].split(' ')[1], blob: parts[i - 1].split(' ')[3], file: p }] : []));
  };
  const base = new Set(since(baseCommit).map((x) => x.file));
  const out = [];
  for (const { mode, blob, file } of since(start).filter((x) => base.has(x.file))) {
    if (file.split('/').some((s) => ['', '.', '..', '.git'].includes(s.toLowerCase()))) out.push(`${plain(file)} is no path of a checkout`);
    else if (WORKFLOW.test(file)) out.push(`${plain(file)} is a workflow, and GitHub takes none from a run`);
    else if (mode === '120000') {
      const to = git(['cat-file', 'blob', blob], { cwd: clean });
      if (path.posix.isAbsolute(to) || path.posix.join(path.posix.dirname(file), to).startsWith('..')) out.push(`${plain(file)} is a link out of the checkout`);
    }
  }
  return out;
}

// The agent's commits from their bundle: { clean, commit, committed, wrong }. `clean`: the repository to push from.
// `committed`: whether they hold more than the branch with the base merged in. `wrong`: why nothing is pushed, or ''.
function take(tree, file, { start, baseCommit }) {
  const clean = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-clean-'));
  git(['init', '-q', '--bare', clean]);
  fs.writeFileSync(path.join(clean, 'objects', 'info', 'alternates'), `${path.resolve(tree, git(['rev-parse', '--git-path', 'objects'], { cwd: tree }))}\n`);
  const none = { clean, commit: start, committed: false, wrong: '' };
  const is = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!is) return none;
  const refused = (why) => ({ ...none, committed: true, wrong: `the runner does not push the agent's commits: ${why}; expected at most ${MOST_MB} MB, and changes to the project's own files` });
  if (!is.isFile() || is.size > MOST_MB * 1024 * 1024) return refused(`their bundle has ${Math.ceil(is.size / 1024 / 1024)} MB`);
  try { git(['-c', 'fetch.fsckObjects=true', 'fetch', '-q', '--no-tags', file, 'HEAD'], { cwd: clean }); } catch (e) {
    if (e.fault) throw e;
    return refused(`git cannot read them (${plain(e.message)})`);
  }
  const commit = git(['rev-parse', 'FETCH_HEAD'], { cwd: clean });
  let merged = '';
  try { merged = git(['merge-tree', '--write-tree', start, baseCommit], { cwd: clean }); } catch (e) { /* a conflict: the agent resolved it */ }
  const bad = odd(clean, commit, { start, baseCommit });
  return { ...(bad.length ? refused(bad.slice(0, 5).join('; ')) : { ...none, committed: git(['rev-parse', `${commit}^{tree}`], { cwd: clean }) !== merged }), commit };
}

// Whether the commit holds the base commit the run started from.
function holdsBase(clean, commit, baseCommit) {
  try { git(['merge-base', '--is-ancestor', baseCommit, commit], { cwd: clean }); return true; } catch (e) { return false; }
}

// Pushes the commit to the branch. A push is safe to repeat. GitHub's "rejected" judges the commits; any other failure is
// the platform's (door.js).
async function push(clean, commit, branch, repo, token, remote, wait) {
  const target = remote || `https://github.com/${repo}.git`;
  await again(async () => {
    try {
      git(['-c', 'core.hooksPath=/dev/null', 'push', '-q', target, `${commit}:refs/heads/${branch}`], { cwd: clean, env: remote ? process.env : withToken(token) });
    } catch (e) {
      throw /rejected/.test(e.message) ? e : Object.assign(e, { fault: 'platform', passing: true });
    }
  }, { wait });
}

module.exports = { git, tip, prepare, pack, take, push, holdsBase, keepOut };
