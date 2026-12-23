// `bless <card> [--text <changes>]`: a person blesses what waits for them (SPEC R5.a). With text it is a bless with
// changes. The comment is the record; the labels follow it. A line "forward to #12: <fix>" in the text goes to that later
// issue as an open point (src/forward.js).
const act = require('../node/act.js');

module.exports = {
  name: 'bless',
  async run(args) {
    const a = act.parse(args, { text: 'changes', as: 'role', repo: 'owner/name', 'dry-run': true, json: true });
    const out = await act.run(act.numberOf(a._[0]), 'bless', { text: a.text, role: act.roleOf(a), dry: a['dry-run'] }, { repoName: a.repo });
    return act.report(out, a.json, 'Blessed');
  },
};
