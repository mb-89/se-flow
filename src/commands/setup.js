// `setup` (SPEC R9.d): puts the runner into a project and walks the person through each step
// (src/node/runner/setup.js). Without --write it writes nothing and says what it would write.
const path = require('path');
const { parseArgs } = require('util');
const { spawnSync } = require('child_process');
const setup = require('../node/runner/setup.js');
const rest = require('../node/runner/rest.js');
const { repoOf } = require('../node/github-write.js');

function gitOut(args, cwd) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : '';
}

module.exports = {
  name: 'setup',
  async run(args) {
    const { values: v } = parseArgs({
      args,
      options: {
        root: { type: 'string' },
        repo: { type: 'string' },
        write: { type: 'boolean', default: false },
        'sign-in': { type: 'string' },
        pin: { type: 'string' },
        json: { type: 'boolean', default: false },
      },
    });
    if (v['sign-in'] !== undefined && !['yes', 'no'].includes(v['sign-in'])) throw new Error(`--sign-in is "${v['sign-in']}"; expected yes or no; remedy: say whether the project has a Claude sign-in for its runs, or leave it out`);
    const root = path.resolve(v.root || gitOut(['rev-parse', '--show-toplevel'], process.cwd()) || process.cwd());
    let repo = '';
    try { repo = repoOf(v.repo, process.env, root).full; } catch (e) { if (v.repo) throw e; }
    const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '';
    const gh = repo && token ? rest.door(repo, token) : null;
    const tool = path.resolve(process.argv[1] || '');
    const steps = await setup.walk({ root, repo, gh, write: v.write, pin: v.pin, signedIn: v['sign-in'] === undefined ? null : v['sign-in'] === 'yes', tool: tool.endsWith('.html') ? tool : null });
    if (v.json) console.log(JSON.stringify({ root, repo, write: v.write, steps }, null, 2));
    else {
      console.log(`Setup of se-flow in ${root} (${repo || 'no GitHub repository found'}).${v.write ? '' : ' Nothing is written: setup --write writes what it names.'}\n`);
      console.log(setup.text(steps));
    }
    return 0;
  },
};
