// Whether the project of this folder has a connection to GitHub (SPEC R10.f): the one place that reads the setting `connection`. Each way to the issues
// asks here once, at its start, and what comes after it never knows.
//
//   here(dir, env) -> null with GitHub, else { root, folder, base, repo, client(from), values }
//     root: the project's main checkout, also where a worker stands in another worktree of it     folder: where the issues are, beside it
//     client(from) -> { repo, request, from, send, then }: what src/node/github-write.js gives, over the store
'use strict';
const path = require('path');
const project = require('../project.js');
const { afterAct } = require('./then.js');

// A folder never changes its main checkout while a program runs.
const tops = new Map();
function topOf(dir) {
  if (!tops.has(dir)) {
    const { git } = require('../runner/git.js');
    let common;
    try { common = path.resolve(dir, git(['rev-parse', '--git-common-dir'], { cwd: dir })); } catch (e) {
      if (e.fault) throw e;
      throw new Error(`${dir} is no Git repository, and its settings say connection: none; expected one, for the work of an issue is a branch; remedy: git init there, with a first commit`);
    }
    tops.set(dir, path.basename(common) === '.git' ? path.dirname(common) : dir);
  }
  return tops.get(dir);
}

function here(dir, env = process.env) {
  const s = project.quietly(dir, env);
  if (!s || s.values.connection !== 'none') return null;
  const root = topOf(s.root), folder = `${root}.issues`, base = s.values.runner_base;
  const { none } = require('./none.js');
  const connection = () => none({ dir: root, base });
  let own = null;
  const mine = () => { own = own || connection(); return own; };
  return {
    root, folder, base, values: s.values, connection: none,
    get repo() { return mine().repo; },
    client(from = 'command') {
      const store = require('../../store/store.js').open(require('./folder.js').folder(folder), { from });
      return { repo: mine().repo, request: require('../../store/door.js').door(store, mine()), from, send: SEND, then: afterAct };
    },
  };
}

// How a worker's commits get to where the hand-in looks: they are there.
const SEND = (branch) => `commit your work on the branch ${branch}`;

// The refusal of what only GitHub can give.
const needs = (what) => new Error(`${what} needs GitHub, and this project has no connection to it (connection: none in its settings); expected a command that works without it; remedy: node flow.html help lists them`);

module.exports = { here, needs, SEND };
