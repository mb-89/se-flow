// Reading a repository's cards from GitHub (node only). Few requests, and fast:
// - the open issues of the card label and of the milestone label, page by page;
// - the blockers only of the issues whose summary counts an open blocker, and not of done cards; up to POOL at once;
// - the comments only of the cards whose guards read them (sent back, input blessed), and, through `comments`, of
//   the card pull is about to give (a run may have stopped on it);
// - each answer is kept in a saved copy (src/node/cache.js); the next run asks with If-None-Match, and GitHub's
//   "304 Not Modified" costs no request of the rate limit, which the page shares.
// Token: GH_TOKEN, else GITHUB_TOKEN, else `gh auth token`. Requests go through the proxy by themselves (https.js).
// Tests use a recorded fixture, never the network.
const def = require('../definition.js');
const card = require('../card.js');
const plan = require('../plan.js');
const https = require('./https.js');

const PAGE = 100;
const POOL = 20;

function token(env) {
  env = env || process.env;
  if (env.GH_TOKEN) return env.GH_TOKEN;
  if (env.GITHUB_TOKEN) return env.GITHUB_TOKEN;
  try {
    return require('child_process').execFileSync('gh', ['auth', 'token'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch (e) {
    throw new Error('no GitHub token: GH_TOKEN and GITHUB_TOKEN are empty and `gh auth token` gave none; expected one of them; remedy: export GH_TOKEN=<a token that reads the repository>');
  }
}

// A REST door: (method, path) -> the parsed answer. `opts.cache` (get/set) makes GET requests conditional;
// `opts.fetch` replaces the transport. Tries a passing error (502, 503, 504) twice more. `api.stats` counts the
// requests, the ones answered from the saved copy (304), and the time.
function restApi(tok, opts) {
  opts = opts || {};
  const doFetch = opts.fetch || https.fetch;
  const cache = opts.cache || null;
  const stats = { requests: 0, notModified: 0, ms: 0 };
  async function api(method, path) {
    const t0 = Date.now();
    const saved = method === 'GET' && cache ? cache.get(path) : null;
    try {
      for (let attempt = 1; ; attempt++) {
        const headers = { Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'se-flow' };
        if (saved && saved.etag) headers['If-None-Match'] = saved.etag;
        stats.requests += 1;
        const r = await doFetch('https://api.github.com/' + path, { method, headers });
        if ([502, 503, 504].includes(r.status) && attempt < 3) continue;
        if (r.status === 304 && saved) {
          stats.notModified += 1;
          return saved.data;
        }
        const text = await r.text();
        if (!r.ok) throw new Error(`GitHub answered ${r.status} to ${method} ${path}: ${text.slice(0, 200)}; expected 200; remedy: check the token's access to the repository${r.status === 401 ? ' (behind a proxy: HTTPS_PROXY must name it)' : ''}`);
        const data = text.trim() ? JSON.parse(text) : null;
        const etag = r.headers.get('etag');
        if (cache && method === 'GET' && etag) cache.set(path, etag, data);
        return data;
      }
    } finally {
      stats.ms += Date.now() - t0;
    }
  }
  api.stats = stats;
  return api;
}

// A door that answers from a recording: { responses: { "GET <path>": answer } }.
function fixtureApi(fixture) {
  return async function api(method, path) {
    const key = method + ' ' + path;
    if (!(key in fixture.responses)) throw new Error(`the fixture holds no answer to ${key}; expected a recording of every request; remedy: record the fixture again (test/fixtures/record.js)`);
    return fixture.responses[key];
  };
}

// A door that records what another door answers, into `into.responses`.
function recording(api, into) {
  into.responses = into.responses || {};
  return async function rec(method, path) {
    const a = await api(method, path);
    into.responses[method + ' ' + path] = a;
    return a;
  };
}

async function paged(api, path) {
  const out = [];
  for (let page = 1; ; page++) {
    const batch = (await api('GET', `${path}${path.includes('?') ? '&' : '?'}per_page=${PAGE}&page=${page}`)) || [];
    out.push(...batch);
    if (batch.length < PAGE) return out;
  }
}

// Runs fn over items, at most `size` at once; the answers keep the items' order.
async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return out;
}

const doneState = def.states.find((s) => s.closed).id;
const readsComments = new Set(['sent-back', 'input-blessed']);

// The open cards and milestones of a repository, as card.js makes them, and the plan over them.
async function read(repo, api) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) throw new Error(`the repository "${repo}" is no owner/name; expected like mb-89/SE; remedy: --repo <owner>/<name>`);
  const byNumber = new Map();
  const lists = await Promise.all([def.github.card, def.github.milestone].map((label) => paged(api, `repos/${repo}/issues?state=open&labels=${encodeURIComponent(label)}`)));
  for (const i of lists.flat()) if (!i.pull_request) byNumber.set(i.number, i);
  const issues = [...byNumber.values()].sort((a, b) => a.number - b.number);
  const cards = await pool(issues, POOL, async (i) => {
    const more = {};
    const state = card.stateOf(card.labelsOf(i), i.state !== 'closed');
    if (((i.issue_dependencies_summary || {}).blocked_by || 0) > 0 && state !== doneState) {
      const found = await paged(api, `repos/${repo}/issues/${i.number}/dependencies/blocked_by`);
      more.blockedBy = found.filter((b) => b.state === 'open').map((b) => b.number);
    }
    if (readsComments.has(state)) more.comments = i.comments ? await paged(api, `repos/${repo}/issues/${i.number}/comments`) : [];
    return card.fromIssue(i, more);
  });
  return { repo, cards, plan: plan.build(cards), api };
}

// Reads a card's comments where they are not read yet, and fills the fields that come from them.
async function comments(repo, api, c) {
  if (c.comments) return c;
  const list = c.commentCount ? await paged(api, `repos/${repo}/issues/${c.number}/comments`) : [];
  return Object.assign(c, card.fromComments(list));
}

module.exports = { token, restApi, fixtureApi, recording, read, comments, pool, POOL };
