// `claim <card>`: a worker session claims its card once it runs (SPEC R6.g): A3's act pull,
// as the runner's claim makes it. The card's state moves to design or build; a build gets its branch work/<id>. The
// integrator never claims for a worker; a worker that loses its claim ends.
const act = require('../node/act.js');
const { CARD } = require('../node/cli-args.js');
const project = require('../node/project.js');
const { write } = require('../node/sent-back.js');

// The no of the person to a step goes into Git before the claim; where it cannot, nothing is claimed.
const noFirst = (base) => async (repo, card) => {
  const words = [];
  const { held } = await write(repo, [card], { base, say: (l) => words.push(l) });
  if (held.size) throw new Error(words.join('\n'));
};

module.exports = {
  name: 'claim',
  tool: { // The answer has all that the worker reads: the text, the comments, the chapters to deliver.
    writes: 'the claim of this session on the card (a comment and its labels), and for a build the branch work/<id>; a provisional build starts from the shared branch provisional_branch, which the claim makes or brings up to date with the base', input: { card: CARD }, needs: ['card'], args: (i, role) => [i.card, '--as', 'agent', ...(role === 'dispatcher' ? ['--with-you'] : [])] },
  async run(args) {
    const a = act.parse(args, { as: 'role', repo: 'owner/name', base: 'branch', 'dry-run': true, json: true, 'with-you': true });
    const n = act.numberOf(a._[0]);
    const { values } = project.effective();
    const out = await act.run(n, 'pull', { role: act.roleOf(a), by: 'a worker session', sayNo: noFirst(a.base || values.runner_base), base: a.base || values.runner_base, provisional: values.provisional, provisional_branch: values.provisional_branch, ...(a['with-you'] ? { only: values } : {}), dry: a['dry-run'], give: require('./pull.js').chapters }, { repoName: a.repo });
    act.report(out, a.json, 'Claimed');
    if (!a.json && !a['dry-run']) console.log(`Its text, its comments and the chapters to deliver: node flow.html pull --as agent --card ${out.number}`);
    return 0;
  },
};
