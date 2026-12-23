// The red runs on main for a session (src/red-runs.js): the round and `waiting` read them through one copy, so of all sessions of this machine one asks GitHub
// every LOOK_MS, and only for what changed. It never throws, for the cards matter more: { red, note }. red is null where the runs were not read, and note says
// why; it is '' where GitHub only asks to wait or gives no answer, for the next look tells.
'use strict';
const red = require('../red-runs.js');
const cache = require('./cache.js');
const door = require('./door.js');

module.exports = async function redRuns(repo, token) {
  const copy = cache.open(repo, process.env, 'red.json');
  copy.fresh = Date.now() - copy.at < red.LOOK_MS;
  const api = door.github({ token, cache: copy });
  let seen;
  try {
    seen = await red.read({ ask: async (path, pick) => pick(await api('GET', `repos/${repo.toLowerCase()}${path}`)), waits: (e) => !!e.passing });
  } catch (e) { return { red: null, note: e.passing ? '' : `The runs on main were not read: ${e.message}` }; }
  if (!copy.fresh) copy.save(Date.now());
  return seen.unread ? { red: null, note: red.NOT_READ } : { red: seen.red, note: '' };
};
