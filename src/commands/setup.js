// `setup` (SPEC R9.d): puts the runner into a project and walks the person through each step
// (src/node/runner/setup.js). Without --write it writes nothing and says what it would write.
const path = require('path');
const { parseArgs } = require('util');
const { spawnSync } = require('child_process');
const setup = require('../node/runner/setup.js');
const rest = require('../node/runner/rest.js');

function gitOut(args, cwd) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : '';
}

// owner/name from a GitHub remote address.
function repoOf(url) {
  const m = /github\.com[/:]([\w.-]+\/[\w.-]+?)(\.git)?$/.exec(url || '');
  return m ? m[1] : '';
}

module.exports = {
  name: 'setup',
  async run(args) {
    const { values: v } = parseArgs({
      args,
      options: {
        root: { type: 'string' },
        path: { type: 'string' },
        repo: { type: 'string' },
        write: { type: 'boolean', default: false },
        json: { type: 'boolean', default: false },
      },
    });
    const root = path.resolve(v.root || gitOut(['rev-parse', '--show-toplevel'], process.cwd()) || process.cwd());
    const flow = (v.path || path.relative(root, path.resolve(process.argv[1] || 'flow.html'))).split(path.sep).join('/');
    if (flow.startsWith('..')) throw new Error(`flow.html is at ${flow}, outside the project ${root}; expected it inside the project; remedy: copy it into the project, or pass --path`);
    const repo = v.repo || process.env.GITHUB_REPOSITORY || repoOf(gitOut(['remote', 'get-url', 'origin'], root));
    const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '';
    const gh = repo && token ? rest.door(repo, token) : null;
    const steps = await setup.walk({ root, flow, repo, gh, write: v.write });
    if (v.json) console.log(JSON.stringify({ root, flow, repo, write: v.write, steps }, null, 2));
    else {
      console.log(`Setup of se-flow in ${root} (${repo || 'no GitHub repository found'}), the file at ${flow}.${v.write ? '' : ' Nothing is written: setup --write writes what it names.'}\n`);
      console.log(setup.text(steps));
    }
    return 0;
  },
};
