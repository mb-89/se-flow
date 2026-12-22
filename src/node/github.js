// Reading a repository's cards from GitHub (node only). Few requests, and fast:
// - the open issues of the card label and of the milestone label, page by page;
// - the links between the cards with as few questions as the counts of the lists allow (`linksBetween`); up to POOL at once;
// - the comments only of the cards whose guards read them (sent back, input blessed), and, through `comments`, of
//   the card pull is about to give (a run may have stopped on it);
// - the issues of other repositories that block a card, or wait on one, with their own links (card #12);
// - each answer is kept in a saved copy (src/node/cache.js); the next run asks with If-None-Match, and GitHub's
//   "304 Not Modified" costs no request of the rate limit, which the page shares (a list of links changes with each push: cache.js);
// - the blockers and the comments of a card that the list shows unchanged come from the saved copy with no request.
// One card (`readCard`) costs its issue, its comments and the chain of its open blockers, never the lists.
// Requests go through the one door (door.js), with the token of token.js.
// Tests use a recorded fixture, never the network.
const def = require('../definition.js');
const card = require('../card.js');
const plan = require('../plan.js');
const door = require('./door.js');
const R = require('../ref.js');
const { idOf } = require('../acts.js');
const { named } = require('../blockers.js');

const PAGE = 100;
const POOL = 20;

// A REST door for the reader: (method, path) -> the parsed answer (door.js). `opts.cache` (get/set) makes GET requests
// conditional; `opts.fetch` replaces the transport. `opts.who`: the sign of the token (token.js), so what this token cannot
// read is kept for it alone; `opts.now`: a read of the cards of now takes no such answer from the copy.
const restApi = (token, opts = {}) => Object.assign(door.github({ token, cache: opts.cache, fetchImpl: opts.fetch }), { who: opts.who, now: opts.now });

// A door that answers from a recording: { responses: { "GET <path>": answer } }. Paths match without regard to case,
// as GitHub's do (refs are in lower case, src/ref.js). An issue of a recorded list answers for itself; one that no
// list of its repository holds is a 404. Where the recording lacks the issues that wait on a listed one, its answers to
// blocked_by tell them.
function fixtureApi(fixture) {
  const lower = new Map(Object.keys(fixture.responses).map((k) => [k.toLowerCase(), k]));
  const listed = (one, all) => all.map((k) => fixture.responses[k].find((i) => i.number === Number(one[2]))).find(Boolean);
  const listsOf = (issues) => [...lower.keys()].filter((k) => k.startsWith(`get ${issues.toLowerCase()}?`)).map((k) => lower.get(k));
  const waitersOn = (issues, r) => [...lower].map(([k, key]) => [/^get (.+\/issues)\/(\d+)\/dependencies\/blocked_by\?/.exec(k), key])
    .filter(([m, key]) => m && m[1] === issues.toLowerCase() && openRefs(fixture.responses[key], r.split('#')[0]).includes(r))
    .map(([m]) => listed(m, listsOf(issues))).filter(Boolean);
  return async function api(method, path) {
    const key = lower.get((method + ' ' + path).toLowerCase());
    const one = !key && method === 'GET' && /^(repos\/[^/]+\/[^/]+\/issues)\/(\d+)$/i.exec(path);
    const lists = one ? listsOf(one[1]) : [];
    if (lists.length) {
      const i = listed(one, lists);
      if (i) return i;
      throw Object.assign(new Error(`the recording answers 404 to ${method} ${path}; expected an open card or milestone; remedy: check the number`), { status: 404 });
    }
    const waiting = !key && /^repos\/([^/]+\/[^/]+)\/issues\/(\d+)\/dependencies\/blocking\?per_page=100&page=1$/i.exec(path);
    if (waiting && listsOf(`repos/${waiting[1]}/issues`).length) return waitersOn(`repos/${waiting[1]}/issues`, R.make(waiting[1], waiting[2]));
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
// `read` sees an exchange at the other end of the link. `readCard` has one end only, and a claim acts on it: where a blocker closes and another one
// comes, the time and the counts stay, and the saved list names the closed one alone. So it asks for the links without a mark.
const today = () => new Date().toISOString().slice(0, 10);
const markOf = (i, ...counts) => (i.updated_at ? [today(), i.updated_at, ...counts].join(' ') : null);
// The mark of links that other issues told. Such an answer has no ETag, so to ask again costs a request; and a changed text
// or label is no changed link. So the time does not count, only the day and the counts; a read of now looks at the time too
// (`told` of each blocker), as what then acts by itself may not start behind the wrong one.
const markOfTold = (i) => ['told', today(), linksOf(i).blocked_by, linksOf(i).total_blocked_by].join(' ');

function homeOf(repo) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) throw new Error(`the repository "${repo}" is no owner/name; expected like mb-89/SE; remedy: --repo <owner>/<name>`);
  return repo.toLowerCase();
}

const blockersPath = (r) => `${issuePath(r)}/dependencies/blocked_by`;
const blockersOf = async (api, r, keep) => openRefs(await paged(api, blockersPath(r), keep), R.repoOf(r));
const waitersOf = async (api, r) => openRefs(await paged(api, `${issuePath(r)}/dependencies/blocking`), R.repoOf(r));

// Whether an issue that no list holds is open. One that this token cannot read counts as open: nobody knows better.
async function isOpen(api, r) {
  try { return ((await api('GET', issuePath(r))) || {}).state !== 'closed'; } catch (e) { if (e.passing) throw e; return true; }
}

// The `n` comments of a card that changed last at `updated_at`.
async function commentsOf(api, r, updated_at, n) {
  const mark = markOf({ updated_at }, n);
  return n ? paged(api, `${issuePath(r)}/comments`, mark && { mark }) : [];
}

// A card from its issue `i`, with what the issue does not hold: its open blockers (`blockedBy`, where the caller knows
// them), and its comments where a guard reads them.
async function cardOf(api, i, repo, blockedBy) {
  const r = R.make(repo, i.number);
  const open = i.state !== 'closed';
  const more = { repo };
  if (blockedBy) more.blockedBy = blockedBy;
  else if (open && linksOf(i).blocked_by > 0) more.blockedBy = await blockersOf(api, r);
  if (readsComments.has(card.stateOf(card.labelsOf(i), open))) more.comments = await commentsOf(api, r, i.updated_at, i.comments);
  return card.fromIssue(i, more);
}

// An issue read by its ref: { i, c }. One this token cannot read still blocks: it is an open issue that is no card, and
// `unread` names it; the saved copy keeps that for the hour and for this token, as such an answer costs a request each time.
// Only what GitHub refused is kept so: a limit or a lost connection says nothing of the issue, so it ends the read, and after
// any other fault the next read asks again.
const REFUSED = [403, 404, 410];
async function one(api, r, unread) {
  const mark = `unread ${new Date().toISOString().slice(0, 13)} ${api.who || ''}`;
  let i = api.saved && !api.now && api.saved(issuePath(r), { mark });
  try {
    i = i || await api('GET', issuePath(r));
  } catch (e) {
    if (e.passing) throw e;
    i = { number: R.numberOf(r), state: 'open', title: '', labels: [], unread: true };
    if (api.save) api.save(issuePath(r), i, REFUSED.includes(e.status) ? mark : 'no answer');
  }
  if (i.unread) unread.push(r);
  return { i, c: await cardOf(api, i, R.repoOf(r)) };
}

// One card or milestone (a number of `repo`, or a ref) and every open blocker it waits on, directly or through others:
// what its guards and its filters read, and nothing else of the plan. `linked`: an open issue waits on it.
async function readCard(repo, api, x, { role } = {}) {
  const home = homeOf(repo);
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

// The open blockers of the listed `issues`, as a Map from ref to refs. `known` holds those that the saved copy gave. A link
// shows at both of its ends, and the lists count the links of each end. So the issue with the most links that are not known
// yet is asked first, whichever end it is, and an issue whose blockers are all known is not asked. The recorded plan with
// 153 blocked cards takes 84 questions. `ask(ref)` asks for the blockers of one issue; `waiters` gets each answer of a
// blocker: ref -> the refs that wait on it.
async function linksBetween(api, home, issues, known, ask, waiters) {
  const by = new Map(known);
  const all = issues.map((i) => ({ r: R.make(home, i.number), waits: linksOf(i).blocked_by || 0, blocks: linksOf(i).blocking || 0 }));
  const left = ({ r, waits }) => (known.has(r) ? 0 : Math.max(0, waits - (by.get(r) || []).length));
  for (;;) {
    let open = all.reduce((n, x) => n + left(x), 0);
    if (!open) return by;
    const named = new Map();
    for (const refs of by.values()) for (const b of refs) named.set(b, (named.get(b) || 0) + 1);
    const ends = [
      ...all.map((x) => ({ r: x.r, n: left(x) })),
      ...all.filter((x) => !waiters.has(x.r)).map((x) => ({ r: x.r, n: x.blocks - (named.get(x.r) || 0), blocker: true })),
    ].filter((e) => e.n > 0).sort((a, b) => b.n - a.n);
    // One round asks for no more links than are open; a blocker is worth a question from two links on.
    const round = [];
    for (const e of ends) {
      if (round.length === POOL || open <= 0) break;
      if (e.blocker && Math.min(e.n, open) < 2) continue;
      round.push(e);
      open -= e.n;
    }
    const got = await pool(round, POOL, (e) => (e.blocker ? waitersOf(api, e.r) : ask(e.r)));
    round.forEach((e, k) => {
      if (e.blocker) waiters.set(e.r, got[k]);
      else { known.set(e.r, got[k]); by.set(e.r, got[k]); }
    });
    for (const [b, refs] of waiters) {
      for (const w of refs) if (!known.has(w) && !(by.get(w) || []).includes(b)) by.set(w, (by.get(w) || []).concat([b]));
    }
  }
}

// The open cards and milestones of a repository, as card.js makes them, and the plan over them. The plan crosses
// repositories (card #12): a blocker in another repository is read with its own blockers, a card of another
// repository that waits on one of ours is read with the cards that wait on it, so the urgent path, the cards behind
// and the depth follow them.
async function read(repo, api) {
  const home = homeOf(repo);
  const byNumber = new Map();
  const lists = await Promise.all([def.github.card, def.github.milestone].map((label) => paged(api, `repos/${home}/issues?state=open&labels=${encodeURIComponent(label)}`)));
  for (const i of lists.flat()) if (!i.pull_request) byNumber.set(i.number, i);
  const issues = [...byNumber.values()].sort((a, b) => a.number - b.number);
  // The saved blockers of an unchanged card are good while each open one is in the lists: a closed one has left them. They
  // are good for another token too, as the lists show that it reads this repository, but only where they are as many as the
  // card counts: a token is not told of a blocker it cannot read. A new link changes the counts of the card, not its time.
  // A milestone is asked: a plan exchanges cards between two.
  const listed = new Set(issues.map((i) => R.make(home, i.number)));
  const marks = new Map(issues.map((i) => [R.make(home, i.number), card.labelsOf(i).includes(def.github.card) ? markOf(i, linksOf(i).blocked_by, linksOf(i).total_blocked_by) : null]));
  const holds = (i) => (list) => { const refs = openRefs(list, home); return refs.length === linksOf(i).blocked_by && refs.every((b) => listed.has(b)); };
  const toldHolds = (i) => (list) => holds(i)(list) && (!api.now || list.every((b) => b.told === i.updated_at));
  const firstPage = (r) => `${blockersPath(r)}?per_page=${PAGE}&page=1`;
  const kept = new Map();
  for (const i of api.saved ? issues.filter((x) => linksOf(x).blocked_by > 0 && linksOf(x).blocked_by < PAGE) : []) {
    const r = R.make(home, i.number);
    const list = marks.get(r) && (api.saved(firstPage(r), { mark: marks.get(r), holds: holds(i) }) || api.saved(firstPage(r), { mark: markOfTold(i), holds: toldHolds(i) }));
    if (list) kept.set(r, openRefs(list, home));
  }
  const dependents = new Map();
  const asked = new Set(kept.keys());
  // A card's text names its blockers too. Where it names as many open ones of the lists as GitHub counts for the card, nothing is asked:
  // GitHub's counts at the other ends check it below, like a saved answer, and where they differ the card is asked. So the links decide, never the text.
  const byId = new Map(issues.map((i) => [idOf(i), R.make(home, i.number)]));
  for (const i of issues) {
    const r = R.make(home, i.number);
    if (!linksOf(i).blocked_by || kept.has(r) || !marks.get(r)) continue;
    const { refs, ids } = named(i.body, home);
    const open = [...new Set([...refs, ...ids.map((x) => byId.get(x))])].filter((b) => listed.has(b));
    if (open.length === linksOf(i).blocked_by) kept.set(r, open);
  }
  const ask = (r) => { asked.add(r); return blockersOf(api, r, marks.get(r) && { mark: marks.get(r), holds: holds(byNumber.get(R.numberOf(r))) }); };
  const blockers = await linksBetween(api, home, issues, new Map(kept), ask, dependents);
  // The blockers that others told are saved like an answer, so the next read asks nothing for them.
  for (const i of api.save ? issues : []) {
    const r = R.make(home, i.number);
    const refs = blockers.get(r);
    if (!refs || asked.has(r) || !marks.get(r) || refs.length >= PAGE) continue;
    api.save(firstPage(r), refs.map((b) => ({ number: R.numberOf(b), state: 'open', told: i.updated_at, repository_url: `https://api.github.com/repos/${R.repoOf(b)}` })), markOfTold(i));
  }
  const cards = await pool(issues, POOL, (i) => cardOf(api, i, home, blockers.get(R.make(home, i.number)) || []));
  const known = new Map(cards.map((c) => [c.ref, c]));

  // The cards of other repositories that wait on ours: a card whose summary counts more open dependents than the
  // home cards that name it has one elsewhere (or an issue that is no card); only then are its dependents read.
  // One blocker exchanged for another changes no count of the card. But then the old one counts fewer cards than name it,
  // or the new one names a card that does not name it: such a card, where it came from the saved copy, is asked.
  for (;;) {
    const waits = new Map();
    for (const c of cards) for (const b of c.blockedBy) waits.set(b, (waits.get(b) || 0) + 1);
    const counts = issues.map((i) => [R.make(home, i.number), (linksOf(i).blocking || 0) - (waits.get(R.make(home, i.number)) || 0)]);
    await pool(counts.filter(([r, n]) => n > 0 && !dependents.has(r)), POOL, async ([r]) => {
      dependents.set(r, await waitersOf(api, r));
    });
    const left = new Set(counts.filter(([, n]) => n < 0).map(([r]) => r));
    const unnamed = new Set([...dependents].flatMap(([r, refs]) => refs.filter((w) => known.has(w) && !known.get(w).blockedBy.includes(r))));
    const old = cards.filter((c) => kept.has(c.ref) && (unnamed.has(c.ref) || c.blockedBy.some((b) => left.has(b))));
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
      const after = c.open && linksOf(i).blocking > 0 ? await waitersOf(api, r) : [];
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
  const linked = new Set(issues.filter((i) => linksOf(i).blocking > 0).map((i) => R.make(home, i.number)));
  return { repo, cards: all, linked, plan: plan.build(all, { repo: home }), api, partial, unread: unread.sort() };
}

// When a person last changed a label of the card (`labelledAt`, '' for never), read once.
async function labelledAt(repo, api, c) {
  if (c.labelledAt == null) {
    const mark = markOf({ updated_at: c.updatedAt });
    const events = await paged(api, `${issuePath(c.ref || R.make(repo, c.number))}/events`, mark && { mark });
    c.labelledAt = events.filter((e) => ['labeled', 'unlabeled'].includes(e.event) && !def.github.bots.includes((e.actor || {}).login)).map((e) => e.created_at || '').sort().pop() || '';
  }
  return c.labelledAt;
}

// Reads a card's comments where they are not read yet, and fills the fields that come from them. Where a run stopped
// on the card, its label events too: a label a person changed after the stop lifts it (the person's rule, 21 Dec).
// Only the card pull is about to give the runner costs these requests.
async function comments(repo, api, c) {
  if (!c.comments) Object.assign(c, card.fromComments(await commentsOf(api, c.ref || R.make(repo, c.number), c.updatedAt, c.commentCount)));
  if (c.stopped && !c.stopChecked) {
    c.stopChecked = true;
    const at = await labelledAt(repo, api, c);
    if (at && (c.stopAt === 'unknown' || at > c.stopAt)) Object.assign(c, { stopped: false, stopAt: null });
  }
  return c;
}

module.exports = { restApi, fixtureApi, recording, read, readCard, comments, isOpen, labelledAt, pool, POOL, FOREIGN };
