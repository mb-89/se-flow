// `push <card> <file>`: hands work back (SPEC R4.a, R4.b). Checks the chapters of the target state and refuses with
// every gap. A build's push opens its pull request from the branch work/<id>.
const act = require('../node/act.js');
const { CARD, FILE } = require('../node/cli-args.js');
const project = require('../node/project.js');

module.exports = {
  name: 'push',
  tool: { writes: 'the card\'s text and labels with a comment, and for a build its pull request; a refused hand-in leaves its points in a comment', input: { card: CARD, file: FILE }, needs: ['card', 'file'], args: (i) => [i.card, i.file, '--as', 'agent'] },
  async run(args) {
    const a = act.parse(args, { as: 'role', repo: 'owner/name', base: 'branch', 'dry-run': true, json: true });
    const n = act.numberOf(a._[0]);
    const body = act.readFile(a._[1]);
    const out = await act.run(n, 'push', { body, base: a.base || project.effective().values.runner_base, role: act.roleOf(a), dry: a['dry-run'] }, { repoName: a.repo });
    return act.report(out, a.json, 'Handed in');
  },
};
