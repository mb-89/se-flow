// The trailer by which a release is written from Git (SPEC R5.u): `Release-Note: <one sentence, what changes> (<ID>)` in the message of the commit
// that brings a card's work into the base, only where a person notices the change. The sentence is the card's Outcome. Shared.
'use strict';
const B = require('./body.js');

const KEY = 'Release-Note';

// The Outcome of a card in one line: its first sentence, whole, without the full stop; '' where it has none.
function outcome(body) {
  const lines = B.lines((B.chapter(body, 'Overview') || {}).inner || '');
  const i = lines.findIndex((l) => !l.inert && /^\s*Outcome:/.test(l.text));
  if (i < 0) return '';
  const end = lines.findIndex((l, k) => k > i && (!l.text.trim() || l.row || l.level));
  const text = lines.slice(i, end < 0 ? undefined : end).map((l) => l.text.trim()).join(' ').replace(/^Outcome:\s*/, '').replace(/\s+/g, ' ').trim();
  // A stop ends a sentence where the next word begins with a capital letter, and where it is no abbreviation.
  const m = /^.*?(?<!\b(?:e\.g|i\.e|etc|vs|z\.B|\p{Lu}))[.!?](?=\s+["'`(]?\p{Lu}|$)/u.exec(text);
  return (m ? m[0] : text).replace(/\.$/, '');
}

// The last paragraph of a merge's message: the note, and the authors of the branch, with no empty line between them, or Git reads neither.
function trailers({ body, id, seen, authors = [] }) {
  const said = seen && outcome(body);
  return [...(said ? [`${KEY}: ${said} (${id})`] : []), ...new Set(authors.map((a) => `Co-authored-by: ${a}`))].join('\n');
}

module.exports = { KEY, outcome, trailers };
