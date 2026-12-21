// The labels the page reads and writes, from flow.json (card A2's mapping): each state's first label is the one the
// page writes, the others are older names of the same state; each mark has its label; `github.card` marks a card.
// Where flow.json has no mapping, SE's labels, as the cockpit had them. The iteration label is SE's: flow.json has no
// iterations, only milestones.
'use strict';
const def = require('../definition.js');

// SE's labels of the states the cockpit knew. `done` is SE's se:output-blessed: blessed, waiting for the merge.
const SE_LABELS = { design: 'se:design', 'wait-input': 'se:wait-input', 'input-blessed': 'se:input-blessed', build: 'se:build', 'wait-output': 'se:wait-output', 'sent-back': 'se:sent-back', done: 'se:output-blessed' };
const mapped = def.states.some((s) => Array.isArray(s.labels));

// { stateId: label } of every state with a label.
const LABEL = mapped ? Object.fromEntries(def.states.filter((s) => s.labels && s.labels.length).map((s) => [s.id, s.labels[0]])) : SE_LABELS;
// An older name of a state label: the same state, for good; the page never writes it (SE CP1.7).
const OLD_NAMES = mapped
  ? Object.fromEntries(def.states.flatMap((s) => (s.labels || []).slice(1).map((l) => [l, s.labels[0]])))
  : { 'se:accepted': LABEL.done };
const mark = (id, fallback) => (def.marks && def.marks[id] && def.marks[id].label) || fallback;

module.exports = {
  LABEL,
  OLD_NAMES,
  // The page shows only issues with this label: a card.
  PACKAGE: (def.github && def.github.card) || 'se:package',
  // A waiting card the person set aside. Not a state: the agents see no change.
  PARKED: mark('parked', 'se:parked'),
  // The next phase needs the person while it runs.
  WITH_PERSON: mark('with-person', 'se:with-person'),
  // The iteration: ITER + a number (SE's).
  ITER: 'se:iter-',
};
