// Pull (SPEC R3): one rule gives each caller the next card: the filters of its queue, then its order. The work goes by
// tiers, then the score of flow.json's `order.work`; what waits for the person by the order that the page shares
// (src/order.js). Filters, tiers, terms and the size are each one function in a table keyed by flow.json's names (R1.c).
// Shared: runs in node and in the browser.
const def = require('./definition.js');
const engine = require('./engine.js');
const B = require('./body.js');
const template = require('./template/index.js');
const steps = require('./steps.js');
const ORDER = require('./order.js');
const R = require('./ref.js');
const { trusted } = require('./answers.js');
const provisional = require('./provisional.js');
const trivial = require('./template/trivial.js');
const versions = require('./template/versions.js');

// What the person's queue allows now (SPEC R6.b, R6.d): the one place that reads its two marks and the depth. The person
// has the only slow step, so what workers make waits there. `waiting`: the cards that wait for the person, the
// parked ones too, as the review queue counts them. `underWay`: the cards a worker has, which will wait too. `starting`:
// the cards that start before the one in question (order). The person's own pull, and --lift, leave the high mark out.
const openCards = (plan) => [...plan.cards.values()].filter((c) => c.kind === 'card' && c.open);
const waitingIn = (plan) => openCards(plan).filter((c) => forPerson.has(c.state) && !broken(c));
// Why the form of a card is broken, or ''. The trace is left out: whoever writes a card is checked against it, and one that is
// written stays in its queue when the trace moves on.
// Every look at the queue asks for every card, so the answer stands while the card has the same text and state.
const judged = new WeakMap();
function broken(c) {
  const was = judged.get(c);
  if (was && was.body === c.body && was.state === c.state) return was.why;
  const why = template.problems(c).join('; ');
  judged.set(c, { body: c.body, state: c.state, why });
  return why;
}
function limits(ctx) {
  const { settings } = ctx;
  const cards = openCards(ctx.plan);
  const waiting = waitingIn(ctx.plan).length;
  const further = (waiting < settings.review_floor ? 1 : 0) + Math.max(0, ctx.deeper || 0);
  return {
    waiting, underWay: cards.filter((c) => engine.claimedStates.has(c.state)).length, starting: 0,
    depth: settings.depth + Math.min(2, further),
    ceiling: ctx.lift || ctx.role === 'person' ? Infinity : settings.review_ceiling,
  };
}
// Whether an answer over one card and its blockers needs the whole plan: nothing holds the card, or its depth or the
// high mark does. They hang on how many cards wait for the person, and which start first.
const needsWhole = (h) => !h || h.id === 'within_depth' || h.id === 'review_ceiling';
const forPerson = new Set(def.states.filter((s) => s.person).map((s) => s.id));

// A design that adds to the person's queue and that nobody asked to have now: no correction, and not urgent.
const newDesign = (c, ctx, move) => move.act === 'pull' && move.to === 'design' && !move.rework && !ctx.plan.urgent(keyOf(c, ctx));

// A provisional build (SPEC R5.y): its design has no yes, or it stands on work that is not merged yet.
const ahead = (c, ctx, move) => move.to === 'build' && (move.from === 'wait-input' || c.marks.provisional || ctx.plan.openDeps(keyOf(c, ctx)).length > 0);

// Each filter of flow.json's pull.work.filters: (card, ctx, move) -> null when it lets the card through, else why.
const filters = {
  trusted_author: (c) => (c.trusted ? null : 'it was written by someone who is neither the owner nor a member; remedy: an owner or member writes the card again'),
  no_lease: (c) => (c.claimed ? `it holds the claim label ${def.github.claim}; remedy: wait for its owner, or node flow.html end-dead-claims, which ends the claims of runs that have ended` : null),
  // A build needs everything it depends on done, or handed in where the setting provisional lets it build on that. A design may run
  // ahead: within_depth holds it.
  no_blocker: (c, ctx, move) => {
    if (move.to !== 'build') return null;
    const open = ctx.plan.openDeps(keyOf(c, ctx));
    return open.length && !provisional.onto(c, open.map(ctx.plan.card), ctx.settings.provisional) ? `it is a build with open blockers ${open.map(ctx.plan.short).join(', ')}; remedy: finish them first` : null;
  },
  // The runner (the API box) leaves to a session: a card of another repository, a card with-person, a card a run stopped on, a card sent back
  // sent_back_limit times in its phase, and a build that writes a workflow file, which the job's token may not push
  // (SE's candidates and pick). Whether a run stopped is known once the card's comments are read: the reader reads
  // them for the card pull gives (src/node/github.js comments).
  box_may_take: (c, ctx, move) => {
    if (ctx.role !== 'runner') return null;
    // The runner on GitHub Actions takes only cards of the repository it runs in; a session worker takes the others
    // (card #12). Whether a session may write there is a matter of access rights, not of the flow.
    if (c.repo && ctx.plan.home && c.repo !== ctx.plan.home) return `it is a card of ${c.repo}, and the runner works only in ${ctx.plan.home}; a session worker takes it`;
    // What may be thrown away again costs no money of the API.
    if (ahead(c, ctx, move)) return 'it is provisional: a session takes it';
    return forSession(c, move.to, ctx.settings);
  },
  within_depth: (c, ctx, move) => {
    if (move.to !== 'design') return null;
    const max = (ctx.limits || limits(ctx)).depth;
    const d = ctx.plan.depth(keyOf(c, ctx));
    return d <= max ? null : `it is a design ${d === Infinity ? 'in a dependency cycle' : d + ' steps out'}, beyond the depth ${max}; remedy: finish what it depends on, or raise depth`;
  },
  // The page leaves such a card out too. A worker still takes one that was sent back: it repairs the form.
  good_form: (c, ctx, move) => {
    const why = move.rework ? '' : broken(c);
    return why ? `its form is broken: ${why}; remedy: whoever wrote it repairs the text (node flow.html check <file>)` : null;
  },
  // What an agent wrote is ready, and costs nothing until somebody asks for it (SPEC R2.b): a round starts its design where the person knows
  // of it. They link it or mark it urgent; and a session that they send to it claims it by its number.
  own_find: (c, ctx, move) => (move.from !== 'ready' || ctx.role === 'person' || ctx.lift || askedFor(c, ctx) >= 0 || !newDesign(c, ctx, move) || !byAgent(c) || trivial.isTrivial(c.body) || ctx.planLinked || c.blocking.length || c.milestone != null ? null
    : 'an agent wrote it, and no word of the person asks for it yet; remedy: the person links it into a plan, marks it urgent, or says that it starts: then the next round gets its number in `asked`'),
  // A step only: a card that a run stopped on has the mark too, and a session must take that one.
  with_person: (c, ctx) => (steps.isStep(c.body) && (c.marks.withPerson || steps.withYou(c.body, ctx.settings)) ? 'it is a step that is done with the person: the session they talk to claims it by its number' : null),
  review_ceiling: (c, ctx, move) => {
    if (!newDesign(c, ctx, move) || askedFor(c, ctx) >= 0) return null;
    const l = ctx.limits || limits(ctx);
    return l.waiting + l.underWay + l.starting <= l.ceiling ? null : aboveCeiling(l);
  },
};

// The place of a card among those of the home repository that the person named in the talk (`asked`, their numbers), or -1: their word is the go for it.
const askedFor = (c, ctx) => (!c.repo || c.repo === ctx.plan.home ? (ctx.asked || []).indexOf(c.number) : -1);

// Whether an agent wrote the card: its first version names the session or the run (src/acts.js create).
const byAgent = (c) => { const t = versions.parse(c.body), first = t && t.rows.find((r) => r.v === 1); return !!first && t.by >= 0 && /^(session|run):/.test(String(first.cells[t.by] || '').trim()); };

// Why the runner leaves the phase `to` (design or build) of a card to a session, or null.
function forSession(c, to, settings) {
  const fields = B.front(c.body).fields;
  const flag = to === 'build' ? 'implementation_api' : 'design_api';
  if (String(fields[flag]).trim().toLowerCase() === 'false') return `its ${flag} is false: a session takes it`;
  if (c.marks.withPerson && !freed(c, { settings })) return `it is marked ${def.marks['with-person'].label}: a session or the person takes it`;
  if (c.stopped) return 'a run stopped on it before: a session takes it';
  const tab = to === 'build' ? 'output' : 'input';
  if (c.state === 'sent-back' && c.sentBack && c.sentBack[tab] >= settings.sent_back_limit) return `it was sent back ${c.sentBack[tab]} times in its ${to}; a session on a stronger model takes it`;
  if (to === 'build' && /\.github\/workflows/.test(fields.where || '')) return 'it is a build of a workflow file, which the runner may not push; a session takes it';
  return null;
}

// Whether the mark with-person was of the design, and is answered (the setting bless_frees): the person blessed the design,
// which says that the build can run in an API session, and nothing set the mark again since.
function freed(c, ctx) {
  const a = c.answer;
  if (ctx.settings.bless_frees !== 'on' || c.state !== 'input-blessed' || !a || a.tab !== 'input' || a.integrator || a.by === 'tool') return false;
  if (String(B.front(c.body).fields.implementation_api).trim().toLowerCase() !== 'true') return false;
  return !(c.comments || []).slice(c.comments.indexOf(a.c) + 1).some((x) => trusted(x) && /with-person/.test(x.body || ''));
}

// Why the high mark holds a design back, and the work there is instead.
const aboveCeiling = (l) => `no more new designs start: ${l.waiting} card(s) wait for the person, ${l.underWay} are under way${l.starting ? ` and ${l.starting} start first` : ''}, and review_ceiling is ${l.ceiling}; `
  + 'remedy: build the blessed inputs, fix what was sent back; --lift leaves the mark out for one run, when the person asks for it';

// Each tier of flow.json's order: (card, ctx) -> a number; `best` in flow.json says whether high or low goes first.
const tiers = {
  urgent: (c, ctx) => (ctx.plan.urgent(keyOf(c, ctx)) ? 1 : 0),
  milestone: (c, ctx) => ctx.plan.milestoneRank(keyOf(c, ctx)),
};

// Each score term: (card, ctx, move) -> a number; and the size: the divisor, 1 at least.
const terms = {
  behind: (c, ctx) => Math.min(10, ctx.plan.behind(keyOf(c, ctx)).length),
  frontier: (c, ctx) => (ctx.plan.frontier(keyOf(c, ctx)) ? 1 : 0),
  build: (c, ctx, move) => (move.to === 'build' && move.from !== 'wait-input' ? 1 : 0),
  rework: (c) => (c.state === 'sent-back' ? 1 : 0),
  size: (c) => c.size || 3,
};

// A card's key in the plan: its ref (src/ref.js).
const keyOf = (c, ctx) => c.ref || ctx.plan.key(c.number);
const byRef = (a, b) => (R.repoOf(a) || '').localeCompare(R.repoOf(b) || '') || R.numberOf(a) - R.numberOf(b);

function fn(table, id, what) {
  const f = table[id];
  if (!f) throw new Error(`flow.json names the ${what} "${id}" and src/pull.js has none; remedy: add it to the ${what} table`);
  return f;
}

// The queue a role pulls from: its own `--queue`, else the first of flow.json's pull whose `by` names the role.
function queueOf(role, queue) {
  const names = Object.keys(def.pull);
  if (queue) {
    if (!def.pull[queue]) throw new Error(`no queue "${queue}"; expected one of ${names.join(', ')}; remedy: --queue ${names.join('|')}`);
    if (!def.pull[queue].by.includes(role)) throw new Error(`the ${role} does not pull from ${queue}; expected a role of ${def.pull[queue].by.join(', ')}; remedy: pull --as ${def.pull[queue].by[0]} --queue ${queue}`);
    return queue;
  }
  const q = names.find((n) => def.pull[n].by.includes(role));
  if (!q) {
    const roles = [...new Set(names.flatMap((n) => def.pull[n].by))];
    throw new Error(`the ${role} pulls no card; expected a role of ${roles.join(', ')}; remedy: node flow.html how ${role}${role === 'loop-runner' ? ', which pulls --as agent' : ''}`);
  }
  return q;
}

// The move a card is pulled into, or why it is held back before the filters: its kind, its state, the guards that
// pick the phase.
function moveOf(c, ctx) {
  if (c.kind !== 'card') return { held: { by: 'kind', id: c.kind, why: c.kind === 'milestone' ? 'it is a milestone: it has no work of its own' : 'it is an issue, not a card' } };
  if (!c.open) return { held: { by: 'state', id: 'closed', why: 'it is closed' } };
  if (c.state == null) return { held: { by: 'state', id: 'labels', why: 'it has two state labels; remedy: a person keeps one' } };
  // The person parked it: SE's runner leaves a parked card alone in every state, and so does the work queue.
  if (ctx.queue !== 'review' && c.marks.parked) return { held: { by: 'mark', id: 'parked', why: `it is marked ${def.marks.parked.label}: the person keeps it back` } };
  if (ctx.queue === 'review') {
    const s = def.states.find((x) => x.id === c.state);
    return s.person ? { move: { act: 'review', from: c.state, to: c.state } }
      : { held: { by: 'state', id: c.state, why: `it is ${c.state}: it does not wait for a person` } };
  }
  // With the setting provisional off, or not for this card, a design that waits is the person's alone, as every state that waits for them.
  const mine = (t) => t.act === 'pull' && t.by.includes(ctx.role) && !(forPerson.has(t.from) && provisional.off(c, ctx.settings && ctx.settings.provisional));
  const ts = engine.transitions.filter((t) => mine(t) && t.from === c.state);
  if (!ts.length) {
    const from = [...new Set(engine.transitions.filter(mine).map((t) => t.from))];
    return { held: { by: 'state', id: c.state, why: `it is ${c.state}; the ${ctx.role} pulls from ${from.join(', ')}${c.state === 'wait-input' && !/^off$/.test((ctx.settings || {}).provisional || 'off') ? `; and it is not built ahead: ${provisional.off(c, ctx.settings.provisional) || 'only a session does that'}` : ''}` } };
  }
  const why = [];
  for (const t of ts) {
    const w = t.guard === 'pick rule' ? null : engine.guards[t.guard](c, ctx);
    if (w == null) return { move: { act: t.act, from: t.from, to: t.to, guard: t.guard || null, git: t.git || null, rework: t.from === 'sent-back' } };
    why.push(w);
  }
  return { held: { by: 'guard', id: ts.map((t) => t.guard).join(' | '), why: why.join('; ') } };
}

// Why a card is held back from the queue, or null: its move, then each filter in flow.json's order.
function held(c, ctx) {
  const m = moveOf(c, ctx);
  if (m.held) return m.held;
  for (const f of def.pull[ctx.queue].filters || []) {
    const why = fn(filters, f.id, 'filter')(c, ctx, m.move);
    if (why) return { by: 'filter', id: f.id, why };
  }
  return null;
}

// One card's place: its tiers, terms, size and score (SPEC R3.c, R3.d).
function rate(c, ctx, move) {
  const o = def.order.work;
  const weights = ctx.settings.order.work;
  const t = {};
  for (const tier of o.tiers) t[tier.id] = fn(tiers, tier.id, 'tier')(c, ctx);
  const s = {};
  let sum = 0;
  for (const term of o.terms) {
    s[term.id] = fn(terms, term.id, 'term')(c, ctx, move);
    sum += weights[term.id] * s[term.id];
  }
  const size = Math.max(1, fn(terms, o.size.id, 'size')(c, ctx, move));
  return { tiers: t, terms: s, size, score: Math.round((sum / size) * 1000) / 1000 };
}

// The work in order: tiers first, then the score, then plan order, then the lower issue number.
function compare(ctx) {
  const o = def.order.work;
  const place = (x) => { const i = askedFor(x.card, ctx); return i < 0 ? Infinity : i; };
  return (a, b) => {
    if (place(a) !== place(b)) return place(a) - place(b);
    for (const tier of o.tiers) {
      const d = a.tiers[tier.id] - b.tiers[tier.id];
      if (d) return tier.best === 'high' ? -d : d;
    }
    if (a.score !== b.score) return b.score - a.score;
    const pa = ctx.plan.planIndex(keyOf(a.card, ctx));
    const pb = ctx.plan.planIndex(keyOf(b.card, ctx));
    if (pa !== pb) return pa < pb ? -1 : 1;
    return byRef(keyOf(a.card, ctx), keyOf(b.card, ctx));
  };
}

function context(opts) {
  if (!opts.plan || !opts.settings) throw new Error('pull needs a plan and the settings; remedy: pass { plan, settings } (src/plan.js, src/settings.js)');
  const role = opts.role;
  if (!def.roles[role]) throw new Error(`no role "${role}"; expected one of ${Object.keys(def.roles).join(', ')}; remedy: pull --as <role>`);
  return Object.assign({}, opts, { role, queue: queueOf(role, opts.queue) });
}

// One line that names the broken cards apart, or ''.
const apart = (list, plan) => (list.length ? `${list.length} card(s) are in no queue, for their form is broken: ${list.slice(0, 10).map((x) => plan.short(x.card)).join(', ')}${list.length > 10 ? ` and ${list.length - 10} more` : ''}. node flow.html help <card> says what is wrong.` : '');

// Every card of the plan: the ones in the queue in order, and the ones held back with why. `only`: the numbers of the
// home repository's cards in question, for a worker that was started for them. `review`: what the person's queue
// allows, and why it holds designs back, where it does.
function order(opts) {
  const ctx = context(opts);
  ctx.limits = limits(ctx);
  const found = [];
  const bad = [];
  const out = [];
  // By ref: a card of another repository may have the same number.
  const only = ctx.only && new Set(ctx.only.map(ctx.plan.key));
  for (const c of ctx.plan.cards.values()) {
    if (only && !only.has(keyOf(c, ctx))) continue;
    const m = moveOf(c, ctx);
    const h = m.held || held(c, ctx);
    // Named apart, whatever else holds it back.
    const why = m.move && filters.good_form(c, ctx, m.move);
    if (why) bad.push({ card: keyOf(c, ctx), why });
    if (h) out.push({ card: c, held: h });
    else found.push({ card: c, move: m.move });
  }
  const queue = ctx.queue === 'review'
    ? ORDER.sorted(found, (x) => ORDER.ofCard(x.card, ctx.plan)).map((x) => ({ ...x.item, keys: x.keys }))
    : found.map((x) => ({ ...x, ...rate(x.card, ctx, x.move) })).sort(compare(ctx));
  // Each card that starts will wait for the person. What always goes counts first; the new designs share the places left
  // under the high mark, the best first.
  const isNew = (x) => newDesign(x.card, ctx, x.move);
  const l = ctx.limits;
  // A design that is built ahead waits already, and is counted there.
  l.starting = queue.filter((x) => !isNew(x) && !forPerson.has(x.move.from)).length;
  const go = queue.filter((x) => {
    const why = filters.review_ceiling(x.card, ctx, x.move);
    if (why) out.push({ card: x.card, held: { by: 'filter', id: 'review_ceiling', why } });
    else if (isNew(x)) l.starting += 1;
    return !why;
  });
  const back = out.filter((x) => x.held.id === 'review_ceiling');
  const finds = out.filter((x) => x.held.id === 'own_find').map((x) => x.card.ref);
  const review = { waiting: l.waiting, underWay: l.underWay, finds, held: back.length, why: back.length ? back[back.length - 1].held.why : '' };
  out.sort((a, b) => byRef(keyOf(a.card, ctx), keyOf(b.card, ctx)));
  return { role: ctx.role, queue: ctx.queue, order: go, held: out, broken: bad, review };
}

// The next card for the role, or null with what holds the rest back.
function pull(opts) {
  const o = order(opts);
  return Object.assign(o, { next: o.order[0] || null });
}

// In what the first entry of a queue is before another one: { key, reason }.
function differ(queue, first, me, fname, name) {
  const says = (v) => (v == null ? 'none' : v);
  const by = (what, k, a, b) => ({ key: k.id, reason: `the ${what} ${k.id} (${k.label}): ${fname} has ${says(a[k.id])}, ${name} has ${says(b[k.id])}` });
  if (queue === 'review') {
    const k = ORDER.differs(first.keys, me.keys);
    return k ? by('key', k, first.keys, me.keys) : { key: 'ties', reason: `the ties: ${def.order.review.ties}` };
  }
  const tier = def.order.work.tiers.find((t) => first.tiers[t.id] !== me.tiers[t.id]);
  if (tier) return by('tier', tier, first.tiers, me.tiers);
  return first.score !== me.score ? { key: 'score', reason: `the score: ${fname} has ${first.score}, ${name} has ${me.score}` } : { key: 'ties', reason: `the ties: ${def.order.ties}` };
}

// Why a card is not pulled now (SPEC R8.a): the filter or guard that holds it back, or the tier, the score or the
// key in which the first card is before it.
function why(x, opts) {
  const o = order(opts);
  const plan = opts.plan;
  const r = plan.key(x);
  const name = plan.short(r);
  const number = R.numberOf(r);
  const is = (e) => keyOf(e.card, { plan }) === r;
  const h = o.held.find(is);
  if (h) return { number, ref: r, pulled: false, held: h.held, why: h.held.why };
  const i = o.order.findIndex(is);
  if (i < 0) return { number, ref: r, pulled: false, held: { by: 'card', id: 'unknown', why: 'no such open card' }, why: `${name} is no open card of the plan; remedy: check the number and the repository` };
  const me = o.order[i];
  if (i === 0) return { number, ref: r, pulled: true, rank: 1, of: o.order.length, why: `${name} is next for the ${o.role}` };
  const first = o.order[0];
  const fname = plan.short(keyOf(first.card, { plan }));
  const ahead = o.order.slice(0, i).map((e) => plan.short(keyOf(e.card, { plan })));
  const { key, reason } = differ(o.queue, first, me, fname, name);
  return { number, ref: r, pulled: false, rank: i + 1, of: o.order.length, ahead, key, why: `${name} is ${i + 1} of ${o.order.length} for the ${o.role}; first is ${reason}` };
}

module.exports = { ahead, forSession, waitingIn, limits, needsWhole, filters, tiers, terms, held, moveOf, rate, apart, order, pull, why, queueOf };
