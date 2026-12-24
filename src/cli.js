// The commands of `node flow.html <command>` (SPEC R8). Each command is one module in src/commands/, listed in
// src/commands/index.js, and named in flow.json's `commands`.
const commands = require('./commands/index.js');

async function main(argv) {
  require('./node/project.js').ofFile();
  // The project's trace and its records (the settings trace and records) reach every check a command runs, read when a check needs them.
  const template = require('./template/index.js');
  template.useTrace(() => require('./node/project.js').trace());
  template.useRecords(() => require('./node/project.js').records());
  // What a command prints names the file as it was run, so a printed command runs as it is printed.
  const { asRun } = require('./node/toolfile.js');
  // One that cannot be read is the command's to refuse.
  let none = true;
  try { none = require('./node/local/here.js').here(); } catch (e) { /* said below */ }
  const { said } = require('./node/local/words.js');
  // Git works in the folders that the tool names, and reaches no other machine.
  if (none) {
    for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) delete process.env[k];
    process.env.GIT_ALLOW_PROTOCOL = 'file';
  }
  for (const to of ['log', 'error']) {
    const real = console[to];
    // A refusal speaks of what the project has.
    const say = none && to === 'error' ? (...a) => real(...a.map((x) => (typeof x === 'string' ? said(x) : x))) : real;
    console[to] = (...a) => say(...a.map((x) => (typeof x === 'string' ? asRun(x) : x)));
  }
  const [name = 'help', ...rest] = argv;
  const cmd = commands.find((c) => c.name === name);
  if (!cmd) {
    console.error(`flow: unknown command "${name}"; expected one of flow.json; remedy: node flow.html help lists them, and node flow.html help <card> says what keeps a card from being pulled`);
    return 2;
  }
  try {
    const code = await cmd.run(rest);
    // A job's machine goes with its count, so its log keeps it.
    const { self, lastHour } = require('./node/calls.js');
    const asked = !none && self.door === 'job' && name !== 'calls' && lastHour().doors.job;
    if (asked) console.error(`flow: this job asked GitHub ${asked.asked} times in the last hour; ${asked.unchanged} of the answers cost nothing.`);
    return typeof code === 'number' ? code : 0;
  } catch (e) {
    console.error(`flow: ${name}: ${e.message}`);
    return 1;
  }
}

module.exports = { main };
