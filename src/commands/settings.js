// `settings` (SPEC R8.a, R9.c): every value and where it comes from: the default, the project's own section, or a
// repository variable FLOW_<NAME> (set in the runner's workflow).
const args = require('../node/cli-args.js');
const project = require('../node/project.js');
const { all } = require('../settings.js');

module.exports = {
  name: 'settings',
  tool: { input: {}, args: () => [] },
  run(argv) {
    const o = args.parse(argv, ['dir', 'json'], ['json']);
    const s = project.effective(o.dir);
    if (o.json) {
      console.log(JSON.stringify({ from: s.from, settings: all().map((x) => ({ id: x.id, value: s.values[x.id], source: s.source[x.id], does: x.does })) }, null, 2));
      return 0;
    }
    console.log(`Settings${s.from ? ` (the project's section: ${s.from} in ${s.root})` : ' (no project section: se.yaml components.flow or flow.yaml)'}:`);
    for (const x of all()) {
      const v = typeof s.values[x.id] === 'object' ? JSON.stringify(s.values[x.id]) : String(s.values[x.id]);
      console.log(`  ${x.id.padEnd(20)} ${v}  [${s.source[x.id]}]  ${x.does}`);
    }
    return 0;
  },
};
