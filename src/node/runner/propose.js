// The tool's proposal (PLAN.md "How the work runs", step 3): for each card a worker may pull now, the box and the
// batch, so the integrator only starts what the tool proposes. The order is pull's (`pull --as agent`).
//   - a card that may need a person: a cloud session, told which card to claim. "May need a person" is the
//     runner's box filter (box_may_take): the mark with-person, a run that stopped on it, sent back
//     sent_back_limit times in its phase, a build of a workflow file, a card of another repository;
//   - a design that is not urgent, when batch is on: one sweep (the batch, half the price);
//   - any other card: `either`. The integrator splits those evenly: it counts its live sessions and its running
//     runner workflows, and starts each in the box that has fewer (`how integrator`).
// The integrator gives a workflow its card as a workflow_dispatch input; the worker claims once it runs.
const pull = require('../../pull.js');
const { modelFor } = require('../../model.js');
const { urgentPrice } = require('./box.js');
const { WORKFLOWS } = require('./workflows.js');

function propose({ plan, settings }) {
  const o = pull.order({ role: 'agent', plan, settings });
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
    const urgent = urgentPrice({ card: c, tiers: x.tiers, terms: x.terms }, settings);
    if (phase === 'design' && settings.batch === 'on' && !urgent) {
      cards.push(Object.assign(one, { box: 'api', door: 'batch', why: 'needs no person, not urgent: in one batch at half the price' }));
      continue;
    }
    const why = urgent ? `urgent (${urgent}): at once` : phase === 'build' ? 'a build needs the agent with its checkout' : 'the setting batch is off';
    cards.push(Object.assign(one, { box: 'either', door: null, why: `${why}; a session or its own runner workflow, whichever has fewer running` }));
  }
  const batch = cards.filter((x) => x.door === 'batch').map((x) => x.number);
  const start = {
    sessions: cards.filter((x) => x.box === 'session').map((x) => ({ card: x.number, ref: x.ref, model: x.model.id, why: x.why })),
    sweep: batch.length ? { workflow: WORKFLOWS.sweep.file, inputs: { cards: batch.join(' ') } } : null,
    either: cards.filter((x) => x.box === 'either').map((x) => ({ card: x.number, ref: x.ref, model: x.model.id, workflow: { workflow: WORKFLOWS.runner.file, inputs: { card: String(x.number) } } })),
  };
  return { cards, start };
}

module.exports = { propose };
