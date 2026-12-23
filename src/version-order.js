// Where the person's answers stand among the versions of a card (SPEC R5.f). A row of `## Versions` has a day only. The
// comment of its hand-in has the time, and so has each answer. Shared: runs in node and in the browser.
//
//   order(rows, answers, comments)  the rows { date, event, by, .. } and the answers, oldest first, as one list. `answers`
//                                   are records of src/answers.js.
//   handIn(comment)                the match of a hand-in by a trusted author, [1] is the state the card came into; else falsy
// An answer stands above the version that waited when it was given. Where no comment tells that, it stands above the newest
// version it can belong to.
'use strict';
const { trusted } = require('./answers.js');
const { ownerOf } = require('./owner.js');

const HAND_IN = /^Handed in \((wait-input|wait-output)\)\./;
const handIn = (c) => trusted(c) && HAND_IN.exec(c.body || '');
const DAY = /^\d{4}-\d\d-\d\d$/;
const day = (time) => String(time || '').slice(0, 10);
// The step whose text waits: a design has no output, and a build no input.
const OTHER = { input: /^build$/i, output: /^design$/i };

// The time of each row whose hand-in is found, from the newest one back. A hand-in may bring no row, and a row may have no
// hand-in: so the owner, the step and the day (one off, for a clock in another zone) must fit.
function times(rows, comments) {
  const at = rows.map(() => null);
  // Once the tool fills By, a row without one is no hand-in. An older table has a model there, or nothing.
  const named = (r) => /:/.test(r.by || '');
  let i = rows.length - 1;
  for (let n = comments.length - 1; n >= 0 && i >= 0; n--) {
    const c = comments[n];
    const m = handIn(c);
    if (!m) continue;
    const owner = ownerOf(comments.slice(0, n));
    const fits = (r) => !(owner && (named(r) || (!r.by && rows.some(named))) && r.by !== owner) && !OTHER[m[1].slice(5)].test(r.event || '')
      && !(DAY.test(r.date || '') && Math.abs(Date.parse(r.date) - Date.parse(day(c.created_at))) > 864e5);
    let j = i;
    while (j >= 0 && !fits(rows[j])) j--;
    if (j < 0) continue;
    at[j] = Date.parse(c.created_at);
    i = j - 1;
  }
  return at;
}

function order(rows, answers, comments) {
  const at = times(rows, comments || []);
  // The index of the row below each answer, from the newest answer back. An answer ends the wait, so one with another text
  // before the next one is for an older version.
  const below = [];
  let next = null;
  for (const a of answers.slice().reverse()) {
    const t = Date.parse(a.c.created_at);
    let known = -1;
    at.forEach((x, i) => { if (x !== null && x <= t) known = i; });
    let i = rows.findIndex((r, n) => n > known && (at[n] !== null || (DAY.test(r.date || '') && r.date > day(a.c.created_at))));
    i = (i < 0 ? rows.length : i) - 1;
    if (next) i = Math.max(known, Math.min(i, next.i - (a.body_sha256 && a.body_sha256 === next.a.body_sha256 ? 0 : 1)));
    let fit = i;
    while (fit > known && OTHER[a.tab] && OTHER[a.tab].test(rows[fit].event || '')) fit--;
    if (fit >= 0) i = fit;
    next = { a, i };
    below.unshift(i);
  }
  const out = answers.filter((a, n) => below[n] < 0);
  rows.forEach((r, i) => out.push(r, ...answers.filter((a, n) => below[n] === i)));
  return out;
}

module.exports = { order, handIn };
