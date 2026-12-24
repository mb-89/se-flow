// `waiting` (SPEC R3.a, R5.j): what waits for the person, most valuable first, each card with its questions and the choices
// the worker made. It is the review queue of `pull`, which reads only: nobody acts as the person by asking. `pull --as
// person` is its older spelling.
const args = require('../node/cli-args.js');
const pull = require('./pull.js');

// `--now` asks GitHub anew, whatever the saved copy holds: the look of a ring must see an issue that came in a moment ago. What has not changed costs no
// request (cards-source.js). The dispatcher's tool always does.
module.exports = {
  name: 'waiting',
  tool: { input: { card: { ...args.CARD, description: 'The number of one card, whatever its state: its text, its comments and where it stands, to tell the person what it does, or to judge it.' }, all: { type: 'boolean', description: 'Every card that waits, in order; without it the first one and their number.' }, repos: { type: 'string', description: 'Other repositories that the person named, as owner/name or name, separated by spaces: where an agent has work there too.' } }, args: (i) => (i.card ? [`--card=${i.card}`] : ['--now', ...(i.all ? ['--all'] : []), ...(i.repos ? [`--repos=${i.repos}`] : [])]) },
  run(argv) {
    args.parse(argv, ['repo', 'fixture', 'dir', 'json', 'all', 'now', 'repos', 'card'], ['json', 'all', 'now']);
    return pull.run(['--as', 'person', ...argv]);
  },
};
