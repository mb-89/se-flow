// What a hand-in keeps (SPEC R4.d): the cheapest way past a check must never be to delete what it checks. The points
// (choices, deviations, open points) of the card as it stood and of every hand-in the check refused since the last one
// that passed must be in the next hand-in, or a row must name what became of them. The same holds for the requirements
// in `serves`, and for the points in `inherited`. Shared: no node built-ins.
//
//   gaps(card, body, { comments, earlier })  the points that are gone without an answer, and what the hand-in adds that
//                                            hides a point from the person. earlier: the refused bodies of this run,
//                                            which no comment holds yet
//   record(bodies)                           the comment that keeps the points of refused bodies, newest last; '' for none.
//                                            Private data in them is what a hand-in may be refused for: it goes out as "…"
//   note(head, chapter, cells)               the same comment for one open point that came from outside
'use strict';
const { trusted, unmarked } = require('../card.js');
const template = require('./index.js');
const C = require('./checks.js');
const { clean } = require('../private.js');
const { inheritedOf, sourceOf } = require('../forward.js');

const { TEMPLATE } = C;
// How every comment that keeps points says so; what comes before it is the reason.
const KEEPS = 'The next hand-in keeps each one, or names it in a row of its Choices.';
const HEAD = `The check refused a hand-in with the points below. ${KEEPS}`;
const HANDED_IN = /^Handed in \(/;

// A row that says only "none" is no point.
const NONE = /^(none|n\/a|[-\u2013\u2014]*)\.?$/i;
const pointsOf = (body) => Object.values(C.workItem(body).chapters).flatMap((c) => c.points)
  // A row of Records goes when its record applies no more; what is missing there, records.js says.
  .filter((p) => TEMPLATE.heads[p.shape] && p.shape !== 'records' && p.cells.slice(1).some((x) => !NONE.test(x)));
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Whether a row of `now` says what became of the thing `id`. An open point that names another one is no answer to it.
function answered(now, id, shape) {
  const name = C.naming(id);
  return now.some((x) => (x.shape !== 'open points' || shape !== 'open points') && name.test(x.cells.slice(1).join(' | ')));
}

// Whether a row of `now` under the ID of `p` still says it: it holds each word of its text, so a text may go on.
const words = (t) => t.toLowerCase().match(/[\p{L}\p{N}_]+/gu) || [];
const says = (x, p) => { const all = words(x.cells.join(' ')); return words(p.text).every((w) => all.includes(w)); };

// The points of `before` that `now` neither holds nor answers. A point is the same by its text, else by its ID with its
// words, and a question is still one; each row of `now` stands for one point.
function gone(before, now) {
  const left = now.slice();
  const take = (f) => { const i = left.findIndex(f); if (i >= 0) left.splice(i, 1); return i >= 0; };
  const like = (x, p) => x.shape === p.shape && (C.isQuestion(x) || !C.isQuestion(p));
  return before.filter((p) => !take((x) => like(x, p) && same(x.text, p.text)))
    .filter((p) => !take((x) => like(x, p) && x.id === p.id && says(x, p)))
    .filter((p) => !answered(now, p.id, p.shape));
}

// The trusted comments since the last hand-in that passed: the person's answers to it, and the refused ones after it.
function since(comments) {
  const all = (comments || []).filter(trusted);
  return all.slice(all.findLastIndex((c) => HANDED_IN.test(c.body)) + 1);
}

const HOW = 'keep it, or answer it in a row of ### Choices, which the person can overturn: ';
const ON_CARD = 'on the card';
const TO_BUILDER = `; what is settled, or what the person would not notice, may go to ### ${TEMPLATE.builder} instead: - `;
function gaps(card, body, { comments = [], earlier = [] } = {}) {
  if (!C.isWorkItem(card.body)) return [];
  const now = pointsOf(body);
  // A choice may go to the list for the builder, by its ID, and so may a point of the card as it stood: the person is not asked about it, and the second
  // reader still reads it. A question of a refused hand-in may not: that would be the cheap way past the check.
  const builder = Object.values(C.workItem(body).chapters).map((c) => c.builder).join('\n');
  const mayMove = (p, where) => p.shape === 'choices' || (p.shape === 'open points' && where === ON_CARD);
  const moved = ([p, where]) => mayMove(p, where) && C.naming(p.id).test(builder);
  const news = since(comments);
  // A line the person answered is the person's to close. An answer to an earlier hand-in says nothing of this one.
  const said = C.lineAnswers(news);
  const refused = news.map((c) => String(c.body || '').replace(/\r\n/g, '\n')).filter((t) => t.includes(KEEPS));
  const lost = gone(pointsOf(card.body).filter((p) => !said[p.id]), now).map((p) => [p, ON_CARD])
    .concat([...refused, ...earlier.map(clean)].flatMap((b) => gone(pointsOf(b), now)).map((p) => [p, 'in a hand-in the check refused']));
  // What the hand-in has in its place, if anything.
  const fate = (p) => { const x = now.find((y) => y.shape === p.shape && y.id === p.id); return !x ? 'is gone' : says(x, p) ? 'asks the person no more' : 'says something else now'; };
  const out = lost.filter((x) => !moved(x)).map(([p, where]) => `point ${p.id} ("${p.text}") was ${where} and ${fate(p)}: ${HOW}| CH<n> | ${p.id}: <what you chose> | <the other option> | <why> |${mayMove(p, where) ? `${TO_BUILDER}${p.id}: <what you chose>` : ''}`);
  const serves = (b) => C.listOf(C.workItem(b).front.serves || []).map(String);
  for (const f of serves(card.body)) {
    if (!serves(body).includes(f) && !answered(now, f)) out.push(`\`serves\` held ${f} and does not any more: ${HOW}| CH<n> | ${f}: <what you chose> | <the other option> | <why> |`);
  }
  // An inherited point goes only with a word of its own, and a design answers each fix that a bless forwarded to it.
  const held = inheritedOf(body);
  for (const x of inheritedOf(card.body)) {
    const id = sourceOf(x) || x;
    if (!held.includes(x) && !answered(now, id)) out.push(`\`inherited\` held "${x}" and does not any more: ${HOW}| CH<n> | ${id}: <what you chose> | <the other option> | <why> |`);
  }
  if (card.state !== 'build') {
    for (const id of new Set(held.map(sourceOf).filter(Boolean))) {
      const fixes = held.filter((x) => sourceOf(x) === id);
      const rows = now.filter((x) => (x.shape === 'open points' || x.shape === 'choices') && answered([{ shape: '', cells: x.cells }], id)).length;
      if (rows < fixes.length) out.push(`the design answers ${rows} of the ${fixes.length} fix(es) that ${id} forwarded: ${fixes.map((x) => `"${x}"`).join(', ')}; remedy: a row for each in ### Choices or ### Open points that names ${id}`);
    }
  }
  // What would hide a point from the person. What the card had already is not this hand-in's.
  const had = pointsOf(card.body);
  for (const x of now) if (x.shape === 'open points' && x.disp && !had.some((p) => p.id === x.id && p.disp === x.disp)) out.push(`open point ${x.id}: disposition "${x.disp}" is not the worker's to write: the integrator or the person fills it; remedy: leave it empty`);
  const loose = (b) => C.workItem(b).loose;
  const old = loose(card.body).map((l) => l.text);
  for (const l of loose(body)) if (!old.includes(l.text)) out.push(`text under ### ${l.list} in ${l.chapter} is no row of its table, so the person does not see it as a point: "${l.text}"; remedy: write each point as a row, and other text above the list`);
  return [...new Set(out)];
}

function record(refused) {
  const bodies = refused.map(clean);
  const last = pointsOf(bodies[bodies.length - 1] || '');
  const points = bodies.slice(0, -1).reduce((all, b) => all.concat(gone(pointsOf(b), all)), last);
  if (!points.length) return '';
  return written(HEAD, points, C.workItem(bodies[bodies.length - 1] || '').template.chapters);
}

// The comment that keeps one open point of a chapter, which came while somebody works on the card or before its rework. head: why.
const note = (head, chapter, cells) => written(`${head} ${KEEPS}`, [{ chapter, shape: 'open points', cells }]);

function written(head, points, chapters = TEMPLATE.chapters) {
  const out = [head];
  for (const ch of chapters) {
    const lists = (ch.points || []).map((l) => [l, points.filter((p) => p.chapter === ch.name && p.shape === l.shape)]).filter(([, rows]) => rows.length);
    if (lists.length) out.push(`## ${ch.name}`);
    for (const [l, rows] of lists) {
      out.push(`### ${l.name}`, template.table(TEMPLATE.heads[l.shape], rows.map((p) => TEMPLATE.heads[l.shape].map((h, i) => (p.cells[i] || '').replace(/\|/g, '\\|')))).join('\n'));
    }
  }
  return unmarked(out.join('\n\n'));
}

module.exports = { gaps, record, note };
