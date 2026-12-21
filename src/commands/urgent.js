// `urgent <card> [--off]`: a person marks a card urgent, or takes the mark off (SPEC R5.a).
const act = require('../node/act.js');

module.exports = {
  name: 'urgent',
  async run(args) {
    const a = act.parse(args, { off: true, as: 'role', repo: 'owner/name', 'dry-run': true, json: true });
    const out = await act.run(act.numberOf(a._[0]), 'urgent', { off: !!a.off, role: act.roleOf(a), dry: a['dry-run'] }, { repoName: a.repo });
    return act.report(out, a.json, a.off ? 'Not urgent' : 'Urgent');
  },
};
