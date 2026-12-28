// A fake of the GitHub REST API: only the calls the cockpit makes.
// It keeps ETags, counts the rate as GitHub does (a 304 costs nothing), and
// answers CORS like api.github.com. It holds no real data and writes nowhere.
'use strict';
const { answer: graphql } = require('./fake-graphql.cjs');
const http = require('http');
const crypto = require('crypto');
const parts = require('../../src/parts.js');

const BASE_TIME = Date.parse('2026-01-01T00:00:00Z');

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// A tiny Markdown renderer, enough for the tests. Headings get GitHub's wrapper.
function renderMarkdown(md) {
  const out = [];
  let para = [];
  let list = null;
  const inline = (t) => escapeHtml(t).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https:[^)\s]+)\)/g, '<a href="$2">$1</a>').replace(/(^|\s)_([^_]+)_(?=\s|$)/g, '$1<em>$2</em>');
  const flush = () => {
    if (para.length) out.push('<p dir="auto">' + inline(para.join(' ')) + '</p>');
    para = [];
    if (list) out.push('<' + list.tag + ' dir="auto">' + list.items.map((i) => '<li>' + inline(i) + '</li>').join('') + '</' + list.tag + '>');
    list = null;
  };
  // GitHub shows no HTML comment, and a rule of three dashes as a line.
  let code = null;
  for (const line of (md || '').replace(/<!--[\s\S]*?-->/g, '').split('\n')) {
    let m;
    // A code fence: GitHub shows its lines, and nothing of what stands behind the opening signs.
    if (line.startsWith('```')) { flush(); if (code) out.push('<div class="highlight"><pre>' + escapeHtml(code.join('\n')) + '</pre></div>'); code = code ? null : []; continue; }
    if (code) { code.push(line); continue; }
    if (/^-{3,}$/.test(line)) { flush(); out.push('<hr>'); continue; }
    if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) {
      flush();
      const n = m[1].length;
      const slug = m[2].toLowerCase().replace(/[^a-z0-9]+/g, '-');
      out.push('<div class="markdown-heading" dir="auto"><h' + n + ' tabindex="-1" class="heading-element" dir="auto">' +
        inline(m[2]) + '</h' + n + '><a id="user-content-' + slug + '" class="anchor" aria-label="Permalink" href="#' + slug +
        '"><svg class="octicon" viewBox="0 0 16 16" width="16" height="16"></svg></a></div>');
    } else if ((m = /^\s*(?:[-*]|(\d+)\.)\s+(.*)$/.exec(line))) {
      if (para.length) { out.push('<p dir="auto">' + inline(para.join(' ')) + '</p>'); para = []; }
      const tag = m[1] ? 'ol' : 'ul';
      if (!list || list.tag !== tag) { if (list) flush(); list = { tag, items: [] }; }
      list.items.push(m[2]);
    } else if (line.trim() === '') {
      flush();
    } else {
      if (list) flush();
      para.push(line.trim());
    }
  }
  flush();
  return out.join('\n');
}

function createFake(opts = {}) {
  const owner = opts.owner || 'acme';
  const repo = opts.repo || 'proj';
  const tokens = opts.tokens || { 'tok-person': 'pat-person' };
  const userType = (login) => (/\[bot\]$/.test(login) ? 'Bot' : 'User');
  const fake = {
    owner, repo, tokens,
    tick: 0,
    base: BASE_TIME,     // the time of its first tick; a test about the last hour sets one near now
    rateUsed: 0,
    repos: new Map(),    // 'owner/name' -> Map(number -> issue)
    lacks: {}, // what the setup of a repository lacks: { 'owner/name': { files, labels: [names], rules, hidden } }
    forbidden: new Set(), // repositories that answer 403
    log: [],             // every request: {method, path, query, inm, status, auth}
    failNext: null,      // {status, headers, body} for the next non-OPTIONS request
    appMarkOnWrite: null, // e.g. {slug: 'claude'}: comments written get this mark
    nextCommentId: 1,
    actions: {},         // by repository: { workflows: [{ id, name, file, state }], runs: { id: [{ conclusion, at, branch, says: [messages] }] }, refused, mute: the annotations are refused to a token }
    files: new Map(),    // 'owner/name@ref:path' -> text, for the contents API (ref '' is the default branch)
  };
  const home = owner + '/' + repo;
  fake.issuesOf = (r) => { if (!fake.repos.has(r)) fake.repos.set(r, new Map()); return fake.repos.get(r); };
  fake.issues = fake.issuesOf(home);
  fake.now = () => new Date(fake.base + fake.tick * 1000).toISOString();
  fake.touch = (iss) => { fake.tick += 1; iss.updated_at = fake.now(); };
  fake.add = (spec) => {
    fake.tick += 1;
    const iss = Object.assign({
      title: 'Package ' + spec.number, state: 'open', labels: ['se:package', 'se:iter-2'], body: '',
      body_html: null, assignee: null, blocked_by: 0, comments: [], updated_at: fake.now(),
    }, spec);
    iss.labels = iss.labels.slice();
    iss.comments = (iss.comments || []).map((c) => fake.mkComment(c));
    iss.repo = spec.repo || home;
    fake.issuesOf(iss.repo).set(iss.number, iss);
    return iss;
  };
  fake.mkComment = (c) => {
    fake.tick += 1;
    const o = Object.assign({ id: fake.nextCommentId++, user: { login: 'pat-person', type: 'User' }, body: '', author_association: 'OWNER', performed_via_github_app: null, created_at: fake.now() }, c);
    return Object.assign({ updated_at: o.created_at }, o);
  };
  // Holds every request from now on; answers the function that lets them go. A test checks what the page shows
  // before GitHub answers this way, without timing it.
  fake.hold = () => { let go; fake.held = new Promise((r) => { go = r; }); return () => { fake.held = null; go(); }; };
  fake.change = (n, fn, r) => {
    const iss = fake.issuesOf(r || home).get(n);
    const before = iss.labels.slice();
    fn(iss); fake.touch(iss);
    iss.events = iss.events || [];
    for (const l of iss.labels) if (!before.includes(l)) iss.events.push({ event: 'labeled', label: l, at: fake.now() });
    for (const l of before) if (!iss.labels.includes(l)) iss.events.push({ event: 'unlabeled', label: l, at: fake.now() });
  };
  fake.requests = (pred) => fake.log.filter(pred);

  // Dependencies: spec.blockedBy = [{repo, number}] (or numbers in the same repository); else the plain count.
  const blockersOf = (iss) => (iss.blockedBy || []).map((b) => (typeof b === 'number' ? { repo: iss.repo, number: b } : b))
    .map((b) => fake.issuesOf(b.repo).get(b.number)).filter(Boolean);
  const blockedOn = (iss) => [...fake.repos.values()].flatMap((r) => [...r.values()]).filter((x) => blockersOf(x).includes(iss));
  function depSummary(iss) {
    const s = depCount(iss), on = blockedOn(iss);
    return Object.assign(s, { blocking: on.filter((b) => b.state === 'open').length, total_blocking: on.length });
  }
  function depCount(iss) {
    if (!iss.blockedBy) return { blocked_by: iss.blocked_by, total_blocked_by: iss.blocked_by, blocking: 0, total_blocking: 0 };
    const all = blockersOf(iss);
    return { blocked_by: all.filter((b) => b.state === 'open').length, total_blocked_by: all.length, blocking: 0, total_blocking: 0 };
  }
  function issueJson(iss, html) {
    const o = {
      id: iss.number * 1000, number: iss.number, title: iss.title, state: iss.state,
      labels: iss.labels.map((name, i) => ({ id: i + 1, name })),
      body: iss.body,
      html_url: 'https://github.com/' + iss.repo + '/issues/' + iss.number,
      created_at: iss.created_at || iss.updated_at, closed_at: iss.closed_at || null, state_reason: iss.state_reason || null,
      updated_at: iss.updated_at, user: { login: 'se-bot' }, author_association: iss.author_association || 'OWNER',
      assignee: iss.assignee ? { login: iss.assignee } : null,
      assignees: iss.assignee ? [{ login: iss.assignee }] : [],
      comments: iss.comments.length,
      repository_url: 'http://127.0.0.1/repos/' + iss.repo,
      issue_dependencies_summary: depSummary(iss),
    };
    if (html) o.body_html = iss.body_html != null ? iss.body_html : renderMarkdown(iss.body);
    return o;
  }

  const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Expose-Headers': 'ETag, Link, Location, Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Used, X-RateLimit-Resource, X-RateLimit-Reset, X-Poll-Interval, X-GitHub-Media-Type',
  };

  function send(res, rec, status, body, extra = {}) {
    if (rec.fails) { status = rec.fails.status; body = rec.fails.body; }
    rec.status = status;
    const h = Object.assign({}, CORS, {
      'X-RateLimit-Limit': '5000', 'X-RateLimit-Used': String(fake.rateUsed),
      'X-RateLimit-Remaining': String(5000 - fake.rateUsed), 'X-RateLimit-Reset': '1999999999',
    }, extra);
    if (body === undefined) { res.writeHead(status, h); res.end(); return; }
    h['Content-Type'] = 'application/json; charset=utf-8';
    res.writeHead(status, h);
    res.end(JSON.stringify(body));
  }

  // A GET answer with an ETag; a match gives 304 and costs nothing.
  function sendGet(req, res, rec, body, extra = {}) {
    const text = JSON.stringify(body);
    const tag = crypto.createHash('sha1').update(text).digest('hex');
    const inm = (req.headers['if-none-match'] || '').replace(/^W\//, '');
    if (inm && inm === '"' + tag + '"') return send(res, rec, 304, undefined, { ETag: '"' + tag + '"', 'Cache-Control': 'private, max-age=60, s-maxage=60' });
    fake.rateUsed += 1;
    return send(res, rec, 200, body, Object.assign({ ETag: 'W/"' + tag + '"', 'Cache-Control': 'private, max-age=60, s-maxage=60' }, extra));
  }

  // A raw file answer (Accept: application/vnd.github.raw+json), with an ETag like any GET.
  function sendRaw(req, res, rec, text) {
    const tag = crypto.createHash('sha1').update(text).digest('hex');
    const inm = (req.headers['if-none-match'] || '').replace(/^W\//, '');
    if (inm && inm === '"' + tag + '"') return send(res, rec, 304, undefined, { ETag: '"' + tag + '"' });
    fake.rateUsed += 1;
    rec.status = 200;
    res.writeHead(200, Object.assign({}, CORS, { ETag: 'W/"' + tag + '"', 'Content-Type': 'application/vnd.github.raw+json; charset=utf-8' }));
    res.end(text);
  }

  function readBody(req) {
    return new Promise((resolve) => {
      let d = '';
      req.on('data', (c) => { d += c; });
      req.on('end', () => { try { resolve(d ? JSON.parse(d) : {}); } catch (e) { resolve(null); } });
    });
  }

  async function handle(req, res) {
    const u = new URL(req.url, 'http://x');
    const rec = { t: Date.now(), method: req.method, path: u.pathname, query: Object.fromEntries(u.searchParams), inm: req.headers['if-none-match'] || null, auth: req.headers.authorization || null, cache: req.headers['cache-control'] || null };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, Object.assign({}, CORS, {
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, If-Match, If-Modified-Since, If-None-Match, If-Unmodified-Since, Accept-Encoding, X-GitHub-OTP, X-Requested-With, User-Agent, X-GitHub-Api-Version',
        'Access-Control-Max-Age': '86400',
      }));
      return res.end();
    }
    fake.log.push(rec);
    if (fake.delayMs) await new Promise((r) => setTimeout(r, fake.delayMs));
    // A hold (fake.hold()): every request waits until the test lets them go.
    if (fake.held) await fake.held;
    // Per request: a delay (ms, or a promise the test resolves to let the answer go) and a failure ({status, body,
    // headers}), both chosen by the test from the request. `after`: GitHub does what was asked, and its answer is the failure.
    const d = fake.delayFn && fake.delayFn(rec);
    if (d && typeof d.then === 'function') await d;
    else if (d) await new Promise((r) => setTimeout(r, d));
    const fl = fake.failFn && fake.failFn(rec);
    if (fl && fl.after) rec.fails = fl;
    else if (fl) return send(res, rec, fl.status, fl.body || { message: 'fail' }, fl.headers || {});
    if (fake.failWrite && req.method !== 'GET') {
      const f = fake.failWrite; fake.failWrite = null;
      return send(res, rec, f.status, f.body || { message: 'write failed' }, f.headers || {});
    }
    if (fake.failNext) {
      const f = fake.failNext; fake.failNext = null;
      return send(res, rec, f.status, f.body || { message: 'fail' }, f.headers || {});
    }
    // A public repository's files are read without a token, as on GitHub (fake.publicFiles).
    const pub = /^\/repos\/([^/]+)\/([^/]+)\/contents\/(.+)$/.exec(u.pathname);
    if (pub && req.method === 'GET' && !rec.auth && fake.publicFiles) {
      const k = pub[1] + '/' + pub[2] + '@' + (u.searchParams.get('ref') || '') + ':' + decodeURIComponent(pub[3]);
      if (!fake.files.has(k)) return send(res, rec, 404, { message: 'Not Found' });
      return sendRaw(req, res, rec, fake.files.get(k));
    }
    const tok = (rec.auth || '').replace(/^(Bearer|token)\s+/i, '');
    const login = tokens[tok];
    // A public repository (fake.open) answers a question without a token, too.
    if (!login && !(fake.open && !rec.auth && req.method === 'GET')) return send(res, rec, 401, { message: 'Bad credentials' });
    // A token that covers some repositories only (fake.tokenRepos: { token: [owner/name] }): another one answers as
    // GitHub does for a fine-grained token, 404, or fake.tokenRefusal (such as 403).
    const inRepo = /^\/repos\/([^/]+\/[^/]+)/.exec(u.pathname);
    if (inRepo && fake.tokenRepos && fake.tokenRepos[tok] && !fake.tokenRepos[tok].includes(inRepo[1])) {
      return send(res, rec, fake.tokenRefusal || 404, { message: fake.tokenRefusal === 403 ? 'Resource not accessible by personal access token' : 'Not Found' });
    }
    const accept = req.headers.accept || '';
    const html = /full\+json|html\+json/.test(accept);

    if (req.method === 'GET' && u.pathname === '/user') return sendGet(req, res, rec, { login, type: userType(login) });

    // The runs of GitHub Actions (fake.runs, newest first, each with its jobs), by a workflow, a branch and since a time.
    const run = /^\/repos\/([^/]+\/[^/]+)\/actions\/(?:workflows\/(\d+)\/)?runs(?:\/(\d+)\/jobs)?$/.exec(u.pathname);
    if (run && fake.runs && req.method === 'GET') {
      const all = fake.runs, q = u.searchParams;
      if (run[3]) return sendGet(req, res, rec, { jobs: (all.find((r) => r.id === Number(run[3])) || { jobs: [] }).jobs });
      if (run[2] && !all.some((r) => r.workflow_id === Number(run[2]))) return send(res, rec, 404, { message: 'Not Found' });
      const since = (q.get('created') || '').replace(/^>=/, '');
      const some = all.filter((r) => (!run[2] || r.workflow_id === Number(run[2])) && q.get('branch') === ((fake.graph || {}).main || 'main') && r.event === q.get('event') && r.status === q.get('status') && r.created_at >= since);
      return sendGet(req, res, rec, { total_count: some.length, workflow_runs: some.slice(0, Number(q.get('per_page'))).map(({ jobs, ...r }) => r) });
    }
    // The workflows and their runs, newest first (SPEC R5.q).
    const ac = /^\/repos\/([^/]+\/[^/]+)\/(actions|check-runs)\/(.+)$/.exec(u.pathname);
    if (ac && fake.repos.has(ac[1])) {
      const { workflows = [], runs = {}, refused, mute } = fake.actions[ac[1]] || {}, at = 'https://github.com/' + ac[1];
      if (refused) return send(res, rec, 403, { message: 'Resource not accessible by personal access token' });
      const all = workflows.flatMap((w) => (runs[w.id] || []).map((r, i) => ({ id: w.id * 100 + i, workflow_id: w.id, status: 'completed', conclusion: r.conclusion, created_at: r.at, head_branch: r.branch || 'main', html_url: at + '/actions/runs/' + (w.id * 100 + i), says: r.says || [] })));
      const list = (l) => { const s = u.searchParams.get('status'), b = u.searchParams.get('branch'), n = Number(u.searchParams.get('per_page')); return { workflow_runs: l.filter((r) => (!b || r.head_branch === b) && (s === 'completed' || r.conclusion === s)).slice(0, n) }; };
      if (ac[3] === 'workflows') return sendGet(req, res, rec, { workflows: workflows.map((w) => ({ id: w.id, name: w.name, path: w.path || '.github/workflows/' + w.file, state: w.state || 'active', html_url: at + '/actions/workflows/' + w.file })) });
      if (ac[3] === 'runs') return sendGet(req, res, rec, list(all));
      const [, id, what] = /(\d+)\/(\w+)$/.exec(ac[3]);
      if (what === 'runs') return sendGet(req, res, rec, list(all.filter((r) => r.workflow_id === Number(id))));
      const run = all.find((r) => r.id === Number(id));
      if (what === 'jobs') return sendGet(req, res, rec, { jobs: [{ id: run.id, conclusion: run.conclusion }] });
      if (mute && (mute === 'all' || req.headers.authorization)) return send(res, rec, 403, { message: 'Resource not accessible by personal access token' });
      return sendGet(req, res, rec, run.says.map((message) => ({ annotation_level: 'failure', message })));
    }

    // The setup of a repository (SPEC R5.r): complete, unless the test takes something away (fake.lacks, by repository).
    const su = /^\/repos\/([^/]+\/[^/]+)(?:\/(labels|contents\/\.github\/workflows|contents\/\.flow|rules\/branches\/main))?$/.exec(u.pathname);
    if (su && !fake.forbidden.has(su[1]) && (fake.repos.has(su[1]) || fake.lacks[su[1]])) {
      const what = su[2] || '', no = fake.lacks[su[1]] || {};
      if (req.method === 'POST' && what === 'labels') { const b = await readBody(req); no.labels = (no.labels || []).filter((l) => l !== b.name); return send(res, rec, 201, b); }
      if (what === '') return sendGet(req, res, rec, { full_name: su[1], size: fake.git && fake.git.disk, private: !!no.hidden, has_issues: true, default_branch: 'main' });
      if (what === 'labels') return sendGet(req, res, rec, parts.labelsOf().filter((l) => !(no.labels || []).includes(l.name)));
      if (what === 'rules/branches/main') return sendGet(req, res, rec, no.rules ? [] : [{ type: 'pull_request' }, { type: 'required_status_checks' }]);
      if (no.files) return send(res, rec, 404, { message: 'Not Found' });
      return sendGet(req, res, rec, what === 'contents/.flow' ? [{ name: 'flow.html' }] : Object.values(parts.WORKFLOWS).map((w) => ({ name: w.file })).concat(((fake.actions[su[1]] || {}).workflows || []).filter((w) => !w.gone && w.file).map((w) => ({ name: w.file }))));
    }
    const cm = /^\/repos\/([^/]+)\/([^/]+)\/contents\/(.+)$/.exec(u.pathname);
    if (cm && req.method === 'GET') {
      fake.contentReads = (fake.contentReads || 0) + 1;
      const k = cm[1] + '/' + cm[2] + '@' + (u.searchParams.get('ref') || '') + ':' + decodeURIComponent(cm[3]);
      if (!fake.files.has(k)) return send(res, rec, 404, { message: 'Not Found' });
      return sendRaw(req, res, rec, fake.files.get(k));
    }
    // The repository's comments, newest first with sort=created&direction=desc; since filters by update time.
    const rc = /^\/repos\/([^/]+)\/([^/]+)\/issues\/comments$/.exec(u.pathname);
    if (rc && req.method === 'GET') {
      const rk = rc[1] + '/' + rc[2];
      if (!fake.repos.has(rk)) return send(res, rec, 404, { message: 'Not Found' });
      fake.repoCommentReads = (fake.repoCommentReads || 0) + 1;
      const since = u.searchParams.get('since');
      let all = [];
      for (const i of fake.repos.get(rk).values()) for (const c of i.comments) all.push(Object.assign({ issue_url: 'http://127.0.0.1/repos/' + rk + '/issues/' + i.number }, c));
      all = all.filter((c) => !since || (c.updated_at || c.created_at) >= since).sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id - b.id));
      if (u.searchParams.get('direction') === 'desc') all.reverse();
      const per = Math.min(Number(u.searchParams.get('per_page') || 30), 100);
      const page = Number(u.searchParams.get('page') || 1);
      const last = Math.max(1, Math.ceil(all.length / per));
      const extra = {};
      if (page < last) { const c = new URL(u.toString()); c.searchParams.set('page', String(page + 1)); extra.Link = '<http://127.0.0.1' + c.pathname + c.search + '>; rel="next"'; }
      return sendGet(req, res, rec, all.slice((page - 1) * per, page * per), extra);
    }
    // Git (fake.git, as fake-graphql.cjs has it), and how GraphQL answers (fake.graph).
    if (u.pathname === '/graphql' && fake.git) {
      const { query } = await readBody(req);
      Object.assign(rec, { query: { graphql: query }, write: false });
      const said = (fake.graph || {}).says && await fake.graph.says(rec); // a promise holds the answer, now that the question is known
      return send(res, rec, 200, said || graphql(query, fake.git, fake.graph, [...fake.repos.get(JSON.parse(`[${/owner:("[^"]*"),name:("[^"]*")/.exec(query).slice(1)}]`).join('/')).values()].map((i) => ({ ...i, created_at: i.created_at || i.updated_at }))));
    }
    // The whole list of the files of a commit.
    const whole = /^\/repos\/[^/]+\/[^/]+\/git\/trees\/(\w+)$/.exec(u.pathname);
    if (whole && fake.git && u.searchParams.get('recursive') === '1') {
      const under = (oid, at) => fake.git.folder(oid).flatMap((x) => (x.text == null ? [{ path: at + x.name, type: 'tree', sha: x.oid }, ...under(x.oid, at + x.name + '/')] : [{ path: at + x.name, type: 'blob', sha: x.oid, size: x.text.length }]));
      const c = fake.git.commits.find((x) => x.sha === whole[1]) || fake.git.commits[0];
      return sendGet(req, res, rec, { sha: whole[1], truncated: !!fake.cut, tree: under(c.top, '') });
    }
    const inGit = /^\/repos\/[^/]+\/[^/]+\/git\/blobs\/(\w+)$/.exec(u.pathname);
    if (inGit && req.method === 'GET' && fake.git) return sendRaw(req, res, rec, fake.git.text(inGit[1]).toString('utf8'));
    // A shared branch of provisional work: fake.shared = { name, commits: [{ sha, message, parents }] }, the newest first, in the first repository.
    const ref = /\/git\/ref\/heads\/(.+)$/.exec(u.pathname), line = /\/commits$/.test(u.pathname) && u.searchParams.get('sha');
    if (ref || line) {
      const s = fake.shared, from = s && line ? s.commits.findIndex((c) => c.sha === line) : 0;
      if (!s || from < 0 || !u.pathname.startsWith('/repos/' + home + '/') || (ref && decodeURIComponent(ref[1]) !== s.name)) return send(res, rec, 404, { message: 'Not Found' });
      return sendGet(req, res, rec, ref ? { object: { sha: s.commits[0].sha } } : s.commits.slice(from, from + Number(u.searchParams.get('per_page'))).map((c) => ({ sha: c.sha, commit: { message: c.message }, parents: c.parents.map((sha) => ({ sha })) })));
    }
    const m = /^\/repos\/([^/]+)\/([^/]+)\/issues(?:\/(\d+)(?:\/(comments|labels|events|dependencies)(?:\/([^/]+))?)?)?$/.exec(u.pathname);
    if (!m) return send(res, rec, 404, { message: 'Not Found' });
    // GitHub's names are case-blind (fake.caseBlind); its answers have its own case.
    const rkey = fake.caseBlind ? (m[1] + '/' + m[2]).toLowerCase() : m[1] + '/' + m[2];
    if (fake.forbidden.has(rkey)) return send(res, rec, 403, { message: 'Resource not accessible by personal access token' });
    if (!fake.repos.has(rkey)) return send(res, rec, 404, { message: 'Not Found' });
    const store = fake.repos.get(rkey);
    const n = m[3] ? Number(m[3]) : null;
    const iss = n != null ? store.get(n) : null;
    if (n != null && !iss) return send(res, rec, 404, { message: 'Not Found' });

    if (n == null && req.method === 'POST') {
      const b = await readBody(req), made = Math.max(0, ...store.keys()) + 1;
      return send(res, rec, 201, issueJson(fake.add({ number: made, title: b.title, body: b.body, labels: b.labels || [], repo: rkey }), html));
    }
    if (n == null && req.method === 'GET') {
      const q = u.searchParams;
      const want = (q.get('labels') || '').split(',').filter(Boolean);
      const state = q.get('state') || 'open';
      const since = q.get('since');
      const sort = q.get('sort') || 'created';
      const dir = q.get('direction') || 'desc';
      const per = Math.min(Number(q.get('per_page') || 30), 100);
      const page = Number(q.get('page') || 1);
      let list = [...store.values()].filter((i) =>
        want.every((l) => i.labels.includes(l)) && (state === 'all' || i.state === state) && (!since || i.updated_at >= since));
      const key = sort === 'updated' ? (i) => i.updated_at + String(i.number).padStart(8, '0') : (i) => String(i.number).padStart(8, '0');
      list.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
      if (dir === 'desc') list.reverse();
      const last = Math.max(1, Math.ceil(list.length / per));
      const slice = list.slice((page - 1) * per, page * per).map((i) => issueJson(i, html));
      const extra = {};
      if (page < last) {
        const mk = (p) => { const c = new URL(u.toString()); c.searchParams.set('page', String(p)); return '<http://127.0.0.1' + c.pathname + c.search + '>'; };
        extra.Link = mk(page + 1) + '; rel="next", ' + mk(last) + '; rel="last"';
      }
      const r = sendGet(req, res, rec, slice, extra);
      // fake.onList(request, issues): what a list sent over the network; a 304 sends nothing.
      if (fake.onList && rec.status === 200) fake.onList(rec, slice);
      return r;
    }
    if (m[4] == null && req.method === 'GET') return sendGet(req, res, rec, issueJson(iss, html));
    if (m[4] == null && n != null && req.method === 'PATCH') {
      const b = await readBody(req);
      if (!b || typeof b.body !== 'string') return send(res, rec, 422, { message: 'Validation Failed' });
      fake.rateUsed += 1;
      iss.body = b.body;
      fake.touch(iss);
      return send(res, rec, 200, issueJson(iss, html));
    }
    if (m[4] === 'comments' && req.method === 'GET') {
      const per = Math.min(Number(u.searchParams.get('per_page') || 30), 100);
      const page = Number(u.searchParams.get('page') || 1);
      const all = iss.comments;
      const last = Math.max(1, Math.ceil(all.length / per));
      const extra = {};
      if (page < last) extra.Link = '<http://127.0.0.1' + u.pathname + '?per_page=' + per + '&page=' + (page + 1) + '>; rel="next", <http://127.0.0.1' + u.pathname + '?per_page=' + per + '&page=' + last + '>; rel="last"';
      const rows = all.slice((page - 1) * per, page * per).map((c) => (html ? Object.assign({ body_html: renderMarkdown(c.body) }, c) : c));
      return sendGet(req, res, rec, rows, extra);
    }
    if (m[4] === 'dependencies' && m[5] === 'blocked_by' && req.method === 'GET') {
      fake.depReads = (fake.depReads || 0) + 1;
      return sendGet(req, res, rec, blockersOf(iss).map((b) => issueJson(b, false)));
    }
    if (m[4] === 'dependencies' && m[5] === 'blocking' && req.method === 'GET') {
      fake.blockingReads = (fake.blockingReads || 0) + 1;
      return sendGet(req, res, rec, blockedOn(iss).map((b) => issueJson(b, false)));
    }
    if (m[4] === 'events' && req.method === 'GET') {
      fake.eventReads = (fake.eventReads || 0) + 1;
      return sendGet(req, res, rec, (iss.events || []).map((e, k) => ({ id: k + 1, event: e.event, label: e.label ? { name: e.label } : undefined, created_at: e.at })));
    }
    if (m[4] === 'comments' && req.method === 'POST') {
      const b = await readBody(req);
      if (!b || typeof b.body !== 'string') return send(res, rec, 422, { message: 'Validation Failed' });
      fake.rateUsed += 1;
      const c = fake.mkComment({ user: { login, type: userType(login) }, body: b.body, performed_via_github_app: fake.appMarkOnWrite });
      iss.comments.push(c);
      fake.touch(iss);
      return send(res, rec, 201, c);
    }
    if (m[4] === 'labels' && req.method === 'POST') {
      const b = await readBody(req);
      if (!b || !Array.isArray(b.labels)) return send(res, rec, 422, { message: 'Validation Failed' });
      fake.rateUsed += 1;
      for (const l of b.labels) if (!iss.labels.includes(l)) iss.labels.push(l);
      fake.touch(iss);
      return send(res, rec, 200, iss.labels.map((name) => ({ name })));
    }
    if (m[4] === 'labels' && req.method === 'DELETE' && m[5]) {
      const name = decodeURIComponent(m[5]);
      fake.rateUsed += 1;
      if (!iss.labels.includes(name)) return send(res, rec, 404, { message: 'Label does not exist' });
      iss.labels = iss.labels.filter((l) => l !== name);
      fake.touch(iss);
      return send(res, rec, 200, iss.labels.map((x) => ({ name: x })));
    }
    return send(res, rec, 404, { message: 'Not Found' });
  }

  fake.server = http.createServer((req, res) => { handle(req, res).catch((e) => { res.writeHead(500); res.end(String(e)); }); });
  fake.start = () => new Promise((resolve) => fake.server.listen(0, '127.0.0.1', () => {
    fake.url = 'http://127.0.0.1:' + fake.server.address().port;
    resolve(fake);
  }));
  fake.stop = () => new Promise((resolve) => { fake.server.closeAllConnections && fake.server.closeAllConnections(); fake.server.close(() => resolve()); });
  return fake;
}

module.exports = { createFake, renderMarkdown };
