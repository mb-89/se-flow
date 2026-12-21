// The commands of `node flow.html <command>` (SPEC R8). Each command is one module in src/commands/, listed in
// src/commands/index.js, and named in flow.json's `commands`.
const commands = require('./commands/index.js');

async function main(argv) {
  // The project's trace (the setting trace) reaches every check a command runs, read when a check needs it.
  require('./template/index.js').useTrace(() => require('./node/project.js').trace());
  const [name = 'help', ...rest] = argv;
  const cmd = commands.find((c) => c.name === name);
  if (!cmd) {
    console.error(`flow: unknown command "${name}"; remedy: node flow.html help`);
    return 2;
  }
  try {
    const code = await cmd.run(rest);
    return typeof code === 'number' ? code : 0;
  } catch (e) {
    console.error(`flow: ${name}: ${e.message}`);
    return 1;
  }
}

module.exports = { main };
