// `claim <card>`: a worker session claims its card once it runs (PLAN.md "How the work runs", point 4): A3's act pull,
// as the runner's claim makes it. The card's state moves to design or build; a build gets its branch work/<id>. The
// integrator never claims for a worker; a worker that loses its claim ends.
const act = require('../node/act.js');
const { CARD } = require('../node/cli-args.js');
const project = require('../node/project.js');

module.exports = {
  name: 'claim',
  tool: { // The answer has all that the worker reads: the text, the comments, the chapters to deliver.
    writes: 'the claim of this session on the card (a comment and its labels), and for a build the branch work/<id>; a provisional build starts from the shared branch provisional_branch, which the claim makes or brings up to date with the base', input: { card: CARD }, needs: ['card'], args: (i) => [i.card, '--as', 'agent'] },
  async run(args) {
    const a = act.parse(args, { as: 'role', repo: 'owner/name', base: 'branch', 'dry-run': true, json: true });
    const n = act.numberOf(a._[0]);
    const { runner_base: base, provisional, provisional_branch: branch } = project.effective().values;
    const out = await act.run(n, 'pull', { role: act.roleOf(a), by: 'a worker session', base: a.base || base, provisional, provisional_branch: branch, dry: a['dry-run'], give: require('./pull.js').chapters }, { repoName: a.repo });
    return act.report(out, a.json, 'Claimed');
  },
};
