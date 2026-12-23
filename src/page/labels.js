// The labels the page reads and writes, from flow.json through src/card.js (card A2): each state's first label is
// the one the page writes, the others are older names of the same state; each mark has its label; `github.card` marks
// a card. The iteration label is of src/streams.js: flow.json has milestones, not iterations.
'use strict';
const def = require('../definition.js');
const card = require('../card.js');

// { stateId: label } of every state with a label.
const LABEL = Object.fromEntries(def.states.map((s) => [s.id, card.labelOf(s.id)]).filter(([, l]) => l));
// An older name of a state label: the same state, for good; the page never writes it (SE CP1.7).
const OLD_NAMES = Object.fromEntries(def.states.flatMap((s) => s.labels.slice(1).map((l) => [l, s.labels[0]])));

module.exports = {
  LABEL,
  OLD_NAMES,
  // The page shows only issues with this label: a card.
  PACKAGE: def.github.card,
  // A milestone: no card of the page; the order of the work goes by it.
  MILESTONE: def.github.milestone,
  // A waiting card the person set aside. Not a state: the agents see no change.
  PARKED: card.labelOf('parked'),
  // The person marked it urgent: it goes first, with every open card on its path.
  URGENT: card.labelOf('urgent'),
  // The next phase needs the person while it runs.
  WITH_PERSON: card.labelOf('with-person'),
  // Built ahead of the bless of its design, or on work that is not merged (SPEC R5.y).
  PROVISIONAL: card.labelOf('provisional'),
  // The states in which a card waits for the person.
  PERSONS: def.states.filter((s) => s.person).map((s) => card.labelOf(s.id)),
  // Built before the person blessed its design. The name stands here only until flow.json has the mark.
  PROVISIONAL: (def.marks.provisional || { label: 'se:provisional' }).label,
  // The iteration: ITER + a number (SE's).
  ITER: require('../streams.js').ITER,
};
