// Whether the project of this folder has a connection to GitHub (SPEC R10.f): the one place that reads the setting `connection`. Each way to the issues
// asks here once, at its start, and what comes after it never knows.
//
//   here(dir, env) -> null with GitHub, else { root, folder, base, repo, client(from), settings, values }
//     root: the project's main checkout, also where a worker stands in another worktree of it     folder: where the issues are, beside it
//     client(from) -> { repo, request, from, base, send, then }: what src/node/github-write.js gives, over the store
'use strict';
const fs = require('fs');
const path = require('path');
const project = require('../project.js');
const { afterAct } = require('./then.js');

const is = (p) => { try { return fs.statSync(p); } catch (e) { return null; } };
const text = (p) => fs.readFileSync(p, 'utf8').trim();
// The top of the Git tree that holds the folder, and the main checkout of its repository, by git's own files: a variable of the environment may lead git
// itself elsewhere. null outside a repository.
function treeOf(dir) {
  for (let top = path.resolve(dir); ; top = path.dirname(top)) {
    const at = is(path.join(top, '.git'));
    if (at && at.isDirectory()) return { top, main: top };
    if (at) {
      const own = path.resolve(top, text(path.join(top, '.git')).replace(/^gitdir: /, '')), common = path.join(own, 'commondir');
      const git = is(common) ? path.resolve(own, text(common)) : '';
      return { top, main: path.basename(git) === '.git' ? path.dirname(git) : top };
    }
    if (path.dirname(top) === top) return null;
  }
}
const holds = (folder) => { try { return fs.readdirSync(folder).some((f) => /^[1-9]\d*\.md$/.test(f)); } catch (e) { return false; } };

// The settings that say it: those of the folder, of the top of its tree, or of the main checkout, for a branch or a worktree may be older than the setting.
// Where only the folder with the issues is there to say it, nobody guesses.
function said(given, env) {
  let dir = path.resolve(given || env.FLOW_PROJECT || process.cwd());
  let tree = treeOf(dir);
  // A name that leads to no project: then the folder in which the command runs counts.
  if (!tree && !project.find(dir).root) { dir = process.cwd(); tree = treeOf(dir); }
  const none = [dir, ...(tree ? [tree.top, tree.main] : [])].map((d) => project.quietly(d, env)).find((s) => s && s.values.connection === 'none');
  if (none) {
    if (!tree) throw new Error(`${dir} is no Git repository, and its settings say connection: none; expected one, for the work of an issue is a branch; remedy: git init there, with a first commit`);
    return { root: tree.main, settings: none };
  }
  if (tree && holds(`${tree.main}.issues`)) throw new Error(`the issues of this project are in ${tree.main}.issues, and the settings here do not say so; expected the line "connection: none"; remedy: take the newest base branch into this one, or write the line into flow.yaml; where the project is on GitHub, give that folder another name`);
  return null;
}

function here(dir, env = process.env) {
  const s = said(dir, env);
  if (!s) return null;
  const { root, settings } = s, folder = `${root}.issues`, base = settings.values.runner_base;
  const { none } = require('./none.js');
  const connection = () => none({ dir: root, base });
  let own = null;
  const mine = () => { own = own || connection(); return own; };
  return {
    root, folder, base, settings, values: settings.values, connection: none,
    get repo() { return mine().repo; },
    client(from = 'command') {
      const store = require('../../store/store.js').open(require('./folder.js').folder(folder), { from });
      return { repo: mine().repo, request: require('../../store/door.js').door(store, mine()), from, base, send: SEND, then: afterAct };
    },
  };
}

// How a worker's commits get to where the hand-in looks: they are there.
const SEND = (branch) => `commit your work on the branch ${branch} (git refuses the commit? Ask the person: node flow.html release <number> --asks "<why, and what you propose>")`;

// The refusal of what only GitHub can give.
const needs = (what) => new Error(`${what} needs GitHub, and this project has no connection to it (connection: none in its settings); expected a command that works without it; remedy: node flow.html help lists them`);

module.exports = { here, needs, SEND };
