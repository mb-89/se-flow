// `waiting` (SPEC R3.a, R5.j): what waits for the person, most valuable first, each card with its questions and the choices
// the worker made. It is the review queue of `pull`, which reads only: nobody acts as the person by asking. `pull --as
// person` is its older spelling.
const args = require('../node/cli-args.js');
const pull = require('./pull.js');

module.exports = {
  name: 'waiting',
  tool: { input: { all: { type: 'boolean', description: 'Every card that waits, in order; without it the first one and their number.' } }, args: (i) => (i.all ? ['--all'] : []) },
  run(argv) {
    args.parse(argv, ['repo', 'fixture', 'dir', 'json', 'all'], ['json', 'all']);
    return pull.run(['--as', 'person', ...argv]);
  },
};
