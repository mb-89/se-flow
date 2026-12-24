// Node's way to GitHub for the acts (SPEC R4, R5): one request function, the same shape the page uses.
// request(method, path, body) answers the parsed JSON; a failed call throws an error of the door (door.js). `path` is below repos/<owner>/<name>/, or absolute when it starts with "/".
// The token is token.js's. GITHUB_API_URL names another API root.
'use strict';
const { execFileSync } = require('child_process');
const door = require('./door.js');
const { repoAt } = require('./origin.js');
const { need } = require('./token.js');
const { here, needs } = require('./local/here.js');
const { inCloudSession, pushDoor } = require('./push-door.js');

// owner/name of a GitHub remote: the forms of GitHub, and the one of the Git proxy of a cloud session.
const named = (url) => (/github\.com[/:]([^/]+\/[^/]+?)(\.git)?\/?$/.exec(url) || /\/git\/([^/]+\/[^/]+?)(\.git)?\/?$/.exec(url) || [])[1];

// The repository (SPEC R8.e): --repo, else GITHUB_REPOSITORY, else the remote origin of the project's checkout (`dir`, else
// FLOW_PROJECT, else the current folder).
function repoOf(given, env = process.env, of) {
  const dir = of || env.FLOW_PROJECT || '.';
  const at = here(of, env);
  if (at) {
    if (given && given.toLowerCase() !== at.repo.full.toLowerCase()) throw needs(`the repository ${given}`);
    return at.repo;
  }
  let r = given || env.GITHUB_REPOSITORY;
  if (!r) {
    try {
      r = repoAt(dir, named);
    } catch (e) { /* no checkout */ }
  }
  if (!r || !/^[\w.-]+\/[\w.-]+$/.test(r)) {
    throw new Error(`no repository: ${r ? `"${r}" is not owner/name` : 'none given and none found'}; expected owner/name; remedy: give --repo owner/name, or run it in a checkout of the repository`);
  }
  const [owner, name] = r.split('/');
  return { owner, name, full: r };
}

// Whether the project's checkout is one of this repository.
const ofCheckout = (full, env) => { try { return repoOf(null, { FLOW_PROJECT: env.FLOW_PROJECT }).full.toLowerCase() === full.toLowerCase(); } catch (e) { return false; } };

function client(opts = {}) {
  const env = opts.env || process.env;
  const at = here(undefined, env.FLOW_PROJECT ? env : process.env);
  if (at) { repoOf(opts.repo, env); return at.client(); }
  const repo = repoOf(opts.repo, env);
  const api = door.github({
    cache: opts.cache, root: (env.GITHUB_API_URL || 'https://api.github.com').replace(/\/$/, ''), fetchImpl: opts.fetch, wait: opts.wait, env,
    token: () => opts.token || need(env),
  });
  const request = async (method, path, body) => api(method, path.startsWith('/') ? path.slice(1) : `repos/${repo.full}/${path}`, body);
  return { repo, request: inCloudSession(env) ? pushDoor(request, env.FLOW_PROJECT || '.', () => ofCheckout(repo.full, env)) : request };
}

// The commit of a branch in the project's checkout; '' where there is none, or the checkout is of another repository.
function localTip(full, branch, env = process.env) {
  if (!ofCheckout(full, env)) return '';
  try { return execFileSync('git', ['-C', env.FLOW_PROJECT || '.', 'rev-parse', '-q', '--verify', `refs/heads/${branch}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch (e) { return ''; }
}

module.exports = { client, repoOf, localTip, ofCheckout };
