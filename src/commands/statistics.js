// `statistics` (SPEC R5.e): counts the lines of code and the tests of each new day from the clone, for the tab Statistics of the page.
const args = require('../node/cli-args.js');
const project = require('../node/project.js');
const { update } = require('../node/statistics.js');
const { BRANCH, FILE } = require('../statistics.js');

module.exports = {
  name: 'statistics',
  tool: { writes: `the file ${FILE} on the branch ${BRANCH}, and nothing else`, input: {}, args: () => [] },
  run(argv) {
    const o = args.parse(argv, ['dir', 'json'], ['json']);
    const { root } = project.load(o.dir);
    const { days, points, wrote, why } = update(root, project.effective(o.dir).values.runner_base);
    const last = points[points.length - 1];
    if (o.json) console.log(JSON.stringify({ wrote, days, last: last || null, ...(why ? { why } : {}) }, null, 2));
    else if (why) console.log(`Nothing is written: ${why}. The next run counts these days; go on without it.`);
    else console.log(`${wrote ? `Counted ${days.length} day(s)` : 'Nothing is new'}: ${last.lines} lines of code and ${last.tests} tests on ${last.day}.`);
    return 0;
  },
};
