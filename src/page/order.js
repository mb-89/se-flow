// The order of the page (SE cockpit, CP1.12): the plan order and the review order of the waiting cards. Pure
// functions of the issues the page holds, each keyed "owner/name#number" in i._key, its repository in i._repo.
'use strict';
const B = require('../body.js');
const C = require('../template/checks.js');
const keyOf = (repo, n) => repo + '#' + n;

// Plan order: group, then package id, both in natural order. The id is the title's first word (IS1.1 writes
// "<id> <title>"), else `id:` in the body's front matter. Packages without an id come last, by number.
function packageId(i) {
  const m = /^([A-Z][A-Za-z]*\d+(?:\.\d+)*)\b/.exec(i.title || '');
  if (m) return m[1];
  const id = String(B.front(i.body).fields.id || '');
  return /^[A-Za-z]+\d+(?:\.\d+)*$/.test(id) ? id : null;
}
function natural(a, b) {
  const ta = a.match(/\d+|\D+/g) || [], tb = b.match(/\d+|\D+/g) || [];
  for (let k = 0; k < Math.min(ta.length, tb.length); k++) {
    const x = ta[k], y = tb[k];
    const nx = /^\d/.test(x), ny = /^\d/.test(y);
    if (nx && ny && Number(x) !== Number(y)) return Number(x) - Number(y);
    if (x !== y) return x < y ? -1 : 1;
  }
  return ta.length - tb.length;
}
// Plan order over repositories: the order of the setting, then group and package id; no id last, by number.
function planCmp(list) {
  return (a, b) => {
    const r = list.indexOf(a._repo) - list.indexOf(b._repo);
    if (r) return r;
    const ia = packageId(a), ib = packageId(b);
    if (ia && ib) return natural(ia.split('.')[0], ib.split('.')[0]) || natural(ia, ib) || a.number - b.number;
    if (ia || ib) return ia ? -1 : 1;
    return a.number - b.number;
  };
}
// ---------- The value of a waiting item (CP1.12) ----------
// value(x): the number of open cards that wait on x, directly or through other cards, by `blocked_by` in their
// front matter. An entry is "#N" or "N", "owner/name#N", or a package id of the same repository; others count for nothing.
// A pure function of the issue list: the page reads nothing more for it.
function blockersOf(i, all) {
  const out = [];
  const bb = B.front(i.body).fields.blocked_by;
  for (const e of [].concat(bb == null || bb === '' ? [] : bb)) {
    const s = String(e).trim();
    let m = /^#?(\d+)$/.exec(s);
    if (m) { out.push(keyOf(i._repo, Number(m[1]))); continue; }
    m = /^([\w.-]+\/[\w.-]+)#(\d+)$/.exec(s);
    if (m) { out.push(keyOf(m[1], Number(m[2]))); continue; }
    const hit = all.find((x) => x._repo === i._repo && packageId(x) === s);
    if (hit) out.push(hit._key);
  }
  return out;
}
// The open cards that wait on each card, directly or through others: Map of key -> Set of keys. links: more blockers
// per key than the front matter names (the links GitHub keeps), a Map of key -> [keys].
function waitersOf(all, done, links) {
  const open = all.filter((i) => i.state === 'open' && !done(i));
  const direct = new Map(open.map((i) => [i._key, blockersOf(i, all).concat((links && links.get(i._key)) || [])]));
  const waiters = new Map();
  for (const c of open) {
    // Everything c waits on, through the closure; a visited set ends cycles.
    const seen = new Set([c._key]);
    const stack = [...direct.get(c._key)];
    while (stack.length) {
      const k = stack.pop();
      if (seen.has(k)) continue;
      seen.add(k);
      if (!waiters.has(k)) waiters.set(k, new Set());
      waiters.get(k).add(c._key);
      for (const n of direct.get(k) || []) stack.push(n);
    }
  }
  return waiters;
}
const valueOf = (all, done) => new Map([...waitersOf(all, done)].map(([k, s]) => [k, s.size]));
// The MVP order: value, highest first; then the shorter estimate (none last); then the longer wait; then the plan.
// ctx: { all: every issue the page holds, repos: the repositories in the order of the setting, done(issue) }.
function mvpOrder(items, ctx) {
  const value = valueOf(ctx.all, ctx.done || (() => false));
  const est = (i) => { const e = C.estimateOf(i.body); return e == null ? Infinity : e; };
  const plan = planCmp(ctx.repos);
  return items.slice().sort((a, b) => (value.get(b._key) || 0) - (value.get(a._key) || 0) || est(a) - est(b)
    || (a.updated_at < b.updated_at ? -1 : a.updated_at > b.updated_at ? 1 : 0) || plan(a, b));
}
// The review order: the cards that are not parked in MVP order, then the parked ones in it (SE CP1.13).
// ctx adds parked(issue). Card A2's src/pull.js replaces this function.
function reviewOrder(cards, ctx) {
  return C.swipeOrder(cards, ctx.parked || (() => false), (xs) => mvpOrder(xs, ctx));
}

module.exports = { packageId, natural, planCmp, blockersOf, waitersOf, valueOf, mvpOrder, reviewOrder };
