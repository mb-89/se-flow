// `local --check <command>` (SPEC R10.d, R10.f): the program of a project without GitHub issues. The issues are text files in a folder beside the project.
// It gives the page the way to them, on this machine alone, and it checks and merges what has its yes. It runs until somebody ends it.
const path = require('path');
const act = require('../node/act.js');
const project = require('../node/project.js');
const store = require('../store/store.js');
const { folder } = require('../node/local/folder.js');
const { serve } = require('../node/local/program.js');
const { none } = require('../node/local/none.js');
const { flow } = require('../node/local/index.js');

// Always the same address, for a browser keeps what belongs to a page by its address.
const PORT = 4747;
// A merge that something of the person held up, such as a change that is not committed, is tried again after this long.
const AGAIN_MS = 5 * 60000;

module.exports = {
  name: 'local',
  async run(args) {
    const a = act.parse(args, { check: 'command', folder: 'folder', port: 'number', once: true });
    // Who has the address answers as the person, so no agent starts it.
    act.roleOf({ as: 'person' });
    if (!a.check) throw new Error('local: no check is named, and nothing goes into the base unchecked; expected the command that tests the project; remedy: node flow.html local --check "npm test"');
    const port = a.port === undefined ? PORT : Number(a.port);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`local: --port is "${a.port}"; expected a number up to 65535; remedy: leave it out, or give one like ${PORT}`);
    const { root, values } = project.effective();
    // Beside the project, not in it: no commit takes the issues along, and no branch has other ones.
    const at = path.resolve(a.folder || `${root}.issues`);
    const connection = none({ dir: root, folder: at, check: a.check, base: values.runner_base });
    const own = store.open(folder(at), { from: 'program' });
    const { look } = flow({ store: own, connection, settings: values });
    const said = new Map();
    // A look that says the same again says nothing new.
    const say = (t) => { const k = (/^#\d+/.exec(t) || [''])[0]; if (said.get(k) !== t) console.log(t); said.set(k, t); };
    if (a.once) { try { await look(say); } finally { connection.close(); } return 0; }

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
    await new Promise((ok) => { for (const s of ['SIGINT', 'SIGTERM']) process.once(s, ok); });
    ended = true;
    clearInterval(timer);
    await stop();
    connection.close();
    await program.close();
    process.exit(0);
  },
};
