// The page (SPEC R5.d): SE's cockpit, moved into flow.html. It shows the person's queues from the GitHub issues of one
// or more repositories and writes the person's answers back. The markup and the styles are in src/page/index.html.
// Its parts: the checks (src/template/checks.js, on labels: page-checks.js), the order (order.js), the writes
// (outbox.js), the saved cards (store.js) and the dictation (dictate.js). The rest is here, as one closure, as it was.
'use strict';
const SEChecks = require('./page-checks.js');
const ORDER = require('./order.js');
const ACTS = require('../acts.js');
const VERSIONS = require('../template/versions.js');
const STORE = require('./store.js');
const ANSWERS = require('../answers.js');
const REPLIES = require('./replies.js');
const OUTBOX = require('./outbox.js');
const sha256 = require('../sha256.js');
const SETTINGS = require('../settings.js');
const { groupView } = require('./group-view.js');
const { repoList, parseRepos, repoName, REPO_RE } = require('./repo-list.js');
const SETUP = require('./repo-setup.js');
const { LABEL_COLOR } = require('../parts.js');
const { stands } = require('../stands.js');
const CARD = require('../card.js');
const VERSION = require('../version.js');
const { LABEL, PACKAGE, PARKED, ITER, WITH_PERSON } = require('./labels.js');

function startCockpit() {
  // ---------- Settings and storage ----------
  const KEY = { tokens: 'se-flow.tokens', tokenFor: 'se-flow.token-for', token: 'se-flow.token', noTokens: 'se-flow.tokens-forgotten', repos: 'se-flow.repos', removed: 'se-flow.repos-removed', setup: 'se-flow.setup', oldRepo: 'se-flow.repo', iter: 'se-flow.iter', interval: 'se-flow.interval', workers: 'se-flow.workers', mvps: 'se-flow.mvps', pace: 'se-flow.pace', outbox: 'se-flow.outbox', typed: 'se-flow.typed' };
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
  // At most this many packages in se:build at once (the person's setting, default 4).
  const DEFAULT_WORKERS = 4;
  function maxWorkers() { return Math.max(1, Number(load(KEY.workers)) || DEFAULT_WORKERS); }
  // The number of MVPs at the top of "Waiting for you" (CP1.12; the person's setting, default 10, 0 for none).
  const DEFAULT_MVPS = 10;
  function mvpCount() { const v = load(KEY.mvps); const n = Math.floor(Number(v)); return v == null || v === '' || !(n >= 0) ? DEFAULT_MVPS : n; }
  function load(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function store(k, v) { try { if (v == null || v === '') localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } }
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
  // The view to open: MVP, unless the address names another (#view=groups, #view=queues or #view=plan).
  const START_VIEW = ['mvp', 'groups', 'queues', 'plan'].includes(hash.get('view')) ? hash.get('view') : 'mvp';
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
  function setConn(state) { if (statusEl.dataset.conn === state) return; statusEl.dataset.conn = state; drawWhere(); for (const q of ['#sw-empty', '#g-empty']) $(q).textContent = nothing(); }
  let emptyRepos = [];
  const stillIn = new Map();       // repo -> how many of its cards stand still without the person
  const standStill = (n) => (n === 1 ? '1 card stands still without you' : n + ' cards stand still without you');
  const banner = $('#banner');
  // Three collapsible queues, each in parts. A part with a heading hides while it is empty. classify() names the part.
  // The head of a queue: its name, its count and one time pill (DEC-U69).
  const QUEUES = [
    { id: 'waiting', name: 'Waiting for you',
      parts: [{ id: 'mvps', head: 'Most important' },
              { id: 'input', head: 'Design inputs: bless the plan' },
              { id: 'output', head: 'Design outputs: bless the result' },
              { id: 'later', head: 'Later: they wait for another card' },
              { id: 'parked', head: 'Parked' }] },
    { id: 'working', name: 'Being worked on', parts: [{ id: 'all', head: null }] },
    { id: 'buffer', name: 'Buffer',
      parts: [{ id: 'blessed', head: 'Blessed, waiting for a free worker' },
              { id: 'sent-back', head: 'Sent back, for rework' },
              { id: 'ready', head: 'Ready to design' }] },
  ];
  const qEls = {};
  for (const q of QUEUES) {
    const d = el('details', { class: 'queue', 'data-queue': q.id });
    d.open = true;
    const sep = el('span', { class: 'sep', text: ' · ' });
    sep.hidden = true;
    d.append(el('summary', {}, q.name + ' ', el('span', { class: 'count', text: '–' }), sep, el('span', { class: 'qtime' })));
    for (const pt of q.parts) {
      // A part with a heading is a fold group, open at each start (CP1.6). The draw never opens or folds it.
      const box = el(pt.head ? 'details' : 'div', { class: 'part', 'data-part': pt.id });
      if (pt.head) { box.open = true; box.append(el('summary', { class: 'part-head', text: pt.head })); }
      box.append(el('div', { class: 'items' }));
      d.append(box);
    }
    $('#queues').append(d);
    qEls[q.id] = d;
  }

  // ---------- State ----------
  // Each issue is keyed "owner/name#number"; i._repo holds its repository.
  const issues = new Map();        // key -> issue JSON from the list
  const itemEls = new Map();       // key -> <details>
  const opened = new Map();        // key -> {etag, issue} of the copy the person reads
  const proof = new Map();         // key -> {ok, why, etag, updated}
  const repoState = new Map();     // repo -> {headEtag, since, sinceEtag, listAt, pages, error, read, conn}
  let me = null;                   // token user
  let polls = 0;
  let timer = null;
  let pausedUntil = 0;
  let running = false;
  let loading = false;             // a full read runs: the queues fill item by item
  let partial = false;             // the last read stopped on an error: what it had read is still to be drawn in full

  class HttpError extends Error { constructor(status, msg, headers) { super(msg); this.status = status; this.headers = headers; } }

  // A refusal that a rate limit gives: a wait, never a token that does not fit.
  const rateLimited = (e) => e.status === 429 || (e.status === 403 && !!(e.headers && (e.headers.get('Retry-After') || e.headers.get('X-RateLimit-Remaining') === '0')));
  // One GitHub call, with the token of its repository (PLAN.md "Hosting"). A repository without a token yet: each
  // token in order, until GitHub lets one in; that one is remembered for it. A remembered token that GitHub refuses
  // (401, 403) is dropped for that repository, and the others are tried. GitHub answers 404 for a private repository
  // a token cannot see, so while searching, a 404 tries the next token too. No token fits: the last refusal, with
  // noToken set. A call outside a repository (/user) takes the first token GitHub lets in. A file of a repository
  // (/contents/, or with `once`) needs a permission the cockpit's token need not have: it is read with the repository's token (or
  // the first one) alone, and its refusal never changes which token serves the repository.
  const refused = new Set();       // the tokens GitHub knows no more (401)
  async function gh(path, o = {}) {
    if (apiRefused) throw new HttpError(0, 'API address refused');
    if (o.anon) return ghWith(path, o, null);
    const list = tokens();
    const m = /^\/repos\/([^/]+\/[^/?]+)/.exec(path);
    const repo = m ? decodeURIComponent(m[1]) : null;
    const map = tokenMap();
    const known = repo && list.includes(map[repo]) ? map[repo] : null;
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
  async function ghWith(path, o, token) {
    const headers = { 'Accept': o.raw ? 'application/vnd.github.raw+json' : o.media || 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    // No token: a read of a public repository, for one no token reaches.
    if (token) headers['Authorization'] = 'Bearer ' + token;
    if (o.etag) headers['If-None-Match'] = o.etag;
    if (o.body !== undefined) headers['Content-Type'] = 'application/json';
    let r;
    try {
      r = await fetch(api + path, { method: o.method || 'GET', headers, body: o.body !== undefined ? JSON.stringify(o.body) : undefined, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
    } catch (e) { throw new HttpError(-1, 'network: ' + e.message); }
    if (r.status === 304) return { status: 304, etag: r.headers.get('ETag') || o.etag };
    if (!r.ok) {
      let msg = r.statusText;
      try { msg = (await r.json()).message || msg; } catch (e) { /* no body */ }
      throw new HttpError(r.status, msg, r.headers);
    }
    const data = r.status === 204 ? null : o.raw ? await r.text() : await r.json();
    return { status: r.status, etag: r.headers.get('ETag'), data, link: r.headers.get('Link') };
  }
  function nextLink(link) { const m = /<([^>]+)>;\s*rel="next"/.exec(link || ''); if (!m) return null; const u = new URL(m[1]); return u.pathname + u.search; }
  function repoPath(repo) { return '/repos/' + repo.split('/').map(encodeURIComponent).join('/'); }
  const keyOf = (repo, n) => repo + '#' + n;
  function rs(repo) { if (!repoState.has(repo)) repoState.set(repo, { headEtag: null, since: null, sinceEtag: null, listAt: 0, pages: null, error: null, read: false, conn: null }); return repoState.get(repo); }

  // ---------- Classification ----------
  const baseLabels = (i) => SEChecks.canon(i.labels.map((l) => (typeof l === 'string' ? l : l.name)));
  // An answer moves its item at once: the page shows the new state label until a poll confirms it.
  const overrides = new Map();     // key -> {remove, add}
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
      for (const l of labelsOf(i)) { const m = (l.startsWith(ITER) && /^\d+$/.test(l.slice(ITER.length)) ? [l, l.slice(ITER.length)] : null); if (m) set.add(Number(m[1])); }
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
  function inIter(i, it) { return it == null || labelsOf(i).includes(ITER + it); }
  // The queue and part of an item. The item checks are the shared ones (src/template/checks.js), as `check` runs them.
  function classify(i) {
    if (i.state === 'closed') return { q: 'done' };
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
      return { q: 'waiting', st, part: labelsOf(i).includes(PARKED) ? 'parked' : ORDER.behind(i) ? 'later' : st === LABEL['wait-input'] ? 'input' : 'output' };
    }
    if (st === LABEL['design'] || st === LABEL['build']) return { q: 'working', st, part: 'all' };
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
  const STATE_WORDS = { [LABEL['design']]: 'designing', [LABEL['wait-input']]: 'design input', [LABEL['input-blessed']]: 'input blessed', [LABEL['build']]: 'building', [LABEL['wait-output']]: 'built', [LABEL['sent-back']]: 'sent back', null: 'ready' };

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
  // The person's answers in a card's comments, oldest first; and the replies after the latest one, newest first.
  const personAnswers = (comments) => ANSWERS.records(comments).filter((r) => !r.integrator && r.by !== 'tool');
  function repliesIn(comments) {
    const mine = personAnswers(comments).map((r) => r.c);
    return mine.length ? comments.slice(comments.lastIndexOf(mine[mine.length - 1]) + 1).filter(REPLIES.speaks).reverse() : [];
  }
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
    } else notes.set(i._key, repliesIn(comments));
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
          const card = i.state === 'open' && baseLabels(i).includes(PACKAGE);
          if (!card) { if (old && (old.issue_dependencies_summary || {}).blocking > 0) st.left = true; if (issues.delete(k)) changed = true; overrides.delete(k); continue; }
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
  // MVP and Groups show the front, which moves when a blocker closes: then the list is asked soon, else seldom.
  const listDue = (st) => Date.now() - (st.listAt || 0) >= (st.left ? LIST_MS / 5 : lightView() ? LIST_MS * 6 : LIST_MS);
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
        else issues.delete(k);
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
    loading = true;
    document.body.dataset.loading = '1';
    drawWhere();
    try {
      const list = repos();
      const u = gh('/user').then((r) => { me = r.data.login; connected(); const block = writeBlock(); if (block) setBanner(block, 'login'); });
      await Promise.all([u, ...list.map((repo) => probe(repo))]);
      const ok = list.filter((repo) => !rs(repo).error);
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
    if (running) return schedule();
    if (Date.now() < pausedUntil) return schedule(pausedUntil - Date.now());
    running = true;
    try {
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
      if (changed || partial) { await fillDetails(false); partial = false; render(); saveSoon(); }
      setLive();
      lookAround();
      outbox.pump();
    } catch (e) { partial = true; handleError(e); }
    finally { running = false; }
    schedule();
  }
  let rr = 0;
  function tickMs() { return pollMs() / Math.max(1, repos().length); }
  function schedule(ms) { if (timer) clearTimeout(timer); if (!apiRefused && tokens().length) timer = setTimeout(poll, ms != null ? ms : tickMs()); }
  function setLive() {
    if (banner.dataset.kind === 'paused' || banner.dataset.kind === 'offline') setBanner('');
    setConn('live');
    info();
  }
  function setBanner(text, kind, chapter) {
    banner.textContent = text;
    banner.dataset.kind = kind || '';
    if (text && chapter) banner.append(' ', el('button', { type: 'button', 'data-help': chapter, text: 'Help: ' + CHAPTERS[chapter] }));
  }
  // Without a token nothing is asked: the page shows the copy it saved, if there is one (SPEC R5.k).
  function noToken() {
    stop();
    setConn('idle');
    setBanner(allRead() ? 'This browser has no token. You see what it saved at its last read. Your answers wait here.' : 'This browser has no token, so nothing is read.', 'token');
    const b = el('button', { type: 'button', text: 'Paste the token' });
    b.addEventListener('click', () => showFirst());
    banner.append(' ', b);
  }
  function handleError(e) {
    if (e.status === 401 && !tokens().length) { noToken(); return; }
    if (e.status === 401) { setConn('error'); stop(); if (!$('#renew').open) $('#renew').showModal(); return; }
    if (e.status === 403 || e.status === 429) {
      const h = e.headers;
      let wait = 60;
      const ra = h && h.get('Retry-After');
      if (ra) wait = Number(ra) || 60;
      else if (h && h.get('X-RateLimit-Remaining') === '0') wait = Math.max(1, Number(h.get('X-RateLimit-Reset')) - Math.floor(Date.now() / 1000));
      if (h && (ra || h.get('X-RateLimit-Remaining') === '0')) {
        pausedUntil = Date.now() + wait * 1000;
        setConn('paused');
        setBanner('GitHub asked the page to wait. Polling is paused for ' + wait + ' s (' + e.message + ').', 'paused');
        return;
      }
      setConn('error');
      setBanner('GitHub refused the request (403): ' + e.message + '. Check the token\'s permissions in the help.', 'error');
      return;
    }
    if (e.status === 404) { setConn('error'); setBanner('Not found on GitHub: ' + e.message + '.', 'error', 'problems'); return; }
    if (e.status === -1) {
      setConn('offline');
      offlineWhy = e.message.replace(/^network: /, '');
      setBanner(offlineText(), 'offline', 'browser');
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
  // The row line (CP1.5): a fold button (WAI-ARIA disclosure: aria-expanded, aria-controls), the answer buttons and
  // the comment bubble. The summary itself is out of the tab order and has no role; the fold button does its work.
  // The buttons and the bubble stay in the row line, so they show also when the row is folded.
  let rowSeq = 0;
  function itemEl(i) {
    let d = itemEls.get(i._key);
    if (!d) {
      const id = ++rowSeq;
      d = el('details', { class: 'item', 'data-item': String(i.number), 'data-key': i._key, 'data-repo': i._repo });
      const fold = el('button', { type: 'button', class: 'fold-btn', 'aria-expanded': 'false', 'aria-controls': 'panel-' + id },
        el('span', { class: 'title' }), el('span', { class: 'repo' }), el('span', { class: 'tag' }), el('span', { class: 'flow' }));
      const ta = el('textarea', { class: 'answer-text', id: 'comment-' + id, rows: '4',
        placeholder: 'Bless with text = bless with these changes. Send back needs the reason here.' });
      const bubble = el('div', { class: 'bubble', id: 'bubble-' + id, role: 'group', 'aria-labelledby': 'bubble-head-' + id },
        el('label', { class: 'bubble-head', id: 'bubble-head-' + id, for: 'comment-' + id, text: 'Your comment' }), ta,
        el('p', { class: 'bubble-ask', 'aria-live': 'polite' }), el('button', { type: 'button', class: 'bubble-close', text: 'Close' }));
      bubble.hidden = true;
      const num = el('a', { class: 'num', target: '_blank', rel: 'noopener noreferrer' });
      const sm = el('summary', { tabindex: '-1', role: 'none' }, num, fold, el('span', { class: 'buttons row-acts', role: 'group', 'aria-label': 'Answer' }), bubble,
        el('div', { class: 'msg', role: 'status' }));
      d.append(sm, el('div', { class: 'panel', id: 'panel-' + id }));
      // A click on a button, the bubble or the message never folds the row by itself; the fold button folds it.
      sm.addEventListener('click', (e) => {
        // Space or Enter typed in the bubble makes the browser click the summary; that click never folds the row.
        if (e.target === sm && !bubble.contains(document.activeElement)) return;
        // The item's number is a link to GitHub: it opens the issue and never folds the row.
        if (e.target.closest('a.num')) return;
        e.preventDefault();
        if (e.target.closest('.fold-btn')) d.open = !d.open;
      });
      // Space and Enter in the bubble type text; they never fold the row. Escape closes the bubble.
      for (const t of ['keydown', 'keyup', 'keypress']) bubble.addEventListener(t, (e) => {
        e.stopPropagation();
        if (t === 'keydown' && e.key === 'Escape') { e.preventDefault(); closeBubble(d, true); }
      });
      $('.bubble-close', bubble).addEventListener('click', () => closeBubble(d, true));
      d.addEventListener('toggle', () => { fold.setAttribute('aria-expanded', String(d.open)); if (d.open) openPanel(d.dataset.key); });
      itemEls.set(i._key, d);
    }
    $('.repo', d).textContent = i._repo;
    fillFlow($('.flow', d), i);
    const num = $('a.num', d);
    num.textContent = '#' + i.number;
    num.href = i.html_url || 'https://github.com/' + i._repo + '/issues/' + i.number;
    num.title = 'Open #' + i.number + ' on GitHub';
    $('.title', d).textContent = i.title;
    return d;
  }
  function render() {
    const list = repos();
    drawWhere();
    const buckets = { waiting: [], working: [], buffer: [] };
    let pending = 0;
    const problems = [], blockedList = [], outside = [], still = [];
    stillIn.clear();
    const waits = (i) => stateOf(i).some((l) => l === LABEL['wait-input'] || l === LABEL['wait-output']);
    const iters = new Map(list.map((repo) => [repo, currentIter(repo)]));
    // One queue over all repositories, in plan order: the order of the setting, then group and package id.
    const order = [...issues.values()].sort(planCmp(list));
    for (const i of order) {
      if (!list.includes(i._repo)) continue;
      if (!inIter(i, iters.get(i._repo))) { if (i.state === 'open' && waits(i)) outside.push(i); continue; }
      const c = classify(i);
      if (!['blocked', 'pending', 'problem'].includes(c.q)) {
        const text = stands(CARD.fromIssue(i, { comments: (ccache.get(i._key) || {}).comments }), (traces.get(i._repo) || {}).values || SETTINGS.defaults());
        if (text) { still.push([i, text]); stillIn.set(i._repo, (stillIn.get(i._repo) || 0) + 1); }
      }
      if (c.q === 'done') continue;
      if (c.q === 'blocked') blockedList.push(i);
      else if (c.q === 'problem') problems.push([i, c.why]);
      else if (c.q === 'pending') pending += 1;
      else buckets[c.q].push([i, c]);
    }
    // MVPs first (CP1.12): the waiting items of most value, not parked, leave their own part.
    const mvps = reviewOrder(buckets.waiting.filter(([, c]) => c.part !== 'parked' && c.part !== 'later').map(([i]) => i)).slice(0, mvpCount());
    const mvpSet = new Set(mvps.map((i) => i._key));
    // The swipe deck (CP1.13): every waiting item, the unparked ones by value, then the parked ones.
    swDeck = reviewOrder(buckets.waiting.map(([i]) => i));
    buckets.waiting = mvps.map((i) => buckets.waiting.find(([x]) => x === i)).map(([i, c]) => [i, Object.assign({}, c, { part: 'mvps' })])
      .concat(buckets.waiting.filter(([i]) => !mvpSet.has(i._key)));
    const shown = new Set();
    for (const q of QUEUES) {
      for (const pt of q.parts) {
        const partEl = $('.part[data-part="' + pt.id + '"]', qEls[q.id]);
        const box = $('.items', partEl);
        const plist = buckets[q.id].filter(([, c]) => c.part === pt.id);
        const rows = [];
        plist.forEach(([i, c], idx) => {
          const d = itemEl(i);
          // The state word only where no part heading says it: "Being worked on" has no parts.
          const tag = [];
          if (pt.id === 'blessed' && idx === 0) tag.push('next');
          const nts = notes.get(i._key);
          if (q.id === 'waiting' && nts && nts.length) tag.push('reply');
          if (q.id === 'working') tag.push(STATE_WORDS[c.st] + (i.assignee ? ' · ' + i.assignee.login : ''));
          const pr = proof.get(i._key);
          if (q.id === 'buffer' && pr && pr.by) tag.push('by ' + pr.by + (pr.via ? ' via ' + pr.via : ''));
          // A card the API box leaves (sent back twice, a stopped run, or work that needs the person): a cloud
          // session or the integrator takes it, else the person (20 Dec).
          if (q.id === 'buffer' && (i.labels || []).some((l) => (l && l.name || l) === WITH_PERSON)) tag.push('for a session or you');
          const m = rowMin(i);
          if (m != null) tag.push(fmtMin(m));
          $('.tag', d).textContent = tag.join(' · ');
          // A row that moves to another queue arrives folded, also when an agent or a poll moved it.
          // Its panel is drawn again for the new queue on the next open: a ticket to answer in "Waiting for you",
          // the answer and the ticket read only elsewhere. A stale panel never stays.
          if (d.dataset.inQueue && d.dataset.inQueue !== q.id) {
            d.open = false;
            const pn = $('.panel', d);
            pn.textContent = '';
            delete pn.dataset.loaded;
            opened.delete(i._key);
          }
          d.dataset.inQueue = q.id;
          d.dataset.part = pt.id;
          d.dataset.state = c.st || '';
          // The answer buttons: only under "Waiting for you". A row that moves between parts gets them drawn again.
          drawActs(d, q.id === 'waiting');
          if (box.children[idx] !== d) box.insertBefore(d, box.children[idx] || null);
          rows.push(d);
          shown.add(i._key);
          if (d.open && q.id !== 'waiting') fillInfo(i, d);
        });
        // Exactly the rows of this part, in order: a row of another state never stays behind.
        for (const child of [...box.children]) if (!rows.includes(child)) child.remove();
        if (pt.head) partEl.hidden = plist.length === 0;
      }
      $('.count', qEls[q.id]).textContent = countText(buckets[q.id].length);
    }
    for (const [k, d] of itemEls) if (!shown.has(k)) { d.remove(); itemEls.delete(k); opened.delete(k); }
    // Times: each header is the sum of the times its rows show (CP1.9), all parts and states included. An empty
    // queue shows no time.
    const times = {};
    for (const q of QUEUES) {
      const ms = buckets[q.id].map(([i]) => rowMin(i)).filter((m) => m != null);
      times[q.id] = ms.length ? fmtMin(ms.reduce((t, m) => t + m, 0)) : '';
    }
    for (const q of QUEUES) { $('.qtime', qEls[q.id]).textContent = times[q.id]; $('.sep', qEls[q.id]).hidden = !times[q.id]; }
    const foot = $('#footer');
    foot.dataset.blocked = String(blockedList.length);
    foot.dataset.pending = String(pending);
    $('#footer-text').textContent = pending ? 'Not read yet: ' + pending : '';
    // Blocked and Problems: each its own list with its count (CP1.4). The draw never opens or closes them:
    // they start folded at each start, and only the person's click opens one.
    const link = (iss) => el('a', { href: iss.html_url, target: '_blank', rel: 'noopener noreferrer', text: iss._repo + ' #' + iss.number });
    $('#blocked-list .count').textContent = countText(blockedList.length);
    const bl = $('#blocked');
    bl.textContent = '';
    for (const iss of blockedList) {
      const n = (iss.issue_dependencies_summary || {}).blocked_by || 0;
      bl.append(el('li', { 'data-blocked-item': String(iss.number), 'data-key': iss._key }, link(iss), ' ' + iss.title + ' (' + n + ' open ' + (n === 1 ? 'blocker' : 'blockers') + ')'));
    }
    // What stands still until the person does something (SPEC R5.p): first on the screen, and gone when there is none.
    $('#needs-list').hidden = !still.length;
    $('#needs-list .count').textContent = String(still.length);
    $('#sw-needs').hidden = !still.length;
    $('#sw-needs button').textContent = standStill(still.length);
    $('#needs').replaceChildren(...still.map(([iss, text]) => el('li', { 'data-needs-item': String(iss.number), 'data-key': iss._key }, link(iss), ' ' + iss.title + ': ' + text)));
    $('#problems-list .count').textContent = countText(problems.length);
    const pl = $('#problems');
    pl.textContent = '';
    for (const [iss, why] of problems) pl.append(el('li', { 'data-problem-item': String(iss.number), 'data-key': iss._key }, link(iss), ' ' + iss.title + ': ' + why + '.'));
    drawNotShown(problems.map(([i]) => i).filter(waits), outside);
    renderPlan();
    // One line per repository that failed. A repository without SE packages only turns its light yellow.
    const errs = $('#repo-errors');
    errs.textContent = '';
    const empty = [];
    for (const repo of list) {
      const st = rs(repo);
      if (st.error) errs.append(el('p', { class: 'repo-error', 'data-repo': repo }, el('b', { text: repo }), ': ' + st.error + ' The other repositories still work. ', el('button', { type: 'button', 'data-help': 'repos', text: 'Help: several repositories' })));
      else if (st.read && ![...issues.values()].some((i) => i._repo === repo)) empty.push(repo);
      const t = traces.get(repo);
      if (t && t.why) errs.append(el('p', { class: 'repo-error', 'data-trace': repo }, el('b', { text: repo }), ': the cards are not checked against the trace. ' + t.why));
    }
    // A repository without SE packages turns its light yellow (CP1.6); no banner.
    emptyRepos = empty;
    drawWhere();
    // "Ready": the full read of this start is drawn. While it runs, the queues fill item by item.
    if (!loading && !partial) document.body.dataset.ready = '1';
    drawSwipe();
    waiters = null;
    groupsView.render();
    info();
  }
  // A card that waits for the person and is in no queue: every view names it, so an empty queue never hides one.
  let notShown = 0;
  // An empty place says "nothing" and 0 only once every repository was read (SPEC R5.k); until then it says what is the
  // case. The banner and the line of each repository say why.
  const allRead = () => repos().length > 0 && repos().every((r) => rs(r).read);
  const countText = (n) => (n || allRead() ? String(n) : '–');
  function nothing() {
    const list = repos(), unread = list.filter((r) => !rs(r).read);
    if (!list.length) return 'There is no repository to read yet.';
    const well = tokens().length > 0 && ['idle', 'live'].includes(statusEl.dataset.conn) && !list.some((r) => rs(r).error);
    if (well && list.some((r) => !rs(r).read || rs(r).conn !== 'ok')) return 'Reading the cards…';
    if (unread.length) return 'Not read yet' + (unread.length < list.length ? ': ' + unread.join(', ') + '. What waits for you there' : '. What waits for you') + ' is not known.';
    return 'Nothing' + (notShown ? ' else' : '') + (well ? ' waits for you.' : ' waited for you at the last read.');
  }
  function drawNotShown(broken, outside) {
    notShown = broken.length + outside.length;
    const p = $('#not-shown');
    p.hidden = !notShown;
    const cards = (l) => (l.length === 1 ? '1 card that waits for you is ' : l.length + ' cards that wait for you are ');
    const names = (l) => l.slice(0, 10).map((i) => (repos().length > 1 ? i._repo : '') + '#' + i.number).join(', ') + (l.length > 10 ? ' and more' : '') + '. ';
    const text = (broken.length ? cards(broken) + 'not in the queue, for ' + (broken.length === 1 ? 'it has' : 'they have') + ' a problem: ' + names(broken) : '')
      + (outside.length ? cards(outside) + 'outside the iteration shown: ' + names(outside) + 'Settings, Iteration shows all. ' : '');
    if (p.dataset.text === text) return;
    p.dataset.text = text;
    p.textContent = text;
    if (broken.length) {
      const b = el('button', { type: 'button', text: 'Show the problems' });
      b.addEventListener('click', () => { showView('queues'); $('#problems-list').open = true; $('#problems-list').scrollIntoView(); });
      p.append(b);
    }
  }
  // Draws coalesce: many answers in one moment give one draw.
  let renderTimer = null;
  function renderSoon() { if (!renderTimer) renderTimer = setTimeout(() => { renderTimer = null; render(); }, 0); }
  // The connection mark: green when GitHub answered with the token, before any queue is read.
  function connected() { if (statusEl.dataset.conn === 'idle') setConn('live'); }
  // The light of a repository (SPEC R5.q), one sentence why, and what repairs it. Red: the page cannot read or write it.
  // Yellow: it works, and something is missing or stands still. Grey: not asked yet. The page has no other light (CP1.6).
  function repoStatus(repo) {
    const st = rs(repo), page = statusEl.dataset.conn, trace = traces.get(repo) || {};
    const yours = { text: 'Your tokens on GitHub', href: SETUP.TOKENS_URL };
    if (!tokens().length) return { state: 'checking', why: 'Not asked: this browser has no token.' };
    if (page === 'offline') return { state: 'error', why: 'GitHub does not answer. The page tries again by itself.' };
    if (st.error) return { state: 'error', why: st.error[0].toUpperCase() + st.error.split(' Remedy:')[0].slice(1), fix: yours };
    if (st.noWrite) return { state: 'error', why: 'The token may read it, not write. It needs "Issues: Read and write".', fix: yours };
    if (page === 'error') return { state: 'error', why: refused.size ? 'GitHub refused the token.' : 'GitHub answered with an error.', fix: refused.size ? yours : { text: 'What each message means', run: () => showHelp('', 'problems') } };
    if (page === 'paused') return { state: 'warn', why: 'GitHub asked the page to wait. It goes on by itself.' };
    if (st.conn !== 'ok') return { state: 'checking', why: 'The page asks GitHub.' };
    if (!st.read) return { state: 'ok', why: 'GitHub answers. The cards are not all read yet.' };
    const lacks = setupOf(repo).missing || [];
    if (lacks.length) return { state: 'warn', why: 'Its setup lacks ' + lacks.join(', ') + '.', fix: { text: 'Finish the setup', run: () => showAdd(repo) } };
    if (emptyRepos.includes(repo)) return { state: 'warn', why: 'It has no card of the flow. Is this the right repository?' };
    if (trace.why) return { state: 'warn', why: 'Its cards are not checked against the trace. ' + trace.why };
    if (stillIn.get(repo)) return { state: 'warn', why: standStill(stillIn.get(repo)) + '.', fix: { text: 'Show them', run: showNeeds } };
    return { state: 'ok', why: setupOf(repo).at ? 'All in place.' : 'Its cards are read. Its setup is not looked at yet.' };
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
    const f = await SETUP.look(async (path) => (await gh(repoPath(repo) + path, { once: !!path })).data);
    setSetup(repo, { at: f.found ? Date.now() : 0, missing: SETUP.missing(f) });
    drawWhere();
    return f;
  }
  function lookAround(opened) {
    for (const repo of repos()) {
      const st = rs(repo), had = setupOf(repo), age = Date.now() - (had.at || 0);
      if (!st.read || st.error || Date.now() - (st.looked || 0) < 60000 || age < (opened && had.missing && had.missing.length ? 60000 : 86400000)) continue;
      lookAt(repo).catch(() => {}); // no network, or a wait: the next look tells
    }
  }
  // Off the list, with its cards; its token stays.
  function removeRepo(repo) {
    setRepos(repos().filter((r) => r !== repo));
    for (const m of [issues, proof, notes, opened]) for (const k of [...m.keys()]) if (k.startsWith(repo + '#')) m.delete(k);
    for (const m of [repoState, calFiles, traces]) m.delete(repo);
    computeFlow();
    calibrate();
    render();
    saveSoon();
  }
  function fillInfo(i, d) {
    const p = $('.panel', d);
    p.textContent = '';
    p.append(el('p', { class: 'meta', text: 'State: ' + (STATE_WORDS[stateOf(i)[0] || null] || 'ready') + (i.assignee ? ' · held by ' + i.assignee.login : '') + ' · last change ' + new Date(i.updated_at).toLocaleString() }),
      el('a', { class: 'full', href: i.html_url, target: '_blank', rel: 'noopener noreferrer', text: 'Open the issue on GitHub' }));
    p.dataset.loaded = '1';
    // Not only a state: the person's own answer, the replies after it, and the ticket, read only.
    commentsOf(i).then((comments) => {
      if (!d.open || $('.panel', d) !== p) return;
      const a = personAnswers(comments).pop();
      if (a) {
        const words = (HUMAN[a.tab] && HUMAN[a.tab][a.act]) || 'Answered';
        p.append(el('section', { class: 'your-answer', 'data-your-answer': '1' },
          el('p', { class: 'reply-meta', text: 'Your answer: ' + words + ' · ' + new Date(a.c.created_at).toLocaleString() }),
          a.text ? el('p', { class: 'answer-quote', text: a.text }) : ''));
        const after = repliesIn(comments);
        if (after.length) { notes.set(i._key, after); const r = repliesEl(i._key); if (r) p.append(r); }
      }
      // The saved state holds no rendered bodies: the ticket is read when the person opens the row.
      return (i.body_html ? Promise.resolve(i.body_html) : gh(repoPath(i._repo) + '/issues/' + i.number, { media: 'application/vnd.github.full+json' }).then((r) => (i.body_html = r.data.body_html)))
        .then((html) => { if (html && d.open && $('.panel', d) === p) p.append(buildTicket(html, i.state === 'closed' || stateOf(i)[0] === LABEL['done'] ? 'output' : 'input', comments)); });
    }).catch((e) => handleError(e));
  }

  // ---------- The plan order and the review order: src/page/order.js ----------
  const { packageId, natural, planCmp } = ORDER;
  // The review order of the waiting cards (SE CP1.12, CP1.13): the unparked ones by value, then the parked ones.
  // Card A2's src/pull.js replaces it.
  function reviewOrder(cards) {
    return ORDER.reviewOrder(cards, { repos: repos(), parked: (i) => labelsOf(i).includes(PARKED) });
  }
  function planState(i) {
    if (i.state === 'closed') return ['done', 'done'];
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
  // The Plan's repository groups fold (CP1.6). The page keeps the fold only while it is open; it stores nothing.
  const planFolded = new Set();
  function renderPlan() {
    if ($('#plan').hidden) return;
    const show = new Set([...document.querySelectorAll('#plan-filters input')].filter((x) => x.checked).map((x) => x.value));
    const list = $('#plan-list');
    list.textContent = '';
    // Grouped by repository, in the order of the setting.
    for (const repo of repos()) {
      const it = currentIter(repo);
      const rows = [];
      // Done work never shows: a closed issue or a blessed design output (CP1.4).
      for (const i of issues.values()) if (i._repo === repo && inIter(i, it) && planState(i)[0] !== 'done') rows.push({ i, id: packageId(i) });
      const group = el('details', { class: 'plan-repo', 'data-plan-repo': repo });
      group.open = !planFolded.has(repo);
      group.addEventListener('toggle', () => { if (group.open) planFolded.delete(repo); else planFolded.add(repo); });
      group.append(el('summary', {}, el('h3', { text: repo + (it != null ? ' · iteration ' + it : '') + ' · ' + (rows.length || rs(repo).read ? rows.length + (rows.length === 1 ? ' package' : ' packages') : 'not read yet') })));
      const box = el('div', { class: 'plan-list' });
      group.append(box);
      list.append(group);
      planRows(rows, box, show);
    }
  }
  function planRows(rows, list, show) {
    rows.sort((a, b) => {
      if (a.id && b.id) {
        const g = natural(a.id.split('.')[0], b.id.split('.')[0]);
        return g || natural(a.id, b.id) || a.i.number - b.i.number;
      }
      if (a.id || b.id) return a.id ? -1 : 1;
      return a.i.number - b.i.number;
    });
    let shown = 0;
    for (const { i, id } of rows) {
      const [cat, word] = planState(i);
      const row = el('div', { class: 'plan-row', 'data-plan-item': String(i.number), 'data-key': i._key, 'data-cat': cat },
        el('span', { class: 'pid', text: id || '#' + i.number }),
        el('a', { href: i.html_url, target: '_blank', rel: 'noopener noreferrer', text: '#' + i.number + ' ' + i.title }),
        el('span', { class: 'state', text: word }), fillFlow(el('span', { class: 'flow' }), i));
      // A dropped card comes back with one tap (SPEC R2.b), and for a moment the tap can be undone.
      const act = (name, text, f) => {
        const b = el('button', { type: 'button', 'data-act': name, text });
        b.addEventListener('click', f);
        row.append(el('div', { class: 'buttons' }, b));
      };
      if (canUndo(i._key) && outbox.find(i._key).act === 'plan') act('undo', 'Undo', () => undo(i._key));
      else if (word === 'backlog') act('plan', 'Plan it again', () => planAgain(i));
      row.hidden = !show.has(cat);
      if (!row.hidden) shown += 1;
      list.append(row);
    }
    return shown;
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
      if (t === 'TABLE') { const w = el('div', { class: 'table-wrap' }); const tb = document.createElement('table'); tb.append(clean(c)); w.append(tb); frag.append(w); continue; }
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
  // The body's "## Versions" table (Version, Date, Event, Model, What changed; the Model column is new with se-flow
  // #27, so an older table has none), merged with the person's own answers from
  // the answer comments, newest first. Never folded; no diff view.
  function firstSentence(t) {
    const x = String(t || '').replace(/\s+/g, ' ').trim();
    const m = /^(.+?[.!?])(\s|$)/.exec(x);
    return m ? m[1] : x.slice(0, 120);
  }
  function versionsEl(sec, comments) {
    const agent = [];
    for (const n of sec.nodes) {
      if (n.nodeType !== 1) continue;
      for (const table of n.matches('table') ? [n] : n.querySelectorAll('table')) {
        // The columns by their header: Version, Date, Event, Model (se-flow #27; older tables have none), What changed.
        const head = [...table.querySelectorAll('th')].map((c) => c.textContent.trim().toLowerCase());
        const col = (name, dflt) => (head.includes(name) ? head.indexOf(name) : dflt);
        const iModel = head.indexOf('model');
        const iWhat = col('what changed', iModel >= 0 ? 4 : 3);
        for (const tr of table.querySelectorAll('tr')) {
          const td = [...tr.querySelectorAll('td')].map((c) => c.textContent.trim());
          if (td.length >= 4) agent.push({ kind: 'agent', v: td[col('version', 0)], date: td[col('date', 1)], event: td[col('event', 2)], model: iModel >= 0 ? td[iModel] : '', what: td[iWhat] });
        }
      }
    }
    const mine = [];
    for (const a of personAnswers(comments)) {
      if (!HUMAN[a.tab] || !HUMAN[a.tab][a.act]) continue;
      mine.push({ kind: 'person', date: String(a.c.created_at || '').slice(0, 10), event: HUMAN[a.tab][a.act], what: firstSentence(a.text.replace(/\n/g, ' ')) });
    }
    // Time order: an answer goes after the version it answered (the k-th answer after the k-th version), unless
    // its date is earlier than that version's date.
    const rows = [];
    let k = 0;
    agent.forEach((r, idx) => {
      while (k < mine.length && mine[k].date < r.date) rows.push(mine[k++]);
      rows.push(r);
      const next = agent[idx + 1];
      if (k < mine.length && k <= idx && (!next || mine[k].date <= next.date)) rows.push(mine[k++]);
    });
    while (k < mine.length) rows.push(mine[k++]);
    const box = el('section', { class: 'versions', 'data-section': 'Versions' });
    box.append(el('p', { class: 'versions-head', text: 'Versions, newest first' }));
    const ul = el('ul');
    for (const r of rows.reverse()) {
      ul.append(el('li', { class: 'version-row', 'data-kind': r.kind },
        el('b', { text: r.kind === 'person' ? 'Your action' : r.v }), ' · ' + r.date + ' · ' + r.event + (r.model ? ' · ' : ''),
        r.model ? el('span', { class: 'version-model', text: r.model }) : '', r.what ? ' — ' + r.what : ''));
    }
    box.append(ul);
    return box;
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
  const REVIEW = { input: 'design', output: 'implementation' };
  const MET_WORD = { yes: 'yes', partly: 'partly', no: 'no', 'n/a': 'n/a' };
  const COLOUR_WORD = { g: 'green', y: 'yellow', r: 'red', n: 'grey' };
  const LINE_ACT = { bless: 'Blessed', 'send-back': 'Sent back' };
  function linesOf(k, issue) {
    if (!lineState.has(k)) lineState.set(k, { ans: {}, notes: {}, open: new Set(), body: null, says: {} });
    const ls = lineState.get(k);
    if (ls.body !== issue.body) {
      const says = SEChecks.sayings(issue.body);
      for (const x of [ls.ans, ls.notes]) for (const id of Object.keys(x)) if (says[id] !== ls.says[id]) delete x[id];
      Object.assign(ls, { body: issue.body, says });
    }
    return ls;
  }
  // The lines of an issue's review and the lines that keep Bless greyed out.
  function wiLines(issue) {
    const b = SEChecks.bottomLine(SEChecks.workItem(issue.body), REVIEW[tabOf(issue)]);
    return b.lines;
  }
  function wiBlockers(k, issue) { return SEChecks.blockers(wiLines(issue), linesOf(k, issue).ans); }
  function lineDetail(l) {
    const box = el('div', { class: 'detail' });
    if (l.kind === 'point') {
      if (l.shape === 'deviations') {
        box.append(el('p', { class: 'parts-head', text: 'Why:' }), el('p', { text: l.why || '' }));
      } else if (l.shape === 'choices') {
        box.append(el('p', { class: 'meta', text: 'A choice the worker made. To overturn it, comment on it or send it back.' }));
        box.append(el('p', { class: 'parts-head', text: 'Instead of:' }), el('p', { text: l.instead || '' }));
        box.append(el('p', { class: 'parts-head', text: 'Why:' }), el('p', { text: l.why || '' }));
      } else if (l.shape === 'open points') {
        box.append(el('p', { class: 'meta', text: (l.list || 'Open point') + ' · needs: ' + (l.needs || '') + ' · disposition: ' + (l.disp || 'not yet given') }));
        if (l.problem) box.append(el('p', { class: 'parts-head', text: 'The problem:' }), el('p', { text: l.problem }));
        box.append(el('p', { class: 'parts-head', text: l.needs === 'decision' ? 'Your options:' : 'Why the card cannot do it:' }), el('p', { text: l.whyNot || '' }));
        box.append(el('p', { class: 'parts-head', text: 'When you bless it:' }), el('p', { text: l.proposal || '' }));
      }
      else box.append(el('p', { text: (l.list || 'Point') + ' · criticality: ' + l.crit + ' · disposition: ' + (l.disp || 'none') }));
    } else {
      box.append(el('p', { class: 'meta', text: l.question + (l.kind === 'question' ? ' · Met: ' + (MET_WORD[l.met] || l.met) : '') + (l.important ? ' · important (!)' : '') }));
      const parts = l.met === 'partly' ? SEChecks.partsOf(l.evidence) : null;
      if (!parts) box.append(el('p', { text: l.evidence }));
      else {
        if (parts.before) box.append(el('p', { text: parts.before }));
        for (const [name, list, cls] of [['Met', parts.met, 'met'], ['Missing', parts.missing, 'missing']]) {
          box.append(el('p', { class: 'parts-head', text: name + ':' }));
          box.append(el('ul', { class: 'parts ' + cls }, ...list.map((x) => el('li', { text: x }))));
        }
      }
    }
    return box;
  }
  function lineRow(k, d, l, last, issue) {
    const st = linesOf(k, issue);
    const ln = el('details', { class: 'ln', 'data-line': l.id, 'data-colour': l.colour });
    ln.open = st.open.has(l.id);
    const id = d.dataset.key.replace(/[^\w-]/g, '_') + '-' + l.id;
    const fold = el('button', { type: 'button', class: 'fold-btn', 'aria-expanded': String(ln.open), 'aria-controls': 'ln-' + id },
      el('span', { class: 'dot ' + l.colour, role: 'img', 'aria-label': COLOUR_WORD[l.colour] }), el('span', { class: 'lid', text: l.id }),
      el('span', { class: 'ltext', text: l.kind === 'point' ? l.text : l.question }));
    const ta = el('textarea', { class: 'answer-text', id: 'ln-text-' + id, rows: '3', placeholder: 'Your comment on ' + l.id + '. It goes with the answer of the item.' });
    ta.value = st.notes[l.id] || '';
    ta.addEventListener('input', () => { st.notes[l.id] = ta.value; });
    const bubble = el('div', { class: 'bubble', role: 'group', 'aria-label': 'Comment on ' + l.id },
      el('label', { class: 'bubble-head', for: 'ln-text-' + id, text: 'Your comment on ' + l.id }), ta, el('button', { type: 'button', class: 'bubble-close', text: 'Close' }));
    bubble.hidden = !(l.id in st.notes);
    const acts = el('span', { class: 'buttons row-acts', role: 'group', 'aria-label': 'Answer on ' + l.id });
    for (const [act, label] of [['bless', 'Bless'], ['send-back', 'Send back'], ['comment', 'Comment']]) {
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
      for (const x of acts.querySelectorAll('button[aria-pressed]')) x.setAttribute('aria-pressed', String(st.ans[l.id] === x.dataset.act));
      drawActs(d, true);
    });
    $('.bubble-close', bubble).addEventListener('click', () => { showBubble(false); $('[data-act="comment"]', acts).focus(); });
    for (const t of ['keydown', 'keyup', 'keypress']) bubble.addEventListener(t, (e) => {
      e.stopPropagation();
      if (t === 'keydown' && e.key === 'Escape') { e.preventDefault(); showBubble(false); $('[data-act="comment"]', acts).focus(); }
    });
    const sm = el('summary', { tabindex: '-1', role: 'none' }, fold, acts, bubble);
    if (last) sm.insertBefore(el('span', { class: 'last-answer', text: 'Your last answer: ' + (LINE_ACT[last.act] || last.act) + (last.note ? ' — ' + last.note : '') }), acts);
    sm.addEventListener('click', (e) => {
      if (e.target === sm && !bubble.contains(document.activeElement)) return;
      e.preventDefault();
      if (e.target.closest('.fold-btn')) ln.open = !ln.open;
    });
    ln.addEventListener('toggle', () => { fold.setAttribute('aria-expanded', String(ln.open)); if (ln.open) st.open.add(l.id); else st.open.delete(l.id); });
    const det = lineDetail(l);
    det.id = 'ln-' + id;
    ln.append(sm, det);
    return ln;
  }
  function buildWorkItem(k, d, issue, comments) {
    const w = SEChecks.workItem(issue.body);
    const tab = tabOf(issue);
    const b = SEChecks.bottomLine(w, REVIEW[tab]);
    const doc = new DOMParser().parseFromString('<div id="r">' + (issue.body_html || '') + '</div>', 'text/html');
    const all = splitSections([...doc.getElementById('r').childNodes], 2);
    const ticket = el('div', { class: 'ticket work-item' });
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
    // The Bottom line: status bar, the lines to answer, the chapter bottom lines.
    const top = chapter('Bottom line', true, 'bottom-line');
    const s = b.shares;
    const bar = el('div', { class: 'sbar', role: 'img', 'aria-label': s.g + '% green, ' + s.y + '% yellow, ' + s.r + '% red' });
    for (const c of ['g', 'y', 'r']) { const x = el('span', { class: c }); x.style.width = s[c] + '%'; bar.append(x); }
    top.append(el('p', { class: 'meta', text: (tab === 'output' ? 'Implementation' : 'Design') + ': ' + s.g + '% green, ' + s.y + '% yellow, ' + s.r + '% red' }), bar);
    const last = SEChecks.lineAnswers(comments);
    // The list shows the yellow and red lines only; the others (grey deviations) wait behind their count, one tap
    // away (CP1.15). What a bless names and what it waits for stay as they are.
    const shown = b.lines.filter((l) => l.colour === 'y' || l.colour === 'r');
    const rest = b.lines.filter((l) => !shown.includes(l));
    if (shown.length) {
      const box = el('div', { class: 'lines' });
      for (const l of shown) box.append(lineRow(k, d, l, last[l.id], issue));
      top.append(box);
    } else top.append(el('p', { class: 'meta', text: 'No line needs an answer.' }));
    if (rest.length) {
      const words = [...new Set(rest.map((l) => COLOUR_WORD[l.colour]))].sort().reverse().join(' and ');
      const box = el('div', { class: 'lines' });
      for (const l of rest) box.append(lineRow(k, d, l, last[l.id], issue));
      top.append(el('details', { class: 'grey-lines' }, el('summary', { text: rest.length + ' ' + words + ' line' + (rest.length === 1 ? '' : 's') }), box));
    }
    for (const x of b.loose) top.append(el('p', { class: 'loose', text: 'Outside the table of ' + x.list + ': ' + x.text }));
    if (tab !== 'output' && SEChecks.silent(b)) top.append(el('p', { class: 'meta', text: SEChecks.SILENT }));
    const ul = el('ul', { class: 'bls' });
    for (const x of b.bottoms) {
      const a = el('a', { href: '#' + slug(x.chapter), text: x.chapter });
      a.addEventListener('click', (e) => { e.preventDefault(); const t = document.getElementById(slug(x.chapter)); if (t) { t.open = true; t.scrollIntoView({ block: 'start', behavior: 'smooth' }); $('summary', t).focus({ preventScroll: true }); } });
      ul.append(el('li', {}, a, ': ', x.text != null ? x.text : el('span', { class: 'meta', text: 'not yet' })));
    }
    top.append(ul);
    // The four chapters, folded. The Overview starts with the metadata of the front matter.
    for (const def of SEChecks.TEMPLATE.chapters) {
      const body = chapter(def.name, false);
      if (def === SEChecks.TEMPLATE.chapters[0]) {
        const dl = el('dl', { class: 'meta-list' });
        for (const f of SEChecks.TEMPLATE.metadata) {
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
        body.append(dl);
      }
      const sec = all.find((x) => x.level === 2 && x.title === def.name.toLowerCase());
      if (!sec) { body.append(el('p', { class: 'meta', text: 'Not yet.' })); continue; }
      for (const n of sec.nodes) body.append(clean(inert(n)));
    }
    return ticket;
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
  const CARD_KEY = 'card ';        // + the card's key; '!' is the next character after the space
  const savedCards = new Map();    // key -> the parts of its record as saved, compared by identity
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
        repoState: [...repoState].filter(([, st]) => st.read).map(([k, st]) => [k, { headEtag: st.headEtag, since: st.since, sinceEtag: st.sinceEtag, listAt: st.listAt, left: st.left, pages: st.pages, read: true }]),
        calFiles: [...calFiles],
        traces: [...traces],
        // MVP's two cards as read, so a restart asks for them with their ETag (CP1.13).
        opened: swKeys.filter((k) => opened.has(k)).map((k) => [k, opened.get(k)]),
      };
      const parts = new Map([...issues].map(([k, i]) => [k, [i, ccache.get(k), deps.get(k), blocking.get(k)]]));
      const fresh = [...parts].filter(([k, x]) => !savedCards.has(k) || x.some((v, n) => v !== savedCards.get(k)[n]));
      const gone = [...savedCards.keys()].filter((k) => !parts.has(k));
      try {
        await stateDo('readwrite', (st) => {
          for (const [k, [i, cc, dep, block]] of fresh) st.put({ issue: wholeIssue(i), cc, dep, block }, CARD_KEY + k);
          for (const k of gone) st.delete(CARD_KEY + k);
          return st.put(snap, 'snap');
        });
        for (const [k, x] of fresh) savedCards.set(k, x);
        for (const k of gone) savedCards.delete(k);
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
      snap = await stateDo('readonly', (st) => st.get('snap'));
      if (snap && snap.shape === SHAPE) snap.cards = await stateDo('readonly', (st) => st.getAll(IDBKeyRange.bound(CARD_KEY, 'card!')));
    } catch (e) { snap = null; }
    if (!snap) { try { snap = JSON.parse(localStorage.getItem(OLD_KEY) || 'null'); } catch (e) { snap = null; } }
    return migrate(snap);
  }
  function restore(snap) {
    issues.clear(); repoState.clear(); ccache.clear(); deps.clear(); blocking.clear(); savedCards.clear(); proof.clear(); notes.clear(); calFiles.clear(); traces.clear();
    me = snap.me;
    for (const { issue, cc, dep, block } of snap.cards) {
      const k = issue._key;
      issues.set(k, issue);
      if (cc) ccache.set(k, cc);
      if (dep) deps.set(k, dep);
      if (block) blocking.set(k, block);
      // Read from its own record: nothing to write until a part changes.
      if (!snap.issues) savedCards.set(k, [issue, cc, dep, block]);
    }
    for (const [k, v] of snap.repoState) repoState.set(k, v);
    for (const [k, v] of snap.calFiles || []) calFiles.set(k, v);
    for (const [k, v] of snap.traces || []) traces.set(k, v);
    for (const [k, v] of snap.opened || []) opened.set(k, v);
    computeFlow();
    calibrate();
    // Answers and replies come from the cached comments; no request.
    for (const i of issues.values()) {
      const s = stateOf(i);
      const c = ccache.get(i._key);
      if (!c || i.state !== 'open' || s.length !== 1) continue;
      if (ANSWERED[s[0]]) { const j = SEChecks.judge(c.comments, s[0]); proof.set(i._key, { ok: j.ok, why: j.why, by: j.by, via: j.via, updated: i.updated_at }); }
      if (s[0] === LABEL['wait-input'] || s[0] === LABEL['wait-output']) notes.set(i._key, repliesIn(c.comments));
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
    store(OLD_KEY, null);
    savedCards.clear();
    try { await stateDo('readwrite', (st) => st.clear()); } catch (e) { /* not there */ }
    delete document.body.dataset.cache;
  }
  // ---------- Flow tags: BUFnn and DEPnn ----------
  // From the blocked-by links. BUF: open packages whose only open blocker is this one (done, they become free).
  // DEP n: open packages that depend on this one, directly or through others. The links of an issue are read only
  // when it has blockers, and again only when the issue changed.
  const deps = new Map();          // key -> {updated, etag, blockers: [{key, state}]}
  let flow = new Map();            // key -> {buf, dep}
  function repoOfUrl(u) { const p = String(u || '').split('/'); return p.slice(-2).join('/'); }
  // A new link does not change the update time, but it changes the counts: both are part of the mark.
  const depMark = (i) => { const sum = i.issue_dependencies_summary || {}; return i.updated_at + '|' + sum.total_blocked_by + '|' + sum.blocked_by; };
  function needsDeps(i) {
    const sum = i.issue_dependencies_summary || {};
    if (i.state !== 'open' || !(sum.total_blocked_by > 0)) return false;
    const old = deps.get(i._key);
    return !(old && old.updated === depMark(i));
  }
  async function depTask(i) {
    const old = deps.get(i._key);
    const r = await gh(repoPath(i._repo) + '/issues/' + i.number + '/dependencies/blocked_by?per_page=100', { etag: old && old.etag });
    const blockers = r.status === 304 ? old.blockers : (r.data || []).map((b) => ({ key: keyOf(repoOfUrl(b.repository_url), b.number), state: b.state, title: b.title }));
    deps.set(i._key, { updated: depMark(i), etag: r.etag, blockers });
    computeFlow();
  }
  function computeFlow() {
    const isOpen = (b) => { const x = issues.get(b.key); return x ? x.state === 'open' : b.state === 'open'; };
    const dependents = new Map();
    const openBlockers = new Map();
    for (const [k, d] of deps) {
      const ob = d.blockers.filter(isOpen).map((b) => b.key);
      openBlockers.set(k, ob);
      for (const b of ob) { if (!dependents.has(b)) dependents.set(b, []); dependents.get(b).push(k); }
    }
    flow = new Map();
    for (const k of dependents.keys()) {
      const direct = dependents.get(k);
      const buf = direct.filter((y) => openBlockers.get(y).length === 1).length;
      const seen = new Set();
      const stack = direct.slice();
      while (stack.length) { const y = stack.pop(); if (seen.has(y)) continue; seen.add(y); stack.push(...(dependents.get(y) || [])); }
      flow.set(k, { buf, dep: seen.size });
    }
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
    i._shares = SEChecks.bottomLine(w, st === LABEL['wait-output'] ? 'implementation' : 'design').shares;
    return i._shares;
  }
  function fillFlow(span, i) {
    const f = flow.get(i._key) || { buf: 0, dep: 0 };
    span.textContent = '';
    const sh = sharesOf(i);
    if (sh) {
      const pct = (c) => el('span', { class: c + (sh[c] ? '' : ' zero'), text: sh[c] + '%' });
      span.append(el('span', { class: 'shares', title: sh.g + '% green, ' + sh.y + '% yellow, ' + sh.r + '% red' }, pct('g'), ' ', pct('y'), ' ', pct('r')), ' ');
    }
    // Like the status band's cells (DEC-U61): label and two digits, 99 means 99 or more.
    const two = (n) => String(Math.min(99, n)).padStart(2, '0');
    span.append(el('span', { class: 'buf' + (f.buf ? '' : ' zero'), title: 'Done, this frees ' + f.buf + ' package(s)', text: 'BUF' + two(f.buf) }), ' ',
      el('span', { class: 'dep' + (f.dep ? '' : ' zero'), title: f.dep + ' open package(s) depend on this', text: 'DEP' + two(f.dep) }));
    return span;
  }

  // ---------- Replies to the person's note ----------
  // Leaves the footer of a session out of a rendered comment, and of a line of the tool all but the named paragraphs.
  function forPerson(body, part) {
    const last = body.lastElementChild;
    if (last && /^Generated by Claude Code$/.test(last.textContent.trim())) { const rule = last.previousElementSibling; last.remove(); if (rule && rule.tagName === 'HR') rule.remove(); }
    if (!part) return;
    const text = (t) => t.replace(/[^\p{L}\p{N}]+/gu, '');
    const want = part.map(text).join(' ');
    for (const e of [...body.children]) if (!want.includes(text(e.textContent))) e.remove();
  }
  // What the person said last on a card, and the newest row of its versions: what a card that comes back needs first.
  function lastSaid(k) {
    const i = issues.get(k), cc = ccache.get(k);
    const a = i && cc && personAnswers(cc.comments).pop();
    if (!a) return null;
    const t = VERSIONS.parse(i.body), row = VERSIONS.newest(t);
    const at = t ? t.head.findIndex((h) => /^what changed$/i.test(h)) : -1;
    return { act: a.act, text: a.text, since: row && at >= 0 ? row.cells[at] || '' : '' };
  }
  function repliesEl(k) {
    const list = notes.get(k);
    if (!list || !list.length) return null;
    const box = el('section', { class: 'replies' });
    box.append(el('p', { class: 'replies-head', text: 'Reply to your note' + (list.length > 1 ? ' (' + list.length + ', newest first)' : '') }));
    for (const c of list) {
      const app = c.performed_via_github_app;
      const who = ((c.user && c.user.login) || 'unknown') + (app ? ' via ' + (app.slug || app.name || 'an app') : '');
      const doc = new DOMParser().parseFromString('<div id="r">' + (c.body_html || '') + '</div>', 'text/html');
      const body = el('div', { class: 'reply-body' });
      body.append(clean(doc.getElementById('r')));
      forPerson(body, REPLIES.partOf(c.body));
      box.append(el('div', { class: 'reply' }, el('p', { class: 'reply-meta', text: who + ' · ' + new Date(c.created_at).toLocaleString() }), body));
    }
    return box;
  }

  // ---------- Estimates and the calibration in Git (DEC-U72) ----------
  // Each body carries `estimate_min: <n>` in its front matter: the agent's own guess. The factor is the median of
  // real/estimate over the entries of `.se/calibration.yaml` in the repositories, once there are 3 or more; else 1.
  // The integrator writes the entries; the page only reads the file, with its ETag. Agents do not read it.
  function estimateOf(i) { return SEChecks.estimateOf(i.body); }
  // A row's minutes: the estimate times the calibration factor, rounded to 5 minutes (CP1.9). A header sums these
  // values, so the person's sum of the rows and the header agree. No estimate: null, never zero.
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
  const traces = new Map();        // repo -> { files: { path: {etag, text} }, trace, why }
  const traceOf = (repo) => (traces.get(repo) || {}).trace || null;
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
      if (s.values.trace && !now.trace) now.why = path + ', which the setting trace names, is not there. Remedy: add the file, or fix the setting.';
    } catch (e) {
      if (e instanceof HttpError && !repoError(e)) throw e;
      now.why = path + ' could not be read (' + e.message + '). Remedy: ' + (e instanceof HttpError ? 'give its token "Contents: Read" in the help.' : 'fix the file.');
    }
    traces.set(repo, now);
    if (now.trace !== old.trace || now.why !== old.why || !old.values) renderSoon();
  }
  async function readCalibration(repo) {
    await readTrace(repo);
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
      if (!(i.state === 'open' && (i.issue_dependencies_summary || {}).total_blocked_by > 0)) deps.delete(i._key);
      const r = rank(i);
      // Swipe (CP1.13) reads comments only for the card on screen and the next one, and no dependency links:
      // a phone spends little of the rate limit. Queues reads the rest when it opens.
      // Groups reads the comments of the group on screen only.
      const sw = lightView();
      if (needsComments(i) && (!sw || onScreen().includes(i._key))) tasks.push({ r, key: i._key, what: 'comments', run: () => commentTask(i, force) });
      if ((!sw || onScreen().includes(i._key)) && needsDeps(i)) tasks.push({ r, key: i._key, what: 'links', run: () => depTask(i) });
    }
    // A stable sort: in plan order inside each rank, so the rows fill from the top.
    return tasks.map((t, n) => [t, n]).sort((a, b) => a[0].r - b[0].r || a[1] - b[1]).map(([t]) => t);
  }
  // Runs the tasks, POOL at a time, with a draw after each; the first failure stops the rest.
  async function inPool(tasks) {
    let next = 0;
    let failure = null;
    const worker = async () => {
      while (!failure && next < tasks.length) {
        try { await tasks[next++](); } catch (e) { failure = failure || e; return; }
        renderSoon();
      }
    };
    await Promise.all(Array.from({ length: Math.min(POOL, tasks.length) }, worker));
    if (failure) throw failure;
  }
  async function fillDetails(force) {
    computeFlow();
    calibrate();
    try { await inPool(detailTasks(force).map((t) => t.run)); } finally { computeFlow(); }
  }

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
    if (d.closest('[data-queue]') !== qEls.waiting) { fillInfo(i, d); return; }
    const p = $('.panel', d);
    if (p.dataset.loaded === '1' && opened.has(k)) { if (p.dataset.replies !== repliesMark(k)) drawPanel(k); return; }
    p.textContent = 'Loading…';
    try {
      const r = await gh(repoPath(i._repo) + '/issues/' + i.number, { media: 'application/vnd.github.full+json' });
      opened.set(k, { etag: r.etag, issue: r.data, repo: i._repo });
      drawPanel(k);
    } catch (e) { p.textContent = 'Could not read the issue: ' + e.message; handleError(e); }
  }
  const repliesMark = (k) => String((notes.get(k) || []).length);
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
    drawActs(d, true);
    const what = wi ? (tab === 'output' ? 'Implementation: bless the result' : 'Design: bless the plan') : (tab === 'output' ? 'Design output: bless the result' : 'Design input: bless the plan');
    p.append(el('p', { class: 'meta', text: o.repo + ' · ' + what }), replies || '', sum);
    const msg = $('.msg', d);
    const block = writeBlock();
    if (block) msg.textContent = block;
    if (note) msg.textContent = note;
    p.dataset.loaded = '1';
    p.dataset.replies = repliesMark(k);
  }
  // ---------- The answer buttons and the comment bubble (CP1.5) ----------
  // Four buttons at the end of each row under "Waiting for you": Bless, Send back, Park (Unpark), Comment.
  // They are drawn again only when what they show changes, so a poll never takes the focus away.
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
    const sig = [tab, parked, noSum, !!block, waits.join(',')].join('|');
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
        if (act === 'bless' && waits.length) { b.setAttribute('aria-disabled', 'true'); b.title = 'Waits for ' + waits.join(', ') + ': unanswered or sent back'; }
        b.addEventListener('click', () => {
          if (b.getAttribute('aria-disabled') === 'true') { msg.textContent = b.title + '. Bless or send back each of them in the Bottom line.'; return; }
          return act === 'park' || act === 'unpark' ? parkItem(k, act === 'park', msg, bar) : answer(k, act, ta, msg, bar);
        });
      }
      bar.append(b);
    }
    const again = had && ($('[data-act="' + had + '"]', bar) || $('[data-act="comment"]', bar));
    if (again) again.focus();
  }
  function openBubble(d, ask) {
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
  // A button on a folded row reads the issue first, if it is not read yet: the answer needs the body and its ETag.
  async function ensureRead(k, msg) {
    if (opened.has(k)) return opened.get(k);
    const i = issues.get(k);
    if (!i) return null;
    msg.textContent = 'Reading the issue…';
    const r = await gh(repoPath(i._repo) + '/issues/' + i.number, { media: 'application/vnd.github.full+json' });
    const o = { etag: r.etag, issue: r.data, repo: i._repo };
    opened.set(k, o);
    msg.textContent = '';
    return o;
  }
  // After a row leaves its place, the focus goes to the row that now has that place, so the keyboard stays there.
  function focusAfter(rowsBefore, d0, hadFocus) {
    if (!hadFocus) return;
    const idx = rowsBefore.indexOf(d0);
    const now = [...qEls.waiting.querySelectorAll('details.item')];
    const later = rowsBefore.slice(idx + 1).find((x) => now.includes(x) && x !== d0);
    const t = later ? $('.fold-btn', later) : $(':scope > summary', qEls.waiting);
    if (t) t.focus({ preventScroll: true });
  }
  async function sha256Hex(s) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s || ''));
    return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  const HUMAN = { input: { 'bless': 'Blessed', 'bless-with-changes': 'Blessed with changes', 'send-back': 'Sent back' },
                  output: { 'bless': 'Blessed', 'bless-with-changes': 'Blessed with changes', 'send-back': 'Sent back' } };
  // The person's answers per line, for the record of an answer. A work item: Bless only when no line waits; the answer
  // names each line (D2, D3). waits: the lines that keep a bless back.
  function lineOpts(k, issue, act) {
    if (!SEChecks.isWorkItem(issue.body)) return { waits: [] };
    const all = wiLines(issue);
    const ls = linesOf(k, issue);
    if (act !== 'send-back') { const waits = SEChecks.blockers(all, ls.ans); if (waits.length) return { waits }; }
    const lines = {}, notes = {};
    for (const l of all) {
      if (act !== 'send-back' || ls.ans[l.id]) lines[l.id] = ls.ans[l.id] || 'bless';
      if ((ls.notes[l.id] || '').trim()) notes[l.id] = ls.notes[l.id].trim();
    }
    return { waits: [], lines, notes };
  }
  // ui (Swipe, CP1.13): { ask(text), refused(waits), back(note) } take the place of the row's bubble, fold and move.
  async function answer(k, act, ta, msg, buttons, ui) {
    msg.className = 'msg';
    const block = writeBlock();
    if (block) { msg.textContent = block; return; }
    const d0 = itemEls.get(k);
    const text = ta.value.trim();
    // The person's answers per line of a work item (PS2.10): a line sent back is a reason of its own.
    const ls = linesOf(k, (opened.get(k) || { issue: issues.get(k) }).issue || {});
    const notes = Object.keys(ls.notes).filter((id) => ls.notes[id].trim());
    const lineSent = Object.values(ls.ans).includes('send-back');
    if (act === 'bless' && (text || notes.length)) act = 'bless-with-changes';
    // Send back needs a reason: the bubble opens with the cursor in it. Nothing is written.
    if (act !== 'bless' && act !== 'bless-with-changes' && !text && !lineSent) {
      msg.textContent = '';
      if (ui) ui.ask('A send back needs a reason: type it, or send back a line, then Send back again.');
      else if (d0) openBubble(d0, 'Type the reason for the send back, then press Send back again.');
      return;
    }
    let o;
    try { o = await ensureRead(k, msg); } catch (e) { msg.textContent = 'Could not read the issue: ' + e.message; handleError(e); return; }
    if (!o) return;
    const n = o.issue.number;
    const tab = tabOf(o.issue);
    const wi = SEChecks.isWorkItem(o.issue.body);
    const la = lineOpts(k, o.issue, act);
    if (la.waits.length) {
      if (ui) ui.refused(la.waits);
      else if (d0) { d0.open = true; drawActs(d0, true); }
      msg.textContent = 'Waits for ' + la.waits.join(', ') + ': unanswered or sent back. Bless or send back each of them in the Bottom line.';
      return;
    }
    if (!wi && (act === 'bless' || act === 'bless-with-changes') && !extractSummary(o.issue.body_html, tab)) {
      if (d0) { d0.dataset.noSummary = '1'; drawActs(d0, true); }
      msg.textContent = 'No summary: this ' + (tab === 'output' ? 'design output' : 'design input') + ' has no "For the person" section. Send it back.';
      return;
    }
    for (const b of buttons.children) b.disabled = true;
    const typed = ta.value;
    // Collapse the item to its one row, then take the row out. The row after it takes its place on the screen,
    // so the person does not scroll back up after each answer.
    const rowsBefore = [...qEls.waiting.querySelectorAll('details.item')];
    const hadFocus = d0 && d0.contains(document.activeElement);
    const y0 = d0 ? Math.max(0, d0.getBoundingClientRect().top) : 0;
    let next = d0 ? (d0.nextElementSibling || d0.closest('.part').nextElementSibling) : null;
    while (next && (next.hidden || next.classList.contains('q-empty'))) next = next.nextElementSibling;
    if (d0 && !next) next = qEls.working;
    if (d0) { d0.open = false; closeBubble(d0, false); }
    // The item moves at once to the queue of its new state; the outbox writes the answer, or puts it back.
    const going = enqueue({ k, repo: o.repo, number: n, act: act === 'send-back' ? act : 'bless', text, lines: la.lines, notes: la.notes, tab, sha: sha256(o.issue.body) }, o.issue.title);
    msg.textContent = '';
    ta.value = '';
    if (ui) ui.gone(k, typed, act === 'send-back' ? act : 'bless');
    render();
    if (!ui && next && next.isConnected) window.scrollBy(0, next.getBoundingClientRect().top - y0);
    if (!ui) focusAfter(rowsBefore, d0, hadFocus);
    const r = await going;
    if (r.ok || r.undone || r.gone) return;
    opened.set(k, r.fresh || o);
    if (ui) { ui.back(k, r.note, typed); return; }
    // The move back folds the row and clears its panel; draw the ticket again, with the person's text.
    drawPanel(k, r.note, typed);
    for (const b of buttons.children) b.disabled = !!writeBlock() && b.dataset.act !== 'comment';
    const d = itemEls.get(k);
    if (d) d.open = true;
  }
  // Park and Unpark (CP1.3): one label, se:parked, so phone and desktop agree. No comment: the agents see no change.
  // The row moves at once; a failed write puts it back with the reason.
  async function parkItem(k, on, msg, buttons) {
    const i = issues.get(k);
    const d0 = itemEls.get(k);
    if (!i) return;
    for (const b of buttons.children) if (b.dataset.act !== 'comment') b.disabled = true;
    // Park folds the row and moves it to "Parked"; the rows below move up. The comment text stays for later.
    const rowsBefore = [...qEls.waiting.querySelectorAll('details.item')];
    const hadFocus = d0 && d0.contains(document.activeElement);
    if (d0) { d0.open = false; closeBubble(d0, false); }
    const going = enqueue({ k, repo: i._repo, number: i.number, act: on ? 'later' : 'unpark', tab: tabOf(i), sha: sha256(i.body) }, i.title);
    render();
    focusAfter(rowsBefore, d0, hadFocus && on);
    const r = await going;
    if (r.ok || r.undone) return;
    for (const b of buttons.children) b.disabled = false;
    msg.textContent = r.note;
  }

  // ---------- Swipe (CP1.13): a mode of Queues, one waiting card at a time, made for the phone ----------
  // The buttons float under the header: Send back, Park, Comment and Bless, each through the function the row's button
  // calls, so the record is the same. No move of a finger or the mouse answers: up and down scroll the page, as on any
  // page (the person, after a scroll parked a card). Comment opens a speech bubble over the card; a second tap closes it.
  let view = 'mvp';                // the first tab: the one card that matters now (CP1.16)
  const swipeOn = () => view === 'mvp';
  // The views that read the details of the cards on screen only.
  const lightView = () => view === 'mvp' || view === 'groups';
  const onScreen = () => (view === 'mvp' ? swKeys : groupsView.keys());
  let swShown = null;              // the card the page last scrolled to the top for
  let swDeck = [];                 // the waiting items in swipe order (render)
  let swKeys = [];                 // the keys of the card on screen and the next one: the only comments Swipe reads
  let swTop = null;                // the key on screen: it stays while the person reads, until it is answered
  let swDrawn = '';                // what the card shows, so a poll does not draw it again
  let swReadFor = '';              // the keys read last
  const swTexts = new Map();       // key -> the comment typed on a card the person parked
  const swSkip = [];               // parked cards parked again in this pass: to the end, nothing written
  const swEl = { card: $('#sw-card'), body: $('#sw-body'), msg: $('#sw-msg'), text: $('#sw-text'), acts: $('#sw-acts'), reason: $('#sw-reason') };
  function swOrder() {
    const keys = swDeck.map((i) => i._key);
    return keys.filter((k) => !swSkip.includes(k)).concat(swSkip.filter((k) => keys.includes(k)));
  }
  function drawSwipe() {
    if (!swipeOn()) return;
    swShowLast();
    const order = swOrder();
    // While the first read fills the queue, the top follows the order; then it stays while the person reads.
    if (!order.includes(swTop) || (!document.body.dataset.ready && swTop !== order[0])) { swTop = order[0] || null; swEl.text.value = swTexts.get(swTop) || ''; swTexts.delete(swTop); swComment(!!swEl.text.value); swEl.msg.textContent = ''; }
    const at = swTop ? order.indexOf(swTop) : -1;
    const next = order.filter((k) => k !== swTop)[0];
    const keys = [swTop, next].filter(Boolean);
    swKeys = keys;
    $('#swipe').dataset.deck = order.map((k) => k.split('#')[1]).join(',');
    const i = swTop && issues.get(swTop);
    const parked = !!i && labelsOf(i).includes(PARKED);
    const up = order.filter((k) => !labelsOf(issues.get(k)).includes(PARKED)), unparked = up.length;
    const later = !!i && !parked && ORDER.behind(i);
    const front = up.filter((k) => !ORDER.behind(issues.get(k)));
    $('#sw-front').textContent = frontLine();
    const lt = i && !parked ? laterText(i) : '';
    $('#sw-later').textContent = lt;
    $('#sw-later').hidden = !lt;
    $('#sw-part').textContent = !i ? '' : parked ? 'Parked' : later ? 'Behind the front:' : 'Matters most now:';
    $('#sw-prog').textContent = !i ? '' : (parked ? at + 1 - unparked + ' of ' + (order.length - unparked) : later ? at + 1 - front.length + ' of ' + (unparked - front.length) : at + 1 + ' of ' + front.length) + (parked && unparked === 0 ? ' · the unparked cards are done; now the parked ones' : '');
    swEl.card.hidden = !i;
    $('#sw-empty').hidden = !!i;
    $('#sw-empty').textContent = nothing();
    $('#sw-bar').hidden = !i;
    if (!i) { swEl.card.dataset.card = ''; swDrawn = ''; return; }
    swEl.card.dataset.card = String(i.number);
    swEl.card.dataset.key = swTop;
    const o = opened.get(swTop);
    const cc = ccache.get(swTop);
    const sig = [swTop, o ? o.etag + o.issue.updated_at : '-', cc ? cc.updated : '-', parked].join('|');
    if (sig !== swDrawn) {
      swDrawn = sig;
      const d = itemEls.get(swTop);
      const tab = tabOf(o ? o.issue : i);
      const wi = SEChecks.isWorkItem((o ? o.issue : i).body);
      $('#sw-meta').textContent = i._repo + ' #' + i.number + ' · ' + (wi ? (tab === 'output' ? 'Implementation: bless the result' : 'Design: bless the plan') : (tab === 'output' ? 'Design output: bless the result' : 'Design input: bless the plan')) + (parked ? ' · parked' : '');
      $('#sw-title').textContent = i.title;
      swEl.body.textContent = '';
      // A new card starts at the top of the page.
      if (swShown !== swTop) { swShown = swTop; window.scrollTo(0, 0); }
      if (!o || !d) swEl.body.append(el('p', { class: 'meta', text: 'Loading…' }));
      else {
        swEl.body.append(...groupsView.intro(swTop, o.issue, tab));
        swEl.body.append(wi ? buildWorkItem(swTop, d, o.issue, cc && cc.comments) : buildTicket(o.issue.body_html, tab, cc && cc.comments));
        if (!wi && !extractSummary(o.issue.body_html, tab)) swEl.body.prepend(el('p', { class: 'none summary', text: 'No summary: send it back.' }));
      }
    }
    swActs();
    // Read once the first read is done: while the queue fills, the top changes, and each change would cost a read.
    if (document.body.dataset.ready && keys.join() !== swReadFor) { swReadFor = keys.join(); swRead(keys); }
  }
  // Bless is greyed out while a line waits, as the row's Bless is (PS2.10).
  function swActs() {
    const o = swTop && opened.get(swTop);
    const waits = o && SEChecks.isWorkItem(o.issue.body) ? wiBlockers(swTop, o.issue) : [];
    const b = $('[data-act="bless"]', swEl.acts);
    if (waits.length) { b.setAttribute('aria-disabled', 'true'); b.title = 'Waits for ' + waits.join(', ') + ': unanswered or sent back'; }
    else { b.removeAttribute('aria-disabled'); b.title = ''; }
    for (const x of swEl.acts.children) x.disabled = !!writeBlock();
  }
  // The card on screen and the next one: the issue once (for its HTML and the ETag the answer checks), and its comments
  // with their ETag. A card read already costs nothing until it changes.
  async function swRead(keys) {
    try {
      for (const k of keys) {
        const i = issues.get(k);
        if (!i) continue;
        const o = opened.get(k);
        if (!o || o.issue.updated_at !== i.updated_at) {
          const r = await gh(repoPath(i._repo) + '/issues/' + i.number, { etag: o && o.etag, media: 'application/vnd.github.full+json' });
          if (r.status !== 304) opened.set(k, { etag: r.etag, issue: r.data, repo: i._repo });
        }
        if (needsComments(i)) await commentTask(i, false);
        if (needsDeps(i)) await depTask(i);
        if (k === swTop) drawSwipe();
      }
    } catch (e) { handleError(e); }
  }
  const swUi = {
    ask(text) { swComment(true); swEl.msg.textContent = text; swEl.text.focus(); },
    refused(waits) {
      swEl.msg.textContent = 'Waits for ' + waits.join(', ') + ': bless or send back each line first.';
      for (const id of waits) { const ln = $('.ln[data-line="' + id + '"]', swEl.body); if (ln) ln.classList.add('wait'); }
    },
    gone(k, typed, act) { swGone(k, typed, act); },
    back(k, note, typed) { swGone(null); swTop = k; swDrawn = ''; drawSwipe(); swEl.msg.textContent = note; if (typed) { swEl.text.value = typed; swComment(true); } },
  };
  // The comment's speech bubble: open or closed; its tail points at the Comment button.
  function swComment(open) {
    const b = $('[data-act="comment"]', swEl.acts);
    swEl.reason.hidden = !open;
    b.setAttribute('aria-expanded', String(open));
    if (open) swEl.reason.style.setProperty('--tail', Math.max(8, b.offsetLeft + b.offsetWidth / 2 - 6) + 'px');
  }
  const DID = { bless: 'Blessed', 'send-back': 'Sent back', later: 'Parked' };
  // The last card answered here, with its undo: the next card stands in its place at once.
  let swLast = null;
  function swGone(k, typed, act) {
    swLast = k && { k, typed, act, title: issues.get(k).title };
    swShowLast();
  }
  function swShowLast() {
    const on = !!swLast && canUndo(swLast.k);
    $('#sw-last').hidden = !on;
    if (on) $('#sw-last span').textContent = DID[swLast.act] + ': ' + swLast.title;
  }
  $('#sw-last button').addEventListener('click', () => {
    const { k, typed } = swLast;
    if (!undo(k)) { swShowLast(); return; }
    swGone(null);
    swTop = k;
    drawSwipe();
    if (typed) { swEl.text.value = typed; swComment(true); }
  });
  function swAct(act) {
    const k = swTop;
    const i = k && issues.get(k);
    if (!i) return;
    swEl.msg.textContent = '';
    if (act === 'bless') {
      const b = $('[data-act="bless"]', swEl.acts);
      if (b.getAttribute('aria-disabled') === 'true') { const o = opened.get(k); swUi.refused(wiBlockers(k, o.issue)); return; }
    }
    if (act === 'comment') {
      swComment(swEl.reason.hidden);
      if (!swEl.reason.hidden) swEl.text.focus();
      return;
    }
    if (act === 'park') {
      if (swEl.text.value.trim()) swTexts.set(k, swEl.text.value);
      if (labelsOf(i).includes(PARKED)) { swSkip.push(k); swTop = null; drawSwipe(); return; }
      swTop = null;
      swGone(k, swEl.text.value, 'later');
      return parkItem(k, true, swEl.msg, swEl.acts);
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
  // ---------- Groups (SPEC R5.e to R5.h): the waiting cards of one group on one screen, src/page/group-view.js ----------
  // The open cards that wait on each card, as far as GitHub's links are read; made again after each draw.
  let waiters = null;
  const blocking = new Map();      // key -> {mark, list: [{key, title}]}: the cards that wait on a card, as GitHub links them
  function waitersNow() {
    if (waiters) return waiters;
    waiters = new Map();
    for (const k of deps.keys()) if (issues.has(k)) for (const b of openBlockers(k)) { if (!waiters.has(b)) waiters.set(b, new Set()); waiters.get(b).add(k); }
    for (const [k, b] of blocking) { if (!waiters.has(k)) waiters.set(k, new Set()); for (const x of b.list) waiters.get(k).add(x.key); }
    return waiters;
  }
  const titles = () => new Map([...blocking.values()].flatMap((b) => b.list.map((x) => [x.key, x.title])));
  // The cards on screen: their comments, for the replies, and the cards that wait on them where GitHub counts more than
  // the page knows. Each is read once, and again only when the card changed.
  async function groupRead(keys) {
    const tasks = [];
    for (const k of keys) {
      const i = issues.get(k);
      if (!i) continue;
      if (needsComments(i)) tasks.push(() => commentTask(i, false));
      if (needsDeps(i)) tasks.push(() => depTask(i));
      const n = (i.issue_dependencies_summary || {}).blocking || 0;
      const mark = i.updated_at + '|' + n;
      if (n > (waitersNow().get(k) || new Set()).size && (blocking.get(k) || {}).mark !== mark) tasks.push(async () => {
        const r = await gh(repoPath(i._repo) + '/issues/' + i.number + '/dependencies/blocking?per_page=100');
        blocking.set(k, { mark, list: (r.data || []).filter((x) => x.state === 'open').map((x) => ({ key: keyOf(repoOfUrl(x.repository_url), x.number), title: x.title })) });
      });
    }
    if (!tasks.length) return;
    try { await inPool(tasks); saveSoon(); } catch (e) { handleError(e); }
    render();
  }
  // One answer from the Groups view: bless, send-back, later or drop, for the text the person read on the card; or
  // unpark. It goes through the outbox (src/page/outbox.js): one after the other, after a moment for the
  // undo, and once there is a network. Each one reads the card again first: with another text or state than on the
  // screen, nothing is written.
  const HOLD_MS = pollFloorMs < 2000 && hash.has('hold') ? Number(hash.get('hold')) : 5000;
  const waitLabel = (tab) => (tab === 'output' ? LABEL['wait-output'] : LABEL['wait-input']);
  // What an entry writes, and the labels it moves the card by.
  function planOf(e) {
    const opts = { text: e.text, lines: e.lines, notes: e.notes }, wait = waitLabel(e.tab);
    const answered = (to) => ({ remove: [wait, PARKED], add: [to] });
    return {
      bless: () => ({ act: 'bless', opts, from: wait, ov: answered(AFTER[e.tab].bless) }),
      'send-back': () => ({ act: 'send back', opts, from: wait, ov: answered(LABEL['sent-back']) }),
      later: () => ({ act: 'park', opts: {}, from: wait, ov: { remove: [], add: [PARKED] } }),
      drop: () => ({ act: 'backlog', opts: { text: e.text }, from: wait, ov: answered(LABEL['backlog']) }),
      // Ready has no label of its own, so this only takes one away.
      plan: () => ({ act: 'plan', opts: {}, from: LABEL['backlog'], ov: { remove: [LABEL['backlog']], add: [] } }),
      unpark: () => ({ act: 'park', opts: { off: true }, from: wait, ov: { remove: [PARKED], add: [] } }),
    }[e.act]();
  }
  function move(e) {
    overrides.set(e.k, planOf(e).ov);
    if (e.act === 'bless' || e.act === 'send-back') proof.set(e.k, { ok: true, by: me, via: null, updated: null });
  }
  // The acts that write a label and no record.
  const NO_RECORD = ['later', 'unpark', 'plan'];
  let memory = [];
  const earlier = new Set();       // the answers an earlier visit left: no card on screen says why one was not written
  const outbox = OUTBOX.makeOutbox({
    read: () => loadJson(KEY.outbox, memory),
    // An empty list stays stored: with no list there, a tab falls back on its own memory, for a browser that keeps nothing.
    write: (l) => { memory = l; store(KEY.outbox, JSON.stringify(l)); },
    hold: HOLD_MS, now: () => Date.now(), later: (f, ms) => setTimeout(f, ms), send: (e) => sendAnswer(e),
    changed: () => { if (banner.dataset.kind === 'offline') setBanner(offlineText(), 'offline'); renderSoon(); },
  });
  // An answer that is thrown away, with its words, so the person can copy them. It stays until the page is loaded again.
  const CHANGED = 'This card changed somewhere else, your answer was not sent. Reload.';
  const ACT_WORD = { bless: 'Bless', 'send-back': 'Send back', later: 'Later', drop: 'Drop', plan: 'Plan it again', unpark: 'Unpark' };
  function sayLost(e) {
    const lines = Object.keys(Object.assign({}, e.lines, e.notes)).map((id) => id + ': ' + [ACT_WORD[(e.lines || {})[id]], (e.notes || {})[id]].filter(Boolean).join(', '));
    $('#lost').hidden = false;
    $('#lost > ul').append(el('li', {}, el('b', { text: e.title }), ' ' + CHANGED, el('pre', { text: [ACT_WORD[e.act], e.text].concat(lines).filter(Boolean).join('\n') })));
  }
  $('#lost > button').addEventListener('click', () => location.reload());
  // What a write told of the token; the steps of the setup say it.
  function mayWrite(repo, yes) { rs(repo).noWrite = !yes; if (setupOf(repo).wrote !== yes) setSetup(repo, { wrote: yes }); }
  // One answer. Right before it writes, it reads the card: with another state or text than the answer was given on, nothing
  // is written, and no label is ever put back. `sent` on the entry: its record stands, and only labels may be left.
  async function sendAnswer(e) {
    const p = planOf(e), k = e.k, path = repoPath(e.repo) + '/issues/' + e.number;
    if (Date.now() < pausedUntil) return { wait: true };
    // Drawn at once: the view finds the card in the deck again, with its new text beside the old one.
    const back = (note, more) => { overrides.delete(k); proof.delete(k); if (earlier.has(e.id) && note !== CHANGED) setBanner(e.title + ': ' + note, 'error'); render(); return Object.assign({ ok: false, note }, more); };
    try {
      const read = await gh(path, { media: 'application/vnd.github.full+json' });
      const now = read.data, canon = (l) => SEChecks.canon([l.name])[0];
      const st = now.labels.map(canon).filter((l) => STATES.includes(l)), to = p.ov.add.find((l) => STATES.includes(l));
      const here = now.state === 'open' && st.includes(p.from) && st.every((l) => l === p.from || (e.sent && l === to));
      if (!here || (!['unpark', 'plan'].includes(e.act) && sha256(now.body) !== e.sha)) {
        overrides.delete(k);
        merge(e.repo, [now]);
        if (e.sent) return done();
        sayLost(e);
        return back(CHANGED, { gone: !here, fresh: { etag: read.etag, issue: now, repo: e.repo } });
      }
      outbox.note(e, { tried: true });
      const issue = Object.assign({}, now, { labels: now.labels.filter((l) => canon(l) !== to) });
      for (const s of ACTS.steps(ACTS.cardOf(issue), p.act, Object.assign({ role: 'person' }, p.opts)).steps) {
        const record = s.path.endsWith('/comments');
        if (record && e.sent) continue;
        if (!record) outbox.note(e, { sent: true });
        await ACTS.perform([s], async (method, to, body) => (await gh(repoPath(e.repo) + '/' + to, { method, body })).data);
      }
      mayWrite(e.repo, true);
      return done();
    } catch (x) {
      if (x.status === 403 && !rateLimited(x)) mayWrite(e.repo, false);
      // No network, a token that has run out, or a wait that GitHub asks for: the answer stays, and goes out later.
      if (x.status === -1 || x.status === 401 || rateLimited(x)) { handleError(x); return { wait: true }; }
      if (e.sent && !NO_RECORD.includes(e.act)) {
        setBanner(e.title + ': your answer is written, but the label change failed: ' + x.message + '. The page tries again.', 'error');
        return { later: true };
      }
      handleError(x);
      return back('Not written: ' + x.message + '.');
    }
    function done() {
      if (!NO_RECORD.includes(e.act)) lineState.delete(k);
      opened.delete(k);
      return { ok: true };
    }
  }
  function enqueue(e, title) {
    move(e);
    renderSoon();
    return outbox.add(Object.assign({ title }, e));
  }
  function quick(k, act, text, shown) {
    const tab = tabOf(shown);
    const la = act === 'later' || act === 'drop' ? { waits: [] } : lineOpts(k, shown, act);
    if (la.waits.length) return Promise.resolve({ ok: false, note: 'Waits for ' + la.waits.join(', ') + '.' });
    return enqueue({ k, repo: shown._repo, number: shown.number, act, text, lines: la.lines, notes: la.notes, tab, sha: sha256(shown.body) }, shown.title);
  }
  // A dropped card goes back to ready, and a worker designs it again.
  async function planAgain(i) {
    const r = await enqueue({ k: i._key, repo: i._repo, number: i.number, act: 'plan', tab: 'input' }, i.title);
    if (!r.ok && !r.undone) setBanner(i.title + ': ' + r.note, 'error');
  }
  // Undo, for a wrong tap: only while the answer has not left the device.
  const canUndo = (k) => { const e = outbox.find(k); return !!e && !e.tried && e.act !== 'unpark'; };
  function undo(k) {
    if (!outbox.cancel(k)) return false;
    overrides.delete(k);
    proof.delete(k);
    render();
    return true;
  }
  let offlineWhy = '';
  const offlineText = () => { const n = outbox.list().length; return 'No connection to GitHub (' + offlineWhy + ').' + (n ? ' ' + (n === 1 ? 'Your answer waits' : 'Your ' + n + ' answers wait') + ' on this device and will go out when it is back.' : ' You can go on: your answers wait here until it is back.'); };
  // The network is back, or the page comes into sight again: ask at once. Out of sight, the browser may stop the page at
  // any time: what is still in its moment goes out now, and what the person typed is kept.
  window.addEventListener('online', () => { if (document.body.dataset.ready) schedule(0); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { keepTyped(); outbox.pump(true); } else if (timer) schedule(0);
  });
  window.addEventListener('pagehide', () => keepTyped());
  // What the person typed and has not sent: the notes, and the answers to the lines with the text they are for.
  const typed = loadJson(KEY.typed, { notes: [], lines: [] });
  for (const [k, l] of typed.lines) lineState.set(k, Object.assign({ open: new Set(), body: null }, l));
  function keepTyped() {
    const some = (x) => Object.keys(x).length > 0;
    const lines = [...lineState].filter(([, l]) => some(l.ans) || some(l.notes)).map(([k, l]) => [k, { ans: l.ans, notes: l.notes, says: l.says }]);
    const notes = groupsView.notes();
    store(KEY.typed, lines.length || notes.length ? JSON.stringify({ notes, lines }) : null);
  }
  // The full text of a card, in the card's own place: the ticket the other views show.
  async function groupFull(k, box) {
    try {
      if (opened.has(k) && opened.get(k).issue.body !== issues.get(k).body) opened.delete(k);
      const o = await ensureRead(k, box);
      const d = itemEls.get(k);
      if (!o || !d) return;
      if (needsComments(issues.get(k))) await commentTask(issues.get(k), false);
      const cc = ccache.get(k);
      box.textContent = '';
      box.append(SEChecks.isWorkItem(o.issue.body) ? buildWorkItem(k, d, o.issue, cc && cc.comments) : buildTicket(o.issue.body_html, tabOf(o.issue), cc && cc.comments));
    } catch (e) { box.textContent = 'Could not read the card: ' + e.message; handleError(e); }
  }
  // ---------- The front (SPEC R5.m) ----------
  function openBlockers(k) { return ((deps.get(k) || {}).blockers || []).filter((b) => { const x = issues.get(b.key); return x ? x.state === 'open' : b.state === 'open'; }).map((b) => b.key); }
  function frontLine() {
    const f = ORDER.front(swDeck.filter((i) => !labelsOf(i).includes(PARKED)));
    if (!f.front && !allRead()) return '';
    return 'Front: ' + (f.front ? f.front + (f.front === 1 ? ' card' : ' cards') + (f.open ? ', of these ' + f.open + ' open others' : '') : 'no card') + '.' + (f.later ? ' Later: ' + f.later + '.' : '');
  }
  // For what a card behind the front waits; empty for a card of the front.
  function laterText(i) {
    if (!ORDER.behind(i)) return '';
    const by = openBlockers(i._key), n = Math.max(by.length, i.issue_dependencies_summary.blocked_by);
    const x = by.map((k) => issues.get(k)).filter(Boolean)[0];
    const name = x ? x.title + ' (' + planState(x)[1] + ')' : by.length ? deps.get(i._key).blockers.find((b) => b.key === by[0]).title : '';
    return 'Later: it waits for ' + (name ? name + (n > 1 ? ' and ' + (n - 1) + ' more' : '') : n + ' open ' + (n === 1 ? 'card' : 'cards')) + '.';
  }
  const groupsView = groupView({
    front: frontLine, later: laterText,
    $, el, repos, tabOf, waiters: waitersNow, lines: linesOf, replies: repliesEl, said: lastSaid, issues: () => [...issues.values()], canWrite: writeBlock, quick, undo, canUndo, typed: typed.notes, unsent: (k) => { const e = outbox.find(k); return !!e && (Date.now() - e.at > HOLD_MS + 1500 || statusEl.dataset.conn === 'offline'); }, full: groupFull, read: groupRead,
    ready: () => document.body.dataset.ready === '1', nothing,
    deck: () => swDeck.filter((i) => !labelsOf(i).includes(PARKED)),
    parked: () => swDeck.filter((i) => labelsOf(i).includes(PARKED)).length,
    titleOf: (k) => (issues.get(k) || {}).title || titles().get(k),
    log: () => loadJson(KEY.pace, []), setLog: (l) => store(KEY.pace, JSON.stringify(l)),
  });

  // The views: MVP (the one card that matters now), Groups, Queues and Plan.
  function showNeeds() { showView('queues'); $('#needs-list').open = true; $('#needs-list').scrollIntoView(); }
  $('#sw-needs button').addEventListener('click', showNeeds);
  function showView(name) {
    view = name;
    for (const x of $('#tabs').children) x.setAttribute('aria-selected', String(x.dataset.tab === name));
    $('#view-queues').hidden = name !== 'queues';
    $('#swipe').hidden = name !== 'mvp';
    $('#groups').hidden = name !== 'groups';
    $('#plan').hidden = name !== 'plan';
    document.body.dataset.swipe = swipeOn() ? '1' : '';
    if (swipeOn()) { swDrawn = ''; swReadFor = ''; swShown = null; drawSwipe(); }
    groupsView.render();
    renderPlan();
  }
  // The floating answer bar sits under the sticky header, whatever its height.
  const headEl = $('header');
  new ResizeObserver(() => document.documentElement.style.setProperty('--head-h', headEl.offsetHeight + 'px')).observe(headEl);
  showView(START_VIEW);

  // ---------- Dialogs and menu ----------
  const help = $('#help');
  const settings = $('#settings');
  const CHAPTERS = { cache: 'the cache', token: 'first use and the token', browser: 'open it in a normal browser', pages: 'serve it with GitHub Pages', queues: 'the queues and the buttons', problems: 'problems and messages', repos: 'several repositories', agents: 'for agents' };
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
    schedule(0);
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
    schedule(0);
  });
  $('#r-help').addEventListener('click', () => { $('#renew').close(); showHelp('', 'token'); });
  function showSettings() {
    drawTokens();
    $('#s-interval').value = String(Number(load(KEY.interval)) || DEFAULT_POLL_S);
    $('#s-workers').value = String(maxWorkers());
    $('#s-mvps').value = String(mvpCount());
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
    store(KEY.iter, $('#s-iter').value);
    store(KEY.interval, String(Math.max(2, Number($('#s-interval').value) || DEFAULT_POLL_S)));
    store(KEY.workers, String(Math.max(1, Math.floor(Number($('#s-workers').value)) || DEFAULT_WORKERS)));
    { const n = Math.floor(Number($('#s-mvps').value)); store(KEY.mvps, $('#s-mvps').value !== '' && n >= 0 ? String(n) : String(DEFAULT_MVPS)); }
    settings.close();
    if (tokensChanged) { tokensChanged = false; await start(); } else { render(); for (const n of opened.keys()) drawPanel(n); schedule(); }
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
      for (const q of QUEUES) $('.items', qEls[q.id]).textContent = '';
      issues.clear(); itemEls.clear(); opened.clear(); proof.clear(); repoState.clear();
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
    if (!b) return;
    const was = lightView();
    showView(b.dataset.tab);
    // MVP and Groups read the comments of the cards on screen only: Queues and Plan read the rest now, with ETags.
    if (was && !lightView()) fillDetails(false).then(() => { render(); saveSoon(); }, handleError);
  });
  $('#plan-filters').addEventListener('change', () => renderPlan());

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
    setConn('idle');
    if (apiRefused) {
      setConn('error');
      setBanner('The API address in the page link was refused: only GitHub or a local test server is allowed. Nothing was sent.', 'error');
      return;
    }
    if (!tokens().length || !repos().length) {
      const snap = issues.size ? null : await loadSnap();
      if (snap && snap.repos === repos().join('\n')) restore(snap);
      render();
      if (tokens().length) { $('#first').close(); showHelp(); } else { noToken(); showFirst(); }
      return;
    }
    $('#first').close();
    setBanner('');
    if (linkNote()) setBanner(linkNote(), 'error');
    checkSource();
    try {
      // From the cache first, if it fits this page version, these repositories and this token.
      const tag = (await sha256Hex(tokens().join('\n'))).slice(0, 12);
      const snap = await loadSnap();
      if (!fresh && snap && snap.repos === repos().join('\n') && snap.tokenTag === tag) {
        restore(snap);
        // Drawn at once. Until GitHub confirms it, the lights stay grey: that is the only sign of an old state.
        render();
        await revalidate();
        setLive();
        lookAround();
        outbox.pump();
        schedule();
        return;
      }
      partial = false;
      await fullRead();
      render();
      saveSoon();
      setLive();
      lookAround();
      outbox.pump();
    } catch (e) {
      // What has loaded stays on the page, with the error; never an empty page that looks like "nothing to do".
      partial = true;
      render();
      handleError(e);
      if (e.status === 401) return;
    }
    schedule();
  }
  // Answers of an earlier visit that are not out yet: their cards stand where the answers put them.
  for (const e of outbox.list()) { earlier.add(e.id); move(e); }
  start();
}

module.exports = { startCockpit };
