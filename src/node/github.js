// Reading a repository's cards from GitHub (node only). Few requests: the open issues of the card label and of the
// milestone label, page by page; the blockers only of the issues that count an open blocker; the comments only of
// the cards whose guards read them (sent back, input blessed). The rate limit is shared with the page.
// Token: GH_TOKEN, else GITHUB_TOKEN, else `gh auth token`. Tests use a recorded fixture, never the network.
const def = require('../definition.js');
const card = require('../card.js');
const plan = require('../plan.js');

const PAGE = 100;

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

// A REST door: (method, path) -> the parsed answer. Tries a passing error (502, 503, 504) twice more.
function restApi(tok) {
  return async function api(method, path) {
    for (let attempt = 1; ; attempt++) {
      const r = await fetch('https://api.github.com/' + path, {
        method,
        headers: { Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'se-flow' },
      });
      if ([502, 503, 504].includes(r.status) && attempt < 3) continue;
      const text = await r.text();
      if (!r.ok) throw new Error(`GitHub answered ${r.status} to ${method} ${path}: ${text.slice(0, 200)}; expected 200; remedy: check the token's access to the repository`);
      return text.trim() ? JSON.parse(text) : null;
    }
  };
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

// The open cards and milestones of a repository, as card.js makes them, and the plan over them.
async function read(repo, api) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) throw new Error(`the repository "${repo}" is no owner/name; expected like mb-89/SE; remedy: --repo <owner>/<name>`);
  const byNumber = new Map();
  for (const label of [def.github.card, def.github.milestone]) {
    for (const i of await paged(api, `repos/${repo}/issues?state=open&labels=${encodeURIComponent(label)}`)) {
      if (!i.pull_request) byNumber.set(i.number, i);
    }
  }
  const issues = [...byNumber.values()].sort((a, b) => a.number - b.number);
  const readsComments = new Set(['sent-back', 'input-blessed']);
  const cards = [];
  for (const i of issues) {
    const more = {};
    if (((i.issue_dependencies_summary || {}).blocked_by || 0) > 0) {
      const found = await paged(api, `repos/${repo}/issues/${i.number}/dependencies/blocked_by`);
      more.blockedBy = found.filter((b) => b.state === 'open').map((b) => b.number);
    }
    const state = card.stateOf(card.labelsOf(i), i.state !== 'closed');
    if (readsComments.has(state)) more.comments = i.comments ? await paged(api, `repos/${repo}/issues/${i.number}/comments`) : [];
    cards.push(card.fromIssue(i, more));
  }
  return { repo, cards, plan: plan.build(cards) };
}

module.exports = { token, restApi, fixtureApi, recording, read };
