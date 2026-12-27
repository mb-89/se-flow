// The act Bless of the page: what it is, once. The row, MVP, the lines, the keys and the outbox read it here.
//
//   id        its name in a button and in a record; entry: in the outbox; name: its word; own: the word on a decision that the worker made
//   said      how its records read; key: its key in MVP; record: whether it writes one
//   shows({ parked, noSummary })          whether a row has its button
//   waits(review, k, issue, unseen)       why it waits, or ''. review: the lines (lines.js); issue: the text that is read, or null
//   plan(e, wait) -> { act, opts, ov }    of an entry of the outbox: the act of src/acts.js with its options, and the labels by which the
//                                         page moves the card at once. wait: the label by which it waits
'use strict';
const { LABEL, PARKED, PROVISIONAL } = require('./labels.js');

const TO = { input: LABEL['input-blessed'], output: LABEL.done };
// It waits until the text of the card is there (SPEC R5.m): on MVP, and in an opened row. A folded row shows no text by design.
const UNSEEN = 'Its text is not here yet: bless it once you see it.';

module.exports = {
  id: 'bless', entry: 'bless', name: 'Bless', own: 'Keep', key: 'ArrowRight', record: true, UNSEEN,
  said: { bless: 'Blessed', 'bless-with-changes': 'Blessed with changes' },
  // Without a summary there is nothing to bless.
  shows: ({ noSummary }) => !noSummary,
  // Then it waits while a line waits (PS2.10 D2).
  waits(review, k, issue, unseen) {
    const ids = issue ? review.waits(k, issue) : [];
    return unseen ? UNSEEN : ids.length ? review.waitText(k, issue, ids) : '';
  },
  plan: (e, wait) => ({ act: 'bless', opts: { text: e.text, lines: e.lines, notes: e.notes },
    ov: { remove: [wait, PARKED].concat(e.tab === 'output' ? [PROVISIONAL] : []), add: [TO[e.tab]] } }),
};
