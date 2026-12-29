// The tool's proposal (SPEC R6.g): for each card a worker may pull now, the box and the
// batch, so the integrator only starts what the tool proposes. The order is pull's (`pull --as agent`).
//   - a card that may need a person: a cloud session, told which card to claim. "May need a person" is the
//     runner's box filter (box_may_take): the mark with-person, a run that stopped on it, sent back
//     sent_back_limit times in its phase, a build of a workflow file, a card of another repository;
//   - a provisional build (SPEC R5.y): a session too;
//   - a design that is not urgent, when batch is on: one sweep (the batch, half the price);
//   - any other card: `either`. The integrator splits those evenly: it counts its live sessions and its running
//     runner workflows, and starts each in the box that has fewer (`how integrator`).
// While the API takes no work (src/api.js: the cards' comments say so), every card goes to a session; after
// api_retry_min, the first card the API would take goes to it alone, as a probe (the person, 21 Dec).
// Above the high mark of the person's queue pull gives no new design; `review` says so (src/pull.js). `lift` leaves the
// mark out, and the starts carry it to the workflows, which look again. `asked`: the numbers that the person named in the talk. They come first, in
// their order, and a session takes the design of each.
// The integrator gives a workflow its card as a workflow_dispatch input; the worker claims once it runs.
const pull = require('../../pull.js');
const api = require('../../api.js');
const { modelFor } = require('../../model.js');
const github = require('../github.js');
const { urgentPrice } = require('./box.js');
const { WORKFLOWS } = require('./workflows.js');

// `left(card)`: why the caller starts nothing for the card, or ''. Such a card is not the one that tries a closed API.
function propose({ plan, settings, lift = false, asked = [], now = Date.now(), left = () => '' }) {
  const o = pull.order({ role: 'agent', plan, settings, lift, asked });
  const lifted = lift ? { lift: 'true' } : {};
  const dispatch = (x) => ({ workflow: WORKFLOWS.runner.file, inputs: { card: String(x.number), ...lifted } });
  const state = api.state([...plan.cards.values()], { now, retryMin: settings.api_retry_min });
  let probe = !state.open && state.probe;
  const cards = [];
  for (const x of o.order) {
    const c = x.card;
    const phase = x.move.to;
    const one = { number: c.number, ref: c.ref, repo: c.repo, title: c.title, phase, model: modelFor(c, phase) };
    if (pull.ahead(c, { plan }, x.move)) {
      cards.push(Object.assign(one, { box: 'session', door: null, why: `provisional: ${x.move.from === 'wait-input' ? 'its design waits for the person' : 'what it stands on waits for its merge, or it did'}, and a session builds it meanwhile` }));
      continue;
    }
    if (asked.includes(c.number) && phase === 'design') {
      cards.push(Object.assign(one, { box: 'session', door: null, why: 'the person named it in the talk' }));
      continue;
    }
    const held = pull.held(c, { role: 'runner', queue: 'work', plan, settings, lift });
    if (held) {
      cards.push(Object.assign(one, { box: 'session', door: null, why: `it may need a person: ${held.why}` }));
      continue;
    }
    const why = left(c);
    if (why) {
      cards.push(Object.assign(one, { box: 'session', door: null, left: why, why: `not started by itself: ${why}` }));
      continue;
    }
    if (!state.open) {
      if (probe) {
        probe = false;
        cards.push(Object.assign(one, { box: 'api', door: 'probe', why: `the API took no work (${state.why}) for api_retry_min (${settings.api_retry_min} min): this card tries it alone` }));
      } else cards.push(Object.assign(one, { box: 'session', door: null, closed: true, why: `the API takes no work now (${state.why})` }));
      continue;
    }
    const urgent = urgentPrice({ card: c, tiers: x.tiers, terms: x.terms }, settings);
    if (phase === 'design' && settings.batch === 'on' && !urgent) {
      cards.push(Object.assign(one, { box: 'api', door: 'batch', why: 'needs no person, not urgent: in one batch at half the price' }));
      continue;
    }
    const reason = urgent ? `urgent (${urgent}): at once` : phase === 'build' ? 'a build needs the agent with its checkout' : 'the setting batch is off';
    cards.push(Object.assign(one, { box: 'either', door: null, why: `${reason}; a session or its own runner workflow, whichever has fewer running` }));
  }
  const batch = cards.filter((x) => x.door === 'batch').map((x) => x.number);
  const tried = cards.find((x) => x.door === 'probe');
  const start = {
    sessions: cards.filter((x) => x.box === 'session').map((x) => ({ card: x.number, ref: x.ref, model: x.model.id, why: x.why })),
    sweep: batch.length ? { workflow: WORKFLOWS.sweep.file, inputs: { cards: batch.join(' '), ...lifted } } : null,
    either: cards.filter((x) => x.box === 'either').map((x) => ({ card: x.number, ref: x.ref, model: x.model.id, workflow: dispatch(x) })),
    probe: tried ? { card: tried.number, ref: tried.ref, model: tried.model.id, workflow: dispatch(tried) } : null,
  };
  return { api: { open: state.open, since: state.since, why: state.why }, review: o.review, broken: o.broken, cards, start };
}

// The proposal over what a read of the cards gave (cards-source.js), with the comments of each card the API would take:
// a run may have stopped on it. A card whose comments cannot be read (a recording without them) stays as proposed, and
// `failed` names it. With `left` (propose), such a card is left, and the person's label changes are read of each card
// that is left: one after its last run sets it free.
async function settled(src, settings, { now, left, lift, asked } = {}) {
  const failed = new Set();
  const leave = left && ((c) => (failed.has(c.ref) && !c.comments ? 'its comments could not be read' : left(c)));
  const noted = (c) => c.comments || !c.commentCount;
  for (;;) {
    const proposal = propose({ plan: src.plan, settings, now, left: leave, lift, asked });
    const unread = proposal.cards.filter((x) => x.box !== 'session' || x.left).map((x) => ({ c: src.plan.card(x.ref), held: x.left }))
      .filter(({ c, held }) => c && !failed.has(c.ref) && (!noted(c) || (held && c.labelledAt == null)));
    if (!unread.length || !src.api) return { proposal, plan: src.plan, failed: [...failed] };
    for (const { c } of unread) {
      try { await github[noted(c) ? 'labelledAt' : 'comments'](src.repo, src.api, c); } catch (e) { failed.add(c.ref); }
    }
  }
}

module.exports = { propose, settled };
