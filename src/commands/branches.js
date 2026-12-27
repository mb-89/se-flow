// `branches` (SPEC R4.b): which branches may go and why, the start of their deletion, and the way back (src/node/branches.js).
const fs = require('fs');
const args = require('../node/cli-args.js');
const branches = require('../node/branches.js');
const project = require('../node/project.js');
const rest = require('../node/runner/rest.js');
const { need } = require('../node/token.js');
const { client, ofCheckout } = require('../node/github-write.js');
const { WORKFLOWS } = require('../parts.js');

const REAL = {
  ctx(given) {
    const { request, repo } = client({ repo: given });
    if (!ofCheckout(repo.full, process.env)) throw new Error(`git says what a branch holds, and this is no checkout of ${repo.full}; expected one; remedy: run the command in the checkout of the project`);
    return { tree: process.env.FLOW_PROJECT || '.', repo: repo.full, request, settings: project.effective().values };
  },
  gh: (repo) => rest.door(repo, need()),
};

async function start(ctx, gh, looked) {
  const { file, name } = WORKFLOWS.branches;
  const runs = [];
  for (const inputs of branches.inputs(looked.branches.filter((x) => x.goes).map((x) => `${x.branch}:${x.commit}`))) {
    try {
      const r = await gh.dispatch(file, looked.main, inputs);
      const id = r && (r.workflow_run_id || r.id);
      runs.push(`https://github.com/${ctx.repo}/actions/${id ? `runs/${id}` : `workflows/${file}`}`);
    } catch (e) {
      throw new Error(`${name} cannot start (${e.message})${runs.length ? `, and ${runs.join(' ')} started before it` : ''}; expected ${file} on ${looked.main}; remedy: ${e.status === 404 ? 'node flow.html setup --write writes it: commit it' : 'do what the cause names, and call it again'}`);
    }
  }
  return runs;
}

module.exports = {
  name: 'branches',
  tool: {
    writes: 'nothing on GitHub until delete is true: then it starts the workflow that deletes the branches; with back, the branch',
    input: {
      names: { type: 'string', description: 'The branches, with spaces between them. Without it: each branch whose work the base branch holds.' },
      delete: { type: 'boolean', description: 'Deletes what the look says would go. Look first, without it.' },
      back: { type: 'string', description: 'A deleted branch that comes back from its tag; alone, or with commit.' },
      commit: { type: 'string', description: 'With back, where the branch was kept more than once: the commit.' },
    },
    args: (i) => [...(i.names !== undefined ? ['--names', i.names] : []), ...(i.delete ? ['--delete'] : []), ...(i.back ? ['--back', i.back] : []), ...(i.commit ? ['--commit', i.commit] : [])],
  },
  async run(argv, deps = REAL) {
    const o = args.parse(argv, ['names', 'list', 'delete', 'back', 'commit', 'repo', 'json'], ['delete', 'json']);
    // A flag takes the number after it: here that is the name of a branch.
    const names = [...o._, ...['delete', 'json'].map((k) => o[k]).filter((x) => typeof x === 'string'), ...(o.names ? [o.names] : []), ...(o.list ? [fs.readFileSync(o.list, 'utf8')] : [])];
    if (o.back && (o.delete || names.length)) throw new Error('--back stands beside --delete or a list; expected --back with one branch, alone; remedy: call it twice');
    if (o.commit && !o.back) throw new Error('--commit stands without --back; expected both; remedy: branches --back <branch> --commit <commit>');
    if ((o.names !== undefined || o.list !== undefined) && !names.some((x) => x.trim())) throw new Error('the list of branches is empty; expected names, or no list for each branch whose work is in; remedy: name them');
    const ctx = deps.ctx(o.repo);
    if (o.back) {
      const r = await branches.back(ctx, o.back, o.commit);
      console.log(o.json ? JSON.stringify(r, null, 2) : `The branch ${r.branch} is back at ${r.commit}. Its tag ${r.tag} stays.`);
      return 0;
    }
    const looked = await branches.look(ctx, names);
    const goes = looked.branches.some((x) => x.goes);
    const runs = o.delete && goes ? await start(ctx, deps.gh(ctx.repo), looked) : [];
    if (o.json) { console.log(JSON.stringify({ repo: ctx.repo, base: looked.base, deletes: runs.length > 0, runs, branches: looked.branches }, null, 2)); return 0; }
    console.log([...branches.lines(looked), '', runs.length ? `${WORKFLOWS.branches.name} deletes them now, each only while it is at the commit that was seen: ${runs.join(' ')}. Its summary says what went; call branches again to see what is left.`
      : goes ? 'Nothing is deleted. The same with --delete deletes what would go.' : 'Nothing may go, so nothing is deleted.'].join('\n'));
    return 0;
  },
};
