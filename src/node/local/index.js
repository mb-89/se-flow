// The flow over a store and a connection (SPEC R10.e, R10.g). It holds no rule of its own: the acts are those of src/node/act.js, the order is that of
// src/pull.js, and the merge is the job of src/node/runner/merge.js. What differs from GitHub are the two adapters it is given.
//
//   flow({ store, connection, settings }) -> { repo, request, act(n, name, opts), plan(), next(opts), look(say) }
//     store: src/store/store.js or remote.js     connection: none.js     settings: the values of the project
//   act: the role is the door of the store: the page is the person, a command an agent, the program the tool. Nothing else says it
'use strict';
const act = require('../act.js');
const github = require('../github.js');
const pull = require('../../pull.js');
const merge = require('../runner/merge.js');
const rest = require('../runner/rest.js');
const { door } = require('../../store/door.js');
const { SEND } = require('./here.js');
const { CHECK } = require('./none.js');

const ROLE = { page: 'person', command: 'agent', program: 'tool' };
const LOOK_S = 5;

function flow({ store, connection, settings }) {
  const { repo } = connection;
  const role = ROLE[store.from];
  // Each act has a door of its own: it writes only what it read itself.
  const fresh = () => door(store, connection);

  async function run(n, name, opts = {}, request = fresh()) {
    if (opts.role && opts.role !== role) throw new Error(`this comes from the ${store.from}, and that is no ${opts.role}; expected the ${role}; remedy: ${opts.role === 'person' ? 'the person makes the move on the page' : 'leave the role out'}`);
    const how = { request, repo, env: opts.env || {} };
    const built = ['push', 'create'].includes(name) ? { built: { nothing: false, local: () => '', send: SEND, ...opts.built } } : {};
    return act.run(n, name, { base: connection.base, settings, ...opts, ...built, role, provisional: 'off' }, how);
  }
  // Another issue may take the number first, and then nothing is written: the same act once more takes the next one.
  async function doIt(n, name, opts) {
    for (let k = 1; ; k += 1) {
      try { return await run(n, name, opts); } catch (e) { if (!e.changed || n != null || k === 10) throw e; }
    }
  }
  // All questions of one plan are answered from one read of the store.
  const plan = () => fresh().whole((request) => github.read(repo.full, request));

  async function look(say = () => {}) {
    if (store.from !== 'program') throw new Error(`the merge is the program's, and this store is open from the ${store.from}; expected one from the program; remedy: node flow.html local runs it`);
    for (const b of (await store.list()).broken) say(`#${b.number}: cannot be read, and what waits for it waits on: ${b.why}`);
    connection.sync(true);
    const request = fresh();
    // Work may come in while the look goes on: before it judges an issue, it takes the branches as they are now.
    const ask = Object.assign(async (method, path, body) => { 
      if (method === 'GET' && /\/issues\/\d+$/.test(path)) connection.sync();
      // What git refuses here is no word of GitHub that the person could act on: the yes stands, and the program says it.
      try { return await request(method, path, body); } catch (e) { if (/\/(merge|dispatches)$/.test(path) && e.status !== 409) delete e.status; throw e; }
    }, { text: (path) => request('GET', path) });
    return merge.look({
      repo: repo.full, tree: connection.tree, gh: rest.door(repo.full, '', { api: ask }), request, say, between: (a, b) => `git log ${a}..${b}`,
      // It waits for the end of a check, and looks at the clock now and then.
      sleep: () => Promise.race([connection.quiet(), new Promise((ok) => { setTimeout(ok, LOOK_S * 1000).unref(); })]),
      settings: { ...settings, merge: 'on', runner_base: connection.base, runner_check: CHECK, runner_check_jobs: '', after_merge: '', provisional: 'off' },
    });
  }
  return { repo, request: fresh(), act: doIt, plan, look, next: async (opts = {}) => pull.pull({ role: role === 'person' ? 'person' : 'agent', ...opts, plan: (await plan()).plan, settings: { ...settings, provisional: 'off' } }) };
}

module.exports = { flow };
