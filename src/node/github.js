// Reading a repository's cards from GitHub (node only). Few requests, and fast:
// - the open issues of the card label and of the milestone label, page by page;
// - the blockers only of the issues whose summary counts an open blocker, and not of done cards; up to POOL at once;
// - the comments only of the cards whose guards read them (sent back, input blessed), and, through `comments`, of
//   the card pull is about to give (a run may have stopped on it);
// - the issues of other repositories that block a card, or wait on one, with their own links (card #12);
// - each answer is kept in a saved copy (src/node/cache.js); the next run asks with If-None-Match, and GitHub's
//   "304 Not Modified" costs no request of the rate limit, which the page shares.
// Token: GH_TOKEN, else GITHUB_TOKEN, else `gh auth token`. Requests go through the proxy by themselves (https.js).
// Tests use a recorded fixture, never the network.
const def = require('../definition.js');
const card = require('../card.js');
const plan = require('../plan.js');
const https = require('./https.js');
const R = require('../ref.js');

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

// A door that answers from a recording: { responses: { "GET <path>": answer } }. Paths match without regard to case,
// as GitHub's do (refs are in lower case, src/ref.js).
function fixtureApi(fixture) {
  const lower = new Map(Object.keys(fixture.responses).map((k) => [k.toLowerCase(), k]));
  return async function api(method, path) {
    const key = lower.get((method + ' ' + path).toLowerCase());
    if (!key) throw new Error(`the fixture holds no answer to ${method} ${path}; expected a recording of every request; remedy: record the fixture again (test/fixtures/record.js)`);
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
// At most this many issues of other repositories are read for one plan; a plan that reaches more says so (`partial`).
const FOREIGN = 60;

const openRefs = (list, home) => list.filter((b) => b.state === 'open').map((b) => R.make(R.repoOfIssue(b) || home, b.number));
const issuePath = (r) => `repos/${R.repoOf(r)}/issues/${R.numberOf(r)}`;

// The open cards and milestones of a repository, as card.js makes them, and the plan over them. The plan crosses
// repositories (card #12): a blocker in another repository is read with its own blockers, a card of another
// repository that waits on one of ours is read with the cards that wait on it, so the urgent path, the cards behind
// and the depth follow them.
async function read(repo, api) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) throw new Error(`the repository "${repo}" is no owner/name; expected like mb-89/SE; remedy: --repo <owner>/<name>`);
  const home = repo.toLowerCase();
  const byNumber = new Map();
  const lists = await Promise.all([def.github.card, def.github.milestone].map((label) => paged(api, `repos/${repo}/issues?state=open&labels=${encodeURIComponent(label)}`)));
  for (const i of lists.flat()) if (!i.pull_request) byNumber.set(i.number, i);
  const issues = [...byNumber.values()].sort((a, b) => a.number - b.number);
  const cards = await pool(issues, POOL, async (i) => {
    const more = { repo: home };
    const state = card.stateOf(card.labelsOf(i), i.state !== 'closed');
    if (((i.issue_dependencies_summary || {}).blocked_by || 0) > 0) {
      more.blockedBy = openRefs(await paged(api, `repos/${repo}/issues/${i.number}/dependencies/blocked_by`), home);
    }
    if (readsComments.has(state)) more.comments = i.comments ? await paged(api, `repos/${repo}/issues/${i.number}/comments`) : [];
    return card.fromIssue(i, more);
  });
  const known = new Map(cards.map((c) => [c.ref, c]));

  // The cards of other repositories that wait on ours: a card whose summary counts more open dependents than the
  // home cards that name it has one elsewhere (or an issue that is no card); only then are its dependents read.
  const waits = new Map();
  for (const c of cards) for (const b of c.blockedBy) waits.set(b, (waits.get(b) || 0) + 1);
  const todo = new Set();
  const dependents = new Map();
  const counted = issues.filter((i) => ((i.issue_dependencies_summary || {}).blocking || 0) > (waits.get(R.make(home, i.number)) || 0));
  await pool(counted, POOL, async (i) => {
    const refs = openRefs(await paged(api, `repos/${repo}/issues/${i.number}/dependencies/blocking`), home);
    dependents.set(R.make(home, i.number), refs);
    for (const r of refs) if (!known.has(r)) todo.add(r);
  });
  for (const c of cards) for (const b of c.blockedBy) if (!known.has(b) && R.repoOf(b) !== home) todo.add(b);

  // Each issue of another repository: the issue, its open blockers, and the open issues that wait on it.
  let partial = false;
  const foreign = [];
  const unread = [];
  while (todo.size) {
    const batch = [...todo].filter((r) => !known.has(r));
    todo.clear();
    if (foreign.length + batch.length > FOREIGN) {
      partial = true;
      batch.length = Math.max(0, FOREIGN - foreign.length);
    }
    const read = await pool(batch, POOL, async (r) => {
      let i;
      try {
        i = await api('GET', issuePath(r));
      } catch (e) {
        // An issue this token cannot read still blocks: it is an open issue that is no card, and the answer says so.
        unread.push(r);
        return { c: card.fromIssue({ number: R.numberOf(r), state: 'open', title: '', labels: [] }, { repo: R.repoOf(r) }), after: [] };
      }
      const sum = i.issue_dependencies_summary || {};
      const more = { repo: R.repoOf(r) };
      if (i.state !== 'closed' && (sum.blocked_by || 0) > 0) more.blockedBy = openRefs(await paged(api, `${issuePath(r)}/dependencies/blocked_by`), R.repoOf(r));
      const after = i.state !== 'closed' && (sum.blocking || 0) > 0 ? openRefs(await paged(api, `${issuePath(r)}/dependencies/blocking`), R.repoOf(r)) : [];
      // A session worker may take a card of another repository (card #12): its guards read its comments too.
      if (readsComments.has(card.stateOf(card.labelsOf(i), i.state !== 'closed'))) more.comments = i.comments ? await paged(api, `${issuePath(r)}/comments`) : [];
      return { c: card.fromIssue(i, more), after };
    });
    for (const { c, after } of read) {
      known.set(c.ref, c);
      foreign.push(c);
      dependents.set(c.ref, after);
      for (const x of c.blockedBy.concat(after)) if (!known.has(x) && R.repoOf(x) !== home) todo.add(x);
    }
    if (partial) break;
  }
  // A dependent read from the waiting side names its blocker: the edge goes into the dependent's blockedBy.
  for (const [r, after] of dependents) {
    for (const w of after) {
      const c = known.get(w);
      if (c && !c.blockedBy.includes(r)) c.blockedBy = card.sortRefs(c.blockedBy.concat([r]));
    }
  }
  const all = cards.concat(foreign);
  return { repo, cards: all, plan: plan.build(all, { repo: home }), api, partial, unread: unread.sort() };
}

// Reads a card's comments where they are not read yet, and fills the fields that come from them. Where a run stopped
// on the card, its label events too: a label a person changed after the stop lifts it (the person's rule, 21 Dec).
// Only the card pull is about to give the runner costs these requests.
async function comments(repo, api, c) {
  if (!c.comments) {
    const list = c.commentCount ? await paged(api, `${issuePath(c.ref || R.make(repo, c.number))}/comments`) : [];
    Object.assign(c, card.fromComments(list));
  }
  if (c.stopped && !c.stopChecked) {
    c.stopChecked = true;
    const events = await paged(api, `${issuePath(c.ref || R.make(repo, c.number))}/events`);
    const byPerson = events.some((e) => ['labeled', 'unlabeled'].includes(e.event) && !def.github.bots.includes((e.actor || {}).login) && (c.stopAt === 'unknown' || e.created_at > c.stopAt));
    if (byPerson) Object.assign(c, { stopped: false, stopAt: null });
  }
  return c;
}

module.exports = { token, restApi, fixtureApi, recording, read, comments, pool, POOL };
