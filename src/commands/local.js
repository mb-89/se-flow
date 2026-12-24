// `local --check <command>` (SPEC R10.d, R10.f): the program of a project without GitHub issues. The issues are text files in a folder beside the project.
// It gives the page the way to them, on this machine alone, and it checks and merges what has its yes. It runs until somebody ends it.
const act = require('../node/act.js');
const store = require('../store/store.js');
const { folder } = require('../node/local/folder.js');
const { serve } = require('../node/local/program.js');
const { here } = require('../node/local/here.js');
const { flow } = require('../node/local/index.js');

// The variables by which other agents than Claude Code show themselves. It is a hurdle and no lock: whoever starts programs as the person can start this one.
const AGENTS = ['COPILOT_CLI', 'COPILOT_AGENT_SESSION_ID', 'AI_AGENT'];
// Always the same address, for a browser keeps what belongs to a page by its address.
const PORT = 4747;
// A merge that something of the person held up, such as a change that is not committed, is tried again after this long.
const AGAIN_MS = 5 * 60000;

module.exports = {
  name: 'local',
  async run(args) {
    const a = act.parse(args, { check: 'command', port: 'number', once: true });
    // Who has the address answers as the person, so no agent starts it.
    const who = act.notAPerson(process.env) || (AGENTS.some((k) => process.env[k]) ? 'the shell of an agent' : null);
    if (who) throw new Error(`this runs in ${who}, and who has the address answers as the person; expected a person at their own terminal; remedy: ask the person to start it`);
    if (!a.check) throw new Error('no check is named, and nothing goes into the base unchecked; expected the command that tests the project; remedy: node flow.html local --check "npm test"');
    const port = a.port === undefined ? PORT : Number(a.port);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`--port is "${a.port}"; expected a number up to 65535; remedy: leave it out, or give one like ${PORT}`);
    const project = here();
    if (!project) throw new Error('the settings of this project do not say that it works without GitHub issues; expected the line "connection: none"; remedy: write it into flow.yaml at the top of the project, and commit it');
    const { folder: at, values } = project;
    const connection = project.connection({ dir: project.root, folder: at, check: a.check, base: project.base });
    const own = store.open(folder(at), { from: 'program' });
    // Also where its window is closed: a check that runs goes with the program.
    const stopped = new Promise((ok) => { for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, ok); }).then(() => { connection.close(); });
    const { look } = flow({ store: own, connection, settings: values });
    const said = new Map();
    // A look that says the same again says nothing new.
    const say = (t) => { const k = t.split(':')[0]; if (said.get(k) !== t) console.log(t); said.set(k, t); };
    if (a.once) { stopped.then(() => process.exit(1)); try { await look(say); } finally { connection.close(); } process.exit(0); }

    const program = await serve(store.open(folder(at), { from: 'page' }), { port });
    console.log(`The issues of ${connection.repo.name} are in ${at}.\nThe address of the page, for you alone, for who has it answers as you do: ${program.address}\nEnd it with Ctrl+C.`);
    let going = null, more = false, ended = false;
    const tick = () => {
      if (ended) return;
      if (going) { more = true; return; }
      going = look(say).catch((e) => console.error(`flow: local: ${e.message}`)).then(() => { going = null; if (more) { more = false; tick(); } });
    };
    const stop = await own.watch(tick);
    const timer = setInterval(tick, AGAIN_MS);
    tick();
    await stopped;
    ended = true;
    clearInterval(timer);
    await stop();
    await program.close();
    process.exit(0);
  },
};
