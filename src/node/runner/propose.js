// The tool's proposal (PLAN.md "How the work runs", step 3): for each card a worker may pull now, the box and the
// batch, so the integrator only starts what the tool proposes. The order is pull's (`pull --as agent`).
//   - a card that may need a person: a cloud session, told which card to claim. "May need a person" is the
//     runner's box filter (box_may_take): the mark with-person, a run that stopped on it, sent back
//     sent_back_limit times in its phase, a build of a workflow file, a card of another repository;
//   - else, while box_preference is subscription and a session is free (`free`, max_workers by default): a session;
//   - else the API: a design that is not urgent goes into one sweep (the batch, half the price) when batch is on;
//     every other card gets its own runner workflow (at once, the full price).
// The integrator gives a workflow its cards as workflow_dispatch inputs; the worker claims once it runs.
const pull = require('../../pull.js');
const { modelFor } = require('../../model.js');
const { urgentPrice } = require('./box.js');
const { WORKFLOWS } = require('./workflows.js');

function propose({ plan, settings, free }) {
  const o = pull.order({ role: 'agent', plan, settings });
  let left = settings.box_preference === 'subscription' ? Math.max(0, free == null ? settings.max_workers : Number(free) || 0) : 0;
  const cards = [];
  for (const x of o.order) {
    const c = x.card;
    const phase = x.move.to;
    const one = { number: c.number, ref: c.ref, repo: c.repo, title: c.title, phase, model: modelFor(c, phase) };
    const held = pull.held(c, { role: 'runner', queue: 'work', plan, settings });
    if (held) {
      cards.push(Object.assign(one, { box: 'session', door: null, why: `it may need a person: ${held.why}` }));
      continue;
    }
    if (left > 0) {
      left -= 1;
      cards.push(Object.assign(one, { box: 'session', door: null, why: 'box_preference is subscription, and a session is free' }));
      continue;
    }
    const urgent = urgentPrice({ card: c, tiers: x.tiers, terms: x.terms }, settings);
    if (phase === 'design' && settings.batch === 'on' && !urgent) {
      cards.push(Object.assign(one, { box: 'api', door: 'batch', why: 'needs no person, not urgent: in one batch at half the price' }));
    } else {
      const why = urgent ? `urgent (${urgent}): at once, at the full price` : phase === 'build' ? 'a build needs the agent with its checkout: its own run' : 'the setting batch is off: its own run';
      cards.push(Object.assign(one, { box: 'api', door: 'workflow', why }));
    }
  }
  const batch = cards.filter((x) => x.door === 'batch').map((x) => x.number);
  const start = {
    workflows: cards.filter((x) => x.door === 'workflow').map((x) => ({ workflow: WORKFLOWS.runner.file, inputs: { card: String(x.number) } })),
    sweep: batch.length ? { workflow: WORKFLOWS.sweep.file, inputs: { cards: batch.join(' ') } } : null,
    sessions: cards.filter((x) => x.box === 'session').map((x) => ({ card: x.number, ref: x.ref, model: x.model.id, why: x.why })),
  };
  return { cards, start };
}

module.exports = { propose };
