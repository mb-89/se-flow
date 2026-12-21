// The labels the page reads and writes. A state's label comes from flow.json's label mapping (card A2) when it has
// one; until then the page uses SE's labels, as the cockpit did. The other labels are not states: the package mark,
// the iteration and the park mark (SE CP1.3).
'use strict';
const def = require('../definition.js');

// SE's labels of the states the cockpit knew. `done` is SE's se:output-blessed: blessed, waiting for the merge.
const SE_LABELS = { design: 'se:design', 'wait-input': 'se:wait-input', 'input-blessed': 'se:input-blessed', build: 'se:build', 'wait-output': 'se:wait-output', 'sent-back': 'se:sent-back', done: 'se:output-blessed' };

// flow.json's mapping, as { stateId: label }, or null.
function mapping() {
  const m = def.labels || (def.mapping && def.mapping.labels);
  if (!m || typeof m !== 'object') return null;
  const ids = def.states.map((s) => s.id);
  const pairs = Array.isArray(m) ? m.map((x) => [x.state, x.label]) : Object.entries(m).map(([a, b]) => (ids.includes(a) ? [a, b] : [b, a]));
  return Object.fromEntries(pairs.filter(([id, l]) => ids.includes(id) && typeof l === 'string'));
}

const LABEL = Object.assign({}, SE_LABELS, mapping() || {});
// An older name of a state label: the same state, for good; the page never writes it (SE CP1.7).
const OLD_NAMES = { 'se:accepted': LABEL.done };

module.exports = {
  LABEL,
  OLD_NAMES,
  // The page shows only issues with this label.
  PACKAGE: 'se:package',
  // A waiting card the person set aside. Not a state: the agents see no change.
  PARKED: 'se:parked',
  // The iteration: ITER + a number.
  ITER: 'se:iter-',
  // The next phase needs the person while it runs (flow.json's mark with-person).
  WITH_PERSON: 'se:with-person',
};
