// The runner's git (SPEC R4.b; SE's card_runner.py prepare_tree and push). A design needs no branch. A build works
// on `work/<id>`: the branch card A3's claim made where it exists, else a new one from the checkout's commit. The
// agent commits; the runner pushes through a clean repository, so nothing the agent left in its checkout (a hook,
// a rewritten remote) runs with the token.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { again } = require('../door.js');

const BOT = 'github-actions[bot]';
const BOT_EMAIL = '41898282+github-actions[bot]@users.noreply.github.com';

function git(args, { cwd, env } = {}) {
  const r = spawnSync('git', args, { cwd, env: env || process.env, encoding: 'utf8' });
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

// Puts the checkout on the card's branch and answers the start commit: the branch the claim made where it exists
// (card A3 makes it for a build), else a new one. An older branch gets the base merged in first; a conflict stays
// open for the agent to resolve.
function prepare(tree, branch, token = '') {
  git(['config', 'user.name', BOT], { cwd: tree });
  git(['config', 'user.email', BOT_EMAIL], { cwd: tree });
  const env = withToken(token);
  const remote = git(['ls-remote', '--heads', 'origin', branch], { cwd: tree, env });
  if (remote) {
    const base = git(['rev-parse', 'HEAD'], { cwd: tree });
    git(['fetch', '-q', 'origin', branch], { cwd: tree, env });
    git(['checkout', '-q', '-B', branch, 'FETCH_HEAD'], { cwd: tree });
    try { git(['merge', '-q', '--no-edit', '-m', `Merge the base into ${branch}`, base], { cwd: tree }); } catch (e) { /* the agent's to resolve */ }
  } else {
    git(['checkout', '-q', '-B', branch], { cwd: tree });
  }
  return git(['rev-parse', 'HEAD'], { cwd: tree });
}

// Whether the branch holds the base commit the run started from.
function holdsBase(tree, baseCommit) {
  if (!baseCommit) return true;
  try { git(['merge-base', '--is-ancestor', baseCommit, 'HEAD'], { cwd: tree }); return true; } catch (e) { return false; }
}

// Pushes the checkout's HEAD to the branch through a clean repository; answers the commit. A push is safe to repeat.
// GitHub's "rejected" judges the commits; any other failure is the platform's (door.js).
async function push(tree, clean, branch, repo, token, remote, wait) {
  git(['init', '-q', clean]);
  git(['fetch', '-q', path.resolve(tree), 'HEAD'], { cwd: clean });
  const commit = git(['rev-parse', 'FETCH_HEAD'], { cwd: clean });
  const target = remote || `https://github.com/${repo}.git`;
  await again(async () => {
    try {
      git(['-c', 'core.hooksPath=/dev/null', 'push', '-q', target, `${commit}:refs/heads/${branch}`], { cwd: clean, env: remote ? process.env : withToken(token) });
    } catch (e) {
      throw /rejected/.test(e.message) ? e : Object.assign(e, { fault: 'platform', passing: true });
    }
  }, { wait });
  return commit;
}

module.exports = { git, prepare, push, holdsBase, keepOut };
