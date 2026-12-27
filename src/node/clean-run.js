// Runs a command of the project on one commit, in a clean checkout of its own in the temp folder (SPEC R5.o). It has no remote and none of
// GitHub's tokens; the rest of the environment is that of the session. The command gets three variables: FLOW_BASE and FLOW_COMMIT, the commits of the
// base and of the join, for it may choose its tests by what changed; and FLOW_RESULT, the file outside the checkout into which it writes its counts.
//   cleanRun(git, commit, command, { base, from, folder })  { code, out, result, seconds, minutes, late, none }: `git` is src/node/repository.js, `from` the
//                                                           commit of the base, `folder` the project's place in the repository
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { git } = require('./runner/git.js');
const { agentEnv } = require('./runner/agent.js');
const { ended } = require('./red.js');

const MOST_MIN = 120;

async function cleanRun(repo, commit, command, { base, from, folder = '', minutes = MOST_MIN }) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-tested-')));
  const dir = path.join(top, 'tree'), result = path.join(top, 'result.json');
  fs.mkdirSync(dir);
  const env = agentEnv();
  for (const k of Object.keys(env)) if (/^GIT_|^NODE_TEST_CONTEXT$|^FLOW_/.test(k)) delete env[k];
  const run = (...args) => git(['-c', 'core.hooksPath=/dev/null', ...args], { cwd: dir, env });
  try {
    run('init', '-q');
    // No branch has the commit yet, so it comes by the objects of the checkout.
    fs.writeFileSync(path.join(dir, '.git', 'objects', 'info', 'alternates'), `${repo.run(['rev-parse', '--path-format=absolute', '--git-path', 'objects'])}\n`);
    run('update-ref', `refs/remotes/origin/${base}`, from);
    run('checkout', '-q', '--detach', commit);
    const began = Date.now();
    const shell = process.platform === 'win32' ? ['cmd', ['/d', '/s', '/c', command]] : ['sh', ['-c', command]];
    const r = await ended([...shell, path.join(dir, folder)], { env: { ...env, FLOW_BASE: from, FLOW_COMMIT: commit, FLOW_RESULT: result }, ms: minutes * 60000 });
    let said = '';
    try { said = fs.readFileSync(result, 'utf8'); } catch (e) { /* it wrote none */ }
    return { ...r, result: said, minutes, seconds: Math.round((Date.now() - began) / 1000) };
  } finally {
    fs.rmSync(top, { recursive: true, force: true, maxRetries: 3 });
  }
}

module.exports = { cleanRun };
