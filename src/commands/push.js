// `push <card> <file>`: hands work back (SPEC R4.a, R4.b). Checks the chapters of the target state and refuses with
// every gap. A session's build must be on GitHub first: --nothing-changed says that there is no commit. A build's push opens its pull request from the branch work/<id>.
const act = require('../node/act.js');
const { CARD, FILE } = require('../node/cli-args.js');
const project = require('../node/project.js');
const { repoOf, localTip } = require('../node/github-write.js');

module.exports = {
  name: 'push',
  tool: { writes: 'the card\'s text and labels with a comment, and for a build its pull request; for a provisional build also a merge commit on the shared branch; a refused hand-in leaves its points in a comment', input: { card: CARD, file: FILE, nothing_changed: { type: 'boolean', description: 'Only for a build in which nothing had to change, so that it has no commit; the Implementation chapter says what you checked and found.' } }, needs: ['card', 'file'], args: (i) => [i.card, i.file, '--as', 'agent', ...(i.nothing_changed ? ['--nothing-changed'] : [])] },
  async run(args) {
    const values = project.effective().values;
    const a = act.parse(args, { as: 'role', repo: 'owner/name', base: 'branch', 'dry-run': true, 'nothing-changed': true, json: true });
    const n = act.numberOf(a._[0]);
    const body = act.readFile(a._[1]);
    const role = act.roleOf(a);
    const built = role === 'agent' ? { nothing: !!a['nothing-changed'], local: (branch) => localTip(repoOf(a.repo).full, branch) } : null;
    const out = await act.run(n, 'push', { body, built, base: a.base || values.runner_base, provisional_branch: values.provisional_branch, role, dry: a['dry-run'] }, { repoName: a.repo });
    return act.report(out, a.json, 'Handed in');
  },
};
