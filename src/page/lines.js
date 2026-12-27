// The lines of an issue's review, and what the person said to each (SPEC R5.g, PS2.10). The answers stay here, by the ID of the line,
// until the answer to the issue writes them. An answer and its note are for the text that the person read: with another text of the
// line, they are gone. It alone writes them: what linesOf gives is to read, and goes back in for a change. It draws nothing.
//
//   reviewLines({ labelsOf, isProvisional, recordsOf, repoOf })
//     labelsOf(issue) -> [labels]; isProvisional(issue); recordsOf(repo) -> the decision records, or null; repoOf(k) -> its repository
//   linesOf(k, issue)            -> { ans: {ID: 'bless'|'send-back'}, notes: {ID: text}, open: Set of open line IDs, body, says }
//   press(lines, id, act)        a press on Bless or Send back of a line; a second one takes it back
//   write(lines, id, text), box(lines, id, on), fold(lines, id, on)   its note; its comment box, which leaves no empty note; its details
//   unfoldOnce(k, issue, ids)   these lines stand open at first, once for each text
//   reviewed(repo, issue)        -> the generated bottom line; isDecision(line, issue), otherOf(line): a choice of a provisional build
//   waits(k, issue)              -> the IDs that keep Bless back; waitText(k, issue, ids) says why
//   mute(k, issue)               -> the IDs of the decisions that only the words of the person can change, and that have none
//   lineOpts(k, issue, act)      -> { waits } | { waits: [], lines, notes }, for the record of an answer
//   add(k, id, says, words)      -> its note with more words at the end, or null where the line has another text than `says` by now
//   says(k, id)                  -> the text of a line that was read, or null
//   given(k), forget(k)          whether a line has an answer; the answer is written
//   notesOf(k)                   -> {ID: text}, the notes as they stand
//   said(k)                      -> the answers and the notes as they stand, as one text to compare; it changes nothing
//   kept(), take(list)           what a restart needs
'use strict';
const CHECKS = require('./page-checks.js');
const RECORDS = require('../template/records.js');
const { reviewOf } = require('../card.js');
const { NOT_SAID } = require('../provisional.js');

function reviewLines({ labelsOf, isProvisional, recordsOf, repoOf }) {
  const lineState = new Map();     // key -> what linesOf gives
  function linesOf(k, issue) {
    if (!lineState.has(k)) lineState.set(k, { ans: {}, notes: {}, open: new Set(), body: null, says: {} });
    const ls = lineState.get(k);
    if (ls.body !== issue.body) {
      const says = CHECKS.sayings(issue.body);
      for (const x of [ls.ans, ls.notes]) for (const id of Object.keys(x)) if (says[id] !== ls.says[id]) delete x[id];
      Object.assign(ls, { body: issue.body, says, asked: false });
    }
    return ls;
  }
  function press(ls, id, act) { if (ls.ans[id] === act) delete ls.ans[id]; else ls.ans[id] = act; }
  function write(ls, id, text) { ls.notes[id] = text; }
  const says = (k, id) => ((lineState.get(k) || { says: {} }).says[id] ?? null);
  function add(k, id, was, words) {
    if (was == null || says(k, id) !== was) return null;
    const { notes } = lineState.get(k);
    notes[id] = [notes[id], words].filter((x) => x && x.trim()).join(' ');
    return notes[id];
  }
  function box(ls, id, on) { if (on) { if (!(id in ls.notes)) ls.notes[id] = ''; } else if (!ls.notes[id]) delete ls.notes[id]; }
  function fold(ls, id, on) { if (on) ls.open.add(id); else ls.open.delete(id); }
  function unfoldOnce(k, issue, ids) { const ls = linesOf(k, issue); if (!ls.asked) for (const id of ids) ls.open.add(id); ls.asked = true; }
  function reviewed(repo, issue) {
    const review = reviewOf(labelsOf(issue));
    return CHECKS.bottomLine(CHECKS.workItem(issue.body), review, review === 'implementation' ? [] : RECORDS.missing(issue, issue.body, recordsOf(repo)));
  }
  const all = (k, issue) => reviewed(repoOf(k), issue).lines;
  // A decision of a provisional build is kept, or changed to its other option, with one tap. Where it names no other, the person says what they want.
  const isDecision = (l, issue) => l.shape === 'choices' && isProvisional(issue);
  const otherOf = (l) => (l.instead && l.instead.trim() !== NOT_SAID ? l.instead : '');
  const waits = (k, issue) => (CHECKS.isWorkItem(issue.body) ? CHECKS.blockers(all(k, issue), linesOf(k, issue).ans) : []);
  // Lines that have no answer, and those that the person sent back.
  function waitText(k, issue, ids) {
    const { ans } = linesOf(k, issue);
    const sent = ids.filter((id) => ans[id] === 'send-back'), none = ids.filter((id) => !sent.includes(id));
    const own = all(k, issue).filter((l) => isDecision(l, issue)).map((l) => l.id);
    const [bless, back] = ids.every((id) => own.includes(id)) ? ['keep', 'change'] : ['bless', 'send back'];
    return [none.length ? 'Waits for ' + none.join(', ') + ': ' + bless + ' or ' + back + ' each line first.' : '',
      sent.length ? 'You ' + (back === 'change' ? 'change ' : 'send back ') + sent.join(', ') + ': press Send back for the whole issue, or ' + bless + ' ' + (sent.length > 1 ? 'them' : 'it') + '.' : ''].filter(Boolean).join(' ');
  }
  function mute(k, issue) {
    if (!CHECKS.isWorkItem(issue.body)) return [];
    const { notes } = linesOf(k, issue);
    return all(k, issue).filter((l) => isDecision(l, issue) && !otherOf(l) && !(notes[l.id] || '').trim()).map((l) => l.id);
  }
  // A work item: Bless only when no line waits; the answer names each line (D2, D3).
  function lineOpts(k, issue, act) {
    if (!CHECKS.isWorkItem(issue.body)) return { waits: [] };
    const list = all(k, issue);
    const ls = linesOf(k, issue);
    if (act !== 'send-back') { const ids = CHECKS.blockers(list, ls.ans); if (ids.length) return { waits: ids }; }
    const lines = {}, notes = {};
    for (const l of list) {
      if (act !== 'send-back' || ls.ans[l.id]) lines[l.id] = ls.ans[l.id] || 'bless';
      const other = isDecision(l, issue) && ls.ans[l.id] === 'send-back' && otherOf(l) ? 'Take the other option: ' + l.instead : '';
      const note = (ls.notes[l.id] || '').trim() || other;
      if (note) notes[l.id] = note;
    }
    return { waits: [], lines, notes };
  }
  const some = (x) => Object.keys(x).length > 0;
  return {
    linesOf, press, write, add, says, box, fold, unfoldOnce, reviewed, isDecision, otherOf, waits, waitText, mute, lineOpts,
    given: (k) => lineState.has(k) && some(lineState.get(k).ans),
    said: (k) => { const { ans, notes } = lineState.get(k) || { ans: {}, notes: {} }; return JSON.stringify([ans, notes]); },
    notesOf: (k) => (lineState.get(k) || { notes: {} }).notes,
    forget: (k) => { lineState.delete(k); },
    kept: () => [...lineState].filter(([, l]) => some(l.ans) || some(l.notes)).map(([k, l]) => [k, { ans: l.ans, notes: l.notes, says: l.says }]),
    take: (list) => { for (const [k, l] of list) lineState.set(k.toLowerCase(), Object.assign({ open: new Set(), body: null }, l)); },
  };
}

module.exports = { reviewLines };
