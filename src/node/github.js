// Reading a repository's cards from GitHub (node only). Few requests, and fast:
// - the open issues of the card label and of the milestone label, page by page;
// - the blockers only of the issues whose summary counts an open blocker, and not of done cards; up to POOL at once;
// - the comments only of the cards whose guards read them (sent back, input blessed), and, through `comments`, of
//   the card pull is about to give (a run may have stopped on it);
// - the issues of other repositories that block a card, or wait on one, with their own links (card #12);
// - each answer is kept in a saved copy (src/node/cache.js); the next run asks with If-None-Match, and GitHub's
//   "304 Not Modified" costs no request of the rate limit, which the page shares;
// - the blockers and the comments of a card that the list shows unchanged come from the saved copy with no request.
// One card (`readCard`) costs its issue, its comments and the chain of its open blockers, never the lists.
// Token: GH_TOKEN, else GITHUB_TOKEN, else `gh auth token`. Requests go through the one door (door.js).
// Tests use a recorded fixture, never the network.
const def = require('../definition.js');
const card = require('../card.js');
const plan = require('../plan.js');
const door = require('./door.js');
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

// A REST door for the reader: (method, path) -> the parsed answer (door.js). `opts.cache` (get/set) makes GET requests
// conditional; `opts.fetch` replaces the transport.
const restApi = (token, opts = {}) => door.github({ token, cache: opts.cache, fetchImpl: opts.fetch });

// A door that answers from a recording: { responses: { "GET <path>": answer } }. Paths match without regard to case,
// as GitHub's do (refs are in lower case, src/ref.js). An issue of a recorded list answers for itself; one that no
// list of its repository holds is a 404.
function fixtureApi(fixture) {
  const lower = new Map(Object.keys(fixture.responses).map((k) => [k.toLowerCase(), k]));
  const listed = (one, all) => all.map((k) => fixture.responses[k].find((i) => i.number === Number(one[2]))).find(Boolean);
  return async function api(method, path) {
    const key = lower.get((method + ' ' + path).toLowerCase());
    const one = !key && method === 'GET' && /^(repos\/[^/]+\/[^/]+\/issues)\/(\d+)$/i.exec(path);
    const lists = one ? [...lower.keys()].filter((k) => k.startsWith(`get ${one[1].toLowerCase()}?`)).map((k) => lower.get(k)) : [];
    if (lists.length) {
      const i = listed(one, lists);
      if (i) return i;
      throw Object.assign(new Error(`the recording answers 404 to ${method} ${path}; expected an open card or milestone; remedy: check the number`), { status: 404 });
    }
    if (!key) throw new Error(`the fixture holds no answer to ${method} ${path}; expected a recording of every request; remedy: record the fixture again (test/fixtures/record.js)`);
    return fixture.responses[key];
  };
}

// A door that records what another door answers, into `into.responses`.
function recording(api, into) {
  into.responses = into.responses || {};
  return async function rec(method, path, body, keep) {
    const a = await api(method, path, body, keep);
    into.responses[method + ' ' + path] = a;
    return a;
  };
}

// `keep` (door.js): when a saved answer is good without a request.
async function paged(api, path, keep) {
  const out = [];
  for (let page = 1; ; page++) {
    const batch = (await api('GET', `${path}${path.includes('?') ? '&' : '?'}per_page=${PAGE}&page=${page}`, undefined, keep)) || [];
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

const readsComments = new Set(['sent-back', 'input-blessed']);
// At most this many issues of other repositories are read for one plan; a plan that reaches more says so (`partial`).
const FOREIGN = 60;

const openRefs = (list, home) => list.filter((b) => b.state === 'open').map((b) => R.make(R.repoOfIssue(b) || home, b.number));
const issuePath = (r) => `repos/${R.repoOf(r)}/issues/${R.numberOf(r)}`;
const linksOf = (i) => i.issue_dependencies_summary || {};
// An unchanged issue: the same time of change and the same counts. No time: nobody can say, so the answer is asked. Some
// changes show in neither (an edited comment, two cards that exchange their blockers), so a mark holds for one day.
const markOf = (i, ...counts) => (i.updated_at ? [new Date().toISOString().slice(0, 10), i.updated_at, ...counts].join(' ') : null);

function named(repo) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) throw new Error(`the repository "${repo}" is no owner/name; expected like mb-89/SE; remedy: --repo <owner>/<name>`);
  return repo.toLowerCase();
}

const blockersOf = async (api, r, keep) => openRefs(await paged(api, `${issuePath(r)}/dependencies/blocked_by`, keep), R.repoOf(r));

// A card from its issue `i`, with what the issue does not hold: its open blockers, and its comments where a guard reads
// them. `keep(i)` says when the saved blockers are good (door.js).
async function cardOf(api, i, repo, keep) {
  const r = R.make(repo, i.number);
  const open = i.state !== 'closed';
  const more = { repo };
  if (open && linksOf(i).blocked_by > 0) more.blockedBy = await blockersOf(api, r, keep && keep(i));
  if (readsComments.has(card.stateOf(card.labelsOf(i), open))) {
    const mark = markOf(i, i.comments);
    more.comments = i.comments ? await paged(api, `${issuePath(r)}/comments`, mark && { mark }) : [];
  }
  return card.fromIssue(i, more);
}

// An issue read by its ref: { i, c }. One this token cannot read still blocks: it is an open issue that is no card, and
// `unread` names it. A limit or a lost connection says nothing of the issue, so it ends the read.
async function one(api, r, unread) {
  let i;
  try {
    i = await api('GET', issuePath(r));
  } catch (e) {
    if (e.passing) throw e;
    unread.push(r);
    i = { number: R.numberOf(r), state: 'open', title: '', labels: [] };
  }
  return { i, c: await cardOf(api, i, R.repoOf(r)) };
}

// One card or milestone (a number of `repo`, or a ref) and every open blocker it waits on, directly or through others:
// what its guards and its filters read, and nothing else of the plan. `linked`: an open issue waits on it.
async function readCard(repo, api, x, { role } = {}) {
  const home = named(repo);
  const r = R.ref(x, home);
  const none = () => new Error(`${R.short(r, home)} is no card or milestone of ${R.repoOf(r)}; expected an issue labelled as one; remedy: check the number and --repo`);
  let i;
  try {
    i = await api('GET', issuePath(r));
  } catch (e) {
    throw e.status === 404 ? none() : e;
  }
  const c = await cardOf(api, i, R.repoOf(r));
  if (i.pull_request || c.kind === 'issue') throw none();
  // Whether a run stopped on the card holds only the runner back.
  if (role === 'runner') await comments(repo, api, c);
  const cards = new Map([[r, c]]);
  const unread = [];
  for (let todo = c.blockedBy; todo.length;) {
    const got = await pool(todo, POOL, (b) => one(api, b, unread));
    for (const g of got) cards.set(g.c.ref, g.c);
    todo = [...new Set(got.flatMap((g) => g.c.blockedBy))].filter((b) => !cards.has(b));
  }
  return { repo, api, card: c, linked: linksOf(i).blocking > 0, plan: plan.build([...cards.values()], { repo: home }), unread: unread.sort() };
}

// The open cards and milestones of a repository, as card.js makes them, and the plan over them. The plan crosses
// repositories (card #12): a blocker in another repository is read with its own blockers, a card of another
// repository that waits on one of ours is read with the cards that wait on it, so the urgent path, the cards behind
// and the depth follow them.
async function read(repo, api) {
  const home = named(repo);
  const byNumber = new Map();
  const lists = await Promise.all([def.github.card, def.github.milestone].map((label) => paged(api, `repos/${repo}/issues?state=open&labels=${encodeURIComponent(label)}`)));
  for (const i of lists.flat()) if (!i.pull_request) byNumber.set(i.number, i);
  const issues = [...byNumber.values()].sort((a, b) => a.number - b.number);
  // The saved blockers of an unchanged card are good while each open one is in the lists: a closed one has left them. A
  // new link changes the counts of the card, not its time. A milestone is asked: a plan exchanges cards between two.
  const listed = new Set(issues.map((i) => R.make(home, i.number)));
  const kept = new Map();
  const cards = await pool(issues, POOL, (i) => cardOf(api, i, home, () => {
    const mark = card.labelsOf(i).includes(def.github.card) && markOf(i, linksOf(i).blocked_by, linksOf(i).total_blocked_by);
    if (!mark) return null;
    const keep = { mark, holds: (list) => openRefs(list, home).every((b) => listed.has(b)) };
    kept.set(R.make(home, i.number), keep);
    return keep;
  }));
  const known = new Map(cards.map((c) => [c.ref, c]));

  // The cards of other repositories that wait on ours: a card whose summary counts more open dependents than the
  // home cards that name it has one elsewhere (or an issue that is no card); only then are its dependents read.
  // One blocker exchanged for another changes no count of the card. But then the old one counts fewer cards than name it,
  // or the new one names a card that does not name it: such a card, where it came from the saved copy, is asked.
  const dependents = new Map();
  for (;;) {
    const waits = new Map();
    for (const c of cards) for (const b of c.blockedBy) waits.set(b, (waits.get(b) || 0) + 1);
    const counts = issues.map((i) => [R.make(home, i.number), (linksOf(i).blocking || 0) - (waits.get(R.make(home, i.number)) || 0)]);
    await pool(counts.filter(([r, n]) => n > 0 && !dependents.has(r)), POOL, async ([r]) => {
      dependents.set(r, openRefs(await paged(api, `${issuePath(r)}/dependencies/blocking`), home));
    });
    const left = new Set(counts.filter(([, n]) => n < 0).map(([r]) => r));
    const unnamed = new Set([...dependents].flatMap(([r, refs]) => refs.filter((w) => known.has(w) && !known.get(w).blockedBy.includes(r))));
    const old = cards.filter((c) => (kept.get(c.ref) || {}).used && (unnamed.has(c.ref) || c.blockedBy.some((b) => left.has(b))));
    if (!old.length) break;
    await pool(old, POOL, async (c) => {
      kept.delete(c.ref);
      c.blockedBy = card.sortRefs(await blockersOf(api, c.ref));
    });
  }
  const todo = new Set([...dependents.values()].flat().filter((r) => !known.has(r)));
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
      const { i, c } = await one(api, r, unread);
      const after = c.open && linksOf(i).blocking > 0 ? openRefs(await paged(api, `${issuePath(r)}/dependencies/blocking`), R.repoOf(r)) : [];
      return { c, after };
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

// When a person last changed a label of the card (`labelledAt`, '' for never), read once.
async function labelledAt(repo, api, c) {
  if (c.labelledAt == null) {
    const events = await paged(api, `${issuePath(c.ref || R.make(repo, c.number))}/events`);
    c.labelledAt = events.filter((e) => ['labeled', 'unlabeled'].includes(e.event) && !def.github.bots.includes((e.actor || {}).login)).map((e) => e.created_at || '').sort().pop() || '';
  }
  return c.labelledAt;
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
    const at = await labelledAt(repo, api, c);
    if (at && (c.stopAt === 'unknown' || at > c.stopAt)) Object.assign(c, { stopped: false, stopAt: null });
  }
  return c;
}

module.exports = { token, restApi, fixtureApi, recording, read, readCard, comments, labelledAt, pool, POOL, FOREIGN };
