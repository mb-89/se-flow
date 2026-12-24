// The way from the acts to a store (SPEC R10.e). src/acts.js says each write in the words of GitHub's REST API, and the readers ask in them.
// This is the one place that translates these words, so the acts, the order of the work and the merge are the same whatever keeps the issues.
// What is no question about an issue goes to the connection: a branch, a comparison, a check, a merge.
// Shared: no node built-ins.
//
//   door(store, connection) -> request(method, path, body), as src/node/github-write.js gives it
//   request.whole(run)      -> what run(request) answers: all that it writes is one write of the store, and none where it throws
//
// It writes an issue only as it was when the caller last read it.
'use strict';
const { say } = require('./store.js');

const NOT_THERE = (what) => Object.assign(new Error(`${what} is not there; expected one of this project; remedy: check the number`), { status: 404 });
const page = (list, q) => { const size = Number(q.get('per_page') || 30), n = Number(q.get('page') || 1); return list.slice(size * (n - 1), size * n); };

function door(store, connection) {
  const home = `/repos/${connection.repo.full}`;
  // The version of each issue at the last read of the caller.
  const seen = new Map();

  // All issues as one act sees them: what it wrote itself is there already.
  async function begin() {
    const { issues, broken } = await store.list();
    const by = new Map(issues.map((i) => [i.number, i]));
    const taken = Math.max(0, ...issues.concat(broken).map((i) => i.number));
    return { by, taken, touched: new Set(), broken };
  }

  function words(tx, i) {
    // One that nobody can read, or that is gone, still blocks: nobody knows that it is done.
    const open = (n) => (tx.by.get(n) || {}).state !== 'closed';
    const waits = i.blockedBy.filter(open).length, all = [...tx.by.values()].filter((x) => x.blockedBy.includes(i.number));
    return {
      id: i.number, number: i.number, title: i.title, body: i.body, state: i.state, state_reason: i.reason, labels: i.labels.map((name) => ({ name })),
      // Whoever may write into the store is somebody of the project.
      user: { login: 'person' }, author_association: 'OWNER', created_at: i.created, updated_at: i.updated, closed_at: i.closed, comments: i.comments.length,
      repository_url: home, html_url: `#${i.number}`,
      issue_dependencies_summary: { blocked_by: waits, total_blocked_by: i.blockedBy.length, blocking: all.filter((x) => x.state === 'open').length, total_blocking: all.length },
    };
  }
  const unread = (number) => ({ number, title: `#${number} cannot be read`, body: '', labels: [], state: 'open', reason: null, blockedBy: [], comments: [], created: null, updated: null, closed: null });
  const comment = (c) => ({ id: c.id, body: c.body, user: { login: c.by || store.from }, author_association: 'OWNER', created_at: c.at, from: c.from || store.from });

  function answer(tx, method, path, body) {
    const [where, query = ''] = path.split('?');
    const q = new URLSearchParams(query), parts = where.split('/').slice(1).map(decodeURIComponent);
    const issue = (n) => {
      const i = tx.by.get(Number(n));
      if (i) return i;
      const bad = tx.broken.find((b) => b.number === Number(n));
      throw bad ? new Error(`#${n} cannot be read: ${bad.why}`) : NOT_THERE(`#${n}`);
    };
    const touch = (i) => { tx.touched.add(i.number); return i; };
    const [n, what, more] = parts;

    if (!parts.length && method === 'GET') {
      const names = (q.get('labels') || '').split(',').filter(Boolean), state = q.get('state') || 'open', since = q.get('since');
      return page([...tx.by.values()].reverse().filter((i) => (state === 'all' || i.state === state) && names.every((l) => i.labels.includes(l)) && (!since || Date.parse(i.updated) >= Date.parse(since))), q).map((i) => words(tx, i));
    }
    if (!parts.length && method === 'POST') {
      const number = tx.taken += 1;
      const i = { number, title: body.title, body: body.body || '', labels: body.labels || [], state: 'open', reason: null, blockedBy: [], comments: [], last: 0, version: null };
      tx.by.set(number, i);
      seen.delete(number);
      return words(tx, touch(i));
    }
    const unknown = () => new Error(`the store of the issues has no ${method} ${path}; expected a question of the acts; remedy: tell whoever keeps se-flow`);
    if (n === 'comments') {
      if (!what) throw unknown();
      const id = Number(what), i = [...tx.by.values()].find((x) => x.comments.some((c) => c.id === id));
      if (!i) throw NOT_THERE(`the comment ${what}`);
      const c = i.comments.find((x) => x.id === id);
      if (method === 'GET') return comment(c);
      touch(i);
      if (method === 'PATCH') { c.body = body.body; return comment(c); }
      if (method === 'DELETE') { i.comments = i.comments.filter((x) => x !== c); return null; }
    }
    const i = issue(n);
    if (!what && method === 'GET') { if (tx.single || !seen.has(i.number)) seen.set(i.number, i.version); return words(tx, i); }
    if (!what && method === 'PATCH') {
      touch(i);
      for (const k of ['title', 'body', 'state']) if (body[k] !== undefined) i[k] = body[k];
      if (body.state) i.reason = body.state === 'closed' ? body.state_reason || 'completed' : null;
      return words(tx, i);
    }
    if (what === 'comments' && method === 'GET') return page(i.comments, q).map(comment);
    if (what === 'comments' && method === 'POST') return comment(say(touch(i), body.body));
    if (what === 'labels' && method === 'POST') { touch(i).labels = [...new Set([...i.labels, ...body.labels])]; return i.labels.map((name) => ({ name })); }
    if (what === 'labels' && method === 'DELETE') {
      if (!i.labels.includes(more)) throw NOT_THERE(`the label ${more} of #${n}`);
      touch(i).labels = i.labels.filter((l) => l !== more);
      return i.labels.map((name) => ({ name }));
    }
    if (what === 'dependencies' && method === 'GET') return page(more === 'blocked_by' ? i.blockedBy.map((x) => tx.by.get(x) || unread(x)) : [...tx.by.values()].filter((x) => x.blockedBy.includes(i.number)), q).map((x) => words(tx, x));
    if (what === 'dependencies' && more === 'blocked_by' && method === 'POST') { issue(body.issue_id); touch(i).blockedBy = [...new Set([...i.blockedBy, body.issue_id])]; return words(tx, i); }
    // Who set a label and when: the store keeps only what is. The readers take a label then for one of the person.
    if (what === 'events' && method === 'GET') return [];
    throw unknown();
  }

  const ask = (tx) => async (method, path, body) => {
    let p = path.startsWith('/') ? path : `/${path}`;
    if (p.toLowerCase().startsWith(home.toLowerCase()) && /^(\/|\?|$)/.test(p.slice(home.length))) p = p.slice(home.length) || '/';
    else if (p.startsWith('/repos/')) throw NOT_THERE(p.split('/').slice(2, 4).join('/'));
    p = p.slice(1);
    // What the store gives is its own, and a caller may change what it got.
    if (/^issues(\/|\?|$)/.test(p)) return JSON.parse(JSON.stringify(answer(await tx(), method, p, body)));
    return connection.request(method, p, body);
  };

  // In an act of several questions an issue counts as the caller read it before: what it judged is what it changes.
  async function whole(run, single = false) {
    // The issues are read at the first question about one.
    let begun = null;
    const out = await run(ask(() => { begun = begun || begin().then((tx) => Object.assign(tx, { single })); return begun; }));
    const tx = await begun;
    const list = !tx ? [] : [...tx.touched].map((n) => ({ ...tx.by.get(n), version: seen.has(n) ? seen.get(n) : tx.by.get(n).version }));
    for (const i of list.length ? await store.write(list) : []) seen.set(i.number, i.version);
    return out;
  }
  const request = (method, path, body) => whole((r) => r(method, path, body), true);
  return Object.assign(request, { whole: (run) => whole(run) });
}

module.exports = { door };
