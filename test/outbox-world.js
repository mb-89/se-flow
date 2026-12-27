// What the tests of the outbox share: a browser that keeps things, for one or more tabs, without a browser.
'use strict';
const { createFake } = require('./page/fake-github.cjs');

// The storage and the database of one browser. room: how many characters the storage has; blocked, noDb: it keeps nothing there.
function browser({ room = Infinity } = {}) {
  const b = { room, blocked: false, noDb: false, kept: new Map(), data: new Map() };
  b.load = (k) => (b.kept.has(k) && !b.blocked ? b.kept.get(k) : null);
  b.store = (k, text) => { if (b.blocked || (text.length > b.room && text.length > (b.kept.get(k) || '').length)) return false; b.kept.set(k, text); return true; };
  // As stateDo of src/page/store.js: one transaction at a time, and each answer comes later.
  let last = Promise.resolve();
  b.db = (mode, act) => {
    const p = last.then(async () => {
      if (b.noDb) throw new Error('no database');
      const asks = [], copy = (x) => (x === undefined ? x : structuredClone(x));
      const r = act({ get: (k) => { const g = {}; asks.push(() => { g.result = copy(b.data.get(k)); if (g.onsuccess) g.onsuccess(); }); return g; }, put: (v, k) => { if (mode !== 'readwrite') throw new Error('read only'); b.data.set(k, copy(v)); } });
      for (const f of asks) { await null; f(); }
      return r && r.result;
    });
    last = p.catch(() => {});
    return p;
  };
  // One tab at a time, as navigator.locks; with a stopped tab the wait ends by the signal.
  let held = Promise.resolve();
  b.lock = (name, { signal }, f) => {
    const before = held;
    let open;
    held = new Promise((ok) => { open = ok; });
    return new Promise((ok, no) => {
      let on = false;
      signal.addEventListener('abort', () => { if (!on) { before.then(open); no(signal.reason); } });
      before.then(() => { if (signal.aborted) return; on = true; Promise.resolve().then(f).then(ok, no).finally(open); });
    });
  };
  return b;
}

// Writes down each call of the page's ports, in order. answers: what a port gives back.
function ports(names, answers = {}) {
  const log = [];
  return { log, page: Object.fromEntries(names.map((n) => [n, (...x) => { log.push([n, ...x]); return answers[n] ? answers[n](...x) : undefined; }])) };
}

// The fake GitHub of the page's tests, and how the page asks it. `net.cut(method, path)` -> how a call ends: 'before': it never leaves;
// 'after': GitHub has it, and its reply is lost; { status, message, headers }: a refusal; { ...it, after: true }: GitHub did it all the same.
async function github(t, ...issues) {
  const fake = createFake(), net = { calls: [], cut: () => null };
  for (const i of issues) fake.add(i);
  await fake.start();
  t.after(() => fake.stop());
  const lost = () => Object.assign(new Error('network: gone'), { status: -1 });
  const refusal = ({ status, message = 'no', headers = {} }) => Object.assign(new Error(message), { status, headers: new Headers(headers) });
  net.gh = async (path, o = {}) => {
    const method = o.method || 'GET', cut = net.cut(method, path);
    net.calls.push(method + ' ' + path.replace('/repos/acme/proj/', ''));
    if (cut === 'before') throw lost();
    if (cut && cut !== 'after' && !cut.after) throw refusal(cut);
    const r = await fetch(fake.url + path, { method, headers: { Accept: o.media || 'application/vnd.github+json', Authorization: 'Bearer tok-person' }, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
    const data = await r.json();
    if (cut) throw cut === 'after' ? lost() : refusal(cut);
    if (!r.ok) throw refusal({ status: r.status, message: data.message });
    return { status: r.status, etag: r.headers.get('ETag'), data, link: r.headers.get('Link') };
  };
  return { fake, net, labels: (n = 1) => fake.issues.get(n).labels.join(), said: (n = 1) => fake.issues.get(n).comments.map((c) => c.body) };
}
// The parts of asking GitHub that stay with the page.
const ASKS = {
  repoPath: (repo) => '/repos/' + repo,
  nextLink: (link) => { const m = /<http:\/\/[^/]+([^>]+)>; rel="next"/.exec(link || ''); return m && m[1]; },
  rateLimited: (e) => e.status === 429 || (e.status === 403 && !!(e.headers && e.headers.get('Retry-After'))),
};

module.exports = { browser, ports, github, ASKS };
