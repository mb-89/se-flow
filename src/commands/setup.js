// `setup` (SPEC R9.d): puts the runner into a project and walks the person through each step
// (src/node/runner/setup.js). Without --write it writes nothing and says what it would write.
const path = require('path');
const { parseArgs } = require('util');
const { spawnSync } = require('child_process');
const setup = require('../node/runner/setup.js');
const rest = require('../node/runner/rest.js');
const { repoOf } = require('../node/github-write.js');
const { here } = require('../node/local/here.js');
const { byPerson } = require('../node/local/person.js');
const { instructions } = require('../node/local/instructions.js');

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
        json: { type: 'boolean', default: false },
      },
    });
    if (v['sign-in'] !== undefined && !['yes', 'no'].includes(v['sign-in'])) throw new Error(`--sign-in is "${v['sign-in']}"; expected yes or no; remedy: say whether the project has a Claude sign-in for its runs, or leave it out`);
    // Asked for the folder itself: the project may be a part of a bigger repository.
    const alone = here(path.resolve(v.root || process.cwd()));
    if (alone) {
      byPerson('what a project tells its agents is the person\'s to say');
      const s = instructions(alone.root, process.argv[1], v.write);
      if (v.json) { console.log(JSON.stringify({ root: alone.root, repo: alone.repo.full, write: v.write, steps: [s] }, null, 2)); return 0; }
      const says = { there: `${s.file} is there already and stays as it is. For an agent to find the flow, it says something like this:`, 'to write': `setup --write writes ${s.file} with this text, and nothing else:`, written: `Written: ${s.file}, with this text. Commit it, so that each branch has it.` }[s.status];
      console.log(`Setup of se-flow in ${alone.root}, a project with no GitHub issues (connection: none).\n\n${says}\n\n${s.text}\nThen start the program of your page: node flow.html local --check "<the command that tests the project>"`);
      return 0;
    }
    const root = path.resolve(v.root || gitOut(['rev-parse', '--show-toplevel'], process.cwd()) || process.cwd());
    let repo = '';
    try { repo = repoOf(v.repo, process.env, root).full; } catch (e) { if (v.repo) throw e; }
    const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '';
    const gh = repo && token ? rest.door(repo, token) : null;
    const steps = await setup.walk({ root, repo, gh, write: v.write, signedIn: v['sign-in'] === undefined ? null : v['sign-in'] === 'yes' });
    if (v.json) console.log(JSON.stringify({ root, repo, write: v.write, steps }, null, 2));
    else {
      console.log(`Setup of se-flow in ${root} (${repo || 'no GitHub repository found'}).${v.write ? '' : ' Nothing is written: setup --write writes what it names.'}\n`);
      console.log(setup.text(steps));
    }
    return 0;
  },
};
