// The order of the cards that wait for the person (SPEC R3.e), for the page, `waiting` and `pull --as person`: the keys of
// flow.json's `order.review`, one after the other, then the plan order. The work has its own order (src/pull.js). Each key is one function in a table by its name (R1.c). A caller gives
// the facts of a card, from an issue (`ofIssue`) or from a card of the plan (`ofCard`):
//   { parked, human: a design for a session with the person, asks: it has a question that waits for the person, urgent, waits: open blockers, opens: open cards that wait on it, estimate, changed, plan: { place, id, number } }
// The links are GitHub's own, as its lists count them: the `blocked_by` line in a card's text is incomplete. Shared: runs in
// node and in the browser.
'use strict';
const def = require('./definition.js');
const B = require('./body.js');
const C = require('./template/checks.js');
const { forHuman, reviewOf } = require('./card.js');

const KEYS = {
  unparked: (f) => (f.parked ? 0 : 1),
  phone: (f) => (f.human ? 0 : 1),
  asks: (f) => (f.asks ? 1 : 0),
  urgent: (f) => (f.urgent ? 1 : 0),
  front: (f) => (f.waits > 0 ? 0 : 1),
  opens: (f) => f.opens,
  estimate: (f) => f.estimate,
  changed: (f) => f.changed,
};
const keysOf = (f) => Object.fromEntries(def.order.review.keys.map((k) => {
  if (!KEYS[k.id]) throw new Error(`flow.json names the key "${k.id}" and src/order.js has none; remedy: add it to its table`);
  return [k.id, KEYS[k.id](f)];
}));

// The first key in which two cards differ, or undefined. A value nobody knows (null) comes last.
const differs = (a, b) => def.order.review.keys.find((k) => a[k.id] !== b[k.id]);
function compare(a, b) {
  const k = differs(a.keys, b.keys);
  if (!k) return byPlan(a.facts.plan, b.facts.plan);
  const [x, y] = [a.keys[k.id], b.keys[k.id]];
  if (x == null || y == null) return x == null ? 1 : -1;
  return (x < y) === (k.best === 'low') ? -1 : 1;
}
// The items in order; `facts(item)` gives the facts of each. An entry of `sorted`: { item, facts, keys }.
const sorted = (items, facts) => items.map((item) => { const f = facts(item); return { item, facts: f, keys: keysOf(f) }; }).sort(compare);
const sort = (items, facts) => sorted(items, facts).map((x) => x.item);

// ---------- The plan order: the repository, the package id in natural order, the number ----------

// The id is the title's first word ("<id> <title>"), else `id:` in the front matter, else null: such a card comes last.
function packageId(i) {
  const m = /^([A-Z][A-Za-z]*\d+(?:\.\d+)*)\b/.exec(i.title || '');
  if (m) return m[1];
  const id = String(B.front(i.body).fields.id || '');
  return /^[A-Za-z]+\d+(?:\.\d+)*$/.test(id) ? id : null;
}
// The group of a card (SPEC R5.s): `group` of its front matter as it stands, else its id before the first dot. '' without one.
const groupOf = (i) => String(B.front(i.body).fields.group || '').trim() || (packageId(i) || '').split('.')[0];
function natural(a, b) {
  const [ta, tb] = [a, b].map((x) => x.match(/\d+|\D+/g) || []);
  for (let k = 0; k < Math.min(ta.length, tb.length); k += 1) {
    const [x, y] = [ta[k], tb[k]];
    if (/^\d/.test(x) && /^\d/.test(y) && Number(x) !== Number(y)) return Number(x) - Number(y);
    if (x !== y) return x < y ? -1 : 1;
  }
  return ta.length - tb.length;
}
function byPlan(a, b) {
  if (a.place !== b.place) return a.place - b.place;
  if (!a.id !== !b.id) return a.id ? -1 : 1;
  return (a.id && (natural(a.id.split('.')[0], b.id.split('.')[0]) || natural(a.id, b.id))) || a.number - b.number;
}

// ---------- The facts ----------

// The cards of `starts` and every open card they wait for, directly or through others. `blockersOf(key)` gives the keys of
// a card's open blockers.
function path(starts, blockersOf) {
  const seen = new Set(starts);
  for (const k of seen) for (const b of blockersOf(k)) seen.add(b);
  return seen;
}

// Where a card stands in the plan; `place`: the place of its repository.
const planOf = (i, place) => ({ place, id: packageId(i), number: i.number });
const facts = (i, place, labels, more) => ({ estimate: C.estimateOf(i.body), plan: planOf(i, place), human: forHuman(labels), asks: C.asksPerson(i.body, reviewOf(labels)), ...more });
// Of an issue as GitHub's lists give it, with its repository in `_repo`. ctx: { repos: the repositories in their order,
// parked(i), urgent(i): on the path to an urgent card }.
const ofIssue = (i, ctx) => {
  const links = i.issue_dependencies_summary || {};
  return facts(i, ctx.repos.indexOf(i._repo), (i.labels || []).map((l) => l.name || l), { parked: !!ctx.parked && ctx.parked(i), urgent: !!ctx.urgent && ctx.urgent(i), waits: links.blocked_by || 0, opens: links.blocking || 0, changed: i.updated_at || null });
};
// Of a card of the plan (src/plan.js).
const ofCard = (c, plan) => {
  const ref = c.ref || plan.key(c.number);
  return facts(c, plan.places.indexOf(c.repo || plan.home), c.labels, { parked: c.marks.parked, urgent: plan.urgent(ref), waits: c.blockedBy.length, opens: c.opens == null ? c.blocking.length : c.opens, changed: c.updatedAt });
};

// ---------- The rank (SPEC R5.s) ----------

// Which open cards go before which, by where they stand: 1 is the most important. What waits for the person comes in the
// order above; what a worker can start, in the order in which workers get it (src/pull.js).
const RANKED = ['waiting', 'buffer', 'working', 'blocked', 'problem'];
// groups: { <name in RANKED>: its cards, in their order }. All cards in the order of their rank, the parked ones last.
function ranked(groups, parked) {
  const all = RANKED.flatMap((g) => groups[g] || []);
  return all.filter((x) => !parked(x)).concat(all.filter(parked));
}

module.exports = { KEYS, sort, sorted, differs, path, ofIssue, ofCard, packageId, groupOf, natural, planOf, byPlan, ranked };
