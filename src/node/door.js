// The one door to GitHub and to the Claude API (node only). Every call of the tool goes through `send`: one time
// limit (https.js), one retry, and one word for whose fault a failure is. An error of the door carries
//   fault    'platform' where nothing the card holds caused it: a lost connection, a time out, a refused sign-in, a
//            rate limit, a 5xx. Not set where the answer judges what was sent (400, 409, 413, 422).
//   passing  true where the same call may work later
//   status   the HTTP status, where there was an answer; location: where a 3xx points
// A caller that sees fault 'platform' neither moves the card forward nor marks it.
'use strict';
const https = require('./https.js');
const { stale } = require('./cache.js');
const calls = require('./calls.js');
const privates = require('../private.js');

// The version of GitHub's REST API every call names (src/node/platform.js watches its end).
const GITHUB_VERSION = '2022-11-28';
const TRIES = 4;
const BACKOFF_S = [5, 20, 60];
const JUDGED = [400, 409, 413, 422];
const LOST = /ECONNRESET|ECONNREFUSED|ECONNABORTED|ETIMEDOUT|EPIPE|EAI_AGAIN|ENOTFOUND|ENETUNREACH|EHOSTUNREACH|socket hang up|fetch failed|aborted|before secure TLS/i;
// The connection never came about, so nothing was sent.
const UNSENT = /ECONNREFUSED|EAI_AGAIN|ENOTFOUND|ENETUNREACH|EHOSTUNREACH/i;

const nap = (s) => new Promise((r) => setTimeout(r, s * 1000));
// The longest wait for a rate limit: a job on GitHub Actions waits out the hour, with a minute for clocks that differ; a
// person at a terminal does not.
const patience = () => (process.env.GITHUB_ACTIONS === 'true' ? 3660 : 60);

// A spend cap of the Claude API answers 429 too, and no wait of a job opens it.
const CAPPED = /enforced_spend_limit_reached/;
// A rate limit: { s, known }, the seconds until it opens again and whether the answer names them; null where the answer
// is no rate limit.
function limited(r, text) {
  if ((r.status !== 403 && r.status !== 429) || CAPPED.test(text)) return null;
  const get = (n) => (r.headers && r.headers.get ? r.headers.get(n) : null);
  const s = get('retry-after') ? Number(get('retry-after'))
    : get('x-ratelimit-remaining') === '0' && get('x-ratelimit-reset') ? Math.max(0, Number(get('x-ratelimit-reset')) - Math.floor(Date.now() / 1000)) + 1 : NaN;
  if (s >= 0) return { s, known: true };
  return r.status === 429 || /rate limit/i.test(text) ? { s: BACKOFF_S[2], known: false } : null;
}

function lost(who, x) {
  const said = `${x.code || ''} ${x.message || ''}`;
  const passing = x.status ? x.status >= 500 : LOST.test(said);
  const e = new Error(`${who} gave no answer (${x.message || x.code}); expected one; remedy: ${passing ? 'run it again later' : 'fix what the cause names'}`);
  return Object.assign(e, { fault: 'platform', passing, unsent: !!x.unsent || UNSENT.test(said) });
}

function refused(who, r, text) {
  let why = text;
  try { const j = JSON.parse(text); why = typeof j.message === 'string' ? j.message : text; } catch (e) { /* plain text */ }
  const limit = limited(r, text);
  const opens = limit && limit.s;
  const passing = opens != null || r.status === 408 || r.status >= 500;
  const remedy = limit ? `run it again ${limit.known ? 'then' : 'later'}` : CAPPED.test(text) ? 'raise the spend limit, or wait for the day the answer names' : passing ? 'run it again later'
    : JUDGED.includes(r.status) ? 'fix what the answer names' : 'check the token\'s rights and the name or number';
  const cause = !limit ? 'answers' : limit.known ? `is over the rate limit until ${new Date(Math.ceil((Date.now() + limit.s * 1000) / 60000) * 60000).toISOString().slice(11, 16)} UTC, ${Math.ceil(limit.s / 60)} min from now, and answers`
    : 'is over the rate limit, does not say until when, and answers';
  const e = new Error(`${who} ${cause} ${r.status}: ${String(why).slice(0, 300)}; expected 200; remedy: ${remedy}`);
  return Object.assign(e, { status: r.status, passing, opens, location: r.headers && r.headers.get ? r.headers.get('location') : null, ...(JUDGED.includes(r.status) ? {} : { fault: 'platform' }) });
}

// Until when the calls of this process have their answer, in ms; the caller of a tool hears nothing later (round.js). A wait that goes
// past it is not begun, and a call gets no more time than is left.
let until = Infinity;
async function within(s, work) {
  until = Date.now() + s * 1000;
  try { return await work(); } finally { until = Infinity; }
}
const leftS = () => Math.max(1, Math.ceil((until - Date.now()) / 1000));

// Runs `call` until it answers, trying a passing fault again. `once`: the call makes something, so it goes again only
// where nothing was sent, or where the answer says that it was not taken (429, 503, 529).
async function again(call, { once = false, wait = nap, say = (t) => console.error(t) } = {}) {
  for (let i = 0; ; i += 1) {
    try {
      return await call();
    } catch (e) {
      const may = !once || e.unsent || e.opens != null || [503, 529].includes(e.status);
      const s = Math.max(BACKOFF_S[i] || 0, e.opens || 0);
      if (i + 1 >= TRIES || !e.passing || !may || s > patience() || Date.now() + s * 1000 > until) throw e;
      say(`${e.message.split(';')[0]}; again in ${s} s`);
      await wait(s);
    }
  }
}

// One request: the answer, or an error of the door.
async function ask(who, url, init, fetchImpl) {
  let r;
  let text;
  try {
    r = await fetchImpl(url, until === Infinity ? init : { ...init, limitS: Math.min(init.limitS || Infinity, leftS()) });
    text = await r.text();
  } catch (x) {
    throw lost(who, x);
  }
  if (!r.ok && r.status !== 304) throw refused(who, r, text);
  return { status: r.status, headers: r.headers, text };
}

// One call: { status, headers, text } of an answer that is no refusal (2xx, 304), else an error of the door. `who` names
// the call in the error. A POST makes something, unless the caller says `once: false`. `made()` looks whether a try whose
// answer was lost made it all the same, and gives that answer, or nothing: then the call may go again.
function send(who, url, init = {}, { fetchImpl = https.fetch, once = init.method === 'POST', made = null, wait, say } = {}) {
  let unsure = false;
  return again(async () => {
    const there = unsure && (await made());
    if (there) return there;
    try {
      return await ask(who, url, init, fetchImpl);
    } catch (e) {
      unsure = !!made && !e.unsent && e.opens == null;
      throw e;
    }
  }, { once: once && !made, wait, say });
}

// The last look for private data (SPEC R4.a), at each text that a write puts on GitHub. A comment of the tool may quote an error or
// a path, and a run has nobody to ask: it goes out with a … in its place. The text of an issue is the work of somebody, so a line
// that holds some and does not stand there already is refused. What a merge or a commit says comes from the card and from Git: both
// are on GitHub.
const ISSUE = /\/issues(?:\/\d+)?$/;
async function outgoing(method, path, body, get) {
  const texts = ['title', 'body', 'description'].filter((k) => body && typeof body[k] === 'string' && privates.privateIn(body[k]).length);
  if (!texts.length) return body;
  if (!ISSUE.test(path)) return { ...body, ...Object.fromEntries(texts.map((k) => [k, privates.clean(body[k])])) };
  const was = method === 'PATCH' ? await get() : {};
  const found = texts.flatMap((k) => privates.gaps(body[k], was[k]).map((g) => `${k}: ${g}`));
  if (found.length) throw new Error(`the text of the issue holds private data, so nothing was written; expected one that everybody may read: ${found.join('; ')}`);
  return body;
}

// GitHub's REST API: api(method, path, body) -> the parsed answer; `path` has no leading slash. `token` is the text, or
// a function that gives it. `cache` (get, set) makes each GET conditional; `keep` { mark, holds? }: a saved answer with the same
// mark, for which holds(answer) is true, is given with no request. Where `cache.fresh` is true, the mark
// alone decides, and a saved answer of a call without `keep` is given too; where `cache.spared` is true, each saved answer is. `api.saved(path, keep)` gives such an answer or null, and never asks; `api.save(path, data, mark)`
// keeps what other answers told. `api.stats` counts the requests, the ones answered from the saved copy (304), and the time.
// A label is safe to repeat: it is there once. A Git commit no branch names yet is safe too. A comment is not: readers
// count them (a send back, a release), so a lost one is looked for first, among those of the last minutes.
// Each write marks the saved copies of this machine as old (`stale` of cache.js, in the folder that `env` names): before it, as
// the process may end in the middle, and after it, as a read may have begun in the middle.
const REPEATS = /\/issues\/\d+\/labels$|\/git\/commits$/;
const COMMENT = /\/issues\/\d+\/comments$/;
const LOOK_BACK_MS = 300000;
function github({ token, root = 'https://api.github.com', cache = null, fetchImpl = https.fetch, wait, say, env }) {
  const stats = { requests: 0, notModified: 0, ms: 0 };
  // The last lock (SPEC R10.f): whatever command forgot to ask, nothing goes out from a project with no connection.
  const mayAsk = () => { const { here, needs } = require('./local/here.js'); if (fetchImpl === https.fetch && here()) throw needs('this'); };
  const counted = async (u, i) => {
    stats.requests += 1;
    let r = null;
    try { r = await fetchImpl(u, i); return r; } finally { calls.count({ conditional: !!i.headers['If-None-Match'], unchanged: !!r && r.status === 304 }, r && r.headers && r.headers.get && ((h) => r.headers.get(h)), env); }
  };
  function held(path, keep) {
    const saved = cache && cache.get(path);
    if (!saved) return null;
    const good = keep ? saved.mark === keep.mark && (cache.fresh || !keep.holds || keep.holds(saved.data)) || cache.spared : cache.fresh;
    return good ? saved.data : null;
  }
  async function api(method, path, given, keep) {
    mayAsk();
    const body = method === 'GET' ? given : await outgoing(method, path, given, () => api('GET', path));
    const t0 = Date.now();
    const known = method === 'GET' ? held(path, keep) : null;
    if (known) return known;
    const saved = method === 'GET' && cache ? cache.get(path) : null;
    const headers = { Authorization: `Bearer ${typeof token === 'function' ? token() : token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': GITHUB_VERSION, 'User-Agent': 'se-flow' };
    if (saved && saved.etag) headers['If-None-Match'] = saved.etag;
    const written = method === 'POST' && COMMENT.test(path) ? async () => {
      const r = await ask(`GitHub (GET ${path})`, `${root}/${path}?per_page=100&since=${new Date(t0 - LOOK_BACK_MS).toISOString()}`, { method: 'GET', headers }, counted);
      const c = JSON.parse(r.text).find((x) => String(x.body).trim() === String(body.body).trim());
      return c && { ...r, text: JSON.stringify(c) };
    } : null;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (method !== 'GET') stale(env);
    try {
      const r = await send(`GitHub (${method} ${path})`, `${root}/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) },
        { fetchImpl: counted, once: method === 'POST' && !REPEATS.test(path), made: written, wait, say });
      if (r.status === 304 && saved) {
        stats.notModified += 1;
        if (keep && saved.mark !== keep.mark) cache.set(path, saved.etag, saved.data, keep.mark);
        return saved.data;
      }
      const data = r.text.trim() ? JSON.parse(r.text) : null;
      const etag = cache && method === 'GET' ? r.headers.get('etag') : null;
      if (etag) cache.set(path, etag, data, keep && keep.mark);
      return data;
    } finally {
      stats.ms += Date.now() - t0;
      if (method !== 'GET') stale(env);
    }
  }
  // A text that GitHub keeps on another host, as the log of a job: GitHub answers with its address, which holds for a minute and
  // takes no token.
  api.text = async (path) => {
    mayAsk();
    const name = `GitHub (GET ${path})`;
    let at = '';
    const first = async (u, i) => { const r = await counted(u, i); at = r.status === 302 ? r.headers.get('location') || '' : ''; return /^https:/.test(at) ? { status: 200, ok: true, headers: r.headers, text: async () => '' } : r; };
    const headers = { Authorization: `Bearer ${typeof token === 'function' ? token() : token}`, 'X-GitHub-Api-Version': GITHUB_VERSION, 'User-Agent': 'se-flow' };
    const r = await send(name, `${root}/${path}`, { method: 'GET', headers }, { fetchImpl: first, wait, say });
    return at ? (await send(`${name}, the text`, at, { method: 'GET', headers: { 'User-Agent': 'se-flow' } }, { fetchImpl, wait, say })).text : r.text;
  };
  api.stats = stats;
  api.saved = held;
  api.save = (path, data, mark) => { if (cache) cache.set(path, null, data, mark); };
  return api;
}

module.exports = { within, send, again, github, GITHUB_VERSION };
