// `settings` (SPEC R8.a, R9.c): every value and where it comes from: the default or the project's own section.
const args = require('../node/cli-args.js');
const project = require('../node/project.js');
const def = require('../definition.js');

module.exports = {
  name: 'settings',
  run(argv) {
    const o = args.parse(argv, ['dir', 'json'], ['json']);
    const s = project.load(o.dir);
    if (o.json) {
      console.log(JSON.stringify({ from: s.from, settings: def.settings.map((x) => ({ id: x.id, value: s.values[x.id], source: s.source[x.id], does: x.does })) }, null, 2));
      return 0;
    }
    console.log(`Settings${s.from ? ` (the project's section: ${s.from})` : ' (no project section: se.yaml components.flow or flow.yaml)'}:`);
    for (const x of def.settings) {
      const v = typeof s.values[x.id] === 'object' ? JSON.stringify(s.values[x.id]) : String(s.values[x.id]);
      console.log(`  ${x.id.padEnd(20)} ${v}  [${s.source[x.id]}]  ${x.does}`);
    }
    return 0;
  },
};
