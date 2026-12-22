// A cloud session may not write a commit or a branch through GitHub's API: its proxy answers 403 and names the way that is
// open, a commit and `git push`. So there this door makes the three git writes of an act (src/acts.js, the claim of a build)
// with git in the project's checkout, where `ours()` says that it is one of the act's repository. Every other call goes on to `request`. No hook of the project runs, and no push is
// forced: a branch that moved in the meantime refuses, as the API does.
'use strict';
const { git } = require('./runner/git.js');

const inCloudSession = (env) => !!env.CLAUDE_CODE_REMOTE_SESSION_ID && env.GITHUB_ACTIONS !== 'true';

function pushDoor(request, dir, ours) {
  const run = (...args) => git(args, { cwd: dir });
  const known = (key) => { try { return run('config', key); } catch (e) { return ''; } };
  const who = () => (known('user.email') && known('user.name') ? [] : ['-c', 'user.name=se-flow', '-c', 'user.email=se-flow@users.noreply.github.com']);
  const commit = ({ message, tree, parents }) => {
    for (const p of parents) {
      try { run('cat-file', '-e', `${p}^{tree}`); } catch (e) { run('fetch', '-q', 'origin', p); }
    }
    return { sha: run(...who(), 'commit-tree', tree, ...parents.flatMap((p) => ['-p', p]), '-m', message) };
  };
  const push = (sha, ref) => { run('-c', 'core.hooksPath=/dev/null', 'push', '-q', 'origin', `${sha}:${ref}`); return { ref, object: { sha } }; };
  return async (method, path, body) => {
    if (method === 'GET' || !path.startsWith('git/') || !ours()) return request(method, path, body);
    if (method === 'POST' && path === 'git/commits') return commit(body);
    if (method === 'POST' && path === 'git/refs') return push(body.sha, body.ref);
    if (method === 'PATCH' && path.startsWith('git/refs/')) return push(body.sha, path.slice(4));
    return request(method, path, body);
  };
}

module.exports = { inCloudSession, pushDoor };
