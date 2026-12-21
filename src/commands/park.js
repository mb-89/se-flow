// `park <card> [--off]`: a person parks a card that waits for them, or unparks it (SPEC R5.a, R5.b).
const act = require('../node/act.js');

module.exports = {
  name: 'park',
  async run(args) {
    const a = act.parse(args, { off: true, as: 'role', repo: 'owner/name', 'dry-run': true, json: true });
    const out = await act.run(act.numberOf(a._[0]), 'park', { off: !!a.off, role: act.roleOf(a), dry: a['dry-run'] }, { repoName: a.repo });
    return act.report(out, a.json, a.off ? 'Unparked' : 'Parked');
  },
};
