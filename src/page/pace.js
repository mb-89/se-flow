// The person's pace (SPEC R5.h): how many cards they answered today in this browser, and how long the rest takes.
// Pure functions of a log of answers, [{ at: ms, n: cards }], oldest first.
'use strict';
const BREAK_MS = 5 * 60 * 1000;   // a longer gap is a break, not work
const ENOUGH = 3;                 // with fewer timed cards, the pace is a guess from the words
const WORDS_A_MIN = 200;
const KEEP = 200;

const add = (log, at, n) => log.concat({ at, n }).slice(-KEEP);
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
const today = (log, now) => log.filter((x) => sameDay(x.at, now)).reduce((t, x) => t + x.n, 0);

// Milliseconds for one card: the time between two answers, breaks left out, over the cards they answered; or null.
function perCard(log) {
  let ms = 0, n = 0;
  for (let k = 1; k < log.length; k++) {
    const gap = log[k].at - log[k - 1].at;
    if (gap >= 0 && gap <= BREAK_MS) { ms += gap; n += log[k].n; }
  }
  return n >= ENOUGH ? ms / n : null;
}
// The minutes for the cards that wait: at the person's pace, else at a normal reading pace.
function left(log, cards, words) {
  const ms = perCard(log);
  return { min: ms != null ? cards * ms / 60000 : words / WORDS_A_MIN, guess: ms == null };
}

module.exports = { add, today, perCard, left };
