// The plan (SPEC R2.c, R3.c): milestones, the current and the next one, the path to an urgent card, and the border
// of what is done. Built from the cards and their GitHub dependencies; it computes and writes nothing.
// The plan crosses repositories (card #12): a card is known by its ref `owner/name#n` (src/ref.js), a blocker in
// another repository is a card of the plan like any other, and the urgent path, the cards behind and the depth
// follow it. Every question takes a number of the home repository or a ref. Shared: runs in node and in the browser.
const def = require('./definition.js');
const R = require('./ref.js');
const { path } = require('./order.js');

const doneState = def.states.find((s) => s.closed).id;

// A plan over cards (cards and milestones, as card.js makes them, of any repository). `opts.repo` is the home
// repository: the one whose cards are pulled; else the repository of the first card. It fills each card's
// `blocking` and `milestone`, and answers the questions pull asks.
function build(cards, opts) {
  opts = opts || {};
  const home = opts.repo ? String(opts.repo).toLowerCase() : (cards[0] && cards[0].repo) || null;
  const keyOf = (c) => c.ref || R.make(c.repo || home, c.number);
  const by = new Map(cards.map((c) => [keyOf(c), c]));
  const k = (x) => (typeof x === 'string' && by.has(x) ? x : R.ref(x, home));
  // A dependency is done when its card is merged, so closed, or it is a milestone with all it depends on done. A ref not
  // among the cards is an open issue that is no card (card.blockedBy holds open blockers only): it is not done.
  const done = (r, seen = []) => {
    const c = by.get(r);
    return !!c && (!c.open || (c.kind === 'milestone' && !seen.includes(r) && c.blockedBy.every((d) => done(d, [...seen, r]))));
  };
  // Nobody works on it any more, though its merge may still come: this counts how far out a design is, and what is left.
  const settled = (r) => {
    const c = by.get(r);
    return !!c && (!c.open || (c.kind === 'card' && c.state === doneState) || (c.kind === 'milestone' && met(r)));
  };
  for (const c of cards) c.blocking = [];
  for (const [r, c] of by) for (const b of c.blockedBy) if (by.has(b)) by.get(b).blocking.push(r);
  const order = (list) => list.sort((a, b) => (R.repoOf(a) || '').localeCompare(R.repoOf(b) || '') || R.numberOf(a) - R.numberOf(b));
  for (const c of cards) order(c.blocking);

  const metMemo = new Map();
  function met(r, seen) {
    if (metMemo.has(r)) return metMemo.get(r);
    seen = seen || new Set();
    if (seen.has(r)) return false;
    seen.add(r);
    const m = by.get(r);
    const ok = !m.open || m.blockedBy.every((d) => {
      const c = by.get(d);
      return c && c.kind === 'milestone' ? met(d, seen) : settled(d);
    });
    metMemo.set(r, ok);
    return ok;
  }

  // The open dependencies of a card that are not done.
  const unmerged = (r) => ((by.get(r) || {}).blockedBy || []).filter((d) => !done(d));
  const open = (r) => unmerged(r).filter((d) => !settled(d));

  // Every open, not-done dependency, directly or through others, in any repository.
  const upstream = (r) => new Set([...path([r], open)].filter((d) => d !== r));

  // Every open card that waits on this one, directly or through others (SE's dependents). Milestones are no work.
  function behind(r) {
    const seen = new Set();
    const todo = [r];
    while (todo.length) {
      const c = by.get(todo.pop());
      for (const w of c ? c.blocking : []) {
        if (seen.has(w) || w === r || settled(w)) continue;
        seen.add(w);
        todo.push(w);
      }
    }
    return [...seen].filter((w) => by.get(w).kind === 'card');
  }

  // The longest chain of open blockers (SE's depth): 0 at the border; Infinity in a cycle.
  const depthMemo = new Map();
  function depth(r, path) {
    path = path || new Set();
    if (path.has(r)) return Infinity;
    if (depthMemo.has(r)) return depthMemo.get(r);
    const blockers = open(r);
    path.add(r);
    const d = blockers.length ? 1 + Math.max(...blockers.map((b) => depth(b, path))) : 0;
    path.delete(r);
    // Kept in any case: who comes back to where it started reaches a cycle, from wherever one asks.
    depthMemo.set(r, d);
    return d;
  }

  // The milestones in plan order: one that depends on another, directly or through cards, comes after it; then by
  // ref.
  const milestones = order([...by.keys()].filter((r) => by.get(r).kind === 'milestone'));
  function upstreamAll(r) {
    const seen = new Set();
    const todo = [r];
    while (todo.length) for (const d of (by.get(todo.pop()) || {}).blockedBy || []) if (!seen.has(d) && d !== r && by.has(d)) { seen.add(d); todo.push(d); }
    return seen;
  }
  const reach = new Map(milestones.map((m) => [m, upstreamAll(m)]));
  const planned = [];
  const placed = new Set();
  const place = (m, path) => {
    if (placed.has(m) || path.has(m)) return;
    path.add(m);
    for (const o of milestones) if (o !== m && reach.get(m).has(o)) place(o, path);
    placed.add(m);
    planned.push(m);
  };
  for (const m of milestones) place(m, new Set());

  const unmet = planned.filter((m) => !met(m));

  // A card's milestone: the first in plan order that depends on it, directly or through others.
  for (const [r, c] of by) {
    if (c.kind !== 'card') continue;
    c.milestone = planned.find((m) => reach.get(m).has(r)) || null;
  }

  // The urgent cards and every open card they depend on, directly or through others, in any repository (R3.c).
  const urgent = path([...by].filter(([, c]) => c.open && c.marks.urgent).map(([r]) => r), open);

  const isOpenWork = (c) => c.kind === 'card' && c.open && c.state !== doneState;
  // The border: open cards, not done, whose dependencies are all done.
  const border = [...by.keys()].filter((r) => isOpenWork(by.get(r)) && open(r).length === 0);

  // The repositories with open cards on the plan, the urgent path included: each needs its integrator (card #12), whose title has
  // the name as GitHub writes it.
  const nameOf = (c) => c.repoName || c.repo || home || '';
  const repos = {};
  for (const c of by.values()) if (isOpenWork(c)) repos[nameOf(c)] = (repos[nameOf(c)] || 0) + 1;

  return {
    home,
    // The repositories in plan order: the home one first, then the others by name.
    places: [home, ...[...new Set(cards.map((c) => c.repo || home))].filter((r) => r !== home).sort()],
    cards: by,
    key: k,
    card: (x) => by.get(k(x)),
    done: (x) => done(k(x)),
    openDeps: (x) => unmerged(k(x)),
    // The same without what only waits for its merge.
    blockers: (x) => open(k(x)),
    upstream: (x) => upstream(k(x)),
    behind: (x) => behind(k(x)),
    depth: (x) => depth(k(x)),
    frontier: (x) => open(k(x)).length === 0,
    milestones: planned.map((m) => ({ ref: m, number: by.get(m).number, repo: by.get(m).repo, title: by.get(m).title, met: met(m) })),
    met: (x) => met(k(x)),
    current: unmet[0] || null,
    next: unmet[1] || null,
    // 0 for the current milestone, 1 for the next, 2 for the rest and for no milestone (flow.json's tier).
    milestoneRank: (x) => {
      const c = by.get(k(x));
      const i = c && c.milestone != null ? unmet.indexOf(c.milestone) : -1;
      return i < 0 || i > 1 ? 2 : i;
    },
    // The plan order of a card, for ties: its milestone's place, then none.
    planIndex: (x) => {
      const c = by.get(k(x));
      const i = c && c.milestone != null ? planned.indexOf(c.milestone) : -1;
      return i < 0 ? Infinity : i;
    },
    urgent: (x) => urgent.has(k(x)),
    border,
    nameOf,
    repos,
    short: (r) => R.short(r, home),
  };
}

module.exports = { build };
