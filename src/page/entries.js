// An entry of the outbox (SPEC R5.l): what it is, what it writes, and how the browser keeps the list of them. It sends nothing and draws
// nothing. The list outlives the page: a later page reads it, and an earlier one too, where the person goes back.
//
//   makeEntries({ acts, load, store })
//     acts: act-bless.js and its like; load() -> the text that the browser holds, or null; store(text) -> whether it kept it
//   make(given, title, now) -> a new entry. given: of answer.js
//   read() -> [entries]; write(entries) -> whether all are kept: for outbox.js
//   waitState(e)            -> the state in which its issue waited: 'wait-input' | 'wait-output'
//   planOf(e)               -> { from, act, opts, ov }: the label of that state, and the plan of its act
//   hasRecord(act)          -> whether an entry of that name writes a record, and not only a label
//
// An entry: { id, at, title, k: the issue's key, repo, number, act, tab, sha: of the text it answers, given: GitHub's time of its last change,
// and of a Bless or a Send back text, lines, notes, built }. On its way it gets: had, seen, words: the number of the comments, the time
// and the words before its record goes out; sent: the record stands; held: it did not go out at the first try; late: GitHub had a fault.
'use strict';
const R = require('../ref.js');
const { LABEL } = require('./labels.js');

function makeEntries({ acts, load, store }) {
  const actOf = (e) => acts.find((a) => a.entry === e.act);
  const waitState = (e) => (e.tab === 'output' ? 'wait-output' : 'wait-input');
  const kept = () => { try { const v = JSON.parse(load() || 'null'); return v == null ? [] : v; } catch (e) { return []; } };
  return {
    make: (given, title, now) => Object.assign({ title, id: given.k + '|' + now + '|' + Math.random().toString(36).slice(2, 7) }, given),
    // An earlier page wrote acts that this one has no more, and the keys as the repository was typed.
    read: () => kept().filter(actOf).map((e) => Object.assign(e, { k: R.make(e.repo, e.number) })),
    // With no room for all, those that it holds already stay, and one that is over goes.
    write(l) {
      if (store(JSON.stringify(l))) return true;
      const had = new Set(kept().map((e) => e.id));
      store(JSON.stringify(l.filter((e) => had.has(e.id))));
      return false;
    },
    waitState,
    planOf(e) { const from = LABEL[waitState(e)]; return Object.assign({ from }, actOf(e).plan(e, from)); },
    hasRecord: (act) => !acts.some((a) => a.entry === act && !a.record),
  };
}

module.exports = { makeEntries };
