// `send-back <card> --text <reason>`: a person sends back what waits for them, with the reason (SPEC R5.a).
const act = require('../node/act.js');

module.exports = {
  name: 'send-back',
  async run(args) {
    const a = act.parse(args, { text: 'reason', file: 'path', as: 'role', repo: 'owner/name', 'dry-run': true, json: true });
    const text = a.file ? act.readFile(a.file) : a.text;
    const out = await act.run(act.numberOf(a._[0]), 'send back', { text, role: act.roleOf(a), provisional: require('../node/project.js').effective().values.provisional, dry: a['dry-run'] }, { repoName: a.repo });
    return act.report(out, a.json, 'Sent back');
  },
};
