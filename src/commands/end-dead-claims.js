// `end-dead-claims` (SPEC R3.f): one look at the claims. Each claim of a run that GitHub says has ended ends, and its card
// goes back to its queue; a claim the tool cannot judge (a session's) stays, and the answer names it. The runner's
// workflows make the same look with `run --stage watchdog`.
const args = require('../node/cli-args.js');
const { repoOf } = require('../node/github-write.js');
const { real } = require('../node/runner/deps.js');

module.exports = {
  name: 'end-dead-claims',
  tool: { writes: 'on each card whose claim it ends, a comment that says so, and its labels', input: {}, args: () => [] },
  async run(argv, deps = real()) {
    const o = args.parse(argv, ['repo', 'json', 'dry-run'], ['json', 'dry-run']);
    const repo = repoOf(o.repo).full;
    const claims = await deps.watchdog(repo, { dryRun: !!o['dry-run'] });
    console.log(o.json ? JSON.stringify({ repo, claims, dry: !!o['dry-run'] }, null, 2) : claims.length ? claims.join('\n') : 'No card is claimed.');
    return 0;
  },
};
