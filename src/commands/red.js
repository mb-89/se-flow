// `red <file>` (SPEC R4.e): runs the tests that the Design of a card's text brings, on the base, before anything is built. --base names
// that base; without it, it is where this checkout left the branch runner_base. It writes nothing in the checkout.
const args = require('../node/cli-args.js');
const act = require('../node/act.js');
const project = require('../node/project.js');
const { red, startOf } = require('../node/red.js');
const tests = require('../template/tests.js');

module.exports = {
  name: 'red',
  async run(argv) {
    const o = args.parse(argv, ['base', 'json'], ['json']);
    const body = act.readFile(o._[0]);
    const { root, values } = project.effective();
    const rows = await red(body, { dir: root, base: o.base || startOf(root, values.runner_base) });
    const gaps = tests.gaps(body, rows);
    if (o.json) console.log(JSON.stringify(rows, null, 2));
    else console.log([...rows.filter((r) => r.class === 'check').map((r) => `red: ${r.test} in ${r.file} (${r.line})`), ...gaps].join('\n') || 'The Design says that it brings no new test.');
    return gaps.length ? 1 : 0;
  },
};
