// Node's way to GitHub for the acts (SPEC R4, R5): one request function, the same shape the page uses.
// request(method, path, body) answers the parsed JSON; a failed call throws an error of the door (door.js). `path` is below repos/<owner>/<name>/, or absolute when it starts with "/".
// The token: GH_TOKEN, else GITHUB_TOKEN, else `gh auth token`. GITHUB_API_URL names another API root.
'use strict';
const { execFileSync } = require('child_process');
const door = require('./door.js');
const cache = require('./cache.js');

function tokenOf(env) {
  if (env.GH_TOKEN) return env.GH_TOKEN;
  if (env.GITHUB_TOKEN) return env.GITHUB_TOKEN;
  try {
    return execFileSync('gh', ['auth', 'token'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch (e) {
    return null;
  }
}

// The repository (SPEC R8.e): --repo, else GITHUB_REPOSITORY, else the remote origin of the project's checkout (`dir`, else
// FLOW_PROJECT, else the current folder).
function repoOf(given, env = process.env, dir = env.FLOW_PROJECT || '.') {
  let r = given || env.GITHUB_REPOSITORY;
  if (!r) {
    try {
      const url = execFileSync('git', ['-C', dir, 'remote', 'get-url', 'origin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      const m = /github\.com[/:]([^/]+\/[^/]+?)(\.git)?$/.exec(url) || /\/git\/([^/]+\/[^/]+?)(\.git)?$/.exec(url);
      if (m) r = m[1];
    } catch (e) { /* no checkout */ }
  }
  if (!r || !/^[\w.-]+\/[\w.-]+$/.test(r)) {
    throw new Error(`no repository: ${r ? `"${r}" is not owner/name` : 'none given and none found'}; expected owner/name; remedy: give --repo owner/name, or run it in a checkout of the repository`);
  }
  const [owner, name] = r.split('/');
  return { owner, name, full: r };
}

function client(opts = {}) {
  const env = opts.env || process.env;
  const repo = repoOf(opts.repo, env);
  let token = opts.token;
  const api = door.github({
    root: (env.GITHUB_API_URL || 'https://api.github.com').replace(/\/$/, ''), fetchImpl: opts.fetch, wait: opts.wait,
    token: () => {
      if (token === undefined) token = tokenOf(env);
      if (!token) throw new Error('no GitHub token: GH_TOKEN, GITHUB_TOKEN and `gh auth token` gave none; remedy: set GH_TOKEN, or sign in with gh auth login');
      return token;
    },
  });
  return {
    repo,
    async request(method, path, body) {
      try {
        return await api(method, path.startsWith('/') ? path.slice(1) : `repos/${repo.full}/${path}`, body);
      } finally {
        if (method !== 'GET') cache.stale(repo.full, env);
      }
    },
  };
}

module.exports = { client, repoOf, tokenOf };
