// `help`: the commands, drawn from flow.json (SPEC R1.d). A command flow.json names that is not built yet says so.
const def = require('../definition.js');

module.exports = {
  name: 'help',
  run() {
    const { version, build } = require('../version.js');
    const built = new Set(require('./index.js').map((c) => c.name));
    const lines = [`se-flow ${version}, build ${build}: node flow.html <command>`, ''];
    for (const c of def.commands) {
      const name = c.cmd.split(' ')[0];
      lines.push(`  ${c.cmd.padEnd(22)} ${c.says}${built.has(name) ? '' : ' (not built yet)'}`);
    }
    console.log(lines.join('\n'));
    return 0;
  },
};
