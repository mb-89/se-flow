// `push <card> <file>`: hands work back (SPEC R4.a, R4.b). Checks the chapters of the target state and refuses with
// every gap. A build's push opens its pull request from the branch work/<id>.
const act = require('../node/act.js');
const project = require('../node/project.js');

module.exports = {
  name: 'push',
  async run(args) {
    const a = act.parse(args, { as: 'role', repo: 'owner/name', base: 'branch', 'dry-run': true, json: true });
    const n = act.numberOf(a._[0]);
    const body = act.readFile(a._[1]);
    const out = await act.run(n, 'push', { body, base: a.base || project.effective().values.runner_base, role: act.roleOf(a), dry: a['dry-run'] }, { repoName: a.repo });
    return act.report(out, a.json, 'Handed in');
  },
};
