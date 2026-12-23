// Who waits for whom among the cards (SPEC R5.s). GitHub counts the open links of an issue in its lists
// (`issue_dependencies_summary`) and names them one issue at a time, from either end: `blocked_by` and `blocking`. One answer
// of a card that many wait for tells what the answers of all those would. So `next` names the answer that tells most, and it
// stops once each blocked card has as many open blockers as GitHub counts: for the cards of SE 55 answers instead of 104 of
// the one end, or 99 of the other. What no answer tells yet is null, never 0. Pure.
//
//   weigh({ cards, ins, outs, settled, all })
//     cards: Map key -> issue; the open ones count
//     ins: Map key -> { updated: the mark of the issue it was read for, blockers: [{ key, state }] }; outs: the same with `waiting`,
//       the cards that wait for this one
//     settled: Map key -> the counts for which the blockers of a card were all known; kept by the caller from one time to the next.
//       A blocker that closed is known before GitHub's list counts it, and no answer is asked for that
//     all: every card is in `cards`
//   -> { blockers: Map key -> the keys of its open blockers, as far as they are known,
//        flow(key) -> { buf, dep }: open cards that wait for this one alone, and all that wait for it, also through others,
//        next({ asked, going }) -> { end: 'in' | 'out', key } | null: the answer to ask for, the one that tells most, and that is not
//          in `asked`. `going`: the end that is asked right now. No two answers of one end tell the same link, so those go side by
//          side; for the other end `next` waits, and says null,
//        lacks(key): what this card waits for is to be asked of itself,
//        knows(key): its open blockers are all known }
'use strict';

const FIELD = { in: 'blocked_by', out: 'blocking' };
// How many open links GitHub counts at an end of an issue; null: it does not say.
const count = (i, end) => { const n = (i.issue_dependencies_summary || {})[FIELD[end]]; return n == null ? null : n; };
const counts = (i, end) => (i.issue_dependencies_summary || {})['total_' + FIELD[end]] + '|' + count(i, end);
// A new link does not change the update time, but it changes the counts: both are part of the mark.
const mark = (i, end) => i.updated_at + '|' + counts(i, end);

function weigh({ cards, ins, outs, settled, all }) {
  const isOpen = (l) => (cards.get(l.key) || l).state === 'open';
  const open = [...cards].filter(([, i]) => i.state === 'open');
  const fresh = (reads, end) => new Set(open.filter(([k, i]) => (reads.get(k) || {}).updated === mark(i, end)).map(([k]) => k));
  const inNow = fresh(ins, 'in'), outNow = fresh(outs, 'out');
  const waits = new Map([...cards.keys()].map((k) => [k, new Set(((outs.get(k) || {}).waiting || []).filter(isOpen).map((l) => l.key))]));
  const said = new Map();          // key -> the blockers whose own answer names it
  for (const [b] of open) for (const y of waits.get(b)) said.set(y, (said.get(y) || new Set()).add(b));

  const blockers = new Map(), lacks = new Map(), on = new Map();
  for (const [k, i] of open) {
    const n = count(i, 'in');
    if (!n) { settled.delete(k); continue; }
    const own = ((ins.get(k) || {}).blockers || []).filter(isOpen).map((l) => l.key);
    // Its own answer of now counts alone. An older one loses to the answer of now of the other end.
    const has = inNow.has(k) ? new Set(own) : new Set([...own.filter((b) => !outNow.has(b) || waits.get(b).has(k)), ...(said.get(k) || [])]);
    blockers.set(k, [...has]);
    if (has.size === n) settled.set(k, counts(i, 'in'));
    else if (!inNow.has(k) && settled.get(k) !== counts(i, 'in')) lacks.set(k, Math.abs(n - has.size));
    for (const b of has) { if (!on.has(b)) on.set(b, []); on.get(b).push(k); }
  }
  const whole = !!all && !lacks.size;

  // The open cards that wait for a card are all known.
  const told = (k) => whole || outNow.has(k) || count(cards.get(k), 'out') === (on.get(k) || []).length;
  const alone = (y) => (lacks.has(y) ? count(cards.get(y), 'in') : blockers.get(y).length) === 1;
  function flow(k) {
    const direct = on.get(k) || [];
    if (!cards.has(k)) return { buf: null, dep: null };
    if (!direct.length && count(cards.get(k), 'out') === 0) return { buf: 0, dep: 0 };
    const seen = new Set();
    let known = told(k);
    for (const stack = direct.slice(); stack.length;) { const y = stack.pop(); if (seen.has(y)) continue; seen.add(y); known = known && told(y); stack.push(...(on.get(y) || [])); }
    return { buf: told(k) ? direct.filter(alone).length : null, dep: known ? seen.size : null };
  }

  const changed = (k, end) => { const i = cards.get(k), was = (end === 'in' ? ins : outs).get(k); return !!was && count(i, end) > 0 && !was.updated.startsWith(i.updated_at + '|'); };
  function next({ asked = new Set(), going = '' } = {}) {
    let best = null;
    const offer = (end, key, n) => { const tells = n > 0 ? n + (end === going ? 0.5 : 0) : 0; if (tells > (best ? best.tells : 0) && !asked.has(end + ' ' + key)) best = { end, key, tells }; };
    if (lacks.size) for (const [k, i] of open) {
      if (lacks.has(k)) offer('in', k, lacks.get(k));
      if (!outNow.has(k)) offer('out', k, (count(i, 'out') || 0) - (on.get(k) || []).length);
    }
    // An answer of an issue that has changed since is asked again: a link may have taken the place of another one.
    for (const [k] of best ? [] : open) for (const end of ['in', 'out']) if (changed(k, end)) offer(end, k, 1);
    return best && (!going || best.end === going) ? { end: best.end, key: best.key } : null;
  }
  return { blockers, flow, next, lacks: (k) => lacks.has(k) || changed(k, 'in'), knows: (k) => !count(cards.get(k), 'in') || (blockers.has(k) && !lacks.has(k)) };
}

module.exports = { weigh, mark, count };
