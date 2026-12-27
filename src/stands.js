// What stands still until the person does something (SPEC R5.p): the round names these cards with one sentence each, so that no
// card waits for an integrator that is not there. A design or an output that waits for its review is no such card, unless
// the tool asked something with it, or no person has read its design. Shared: runs in node and in the browser.
'use strict';
const engine = require('./engine.js');
const merge = require('./merge.js');
const pull = require('./pull.js');
const def = require('./definition.js');

const LATE_H = 6;

// The sentence, or ''. `card` of src/card.js, with its comments where they are read. `settings`: the project's.
function stands(card, settings, now = Date.now()) {
  if (card.kind !== 'card' || !card.open || !card.state) return '';
  const byHand = `Start a session for it in the Claude app, or start the workflow flow-runner by hand with card ${card.number}.`;
  if (card.state === 'wait-output') return merge.waitsFor(card.comments) || merge.again(card, settings) || merge.unread(card, settings);
  if (card.state === 'done') {
    const late = settings.merge === 'on' && Date.parse(card.updatedAt) < now - LATE_H * 3600000;
    return settings.merge !== 'on' ? 'It has its yes; merge its pull request (the setting merge is off).' : late ? `It has had its yes for more than ${LATE_H} hours, and is not merged: the last run of the workflow flow-merge says why.` : '';
  }
  if (engine.claimedStates.has(card.state)) return card.labels.includes(def.github.claim) ? '' : `A session holds it, and the tool cannot see whether that session still lives. If it has ended, tell the integrator, or run node flow.html release ${card.number} --owner with the owner its claim names.`;
  const to = engine.phaseOf(card);
  if (to && pull.filters.with_person(card, { settings })) return card.blockedBy.length ? '' : 'It is a step with you. Say in your session that you want to do it: that session claims it and works it with you.';
  const why = to && pull.forSession(card, to, settings);
  return why ? `No run takes its ${to} by itself: ${why.split(/[:;] a session/)[0]}. ${byHand}` : '';
}

module.exports = { stands };
