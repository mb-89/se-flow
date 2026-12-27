// What the person gave to an issue becomes a refusal, a question, or an entry for the outbox (SPEC R5.g, R5.l). It writes nothing and
// draws nothing: what the screen does is in cockpit.js.
//
//   makeAnswer({ review, tabOf, hasSummary, builtOn })
//     review: the lines (lines.js); tabOf(issue) -> 'input' | 'output'; hasSummary(issue, tab): of a text of no template;
//     builtOn(k) -> the issues that stand on it
//   asks(act, k, issue, text, inMvp) -> null | { refusal } | { question }    at the tap, before the issue is read. issue: the one that the
//                                       person saw. It answers at once: a phone opens its keyboard only within the tap
//   at(k, words, open)               -> what the person has given so far. words: as they stand in the box; open: whether the box is open
//   wentOn(act, before, after)       -> null | { refusal }    two of at(): from the tap, and once the issue is read
//   entry(act, k, read, text)        -> { entry } | { refusal, waits } | { refusal, noSummary }    once it is read. read: { issue, repo }
//   mark(act, k, repo, issue)        -> the entry of Park and Unpark
//   act: act-bless.js, act-send-back.js, act-park.js
'use strict';
const FORWARD = require('../forward.js');
const sha256 = require('../sha256.js');
const { isWorkItem } = require('./page-checks.js');
const BLESS = require('./act-bless.js');

const noSummary = (tab) => 'No summary: this ' + (tab === 'output' ? 'design output' : 'design input') + ' has no "For the person" section. Send it back.';

function makeAnswer({ review, tabOf, hasSummary, builtOn }) {
  function asks(act, k, issue, text, inMvp) {
    const { ans } = review.linesOf(k, issue);
    if (act === BLESS) {
      try { FORWARD.split(text); } catch (e) { return { refusal: e.message }; }
      return null;
    }
    // A line that is sent back is a reason of its own. A decision that names no other option is changed by the words of the person alone.
    const mute = review.mute(k, issue), sent = Object.keys(ans).filter((id) => ans[id] === 'send-back');
    if (text || sent.some((id) => !mute.includes(id))) return null;
    const no = mute.filter((id) => sent.includes(id));
    return { question: no.length ? no.join(', ') + ' names no other option: say what you want in its place, then Send back again.'
      : inMvp ? 'A send back needs a reason: type it, or send back a line, then Send back again.' : 'Type the reason for the send back, then press Send back again.' };
  }
  const at = (k, words, open) => ({ words, open, lines: review.said(k) });
  // The person went on with the answer while the issue was read, or opened the box for a word: nobody knows whether they are done.
  // Nothing goes out, the words stay where they are, and the next tap sends all of them.
  function wentOn(act, before, after) {
    if (after.words === before.words && after.lines === before.lines && (before.open || !after.open)) return null;
    return { refusal: 'Nothing was sent: you went on with your answer while the issue was read. Press ' + act.name + ' again when it is done.' };
  }
  // The text that the answer is for, and GitHub's own time of its last change.
  const readAs = (tab, issue) => ({ tab, sha: sha256(issue.body), given: issue.updated_at });
  function entry(act, k, { issue, repo }, text) {
    const tab = tabOf(issue), { waits, lines, notes } = review.lineOpts(k, issue, act.id);
    if (waits.length) return { waits, refusal: review.waitText(k, issue, waits) };
    if (act === BLESS && !isWorkItem(issue.body) && !hasSummary(issue, tab)) return { noSummary: true, refusal: noSummary(tab) };
    return { entry: { k, repo, number: issue.number, act: act.entry, text, lines, notes, built: act !== BLESS && tab === 'output' ? builtOn(k) : [], ...readAs(tab, issue) } };
  }
  const mark = (act, k, repo, issue) => ({ k, repo, number: issue.number, act: act.entry, ...readAs(tabOf(issue), issue) });
  return { asks, at, wentOn, entry, mark };
}

module.exports = { makeAnswer, noSummary };
