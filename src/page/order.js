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
// ---------- The front (SPEC R5.n) ----------
// By GitHub's own links, which its list counts for each card: `blocked_by`, the open cards it waits for, and `blocking`,
// the open cards it opens. The `blocked_by` line in a card's text is incomplete, so nothing here reads it.
const links = (i) => i.issue_dependencies_summary || {};
const behind = (i) => (links(i).blocked_by || 0) > 0;
const opens = (i) => links(i).blocking || 0;
// The line over the cards: { front: cards with no open blocker, open: those of them that open others, later: the rest }.
function front(cards) {
  const f = cards.filter((i) => !behind(i));
  return { front: f.length, open: f.filter((i) => opens(i) > 0).length, later: cards.length - f.length };
}
// The order of the front: what opens most first; then the shorter estimate (none last); then the longer wait; then the
// plan. ctx: { repos: the repositories in the order of the setting }.
function mvpOrder(items, ctx) {
  const est = (i) => { const e = C.estimateOf(i.body); return e == null ? Infinity : e; };
  const plan = planCmp(ctx.repos);
  return items.slice().sort((a, b) => opens(b) - opens(a) || est(a) - est(b)
    || (a.updated_at < b.updated_at ? -1 : a.updated_at > b.updated_at ? 1 : 0) || plan(a, b));
}
// The review order: the front, then what is behind it, then the parked cards, each in that order (SE CP1.13).
// ctx adds parked(issue). Card A2's src/pull.js replaces this function.
function reviewOrder(cards, ctx) {
  const layers = (xs) => mvpOrder(xs.filter((i) => !behind(i)), ctx).concat(mvpOrder(xs.filter(behind), ctx));
  return C.swipeOrder(cards, ctx.parked || (() => false), layers);
}

module.exports = { packageId, natural, planCmp, behind, front, mvpOrder, reviewOrder };
