// `push <card> <file>`: hands work back (SPEC R4.a, R4.b). Checks the chapters of the target state and refuses with
// every gap. Where the setting red_tests is on, the tests of the Design run first (src/node/red.js). A session's build must be on GitHub first: --nothing-changed says that there is no commit. A build's push opens its pull request from the branch work/<id>.
const act = require('../node/act.js');
const { CARD, FILE } = require('../node/cli-args.js');
const transcript = require('../node/transcript.js');
const project = require('../node/project.js');
const { listOf } = require('../template/checks.js');
const { red, startOf } = require('../node/red.js');
const { testsOf } = require('../template/tests.js');
const { branchOf } = require('../acts.js');
const { repoOf, localTip, ofCheckout } = require('../node/github-write.js');

module.exports = {
  name: 'push',
  tool: { writes: 'the card\'s text and labels with a comment, and for a build its pull request; for a provisional build also a merge commit on the shared branch; a refused hand-in leaves its points in a comment', input: { card: CARD, file: FILE, nothing_changed: { type: 'boolean', description: 'Only for a build in which nothing had to change, so that it has no commit; the Implementation chapter says what you checked and found.' } }, needs: ['card', 'file'], args: (i) => [i.card, i.file, '--as', 'agent', ...(i.nothing_changed ? ['--nothing-changed'] : [])] },
  async run(args) {
    const a = act.parse(args, { as: 'role', repo: 'owner/name', base: 'branch', 'dry-run': true, 'nothing-changed': true, json: true });
    const n = act.numberOf(a._[0]);
    const body = act.readFile(a._[1]);
    const role = act.roleOf(a);
    const built = role === 'agent' ? { nothing: !!a['nothing-changed'], local: (branch) => localTip(repoOf(a.repo).full, branch) } : null;
    const { root, values } = project.effective();
    const base = a.base || values.runner_base;
    const tests = values.red_tests === 'on';
    // A design's own tests, and those of the blessed one again for its build, where its branch began.
    const prove = async (card) => {
      const text = card.state === 'build' ? card.body : body;
      const repo = repoOf(a.repo).full;
      if (!testsOf(text).length || !['design', 'build'].includes(card.state)) return [];
      if (!ofCheckout(repo, process.env)) throw new Error(`${root} is no checkout of ${repo}, and the tests of the Design run in one; expected the project's checkout; remedy: run push there, or name its folder in FLOW_PROJECT`);
      return red(text, { dir: root, base: startOf(root, card.marks.provisional ? values.provisional_branch : base, card.state === 'build' ? localTip(repo, branchOf(card)) || undefined : undefined) });
    };
    const out = await act.run(n, 'push', { body, built, measured: transcript.measured, base, role, dry: a['dry-run'], tests, contracts: listOf(values.contracts), provisional_branch: values.provisional_branch, ...(tests ? { prove } : {}) }, { repoName: a.repo });
    return act.report(out, a.json, 'Handed in');
  },
};
