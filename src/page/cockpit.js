// The page (SPEC R5.d): SE's cockpit, moved into flow.html. It shows the person's queues from the GitHub issues of one
// or more repositories and writes the person's answers back. The markup and the styles are in src/page/index.html.
// Its parts: the checks (src/template/checks.js, on labels: page-checks.js), the order (order.js), the writes
// (outbox.js), the saved cards (store.js) and the dictation (dictate.js). The rest is here, as one closure, as it was.
'use strict';
const SEChecks = require('./page-checks.js');
const ORDER = require('./order.js');
const { listTable } = require('./list.js');
const LINKS = require('./links.js');
const { guardTaps } = require('./aim.js');
const ACTS = require('../acts.js');
const FORWARD = require('../forward.js');
const TRAVEL = require('../travel.js');
const STORE = require('./store.js');
const ANSWERS = require('../answers.js');
const REPLIES = require('./replies.js');
const VERSION_ORDER = require('../version-order.js');
const FINISHED = require('./done.js');
const { fitTable } = require('./table.js');
const { firstWords } = require('../template/versions.js');
const READER = require('../template/reader.js');
const { statistics } = require('./statistics.js');
const { roadMap } = require('./road.js');
const { planDone } = require('./plan-done.js');
const { phaseOf } = require('../road.js');
const PLAN = require('../plan.js');
const { front, chapter: chapterOf } = require('../body.js');
const OUTBOX = require('./outbox.js');
const { takeBack } = require('./take-back.js');
const { pieces } = require('./pieces.js');
const sha256 = require('../sha256.js');
const SETTINGS = require('../settings.js');
const { reworkPhase } = require('../engine.js');
const { forHuman, reviewOf, setsOf } = require('../card.js');
const { firstOf, NOT_SAID } = require('../provisional.js');
const { repoList, parseRepos, repoName, REPO_RE } = require('./repo-list.js');
const SETUP = require('./repo-setup.js');
const R = require('../ref.js');
const TRACE = require('./trace.js');
const RECORDS = require('../template/records.js');
const CALLS = require('../calls.js');
const RUNS = require('../red-runs.js');
const { LABEL_COLOR } = require('../parts.js');
const VERSION = require('../version.js');
const { LABEL, PACKAGE, MILESTONE, PARKED, URGENT, ITER, WITH_PERSON, PROVISIONAL, PERSONS } = require('./labels.js');
const STREAMS = require('../streams.js');
const { streamMap, partOf } = require('./stream-map.js');
const YAML = require('../yaml.js');
const { iterationsOf } = STREAMS;
const N = require('../statistics.js');

function startCockpit() {
  // ---------- Settings and storage ----------
  const KEY = { tokens: 'se-flow.tokens', tokenFor: 'se-flow.token-for', token: 'se-flow.token', noTokens: 'se-flow.tokens-forgotten', repos: 'se-flow.repos', removed: 'se-flow.repos-removed', setup: 'se-flow.setup', pieces: 'se-flow.pieces.4', piecesSeen: 'se-flow.pieces-seen', piecesMade: 'se-flow.pieces-made', oldRepo: 'se-flow.repo', iter: 'se-flow.iter', interval: 'se-flow.interval', outbox: 'se-flow.outbox', typed: 'se-flow.typed', list: 'se-flow.list', calls: 'se-flow.calls', planDone: 'se-flow.plan-done', runs: 'se-flow.runs' };
  // The page keeps its own store. Only the token of SE's cockpit is taken over, so nobody is asked for it again. It is
  // the one other name that a cockpit ever kept a token under, and the pages of one origin share the storage.
  const OLD_TOKEN = 'se-cockpit.token';
  // The tokens (PLAN.md "Hosting"): a list the person pastes into, in order, never saying which repository a token is
  // for. The page finds that itself: per repository, the first token GitHub lets in, remembered in KEY.tokenFor.
  // The page's own version: se-flow's (package.json). A newer version on se-flow's main gets an asterisk (SE DEC-U69).
  const PAGE_VERSION = VERSION.version;
  const SOURCE = { repo: 'mb-89/se-flow', ref: 'main', path: 'package.json' };
  // The estimate calibration, in Git in each repository (DEC-U72). The page reads it; the integrator writes it.
  const CALIBRATION = '.se/calibration.yaml';
  function load(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  // Whether the browser kept it: its storage may be blocked, or full.
  function store(k, v) { try { if (v == null || v === '') localStorage.removeItem(k); else localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  const loadJson = (k, empty) => { try { const v = JSON.parse(load(k) || 'null'); return v == null ? empty : v; } catch (e) { return empty; } };
  // The list of tokens. The old single token of this page is read as its first entry, once. An empty list takes the one
  // of SE's cockpit, whatever emptied it, except the person: "Forget tokens", or Remove of the last one.
  let given = [];                  // for a browser that keeps nothing
  function tokens() {
    const kept = loadJson(KEY.tokens, given);
    let list = (Array.isArray(kept) ? kept : []).filter((t) => typeof t === 'string' && t);
    const own = load(KEY.token);
    const theirs = !list.length && !load(KEY.noTokens) ? load(OLD_TOKEN) : null;
    const old = own || theirs;
    if (old) {
      if (!list.includes(old)) list = [old].concat(list);
      store(KEY.tokens, JSON.stringify(list));
      store(KEY.token, null);
    }
    return list;
  }
  function setTokens(list) {
    given = list;
    store(KEY.tokens, JSON.stringify(list));
    store(KEY.noTokens, list.length ? null : '1');
    // A repository whose token went keeps no mapping.
    const map = tokenMap();
    for (const r of Object.keys(map)) if (!list.includes(map[r])) delete map[r];
    setTokenMap(map);
  }
  const tokenMap = () => loadJson(KEY.tokenFor, {});
  const setTokenMap = (m) => store(KEY.tokenFor, Object.keys(m).length ? JSON.stringify(m) : null);
  // The last four characters, the only part of a token the page shows.
  const tail = (t) => '…' + String(t).slice(-4);
  // The repositories the page shows (SPEC R5.q): one list on this device. A link's #repos=owner/name,owner/name adds to
  // it, but not one that the person removed. An older single setting is still read.
  let listed = null;               // for a browser that keeps nothing
  function repos() { const t = load(KEY.repos); return t == null && listed ? listed : parseRepos(t || load(KEY.oldRepo)).filter((r) => REPO_RE.test(r)); }
  const sameRepo = (a, b) => a.toLowerCase() === b.toLowerCase();
  function setRepos(list) {
    const off = parseRepos(load(KEY.removed)).concat(repos()).filter((r, i, all) => all.indexOf(r) === i && !list.some((x) => sameRepo(x, r)));
    listed = list;
    store(KEY.removed, off.join('\n'));
    store(KEY.repos, list.join('\n'));
    store(KEY.oldRepo, null);
  }

  const DEFAULT_API = 'https://api.github.com';
  // Each repository is asked every 10 s by default; with several, the asks are spread evenly over that time.
  const DEFAULT_POLL_S = 10;
  const { STATES, ANSWERED } = SEChecks;
  const AFTER = { input: { 'bless': LABEL['input-blessed'], 'bless-with-changes': LABEL['input-blessed'], 'send-back': LABEL['sent-back'] },
                  output: { 'bless': LABEL['done'], 'bless-with-changes': LABEL['done'], 'send-back': LABEL['sent-back'] } };

  const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
  // #repos=: what the link names; null without one.
  const LINK_LIST = hash.has('repos') ? parseRepos(hash.get('repos')) : null;
  const LINK_BAD = (LINK_LIST || []).filter((r) => !REPO_RE.test(r));
  {
    const old = repos(), more = (LINK_LIST || []).filter((r) => REPO_RE.test(r) && !old.concat(parseRepos(load(KEY.removed))).some((x) => sameRepo(x, r)));
    if (more.length) setRepos(old.concat(more));
  }
  const linkNote = () => (LINK_BAD.length ? 'The link names ' + LINK_BAD.join(', ') + ', which is no owner/name; it is left out. Fix the link: #repos=owner/name,owner/name.' : '');
  // The view to open: MVP, unless the address names another (#view=queues or #view=plan).
  const START_VIEW = ['mvp', 'queues', 'plan', 'statistics'].includes(hash.get('view')) ? hash.get('view') : 'mvp';
  let api = DEFAULT_API;
  let apiRefused = false;
  let pollFloorMs = 2000;
  if (hash.has('api')) {
    let ok = false;
    try { const u = new URL(hash.get('api')); ok = u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost') && u.pathname === '/'; } catch (e) { ok = false; }
    if (ok) { api = hash.get('api').replace(/\/$/, ''); pollFloorMs = 100; } else { apiRefused = true; }
    // Only with a local test server: the repository and branch of the version check, as owner/name@ref.
    const src = /^([\w.-]+\/[\w.-]+)@(.+)$/.exec(hash.get('src') || '');
    if (ok && src) { SOURCE.repo = src[1]; SOURCE.ref = src[2]; }
  }
  function pollMs() {
    if (pollFloorMs < 2000 && hash.has('poll')) return Math.max(pollFloorMs, Number(hash.get('poll')) || DEFAULT_POLL_S * 1000);
    const s = Number(load(KEY.interval)) || DEFAULT_POLL_S;
    return Math.max(2, s) * 1000;
  }

  // ---------- Elements ----------
  const $ = (s, r) => (r || document).querySelector(s);
  const el = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    for (const k in attrs || {}) { if (k === 'class') e.className = attrs[k]; else if (k === 'text') e.textContent = attrs[k]; else e.setAttribute(k, attrs[k]); }
    for (const c of kids) if (c != null) e.append(c);
    return e;
  };
  // The connection state of the whole page (idle, live, paused, offline, error) is on <body data-conn>. It shows only
  // in the light of each repository (CP1.6): the page has no second light.
  const statusEl = document.body;
  function setConn(state) { if (statusEl.dataset.conn === state) return; statusEl.dataset.conn = state; drawWhere(); drawEmpty(); drawDone(); }
  let emptyRepos = [];
  const banner = $('#banner');
  // The list (SPEC R5.s, src/page/list.js): one table with one level of headers, from the start by the state of the card,
  // which classify() names. A header folds; with no card to show it hides, but the one of the buffer stands. Blocked and Problems start folded.
  const QUEUES = [
    { id: 'waiting', name: 'Waiting for you' },
    { id: 'working', name: 'Being worked on' },
    { id: 'buffer', name: 'Buffer', stands: true },
    { id: 'blocked', name: 'Blocked', closed: true },
    { id: 'problem', name: 'Problems', closed: true },
  ];
  const placed = new Map();        // key -> { rank, c: what classify() says } of each card of the list, as drawn last
  const at = (i) => placed.get(i._key) || { c: {} };
  const table = listTable({ el, root: $('#queues'), state: loadJson(KEY.list, {}), keep: (st) => store(KEY.list, JSON.stringify(st)), changed: (sort) => (sort ? inPlace(render) : render()), last: 'Answer', by: 'status',
    columns: [
      { key: 'rank', label: 'Rank', short: '#', shown: true, unique: true, value: (i) => at(i).rank },
      { key: 'title', label: 'Issue', cls: 'title', shown: true, stays: true, also: 'ticket', value: (i) => i.title,
        // Its number too, so that the filter `issue: 2512` finds it.
        marks: (i) => ['#' + i.number] },
      // By green: the least green first, for the work is there.
      { key: 'shares', label: '%', menu: '% green', name: 'Green, yellow and red lines', cls: 'flow', shown: true, value: (i) => (sharesOf(i) || {}).g, draw: (cell, i) => drawShares(cell, i) },
      { key: 'group', label: 'Group', cls: 'group', shown: true, pick: true, groups: true, value: (i) => groupOf(i) },
      { key: 'status', label: 'Status', pick: true, groups: QUEUES, em: 9, value: (i) => (QUEUES.find((q) => q.id === at(i).c.q) || {}).name,
        also: 'state', marks: (i) => [[PARKED, 'parked'], [URGENT, 'urgent'], [PROVISIONAL, 'provisional']].filter(([l]) => labelsOf(i).includes(l)).map(([, word]) => word) },
      { key: 'step', label: 'Step', pick: true, groups: true, value: (i) => stepOf(i) },
      { key: 'repo', label: 'Repository', pick: true, groups: true, em: 10, value: (i) => i._repo },
      { key: 'held', label: 'Held by', pick: true, value: (i) => i.assignee && i.assignee.login },
      { key: 'issue', label: 'Number', em: 7, value: (i) => i.number, text: (i) => '#' + i.number },
      { key: 'time', label: 'Time', em: 7, value: (i) => rowMin(i), text: (i) => (rowMin(i) == null ? '' : fmtMin(rowMin(i))) },
      { key: 'buffer', label: 'Buffer', em: 5, value: (i) => flowOf(i).buf, text: (i) => orUnread(flowOf(i).buf) },
      { key: 'depends', label: 'Dependencies', em: 8, value: (i) => flowOf(i).dep, text: (i) => orUnread(flowOf(i).dep) },
      { key: 'changed', label: 'Last change', em: 11, value: (i) => i.updated_at, text: (i) => new Date(i.updated_at).toLocaleString() },
    ] });
  // The rows of the cards that wait for the person, under whatever header.
  const PIECES = pieces({ el, gh, repoPath, repos, load: () => loadJson(KEY.pieces, {}), store: (it) => store(KEY.pieces, JSON.stringify(it)), seen: () => loadJson(KEY.piecesSeen, []), see: (l) => store(KEY.piecesSeen, JSON.stringify(l)),
    made: () => loadJson(KEY.piecesMade, {}), make: (it) => store(KEY.piecesMade, JSON.stringify(it)), title: (repo, n) => (issues.get(keyOf(repo, n)) || {}).title, changed: pieceCame, walk: () => openView('queues'), writable: () => writeBlock(), wrote: () => lookNow() });
  $('#q-list').prepend(PIECES.root);
  $('#swipe').prepend(PIECES.link);
  const waitingRows = () => [...$('#queues').querySelectorAll('details.item[data-in-queue="waiting"]')];
  const listUnread = el('p', { class: 'meta unread' });
  $('#queues').append(listUnread);

  // ---------- State ----------
  // Each issue is keyed "owner/name#number"; i._repo holds its repository.
  const issues = new Map();        // key -> issue JSON from the list
  const itemEls = new Map();       // key -> <details>
  const rowTexts = new Map();      // key -> [the comment typed in its row on an earlier visit, whether its box is open]
  const opened = new Map();        // key -> {etag, issue} of the copy the person reads
  const proof = new Map();         // key -> {ok, why, etag, updated}
  const repoState = new Map();     // repo -> {headEtag, since, sinceEtag, listAt, pages, error, read, conn, done, doneAt}
  let me = null;                   // token user
  let polls = 0;
  let timer = null;
  let pausedUntil = 0;
  let running = 0;                 // the reads under way: a start, a poll
  let wanted = false;              // somebody asked for a look meanwhile: the next poll comes right after them
  let loading = false;             // a full read runs: the queues fill item by item
  let partial = false;             // the last read stopped on an error: what it had read is still to be drawn in full

  class HttpError extends Error { constructor(status, msg, headers) { super(msg); this.status = status; this.headers = headers; } }

  // A refusal that a rate limit gives: a wait, never a token that does not fit.
  // The secondary limit comes with calls left, and at times with no header at all: then its words say it.
  const rateLimited = (e) => e.status === 429 || (e.status === 403 && (!!(e.headers && (e.headers.get('Retry-After') || e.headers.get('X-RateLimit-Remaining') === '0')) || /rate limit/i.test(e.message)));
  // One GitHub call, with the token of its repository (PLAN.md "Hosting"). A repository without a token yet: each
  // token in order, until GitHub lets one in; that one is remembered for it. A remembered token that GitHub refuses
  // (401, 403) is dropped for that repository, and the others are tried. GitHub answers 404 for a private repository
  // a token cannot see, so while searching, a 404 tries the next token too. No token fits: the last refusal, with
  // noToken set. A call outside a repository (/user) takes the first token GitHub lets in. A file of a repository
  // (/contents/, or with `once`) needs a permission the cockpit's token need not have: it is read with the repository's token (or
  // the first one) alone, and its refusal never changes which token serves the repository. With `any` the other tokens are asked too, and
  // still none is remembered; `of` names the repository where the path does not (GraphQL), and `good` throws where the answer is a refusal.
  const refused = new Set();       // the tokens GitHub knows no more (401)
  async function gh(path, o = {}) {
    if (apiRefused) throw new HttpError(0, 'API address refused');
    if (o.anon) return ghWith(path, o, null);
    const list = tokens();
    const m = /^\/repos\/([^/]+\/[^/?]+)/.exec(path);
    const repo = m ? decodeURIComponent(m[1]) : o.of || null;
    const map = tokenMap();
    const known = repo && list.includes(map[repo]) ? map[repo] : null;
    if (repo && o.any) {
      let last = null;
      for (const t of [...new Set([known, ...list])].filter(Boolean)) {
        try { const a = await ghWith(path, o, t); if (o.good) o.good(a.data); return a; } catch (e) { if (rateLimited(e) || ![401, 403, 404].includes(e.status)) throw e; if (!last || e.status === 403) last = e; }
      }
      throw last || new HttpError(401, 'this browser has no token');
    }
    if (repo && (o.once || /^\/repos\/[^/]+\/[^/]+\/contents\//.test(path))) return ghWith(path, o, known || list[0] || null);
    if (known) {
      try { return await ghWith(path, o, known); } catch (e) {
        if (!(e.status === 401 || e.status === 403) || rateLimited(e)) throw e;
        if (e.status === 401) refused.add(known);
        const now = tokenMap();
        if (now[repo] === known) { delete now[repo]; setTokenMap(now); }
      }
    }
    let last = new HttpError(401, 'this browser has no token');
    for (const t of list.filter((x) => x !== known)) {
      try {
        const r = await ghWith(path, o, t);
        if (repo) { const now = tokenMap(); if (now[repo] !== t) { now[repo] = t; setTokenMap(now); } }
        return r;
      } catch (e) {
        if (e.status === 401) refused.add(t);
        if (rateLimited(e) || !(e.status === 401 || e.status === 403 || (repo && e.status === 404))) throw e;
        last = e;
      }
    }
    if (repo && known && last.status === 401 && !list.every((t) => refused.has(t))) last = new HttpError(403, 'the token that served it was refused, and no other fits', last.headers);
    last.noToken = !!repo;
    throw last;
  }
  // Each call ends: in a train one may never get an answer, nor an error. The calls of an answer are short; a list may take longer.
  const GIVE_UP_MS = pollFloorMs < 2000 && hash.has('giveup') ? Number(hash.get('giveup')) : 20000;
  // Runs f with a signal that aborts after so long; its clock ends with f.
  async function within(ms, f) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
    try { return await f(c.signal); } finally { clearTimeout(t); }
  }
  const ghWith = (path, o, token) => within(o.short ? GIVE_UP_MS : 3 * GIVE_UP_MS, (signal) => askGitHub(path, o, token, signal));
  async function askGitHub(path, o, token, signal) {
    const headers = { 'Accept': o.raw ? 'application/vnd.github.raw+json' : o.media || 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    // No token: a read of a public repository, for one no token reaches.
    if (token) headers['Authorization'] = 'Bearer ' + token;
    if (o.etag) headers['If-None-Match'] = o.etag;
    if (o.body !== undefined) headers['Content-Type'] = 'application/json';
    const lost = (e) => new HttpError(-1, 'network: ' + (signal.aborted ? 'no answer' : e.message));
    let r;
    try {
      r = await fetch(api + path, { signal, method: o.method || 'GET', headers, body: o.body !== undefined ? JSON.stringify(o.body) : undefined, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
    } catch (e) { throw lost(e); }
    // The page's own count (src/calls.js), on this device: { minutes, rate }. It stands nowhere on the page.
    const was = loadJson(KEY.calls, {});
    store(KEY.calls, JSON.stringify({ minutes: CALLS.add(was.minutes || [], { conditional: !!o.etag, unchanged: r.status === 304 }), rate: CALLS.rateOf((h) => r.headers.get(h)) || was.rate }));
    if (r.status === 304) return { status: 304, etag: r.headers.get('ETag') || o.etag };
    if (!r.ok) {
      let msg = r.statusText;
      try { msg = (await r.json()).message || msg; } catch (e) { /* no body */ }
      throw new HttpError(r.status, msg, r.headers);
    }
    // An answer that ends in the middle is a lost one, and no refusal.
    let data = null;
    try { if (r.status !== 204) data = o.raw ? await r.text() : await r.json(); } catch (e) { throw lost(e); }
    return { status: r.status, etag: r.headers.get('ETag'), data, link: r.headers.get('Link') };
  }
  function nextLink(link) { const m = /<([^>]+)>;\s*rel="next"/.exec(link || ''); if (!m) return null; const u = new URL(m[1]); return u.pathname + u.search; }
  function repoPath(repo) { return '/repos/' + repo.split('/').map(encodeURIComponent).join('/'); }
  // A card's key is its ref, as in the commands: in lower case, for GitHub's names are case-blind.
  const keyOf = (repo, n) => R.make(repo, n);
  function rs(repo) { if (!repoState.has(repo)) repoState.set(repo, { headEtag: null, since: null, sinceEtag: null, listAt: 0, pages: null, error: null, read: false, conn: null }); return repoState.get(repo); }

  // ---------- Classification ----------
  const baseLabels = (i) => SEChecks.canon(i.labels.map((l) => (typeof l === 'string' ? l : l.name)));
  // An answer moves its item at once: the page shows the new state label until a poll confirms it.
  const overrides = new Map();     // key -> {id: of the answer, remove, add}
  function labelsOf(i) {
    const ls = baseLabels(i);
    const o = overrides.get(i._key);
    if (!o) return ls;
    const rm = [].concat(o.remove || []), ad = [].concat(o.add || []);
    return ls.filter((l) => !rm.includes(l)).concat(ad.filter((l) => !ls.includes(l)));
  }
  function stateOf(i) { const s = labelsOf(i).filter((l) => STATES.includes(l)); return s; }
  // The iterations of a repository's packages; with live, only those of a package that is not parked.
  function iterations(repo, live) {
    const set = new Set();
    for (const i of issues.values()) {
      if (repo && i._repo !== repo) continue;
      if (live && labelsOf(i).includes(PARKED)) continue;
      for (const n of iterationsOf(labelsOf(i))) set.add(n);
    }
    return [...set].sort((a, b) => a - b);
  }
  // The iteration shown for a repository: the setting, or else the newest one of that repository. A card parked for a
  // later iteration does not make that iteration the newest.
  function currentIter(repo) {
    const s = load(KEY.iter);
    if (s === 'all') return null;
    if (s && /^\d+$/.test(s)) return Number(s);
    const its = iterations(repo, true);
    return its.length ? its[its.length - 1] : null;
  }
  // The newest iteration is the page's own choice, so it hides no card that waits for the person; one they set does.
  function inIter(i, it) {
    return it == null || labelsOf(i).includes(ITER + it) || (!load(KEY.iter) && stateOf(i).some((l) => l === LABEL['wait-input'] || l === LABEL['wait-output']));
  }
  // The header an item stands under; `part` tells its rows apart. The item checks are the shared ones
  // (src/template/checks.js), as `check` runs them.
  function classify(i) {
    // What is done on the provisional branch stands in a list of its own, and asks nothing (SPEC R5.ah).
    if (i.state === 'closed' || PIECES.has(i._repo, i.number)) return { q: 'done' };
    const s = stateOf(i);
    const st = s.length === 1 ? s[0] : null;
    // A blessed design output is done: not checked and never shown, by the integrator (DEC-U76) or by the person (CP1.4).
    if (st === LABEL['done']) return { q: 'done' };
    // A card in the backlog is in no queue of the page: no worker may start it. The plan shows it.
    if (LABEL['backlog'] && st === LABEL['backlog']) return { q: 'done' };
    const why = problemsOf(i);
    // A cut copy with no verdict that fits is not judged: the card is not read yet, never a problem (CP1.17).
    if (!why) return { q: 'pending' };
    if (why.length) return { q: 'problem', why: why.join('; ') };
    if (st === LABEL['wait-input'] || st === LABEL['wait-output']) {
      return { q: 'waiting', st, part: labelsOf(i).includes(PARKED) ? 'parked' : '' };
    }
    if (st === LABEL['design'] || st === LABEL['build']) return { q: 'working', st };
    // The buffer is work a free worker can start now (DEC-U70): an open blocker puts any item under Blocked.
    const blocked = (i.issue_dependencies_summary && i.issue_dependencies_summary.blocked_by) || 0;
    if (ANSWERED[st]) {
      const p = proof.get(i._key);
      // Its answer comment is not read yet (the start reads it a moment later): the item is not shown until then.
      if (!p) return { q: 'pending' };
      if (!p.ok) return { q: 'problem', why: 'state ' + st + ' ' + p.why };
      return blocked > 0 ? { q: 'blocked' } : { q: 'buffer', st, part: st === LABEL['input-blessed'] ? 'blessed' : 'sent-back' };
    }
    return blocked > 0 ? { q: 'blocked' } : { q: 'buffer', st: null, part: 'ready' };
  }

  // ---------- The answer of an answered item (D14): who wrote it is shown, not judged ----------
  // Comments: read with ETags for answered items (who answered) and waiting items (agent replies after the
  // person's latest answer). A read happens only when the issue changed; a 304 is free.
  const ccache = new Map();        // key -> {etag, updated, comments}
  const notes = new Map();         // key -> replies after the person's latest answer, newest first
  async function commentsOf(i, force) {
    const old = ccache.get(i._key);
    if (old && old.updated === i.updated_at && !force) return old.comments;
    // GitHub's list counts the comments: a card with none needs no request.
    if (i.comments === 0) { ccache.set(i._key, { etag: null, updated: i.updated_at, comments: [] }); return []; }
    const base = repoPath(i._repo) + '/issues/' + i.number + '/comments?per_page=100';
    const media = 'application/vnd.github.full+json';
    // The ETag is of the first page alone: once that is full, it says nothing of a new comment.
    const r = await gh(base, { etag: old && old.comments.length < 100 && old.etag, media });
    let comments;
    if (r.status === 304) { comments = old.comments; } else {
      comments = r.data;
      for (let p = nextLink(r.link); p;) { const more = await gh(p, { media }); comments = comments.concat(more.data); p = nextLink(more.link); }
    }
    ccache.set(i._key, { etag: r.etag, updated: i.updated_at, comments });
    return comments;
  }
  // The person's answers in a card's comments, oldest first; and what an agent answered to the note of the latest one,
  // newest first. An answer with no note has none.
  // A yes to a provisional output is one act, though it counts for the design too.
  const personAnswers = (comments) => ANSWERS.records(comments).filter((r) => !r.integrator && r.by !== 'tool' && !(r.design && r.tab === 'input'));
  // Who gave such an answer: a session writes with the token of the person, and its record says so.
  const ENTERED = 'Entered by a session for you';
  const whose = (a, own) => (a.by === 'session' ? ENTERED : own);
  function repliesIn(comments) {
    const last = personAnswers(comments).pop();
    return last && REPLIES.noteOf(last) ? comments.slice(comments.lastIndexOf(last.c) + 1).filter(REPLIES.speaks).reverse() : [];
  }
  // The finds that an agent put on a card since its last hand-in, newest first: the text the person reads does not hold them.
  function findsIn(comments) {
    const at = comments.map(ANSWERS.handedIn).lastIndexOf(true);
    return comments.slice(at + 1).filter((c) => ANSWERS.isFind(c) && ANSWERS.trusted(c)).reverse();
  }
  const saidIn = (comments) => [...new Set([...findsIn(comments), ...repliesIn(comments)])];
  // Comments of one item: who answered (answered items), or the agent's reply after the person's answer (waiting).
  function needsComments(i) {
    const s = stateOf(i);
    if (overrides.has(i._key) || i.state !== 'open' || s.length !== 1 || s[0] === LABEL['done']) return false;
    return s[0] === LABEL['wait-input'] || s[0] === LABEL['wait-output'] || !!ANSWERED[s[0]];
  }
  async function commentTask(i, force) {
    const s = stateOf(i);
    const comments = await commentsOf(i, force);
    if (ANSWERED[s[0]]) {
      const j = SEChecks.judge(comments, s[0]);
      proof.set(i._key, { ok: j.ok, why: j.why, by: j.by, via: j.via, updated: i.updated_at });
    } else notes.set(i._key, saidIn(comments));
  }

  // ---------- Reading and polling (D4) ----------
  function merge(repo, list) {
    // A read that was under way when the person removed the repository.
    if (!repos().includes(repo)) return;
    const st = rs(repo);
    for (const i of list) {
      if (i.pull_request) continue;
      i._repo = repo;
      i._key = keyOf(repo, i.number);
      issues.set(i._key, i);
      // Fresh data after the write ends the local move: GitHub's labels rule from now on, even if an agent has
      // already moved the item on.
      if (overrides.has(i._key) && !outbox.find(i._key)) overrides.delete(i._key);
    }
  }
  const HEAD = (repo) => repoPath(repo) + '/issues?labels=' + encodeURIComponent(PACKAGE) + '&state=all&sort=updated&direction=desc&per_page=1';
  // An error that belongs to one repository: the others go on.
  const repoError = (e) => e.status === 404 || (e.status === 403 && !rateLimited(e)) || (e.status === 401 && !!e.noToken && tokens().length > 1);
  function repoErrorText(e) {
    const remedy = ' Remedy: add a token in the help that covers this repository, with "Issues: Read and write".';
    if (e.status === 404) return 'not found, or no token reaches it (404).' + remedy;
    if (e.status === 401) return 'no token reaches it: GitHub refused each one (401).' + remedy;
    return 'no token reaches it: GitHub refused the access (403: ' + e.message + ').' + remedy;
  }
  // One list of a repository, page by page. Each page is drawn at once. GitHub renders the bodies of a page before it
  // answers, so open items come in small pages: the first rows show sooner. Closed items only count; they come last,
  // 100 to a page. A page costs one point of the rate.
  const PAGE_SIZE = { open: 25, closed: 100 };
  async function readList(repo, state, label) {
    let p = repoPath(repo) + '/issues?labels=' + encodeURIComponent(PACKAGE + (label ? ',' + label : '')) + '&state=' + state + '&per_page=' + (label ? 100 : PAGE_SIZE[state]);
    while (p) {
      const r = await gh(p);
      merge(repo, r.data);
      rs(repo).conn = 'ok';
      renderSoon();
      p = nextLink(r.link);
    }
  }
  // The connection: one head probe. Its ETag is the base of the polls; a change after it shows in the next poll.
  async function probe(repo) {
    const st = rs(repo);
    try {
      const h = await gh(HEAD(repo), { etag: st.headEtag });
      st.conn = 'ok';
      connected();
      if (h.status !== 304) { st.headEtag = h.etag; if (!st.since && h.data[0]) st.since = h.data[0].updated_at; return true; }
      return false;
    } catch (e) {
      if (!repoError(e)) throw e;
      st.error = repoErrorText(e); st.conn = 'error';
      return false;
    } finally { connected(); drawWhere(); }
  }
  async function readRepo(repo) {
    const st = rs(repo);
    for (const k of [...issues.keys()]) if (issues.get(k)._repo === repo) issues.delete(k);
    st.pages = null;
    if (!st.headEtag) { await probe(repo); if (st.error) return; }
    // Open packages only: done work is out of sight (CP1.3).
    await Promise.all([LABEL['wait-input'], LABEL['wait-output']].map((l) => readList(repo, 'open', l)));
    await readList(repo, 'open');
    st.listAt = Date.now();
    await readChanges(repo);
    await readCalibration(repo);
    st.read = true;
    st.error = null;
  }
  // What changed since the last read (SPEC R5.i): the issues of the repository updated since then, whatever their state
  // and labels, so a card that closed or lost its label is seen too. Unchanged, the same ask answers 304 and is free;
  // changed, it answers with the changed issues only. The newest one always comes back, for `since` includes its own
  // second; so after a change it asks once more, for the ETag of the next poll. Returns true when a card changed.
  async function readChanges(repo) {
    const st = rs(repo);
    // The first one asks from an hour back: the open list does not tell what closed in it.
    if (!st.done) {
      st.done = FINISHED.none();
      if (st.since > hourAgo()) { st.since = hourAgo(); st.sinceEtag = null; }
    }
    const changed = await changesOf(repo);
    await readDone(repo);
    return changed;
  }
  // What the agents finished in the last hour (SPEC R5.s, src/page/done.js): the new comments of the repository, one conditional
  // ask, and only where an issue has changed since the last one. A failure costs the number, never the page.
  const hourAgo = () => new Date(Date.now() - CALLS.HOUR).toISOString().slice(0, 19) + 'Z';
  async function readDone(repo) {
    const st = rs(repo), d = st.done, back = hourAgo(), upTo = st.since;
    try {
      if (upTo > back && d.upTo !== upTo) {
        const from = d.since > back ? d.since : back;
        let p = repoPath(repo) + '/issues/comments?since=' + encodeURIComponent(from) + '&sort=updated&direction=asc&per_page=100';
        for (let first = true; p; first = false) {
          const r = await gh(p, { etag: first && d.from === from && d.etag });
          if (r.status === 304) break;
          if (first) Object.assign(d, { since: from, from, etag: r.etag });
          FINISHED.hear(d, repo, r.data);
          for (const c of r.data) if (c.updated_at > d.since) d.since = c.updated_at;
          p = nextLink(r.link);
        }
        d.upTo = upTo;
      }
      st.doneAt = Date.now();
    } catch (e) {
      if (e.status === -1 || rateLimited(e) || e.status === 401) throw e;
      st.doneAt = 0;
    }
    drawDone();
  }
  async function changesOf(repo) {
    const st = rs(repo);
    // No card yet: nothing to count from. The open list is as small as it gets.
    if (!st.since) return openList(repo);
    let changed = false;
    for (let round = 0; round < 3; round++) {
      const from = st.since;
      let p = repoPath(repo) + '/issues?state=all&since=' + encodeURIComponent(from) + '&sort=updated&direction=asc&per_page=100';
      let etag = null;
      for (let first = true; p; first = false) {
        const r = await gh(p, { etag: first && st.sinceEtag });
        if (r.status === 304) return changed;
        if (first) etag = r.etag;
        for (const i of r.data) {
          if (i.updated_at > st.since) st.since = i.updated_at;
          if (i.pull_request) continue;
          const k = keyOf(repo, i.number);
          const old = issues.get(k);
          if (baseLabels(i).includes(PACKAGE)) { FINISHED.see(st.done, k, i); finished.see(repo, i); }
          const card = i.state === 'open' && baseLabels(i).includes(PACKAGE);
          if (!card) { if (old && (old.issue_dependencies_summary || {}).blocking > 0) st.left = true; if (issues.delete(k)) changed = true; overrides.delete(k); if (old || i.state === 'closed') left(k, i); continue; }
          if (!old || overrides.has(k) || old.updated_at !== i.updated_at || old.body !== i.body || old.comments !== i.comments || baseLabels(old).join() !== baseLabels(i).join()) { merge(repo, [i]); changed = true; }
        }
        p = nextLink(r.link);
      }
      st.sinceEtag = st.since === from ? etag : null;
      if (st.sinceEtag) break;
    }
    return changed;
  }
  // The open list with its own ETag, page by page (DEC-U70). A new dependency link does not change an issue's update
  // time, but it changes the list: so the list is asked too, every LIST_MS, and only while a view shows what is
  // blocked. A 304 is free. On a change, the list replaces the repository's items: an item that left it for good goes. Returns
  // true on a change.
  const LIST_MS = pollFloorMs < 2000 && hash.has('list') ? Number(hash.get('list')) : 5 * 60 * 1000;
  // MVP shows a card with no open blocker first, which moves when a blocker closes: then the list is asked soon, else seldom.
  const listDue = (st) => Date.now() - (st.listAt || 0) >= (st.left ? LIST_MS / 5 : readsFew() ? LIST_MS * 6 : LIST_MS);
  async function openList(repo, full) {
    const st = rs(repo);
    const old = st.pages || [];
    const pages = [];
    let changed = false;
    let p = repoPath(repo) + '/issues?labels=' + encodeURIComponent(PACKAGE) + '&state=open&per_page=100';
    for (let n = 0; p; n++) {
      const prev = old[n];
      const r = await gh(p, { etag: !full && prev && prev.etag });
      if (r.status === 304) {
        pages.push(prev);
        p = n + 1 < old.length ? old[n + 1].path : null;
        continue;
      }
      changed = true;
      merge(repo, r.data);
      pages.push({ path: p, etag: r.etag, keys: r.data.filter((i) => !i.pull_request).map((i) => keyOf(repo, i.number)) });
      p = nextLink(r.link);
    }
    if (pages.length !== old.length) changed = true;
    st.pages = pages;
    st.listAt = Date.now();
    st.left = false;
    if (!st.since) for (const i of issues.values()) if (i._repo === repo && !(st.since > i.updated_at)) st.since = i.updated_at;
    if (changed) {
      const open = new Set(pages.flatMap((x) => x.keys));
      // A card that closes while the pages come moves another one to a page already read: one that the list misses goes
      // only when GitHub says so of the card itself.
      for (const [k, i] of [...issues]) {
        if (i._repo !== repo || open.has(k)) continue;
        const now = await gh(repoPath(repo) + '/issues/' + i.number).then((r) => r.data, (e) => { if (e.status === 404 || e.status === 410) return null; throw e; });
        if (now && now.state === 'open' && baseLabels(now).includes(PACKAGE)) merge(repo, [now]);
        else { issues.delete(k); left(k, now); }
      }
    }
    return changed;
  }
  // A start draws as it reads (DEC-U43: the person sees the connection and the queues fill, one item at a time).
  // 1. Connection: the token user and one head probe per repository, all at once. The marks show within a second.
  // 2. The packages that wait for the person, then all open packages, then the closed ones; a draw after each page.
  // 3. Comments, links and events per item, a few at once, in the order of the queues: "Waiting for you" first,
  //    then "Being worked on", then the buffer. Each item is drawn as it comes.
  async function fullRead() {
    issues.clear(); proof.clear(); notes.clear(); repoState.clear(); calFiles.clear(); traces.clear();
    // The answers that are on their way stay in sight.
    for (const k of overrides.keys()) proof.set(k, ownProof());
    computeFlow();
    loading = true;
    document.body.dataset.loading = '1';
    drawWhere();
    try {
      const list = repos();
      const u = gh('/user').then((r) => { me = r.data.login; connected(); const block = writeBlock(); if (block) setBanner(block, 'login'); });
      await Promise.all([u, ...list.map((repo) => probe(repo))]);
      const ok = list.filter((repo) => !rs(repo).error);
      for (const repo of ok) readPieces(repo);
      const each = async (state, labels) => Promise.all(ok.map(async (repo) => {
        try { await Promise.all((labels || [null]).map((l) => readList(repo, state, l))); } catch (e) { if (!repoError(e)) throw e; rs(repo).error = repoErrorText(e); rs(repo).conn = 'error'; }
      }));
      // "Waiting for you" first: its two labels, both at once. Then all open items. Done work is not read.
      await each('open', [LABEL['wait-input'], LABEL['wait-output']]);
      await each('open');
      // What changed while the lists were read (its ETag is the base of the polls), and the calibration file.
      for (const repo of ok) rs(repo).listAt = Date.now();
      await Promise.all(ok.filter((repo) => !rs(repo).error).map((repo) => Promise.all([readChanges(repo), readCalibration(repo)])));
      for (const repo of ok) if (!rs(repo).error) rs(repo).read = true;
      await fillDetails(true);
    } finally {
      loading = false;
      delete document.body.dataset.loading;
    }
  }
  async function poll() {
    timer = null;
    if (running) { outbox.pump(); return schedule(tickMs()); }
    wanted = false;
    if (Date.now() < pausedUntil) return schedule(pausedUntil - Date.now());
    running += 1;
    try {
      await hearOthers();
      let changed = false;
      let last = 304;
      // One repository per tick, in turn; the ticks spread the repositories evenly over the poll interval.
      const list = repos();
      const turn = list.length ? [list[rr++ % list.length]] : [];
      for (const repo of turn) {
        const st = rs(repo);
        try {
          if (!st.read) { await readRepo(repo); changed = true; continue; }
          if (await readChanges(repo)) { last = 200; changed = true; }
          if (listDue(st) && await openList(repo)) { last = 200; changed = true; }
          readPieces(repo);
          if (st.error || st.conn !== 'ok') { st.error = null; st.conn = 'ok'; changed = true; }
        } catch (e) {
          if (!repoError(e)) throw e;
          const t = repoErrorText(e);
          if (st.error !== t) { st.error = t; changed = true; }
        }
      }
      polls += 1;
      statusEl.dataset.polls = String(polls);
      statusEl.dataset.lastStatus = String(last);
      // A card of MVP whose read failed is asked again now that GitHub answers.
      const missed = swMissed;
      if (missed) { swMissed = false; swReadFor = ''; }
      if (changed || partial || linksMissed || missed) { await fillDetails(false); partial = false; render(); saveSoon(); }
      setLive();
      lookAround();
    } catch (e) { partial = true; handleError(e); }
    finally { running -= 1; }
    // The answers wait for no list: each one reads its card itself.
    outbox.pump();
    schedule();
  }
  let rr = 0;
  function tickMs() { return pollMs() / Math.max(1, repos().length); }
  function schedule(ms) { if (timer) clearTimeout(timer); if (!apiRefused && tokens().length) timer = setTimeout(poll, ms != null ? ms : wanted ? 0 : tickMs()); }
  // What a read under way brings may be older than now, and its end sets the time of the next poll.
  function lookNow() { if (running) wanted = true; else schedule(0); }
  function setLive() {
    if (banner.dataset.kind === 'paused' || banner.dataset.kind === 'offline') setBanner('');
    setConn('live');
    info();
  }
  function setBanner(text, kind, chapter) {
    banner.textContent = text;
    banner.dataset.kind = kind || '';
    if (text && chapter) banner.append(' ', el('button', { type: 'button', 'data-help': chapter, text: 'Help: ' + CHAPTERS[chapter] }));
    sayKept();
  }
  // While GitHub cannot be asked: what becomes of the answers that the person gives. Where the browser cannot keep them, always.
  function sayKept() {
    const n = ['paused', 'offline'].includes(banner.dataset.kind) ? outbox.list().length : 0, was = $('.kept', banner);
    const loose = outbox.unkept(), text = loose ? ' This browser has no room to keep your ' + (loose === 1 ? 'answer' : 'answers') + ': leave the page open until ' + (loose === 1 ? 'it is' : 'they are') + ' sent.' : n ? (n === 1 ? ' ' + KEPT : ' Your ' + n + ' answers are kept, and go out by themselves.') : '';
    if (was && was.textContent === text) return;
    if (was) was.remove();
    if (text) banner.append(el('span', { class: 'kept', text }));
  }
  const KEPT = 'Your answer is kept, and goes out by itself.';
  // The row of a card whose answer did not go out at the first try says the same, until it is out.
  function signKept(d, kept) {
    const m = $('.msg', d);
    if (kept === (m.textContent === KEPT)) return;
    m.textContent = kept ? KEPT : '';
    m.className = kept ? 'msg ok' : 'msg';
  }
  // Without a token nothing is asked: the page shows the copy it saved, if there is one (SPEC R5.k).
  function noToken() {
    stop();
    setConn('idle');
    setBanner('', 'token');
    const b = el('button', { type: 'button', text: 'Paste the token' });
    b.addEventListener('click', () => showFirst());
    banner.append(b);
  }
  function handleError(e) {
    if (e.status === 401 && !tokens().length) { noToken(); return; }
    if (e.status === 401) { setConn('error'); stop(); if (!$('#renew').open) $('#renew').showModal(); return; }
    if (rateLimited(e)) {
      const h = e.headers, ra = h && h.get('Retry-After');
      const wait = ra ? Number(ra) || 60 : h && h.get('X-RateLimit-Remaining') === '0' ? Math.max(1, Number(h.get('X-RateLimit-Reset')) - Math.floor(Date.now() / 1000)) : 60;
      pausedUntil = Date.now() + wait * 1000;
      setConn('paused');
      // Its first sentence says it; the rest is about its support and its terms.
      setBanner('GitHub asked the page to wait. Polling is paused for ' + wait + ' s (' + e.message.replace(/\.(\s.*)?$/s, '') + ').', 'paused');
      drawSwipe();
      return;
    }
    if (e.status === 403) {
      setConn('error');
      setBanner('GitHub refused the request (403): ' + e.message + '. Check the token\'s permissions in the help.', 'error');
      return;
    }
    if (e.status === 404) { setConn('error'); setBanner('Not found on GitHub: ' + e.message + '.', 'error', 'problems'); return; }
    if (e.status === -1) {
      setConn('offline');
      setBanner('No connection to GitHub (' + e.message.replace(/^network: /, '') + '). The page tries again.', 'offline', 'browser');
      drawSwipe();
      return;
    }
    setConn('error');
    setBanner('GitHub answered ' + e.status + ': ' + e.message, 'error');
  }
  function stop() { if (timer) clearTimeout(timer); timer = null; }
  function info() {
    statusEl.dataset.intervalMs = String(pollMs());
  }

  // ---------- Rendering ----------
  // A row of the list (SPEC R5.s): folded, it shows the columns that the person chose and the answer buttons; everything
  // else is in the opened row. The row line (CP1.5): a fold button (WAI-ARIA disclosure: aria-expanded, aria-controls), the answer buttons and
  // the comment bubble. The summary itself is out of the tab order and has no role; the fold button does its work.
  // The buttons and the bubble stay in the row line, so they show also when the row is folded.
  let rowSeq = 0;
  function itemEl(i) {
    let d = itemEls.get(i._key);
    if (!d) {
      const id = ++rowSeq;
      d = el('details', { class: 'item', 'data-item': String(i.number), 'data-key': i._key, 'data-repo': i._repo });
      const fold = el('button', { type: 'button', class: 'fold-btn', 'aria-expanded': 'false', 'aria-controls': 'panel-' + id },
        el('small', { class: 'mark' }));
      const ta = el('textarea', { class: 'answer-text', id: 'comment-' + id, rows: '4',
        placeholder: 'Bless with text = bless with these changes. Send back needs the reason here.' });
      const bubble = el('div', { class: 'bubble', id: 'bubble-' + id, role: 'group', 'aria-labelledby': 'bubble-head-' + id },
        el('label', { class: 'bubble-head', id: 'bubble-head-' + id, for: 'comment-' + id, text: 'Your comment' }), ta,
        el('p', { class: 'bubble-ask', 'aria-live': 'polite' }), el('button', { type: 'button', class: 'bubble-close', text: 'Close' }));
      const [text, open] = rowTexts.get(i._key) || ['', false];
      rowTexts.delete(i._key);
      ta.value = text;
      bubble.hidden = !open;
      const sm = el('summary', { tabindex: '-1', role: 'none' }, fold, el('span', { class: 'buttons row-acts', role: 'group', 'aria-label': 'Answer' }), bubble,
        el('div', { class: 'msg', role: 'status' }));
      d.append(sm, el('dl', { class: 'attrs' }), el('div', { class: 'panel', id: 'panel-' + id }));
      // A click on a button, the bubble or the message never folds the row by itself; the fold button folds it.
      sm.addEventListener('click', (e) => {
        // Space or Enter typed in the bubble makes the browser click the summary; that click never folds the row.
        if (e.target === sm && !bubble.contains(document.activeElement)) return;
        e.preventDefault();
        if (e.target.closest('.fold-btn')) d.open = !d.open;
      });
      // Space and Enter in the bubble type text; they never fold the row. Escape closes the bubble.
      for (const t of ['keydown', 'keyup', 'keypress']) bubble.addEventListener(t, (e) => {
        e.stopPropagation();
        if (t === 'keydown' && e.key === 'Escape') { e.preventDefault(); closeBubble(d, true); }
      });
      $('.bubble-close', bubble).addEventListener('click', () => closeBubble(d, true));
      d.addEventListener('toggle', () => { fold.setAttribute('aria-expanded', String(d.open)); if (d.open) { drawAttrs(d); openPanel(d.dataset.key); } else if (d.dataset.inQueue === 'waiting') drawActs(d, true); });
      itemEls.set(i._key, d);
    }
    table.cells($('.fold-btn', d), i);
    return d;
  }
  // The attributes of a card, in its opened row. The first card of the buffer is the next one a free worker takes. A card
  // the API box leaves (sent back twice, a stopped run, or work that needs the person): a cloud session or the
  // integrator takes it, else the person (20 Dec).
  let nextKey = null;
  const HUMAN_WORDS = 'for a human: in a session';
  // Built ahead of the bless of its design (SPEC R5.y): one review takes design, decisions and result. `goesAfter`: the issues whose work must
  // go into the base first (R5.z). `builtOn`: the issues that stand on one: a change of it may change them. null until all links and comments that
  // may name one are read: a part of the list is none.
  const isProvisional = (i) => labelsOf(i).includes(PROVISIONAL);
  const goesAfter = (i) => (isProvisional(i) ? firstOf((ccache.get(i._key) || {}).comments) : []).map((n) => keyOf(i._repo, n)).filter((k) => (issues.get(k) || {}).state === 'open');
  // Those of them that still need a yes.
  const blessWith = (i) => goesAfter(i).map((k) => issues.get(k)).filter((x) => !labelsOf(x).includes(LABEL.done)).map((x) => '#' + x.number);
  const mayStandOn = (k) => { const at = issues.get(k); return at && isProvisional(at) ? [...issues.values()].filter((i) => i.state === 'open' && i !== at && i._repo === at._repo && isProvisional(i)) : []; };
  const builtOn = (k) => {
    if ((LINKS.count(issues.get(k) || {}, 'out') > 0 && !outs.has(k)) || mayStandOn(k).some((i) => (ccache.get(i._key) || {}).updated !== i.updated_at)) return null;
    const linked = ((outs.get(k) || {}).waiting || []).map((x) => x.key);
    return [...issues.values()].filter((i) => i.state === 'open' && (isProvisional(i) || labelsOf(i).includes(LABEL.done)) && (linked.includes(i._key) || (openBlockers.get(i._key) || []).concat(goesAfter(i)).includes(k)))
      .map((i) => (k.startsWith(keyOf(i._repo, '')) ? '' : i._repo) + '#' + i.number).sort();
  };
  const STATE_WORD = { [LABEL['wait-input']]: 'design input', [LABEL['wait-output']]: 'design output', [LABEL['input-blessed']]: 'blessed' };
  function drawAttrs(d) {
    const i = issues.get(d.dataset.key);
    if (!i) return;
    const c = classify(i), pr = proof.get(i._key), m = rowMin(i), f = flowOf(i);
    const state = [STATE_WORD[stateOf(i)[0]] || planState(i)[1]];
    if (forHuman(labelsOf(i))) state.push(HUMAN_WORDS);
    if (isProvisional(i)) state.push('provisional');
    if (i._key === nextKey) state.push('next');
    // The state of a card with no answer says it by itself.
    if (c.q === 'blocked' && ANSWERED[stateOf(i)[0]]) { const n = i.issue_dependencies_summary.blocked_by; state.push(n + ' open ' + (n === 1 ? 'blocker' : 'blockers')); }
    if (c.q === 'buffer' && (i.labels || []).some((l) => (l && l.name || l) === WITH_PERSON)) state.push('for a session or you');
    const rows = [['Problem', c.why], ['State', state.join(' · ')], ['Held by', i.assignee && i.assignee.login],
      ['Answered by', c.q === 'buffer' && pr && pr.by && pr.by + (pr.via ? ' via ' + pr.via : '')],
      ['Issue', el('a', { class: 'num', href: i.html_url || 'https://github.com/' + i._repo + '/issues/' + i.number, target: '_blank', rel: 'noopener noreferrer', text: '#' + i.number })],
      ['Repository', i._repo], ['Time', m != null && fmtMin(m)], ['Buffer', orUnread(f.buf)], ['Dependencies', orUnread(f.dep)],
      ['Bless together with', blessWith(i).join(', ')],
      ['Built on it', (builtOn(i._key) || []).join(', ')],
      ['Last change', new Date(i.updated_at).toLocaleString()]];
    // Drawn again only when a text changes, so a poll never takes the focus from the link.
    const has = rows.filter(([, v]) => v), box = $('.attrs', d), sig = JSON.stringify(has.map(([k, v]) => [k, v.href || v]));
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;
    box.replaceChildren(...has.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', {}, v)]));
  }
  function render() {
    const list = repos();
    drawWhere();
    const buckets = Object.fromEntries(QUEUES.map((q) => [q.id, []]));
    let pending = 0;
    unjudged = 0;
    const iters = new Map(list.map((repo) => [repo, currentIter(repo)]));
    // One queue over all repositories, in plan order: the order of the setting, then group and package id.
    const order = [...issues.values()].sort(planCmp(list));
    for (const i of order) {
      if (!list.includes(i._repo) || !inIter(i, iters.get(i._repo))) continue;
      const c = classify(i);
      if (c.q === 'done') continue;
      if (c.q === 'pending') { pending += 1; if (!readInFull(i)) unjudged += 1; }
      else buckets[c.q].push([i, c]);
    }
    // The order of MVP and of the list (SPEC R5.m): every waiting item, the unparked ones by value, then the parked ones.
    swDeck = reviewOrder(buckets.waiting.map(([i]) => i));
    const waits = new Map(buckets.waiting);
    buckets.waiting = swDeck.map((i) => [i, waits.get(i)]);
    // What a worker can start, and what a blocker still holds: in the order in which workers get it.
    const turn = new Map(workersOrder().map((k, n) => [k, n])), turnOf = ([i]) => (turn.has(i._key) ? turn.get(i._key) : turn.size);
    for (const q of ['buffer', 'blocked']) buckets[q].sort((a, b) => turnOf(a) - turnOf(b));
    const ranked = ORDER.ranked(buckets, ([i]) => labelsOf(i).includes(PARKED));
    placed.clear();
    ranked.forEach(([i, c], n) => placed.set(i._key, { rank: n + 1, c }));
    nextKey = (ranked.find(([i, c]) => c.q === 'buffer' && turn.has(i._key)) || [{}])[0]._key;
    const shown = new Set(), kept = new Set(outbox.list().filter((e) => e.held).map((e) => e.k));
    // A number that is not whole yet says so: 25+.
    const lacking = !allRead() || unjudged > 0;
    for (const g of table.groups(ranked.map(([i]) => i), lacking || pending > 0)) {
      const rows = g.cards.map((i) => itemEl(i));
      table.put($('.items', g.el), rows);
      g.cards.forEach((i, idx) => {
        const d = rows[idx], { c } = at(i);
        // A card that comes into another state arrives folded, also when an agent or a poll moved it.
        // Its panel is drawn again for the new state on the next open: a ticket to answer in "Waiting for you",
        // the answer and the ticket read only elsewhere. A stale panel never stays.
        if (d.dataset.inQueue && d.dataset.inQueue !== c.q) {
          d.open = false;
          const pn = $('.panel', d);
          pn.textContent = '';
          delete pn.dataset.loaded;
          told.delete(pn);
          opened.delete(i._key);
        }
        d.dataset.inQueue = c.q;
        d.dataset.part = c.part || '';
        $('.mark', d).textContent = [c.part === 'parked' && 'parked', isProvisional(i) && 'provisional'].filter(Boolean).join(' · ');
        d.dataset.state = c.st || '';
        d.hidden = !table.lets(i);
        // The answer buttons: only under "Waiting for you". A row that is parked or taken back gets them drawn again.
        drawActs(d, c.q === 'waiting');
        signKept(d, kept.has(i._key));
        shown.add(i._key);
        if (d.open) drawAttrs(d);
        if (d.open && c.q !== 'waiting') fillInfo(i, d);
      });
      table.count(g, lacking || (pending > 0 && !['waiting', 'working'].includes(g.el.dataset.queue)));
    }
    listUnread.hidden = shown.size > 0 || allRead();
    $('#shares-key').hidden = !buckets.waiting.some(([i]) => sharesOf(i));
    for (const [k, d] of itemEls) if (!shown.has(k)) { d.remove(); itemEls.delete(k); opened.delete(k); }
    const foot = $('#footer');
    foot.dataset.blocked = String(buckets.blocked.length);
    foot.dataset.pending = String(pending);
    $('#footer-text').textContent = pending ? 'Not read yet: ' + pending : '';
    renderPlan();
    // One line per repository that failed. A repository without SE packages only turns its light yellow.
    const errs = $('#repo-errors');
    errs.textContent = '';
    const empty = [];
    for (const repo of list) {
      const st = rs(repo);
      if (st.error) errs.append(el('p', { class: 'repo-error', 'data-repo': repo }, el('b', { text: repo }), ': ' + st.error + ' The other repositories still work. ', el('button', { type: 'button', 'data-help': 'repos', text: 'Help: several repositories' })));
      else if (st.read && ![...issues.values()].some((i) => i._repo === repo)) empty.push(repo);
    }
    // A repository without SE packages turns its light yellow (CP1.6); no banner.
    emptyRepos = empty;
    drawWhere();
    // "Ready": the full read of this start is drawn. While it runs, the queues fill item by item.
    if (!loading && !partial) document.body.dataset.ready = '1';
    PIECES.draw();
    drawSwipe();
    drawDone();
    info();
    if (view === 'statistics') stats.listed();
  }
  // How many issues the agents finished in the last hour (SPEC R5.s), beside the count of the buffer: 0 says that the loop
  // stands. Only a number that GitHub confirmed a moment ago shows; it goes down by the clock alone.
  const DONE_TITLE = 'Issues with a design or a result that an agent handed in, or closed as completed, in the last 60 minutes';
  function drawDone() {
    const head = $('#queues [data-queue="buffer"] > summary');
    if (!head) return;
    const all = repos().map(rs), fresh = Date.now() - 2 * pollMs() - 60000;
    const known = statusEl.dataset.conn === 'live' && allRead() && all.every((st) => !st.error && st.doneAt > fresh);
    const text = known ? FINISHED.count(all.map((st) => st.done)) + ' done in the last hour' : '';
    if (!$('.done', head)) head.append(el('span', { class: 'done', title: DONE_TITLE }));
    if ($('.done', head).textContent !== text) $('.done', head).textContent = text;
  }
  setInterval(drawDone, 5000);
  // An empty place says "nothing" and 0 only once every repository was read (SPEC R5.k).
  const allRead = () => repos().length > 0 && repos().every((r) => rs(r).read);
  let unjudged = 0;                // cards whose text is not read: each may wait for the person
  const drawEmpty = () => { $('#sw-empty').textContent = allRead() && !unjudged && !swDeck.length ? 'Nothing waits for you.' : unreadText(); for (const x of document.querySelectorAll('.unread')) x.textContent = unreadText(); };
  const unreadText = () => (tokens().length && repos().length && ['idle', 'live'].includes(statusEl.dataset.conn) && !repos().some((r) => rs(r).error) ? 'Reading…' : 'Not read yet');
  // Draws coalesce: many answers in one moment give one draw.
  let renderTimer = null;
  function renderSoon() { if (!renderTimer) renderTimer = setTimeout(() => { renderTimer = null; render(); }, 0); }
  // The connection mark: green when GitHub answered with the token, before any queue is read.
  function connected() { if (statusEl.dataset.conn === 'idle') setConn('live'); }
  // A repository's row: its light, and a line for each workflow that is red on main, whatever the light says beside it.
  function repoStatus(repo) {
    const s = lightOf(repo), { red = [], unread } = runsOf(repo);
    if (s.state === 'checking') return s;
    const runs = red.map((x) => ({ name: x.name, href: x.href, says: RUNS.sentence(x), task: x.task }));
    if (s.state !== 'ok') return Object.assign(s, { runs, note: unread ? RUNS.NOT_READ : '' });
    if (unread) return { state: 'warn', why: RUNS.NOT_READ };
    return !red.length ? s : { state: 'warn', why: red.some((x) => !x.off) ? 'A run on main is red.' : 'GitHub has switched a workflow off.', runs };
  }
  // The light of a repository (SPEC R5.q), one sentence why, and what repairs it. Red: the page cannot read or write it.
  // Yellow: it works, and something is missing or stands still. Grey: not asked yet. The page has no other light (CP1.6).
  function lightOf(repo) {
    const st = rs(repo), page = statusEl.dataset.conn, trace = traces.get(repo) || {};
    const yours = { text: 'Your tokens on GitHub', href: SETUP.TOKENS_URL };
    if (!tokens().length) return { state: 'checking', why: 'Not read yet.' };
    if (page === 'offline') return { state: 'error', why: 'GitHub does not answer. The page tries again by itself.' };
    if (st.error) return { state: 'error', why: st.error[0].toUpperCase() + st.error.split(' Remedy:')[0].slice(1), fix: yours };
    if (st.noWrite) return { state: 'error', why: 'The token may read it, not write. It needs "Issues: Read and write".', fix: yours };
    if (page === 'error') return { state: 'error', why: refused.size ? 'GitHub refused the token.' : 'GitHub answered with an error.', fix: refused.size ? yours : { text: 'What each message means', run: () => showHelp('', 'problems') } };
    if (page === 'paused') return { state: 'warn', why: 'GitHub asked the page to wait. It goes on by itself.' };
    if (st.conn !== 'ok') return { state: 'checking', why: 'The page asks GitHub.' };
    if (!st.read) return { state: 'checking', why: 'Not read yet.' };
    const lacks = setupOf(repo).missing || [];
    if (lacks.length) return { state: 'warn', why: 'Its setup lacks ' + lacks.join(', ') + '.', fix: { text: 'Finish the setup', run: () => showAdd(repo) } };
    if (emptyRepos.includes(repo)) return { state: 'warn', why: 'It has no issue of the flow. Is this the right repository?' };
    if (trace.why) return { state: 'warn', why: 'Its issues are not checked against the trace. ' + trace.why };
    return { state: 'ok', why: 'All in place.' };
  }
  const where = repoList({ $, el, repos, status: repoStatus, remove: removeRepo, add: () => showAdd(), opened: () => lookAround(true),
    label: (repo) => { const it = currentIter(repo); return repo + (it != null ? ' · iteration ' + it : ' · all iterations'); } });
  function drawWhere() { where.draw(); }
  // What the page saw of the setup of each repository (src/page/repo-setup.js), kept on the device: it looks once a day,
  // and again when the person opens the list and something is missing.
  const setupOf = (repo) => loadJson(KEY.setup, {})[repo] || {};
  const setSetup = (repo, more) => store(KEY.setup, JSON.stringify(Object.assign(loadJson(KEY.setup, {}), { [repo]: Object.assign(setupOf(repo), more) })));
  async function lookAt(repo) {
    rs(repo).looked = Date.now();
    const f = await SETUP.look(async (path) => (await gh(repoPath(repo) + path, { once: !!path })).data, rateLimited);
    setSetup(repo, { at: f.found ? Date.now() : 0, missing: SETUP.missing(f) });
    drawWhere();
    return f;
  }
  function lookAround(opened) {
    lookAtRuns();
    for (const repo of repos()) {
      const st = rs(repo), had = setupOf(repo), age = Date.now() - (had.at || 0);
      if (!st.read || st.error || Date.now() - (st.looked || 0) < 60000 || age < (opened && had.missing && had.missing.length ? 60000 : 86400000)) continue;
      lookAt(repo).catch((e) => { if (rateLimited(e)) handleError(e); }); // no network: the next look tells
    }
  }
  // The red runs on main of each repository (src/red-runs.js), kept on the device with the answers they come from: { at, red, unread, kept }.
  // Asked every RUNS.LOOK_MS while the page is open, each question with its ETag. It never stops the reading of the cards.
  const runsOf = (repo) => loadJson(KEY.runs, {})[repo] || {};
  const setRuns = (repo, x) => store(KEY.runs, JSON.stringify(Object.assign(loadJson(KEY.runs, {}), { [repo]: x })));
  async function lookRuns(repo) {
    const was = runsOf(repo).kept || {}, kept = {};
    const ask = async (path, pick, { done, open } = {}) => {
      const had = was[path];
      if (!had || !done) {
        let r;
        try { r = await gh(repoPath(repo) + path, { once: true, etag: had && had.etag }); } catch (e) {
          if (!open || e.status !== 403 || rateLimited(e)) throw e;
          // The token may not read it; on a public repository everybody may.
          r = await gh(repoPath(repo) + path, { anon: true }).catch(() => { throw e; });
        }
        if (r.status !== 304) { kept[path] = { etag: r.etag, data: pick(r.data) }; return kept[path].data; }
      }
      kept[path] = had;
      return had.data;
    };
    setRuns(repo, { at: Date.now(), ...await RUNS.read({ ask, waits: rateLimited }), kept });
    drawWhere();
    if (!$('#plan').hidden) renderSoon(); // the green points
  }
  function lookAtRuns() {
    for (const repo of repos()) {
      const st = rs(repo);
      if (!st.read || st.error || Date.now() - Math.max(st.runsAt || 0, runsOf(repo).at || 0) < RUNS.LOOK_MS) continue;
      st.runsAt = Date.now();
      lookRuns(repo).catch((e) => { if (rateLimited(e)) handleError(e); }); // no network: the next look tells
    }
  }
  // Off the list, with its cards; its token stays.
  function removeRepo(repo) {
    setRepos(repos().filter((r) => r !== repo));
    for (const m of [issues, proof, notes, opened]) for (const k of [...m.keys()]) if (R.repoOf(k) === repo.toLowerCase()) m.delete(k);
    for (const m of [repoState, calFiles, traces, lately, mapOpen]) m.delete(repo);
    setRuns(repo, undefined);
    finished.forget(repo);
    computeFlow();
    calibrate();
    render();
    saveSoon();
  }
  // The panel of an opened row that waits for no answer: the person's own answer, the replies after it, and the ticket, read
  // only. Each draw of the list asks for it; it is read once for each change of the card, and drawn only where it says
  // something else, so the focus in it stays.
  const told = new WeakMap();      // panel -> { mark: the card it is read for, says: what it shows }
  async function fillInfo(i, d) {
    const p = $('.panel', d), mark = i.updated_at + '|' + stateOf(i)[0], was = told.get(p) || {};
    if (was.mark === mark) return;
    const now = { mark, says: was.says };
    const here = () => told.get(p) === now;
    told.set(p, now);
    try {
      const comments = await commentsOf(i);
      const a = personAnswers(comments).pop(), after = a ? repliesIn(comments) : [];
      const show = (html) => {
        const says = JSON.stringify([a && [a.act, a.c.created_at, a.text], after.map((c) => c.body), html]);
        if (!here() || says === now.says) return;
        now.says = says;
        if (after.length) notes.set(i._key, after);
        p.replaceChildren(a ? el('section', { class: 'your-answer', 'data-your-answer': '1' },
          el('p', { class: 'reply-meta', text: whose(a, 'Your answer') + ': ' + ((HUMAN[a.tab] && HUMAN[a.tab][a.act]) || 'Answered') + ' · ' + new Date(a.c.created_at).toLocaleString() }),
          a.text ? el('p', { class: 'answer-quote', text: a.text }) : '') : '',
        (after.length && repliesEl(i._key)) || '', ...TAKE.inRow(i, comments), html ? buildTicket(html, i.state === 'closed' || stateOf(i)[0] === LABEL['done'] ? 'output' : 'input', comments) : '');
      };
      if (!was.says) show('');
      // The saved state holds no rendered bodies: the ticket is read when the person opens the row.
      if (!i.body_html) i.body_html = (await gh(repoPath(i._repo) + '/issues/' + i.number, { media: 'application/vnd.github.full+json' })).data.body_html;
      show(i.body_html);
      if (here()) p.dataset.loaded = '1';
    } catch (e) { if (here()) now.mark = null; handleError(e); }
  }

  // ---------- The plan order and the review order: src/page/order.js ----------
  const { packageId, groupOf, planCmp } = ORDER;
  // The review order of the waiting cards (SE CP1.12, CP1.13): the unparked ones by value, then the parked ones.
  function reviewOrder(cards) {
    const path = urgentPath();
    return ORDER.reviewOrder(cards, { repos: repos(), parked: (i) => labelsOf(i).includes(PARKED), urgent: (i) => path.has(i._key) });
  }
  // The cards a person marked urgent, and every open card they wait for, as far as the links are read.
  const urgentPath = () => ORDER.path([...issues.values()].filter((i) => i.state === 'open' && labelsOf(i).includes(URGENT)).map((i) => i._key), (k) => (issues.has(k) ? openBlockers.get(k) : openIn(far.get(k))) || []);
  // The keys of the cards in the order in which workers get them (SPEC R3.c), by the settings of the first repository.
  const cardOf = ORDER.cardsOf({ labels: labelsOf, blockers: (i) => openIn(milesOf(i._repo).read[i._key]) || openBlockers.get(i._key), comments: (i) => (ccache.get(i._key) || {}).comments });
  const planFor = ORDER.planner(), inTurn = ORDER.workOrder(planFor), DEFAULTS = SETTINGS.defaults();
  const allCards = () => [...issues.values(), ...repos().flatMap((r) => milesOf(r).list)].map(cardOf);
  function workersOrder() {
    const home = repos()[0];
    return home ? inTurn(allCards(), (traces.get(home) || {}).values || DEFAULTS, home) : [];
  }
  // The step a card is in, or that a worker takes next.
  function stepOf(i) {
    const st = stateOf(i)[0];
    return [LABEL['wait-output'], LABEL['build'], LABEL['input-blessed']].includes(st) || (st === LABEL['sent-back'] && reworkPhase(cardOf(i)) === 'build') ? 'design output' : 'design input';
  }
  function planState(i) {
    if (i.state === 'closed') return ['done', 'done'];
    if (PIECES.has(i._repo, i.number)) return ['working', 'done without you'];
    const s = stateOf(i);
    if (s.length > 1) return ['problem', 'two state labels'];
    const st = s[0] || null;
    if (st === LABEL['wait-input']) return ['waiting', 'waits for you: design input'];
    if (st === LABEL['wait-output']) return ['waiting', 'waits for you: output'];
    if (st === LABEL['design']) return ['working', 'designing'];
    if (st === LABEL['build']) return ['working', 'building'];
    if (st === LABEL['input-blessed']) return ['answered', 'input blessed'];
    if (st === LABEL['sent-back']) return ['answered', 'sent back'];
    if (st === LABEL['done']) return ['done', 'done'];
    if (LABEL['backlog'] && st === LABEL['backlog']) return ['ready', 'backlog'];
    const blocked = (i.issue_dependencies_summary && i.issue_dependencies_summary.blocked_by) || 0;
    return blocked > 0 ? ['blocked', 'blocked (' + blocked + ' open)'] : ['ready', 'ready'];
  }
  // ---------- The Plan: the road (src/page/road.js), and under it the list of all issues ----------
  // The open issues of the plan of a repository, in plan order. While the person set no iteration, one that has none belongs to it too.
  function planIssues(repo) {
    const it = currentIter(repo), loose = (i) => !load(KEY.iter) && !labelsOf(i).some((l) => l.startsWith(ITER));
    return [...issues.values()].filter((i) => i._repo === repo && (inIter(i, it) || loose(i)) && planState(i)[0] !== 'done').sort(planCmp([repo]));
  }
  // The open milestones: goals of the road, and no issues of the list. One of another iteration is not of this plan.
  const planMiles = () => repos().flatMap((repo) => { const it = currentIter(repo); return milesOf(repo).list.filter((i) => !issues.has(i._key) && (it == null || labelsOf(i).includes(ITER + it) || !labelsOf(i).some((l) => l.startsWith(ITER)))); });
  const finished = planDone({ gh, repoPath, nextLink, load: () => loadJson(KEY.planDone, {}), store: (text) => store(KEY.planDone, text), wait: () => pausedUntil - Date.now(), changed: () => renderPlan(), failed: (e) => { if (rateLimited(e)) handleError(e); } });
  const settledRepo = (repo) => rs(repo).read || !!rs(repo).error;
  // The plan over all repositories, made again only where an issue has changed.
  let planWas = { cards: [], plan: null };
  function planNow(miles) {
    const cards = [...issues.values(), ...miles].map(cardOf);
    if (!planWas.plan || cards.length !== planWas.cards.length || cards.some((c, n) => c !== planWas.cards[n])) planWas = { cards, plan: PLAN.build(cards, { repo: repos()[0] }) };
    return planWas.plan;
  }
  function roadFacts() {
    const list = repos(), miles = planMiles(), plan = planNow(miles), turn = new Map(swDeck.map((i, n) => [i._key, n + 1]));
    const isDone = (i) => planState(i)[0] === 'done';
    // The first word of the title is its name, where the ID stands in it: "PS2.5a".
    const named = (repo, i) => { const id = i.pid || packageId(i), t = i.title || '', word = t.split(' ')[0], has = !!id && word.startsWith(id); return { key: keyOf(repo, i.number), repo, number: i.number, id, name: has ? word : id || '#' + i.number, title: has ? t.slice(word.length).trim() : t, url: 'https://github.com/' + repo + '/issues/' + i.number }; };
    const openOf = (i) => plan.openDeps(i._key).filter((k) => !issues.has(k) || !isDone(issues.get(k)));
    const shown = list.flatMap(planIssues), has = new Set(shown), settled = list.length > 0 && list.every(settledRepo);
    const whole = settled && [...issues.values()].every((i) => links.knows(i._key));
    const stops = [...shown, ...miles].map((i) => {
      const mile = !issues.has(i._key);
      const phase = phaseOf(cardOf(i), labelsOf(i).includes(PROVISIONAL) || PIECES.has(i._repo, i.number)), you = turn.get(i._key) || 0, [cat, word] = planState(i), n = i.issue_dependencies_summary || {};
      const blockers = openOf(i), at = mile ? '' : you ? { built: 'result waits for you', design: 'design waits for you' }[phase] || 'waits for you' : (placed.get(i._key) || { c: {} }).c.q === 'problem' ? 'problem' : cat === 'blocked' && blockers.length ? '' : word;
      return { ...named(i._repo, i), mile, phase, you, blockers, known: mile || links.knows(i._key), waits: n.blocked_by || 0, total: n.total_blocked_by || 0, goal: labelsOf(i).includes(MILESTONE) || front(i.body).fields.kind === 'milestone',
        level: Math.min(99, plan.depth(i._key)), held: plan.behind(i._key).length, sure: mile ? whole : flowOf(i).dep != null, word: [phase === 'provisional' && phase, at, labelsOf(i).includes(PARKED) && 'parked'].filter(Boolean).join(' \u00b7 ') };
    });
    // Done: what closed, and a blessed result that waits only for its merge.
    const known = list.filter((repo) => finished.of(repo));
    const done = known.flatMap((repo) => finished.of(repo).filter((d) => !issues.has(keyOf(repo, d.number))).concat([...issues.values()].filter((i) => i._repo === repo && isDone(i))).map((d) => named(repo, d)));
    // One that cannot be read holds up no number.
    const doneAll = settled && list.every((repo) => finished.of(repo) || !rs(repo).read);
    const hidden = [...issues.values()].filter((i) => !has.has(i) && !isDone(i)).map((i) => ({ key: i._key, blockers: openOf(i), known: links.knows(i._key) }));
    return { repos: list.join(), stops, hidden, done: known.length ? done : null, doneAll, settled };
  }
  // MVP with this issue on screen. What is typed there stays with its issue.
  function answerInMvp(k) {
    showView('mvp');
    if (swTop !== k) { swGo(k); drawSwipe(); }
  }
  const road = roadMap({ $, el, facts: roadFacts, answer: answerInMvp });
  // The groups of the list fold (CP1.6). The page keeps the fold only while it is open; it stores nothing.
  const planFolded = new Set();
  function renderPlan() {
    if ($('#plan').hidden) return;
    road.draw();
    $('#plan-unread').hidden = issues.size > 0 || (repos().length > 0 && repos().every(settledRepo));
    finished.read(repos().filter((repo) => rs(repo).read && !rs(repo).error));
    if ($('#plan-all').open) road.still(planList);
  }
  function planList() {
    const show = new Set([...document.querySelectorAll('#plan-filters input')].filter((x) => x.checked).map((x) => x.value));
    const list = $('#plan-list');
    list.textContent = '';
    // Grouped by repository, in the order of the setting. Done work never shows in the list: a closed issue or a blessed design output (CP1.4).
    for (const repo of repos()) {
      const it = currentIter(repo), rows = planIssues(repo);
      const group = el('details', { class: 'plan-repo', 'data-plan-repo': repo });
      group.open = !planFolded.has(repo);
      group.addEventListener('toggle', () => { if (group.open) planFolded.delete(repo); else planFolded.add(repo); });
      group.append(el('summary', {}, el('h3', { text: repo + (it != null ? ' · iteration ' + it : '') + ' · ' + (rows.length || rs(repo).read ? rows.length + (rs(repo).read ? '' : '+') + (rows.length === 1 ? ' issue' : ' issues') : 'not read yet') })));
      const box = el('div', { class: 'plan-list' });
      group.append(box);
      group.insertBefore(drawMap(repo, show), box);
      list.append(group);
      planRows(rows, box, show);
    }
  }
  // ---------- The progress map (SPEC R5.v) ----------
  // The issues of each repository that were finished lately, as GitHub's list gives them, page by page: { at, pages }. In memory only, for
  // they tell how long the work takes. Asked while the list of all issues is open, every LIST_MS at most.
  const lately = new Map(), mapOpen = new Map();
  function lookFinished(repo) {
    const st = lately.get(repo) || { at: 0, pages: [] };
    if (!rs(repo).read || rs(repo).error || Date.now() - st.at < LIST_MS) return;
    lately.set(repo, { ...st, at: Date.now() });
    (async () => {
      const pages = [];
      const since = new Date(Date.now() - STREAMS.DAYS * 86400000).toISOString().slice(0, 10);
      for (let p = `${repoPath(repo)}/issues?state=closed&labels=${encodeURIComponent(PACKAGE)}&since=${since}&per_page=100`, n = 0; p; n++) {
        const was = (st.pages || [])[n], same = was && was.path === p;
        const r = await gh(p, { etag: same && was.etag });
        pages.push(r.status === 304 ? was : { path: p, etag: r.etag, next: nextLink(r.link), issues: r.data });
        p = pages[n].next;
      }
      const now = lately.get(repo) || {};
      lately.set(repo, { at: now.at, pages, read: true });
      if (!st.read || pages.some((x, n) => x !== st.pages[n])) renderSoon();
    })().catch((e) => { if (rateLimited(e)) handleError(e); }); // no network: the next look tells
  }
  // How the project's check stands on the main branch, for a point that is reached.
  function checkOf(repo, file) {
    const { unread, stands } = runsOf(repo);
    return !stands || unread ? 'not read' : stands[file] || 'not run';
  }
  function drawMap(repo, show) {
    lookFinished(repo);
    if (!mapOpen.has(repo)) mapOpen.set(repo, new Set());
    const { values = DEFAULTS, streams: file, noStreams, why } = traces.get(repo) || {};
    const of = new Map([...issues.values()].filter((i) => i._repo === repo).map((i) => [i._key, i]));
    const now = Date.now(), done = lately.get(repo) || {}, d = new Date(now);
    const today = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
    const list = (keys, more) => { const box = el('div', { class: 'plan-list' }); planRows(keys.map((k) => of.get(k)).filter(Boolean), box, show, more); return box; };
    const ctx = {
      el, today, open: mapOpen.get(repo), rows: list,
      partOf: (k) => { const i = of.get(k); return i ? partOf(planState(i)[0], ((i.issue_dependencies_summary || {}).blocked_by || 0) > 0) : 'ready'; },
      short: (k) => k.slice(0, k.indexOf('#')) === repo.toLowerCase() ? k.slice(k.indexOf('#')) : k,
      title: (k) => (issues.get(k) || {}).title || '', href: (k) => 'https://github.com/' + k.replace('#', '/issues/'),
    };
    let result = null, points = [];
    // The links between the issues come a moment after them: a day before that would be wrong.
    const links = [...of.values()].every((i) => !needsDeps(i));
    if (!rs(repo).read || !traces.has(repo) || !done.read || !links) ctx.note = unreadText();
    else if (values.streams && !file) ctx.note = noStreams || why || `${values.streams} is not there. Remedy: add the file, or fix the setting streams.`;
    else {
      try {
        const plan = planFor(allCards(), repo.toLowerCase());
        result = STREAMS.project({ plan, file, workers: values.max_workers, finished: STREAMS.finished(done.pages.flatMap((p) => p.issues), now), deadline: values.deadline, now });
        points = STREAMS.pointsOf({ file, result, cards: [...plan.cards.values()].filter((c) => c.repo === plan.home), check: checkOf(repo, values.runner_check) });
      } catch (e) { result = null; ctx.note = e.message; }
    }
    return streamMap({ result, points, ctx });
  }
  // more(key): what stands after the state, for the rows of a stream.
  function planRows(rows, list, show, more) {
    for (const i of rows) {
      const [cat, word] = planState(i);
      const row = el('div', { class: 'plan-row', 'data-plan-item': String(i.number), 'data-key': i._key, 'data-spot': more ? null : 'all ' + i._key, 'data-cat': cat },
        el('span', { class: 'pid', text: packageId(i) || '#' + i.number }),
        el('a', { href: i.html_url, target: '_blank', rel: 'noopener noreferrer', text: '#' + i.number + ' ' + i.title }),
        el('span', { class: 'state', text: [word, more && more(i._key)].filter(Boolean).join(' · ') }), fillFlow(el('span', { class: 'flow' }), i));
      row.hidden = !show.has(cat);
      list.append(row);
    }
  }

  // ---------- Sanitizer (D5) ----------
  const KEEP = new Set(['P', 'BR', 'HR', 'UL', 'OL', 'LI', 'STRONG', 'B', 'EM', 'I', 'CODE', 'PRE', 'BLOCKQUOTE', 'A', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'DEL', 'S', 'SUP', 'SUB', 'DIV', 'SPAN', 'KBD', 'DL', 'DT', 'DD', 'DETAILS', 'SUMMARY']);
  const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'TEMPLATE', 'LINK', 'META', 'BASE', 'NOSCRIPT', 'VIDEO', 'AUDIO', 'SOURCE', 'IMG', 'PICTURE', 'CANVAS', 'FRAME', 'FRAMESET']);
  function clean(node) {
    const frag = document.createDocumentFragment();
    for (const c of node.childNodes) {
      if (c.nodeType === 3) { frag.append(document.createTextNode(c.nodeValue)); continue; }
      if (c.nodeType !== 1) continue;
      const t = c.tagName.toUpperCase();
      if (t === 'IMG') {
        // No image loads without a click: an https image becomes a link to it.
        const src = c.getAttribute('src') || '';
        const label = '[image' + (c.getAttribute('alt') ? ': ' + c.getAttribute('alt') : '') + ']';
        if (/^https:\/\//i.test(src)) frag.append(el('a', { class: 'image-link', href: src, target: '_blank', rel: 'noopener noreferrer', text: label }));
        else frag.append(document.createTextNode(label));
        continue;
      }
      if (DROP.has(t)) continue;
      if (t === 'TABLE') { const w = el('div', { class: 'table-wrap' }); const tb = document.createElement('table'); tb.append(clean(c)); w.append(tb); frag.append(fitTable(w)); continue; }
      if (!KEEP.has(t)) { frag.append(clean(c)); continue; }
      const e = document.createElement(t.toLowerCase());
      if (t === 'A') {
        const href = c.getAttribute('href') || '';
        if (/^https:\/\//i.test(href)) { e.setAttribute('href', href); e.setAttribute('target', '_blank'); e.setAttribute('rel', 'noopener noreferrer'); }
      }
      e.append(clean(c));
      frag.append(e);
    }
    return frag;
  }

  // ---------- Summary extraction (D6) ----------
  function headingOf(n) {
    if (n.nodeType !== 1) return null;
    let h = /^H[1-6]$/.test(n.tagName) ? n : null;
    if (!h && n.classList.contains('markdown-heading')) h = n.querySelector('h1,h2,h3,h4,h5,h6');
    return h ? { level: Number(h.tagName[1]), text: h.textContent.trim().replace(/:$/, '').toLowerCase() } : null;
  }
  function extractSummary(bodyHtml, tab) {
    const doc = new DOMParser().parseFromString('<div id="r">' + (bodyHtml || '') + '</div>', 'text/html');
    const nodes = [...doc.getElementById('r').childNodes].filter((n) => n.nodeType === 1);
    let outputAt = -1, outputLevel = 0;
    for (let k = 0; k < nodes.length; k++) { const h = headingOf(nodes[k]); if (h && h.text === 'design output') { outputAt = k; outputLevel = h.level; break; } }
    let from = tab === 'output' ? outputAt + 1 : 0;
    let to = tab === 'output' ? nodes.length : (outputAt < 0 ? nodes.length : outputAt);
    if (tab === 'output' && outputAt < 0) return null;
    if (tab === 'output') {
      for (let k = from; k < nodes.length; k++) { const h = headingOf(nodes[k]); if (h && h.level <= outputLevel) { to = k; break; } }
    }
    for (let k = from; k < to; k++) {
      const h = headingOf(nodes[k]);
      if (h && h.text === 'for the person') {
        const box = doc.createElement('div');
        for (let j = k + 1; j < to; j++) { const h2 = headingOf(nodes[j]); if (h2 && h2.level <= h.level) break; box.append(nodes[j].cloneNode(true)); }
        return box;
      }
      if (!h && nodes[k].tagName === 'P' && /^for the person:/i.test(nodes[k].textContent.trim())) {
        const box = doc.createElement('div');
        const p = nodes[k].cloneNode(true);
        box.append(p);
        if (nodes[k + 1] && /^(UL|OL)$/.test(nodes[k + 1].tagName)) box.append(nodes[k + 1].cloneNode(true));
        return box;
      }
    }
    return null;
  }

  // ---------- The ticket: bottom line first, the rest folded ----------
  // The body is split at its level 1 and 2 headings. Open: the text before the first heading, the title (level 1),
  // "For the person" and "Bottom line". Every other section is folded and opens on a tap. For a design output, the
  // "Design output" section comes first, with its own "For the person" open; the design input is folded below it.
  const OPEN = ['for the person', 'bottom line', 'bluf'];
  function splitSections(nodes, maxLevel) {
    const out = [{ title: null, level: 0, head: null, nodes: [] }];
    for (const n of nodes) {
      const h = n.nodeType === 1 ? headingOf(n) : null;
      if (h && h.level <= maxLevel) out.push({ title: h.text, label: (n.textContent || '').trim(), level: h.level, head: n, nodes: [] });
      else out[out.length - 1].nodes.push(n);
    }
    return out.filter((x) => x.head || x.nodes.some((n) => n.nodeType === 1 || n.nodeValue.trim()));
  }
  function frontMatter(sec) { return sec.level === 2 && /^[\w-]+:\s/.test(sec.label); }
  // Wrap a parsed node for clean(). The wrapper stays in the inert parsed document: a node moved into the page
  // would load its images and run its handlers before clean() removes them.
  function inert(n) { const w = n.ownerDocument.createElement('div'); w.append(n.cloneNode(true)); return w; }
  function render1(sec, open, mark) {
    const body = el('div', { class: mark ? 'section-body summary' : 'section-body' });
    for (const n of sec.nodes) body.append(clean(inert(n)));
    if (open) {
      const box = el('section', { class: 'open-section', 'data-section': sec.label || 'top' });
      if (sec.head) box.append(clean(inert(sec.head)));
      box.append(body);
      return box;
    }
    const d = el('details', { class: 'fold', 'data-section': sec.label });
    d.append(el('summary', { text: sec.label }), body);
    return d;
  }
  function renderInput(sections, markSummary) {
    const frag = document.createDocumentFragment();
    let marked = false;
    for (let k = 0; k < sections.length; k++) {
      const sec = sections[k];
      if (frontMatter(sec)) { frag.append(render1(Object.assign({}, sec, { label: 'Front matter' }), false)); continue; }
      if (sec.level === 0 && sec.nodes.every((n) => n.nodeType !== 1 || n.tagName === 'HR')) continue;
      const open = sec.level <= 1 || OPEN.includes(sec.title);
      const mark = markSummary && !marked && sec.title === 'for the person';
      if (mark) marked = true;
      frag.append(render1(sec, open, mark));
    }
    return frag;
  }
  // ---------- The versions list (DEC-U51) ----------
  // The body's "## Versions" table (Version, Date, Event, By or in an older one Model, What changed), merged with the
  // person's own answers from the answer comments, newest first (CP1.18): one line per version, its number and the first
  // words of what changed. A tap opens the row to its date, event, author and the whole sentence.
  function versionsEl(sec, comments) {
    const agent = [];
    for (const n of sec.nodes) {
      if (n.nodeType !== 1) continue;
      for (const table of n.matches('table') ? [n] : n.querySelectorAll('table')) {
        const head = [...table.querySelectorAll('th')].map((c) => c.textContent.trim().toLowerCase());
        const col = (name, dflt) => (head.includes(name) ? head.indexOf(name) : dflt);
        const iBy = Math.max(head.indexOf('by'), head.indexOf('model'));
        const iWhat = col('what changed', iBy >= 0 ? 4 : 3);
        for (const tr of table.querySelectorAll('tr')) {
          const td = [...tr.querySelectorAll('td')].map((c) => c.textContent.trim());
          if (td.length >= 4) agent.push({ kind: 'agent', v: td[col('version', 0)], date: td[col('date', 1)], event: td[col('event', 2)], by: iBy >= 0 ? td[iBy] : '', what: td[iWhat] });
        }
      }
    }
    const mine = personAnswers(comments).filter((a) => HUMAN[a.tab] && HUMAN[a.tab][a.act]);
    const rows = VERSION_ORDER.order(agent, mine, comments).map((r) => (r.kind ? r
      : { kind: 'person', date: String(r.c.created_at || '').slice(0, 10), event: HUMAN[r.tab][r.act], by: '', what: r.text, who: whose(r, 'Your action'), note: r.by === 'session' ? 'What the session wrote' : 'Your note' }));
    const box = el('section', { class: 'versions', 'data-section': 'Versions' });
    box.append(el('p', { class: 'versions-head', text: 'Versions, newest first' }));
    const body = el('tbody');
    for (const r of rows.reverse()) {
      const more = el('dl', {}, ...[['Date', r.date], ['Event', r.event], ['By', r.by], [r.note || 'What changed', r.what]]
        .filter(([, v]) => v).flatMap(([name, v]) => [el('dt', { text: name }), el('dd', { text: v })]));
      const all = el('tr', { class: 'version-more' }, el('td', { colspan: '2' }, more));
      const b = el('button', { type: 'button', 'aria-expanded': 'false', text: r.kind === 'person' ? r.event : firstWords(r.what) || r.event });
      const row = el('tr', { class: 'version-row', 'data-kind': r.kind }, el('th', { scope: 'row', text: r.who || r.v }), el('td', {}, b));
      all.hidden = true;
      row.addEventListener('click', () => { all.hidden = !all.hidden; b.setAttribute('aria-expanded', String(!all.hidden)); });
      body.append(row, all);
    }
    box.append(el('table', {}, el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: 'Version' }), el('th', { scope: 'col', text: 'What changed' }))), body));
    return box;
  }
  // ---------- The open points a card holds as text ----------
  // An older card has no table of open points: it lists them under a heading "Open", "Open points" or "Open questions",
  // folded far below. They stand at the top too, in the order of the Bottom line: red, or yellow where an issue took it.
  const OPEN_HEAD = /^open( points| questions)?$/;
  // What a text starts with: its words in bold, else its first sentence.
  function leadOf(node) {
    const strong = node.nodeType === 1 && node.querySelector('strong');
    const text = node.textContent.replace(/\s+/g, ' ').trim();
    return strong && text.startsWith(strong.textContent) ? strong.textContent : (/^(.+?[.?!])(\s|$)/.exec(text) || [text, text])[1];
  }
  function openRow(x) {
    const name = leadOf(x.node);
    const fold = el('button', { type: 'button', class: 'fold-btn', 'aria-expanded': 'false' },
      el('span', { class: 'dot ' + x.colour, role: 'img', 'aria-label': COLOUR_WORD[x.colour] }), el('span', { class: 'ltext', text: name }));
    const ln = el('details', { class: 'ln', 'data-open-point': '1', 'data-colour': x.colour }, el('summary', { tabindex: '-1' }, fold), el('div', { class: 'detail' }, clean(inert(x.node))));
    fold.addEventListener('click', (e) => { e.preventDefault(); ln.open = !ln.open; });
    ln.addEventListener('toggle', () => fold.setAttribute('aria-expanded', String(ln.open)));
    return ln;
  }
  const openRows = (nodes) => nodes.filter((n) => n.textContent.trim() && !FOOTER.test(n.textContent.trim()))
    .map((node, seq) => ({ kind: 'point', node, seq, cells: [node.textContent], colour: /#\d+/.test(node.textContent) ? 'y' : 'r' }))
    .sort(SEChecks.byWeight).map(openRow);
  function openPointsEl(sections) {
    const nodes = sections.filter((x) => OPEN_HEAD.test(x.title || '')).flatMap((x) => x.nodes).filter((n) => n.nodeType === 1)
      .flatMap((n) => (/^[OU]L$/.test(n.tagName) ? [...n.children] : n.matches('table, :has(table)') ? [...n.querySelectorAll('tr')].filter((r) => r.querySelector('td')) : n.tagName === 'P' && !/^none\b/i.test(n.textContent.trim()) ? [n] : []));
    return nodes.length ? el('section', { class: 'open-points' }, el('p', { class: 'versions-head', text: 'Open points' }), el('div', { class: 'lines' }, ...openRows(nodes))) : null;
  }
  function buildTicket(bodyHtml, tab, comments) {
    const doc = new DOMParser().parseFromString('<div id="r">' + (bodyHtml || '') + '</div>', 'text/html');
    const nodes = [...doc.getElementById('r').childNodes];
    const all = splitSections(nodes, 2);
    const vAt = all.findIndex((x) => x.level === 2 && x.title === 'versions');
    const sections = all.filter((x, k) => k !== vAt);
    const ticket = el('div', { class: 'ticket' });
    if (vAt >= 0) ticket.append(versionsEl(all[vAt], comments));
    const at = sections.findIndex((x) => x.level === 2 && x.title === 'design output');
    const points = openPointsEl(sections.concat(at < 0 ? [] : splitSections(sections[at].nodes, 3)));
    if (points) ticket.append(points);
    // Two fold groups (CP1.5): the design input and the design output. Their sections fold inside them, as before.
    const group = (id, name, open) => {
      const d = el('details', { class: 'group fold', 'data-group': id, 'data-section': id === 'output' ? 'Design output' : 'Design input' });
      d.open = open;
      const inner = el('div', { class: 'section-body' });
      d.append(el('summary', { text: name }), inner);
      ticket.append(d);
      return inner;
    };
    if (tab !== 'output' || at < 0) { group('input', 'Design input', true).append(renderInput(sections, true)); return ticket; }
    // The design output first and open: "For the person" open, the rest folded. The design input is folded below it.
    const out = sections[at];
    const top = group('output', 'Design output', true);
    const subs = splitSections(out.nodes, 3);
    let marked = false;
    for (const sub of subs) {
      const open = sub.level === 0 || OPEN.includes(sub.title);
      const mark = !marked && sub.title === 'for the person';
      if (mark) marked = true;
      top.append(render1(sub, open, mark));
    }
    group('input', 'Design input (blessed before)', false).append(renderInput(sections.filter((x, k) => k !== at), false));
    return ticket;
  }

  // ---------- The work item view (PS2.10) ----------
  // A work item opens on the Bottom line chapter the page generates from the body: the status bar, one table of the
  // lines to answer, then each chapter's bottom line. The four chapters follow, folded. The rows come from the raw
  // body (SEChecks.workItem); the chapters' text comes from GitHub's sanitized HTML, as every ticket does.
  // The person's answers per line stay in lineState, by line ID, until the item's answer writes them. An answer and its
  // note are for the text the person read: with another text of the line, they are gone.
  const lineState = new Map(); // key -> { ans: {ID: 'bless'|'send-back'}, notes: {ID: text}, open: Set of open line IDs, body, says }
  const MET_WORD = { yes: 'yes', partly: 'partly', no: 'no', 'n/a': 'n/a' };
  const COLOUR_WORD = { g: 'green', y: 'yellow', r: 'red', n: 'grey' };
  const LINE_ACT = { bless: 'Blessed', 'send-back': 'Sent back' };
  function linesOf(k, issue) {
    if (!lineState.has(k)) lineState.set(k, { ans: {}, notes: {}, open: new Set(), body: null, says: {} });
    const ls = lineState.get(k);
    if (ls.body !== issue.body) {
      const says = SEChecks.sayings(issue.body);
      for (const x of [ls.ans, ls.notes]) for (const id of Object.keys(x)) if (says[id] !== ls.says[id]) delete x[id];
      Object.assign(ls, { body: issue.body, says, asked: false });
    }
    return ls;
  }
  // The lines of an issue's review and the lines that keep Bless greyed out.
  function reviewed(repo, issue) {
    const review = reviewOf(labelsOf(issue));
    return SEChecks.bottomLine(SEChecks.workItem(issue.body), review, review === 'implementation' ? [] : RECORDS.missing(issue, issue.body, recordsOf(repo)));
  }
  const wiLines = (k, issue) => reviewed(repoOfKey(k), issue).lines;
  // A decision of a provisional build is kept, or changed to its other option, with one tap. Where it names no other, the person says what they want.
  const isDecision = (l, issue) => l.shape === 'choices' && isProvisional(issue);
  const otherOf = (l) => (l.instead && l.instead.trim() !== NOT_SAID ? l.instead : '');
  // Why Bless waits: for lines that have no answer, and for those that the person sent back.
  function waitText(k, issue, waits) {
    const { ans } = linesOf(k, issue);
    const sent = waits.filter((id) => ans[id] === 'send-back'), none = waits.filter((id) => !sent.includes(id));
    const own = wiLines(k, issue).filter((l) => isDecision(l, issue)).map((l) => l.id);
    const [bless, back] = waits.every((id) => own.includes(id)) ? ['keep', 'change'] : ['bless', 'send back'];
    return [none.length ? 'Waits for ' + none.join(', ') + ': ' + bless + ' or ' + back + ' each line first.' : '',
      sent.length ? 'You ' + (back === 'change' ? 'change ' : 'send back ') + sent.join(', ') + ': press Send back for the whole issue, or ' + bless + ' ' + (sent.length > 1 ? 'them' : 'it') + '.' : ''].filter(Boolean).join(' ');
  }
  function wiBlockers(k, issue) { return SEChecks.blockers(wiLines(k, issue), linesOf(k, issue).ans); }
  // A decision record as the project wrote it: its heading, then its bullets.
  function recordText(r) {
    const [head, ...rest] = r.text.replace(/\*\*/g, '').replace(/\n[ \t]+(?![-*] )/g, ' ').split(/\n+(?=\S)/);
    return [el('p', { class: 'parts-head', text: head.replace(/^\S+ /, '') }), el('ul', { class: 'parts record' }, ...rest.map((x) => el('li', { text: x.replace(/^- /, '') })))];
  }
  // The text of a cell with its links: one that it writes itself, such as to a picture of the options, and the issues that it names (#12, owner/name#12).
  const LINKS_IN = /(\[[^\]]+\]\(https:\/\/[^\s)]+\)|(?<![\w/&])(?:[\w.-]+\/[\w.-]+)?#\d+\b)/;
  const linked = (text, repo) => String(text || '').split(LINKS_IN).map((x) => {
    const own = /^\[(.+)\]\((https:.+)\)$/.exec(x), issue = !own && /^([\w.-]+\/[\w.-]+)?#(\d+)$/.exec(x);
    return own || issue ? el('a', { href: own ? own[2] : 'https://github.com/' + (issue[1] || repo) + '/issues/' + issue[2], target: '_blank', rel: 'noopener noreferrer', text: own ? own[1] : x }) : x;
  });
  // `plain`: in a text that opens for the person, a question says only what they need to answer it.
  function lineDetail(l, repo, plain) {
    const box = el('div', { class: 'detail' });
    const say = (text) => el('p', {}, ...linked(plain ? String(text || '').replace(/`/g, '') : text, repo));
    if (l.kind === 'point') {
      if (l.shape === 'deviations') {
        box.append(el('p', { class: 'parts-head', text: 'Why:' }), say(l.why));
      } else if (l.shape === 'records') {
        box.append(el('p', { class: 'parts-head', text: l.missing ? 'It applies to:' : 'Why:' }), say(l.missing || l.why));
        const all = (recordsOf(repo) || { records: [] }).records;
        for (const id of RECORDS.idsOf(l.missing ? l.id : l.text)) box.append(...all.filter((r) => r.id === id).flatMap(recordText));
      } else if (l.shape === 'choices') {
        for (const p of l.asked || []) box.append(el('p', { class: 'parts-head', text: 'It decides ' + p.id + ', which asked you:' }), say(p.text), say(p.whyNot));
        box.append(el('p', { class: 'parts-head', text: 'Instead of:' }), say(l.instead));
        box.append(el('p', { class: 'parts-head', text: 'Why:' }), say(l.why));
      } else if (l.shape === 'open points' && plain && l.needs === 'decision') {
        if (l.problem) box.append(say(l.problem));
        for (const [head, text] of [['You can say:', l.whyNot], ['Bless takes this:', l.proposal]]) box.append(el('p', { class: 'parts-head', text: head }), say(text));
      } else if (l.shape === 'open points') {
        box.append(el('p', { class: 'meta', text: (l.list || 'Open point') + ' · needs: ' + (l.needs || '') + ' · disposition: ' + (l.disp || 'not yet given') }));
        if (l.problem) box.append(el('p', { class: 'parts-head', text: 'The problem:' }), say(l.problem));
        box.append(el('p', { class: 'parts-head', text: 'Why the issue cannot do it:' }), say(l.whyNot));
        box.append(el('p', { class: 'parts-head', text: 'When you bless it:' }), say(l.proposal));
      }
    } else {
      box.append(el('p', { class: 'meta', text: l.question + (l.kind === 'question' ? ' · Met: ' + (MET_WORD[l.met] || l.met) : '') + (l.important ? ' · important (!)' : '') }));
      const parts = l.met === 'partly' ? SEChecks.partsOf(l.evidence) : null;
      if (!parts) box.append(say(l.evidence));
      else {
        if (parts.before) box.append(say(parts.before));
        for (const [name, list, cls] of [['Met', parts.met, 'met'], ['Missing', parts.missing, 'missing']]) {
          box.append(el('p', { class: 'parts-head', text: name + ':' }));
          box.append(el('ul', { class: 'parts ' + cls }, ...list.map((x) => el('li', {}, ...linked(x, repo)))));
        }
      }
    }
    return box;
  }
  function lineRow(k, d, l, last, issue, plain) {
    const st = linesOf(k, issue);
    const ln = el('details', { class: 'ln', 'data-line': l.id, 'data-colour': l.colour });
    ln.open = st.open.has(l.id);
    const id = d.dataset.key.replace(/[^\w-]/g, '_') + '-' + l.id;
    const fold = el('button', { type: 'button', class: 'fold-btn', 'aria-expanded': String(ln.open), 'aria-controls': 'ln-' + id },
      el('span', { class: 'dot ' + l.colour, role: 'img', 'aria-label': COLOUR_WORD[l.colour] }), el('span', { class: 'lid', text: l.id }),
      el('span', { class: 'ltext', text: l.kind !== 'point' ? l.question : l.fate ? l.text + ': ' + l.fate : l.text }));
    const ta = el('textarea', { class: 'answer-text', id: 'ln-text-' + id, rows: '3', placeholder: 'Your comment on ' + l.id + '. It goes with the answer of the issue.' });
    ta.value = st.notes[l.id] || '';
    ta.addEventListener('input', () => { st.notes[l.id] = ta.value; });
    const bubble = el('div', { class: 'bubble', role: 'group', 'aria-label': 'Comment on ' + l.id },
      el('label', { class: 'bubble-head', for: 'ln-text-' + id, text: 'Your comment on ' + l.id }), ta, el('button', { type: 'button', class: 'bubble-close', text: 'Close' }));
    bubble.hidden = !(l.id in st.notes);
    const acts = el('span', { class: 'buttons row-acts', role: 'group', 'aria-label': 'Answer on ' + l.id });
    const own = isDecision(l, issue);
    for (const [act, label] of [['bless', own ? 'Keep' : 'Bless'], ['send-back', own ? 'Change' : 'Send back'], ['comment', 'Comment']]) {
      const b = el('button', { type: 'button', 'data-act': act, text: label });
      if (act === 'comment') b.setAttribute('aria-expanded', String(!bubble.hidden));
      else b.setAttribute('aria-pressed', String(st.ans[l.id] === act));
      acts.append(b);
    }
    const showBubble = (on, focus) => {
      bubble.hidden = !on;
      $('[data-act="comment"]', acts).setAttribute('aria-expanded', String(on));
      if (on) { if (!(l.id in st.notes)) st.notes[l.id] = ''; if (focus) ta.focus(); }
      else if (!st.notes[l.id]) delete st.notes[l.id];
    };
    acts.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-act]');
      if (!b) return;
      if (b.dataset.act === 'comment') { showBubble(bubble.hidden, true); if (bubble.hidden) b.focus(); return; }
      // The page may hold a newer text by now: the answer is for the one this row shows.
      linesOf(k, issue);
      // A second click on a pressed answer takes it back.
      if (st.ans[l.id] === b.dataset.act) delete st.ans[l.id]; else st.ans[l.id] = b.dataset.act;
      if (own && !otherOf(l) && st.ans[l.id] === 'send-back') showBubble(true, true);
      for (const x of acts.querySelectorAll('button[aria-pressed]')) x.setAttribute('aria-pressed', String(st.ans[l.id] === x.dataset.act));
      drawActs(d, true);
    });
    $('.bubble-close', bubble).addEventListener('click', () => { showBubble(false); $('[data-act="comment"]', acts).focus(); });
    for (const t of ['keydown', 'keyup', 'keypress']) bubble.addEventListener(t, (e) => {
      e.stopPropagation();
      if (t === 'keydown' && e.key === 'Escape') { e.preventDefault(); showBubble(false); $('[data-act="comment"]', acts).focus(); }
    });
    const sm = el('summary', { tabindex: '-1', role: 'none' }, fold, acts, bubble);
    if (last) sm.insertBefore(el('span', { class: 'last-answer', text: whose(last, 'Your last answer') + ': ' + (LINE_ACT[last.act] || last.act) + (last.note ? ' — ' + last.note : '') }), acts);
    sm.addEventListener('click', (e) => {
      if (e.target === sm && !bubble.contains(document.activeElement)) return;
      e.preventDefault();
      if (e.target.closest('.fold-btn')) ln.open = !ln.open;
    });
    ln.addEventListener('toggle', () => { fold.setAttribute('aria-expanded', String(ln.open)); if (ln.open) st.open.add(l.id); else st.open.delete(l.id); });
    const det = lineDetail(l, d.dataset.repo, plain);
    det.id = 'ln-' + id;
    ln.append(sm, det);
    return ln;
  }
  // How the chapter in question opens for the person (src/template/reader.js): the Overview of a design, the Implementation of a result. What
  // stands before its line Outcome, its table or a heading; nothing where it does not open so.
  function openingOf(all, issue, name) {
    const text = READER.openOf(issue.body, name);
    if (!text.includes('**' + READER.IS + '**')) return [];
    if (issue.body_html == null) return [el('pre', { text })];
    const sec = all.find((x) => x.level === 2 && x.title === name.toLowerCase()), out = [];
    for (const n of (sec && sec.nodes) || []) {
      if (headingOf(n) || (n.nodeType === 1 && (n.tagName === 'TABLE' || n.querySelector('table'))) || /^(outcome|bottom line):/i.test((n.textContent || '').trim())) break;
      out.push(n);
    }
    return out.map((n) => clean(inert(n.cloneNode(true))));
  }
  function buildWorkItem(k, d, issue, comments) {
    const w = SEChecks.workItem(issue.body);
    const tab = tabOf(issue);
    const review = reviewOf(labelsOf(issue));
    const b = reviewed(d.dataset.repo, issue);
    const doc = new DOMParser().parseFromString('<div id="r">' + (issue.body_html || '') + '</div>', 'text/html');
    const all = splitSections([...doc.getElementById('r').childNodes], 2);
    // The list brings the text as it is written, and GitHub draws it only for the card itself: then a chapter shows it as written.
    const written = (name) => { const c = issue.body_html == null && chapterOf(issue.body, name); return c && el('pre', { text: c.inner.replace(/<!--[^]*?-{2}>/g, '').trim() }); };
    const whole = el('div', { class: 'ticket work-item' });
    // Where the text opens for the person (src/template/reader.js), only that, the questions and the choices stand open; all the rest waits behind one line.
    // A result that only points to its Overview shows that first: a warning there must stand beside Bless.
    const chapters = review === 'design' ? ['Overview'] : READER.pointsAway(READER.openOf(issue.body, 'Implementation')) ? ['Overview', 'Implementation'] : ['Implementation'];
    const opening = w.template.opening ? chapters.flatMap((name) => openingOf(all, issue, name)) : [];
    const folded = opening.length ? el('details', { class: 'fold for-builder', 'data-section': 'For the builder' }, el('summary', { text: 'For the builder: design, checks, versions' })) : null;
    const ticket = folded || whole;
    if (folded) whole.append(el('section', { class: 'opening', 'data-section': 'Opening' }, ...opening));
    const asked = (l) => folded && l.kind === 'point' && (l.shape === 'choices' || l.colour === 'r' || (l.shape === 'open points' && l.needs === 'decision'));
    const vAt = all.findIndex((x) => x.level === 2 && x.title === 'versions');
    if (vAt >= 0) ticket.append(versionsEl(all[vAt], comments));
    const base = 'wi-' + d.dataset.key.replace(/[^\w-]/g, '_') + '-';
    const slug = (n) => base + n.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const chapter = (name, open, cls) => {
      const c = el('details', { class: 'chapter fold' + (cls ? ' ' + cls : ''), 'data-chapter': name, 'data-section': name, id: slug(name) });
      c.open = open;
      const body = el('div', { class: 'section-body' });
      c.append(el('summary', { text: name }), body);
      ticket.append(c);
      return body;
    };
    const versions = written('Versions');
    if (versions) chapter('Versions', false).append(versions);
    // The Bottom line: status bar, the lines to answer, the chapter bottom lines.
    const top = chapter('Bottom line', true, 'bottom-line');
    const s = b.shares;
    const bar = el('div', { class: 'sbar', role: 'img', 'aria-label': s.g + '% green, ' + s.y + '% yellow, ' + s.r + '% red' });
    for (const c of ['g', 'y', 'r']) { const x = el('span', { class: c }); x.style.width = s[c] + '%'; bar.append(x); }
    top.append(el('p', { class: 'meta', text: (w.template.name === 'step' ? 'Result' : { both: 'Design and implementation', implementation: 'Implementation', design: 'Design' })[review] + ': ' + s.g + '% green, ' + s.y + '% yellow, ' + s.r + '% red' }), bar);
    const last = SEChecks.lineAnswers(comments);
    // The list shows the yellow and red lines only; the others (grey deviations) wait behind their count, one tap
    // away (CP1.15). What a bless names and what it waits for stay as they are.
    const mine = b.lines.filter((l) => asked(l) || (folded && l.colour === 'r'));
    const shown = b.lines.filter((l) => !mine.includes(l) && (l.colour === 'y' || l.colour === 'r'));
    const rest = b.lines.filter((l) => !shown.includes(l) && !mine.includes(l));
    // An open point the worker wrote beside the table is one too.
    const beside = openRows(b.loose.filter((x) => OPEN_HEAD.test(x.list.toLowerCase())).map((x) => document.createTextNode(x.text.replace(/^\s*(?:[-*]|\d+\.)\s+/, ''))));
    if (folded && mine.length + beside.length) {
      // A question stands open once, for its options are part of what they read.
      const st = linesOf(k, issue);
      if (!st.asked) for (const l of mine) if (SEChecks.isQuestion(l)) st.open.add(l.id);
      st.asked = true;
      whole.append(el('div', { class: 'lines' }, ...mine.map((l) => lineRow(k, d, l, last[l.id], issue, true)), ...beside.splice(0)));
    }
    if (shown.length || beside.length) {
      const box = el('div', { class: 'lines' });
      for (const l of shown) box.append(lineRow(k, d, l, last[l.id], issue));
      box.append(...beside);
      top.append(box);
    } else top.append(el('p', { class: 'meta', text: mine.length ? 'No other line needs an answer.' : 'No line needs an answer.' }));
    if (rest.length) {
      const words = [...new Set(rest.map((l) => COLOUR_WORD[l.colour]))].sort().reverse().join(' and ');
      const box = el('div', { class: 'lines' });
      for (const l of rest) box.append(lineRow(k, d, l, last[l.id], issue));
      top.append(el('details', { class: 'grey-lines' }, el('summary', { text: rest.length + ' ' + words + ' line' + (rest.length === 1 ? '' : 's') }), box));
    }
    const ul = el('ul', { class: 'bls' });
    for (const x of b.bottoms) {
      const a = el('a', { href: '#' + slug(x.chapter), text: x.chapter });
      a.addEventListener('click', (e) => { e.preventDefault(); const t = document.getElementById(slug(x.chapter)); if (t) { t.open = true; t.scrollIntoView({ block: 'start', behavior: 'smooth' }); $('summary', t).focus({ preventScroll: true }); } });
      ul.append(el('li', {}, a, ': ', x.text != null ? x.text : el('span', { class: 'meta', text: 'not yet' })));
    }
    top.append(ul);
    // What a step of the process asked for.
    const work = all.find((x) => x.level === 2 && x.title === 'work' && w.template.other.includes('Work'));
    if (work) { const body = chapter('Work', false); for (const n of work.nodes) body.append(clean(inert(n))); }
    // The four chapters, folded. The Overview starts with the metadata of the front matter.
    for (const def of w.template.chapters) {
      const body = chapter(def.name, false);
      if (def === w.template.chapters[0]) {
        const dl = el('dl', { class: 'meta-list' });
        for (const f of w.template.metadata) {
          const v = w.front[f.key];
          if (v == null || v === '') continue;
          // An issue (#12, owner/repo#12) links to GitHub: everything that links is metadata.
          const dd = el('dd');
          (Array.isArray(v) ? v : [v]).forEach((x, j) => {
            if (j) dd.append(', ');
            const m = /^(?:([\w.-]+\/[\w.-]+))?#(\d+)$/.exec(String(x).trim());
            if (m) dd.append(el('a', { href: 'https://github.com/' + (m[1] || d.dataset.repo) + '/issues/' + m[2], target: '_blank', rel: 'noopener noreferrer', text: String(x).trim() }));
            else dd.append(x === true ? 'yes' : x === false ? 'no' : String(x));
          });
          dl.append(el('dt', { text: f.label }), dd);
        }
        // What the card is for, beside the metadata; drawn again when the trace arrives after the card (R5.u).
        const at = el('div', { class: 'meta-box' }, dl);
        // A title is "<id> <short title>".
        const [, id, title] = /^(\S+)\s*(.*)$/s.exec(issue.title.trim()) || [];
        at.drawTrace = () => {
          const old = $('.trace', at);
          const now = TRACE.draw(el, traceOf(d.dataset.repo), { id, title, serves: SEChecks.listOf(w.front.serves), repo: d.dataset.repo }, matchMedia('(max-width: 600px)').matches);
          if (old) old.remove();
          if (now) at.append(now);
        };
        at.drawTrace();
        body.append(at);
      }
      const sec = all.find((x) => x.level === 2 && x.title === def.name.toLowerCase());
      if (!sec) { body.append(written(def.name) || el('p', { class: 'meta', text: 'Not yet.' })); continue; }
      // The tests that a design brings are code: closed, up to the next heading or the bottom line (R4.e).
      let tests = null;
      for (const n of sec.nodes) {
        const h = headingOf(n);
        if (h ? h.level <= 3 : /^bottom line:/i.test((n.textContent || '').trim())) tests = null;
        if (h && h.level === 3 && h.text === 'tests' && def.name === 'Design') { tests = render1({ label: 'Tests', nodes: [] }, false); body.append(tests); continue; }
        (tests ? tests.lastChild : body).append(clean(inert(n)));
      }
    }
    if (folded) whole.append(folded);
    return whole;
  }

  // ---------- The saved state (IndexedDB, CP1.17) ----------
  // The last read stays in this browser: each card and its comments whole, as GitHub sent them, with their ETags,
  // and the dependency links, the calibration and the trace. Nothing is cut and nothing computed is kept. A start
  // draws it at once and judges every card afresh, with no request; then it asks each repository with If-None-Match.
  // A 304 keeps the saved data and costs no rate; only a card whose ETag changed is read again. The saved state has
  // no page version: a new page judges the same whole cards with its own checks, and each card is checked by the
  // template version it names. Its shape has a number; an older shape is migrated here, in the browser.
  // Another repository list or another token makes it unfit; "Clear cache" deletes it.
  // 1: the localStorage state of pages 1.18 to 1.25, with cut bodies; 2: every card in one record, written again whole
  // for each change; 3: one record per card (SPEC R5.i), so a changed card writes its own record only.
  const SHAPE = 3;
  const STATE_DB = 'se-flow-state';
  const OLD_KEY = 'se-flow.cache';
  const { stateDo } = STORE.open(STATE_DB);
  // A browser may leave a question to its database without an answer for good, as Safari has done after a page came back from the
  // background. Whatever an answer, a poll or the start of the page waits for ends after `ms`, and counts as refused: nobody can tell.
  // Three seconds: a healthy database answers in some ms. While it is silent each question is still asked, but nobody waits for
  // it; one that is answered in time ends the silence. act(store, late): late() says that nobody waits any more.
  const DB_MS = pollFloorMs < 2000 && hash.has('db') ? Number(hash.get('db')) : 3000;
  let dbSilent = false;
  async function askDb(mode, act, ms = DB_MS) {
    let from = Date.now(), late = dbSilent, t;
    const asked = stateDo(mode, (st) => act(st, () => late)), heard = () => { dbSilent = late && Date.now() - from >= ms; };
    asked.then(heard, heard);
    const end = new Promise((ok, no) => {
      const stop = () => {
        // The browser had stopped the tab, and not the database: it has its time from now on.
        if (!late && Date.now() - from > 2 * ms) { from = Date.now(); t = setTimeout(stop, ms); return; }
        late = dbSilent = true;
        no(new Error('the database of the browser does not answer'));
      };
      if (late) stop(); else t = setTimeout(stop, ms);
    });
    try { return await Promise.race([asked, end]); } finally { clearTimeout(t); }
  }
  const CARD_KEY = 'card ';        // + the card's key; '!' is the next character after the space
  // key -> the parts of its record as saved, compared by identity, and the mark of the save that wrote it. The page's own record
  // names the mark of each card: so a page sees which cards another tab has written since.
  const savedCards = new Map();
  // A card the page has not read in full (a cut body of an older shape) is not judged: not read yet, never a problem.
  const readInFull = (i) => !i._cut && typeof i.body === 'string';
  const judged = new Map();        // key -> what its checks read, and what they said
  function problemsOf(i) {
    if (!readInFull(i)) return null;
    // Each draw asks for every card; the checks run again only where something they read has changed.
    const labels = labelsOf(i), reads = [i.state, i.body, labels.join('\n'), traceOf(i._repo)];
    const was = judged.get(i._key);
    if (was && was.reads.every((x, n) => x === reads[n])) return was.why;
    const why = SEChecks.problems({ state: i.state, labels, body: i.body }, null, traceOf(i._repo));
    judged.set(i._key, { reads, why });
    return why;
  }
  // A card as GitHub sent it, with the page's two keys; what the page computed (its shares) is not kept.
  function wholeIssue(i) {
    const out = {};
    for (const k of Object.keys(i)) if (k === '_repo' || k === '_key' || k === '_cut' || !k.startsWith('_')) out[k] = i[k];
    return out;
  }
  let saveTimer = null;
  function saveSoon() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      saveTimer = null;
      const tag = (await sha256Hex(tokens().join('\n'))).slice(0, 12);
      const snap = {
        shape: SHAPE, repos: repos().join('\n'), tokenTag: tag, me,
        repoState: [...repoState].filter(([, st]) => st.read).map(([k, st]) => [k, { headEtag: st.headEtag, since: st.since, sinceEtag: st.sinceEtag, listAt: st.listAt, left: st.left, pages: st.pages, done: st.done, read: true }]),
        calFiles: [...calFiles],
        traces: [...traces],
        far: [...far], miles: [...miles],
        // The answers that are out, and that no read has shown yet: a start before the next one lists none of them again.
        moved: [...overrides].filter(([, ov]) => isOut(ov.id)),
        // MVP's two cards as read, so a restart asks for them with their ETag (CP1.13).
        opened: swKeys.filter((k) => opened.has(k)).map((k) => [k, opened.get(k)]),
      };
      const parts = new Map([...issues].map(([k, i]) => [k, [i, ccache.get(k), deps.get(k), outs.get(k)]]));
      const mark = Date.now().toString(36) + Math.random().toString(36).slice(2, 8), markOf = (k) => (savedCards.get(k) || [])[4];
      let fresh;
      try {
        await stateDo('readwrite', (st) => {
          const had = st.get('snap');
          had.onsuccess = () => {
            // A card that another tab wrote since may be older than this record of the page, and the next start would never ask for
            // what changed on it: it is written too. With no marks, for the browser emptied the store or an older page wrote it, each is.
            const there = new Map((had.result || {}).marks || []);
            fresh = [...parts].filter(([k, x]) => !savedCards.has(k) || !there.has(k) || there.get(k) !== markOf(k) || x.some((v, n) => v !== savedCards.get(k)[n]));
            if (!there.size) st.delete(IDBKeyRange.bound(CARD_KEY, 'card!'));
            for (const k of [...there.keys(), ...savedCards.keys()]) if (!parts.has(k)) st.delete(CARD_KEY + k);
            const now = new Set(fresh.map(([k]) => k));
            snap.marks = [...parts.keys()].map((k) => [k, now.has(k) ? mark : markOf(k)]);
            for (const [k, [i, cc, dep, out]] of fresh) st.put({ issue: wholeIssue(i), cc, dep, out }, CARD_KEY + k);
            st.put(snap, 'snap');
          };
        });
        for (const [k, x] of fresh) savedCards.set(k, [...x, mark]);
        for (const k of [...savedCards.keys()]) if (!parts.has(k)) savedCards.delete(k);
        store(OLD_KEY, null);
        document.body.dataset.cache = 'saved';
      } catch (e) { /* full or blocked: no saved state */ }
    }, 200);
  }
  // An older shape, migrated in the browser: shape 1 kept only the front matter of each body, so those cards are
  // marked cut and read in full by their list (a few requests), never judged cut.
  function migrate(snap) {
    if (!snap) return null;
    if (snap.shape === SHAPE) return snap;
    if (snap.shape === 2) {
      const cc = new Map(snap.ccache), dep = new Map(snap.deps);
      return Object.assign(snap, { shape: SHAPE, cards: snap.issues.map((i) => ({ issue: i, cc: cc.get(i._key), dep: dep.get(i._key) })) });
    }
    if (snap.shape == null && Array.isArray(snap.issues)) {
      for (const i of snap.issues) i._cut = true;
      return Object.assign(snap, { shape: SHAPE, cards: snap.issues.map((i) => ({ issue: i })) });
    }
    return null;
  }
  async function loadSnap() {
    let snap = null;
    try {
      // Both in one transaction, so no save of another tab comes between.
      let cards;
      // The saved copy is large, and with no network it is all that the page has: it gets more time.
      snap = await askDb('readonly', (st) => { cards = st.getAll(IDBKeyRange.bound(CARD_KEY, 'card!')); return st.get('snap'); }, 5 * DB_MS);
      if (snap && snap.shape === SHAPE) snap.cards = cards.result;
    } catch (e) { snap = null; }
    if (!snap) { try { snap = JSON.parse(localStorage.getItem(OLD_KEY) || 'null'); } catch (e) { snap = null; } }
    return migrate(snap);
  }
  function restore(snap) {
    issues.clear(); repoState.clear(); ccache.clear(); deps.clear(); outs.clear(); settled.clear(); far.clear(); miles.clear(); savedCards.clear(); proof.clear(); notes.clear(); calFiles.clear(); traces.clear();
    me = snap.me;
    const marks = new Map(snap.marks || []);
    for (const { issue, cc, dep, out } of snap.cards) {
      // An older page wrote the keys as the repository was typed: such a record is written again under its new key.
      const was = issue._key, k = issue._key = keyOf(issue._repo, issue.number);
      issues.set(k, issue);
      if (cc) ccache.set(k, cc);
      if (dep) { for (const b of dep.blockers) b.key = b.key.toLowerCase(); deps.set(k, dep); }
      if (out) outs.set(k, out);
      // Read from its own record: nothing to write until a part changes.
      if (!snap.issues) savedCards.set(was, [issue, cc, dep, out, marks.get(was)]);
    }
    for (const [k, v] of snap.repoState) { for (const p of v.pages || []) p.keys = p.keys.map((x) => x.toLowerCase()); repoState.set(k, v); }
    for (const [k, v] of snap.calFiles || []) calFiles.set(k, v);
    for (const [k, v] of snap.traces || []) traces.set(k, v);
    for (const [k, v] of snap.far || []) far.set(k, v);
    for (const [k, v] of snap.miles || []) miles.set(k, v);
    for (const [k, v] of snap.opened || []) opened.set(k.toLowerCase(), v);
    for (const [k, ov] of snap.moved || []) if (issues.has(k) && !overrides.has(k) && isOut(ov.id)) overrides.set(k, ov);
    computeFlow();
    calibrate();
    // Answers and replies come from the cached comments; no request. The saved comments lack the answers just given.
    for (const i of issues.values()) {
      const s = stateOf(i);
      const c = ccache.get(i._key);
      if (overrides.has(i._key) && ANSWERED[s[0]]) { proof.set(i._key, ownProof()); continue; }
      if (!c || i.state !== 'open' || s.length !== 1) continue;
      if (ANSWERED[s[0]]) { const j = SEChecks.judge(c.comments, s[0]); proof.set(i._key, { ok: j.ok, why: j.why, by: j.by, via: j.via, updated: i.updated_at }); }
      if (s[0] === LABEL['wait-input'] || s[0] === LABEL['wait-output']) notes.set(i._key, saidIn(c.comments));
    }
  }
  // One ask per repository for what changed since the saved state, with its ETag; on a change, comments and links of the changed issues
  // only. The calibration file is asked with its ETag too.
  async function revalidate() {
    let changed = false;
    // All repositories at once: the connection marks show first.
    await Promise.all(repos().map(async (repo) => {
      const st = rs(repo);
      const had = st.error;
      try {
        if (await readChanges(repo)) { renderSoon(); changed = true; }
        if (listDue(st) && await openList(repo)) { renderSoon(); changed = true; }
        st.conn = 'ok'; st.error = null;
        connected();
        await readCalibration(repo);
        // A card not read in full (a cut body of an older shape): its list is read in full once.
        if ([...issues.values()].some((i) => i._repo === repo && i.state === 'open' && !readInFull(i))) {
          await openList(repo, true);
          renderSoon(); changed = true;
        }
      } catch (e) {
        if (!repoError(e)) throw e;
        st.error = repoErrorText(e); st.conn = 'error';
      } finally { drawWhere(); }
      if (st.error && st.error !== had) changed = true;
    }));
    await fillDetails(false);
    render();
    if (changed) saveSoon();
  }
  async function clearCache() {
    stats.forget();
    finished.forget();
    store(OLD_KEY, null);
    savedCards.clear();
    try { await stateDo('readwrite', (st) => st.clear()); } catch (e) { /* not there */ }
    delete document.body.dataset.cache;
  }
  // ---------- Flow tags: BUFnn and DEPnn ----------
  // From GitHub's links (src/page/links.js). BUF: open packages whose only open blocker is this one (done, they become free).
  // DEP n: open packages that depend on this one, directly or through others. What is not read yet shows as "?".
  const deps = new Map();          // key -> {updated, etag, blockers: [{key, state}]}: what the card waits for
  const outs = new Map();          // key -> {updated, etag, waiting: [{key, state}]}: what waits for the card
  const settled = new Map();       // key -> the counts for which its open blockers were all known
  let links = LINKS.weigh({ cards: issues, ins: deps, outs, settled, all: false }); // what they tell (computeFlow)
  let openBlockers = new Map();    // key -> the keys of its open blockers
  // The same of an issue on the path to an urgent card that is not among the cards: a milestone, or one of a repository that
  // is not on the list. Apart from `deps`, so no tag counts it.
  const far = new Map();
  const READS = { in: deps, out: outs };
  const needsDeps = (i) => i.state === 'open' && LINKS.count(i, 'in') > 0 && links.lacks(i._key);
  async function depTask(i, end = 'in') {
    const mark = LINKS.mark(i, end), reads = READS[end];
    reads.set(i._key, Object.assign({ updated: mark }, await linksOf(i._repo, i.number, reads.get(i._key), end)));
    computeFlow();
  }
  // A card that left the list. Closed, it holds no other one any more: known at once, though GitHub's list counts it later.
  // One that is no card of the flow any more, and open, still does: its links are asked of the others.
  function left(k, now) {
    outs.delete(k);
    if (now && now.state === 'open') { settled.clear(); return; }
    for (const [reads, name] of [[deps, 'blockers'], [outs, 'waiting']]) for (const [y, d] of reads) if (d[name].some((b) => b.key === k)) reads.set(y, Object.assign({}, d, { [name]: d[name].map((b) => (b.key === k ? { key: k, state: 'closed' } : b)) }));
  }
  // A milestone waits for many: the ETag is of the first page alone, so a full one is asked again.
  async function linksOf(repo, n, old, end = 'in') {
    const [way, name] = { in: ['blocked_by', 'blockers'], out: ['blocking', 'waiting'] }[end];
    const r = await gh(repoPath(repo) + '/issues/' + n + '/dependencies/' + way + '?per_page=100', { etag: old && old[name].length < 100 && old.etag });
    if (r.status === 304) return { etag: r.etag, [name]: old[name] };
    let list = r.data || [];
    for (let p = nextLink(r.link); p;) { const more = await gh(p); list = list.concat(more.data); p = nextLink(more.link); }
    return { etag: r.etag, [name]: list.map((b) => ({ key: keyOf(R.repoOfIssue(b), b.number), state: b.state })) };
  }
  // The open milestones of a repository and what each waits for. No view shows them: the order of the work goes by them
  // (SPEC R3.c), and so does the rank. Where GitHub does not give them, the page goes on without.
  const miles = new Map();         // repo -> { etag, list: its milestones, read: { key: what linksOf read, with its mark } }
  const milesOf = (repo) => miles.get(repo) || { list: [], read: {} };
  async function readMilestones(repo) {
    const old = milesOf(repo);
    try {
      const r = await gh(repoPath(repo) + '/issues?labels=' + encodeURIComponent(MILESTONE) + '&state=open&per_page=100', { etag: old.etag });
      const now = { etag: r.etag, list: r.status === 304 ? old.list : r.data.filter((i) => !i.pull_request).map((i) => Object.assign(i, { _repo: repo, _key: keyOf(repo, i.number) })), read: {} };
      for (const i of now.list) {
        const mark = LINKS.mark(i, 'in'), had = old.read[i._key];
        now.read[i._key] = had && had.mark === mark ? had : Object.assign({ mark, blockers: [] }, (i.issue_dependencies_summary || {}).blocked_by > 0 && await linksOf(repo, i.number, had && had.etag && had));
      }
      miles.set(repo, now);
    } catch (e) {
      if (e.status === -1 || rateLimited(e) || e.status === 401) throw e;
      if (e.status >= 500) linksMissed = true;
    }
  }
  // The keys of the open blockers in an answer of linksOf.
  const openIn = (d) => d && d.blockers.filter((b) => (issues.get(b.key) || b).state === 'open').map((b) => b.key);
  function computeFlow() {
    links = LINKS.weigh({ cards: issues, ins: deps, outs, settled, all: allRead() });
    openBlockers = links.blockers;
  }
  // The shares of green, yellow and red lines of a waiting work item (PS2.10), from the body of the list read. The
  // saved state keeps only the front matter, so it keeps the shares with it.
  function sharesOf(i) {
    if (i._shares) return i._shares;
    if (!readInFull(i)) return null;
    const st = stateOf(i)[0];
    if ((st !== LABEL['wait-input'] && st !== LABEL['wait-output']) || !SEChecks.isWorkItem(i.body)) return null;
    const w = SEChecks.workItem(i.body);
    if (!w.order.length) return null;
    i._shares = reviewed(i._repo, i).shares;
    return i._shares;
  }
  const flowOf = (i) => links.flow(i._key);
  const orUnread = (n) => (n == null ? '?' : String(n));
  function drawShares(span, i) {
    span.textContent = '';
    const sh = sharesOf(i);
    if (!sh) return;
    const pct = (c) => el('span', { class: c + (sh[c] ? '' : ' zero'), text: sh[c] + '%' });
    span.append(el('span', { class: 'shares', title: sh.g + '% green, ' + sh.y + '% yellow, ' + sh.r + '% red' }, pct('g'), ' ', pct('y'), ' ', pct('r')), ' ');
  }
  function fillFlow(span, i) {
    const f = flowOf(i);
    drawShares(span, i);
    // Like the status band's cells (DEC-U61): label and two digits, 99 means 99 or more.
    const two = (n) => (n == null ? '?' : String(Math.min(99, n)).padStart(2, '0')), tag = (name, n, title) => el('span', { class: name + (n ? '' : ' zero'), title: n == null ? 'Not read yet' : title, text: name.toUpperCase() + two(n) });
    span.append(tag('buf', f.buf, 'Done, this frees ' + f.buf + ' issue(s)'), ' ', tag('dep', f.dep, f.dep + ' open issue(s) depend on this'));
    return span;
  }

  // ---------- Replies to the person's note ----------
  const FOOTER = /^Generated by Claude Code$/;
  // Leaves the footer of a session out of a rendered comment.
  function withoutFooter(body) {
    const last = body.lastElementChild;
    if (last && FOOTER.test(last.textContent.trim())) { const rule = last.previousElementSibling; last.remove(); if (rule && rule.tagName === 'HR') rule.remove(); }
  }
  // Folded lines above the card. The answers are one; its head says which note they answer. Each find is one, headed by its
  // own first sentence.
  function repliesEl(k) {
    const list = notes.get(k);
    if (!list || !list.length) return null;
    const all = document.createDocumentFragment();
    const fold = (head) => { const d = el('details', { class: 'replies' }, el('summary', { class: 'replies-head', text: head })); all.append(d); return d; };
    let answers = null;
    for (const c of list) {
      const app = c.performed_via_github_app;
      const who = ((c.user && c.user.login) || 'unknown') + (app ? ' via ' + (app.slug || app.name || 'an app') : '');
      const doc = new DOMParser().parseFromString('<div id="r">' + (c.body_html || '') + '</div>', 'text/html');
      const body = el('div', { class: 'reply-body' });
      body.append(clean(doc.getElementById('r')));
      withoutFooter(body);
      const box = ANSWERS.isFind(c) ? fold(leadOf(body.children[1] || body)) : answers = answers || fold('Answer to: ' + firstWords(REPLIES.noteOf(personAnswers(ccache.get(k).comments).pop())));
      box.append(el('div', { class: 'reply' }, el('p', { class: 'reply-meta', text: who + ' · ' + new Date(c.created_at).toLocaleString() }), body));
    }
    return all;
  }

  // Bless is for the text of the issue.
  const newerEl = (k) => (ANSWERS.newer((ccache.get(k) || {}).comments) ? el('p', { class: 'newer', text: 'A comment replaces this text. Bless does not cover it.' }) : '');

  // ---------- Estimates and the calibration in Git (DEC-U72) ----------
  // Each body carries `estimate_min: <n>` in its front matter: the agent's own guess. The factor is the median of
  // real/estimate over the entries of `.se/calibration.yaml` in the repositories, once there are 3 or more; else 1.
  // The integrator writes the entries; the page only reads the file, with its ETag. Agents do not read it.
  function estimateOf(i) { return SEChecks.estimateOf(i.body); }
  // A row's minutes: the estimate times the calibration factor, rounded to 5 minutes (CP1.9). No estimate: null, never zero.
  function rowMin(i) {
    const e = estimateOf(i);
    return e == null ? null : Math.round(Math.max(0, e * factor().f) / 5) * 5;
  }
  // Minutes; hours and minutes; or days and hours (DEC-U69).
  function fmtMin(x) {
    const m = Math.round(Math.max(0, x) / 5) * 5;
    if (m === 0) return 'under 5 min';
    if (m < 60) return m + ' min';
    if (m < 24 * 60) return Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '');
    const h = Math.round(m / 60);
    return Math.floor(h / 24) + ' d' + (h % 24 ? ' ' + (h % 24) + ' h' : '');
  }
  const calFiles = new Map();      // repo -> {etag, builds: [{item, est, real}]}
  let calib = { f: 1, n: 0 };
  function factor() { return calib; }
  // The file's entries: "- item: owner/name#n", "estimate_min: n", "real_min: n". Comments and other keys are skipped.
  function parseCalibration(text) {
    const out = [];
    let cur = null;
    for (const line of String(text || '').split('\n')) {
      const m = /^\s*(-\s+)?(item|estimate_min|real_min):\s*(.*?)\s*$/.exec(line.replace(/(^|\s)#.*$/, ''));
      if (!m) continue;
      if (m[1]) { cur = {}; out.push(cur); }
      if (cur) cur[m[2]] = m[3].replace(/^["']|["']$/g, '');
    }
    return out.map((x) => ({ item: x.item || '', est: Number(x.estimate_min), real: Number(x.real_min) })).filter((x) => x.est > 0 && x.real > 0);
  }
  // A file of a repository with its ETag: { etag, text }, or { text: null } where there is none. `old` is the last one.
  async function readFile(repo, path, old) {
    try {
      const r = await gh(repoPath(repo) + '/contents/' + path.split('/').map(encodeURIComponent).join('/'), { etag: old && old.etag, raw: true });
      return r.status === 304 ? old : { etag: r.etag, text: r.data };
    } catch (e) {
      if (e.status === 404) return { text: null };
      throw e;
    }
  }
  // The trace of a repository (TR1): the file that the setting `trace` of its settings files names. `why` says that it
  // could not be read: its cards are then not checked against it, and the page says so.
  // The file of its streams is read with it; `noStreams` says why there is none.
  const traces = new Map();        // repo -> { files: { path: {etag, text} }, values, trace, why, streams, noStreams }
  const traceOf = (repo) => (traces.get(repo) || {}).trace || null;
  // The decision records of a repository (the setting `records`), read with its trace: { files, records }, or null.
  const recordsOf = (repo) => (traces.get(repo) || {}).records || null;
  const repoOfKey = (k) => (opened.get(k) || {}).repo || (issues.get(k) || {})._repo;
  async function readTrace(repo) {
    const old = traces.get(repo) || { files: {}, trace: null, why: '' };
    const now = { files: {}, trace: null, why: '' };
    let path;
    const read = async (p) => { path = p; now.files[p] = await readFile(repo, p, old.files[p]); return now.files[p].text; };
    try {
      const files = { 'se.yaml': await read('se.yaml') };
      let s = SETTINGS.fromFiles(files);
      if (!s.from) { files['flow.yaml'] = await read('flow.yaml'); s = SETTINGS.fromFiles(files); }
      now.values = s.values;
      if (s.values.trace) {
        const text = await read(s.values.trace);
        now.trace = old.trace && now.files[path] === old.files[path] ? old.trace : JSON.parse(text);
      }
      if (s.values.streams) {
        const text = await read(s.values.streams);
        try { now.streams = old.streams && now.files[path] === old.files[path] ? old.streams : text && YAML.parse(text); } catch (e) { now.noStreams = path + ' could not be read (' + e.message + '). Remedy: fix the file.'; }
      }
      const gone = (id) => { now.why = path + ', which the setting ' + id + ' names, is not there. Remedy: add the file, or fix the setting.'; };
      if (s.values.trace && !now.trace) gone('trace');
      const names = SETTINGS.filesOf(s.values.records), texts = [];
      for (const p of names) { texts.push(await read(p)); if (texts[texts.length - 1] == null) gone('records'); }
      if (names.length && !texts.includes(null)) {
        const same = old.records && old.records.files.join() === names.join() && names.every((p) => now.files[p] === old.files[p]);
        now.records = same ? old.records : { files: names, records: texts.flatMap(RECORDS.recordsOf) };
      }
    } catch (e) {
      if (e instanceof HttpError && !repoError(e)) throw e;
      now.why = path + ' could not be read (' + e.message + '). Remedy: ' + (e instanceof HttpError ? 'give its token "Contents: Read" in the help.' : 'fix the file.');
    }
    traces.set(repo, now);
    if (now.trace !== old.trace || now.streams !== old.streams || now.why !== old.why || !old.values) renderSoon();
    if (now.records !== old.records) drawRecords(repo);
    if (now.trace !== old.trace) for (const e of document.querySelectorAll('.meta-box')) e.drawTrace();
  }
  // Other records: a design that has the list may have other red lines.
  function drawRecords(repo) {
    for (const i of issues.values()) if (i._repo === repo && readInFull(i) && RECORDS.listed(i.body)) delete i._shares;
    for (const [k, o] of opened) if (o.repo === repo && RECORDS.listed(o.issue.body || '')) { const d = itemEls.get(k); if (d && $('.panel', d).dataset.loaded) drawPanel(k); }
    swDrawn = '';
    renderSoon();
  }
  async function readCalibration(repo) {
    await readTrace(repo);
    readPieces(repo);
    const old = calFiles.get(repo);
    try {
      const f = await readFile(repo, CALIBRATION, old);
      if (f !== old) calFiles.set(repo, { etag: f.etag, builds: parseCalibration(f.text) });
    } catch (e) {
      // The token cannot read files: the estimates stay as they are (factor 1).
      if (!repoError(e)) throw e;
      calFiles.delete(repo);
    }
    calibrate();
  }
  // A card of MVP that is such a piece asks nothing any more: the next one comes, unless words stand on it.
  function pieceCame() {
    const i = issues.get(swTop);
    if (i && PIECES.has(i._repo, i.number) && !swEl.text.value.trim()) swGo(null);
    renderSoon();
  }
  // The provisional branch holds up nothing: the list comes when it is read, and what the device kept of it stands until then.
  function readPieces(repo) {
    // The start does not wait for the settings: most repositories name no branch of their own.
    PIECES.read(repo, (traces.get(repo) || {}).values || SETTINGS.defaults()).catch((e) => { if (rateLimited(e)) handleError(e); });
  }
  function calibrate() {
    const seen = new Map();
    for (const f of calFiles.values()) for (const x of f.builds) seen.set(x.item || seen.size, x);
    const ratios = [...seen.values()].map((x) => x.real / x.est).sort((a, b) => a - b);
    const n = ratios.length;
    const med = n ? (n % 2 ? ratios[(n - 1) / 2] : (ratios[n / 2 - 1] + ratios[n / 2]) / 2) : 1;
    const f = n >= 3 ? med : 1;
    // A new factor changes every row and header at once, also when no item changed (CP1.9).
    if (f !== calib.f) renderSoon();
    calib = { f, n };
  }

  // ---------- Details per item, in the order of the queues ----------
  // Rank: 0 "Waiting for you", 1 "Being worked on", 2 the buffer and other open items, 3 done items.
  function rank(i) {
    if (i.state !== 'open') return 3;
    const s = stateOf(i);
    const st = s.length === 1 ? s[0] : null;
    if (st === LABEL['wait-input'] || st === LABEL['wait-output']) return 0;
    if (st === LABEL['design'] || st === LABEL['build']) return 1;
    return st === LABEL['done'] ? 3 : 2;
  }
  // At most this many detail requests at once. The rate limit handling of gh() stays as it is: a refused request
  // stops the rest, and the page pauses as GitHub asks.
  const POOL = 5;
  function detailTasks(force) {
    const tasks = [];
    const order = [...issues.values()].sort(planCmp(repos()));
    for (const i of order) {
      const s = stateOf(i);
      const answered = i.state === 'open' && s.length === 1 && ANSWERED[s[0]];
      const waiting = i.state === 'open' && s.length === 1 && (s[0] === LABEL['wait-input'] || s[0] === LABEL['wait-output']);
      if (!answered && !overrides.has(i._key)) proof.delete(i._key);
      if (!waiting) notes.delete(i._key);
      for (const end of ['in', 'out']) if (!(i.state === 'open' && LINKS.count(i, end) > 0)) READS[end].delete(i._key);
      const r = rank(i);
      // Swipe (CP1.13) reads comments only for the card on screen and the next one, and no dependency links (but see pathTasks):
      // a phone spends little of the rate limit. The list reads the rest when it opens.
      const sw = readsFew();
      if (needsComments(i) && (!sw || swKeys.includes(i._key))) tasks.push({ r, key: i._key, what: 'comments', run: () => commentTask(i, force) });
    }
    // A stable sort: in plan order inside each rank, so the rows fill from the top.
    return tasks.map((t, n) => [t, n]).sort((a, b) => a[0].r - b[0].r || a[1] - b[1]).map(([t]) => t);
  }
  // The links, those first that most cards wait for: in the order of the queues they would cost SE 126 reads, not 74. What to
  // ask is known only from the answers before it, so each is picked when its turn comes.
  function linkTasks() {
    const asked = new Set(), going = [];
    return () => {
      const x = links.next({ asked, going: going[0] });
      if (!x) return null;
      asked.add(x.end + ' ' + x.key);
      going.push(x.end);
      return async () => { try { const i = issues.get(x.key); if (i) await depTask(i, x.end); } finally { going.pop(); } };
    };
  }
  // Runs the tasks, POOL at a time, with a draw after each; the first failure stops the rest. `more()`: one more task
  // after them, or null.
  async function inPool(tasks, more = () => null) {
    let next = 0;
    let failure = null;
    const going = new Set();       // an answer on its way may name the next task
    const worker = async () => {
      while (!failure) {
        const t = tasks[next++] || more();
        if (!t && !going.size) return;
        if (!t) { await Promise.race(going); continue; }
        const run = (async () => { try { await (t.run || t)(); renderSoon(); } catch (e) { failure = failure || e; } finally { going.delete(run); } })();
        going.add(run);
        await run;
      }
    };
    await Promise.all(Array.from({ length: POOL }, worker));
    if (failure) throw failure;
  }
  async function fillDetails(force) {
    computeFlow();
    calibrate();
    const asked = new Set();
    linksMissed = false;
    try {
      await inPool(detailTasks(force).concat(readsFew() ? pathTasks(asked) : repos().filter((repo) => rs(repo).read && !rs(repo).error).map((repo) => () => readMilestones(repo))), readsFew() ? undefined : linkTasks());
      // The links just read may name one more card on the path.
      for (let more; (more = pathTasks(asked)).length;) await inPool(more);
    } catch (e) { partial = true; throw e; } finally { computeFlow(); } // whoever asked: the next poll reads the rest
    const path = urgentPath();
    for (const k of far.keys()) if (!path.has(k)) far.delete(k);
  }
  // The links on the path to an urgent card, each asked once in a read. They serve the order alone: where GitHub does not
  // give one, the path ends there, and the page goes on. After a fault of GitHub the next poll asks again.
  let linksMissed = false;
  const pathTasks = (asked) => [...urgentPath()].filter((k) => !asked.has(k) && (!issues.has(k) || needsDeps(issues.get(k)))).map((k) => {
    asked.add(k);
    return async () => {
      const i = issues.get(k), repo = R.repoOf(k);
      try {
        if (i) await depTask(i);
        else far.set(k, await linksOf(repos().find((x) => sameRepo(x, repo)) || repo, R.numberOf(k), far.get(k)));
      } catch (e) {
        if (e.status === -1 || rateLimited(e) || (i && e.status === 401)) throw e;
        if (e.status >= 500) linksMissed = true;
      }
    };
  });

  // ---------- The waiting item ----------
  function tabOf(i) { const st = stateOf(i)[0]; return st === LABEL['wait-output'] || st === LABEL['done'] ? 'output' : 'input'; }
  function writeBlock() {
    if (!me) return 'The token user is not known yet.';
    return null;
  }
  async function openPanel(k) {
    const d = itemEls.get(k);
    const i = issues.get(k);
    if (!d || !i) return;
    if (d.dataset.inQueue !== 'waiting') { fillInfo(i, d); return; }
    const p = $('.panel', d);
    if (p.dataset.loaded === '1' && (opened.get(k) || {}).etag) { if (p.dataset.replies !== repliesMark(k) || drawn.get(p) !== opened.get(k)) drawPanel(k); return; }
    // While GitHub cannot be asked, the text that is here already; opened again later, the row reads it in full.
    const atHand = () => mute() && (opened.get(k) || asListed(i));
    let o = atHand();
    if (!o) try {
      p.textContent = 'Loading…';
      delete p.dataset.loaded;
      drawActs(d, true);
      // Its comments too: a find in them may say that the text is not the last word (SPEC R5.h).
      const [r] = await Promise.all([gh(repoPath(i._repo) + '/issues/' + i.number, { media: 'application/vnd.github.full+json' }), needsComments(i) && commentTask(i, false)]);
      o = { etag: r.etag, issue: r.data, repo: i._repo };
    } catch (e) { p.textContent = tokens().length ? 'Could not read the issue: ' + e.message : unreadText(); handleError(e); o = atHand(); }
    if (o) { opened.set(k, o); drawPanel(k); }
  }
  const repliesMark = (k) => String((notes.get(k) || []).length);
  const drawn = new WeakMap();     // panel -> the copy of the card it shows
  function drawPanel(k, note, text) {
    const d = itemEls.get(k);
    const o = opened.get(k);
    if (!d || !o) return;
    const p = $('.panel', d);
    const ta = $('.answer-text', d);
    if (text != null) ta.value = text;
    const tab = tabOf(o.issue);
    p.textContent = '';
    // A work item (PS2.10) needs no written summary: the page generates its Bottom line.
    const wi = SEChecks.isWorkItem(o.issue.body);
    const box = wi ? null : extractSummary(o.issue.body_html, tab);
    const cc = ccache.get(k);
    const sum = wi ? buildWorkItem(k, d, o.issue, cc && cc.comments) : buildTicket(o.issue.body_html, tab, cc && cc.comments);
    const replies = repliesEl(k);
    if (!wi && !box) sum.prepend(el('p', { class: 'none summary', text: 'No summary: this ' + (tab === 'output' ? 'design output' : 'design input') + ' has no "For the person" section. Send it back.' }));
    // Without a summary there is nothing to bless: the row keeps Send back, Park and Comment.
    d.dataset.noSummary = wi || box ? '' : '1';
    p.dataset.loaded = '1';
    drawn.set(p, o);
    drawActs(d, true);
    p.append(replies || '', newerEl(k), sum);
    const msg = $('.msg', d);
    if (msg.textContent === UNSEEN) msg.textContent = '';
    const block = writeBlock();
    if (block) msg.textContent = block;
    if (note) msg.textContent = note;
    p.dataset.replies = repliesMark(k);
  }
  // ---------- The answer buttons and the comment bubble (CP1.5) ----------
  // Four buttons at the end of each row under "Waiting for you": Bless, Send back, Park (Unpark), Comment.
  // They are drawn again only when what they show changes, so a poll never takes the focus away.
  // Bless waits until the text of the card is there (SPEC R5.m): on MVP, and in an opened row. A folded row shows no text by design.
  const UNSEEN = 'Its text is not here yet: bless it once you see it.';
  function drawActs(d, show) {
    const bar = $('.row-acts', d);
    if (!show) {
      if (bar.dataset.sig) { bar.textContent = ''; delete bar.dataset.sig; closeBubble(d, false); }
      return;
    }
    const k = d.dataset.key;
    const i = issues.get(k);
    const o = opened.get(k);
    const tab = tabOf(o ? o.issue : i || {});
    const parked = d.dataset.part === 'parked';
    const noSum = d.dataset.noSummary === '1';
    const block = writeBlock();
    // A work item read in full: the lines that keep Bless greyed out (PS2.10 D2).
    const waits = o && SEChecks.isWorkItem(o.issue.body) ? wiBlockers(k, o.issue) : [];
    const unseen = d.open && $('.panel', d).dataset.loaded !== '1';
    const wait = unseen ? UNSEEN : waits.length ? waitText(k, o.issue, waits) : '';
    const sig = [tab, parked, noSum, !!block, wait].join('|');
    if (bar.dataset.sig === sig) return;
    const had = bar.contains(document.activeElement) ? document.activeElement.dataset.act : null;
    bar.dataset.sig = sig;
    bar.textContent = '';
    const ta = $('.answer-text', d);
    const msg = $('.msg', d);
    const acts = [];
    if (!noSum) acts.push(['bless', 'Bless']);
    acts.push(['send-back', 'Send back'], parked ? ['unpark', 'Unpark'] : ['park', 'Park'], ['comment', 'Comment']);
    for (const [act, label] of acts) {
      const b = el('button', { type: 'button', 'data-act': act, text: label });
      if (act === 'comment') {
        b.setAttribute('aria-expanded', String(!$('.bubble', d).hidden));
        b.setAttribute('aria-controls', $('.bubble', d).id);
        b.addEventListener('click', () => ($('.bubble', d).hidden ? openBubble(d) : closeBubble(d, true)));
      } else {
        if (block) b.disabled = true;
        // A greyed-out Bless keeps its tooltip: aria-disabled, not disabled, so the person reads which lines wait.
        if (act === 'bless' && wait) { b.setAttribute('aria-disabled', 'true'); b.title = wait; }
        b.addEventListener('click', () => {
          if (b.getAttribute('aria-disabled') === 'true') { msg.textContent = b.title; return; }
          return act === 'park' || act === 'unpark' ? parkItem(k, act === 'park', msg, bar) : answer(k, act, ta, msg, bar);
        });
      }
      bar.append(b);
    }
    const again = had && ($('[data-act="' + had + '"]', bar) || $('[data-act="comment"]', bar));
    if (again) again.focus();
  }
  // One comment box at a time; what stands in the other one stays.
  function openBubble(d, ask) {
    for (const x of itemEls.values()) if (x !== d) closeBubble(x, false);
    const bubble = $('.bubble', d);
    bubble.hidden = false;
    $('.bubble-ask', bubble).textContent = ask || '';
    const cb = $('.row-acts [data-act="comment"]', d);
    if (cb) cb.setAttribute('aria-expanded', 'true');
    $('.answer-text', bubble).focus();
  }
  function closeBubble(d, focusBack) {
    const bubble = $('.bubble', d);
    if (bubble.hidden) return;
    bubble.hidden = true;
    $('.bubble-ask', bubble).textContent = '';
    const cb = $('.row-acts [data-act="comment"]', d);
    if (cb) { cb.setAttribute('aria-expanded', 'false'); if (focusBack) cb.focus(); }
  }
  // While GitHub cannot be asked: the text of the list is the card's whole text too, and the outbox reads the card before it writes. Else null.
  const mute = () => Date.now() < pausedUntil || statusEl.dataset.conn === 'offline';
  const asListed = (i) => (i && readInFull(i) && SEChecks.isWorkItem(i.body) ? { etag: null, issue: i, repo: i._repo } : null);
  // A button on a folded row reads the issue first, if it is not read yet: the answer needs the body and its ETag.
  async function ensureRead(k, msg) {
    if (opened.has(k)) return opened.get(k);
    const i = issues.get(k);
    if (!i) return null;
    const listed = asListed(i);
    if (listed && Date.now() < pausedUntil) return listed;
    msg.textContent = 'Reading the issue…';
    let r;
    try { r = await gh(repoPath(i._repo) + '/issues/' + i.number, { media: 'application/vnd.github.full+json' }); } catch (e) {
      if (!listed || !(e.status === -1 || rateLimited(e))) throw e;
      handleError(e);
      return listed;
    }
    const o = { etag: r.etag, issue: r.data, repo: i._repo };
    opened.set(k, o);
    msg.textContent = '';
    return o;
  }
  // A tap goes only to the card the finger aimed at (SPEC R5.t): each answering button, and each fold beside them, of the
  // list, of its opened rows and of MVP. A test server may turn the rule off: its tests aim faster than a person.
  guardTaps({
    boxes: '#swipe, .item, .queue > summary',
    selector: ['#swipe', '.item'].flatMap((x) => [x + ' [data-act]', x + ' .fold-btn']).concat('.queue > summary').join(', '),
    idOf(b) {
      const at = (sel) => (b.closest(sel) || { dataset: {} }).dataset, row = at('[data-key], [data-queue]');
      return [b.closest('#swipe') ? swTop : row.key || row.queue, at('[data-line]').line, b.dataset.act || 'fold'].join('|');
    },
    ms: pollFloorMs < 2000 && hash.has('still') ? Number(hash.get('still')) : 500,
  });
  // Draws, and the page stays where it is: the browser would scroll after a row that went to another place.
  function inPlace(draw) {
    if (swipeOn()) { draw(); return; } // a new card starts at its top
    const y = window.scrollY, root = document.documentElement.style;
    root.overflowAnchor = 'none';
    draw();
    window.scrollTo(0, y);
    root.overflowAnchor = '';
  }
  // After a row leaves its place, the focus goes to the row that now has that place, so the keyboard stays there.
  function focusAfter(rowsBefore, d0, hadFocus) {
    if (!hadFocus) return;
    const idx = rowsBefore.indexOf(d0);
    const now = waitingRows().filter((x) => !x.hidden);
    const later = rowsBefore.slice(idx + 1).find((x) => now.includes(x) && x !== d0);
    const t = later ? $('.fold-btn', later) : $('#queues > .queue:not([hidden]) > summary');
    if (t) t.focus({ preventScroll: true });
  }
  async function sha256Hex(s) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s || ''));
    return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  const HUMAN = { input: { 'bless': 'Blessed', 'bless-with-changes': 'Blessed with changes', 'send-back': 'Sent back', 'take-back': 'Yes taken back' },
                  output: { 'bless': 'Blessed', 'bless-with-changes': 'Blessed with changes', 'send-back': 'Sent back' } };
  // The person's answers per line, for the record of an answer. A work item: Bless only when no line waits; the answer
  // names each line (D2, D3). waits: the lines that keep a bless back.
  function lineOpts(k, issue, act) {
    if (!SEChecks.isWorkItem(issue.body)) return { waits: [] };
    const all = wiLines(k, issue);
    const ls = linesOf(k, issue);
    if (act !== 'send-back') { const waits = SEChecks.blockers(all, ls.ans); if (waits.length) return { waits }; }
    const lines = {}, notes = {};
    for (const l of all) {
      if (act !== 'send-back' || ls.ans[l.id]) lines[l.id] = ls.ans[l.id] || 'bless';
      const other = isDecision(l, issue) && ls.ans[l.id] === 'send-back' && otherOf(l) ? 'Take the other option: ' + l.instead : '';
      const note = (ls.notes[l.id] || '').trim() || other;
      if (note) notes[l.id] = note;
    }
    return { waits: [], lines, notes };
  }
  // ---------- Spoken words (SPEC R5.l): the last ones come a moment after the person stops ----------
  // They belong to the issue that they were spoken for. Where its box takes them no more, they are kept as its comment on MVP, and
  // the top of the page says so, with the words.
  const LAST_WORDS_MS = 2000;
  const plus = (a, b) => [a, b].filter((x) => x && x.trim()).join(' ');
  window.SEDictate.home = (f) => {
    const box = f.closest('.ln'), id = box && box.dataset.line, mvp = f === swEl.text;
    const k = mvp ? swTop : (f.closest('[data-key]') || { dataset: {} }).dataset.key;
    if (!k) return null;
    const waits = () => swDeck.some((i) => i._key === k), says = () => ((lineState.get(k) || {}).says || {})[id], was = says();
    return { key: k, here: () => (mvp ? swTop === k : f.isConnected && waits()), late(words) {
      // The line was drawn anew meanwhile, and says the same: its note takes them.
      if (id && was != null && waits() && says() === was) {
        const ls = lineState.get(k), text = ls.notes[id] = plus(ls.notes[id], words);
        for (const ta of document.querySelectorAll('[data-key="' + CSS.escape(k) + '"] .ln[data-line="' + CSS.escape(id) + '"] .answer-text')) ta.value = text;
        return;
      }
      const text = (id ? id + ': ' : '') + words;
      if (swTop === k) { swEl.text.value = plus(swEl.text.value, text); swComment(true); } else swTexts.set(k, plus(swTexts.get(k), text));
      $('#lost').hidden = false;
      $('#lost > ul').append(el('li', {}, el('b', { text: (issues.get(k) || { title: k }).title }), ' Your last spoken words came late, and were not sent: “' + words + '”. They are kept in the comment of this issue on MVP.'));
    } };
  };
  // ui (Swipe, CP1.13): { ask(text), refused(waits), back(note) } take the place of the row's bubble, fold and move.
  const reading = new Set();       // the cards whose answer waits for the last spoken words, or for the read before it: a second tap is the same answer
  async function answer(k, act, ta, msg, buttons, ui) {
    if (reading.has(k)) return;
    msg.className = 'msg';
    const block = writeBlock();
    if (block) { msg.textContent = block; return; }
    const d0 = itemEls.get(k);
    // MVP has one box for all its issues: once another one is on screen, the words of this one are kept beside it.
    const away = () => !!ui && swTop !== k, words = () => (away() ? swTexts.get(k) || '' : ta.value);
    const given = () => { const l = lineState.get(k) || { ans: {}, notes: {} }; return JSON.stringify([words(), l.ans, l.notes]); };
    const box = !ui && ta.closest('.bubble'), shut = box && box.hidden;
    let was = given();
    const wentOn = () => given() !== was || (shut && !box.hidden), label = act === 'send-back' ? 'Send back' : 'Bless';
    const tell = (note) => {
      const { title } = issues.get(k) || (opened.get(k) || { issue: {} }).issue;
      if (away()) { ui.back(k, title, note); return; }
      msg.textContent = note;
      if (!(ui ? swipeOn() : inSight(d0))) sayAtTop(title, note);
    };
    // The answer is for the text on the screen, also where the page has read a newer one since.
    const panel = d0 && d0.open && $('.panel', d0);
    const shown = ui ? swNow.o : panel && panel.dataset.loaded === '1' && drawn.get(panel);
    // The person has not read words that come after the tap: they stand in the box, and the next tap sends them.
    const spoken = window.SEDictate.settle(k, LAST_WORDS_MS);
    if (spoken) {
      reading.add(k);
      msg.textContent = 'Waiting for your last spoken words…';
      const missing = await spoken;
      reading.delete(k);
      if (msg.textContent.startsWith('Waiting for your last')) msg.textContent = '';
      if (missing || wentOn()) { tell('Nothing was sent: your last ' + (missing ? 'spoken words have not come yet: “' + missing + '”. Wait for them or type them' : 'words came after the tap. Read them') + ', then press ' + label + ' again.'); return; }
    }
    const text = words().trim();
    if (shown) opened.set(k, shown);
    // The person's answers per line of a work item (PS2.10): a line sent back is a reason of its own.
    const seen = (opened.get(k) || { issue: issues.get(k) }).issue || {};
    const ls = linesOf(k, seen);
    const notes = Object.keys(ls.notes).filter((id) => ls.notes[id].trim());
    // A decision that names no other option is changed by the words of the person alone.
    const mute = SEChecks.isWorkItem(seen.body) ? wiLines(k, seen).filter((l) => isDecision(l, seen) && !otherOf(l) && !notes.includes(l.id)).map((l) => l.id) : [];
    const lineSent = Object.keys(ls.ans).some((id) => ls.ans[id] === 'send-back' && !mute.includes(id));
    let changes = text;
    if (act === 'bless') try { changes = FORWARD.split(text).text; } catch (e) { msg.textContent = e.message; return; }
    if (act === 'bless' && (changes || notes.length)) act = 'bless-with-changes';
    // Send back needs a reason: the bubble opens with the cursor in it. Nothing is written.
    if (act !== 'bless' && act !== 'bless-with-changes' && !text && !lineSent) {
      msg.textContent = '';
      const no = mute.filter((id) => ls.ans[id] === 'send-back');
      const why = no.length ? no.join(', ') + ' names no other option: say what you want in its place, then Send back again.' : '';
      if (away()) tell(why || 'A send back needs a reason: type it, or send back a line, then Send back again.');
      else if (ui) ui.ask(why || 'A send back needs a reason: type it, or send back a line, then Send back again.');
      else if (d0) openBubble(d0, why || 'Type the reason for the send back, then press Send back again.');
      return;
    }
    // A note for a text that the line has no more is gone by now: that is no word of the person.
    was = given();
    let o;
    reading.add(k);
    try { o = await ensureRead(k, msg); } catch (e) { msg.textContent = 'Could not read the issue: ' + e.message; handleError(e); return; } finally { reading.delete(k); }
    if (!o) return;
    // The person went on with the answer while the issue was read, or opened the box for a word: nobody knows whether they are done.
    // Nothing goes out, the words stay where they are, and the next tap sends all of them.
    if (wentOn()) {
      tell('Nothing was sent: you went on with your answer while the issue was read. Press ' + label + ' again when it is done.');
      return;
    }
    const n = o.issue.number;
    const tab = tabOf(o.issue);
    const wi = SEChecks.isWorkItem(o.issue.body);
    const la = lineOpts(k, o.issue, act);
    if (la.waits.length) {
      if (ui) ui.refused(la.waits, o.issue);
      else if (d0) { d0.open = true; drawActs(d0, true); }
      msg.textContent = waitText(k, o.issue, la.waits);
      return;
    }
    if (!wi && (act === 'bless' || act === 'bless-with-changes') && !extractSummary(o.issue.body_html, tab)) {
      if (d0) { d0.dataset.noSummary = '1'; drawActs(d0, true); }
      msg.textContent = 'No summary: this ' + (tab === 'output' ? 'design output' : 'design input') + ' has no "For the person" section. Send it back.';
      return;
    }
    // Read before the buttons go off: a browser may take the focus from a button that goes off.
    const hadFocus = d0 && d0.contains(document.activeElement);
    for (const b of buttons.children) b.disabled = true;
    const typed = words();
    // Collapse the item to its one row, then take the row out. The row after it takes its place on the screen,
    // so the person does not scroll back up after each answer.
    const rowsBefore = waitingRows();
    const y0 = d0 ? Math.max(0, d0.getBoundingClientRect().top) : 0;
    // A row that the filter hides leaves no place.
    const rows = [...$('#queues').querySelectorAll('.queue:not([hidden]), .item:not([hidden])')];
    const next = d0 && !d0.hidden ? rows[rows.indexOf(d0) + 1] : null;
    if (d0) { d0.open = false; closeBubble(d0, false); }
    // The item moves at once to the queue of its new state; the outbox writes the answer, or puts it back.
    const going = enqueue({ k, repo: o.repo, number: n, act: act === 'send-back' ? act : 'bless', text, lines: la.lines, notes: la.notes, built: act === 'send-back' && tab === 'output' ? builtOn(k) || [] : [], tab, sha: sha256(o.issue.body), given: o.issue.updated_at }, o.issue.title);
    msg.textContent = '';
    if (away()) swTexts.delete(k); else ta.value = '';
    if (swTop === k) swGo(null);
    render();
    if (!ui && next && next.isConnected && !next.hidden) window.scrollBy(0, next.getBoundingClientRect().top - y0);
    if (!ui) focusAfter(rowsBefore, d0, hadFocus);
    const r = await going;
    if (r.ok || r.gone) return;
    if (r.fresh || o.etag) opened.set(k, r.fresh || o);
    // Another tab has read the new text of the card, and this one has not.
    if (r.other && r.note === CHANGED) { opened.delete(k); try { await ensureRead(k, msg); } catch (e) { opened.set(k, o); } }
    if (ui) { ui.back(k, o.issue.title, r.note, typed); return; }
    // The move back folds the row and clears its panel; draw the ticket again, with the person's text.
    drawPanel(k, r.note, typed);
    for (const b of buttons.children) b.disabled = !!writeBlock() && b.dataset.act !== 'comment';
    const d = itemEls.get(k);
    if (d) d.open = true;
    if (!inSight(d)) sayAtTop(o.issue.title, r.note);
  }
  // A card that is not in sight cannot say why its answer was not written: the top of the page says it, with its name.
  const inSight = (d) => !!d && view === 'queues' && d.closest('.queue').open && !d.hidden;
  function sayAtTop(title, note) { if (note === CHANGED) sayLost({ title }); else setBanner(title + ': ' + note, 'error'); }
  // Park and Unpark (CP1.3): one label, se:parked, so phone and desktop agree. No comment: the agents see no change.
  // The row moves at once; a failed write puts it back with the reason.
  async function parkItem(k, on, msg, buttons, ui) {
    const i = issues.get(k) || (opened.get(k) || {}).issue;
    const d0 = itemEls.get(k);
    if (!i || reading.has(k)) return;
    window.SEDictate.halt(k);
    const hadFocus = d0 && d0.contains(document.activeElement); // before the buttons go off, as in answer()
    for (const b of buttons.children) if (b.dataset.act !== 'comment') b.disabled = true;
    // Park folds the row and moves it to "Parked"; the rows below move up. The comment text stays for later.
    const rowsBefore = waitingRows();
    let going;
    inPlace(() => {
      if (d0) { d0.open = false; closeBubble(d0, false); }
      going = enqueue({ k, repo: i._repo, number: i.number, act: on ? 'later' : 'unpark', tab: tabOf(i), sha: sha256(i.body), given: i.updated_at }, i.title);
      if (on && swTop === k) swGo(null);
      render();
    });
    focusAfter(rowsBefore, d0, hadFocus && on);
    const r = await going;
    if (r.ok || r.gone) return;
    if (ui) { ui.back(k, i.title, r.note); return; }
    for (const b of buttons.children) b.disabled = false;
    msg.textContent = r.note;
    if (!inSight(itemEls.get(k))) sayAtTop(i.title, r.note);
  }

  // ---------- Swipe (CP1.13): one waiting card at a time, made for the phone ----------
  // The buttons float under the header: Send back, Park, Comment and Bless, each through the function the row's button
  // calls, so the record is the same. No move of a finger or the mouse answers: up and down scroll the page, as on any
  // page (the person, after a scroll parked a card). Comment opens a speech bubble over the card; a second tap closes it.
  let view = 'mvp';                // the first tab: the one card that matters now (CP1.16)
  const swipeOn = () => view === 'mvp';
  // Statistics shows no issue, so the polls read as little beside it as beside MVP.
  const readsFew = () => swipeOn() || view === 'statistics';
  let swShown = null;              // the card the page last scrolled to the top for
  let swDeck = [];                 // the waiting items in swipe order (render)
  let swKeys = [];                 // the keys of the card on screen and the next one: the only comments Swipe reads
  let swTop = null;                // the key on screen: it stays, whatever a read says, until the person answers or parks it
  let swNow = {};                  // the card on screen as it was drawn: { i: the issue of the list, o: the one read in full }
  const SHOW_MS = pollFloorMs < 2000 && hash.has('show') ? Number(hash.get('show')) : 1500;
  let swFrom = Infinity;           // from when on a start shows a card, though it does not know the whole order yet
  let swDrawn = '';                // what the card shows, so a poll does not draw it again
  let swRaw = false;               // it shows the text as it is written
  let swReadFor = '';              // the keys read last
  let swMissed = false;            // that read failed
  const swTexts = new Map();       // key -> the comment typed on a card that is not on screen
  const swNotes = new Map();       // key -> why its answer was not written, for when it is on screen again
  const swSkip = [];               // parked cards parked again in this pass: to the end, nothing written
  const swEl = { card: $('#sw-card'), body: $('#sw-body'), msg: $('#sw-msg'), text: $('#sw-text'), acts: $('#sw-acts'), reason: $('#sw-reason') };
  function swOrder() {
    const keys = swDeck.map((i) => i._key);
    return keys.filter((k) => !swSkip.includes(k)).concat(swSkip.filter((k) => keys.includes(k)));
  }
  // Another card comes on screen, or none: what was typed stays with its card.
  function swGo(k) {
    if (swTop && swTop !== k) window.SEDictate.halt(swTop);
    if (swTop && swEl.text.value.trim()) swTexts.set(swTop, swEl.text.value);
    swTop = k;
    swEl.text.value = swTexts.get(k) || '';
    swTexts.delete(k);
    swComment(!!swEl.text.value);
    swEl.msg.textContent = swNotes.get(k) || '';
    swNotes.delete(k);
  }
  function drawSwipe() {
    if (!swipeOn()) return;
    const order = swOrder();
    const ready = !!document.body.dataset.ready;
    // The person took its repository off the list, or it left before its text came.
    if (swTop && (!repos().some((r) => sameRepo(r, R.repoOf(swTop))) || (ready && !order.includes(swTop) && !swNow.o))) swGo(null);
    // The next card is the first of the order at that moment.
    if (!swTop && order.length && (ready || Date.now() >= swFrom)) swGo(order[0]);
    const next = order.filter((k) => k !== swTop)[0];
    const keys = [swTop, next].filter(Boolean);
    swKeys = keys;
    $('#swipe').dataset.deck = order.map((k) => k.split('#')[1]).join(',');
    // A card that waits no more, for it was answered elsewhere, stands as it was drawn.
    const stays = !!swTop && !order.includes(swTop);
    // The text of the list, once shown, stays until the card is read: it does not go while the network comes back.
    const listed = !!swNow.o && !swNow.o.etag && swNow.i._key === swTop;
    if (!stays) swNow = { i: issues.get(swTop), o: opened.get(swTop) || (mute() || listed ? asListed(issues.get(swTop)) : null) };
    const { i, o } = swNow;
    const parked = !!i && labelsOf(i).includes(PARKED);
    swEl.card.hidden = !i;
    $('#sw-empty').hidden = !!i;
    drawEmpty();
    $('#sw-bar').hidden = !i;
    if (!i) { swEl.card.dataset.card = ''; swDrawn = ''; return; }
    swEl.card.dataset.card = String(i.number);
    swEl.card.dataset.key = swTop;
    const cc = ccache.get(swTop);
    const tab = tabOf(o ? o.issue : i);
    const wi = SEChecks.isWorkItem((o ? o.issue : i).body);
    // A work item is drawn from its text: the same text, read in full after the one of the list, does not move the page, and no more do comments that are none.
    const sig = [swTop, o ? (wi ? tab + o.issue.body : o.etag) + o.issue.updated_at : '-', cc && cc.comments.length ? cc.updated : '-', parked].join('|');
    const put = (at, text) => { if ($(at).textContent !== text) $(at).textContent = text; };
    if (!stays) {
      // What stands on it is known once the comments of the others are read, and the text on screen does not move for it.
      const built = (tab === 'output' && builtOn(swTop)) || [];
      const group = blessWith(i);
      put('#sw-meta', i._repo + ' #' + i.number + ' · ' + (wi ? (tab === 'output' ? (isProvisional(i) ? 'Provisional: bless design, decisions and result' : 'Implementation: bless the result') : 'Design: bless the plan') : (tab === 'output' ? 'Design output: bless the result' : 'Design input: bless the plan')) + (forHuman(labelsOf(i)) ? ' · ' + HUMAN_WORDS : '') + (parked ? ' · parked' : '') + (group.length ? ' · bless with ' + group.join(', ') : '') + (built.length ? ' · built on it: ' + built.join(', ') : ''));
    }
    put('#sw-title', i.title);
    // GitHub's drawing takes the place of the text as written, but not of a chapter that the person has open.
    const drawnNow = sig === swDrawn && swRaw && !!o.etag && !$('details[open]:not(.bottom-line)', swEl.body) && !swEl.body.contains(document.activeElement);
    if (!stays && (sig !== swDrawn || drawnNow)) {
      swDrawn = sig;
      swRaw = !!o && !o.etag;
      const top = () => ($('.bottom-line', swEl.body) || swEl.body).getBoundingClientRect().top, was = drawnNow && top();
      const d = itemEls.get(swTop);
      swEl.body.textContent = '';
      // A new card starts at the top of the page.
      if (swShown !== swTop) { swShown = swTop; window.scrollTo(0, 0); }
      if (!o || !d) swEl.body.append(el('p', { class: 'meta unread', text: unreadText() }));
      else {
        const replies = repliesEl(swTop);
        swEl.body.append(replies || '', newerEl(swTop));
        swEl.body.append(wi ? buildWorkItem(swTop, d, o.issue, cc && cc.comments) : buildTicket(o.issue.body_html, tab, cc && cc.comments));
        if (!wi && !extractSummary(o.issue.body_html, tab)) swEl.body.prepend(el('p', { class: 'none summary', text: 'No summary: send it back.' }));
      }
      // The lines stay under the eyes.
      if (drawnNow) window.scrollBy(0, top() - was);
    }
    swActs();
    // Until the first read is done the next one still changes, and each change would cost a read.
    const read = ready ? keys : [swTop];
    if (read.join() !== swReadFor) { swReadFor = read.join(); swRead(read); }
  }
  // Bless is greyed out while a line waits, as the row's Bless is (PS2.10), and until the text of the card is there.
  function swActs() {
    const o = swTop && swNow.o;
    const waits = o && SEChecks.isWorkItem(o.issue.body) ? wiBlockers(swTop, o.issue) : [];
    const b = $('[data-act="bless"]', swEl.acts);
    if (!o || waits.length) { b.setAttribute('aria-disabled', 'true'); b.title = o ? waitText(swTop, o.issue, waits) : UNSEEN; }
    else { b.removeAttribute('aria-disabled'); b.title = ''; }
    if (o && swEl.msg.textContent === UNSEEN) swEl.msg.textContent = '';
    for (const x of swEl.acts.children) x.disabled = !!writeBlock();
  }
  // The card on screen and the next one: the issue once (for its HTML and the ETag the answer checks), and its comments
  // with their ETag. A card read already costs nothing until it changes.
  async function swRead(keys) {
    // While GitHub asks the page to wait, each ask would make the wait longer: the first poll after it reads them.
    if (Date.now() < pausedUntil) { swMissed = true; return; }
    try {
      for (const k of keys) {
        const i = issues.get(k);
        if (!i || !swDeck.some((x) => x._key === k)) continue;
        const o = opened.get(k);
        if (!o || !o.etag || o.issue.updated_at !== i.updated_at) {
          const r = await gh(repoPath(i._repo) + '/issues/' + i.number, { etag: o && o.etag, media: 'application/vnd.github.full+json' });
          if (r.status !== 304) {
            opened.set(k, { etag: r.etag, issue: r.data, repo: i._repo });
            // The list, out of sight now, may still show the text of before in an open row: a yes to a line there would look given to the new one.
            if (itemEls.has(k) && itemEls.get(k).open && Object.keys((lineState.get(k) || { ans: {} }).ans).length) openPanel(k);
            saveSoon();
          }
        }
        if (needsComments(i)) await commentTask(i, false);
        drawSwipe();
      }
      // What stands on a provisional output is in its links, and in the comments of the other provisional ones.
      const i = issues.get(swTop);
      if (!i || !isProvisional(i) || builtOn(swTop)) return;
      if (LINKS.count(i, 'out') > 0 && !outs.has(swTop)) await depTask(i, 'out');
      for (const x of mayStandOn(swTop)) await commentTask(x, false);
      drawSwipe();
    } catch (e) { swMissed = true; handleError(e); }
  }
  const swUi = {
    ask(text) { swComment(true); swEl.msg.textContent = text; swEl.text.focus(); },
    refused(waits, issue) {
      swEl.msg.textContent = waitText(swTop, issue, waits);
      for (const id of waits) { const ln = $('.ln[data-line="' + id + '"]', swEl.body); if (ln) ln.classList.add('wait'); }
    },
    // The next card is on screen and stays: the top of the page says it, and the card has the words and the reason.
    back(k, title, note, typed) {
      // Spoken words may have come for it since.
      const all = plus(typed, swTop === k ? swEl.text.value : swTexts.get(k));
      if (typed) { swTexts.set(k, all); if (swTop === k) swEl.text.value = all; }
      swNotes.set(k, note);
      if (!swTop || swTop === k) { swGo(k); swDrawn = ''; drawSwipe(); return; }
      sayAtTop(title, note);
    },
  };
  // The comment's speech bubble: open or closed; its tail points at the Comment button.
  function swComment(open) {
    const b = $('[data-act="comment"]', swEl.acts);
    swEl.reason.hidden = !open;
    b.setAttribute('aria-expanded', String(open));
    if (open) swEl.reason.style.setProperty('--tail', Math.max(8, b.offsetLeft + b.offsetWidth / 2 - 6) + 'px');
  }
  function swAct(act) {
    const k = swTop;
    const { i, o } = swNow;
    if (!k || !i) return;
    // An answer to a card that waits no more goes the way of each answer, which looks and says that it changed.
    if (o && !opened.has(k)) { opened.set(k, o); setTimeout(() => { if (!swDeck.some((x) => x._key === k)) opened.delete(k); }, 0); }
    swEl.msg.textContent = '';
    if (act === 'bless') {
      const b = $('[data-act="bless"]', swEl.acts);
      if (!o) { swEl.msg.textContent = UNSEEN; return; }
      if (b.getAttribute('aria-disabled') === 'true') { swUi.refused(wiBlockers(k, o.issue), o.issue); return; }
    }
    if (act === 'comment') {
      swComment(swEl.reason.hidden);
      if (!swEl.reason.hidden) swEl.text.focus();
      return;
    }
    if (act === 'park') {
      if (reading.has(k)) return;
      swGo(null);
      if (labelsOf(i).includes(PARKED)) { swSkip.push(k); drawSwipe(); return; }
      return parkItem(k, true, swEl.msg, swEl.acts, swUi);
    }
    return answer(k, act, swEl.text, swEl.msg, swEl.acts, swUi);
  }
  swEl.acts.addEventListener('click', (e) => { const b = e.target.closest('button[data-act]'); if (b) swAct(b.dataset.act); });
  // A line answered on the card changes what Bless waits for.
  swEl.body.addEventListener('click', (e) => {
    const ln = e.target.closest('.ln');
    if (ln && e.target.closest('button[data-act]')) { ln.classList.remove('wait'); setTimeout(swActs, 0); }
  });
  document.addEventListener('keydown', (e) => {
    if (!swipeOn() || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
    if (e.target.closest && e.target.closest('textarea, input, select')) return;
    // Up and down stay the page's scroll keys; Park is its button.
    const a = { ArrowRight: 'bless', ArrowLeft: 'send-back' }[e.key];
    if (a) { e.preventDefault(); swAct(a); }
  });
  // ---------- The answers on their way: the outbox (src/page/outbox.js, SPEC R5.l) ----------
  const waitState = (tab) => (tab === 'output' ? 'wait-output' : 'wait-input'), waitLabel = (tab) => LABEL[waitState(tab)];
  // What an entry writes, and the labels it moves the card by.
  function planOf(e) {
    const opts = { text: e.text, lines: e.lines, notes: e.notes, built: e.built }, wait = waitLabel(e.tab);
    const answered = (to) => ({ remove: [wait, PARKED].concat(to === LABEL.done ? [PROVISIONAL] : []), add: [to] });
    return {
      bless: () => ({ act: 'bless', opts, from: wait, ov: answered(AFTER[e.tab].bless) }),
      'send-back': () => ({ act: 'send back', opts, from: wait, ov: answered(LABEL['sent-back']) }),
      later: () => ({ act: 'park', opts: {}, from: wait, ov: { remove: [], add: [PARKED] } }),
      unpark: () => ({ act: 'park', opts: { off: true }, from: wait, ov: { remove: [PARKED], add: [] } }),
    }[e.act]();
  }
  function move(e) {
    overrides.set(e.k, Object.assign(planOf(e).ov, { id: e.id }));
    if (e.act === 'bless' || e.act === 'send-back') proof.set(e.k, ownProof());
  }
  // The proof of an answer that the page itself gave: its record is not read yet.
  const ownProof = () => ({ ok: true, by: me, via: null, updated: null });
  // The acts that write a label and no record.
  const NO_RECORD = ['later', 'unpark'];
  // An answer that met a fault of GitHub: the top of the page says so until it is over.
  function overLate(e) { if (banner.dataset.kind === 'late' && !outbox.list().some((x) => x.late && x.id !== e.id)) setBanner(''); }
  const outbox = OUTBOX.makeOutbox({
    // An earlier page wrote acts that this one has no more.
    read: () => loadJson(KEY.outbox, []).filter((e) => ['bless', 'send-back', 'later', 'unpark'].includes(e.act)).map((e) => Object.assign(e, { k: keyOf(e.repo, e.number) })),
    // With no room for all, those that it holds already stay, and one that is over goes.
    write: (l) => {
      if (store(KEY.outbox, JSON.stringify(l))) return true;
      const had = new Set(loadJson(KEY.outbox, []).map((e) => e.id));
      store(KEY.outbox, JSON.stringify(l.filter((e) => had.has(e.id))));
      return false;
    },
    now: () => Date.now(), send: async (e) => { const r = await sendAnswer(e); if (!r.wait && !r.later) overLate(e); return r; }, changed: () => { sayKept(); renderSoon(); }, alone: oneTab, ended: tellAll,
    over: async (id) => { const told = await hearOthers(), r = results.get(id); return r ? fromOther(r) : told ? null : undefined; },
  });
  // The tabs of a browser share the answers on their way, and one of them sends at a time. It holds a lock, and it writes a claim into
  // the browser's database: { tab, at: its last sign of life }. While it works it gives a sign every BEAT_MS, so a slow tab keeps its
  // claim. A tab that is closed loses its lock at once. One that the phone has stopped keeps the lock, but gives no sign: after
  // CLAIM_MS another tab takes the claim, and the lock with it. That is 90 seconds: a browser lets the clock of a tab out of sight
  // run once a minute only, and a call to GitHub ends after 20 seconds. With no locks, as for a page from the disk, the claim alone
  // counts, also for a tab that is closed. Whoever finds its claim taken writes nothing more. Without a database nobody can tell:
  // then the read before each write still holds, and nobody waits longer than CLAIM_MS.
  const CLAIM = 'sending', TAB = Math.random().toString(36).slice(2);
  const CLAIM_MS = pollFloorMs < 2000 && hash.has('claim') ? Number(hash.get('claim')) : 90000, BEAT_MS = CLAIM_MS / 6;
  // Gives this tab the claim, or a new sign of it, where may(the claim that stands) says so: in one transaction, so no other tab
  // comes between. Whether it did; undefined where the browser has no database, or one that does not answer: a claim that comes late is none.
  async function claim(may) {
    let got = false;
    try { await askDb('readwrite', (st, late) => { const g = st.get(CLAIM); g.onsuccess = () => { got = !late() && may(g.result); if (got) st.put({ tab: TAB, at: Date.now() }, CLAIM); }; return g; }); return got; } catch (e) { return undefined; }
  }
  const isMine = (c) => !!c && c.tab === TAB;
  // Whether another tab may have taken over: then this one leaves the answer to it. Where the database was silent when this tab
  // began, no claim at all does not say so, and it takes the claim now.
  let claimed = false;
  const lostClaim = async () => { const got = await claim((c) => isMine(c) || (!c && !claimed)); claimed = claimed || !!got; return got === false; };
  async function oneTab(f) {
    let work = null, waits = true;
    const from = Date.now(), old = (at) => Math.abs(Date.now() - at) >= CLAIM_MS;
    const begin = () => { waits = false; work = (async () => {
      claimed = !!(await claim(() => true));
      const beat = setInterval(() => claim(isMine), BEAT_MS);
      try { return await f(); } finally {
        clearInterval(beat);
        try { await askDb('readwrite', (st, late) => { const g = st.get(CLAIM); g.onsuccess = () => { if (!late() && isMine(g.result)) st.delete(CLAIM); }; return g; }); } catch (e) { /* no database, no claim */ }
      }
    })(); return work; };
    // Waits until the claim is free; true: this tab has it. `locked`: another tab holds the lock, so no claim at all is no sign either.
    const free = async (locked) => {
      while (waits) {
        const got = await claim((c) => waits && (isMine(c) || (c ? old(c.at) : !locked || old(from))));
        if (got || (got === undefined && (!locked || old(from)))) return waits;
        await new Promise((ok) => setTimeout(ok, Math.min(1000, BEAT_MS)));
      }
      return false;
    };
    // A lock that another tab takes away ends the wait for it, and not the work.
    const lock = (o) => navigator.locks.request(KEY.outbox, o, begin).catch((e) => { if (work) return work; throw e; });
    if (navigator.locks) {
      const c = new AbortController();
      try {
        const mine = lock({ signal: c.signal });
        free(true).then((got) => { if (got) c.abort(); });
        return await mine;
      } catch (e) {
        if (work) throw e;
        if (c.signal.aborted) try { return await lock({ steal: true }); } catch (x) { if (work) throw x; return begin(); }
        // The browser has locks, and refuses them here.
      }
    }
    await free(false);
    return begin();
  }
  // What became of the answers, for every tab, also one that opens later: a list in the browser's database, where a tab reads
  // what another one has just written. A hiding counts only while its answer waits in the outbox or stands here as written.
  const RESULTS = 'answers';
  const results = new Map();       // id -> { id, k, title, act, text, ok, gone, note, seen: whether a page in sight has said it }
  const isOut = (id) => (results.get(id) || {}).ok === true;
  const inSightNow = () => document.visibilityState === 'visible';
  // The list; undefined where the browser keeps none.
  const readResults = async () => { try { return (await askDb('readonly', (st) => st.get(RESULTS))) || []; } catch (e) { return undefined; } };
  // Changed in one transaction, so no other tab comes between.
  const changeResults = async (f) => { try { await askDb('readwrite', (st) => { const g = st.get(RESULTS); g.onsuccess = () => st.put(f(g.result || []).slice(-200), RESULTS); return g; }); } catch (e) { /* no database: this tab alone knows */ } };
  const fromOther = (r) => Object.assign({ other: true }, r);
  // This tab has sent an answer, and it is over.
  async function tellAll(e, r) {
    const x = { id: e.id, k: e.k, title: e.title, act: e.act, text: e.text || '', notes: e.notes || {}, ok: !!r.ok, gone: !!r.gone, note: r.note || '', seen: !!r.ok || inSightNow() };
    results.set(x.id, x);
    if (!x.ok) comeBack(x);
    // What the top of the page said of an earlier try is over.
    else if (banner.dataset.kind === 'error' && banner.textContent.startsWith(e.title + ': ')) setBanner('');
    await changeResults((l) => l.concat(x));
  }
  // The words of an answer that this page was not given go into the comment of the issue on MVP, before what the person has typed
  // there: into the box where the issue is on screen, else beside it. They are saved before the answer leaves the outbox.
  function keepWords(r) {
    const { k } = r, had = (lineState.get(k) || {}).notes || {};
    const words = [r.text].concat(Object.keys(r.notes || {}).filter((id) => (had[id] || '').trim() !== r.notes[id]).map((id) => id + ': ' + r.notes[id])).filter(Boolean).join(' ');
    if (!words) return false;
    const box = swTop === k, has = box ? swEl.text.value : swTexts.get(k) || '';
    // The page that has read them from the store has them already.
    if (has.trim() !== words && !has.startsWith(words + ' ')) {
      // The cursor stays where the person types.
      if (box) swEl.text.setRangeText(words + (has.trim() ? ' ' : ''), 0, 0, 'preserve');
      else swTexts.set(k, plus(words, has));
    }
    if (box) { swComment(true); swEl.msg.textContent = r.note; } else swNotes.set(k, r.note);
    keepTyped();
    return true;
  }
  // An answer that is not written: its card is as it was before. It says why in its place; where this page was not given the
  // answer, at the top, and the card keeps the words.
  function comeBack(r) {
    const mine = outbox.mine(r.id);
    if ((overrides.get(r.k) || {}).id === r.id) { overrides.delete(r.k); proof.delete(r.k); }
    if (r.gone) sayLost(r);
    else if (!mine) {
      const words = keepWords(r);
      sayAtTop(r.title, r.note + (words && r.note !== CHANGED ? ' Your words are kept in the comment of this issue on MVP.' : ''));
    }
    render();
  }
  // What other tabs have sent: at the start of the page, when the outbox changes, before each answer goes out and with each poll.
  // Whether the browser could tell.
  async function hearOthers() {
    const all = await readResults(), said = [];
    for (const r of all || []) {
      if (results.has(r.id)) continue;
      results.set(r.id, r);
      const mine = outbox.mine(r.id), hidden = (overrides.get(r.k) || {}).id === r.id;
      if (r.ok && mine) { if (!NO_RECORD.includes(r.act)) lineState.delete(r.k); opened.delete(r.k); }
      if (!r.ok && (mine || hidden || !r.seen)) { comeBack(r); if (!r.seen) said.push(r.id); }
      outbox.hear(r.id, fromOther(r));
    }
    if (said.length && inSightNow()) await changeResults((l) => l.map((r) => (said.includes(r.id) ? Object.assign(r, { seen: true }) : r)));
    let back = false;
    const waits = new Set(outbox.list().map((e) => e.id));
    for (const [k, ov] of [...overrides]) if (!waits.has(ov.id) && !isOut(ov.id)) { overrides.delete(k); proof.delete(k); back = true; }
    if (back) renderSoon();
    return !!all;
  }
  window.addEventListener('storage', (ev) => { if (ev.key === KEY.outbox) hearOthers(); });
  // An answer that is thrown away: one sentence. It stands in the card; where the card is gone, at the top of the page.
  const CHANGED = 'This issue changed somewhere else, your answer was not sent. Reload.';
  function sayLost(e) {
    $('#lost').hidden = false;
    $('#lost > ul').append(el('li', {}, el('b', { text: e.title }), ' ' + CHANGED));
  }
  $('#lost > button').addEventListener('click', () => location.reload());
  // What a write told of the token; the steps of the setup say it.
  function mayWrite(repo, yes) { rs(repo).noWrite = !yes; if (setupOf(repo).wrote !== yes) setSetup(repo, { wrote: yes }); }
  // One answer. Right before it writes, it reads the card: with another state or text than the answer was given on, nothing
  // is written, and no label is ever put back. `sent` on the entry: its record stands, and only labels may be left. `given`: GitHub's
  // own time of the last change of the card that the person answered.
  async function sendAnswer(e) {
    const p = planOf(e), k = e.k, path = repoPath(e.repo) + '/issues/' + e.number;
    // It stays, and its card says so.
    const stays = (r) => { if (!e.held) { outbox.note(e, { held: true }); renderSoon(); } return r; };
    if (Date.now() < pausedUntil) return stays({ wait: true });
    const back = (note, more) => Object.assign({ ok: false, note }, more);
    try {
      const read = await gh(path, { media: 'application/vnd.github.full+json', short: true });
      if (await lostClaim()) return { wait: true };
      const now = read.data, canon = (l) => SEChecks.canon([l.name])[0];
      // GitHub may have taken the record, and then the card has one comment more.
      if (e.words && !e.sent && now.comments > e.had && await isWritten(path, e.seen, (c) => sameWords(c, e.words))) outbox.note(e, { sent: true });
      const st = now.labels.map(canon).filter((l) => STATES.includes(l)), to = p.ov.add.find((l) => STATES.includes(l));
      const here = now.state === 'open' && st.includes(p.from) && st.every((l) => l === p.from || (e.sent && l === to));
      // Where the card was put back to the person since, with the same text, that is another question. Only a card that has changed is asked.
      const over = here && e.act !== 'unpark' && now.updated_at !== e.given && await askedAgain(path, e);
      if (!here || over || (e.act !== 'unpark' && sha256(now.body) !== e.sha)) {
        overrides.delete(k);
        merge(e.repo, [now]);
        if (e.sent) return done();
        return back(here ? CHANGED : '', { gone: !here, fresh: { etag: read.etag, issue: now, repo: e.repo } });
      }
      const issue = Object.assign({}, now, { labels: now.labels.filter((l) => canon(l) !== to) });
      const ask = async (method, to, body) => (await gh(to.startsWith('/') ? to : repoPath(e.repo) + '/' + to, { method, body, short: true })).data;
      const card = ACTS.cardOf(issue), fix = p.act === 'bless' ? FORWARD.split(p.opts.text) : { lines: [] };
      if (fix.lines.length) Object.assign(p.opts, { text: fix.text, forwards: fix.lines });
      if (p.act === 'send back' && card.state === 'wait-output' && !e.sent) p.opts.waiting = await TRAVEL.waiting(ask, card);
      const steps = ACTS.steps(card, p.act, Object.assign({ role: 'person' }, p.opts)).steps;
      // The card has changed since the person answered: another tab may have written this very record, without a word to this one.
      const said = steps.find(isRecord);
      if (said && !e.sent && e.given && now.updated_at !== e.given && await isWritten(path, e.given, (c) => sameWords(c, said.body.body) && (!me || c.user.login === me))) outbox.note(e, { sent: true });
      // The fixes for later issues go first: a refusal stops the bless with nothing written.
      if (fix.lines.length && !e.sent) await FORWARD.forward(ask, card, fix.lines);
      for (const s of steps) {
        const record = isRecord(s);
        if (record && e.sent) continue;
        if (await lostClaim()) return { wait: true };
        outbox.note(e, record ? { had: now.comments, seen: now.updated_at, words: s.body.body } : { sent: true });
        await ACTS.perform([s], ask);
      }
      mayWrite(e.repo, true);
      return done();
    } catch (x) {
      if (await lostClaim()) return { wait: true };
      if (x.status === 403 && !rateLimited(x)) mayWrite(e.repo, false);
      // No network, a token that has run out, or a wait that GitHub asks for: the answer stays, and goes out later.
      if (x.status === -1 || x.status === 401 || rateLimited(x)) { handleError(x); return stays({ wait: true }); }
      if (e.sent && !NO_RECORD.includes(e.act)) {
        setBanner(e.title + ': your answer is written, but the label change failed: ' + x.message + '. The page tries again.', 'error');
        return stays({ later: true });
      }
      // A fault of GitHub: the next try looks first whether the record stands already.
      if (x.status >= 500) {
        outbox.note(e, { late: true });
        setBanner(e.title + ': GitHub answered ' + x.status + ', so your answer is kept, and goes out by itself.', 'late');
        return stays({ later: true });
      }
      handleError(x);
      return back('Not written: ' + x.message + '.');
    }
    function done() {
      if (!NO_RECORD.includes(e.act)) lineState.delete(k);
      opened.delete(k);
      saveSoon();
      return { ok: true };
    }
  }
  const isRecord = (s) => s.path.endsWith('/comments'), sameWords = (c, words) => String(c.body).trim() === words.trim();
  // Whether a comment that `is` the record stands on the card since `seen`, GitHub's own time of the last change before the first
  // try, or before the answer: an earlier yes with the same words is another one.
  async function isWritten(path, seen, is) {
    for (let p = path + '/comments?per_page=100&since=' + encodeURIComponent(seen); p;) {
      const r = await gh(p, { short: true });
      if (r.data.some((c) => c.created_at > seen && is(c))) return true;
      p = nextLink(r.link);
    }
    return false;
  }
  // Whether the label by which the card waits was set once more since the person answered. An answer that an earlier page kept has
  // no such time: the time before its first try stands for it. With none at all it counts as asked again where the label was
  // set more than once, and the person answers once more.
  async function askedAgain(path, e) {
    let events = [];
    for (let p = path + '/events?per_page=100'; p;) { const r = await gh(p, { short: true }); events = events.concat(r.data); p = nextLink(r.link); }
    const sets = setsOf(events, waitState(e.tab)), at = e.given || e.seen;
    return at ? sets.some((x) => x > at) : !e.sent && sets.length > 1;
  }
  const TAKE = takeBack({ el, gh, repoPath, nextLink, cardOf, waits: (k) => !!outbox.find(k),
    wrote(repo, issue) { const k = keyOf(repo, issue.number); opened.delete(k); proof.delete(k); lineState.delete(k); merge(repo, [issue]); render(); saveSoon(); } });
  function enqueue(x, title) {
    const e = Object.assign({ title, id: x.k + '|' + Date.now() + '|' + Math.random().toString(36).slice(2, 7) }, x);
    move(e);
    renderSoon();
    return outbox.add(e);
  }
  // The network is back, or the page comes into sight again: ask at once. Out of sight, the browser may stop the page at
  // any time: what the person typed is kept.
  window.addEventListener('online', () => { if (tokens().length) outbox.pump(); if (running || document.body.dataset.ready) lookNow(); });
  document.addEventListener('visibilitychange', () => {
    if (tokens().length) outbox.pump();
    if (document.visibilityState === 'hidden') keepTyped(); else { drawDone(); if (running || timer) lookNow(); }
  });
  window.addEventListener('pagehide', () => keepTyped());
  // What the person typed and has not sent: the comments of MVP and of the rows, and the answers to the lines with the text they are for.
  const typed = loadJson(KEY.typed, { notes: [], lines: [] });
  for (const [k, text, open] of typed.rows || []) rowTexts.set(k, [text, open]);
  for (const [k, t] of typed.notes || []) swTexts.set(k.toLowerCase(), t);
  for (const [k, l] of typed.lines) lineState.set(k.toLowerCase(), Object.assign({ open: new Set(), body: null }, l));
  // The issues whose comment this tab has had: the words that another tab keeps for one more stay in the store.
  const hadWords = new Set(swTexts.keys());
  function keepTyped() {
    const some = (x) => Object.keys(x).length > 0;
    const lines = [...lineState].filter(([, l]) => some(l.ans) || some(l.notes)).map(([k, l]) => [k, { ans: l.ans, notes: l.notes, says: l.says }]);
    const notes = [...new Map([...swTexts, [swTop, swEl.text.value]])].filter(([k, t]) => k && t.trim());
    for (const [k] of notes) hadWords.add(k);
    notes.push(...(loadJson(KEY.typed, {}).notes || []).filter(([k]) => !hadWords.has(k.toLowerCase())));
    const rows = [...rowTexts].map(([k, x]) => [k, ...x]);
    for (const [k, d] of itemEls) { const text = $('.answer-text', d).value; if (text.trim()) rows.push([k, text, !$('.bubble', d).hidden]); }
    store(KEY.typed, lines.length || notes.length || rows.length ? JSON.stringify({ notes, lines, rows }) : null);
  }
  // The views: MVP, the list, Plan and Statistics.
  // Whose turn it is, by the open issues of the plan (SPEC R5.e); null while the repository was not read.
  function turn(repo) {
    if (!rs(repo).read) return null;
    const out = { waits: 0, ready: 0, backlog: 0 };
    for (const i of issues.values()) {
      if (i._repo !== repo || i.state !== 'open') continue;
      const labels = labelsOf(i), st = stateOf(i);
      if (N.inBacklog(labels)) out.backlog += 1;
      if (!N.inPlan(labels) || st.length > 1) continue;
      if (PIECES.has(repo, i.number)) continue;
      if (PERSONS.includes(st[0])) out.waits += 1;
      else if ((!st.length || ANSWERED[st[0]]) && !((i.issue_dependencies_summary || {}).blocked_by > 0) && !labels.includes(WITH_PERSON)) out.ready += 1;
    }
    return out;
  }
  const stats = statistics({ $, el, gh, repoPath, nextLink, repos, turn, list: () => openView('queues') });
  function showView(name) {
    view = name;
    for (const x of $('#tabs').children) x.setAttribute('aria-selected', String(x.dataset.tab === name));
    $('#view-queues').hidden = name !== 'queues';
    $('#swipe').hidden = name !== 'mvp';
    $('#plan').hidden = name !== 'plan';
    $('#statistics').hidden = name !== 'statistics';
    if (name === 'statistics') stats.show();
    document.body.dataset.swipe = swipeOn() ? '1' : '';
    if (swipeOn()) { swDrawn = ''; swReadFor = ''; swShown = null; drawSwipe(); }
    road.opened();
    renderPlan();
  }
  // The person opens a view. MVP and Statistics read the comments of two cards at most: the list and Plan read the rest now, with ETags.
  function openView(name) {
    const was = readsFew();
    showView(name);
    // While GitHub wants the page to wait, the next poll reads them.
    if (was && !readsFew() && Date.now() < pausedUntil) partial = true;
    else if (was && !readsFew()) fillDetails(false).then(() => { render(); saveSoon(); }, handleError);
  }
  // The floating answer bar sits under the sticky header, whatever its height.
  const headEl = $('header');
  new ResizeObserver(() => document.documentElement.style.setProperty('--head-h', headEl.offsetHeight + 'px')).observe(headEl);
  showView(START_VIEW);

  // ---------- Dialogs and menu ----------
  const help = $('#help');
  const settings = $('#settings');
  const CHAPTERS = { cache: 'the cache', token: 'first use and the token', browser: 'open it in a normal browser', pages: 'serve it with GitHub Pages', queues: 'the list and the buttons', problems: 'problems and messages', repos: 'several repositories', agents: 'for agents' };
  // The chapter for agents shows the same text as the agent block at the top of the file.
  $('#agents-text').textContent = document.getElementById('for-agents').textContent.trim();
  function showChapter(c) {
    for (const sct of help.querySelectorAll('[data-chapter-body]')) sct.hidden = sct.dataset.chapterBody !== c;
    for (const b of help.querySelectorAll('[data-chapter]')) b.setAttribute('aria-current', String(b.dataset.chapter === c));
  }
  help.querySelector('nav.chapters').addEventListener('click', (ev) => { const b = ev.target.closest('[data-chapter]'); if (b) showChapter(b.dataset.chapter); });
  function showHelp(err, chapter) {
    showChapter(chapter || 'token');
    $('#help-err').textContent = err || linkNote();
    $('#f-repo').value = repos().join('\n');
    $('#f-token').value = '';
    if (!help.open) help.showModal();
  }
  // A browser with no token (SPEC R5.k): one short box, not the manual. It says what this browser is only where the page
  // can know it: Android names its WebView; on an iPhone each browser says "Safari/", and most other apps do not.
  const insideApp = () => /; wv\)/.test(navigator.userAgent) || (/\((iPhone|iPad|iPod)/.test(navigator.userAgent) && !/ Safari\//.test(navigator.userAgent) && !navigator.standalone);
  const keepsNothing = () => { try { localStorage.setItem('se-flow.try', '1'); localStorage.removeItem('se-flow.try'); return false; } catch (e) { return true; } };
  function showFirst() {
    $('#t-app').hidden = !insideApp();
    $('#t-store').hidden = !keepsNothing();
    $('#t-err').textContent = linkNote();
    $('#t-token').value = '';
    if (!$('#first').open) $('#first').showModal();
  }
  $('#t-save').addEventListener('click', async () => {
    if (!$('#t-token').value.trim()) { $('#t-err').textContent = 'Paste the token.'; return; }
    addTokens($('#t-token').value);
    await start();
  });
  for (const dlg of [help, settings, $('#first'), $('#adding')]) dlg.querySelector('[data-action="close"]').addEventListener('click', () => dlg.close());
  $('#f-save').addEventListener('click', async () => {
    const list = parseRepos($('#f-repo').value);
    const tok = $('#f-token').value.trim();
    const bad = list.filter((r) => !REPO_RE.test(r));
    if (!list.length || bad.length) { $('#help-err').textContent = 'Give each repository as owner/name, one per line' + (bad.length ? ' (not: ' + bad.join(', ') + ')' : '') + '.'; return; }
    if (!tok && !tokens().length) { $('#help-err').textContent = 'Paste the token.'; return; }
    setRepos(list);
    addTokens(tok);
    help.close();
    await start();
  });
  // Pasted tokens join the list, each once; they never say which repository they are for.
  function addTokens(text) { const more = text.split(/\s+/).filter((t) => t && !tokens().includes(t)); if (more.length) setTokens(tokens().concat(more)); }
  // One more repository: the page reads it at once, leaves the others as they are, and shows what the flow needs there.
  let adding = '';                 // the repository whose steps show
  function showAdd(repo) {
    adding = '';
    $('#a-repo').value = repo || ''; $('#a-err').textContent = ''; $('#a-steps').replaceChildren(); $('#a-steps').hidden = true;
    if (!$('#adding').open) $('#adding').showModal();
    if (repo) showSteps(repo);
  }
  function addRepo() {
    const typed = repoName($('#a-repo').value), old = repos().find((r) => sameRepo(r, typed)), repo = old || typed;
    $('#a-err').textContent = repo ? '' : 'Give the repository as owner/name, or the address of its page on GitHub.';
    if (!repo) return;
    $('#a-repo').value = repo;
    if (!old) { setRepos(repos().concat(repo)); readNow(repo); }
    showSteps(repo);
  }
  function readNow(repo) {
    if (!tokens().length) return;
    if (!document.body.dataset.ready || !me) { start(); return; }
    rs(repo).error = null;
    render();
    rr = repos().indexOf(repo);    // the next one the poll asks
    lookNow();
  }
  async function showSteps(repo) {
    adding = repo;
    const said = $('#a-said');
    said.textContent = 'The page looks at ' + repo + '…';
    try {
      const f = await lookAt(repo);
      if (adding !== repo) return;
      drawSteps(repo, SETUP.steps(repo, f, { none: !tokens().length, token: tail(tokenMap()[repo] || ''), wrote: setupOf(repo).wrote === true, refused: setupOf(repo).wrote === false }));
      said.textContent = repo + ' is on your list. What the flow needs there, in order:';
    } catch (e) { if (adding === repo) said.textContent = repo + ' is on your list. GitHub does not answer now (' + e.message + '); look again later.'; }
  }
  const DONE = { true: ['✓', 'done'], false: ['○', 'to do'], null: ['?', 'look yourself'] };
  function drawSteps(repo, list) {
    const button = (id, text, f) => { const b = el('button', { type: 'button', 'data-act': id, text }); b.addEventListener('click', () => f(b)); return b; };
    $('#a-steps').hidden = false;
    $('#a-steps').replaceChildren(...list.map((x) => {
      const [sign, word] = DONE[x.done];
      const body = el('div', {}, ...x.says.map((t) => el('p', { text: t })),
        ...x.links.map((l) => el('a', { href: l.href, target: '_blank', rel: 'noopener noreferrer', text: l.text })));
      if (x.copy) body.append(el('pre', { text: x.copy }), button('copy', 'Copy the text', async (b) => {
        try { await navigator.clipboard.writeText(x.copy); b.textContent = 'Copied'; } catch (e) { getSelection().selectAllChildren(b.previousSibling); b.textContent = 'Marked: copy it now'; }
      }));
      if (x.act === 'labels') body.append(button('labels', 'Make the labels', async (b) => { b.disabled = true; await makeLabels(repo); }));
      if (x.act === 'token') {
        const t = el('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'github_pat_...', 'aria-label': 'A new token', 'data-token-for': repo });
        body.append(t, button('token', 'Keep the token', () => { if (!t.value.trim()) return; if (!tokens().length) me = null; addTokens(t.value); setSetup(repo, { wrote: undefined }); rs(repo).noWrite = false; readNow(repo); showSteps(repo); }));
      }
      const d = el('details', { 'data-step': x.id, 'data-done': String(x.done) }, el('summary', {}, el('span', { class: 'sign', role: 'img', 'aria-label': word, text: sign }), ' ' + x.title, el('span', { class: 'word', text: word })), body);
      return el('li', {}, d);
    }));
    // The first step that is left stands open.
    const next = $('#a-steps details[data-done="false"]') || $('#a-steps details[data-done="null"]');
    if (next) next.open = true;
  }
  async function makeLabels(repo) {
    try {
      const f = await lookAt(repo);
      for (const l of f.labels || []) {
        try { await gh(repoPath(repo) + '/labels', { method: 'POST', body: { name: l.name, color: LABEL_COLOR, description: l.description } }); } catch (e) { if (e.status !== 422) throw e; } // it is there by now
      }
      mayWrite(repo, true);
    } catch (e) {
      if (e.status === 403 && !rateLimited(e)) mayWrite(repo, false);
      else { $('#a-err').textContent = 'The labels are not all made: ' + e.message + '. Try again.'; return; }
    }
    await showSteps(repo);
  }
  $('#a-add').addEventListener('click', addRepo);
  $('#a-again').addEventListener('click', () => { if (adding) showSteps(adding); });
  $('#a-repo').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); addRepo(); } });
  // A token that has run out: a new one takes its place, and the page goes on with what it holds.
  $('#r-save').addEventListener('click', async () => {
    const tok = $('#r-token').value.trim();
    if (!tok) { $('#r-err').textContent = 'Paste the new token.'; return; }
    setTokens(tokens().filter((t) => !refused.has(t) && t !== tok).concat(tok));
    $('#r-token').value = '';
    $('#renew').close();
    if (!issues.size || !document.body.dataset.ready) { await start(); return; }
    setConn('idle');
    try { me = (await gh('/user')).data.login; } catch (e) { handleError(e); return; }
    saveSoon();
    render();
    lookNow();
  });
  $('#r-help').addEventListener('click', () => { $('#renew').close(); showHelp('', 'token'); });
  function showSettings() {
    $('#s-repo').value = repos().join('\n');
    $('#s-err').textContent = '';
    drawTokens();
    $('#s-interval').value = String(Number(load(KEY.interval)) || DEFAULT_POLL_S);
    const sel = $('#s-iter');
    sel.textContent = '';
    sel.append(el('option', { value: '', text: 'The newest iteration' }), el('option', { value: 'all', text: 'All iterations' }));
    for (const n of iterations(null)) sel.append(el('option', { value: String(n), text: 'Iteration ' + n }));
    sel.value = load(KEY.iter) || '';
    settings.showModal();
  }
  // The tokens in the settings: each by its last four characters, with the repositories it serves, and Remove.
  function drawTokens() {
    const box = $('#s-tokens');
    box.textContent = '';
    const map = tokenMap();
    for (const t of tokens()) {
      const served = Object.keys(map).filter((r) => map[r] === t).sort();
      const b = el('button', { type: 'button', 'data-remove-token': tail(t), text: 'Remove' });
      b.addEventListener('click', () => { setTokens(tokens().filter((x) => x !== t)); drawTokens(); tokensChanged = true; });
      box.append(el('div', { class: 'token-row', 'data-token': tail(t) }, el('code', { text: tail(t) }), ' ', el('span', { class: 'meta', text: served.length ? served.join(', ') : 'serves no repository yet' }), ' ', b));
    }
    if (!box.children.length) box.append(el('p', { class: 'meta', text: 'No token. Add one in the help.' }));
  }
  let tokensChanged = false;
  $('#s-clear').addEventListener('click', async () => {
    await clearCache();
    settings.close();
    await start();
  });
  $('#s-save').addEventListener('click', async () => {
    const list = parseRepos($('#s-repo').value), other = list.join() !== repos().join();
    const bad = list.filter((r) => !REPO_RE.test(r));
    if (bad.length) { $('#s-err').textContent = 'Give each repository as owner/name, one per line (not: ' + bad.join(', ') + ').'; return; }
    setRepos(list);
    store(KEY.iter, $('#s-iter').value);
    store(KEY.interval, String(Math.max(2, Number($('#s-interval').value) || DEFAULT_POLL_S)));
    settings.close();
    if (tokensChanged || other) { tokensChanged = false; await start(); } else { render(); for (const n of opened.keys()) drawPanel(n); schedule(); }
  });
  $('#menu').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-action]');
    if (!b) return;
    $('#menu').open = false;
    const a = b.dataset.action;
    if (a === 'help') showHelp();
    else if (a === 'settings') showSettings();
    else if (a === 'refresh') start(true);
    else if (a === 'forget') {
      setTokens([]);
      clearCache();
      stop(); me = null;
      for (const d of itemEls.values()) d.remove();
      issues.clear(); itemEls.clear(); opened.clear(); proof.clear(); repoState.clear();
      swGo(null);
      render();
      noToken();
      showHelp('The token is removed from this browser. To make it useless everywhere, revoke it on GitHub.');
    }
  });
  document.addEventListener('click', (ev) => {
    if ($('#menu').open && !ev.target.closest('#menu')) $('#menu').open = false;
    const h = ev.target.closest('[data-help]');
    if (h) { if (help.open) showChapter(h.dataset.help); else showHelp('', h.dataset.help); return; }
  });
  // Tabs: both views show the same data; switching reads nothing.
  $('#tabs').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-tab]');
    if (b) openView(b.dataset.tab);
  });
  $('#plan-filters').addEventListener('change', planList);
  $('#plan-all').addEventListener('toggle', renderPlan);

  // ---------- The version mark (DEC-U69) ----------
  // The page shows its version. If cockpit.html in Git has a newer one, the version gets an asterisk; a click downloads
  // that file. Asked once per start, with its ETag. A failure shows a question mark with the reason in its title.
  const versionEl = $('#version');
  versionEl.textContent = 'v' + PAGE_VERSION;
  const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let k = 0; k < Math.max(x.length, y.length); k++) { if ((x[k] || 0) !== (y[k] || 0)) return (x[k] || 0) > (y[k] || 0); } return false; };
  let sourceEtag = null;
  async function checkSource() {
    const src = repoPath(SOURCE.repo) + '/contents/' + SOURCE.path.split('/').map(encodeURIComponent).join('/') + '?ref=' + encodeURIComponent(SOURCE.ref);
    try {
      let r;
      // se-flow's repository is public: the page reads the file without a token, so no token is tried or remembered
      // for it. Where that is refused (a private copy), with the tokens.
      try { r = await gh(src, { raw: true, etag: sourceEtag, anon: true }); } catch (e) {
        if (![401, 403, 404].includes(e.status)) throw e;
        r = await gh(src, { raw: true, etag: sourceEtag });
      }
      if (r.status === 304) return;
      sourceEtag = r.etag;
      let m = null;
      try { const v = JSON.parse(r.data || '{}').version; if (/^\d+(\.\d+)*$/.test(String(v))) m = [null, String(v)]; } catch (e) { m = null; }
      delete versionEl.dataset.unknown;
      if (m && newer(m[1], PAGE_VERSION)) {
        versionEl.textContent = 'v' + PAGE_VERSION + ' *';
        versionEl.dataset.newer = '1';
        versionEl.title = 'Version ' + m[1] + ' is in Git (' + SOURCE.repo + ', ' + SOURCE.ref + '). Click to see its releases.';
        versionEl.href = 'https://github.com/' + SOURCE.repo + '/releases';
        versionEl.target = '_blank';
        versionEl.rel = 'noopener noreferrer';
      } else {
        versionEl.textContent = 'v' + PAGE_VERSION;
        delete versionEl.dataset.newer;
        versionEl.removeAttribute('href'); versionEl.removeAttribute('target'); versionEl.removeAttribute('title');
      }
    } catch (e) {
      // Offline, or the file is not readable: say so, never a plain version that looks checked.
      versionEl.textContent = 'v' + PAGE_VERSION + ' ?';
      versionEl.dataset.unknown = '1';
      versionEl.title = 'Not compared with Git (' + SOURCE.repo + ', ' + SOURCE.path + '): ' + (e && e.message || e) + '.';
    }
  }

  // ---------- Start ----------
  async function start(fresh) {
    stop();
    // "Ready" means: the queues show the data of this start.
    delete document.body.dataset.ready;
    swFrom = Date.now() + SHOW_MS;
    // Only while it reads: a draw before that would call the old state ready.
    setTimeout(() => { if (loading) render(); }, SHOW_MS);
    setConn('idle');
    if (apiRefused) {
      setConn('error');
      setBanner('The API address in the page link was refused: only GitHub or a local test server is allowed. Nothing was sent.', 'error');
      return;
    }
    if (!tokens().length || !repos().length) {
      const snap = issues.size ? null : await loadSnap();
      await hearOthers();
      if (snap && snap.repos === repos().join('\n')) restore(snap);
      render();
      if (tokens().length) { $('#first').close(); showHelp(); } else { noToken(); showFirst(); }
      return;
    }
    $('#first').close();
    setBanner('');
    if (linkNote()) setBanner(linkNote(), 'error');
    checkSource();
    running += 1;
    try {
      // From the cache first, if it fits this page version, these repositories and this token.
      const tag = (await sha256Hex(tokens().join('\n'))).slice(0, 12);
      const snap = await loadSnap();
      await hearOthers();
      if (!fresh && snap && snap.repos === repos().join('\n') && snap.tokenTag === tag) {
        restore(snap);
        // Drawn at once. Until GitHub confirms it, the lights stay grey: that is the only sign of an old state.
        render();
        outbox.pump();
        await revalidate();
        setLive();
        lookAround();
        schedule();
        return;
      }
      partial = false;
      outbox.pump();
      await fullRead();
      render();
      saveSoon();
      setLive();
      lookAround();
    } catch (e) {
      // What has loaded stays on the page, with the error; never an empty page that looks like "nothing to do".
      partial = true;
      render();
      handleError(e);
      if (e.status === 401) return;
    } finally { running -= 1; }
    schedule();
  }
  // Answers of an earlier visit that are not out yet: their cards stand where the answers put them.
  for (const e of outbox.list()) move(e);
  start();
}

module.exports = { startCockpit };
