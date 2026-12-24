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
// itself elsewhere. `others`: its other worktrees, where git's files name no main checkout, as beside a bare repository; `main` is null then. null outside a repository.
function treeOf(dir) {
  for (let top = dir; ; top = path.dirname(top)) {
    const at = is(path.join(top, '.git'));
    if (at && at.isDirectory()) return { top, main: top, others: [] };
    if (at) {
      const own = path.resolve(top, text(path.join(top, '.git')).replace(/^gitdir: /, '')), common = path.join(own, 'commondir');
      if (!is(common)) return { top, main: top, others: [] };
      const git = path.resolve(own, text(common));
      if (path.basename(git) === '.git') return { top, main: path.dirname(git), others: [] };
      // A submodule keeps its checkout in its config.
      const kept = /^\s*worktree\s*=\s*(.+?)\s*$/m.exec(is(path.join(git, 'config')) ? text(path.join(git, 'config')) : '');
      if (kept) return { top, main: path.resolve(git, kept[1]), others: [] };
      let names = [];
      try { names = fs.readdirSync(path.join(git, 'worktrees')); } catch (e) { /* none */ }
      return { top, main: null, others: names.map((n) => path.join(git, 'worktrees', n, 'gitdir')).filter(is).map((f) => path.dirname(text(f))).filter(is) };
    }
    if (path.dirname(top) === top) return null;
  }
}
const real = (dir) => { try { return fs.realpathSync(dir); } catch (e) { return path.resolve(dir); } };
const holds = (folder) => { try { return fs.readdirSync(folder).some((f) => /^[1-9]\d*\.md$/.test(f)); } catch (e) { return false; } };

// The settings that say it: those of the folder, of the top of its tree, or of the main checkout, for a branch or a worktree may be older than the setting.
// Where only the folder with the issues is there to say it, nobody guesses.
function said(given, env) {
  // A link and what it leads to are one project.
  let dir = real(given || env.FLOW_PROJECT || process.cwd());
  let tree = treeOf(dir);
  // A variable that leads to no project: then the folder in which the command runs counts.
  if (!given && !tree && !project.find(dir).root) { dir = real(process.cwd()); tree = treeOf(dir); }
  const none = [dir, ...(tree ? [tree.top, tree.main, ...tree.others] : [])].filter(Boolean).map((d) => project.quietly(d, env)).find((s) => s && s.values.connection === 'none');
  if (none) {
    if (!tree) throw new Error(`${dir} is no Git repository, and its settings say connection: none; expected one, for the work of an issue is a branch; remedy: git init there, with a first commit`);
    if (!tree.main) throw new Error(`the repository of ${tree.top} has no main checkout (it is bare, or its .git folder has another name), and its issues belong beside one; expected a plain checkout; remedy: git clone it, and work there`);
    return { root: tree.main, settings: none };
  }
  if (tree && tree.main && holds(`${tree.main}.issues`)) throw new Error(`the issues of this project are in ${tree.main}.issues, and the settings here do not say so; expected the line "connection: none"; remedy: take the newest base branch into this one, or write the line into flow.yaml; where the project is on GitHub, give that folder another name`);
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
      return { repo: mine().repo, request: require('../../store/door.js').door(store, mine()), from, base, send: SEND, then: (...a) => afterAct(...a, settings.values) };
    },
  };
}

// How a worker's commits get to where the hand-in looks: they are there.
const SEND = (branch) => `commit your work on the branch ${branch} (git refuses the commit? Ask the person: node flow.html release <number> --asks "<why, and what you propose>")`;

// The refusal of what only GitHub can give.
const needs = (what) => new Error(`${what} needs GitHub, and this project has no connection to it (connection: none in its settings); expected a command that works without it; remedy: node flow.html help lists them`);

module.exports = { here, needs, SEND };
