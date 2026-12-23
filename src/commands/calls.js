// `calls` (SPEC R3.g): which door of this machine asked GitHub how often in the last hour, and what GitHub said last of the hour that all of
// the person's work shares. The page counts its own calls in its browser, and a job in its log: what is used beyond the doors here is
// theirs, and that of the sessions on other machines.
const args = require('../node/cli-args.js');
const { lastHour } = require('../node/calls.js');

const NAMES = { core: 'GitHub', graphql: 'GitHub (its other door, GraphQL)' };
const time = (ms) => new Date(ms).toISOString().slice(11, 16);

module.exports = {
  name: 'calls',
  async run(argv) {
    const o = args.parse(argv, ['json'], ['json']);
    const r = lastHour();
    if (o.json) { console.log(JSON.stringify(r, null, 2)); return 0; }
    const doors = Object.entries(r.doors);
    console.log([
      ...doors.map(([door, t]) => `${door}: ${t.asked} calls in the last hour, ${t.conditional} of them conditional, and ${t.unchanged} answered "not changed", which cost nothing.`),
      doors.length ? '' : 'This machine has not asked GitHub in the last hour.',
      ...Object.entries(r.rates).map(([of, x]) => `${NAMES[of] || of} counts ${x.used} used${x.left == null ? '' : ` and ${x.left} left`} until ${time(x.reset)} UTC, for all that work with this sign-in.`),
    ].filter(Boolean).join('\n'));
    return 0;
  },
};
