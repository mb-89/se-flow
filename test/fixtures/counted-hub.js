// A GitHub for the counts (copy.test.js): the recorded plan of about 290 open cards, with ETags as GitHub gives them.
// `counted` holds each answer that costs a call of the quota; a 304 costs none. `edit` changes a card as a person or a
// worker does. `elsewhere` holds issues of other repositories, by their ref. A token that `refused` names reads nothing.
// `used` and `reset`: what each answer says of the hour. `meanwhile(path)` runs before each answer. It takes the place of `fetch` in src/node/https.js, so the commands run whole. Never the network.
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const API = 'https://api.github.com/';

function hub() {
  const recorded = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'se-recorded.json.gz'))).toString('utf8'));
  const home = `repos/${recorded.repo}/issues`;
  const issues = new Map();
  const comments = new Map();
  let edges = []; // [the card that waits, the issue it waits on, that issue's repository]
  const repoOf = (b) => /repos\/(.+)$/.exec(b.repository_url || home)[1].replace(/\/issues$/, '');
  for (const [k, a] of Object.entries(recorded.responses)) {
    if (/issues\?/.test(k)) for (const i of a) issues.set(i.number, i);
    const [, n, what] = /issues\/(\d+)\/(?:dependencies\/)?(\w+)/.exec(k) || [];
    if (what === 'comments') comments.set(Number(n), a);
    if (what === 'blocked_by') for (const b of a) if (b.state === 'open') edges.push([Number(n), b.number, repoOf(b)]);
  }
  const isOpen = (n, repo) => repo !== recorded.repo || !issues.has(n) || issues.get(n).state === 'open';
  const shown = (n) => {
    const by = edges.filter(([a, b, r]) => a === n && isOpen(b, r)).length;
    const blocking = edges.filter(([a, b, r]) => b === n && r === recorded.repo && isOpen(a, r)).length;
    return { ...issues.get(n), issue_dependencies_summary: { blocked_by: by, total_blocked_by: by, blocking, total_blocking: blocking } };
  };
  // A blocker that the recording does not list: another repository's, or an issue that is no card.
  const elsewhere = new Map();
  const other = (n, repo) => elsewhere.get(`${repo}#${n}`) || { number: n, state: 'open', title: 'elsewhere', labels: [], comments: 0, repository_url: `${API}repos/${repo}` };
  const page = (list, url) => { const [p, per] = ['page', 'per_page'].map((k) => Number(url.searchParams.get(k))); return list.slice((p - 1) * per, p * per); };

  function answer(url) {
    const p = url.pathname.slice(1);
    if (p.toLowerCase() === home.toLowerCase()) {
      const newest = [...issues.keys()].sort((a, b) => b - a).map(shown);
      return page(newest.filter((i) => i.state === 'open' && i.labels.some((l) => l.name === url.searchParams.get('labels'))), url);
    }
    if (p.endsWith('/actions/workflows')) return { workflows: [] };
    const [, repo, number, what] = /^repos\/([^/]+\/[^/]+)\/issues\/(\d+)(?:\/(?:dependencies\/)?(\w+))?$/.exec(p);
    const n = Number(number);
    const here = repo.toLowerCase() === recorded.repo.toLowerCase() && issues.has(n);
    if (!what) return here ? shown(n) : elsewhere.get(`${repo}#${n}`) || null; // a 404: the token reads no other repository
    if (!here) return what === 'blocking' ? edges.filter(([, b, r]) => b === n && r === repo).map(([a]) => shown(a)) : [];
    if (what === 'blocked_by') return page(edges.filter(([a]) => a === n).map(([, b, r]) => (r === recorded.repo && issues.has(b) ? shown(b) : other(b, r))), url);
    if (what === 'blocking') return page(edges.filter(([, b, r]) => b === n && r === recorded.repo).map(([a]) => shown(a)), url);
    if (what === 'comments') return comments.get(n) || Array.from({ length: issues.get(n).comments }, (_, i) => ({ id: i + 1, body: 'a word', author_association: 'OWNER', user: { login: 'person' }, created_at: '2026-12-20T10:00:00Z' }));
    return [];
  }

  const self = {
    repo: recorded.repo, issues, comments, elsewhere, counted: [], free: 0, used: 0, reset: 0, refused: '', meanwhile: null,
    async fetch(target, init) {
      const url = new URL(target);
      if (self.meanwhile) await self.meanwhile(url.pathname);
      const found = self.refused && init.headers.Authorization === `Bearer ${self.refused}` ? null : answer(url);
      const text = JSON.stringify(found);
      const etag = `"${crypto.createHash('sha1').update(text).digest('hex')}"`;
      const same = (init.headers || {})['If-None-Match'] === etag;
      if (same) self.free += 1;
      else self.counted.push(url.pathname.slice(1).replace(`${home}/`, '') + (url.searchParams.get('page') > 1 ? ` page ${url.searchParams.get('page')}` : ''));
      return { status: !found ? 404 : same ? 304 : 200, ok: !!found && !same, headers: { get: (h) => ({ etag, 'x-ratelimit-used': self.used, 'x-ratelimit-reset': self.reset }[h] || null) }, text: async () => (same ? '' : text) };
    },
    // A card changes now: its fields, and its time.
    edit(n, over) { issues.set(n, { ...issues.get(n), updated_at: new Date().toISOString(), ...over }); },
    label(n, from, to) { self.edit(n, { labels: issues.get(n).labels.filter((l) => l.name !== from).concat(to ? [{ name: to }] : []) }); },
    link(a, b, repo = recorded.repo) { edges = edges.concat([[a, b, repo]]); },
    unlink(a, b) { edges = edges.filter((e) => e[0] !== a || e[1] !== b); },
    // What `run` cost: { counted, free }.
    async cost(run) {
      self.counted = []; self.free = 0;
      await run();
      return { counted: self.counted.length, free: self.free };
    },
  };
  return self;
}

module.exports = { hub };
