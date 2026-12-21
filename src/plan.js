// The plan (SPEC R2.c, R3.c): milestones, the current and the next one, the path to an urgent card, and the border
// of what is done. Built from the cards and their GitHub dependencies; it computes and writes nothing.
// Shared: runs in node and in the browser.
const def = require('./definition.js');

const doneState = def.states.find((s) => s.closed).id;

// A plan over cards (cards and milestones, as card.js makes them). It fills each card's `blocking` and
// `milestone`, and answers the questions pull asks.
function build(cards) {
  const by = new Map(cards.map((c) => [c.number, c]));
  // A dependency is done when its card is closed or in the end state. A number not among the cards is an open
  // issue that is no card (card.blockedBy holds open blockers only): it is not done.
  const done = (n) => {
    const c = by.get(n);
    return !!c && (!c.open || (c.kind === 'card' && c.state === doneState) || (c.kind === 'milestone' && met(n)));
  };
  for (const c of cards) c.blocking = [];
  for (const c of cards) for (const b of c.blockedBy) if (by.has(b)) by.get(b).blocking.push(c.number);
  for (const c of cards) c.blocking.sort((a, b) => a - b);

  const metMemo = new Map();
  function met(n, seen) {
    if (metMemo.has(n)) return metMemo.get(n);
    seen = seen || new Set();
    if (seen.has(n)) return false;
    seen.add(n);
    const m = by.get(n);
    const r = !m.open || m.blockedBy.every((d) => {
      const c = by.get(d);
      return c && c.kind === 'milestone' ? met(d, seen) : done(d);
    });
    metMemo.set(n, r);
    return r;
  }

  // The open dependencies of a card that are not done.
  const open = (n) => ((by.get(n) || {}).blockedBy || []).filter((d) => !done(d));

  // Every open, not-done dependency, directly or through others.
  function upstream(n) {
    const seen = new Set();
    const todo = [n];
    while (todo.length) for (const d of open(todo.pop())) if (!seen.has(d) && d !== n) { seen.add(d); todo.push(d); }
    return seen;
  }

  // Every open card that waits on this one, directly or through others (SE's dependents). Milestones are no work.
  function behind(n) {
    const seen = new Set();
    const todo = [n];
    while (todo.length) {
      const c = by.get(todo.pop());
      for (const w of c ? c.blocking : []) {
        if (seen.has(w) || w === n || done(w)) continue;
        seen.add(w);
        todo.push(w);
      }
    }
    return [...seen].filter((w) => by.get(w).kind === 'card');
  }

  // The longest chain of open blockers (SE's depth): 0 at the border; Infinity in a cycle.
  const depthMemo = new Map();
  function depth(n, path) {
    path = path || new Set();
    if (path.has(n)) return Infinity;
    if (depthMemo.has(n)) return depthMemo.get(n);
    const blockers = open(n);
    path.add(n);
    const d = blockers.length ? 1 + Math.max(...blockers.map((b) => depth(b, path))) : 0;
    path.delete(n);
    if (d !== Infinity || path.size === 0) depthMemo.set(n, d);
    return d;
  }

  // The milestones in plan order: one that depends on another, directly or through cards, comes after it; then by
  // number.
  const milestones = cards.filter((c) => c.kind === 'milestone').sort((a, b) => a.number - b.number);
  const reach = new Map(milestones.map((m) => [m.number, upstreamAll(m.number)]));
  function upstreamAll(n) {
    const seen = new Set();
    const todo = [n];
    while (todo.length) for (const d of (by.get(todo.pop()) || {}).blockedBy || []) if (!seen.has(d) && d !== n && by.has(d)) { seen.add(d); todo.push(d); }
    return seen;
  }
  const order = [];
  const placed = new Set();
  const place = (m, path) => {
    if (placed.has(m.number) || path.has(m.number)) return;
    path.add(m.number);
    for (const o of milestones) if (o !== m && reach.get(m.number).has(o.number)) place(o, path);
    placed.add(m.number);
    order.push(m);
  };
  for (const m of milestones) place(m, new Set());

  const unmet = order.filter((m) => !met(m.number));
  const current = unmet[0] || null;
  const next = unmet[1] || null;

  // A card's milestone: the first in plan order that depends on it, directly or through others.
  for (const c of cards) {
    if (c.kind !== 'card') continue;
    const m = order.find((x) => reach.get(x.number).has(c.number));
    c.milestone = m ? m.number : null;
  }

  // 0 for the current milestone, 1 for the next, 2 for the rest and for no milestone (flow.json's tier).
  function milestoneRank(n) {
    const c = by.get(n);
    if (!c || c.milestone == null) return 2;
    const i = unmet.findIndex((m) => m.number === c.milestone);
    return i < 0 || i > 1 ? 2 : i;
  }

  // The plan order of a card, for ties: its milestone's place, then none.
  function planIndex(n) {
    const c = by.get(n);
    const i = c && c.milestone != null ? order.findIndex((m) => m.number === c.milestone) : -1;
    return i < 0 ? Infinity : i;
  }

  // The urgent cards and every open card they depend on, directly or through others (SPEC R3.c).
  const urgent = new Set();
  for (const c of cards) {
    if (!c.open || !c.marks.urgent) continue;
    urgent.add(c.number);
    for (const d of upstream(c.number)) urgent.add(d);
  }

  // The border: open cards, not done, whose dependencies are all done.
  const border = cards.filter((c) => c.kind === 'card' && c.open && c.state !== doneState && open(c.number).length === 0).map((c) => c.number);

  return {
    cards: by,
    card: (n) => by.get(n),
    done,
    openDeps: open,
    upstream,
    behind,
    depth,
    frontier: (n) => open(n).length === 0,
    milestones: order.map((m) => ({ number: m.number, title: m.title, met: met(m.number) })),
    met: (n) => met(n),
    current: current && current.number,
    next: next && next.number,
    milestoneRank,
    planIndex,
    urgent: (n) => urgent.has(n),
    border,
  };
}

module.exports = { build };
