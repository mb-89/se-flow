// Node's way to GitHub for the acts (SPEC R4, R5): one request function, the same shape the page uses.
// request(method, path, body) answers the parsed JSON; a failed call throws an Error with .status, its cause and a
// remedy. `path` is below repos/<owner>/<name>/, or absolute when it starts with "/".
// The token: GH_TOKEN, else GITHUB_TOKEN, else `gh auth token`. GITHUB_API_URL names another API root.
'use strict';
const { execFileSync } = require('child_process');

function tokenOf(env) {
  if (env.GH_TOKEN) return env.GH_TOKEN;
  if (env.GITHUB_TOKEN) return env.GITHUB_TOKEN;
  try {
    return execFileSync('gh', ['auth', 'token'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch (e) {
    return null;
  }
}

// The repository: --repo, else GITHUB_REPOSITORY, else the remote origin of the checkout.
function repoOf(given, env = process.env) {
  let r = given || env.GITHUB_REPOSITORY;
  if (!r) {
    try {
      const url = execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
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
  const root = (env.GITHUB_API_URL || 'https://api.github.com').replace(/\/$/, '');
  const doFetch = opts.fetch || require('./https.js').fetch;
  let token;
  async function request(method, path, body) {
    if (token === undefined) token = opts.token !== undefined ? opts.token : tokenOf(env);
    if (!token) throw new Error('no GitHub token: GH_TOKEN, GITHUB_TOKEN and `gh auth token` gave none; remedy: set GH_TOKEN, or sign in with gh auth login');
    const url = root + (path.startsWith('/') ? path : `/repos/${repo.full}/${path}`);
    const r = await doFetch(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'se-flow', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    if (!r.ok) {
      let why = text;
      try { why = JSON.parse(text).message || text; } catch (e) { /* plain text */ }
      const e = new Error(`GitHub refused ${method} ${path} with ${r.status} (${String(why).slice(0, 300)}); expected a ${method === 'GET' ? 'readable' : 'writable'} ${path.split('/')[0]}; remedy: check the token's rights on ${repo.full} and the number`);
      e.status = r.status;
      throw e;
    }
    return text ? JSON.parse(text) : null;
  }
  return { repo, request };
}

module.exports = { client, repoOf, tokenOf };
