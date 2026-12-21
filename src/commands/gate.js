// `gate --event <file>`: the gate on card writes from outside (workflows/gate.yml). Judges the issue of one GitHub
// event with the same checks as new and push: closes a failing new card, undoes a failing edit, and comments.
const act = require('../node/act.js');

module.exports = {
  name: 'gate',
  async run(args) {
    const a = act.parse(args, { event: 'file', repo: 'owner/name' });
    let event;
    try { event = JSON.parse(act.readFile(a.event)); } catch (e) {
      throw new Error(`cannot read the event (${e.message}); expected GitHub's event JSON; remedy: --event "$GITHUB_EVENT_PATH"`);
    }
    const problems = await act.gate(event, { repoName: a.repo });
    console.log(act.gateText(problems));
    return 0;
  },
};
