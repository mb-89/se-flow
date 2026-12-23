// The runner's git (SPEC R4.b, R7.h). A design needs no branch. A build works on `work/<id>`: the branch the claim made
// (card A3), with the base merged in (`prepare`). The agent commits; its commits leave its checkout as one bundle
// (`pack`). The hand-in reads the bundle as data (`take`): into a bare repository of its own, with no hook, no setting and no
// file of the agent's checkout, and never checked out. It pushes from there.
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const { again } = require('../door.js');

const BOT = 'github-actions[bot]';
const BOT_EMAIL = '41898282+github-actions[bot]@users.noreply.github.com';

function git(args, { cwd, env, input, whole = false } = {}) {
  const r = cp.spawnSync('git', args, { cwd, env: env || process.env, input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const long = r.error && r.error.code === 'ENOBUFS';
  if (r.error && !long) throw Object.assign(new Error(`git did not start (${r.error.message}); expected git on this machine; remedy: install it`), { fault: 'platform' });
  if (long || r.status !== 0) throw Object.assign(new Error(`git ${args.slice(0, 3).join(' ')}: ${long ? 'its answer is over 64 MB' : (r.stderr || r.stdout || '').trim()}`), { status: r.status, out: r.stdout });
  // `whole`: its last lines may be empty ones that count.
  return whole ? r.stdout : r.stdout.trim();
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

// The branch with the base merged in, before any work of the agent: { tree, open }. `open`: a conflict, so the tree holds
// its marks and the rest is the agent's to resolve.
function mergeOf(clean, start, base) {
  try { return { tree: git(['merge-tree', '--write-tree', start, base], { cwd: clean }), open: false }; } catch (e) {
    if (e.fault) throw e;
    return { tree: e.status === 1 ? e.out.split('\n')[0] : start, open: true };
  }
}

// Whether a link in the folder `depth` levels down may lead out of the checkout. The system follows the links on its way,
// so a ".." after a name may lead anywhere.
function leavesBy(to, depth) {
  const parts = to.split('/').filter((p) => p && p !== '.');
  const ups = parts.concat('.').findIndex((p) => p !== '..');
  return to.startsWith('/') || ups > depth || parts.slice(ups).includes('..');
}

// What the agent changed that the runner does not push: a sentence for each. `from`: the tree the agent began with. A file
// as `base` has it is not the agent's.
function odd(clean, commit, from, base) {
  // Each changed file: { mode, blob, file }.
  const since = (tree) => {
    const parts = git(['diff-tree', '-r', '-z', '--no-renames', tree, commit], { cwd: clean }).split('\0');
    return parts.flatMap((p, i) => (i % 2 ? [{ mode: parts[i - 1].split(' ')[1], blob: parts[i - 1].split(' ')[3], file: p }] : []));
  };
  const own = new Set(since(base).map((x) => x.file));
  const out = [];
  for (const { mode, blob, file } of since(from).filter((x) => own.has(x.file))) {
    if (WORKFLOW.test(file)) out.push(`${plain(file)} is a workflow, and GitHub takes none from a run`);
    else if (mode === '120000' && leavesBy(git(['cat-file', 'blob', blob], { cwd: clean }), file.split('/').length - 1)) out.push(`${plain(file)} is a link out of the checkout`);
  }
  return out;
}

// The newest commit of the base branch in `commit`, or '' where that one does not hold the base of the claim. The base may
// have moved on since, and the worker merges what it finds. `tree` knows the base branch as GitHub has it.
function baseIn(tree, clean, commit, { base, baseCommit }) {
  const holds = (x) => { try { git(['merge-base', '--is-ancestor', baseCommit, x], { cwd: clean }); return true; } catch (e) { return false; } };
  if (!holds(commit)) return '';
  try {
    const newest = git(['merge-base', commit, git(['rev-parse', '-q', '--verify', `refs/remotes/origin/${base}`], { cwd: tree })], { cwd: clean });
    return holds(newest) ? newest : baseCommit;
  } catch (e) { return baseCommit; }
}

// GitHub closes each issue that a commit message names after one of these words, once the commit is on the default branch.
const CLOSES = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\b:?\s+(\S*(?:#|GH-|\/issues\/)\d+)/gi;

// The agent's commits, or one commit with their work where a message of them would close another card: a closed card is
// done for the flow, and frees the cards that wait on it.
function harmless(clean, commit, { number, start }, held) {
  const said = git(['log', '--format=%B', commit, '--not', start, ...(held ? [held] : [])], { cwd: clean });
  if ([...said.matchAll(CLOSES)].every((m) => m[1] === `#${number}`)) return commit;
  const message = `The work of #${number} as one commit: its messages would close other issues\n\n${said.replace(/#|GH-|\/issues\//gi, ' ').slice(0, 5000)}`;
  return git(['-c', `user.name=${BOT}`, '-c', `user.email=${BOT_EMAIL}`, 'commit-tree', `${commit}^{tree}`, '-p', start, ...(held ? ['-p', held] : []), '-m', message], { cwd: clean });
}

// The agent's commits from their bundle: { clean, commit, committed, held, wrong }. `clean`: the repository to push from.
// `committed`: whether they hold more than the branch with the base merged in. `held`: whether they hold the base.
// `wrong`: why nothing is pushed, or ''.
function take(tree, file, claim) {
  const { start } = claim;
  const clean = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-clean-'));
  git(['init', '-q', '--bare', clean]);
  fs.writeFileSync(path.join(clean, 'objects', 'info', 'alternates'), `${path.resolve(tree, git(['rev-parse', '--git-path', 'objects'], { cwd: tree }))}\n`);
  const none = { clean, commit: start, committed: false, held: !!baseIn(tree, clean, start, claim), wrong: '' };
  const is = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!is) return none;
  const refused = (why) => ({ ...none, committed: true, wrong: `the runner does not push the agent's commits: ${why}; expected at most ${MOST_MB} MB, and changes to the project's own files` });
  if (!is.isFile() || is.size > MOST_MB * 1024 * 1024) return refused(`their bundle has ${Math.ceil(is.size / 1024 / 1024)} MB`);
  try {
    git(['-c', 'fetch.fsckObjects=true', 'fetch', '-q', '--no-tags', file, 'HEAD'], { cwd: clean });
    const commit = git(['rev-parse', 'FETCH_HEAD^{commit}'], { cwd: clean });
    // git itself refuses a path that no checkout may hold.
    git(['-c', 'core.protectHFS=true', '-c', 'core.protectNTFS=true', 'read-tree', commit], { cwd: clean });
    const held = baseIn(tree, clean, commit, claim);
    const from = held ? mergeOf(clean, start, held) : { tree: start, open: true };
    const bad = odd(clean, commit, from.tree, held || claim.baseCommit);
    if (bad.length) return refused(bad.slice(0, 5).join('; '));
    return { ...none, commit: harmless(clean, commit, claim, held), held: !!held, committed: from.open || git(['rev-parse', `${commit}^{tree}`], { cwd: clean }) !== from.tree };
  } catch (e) {
    if (e.fault) throw e;
    return refused(`git cannot read them (${plain(e.message)})`);
  }
}

// What `take` made goes: its folder is of no use after the push.
const drop = (work) => { if (work.clean) fs.rmSync(work.clean, { recursive: true, force: true }); };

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

module.exports = { BOT, BOT_EMAIL, withToken, git, tip, prepare, pack, take, drop, push, keepOut };
