// A change of the text by somebody else while a worker works on the issue (SPEC R4.e). The hand-in brings the whole text, so it would
// take that change away unseen. The gate keeps the change in a comment, which the worker reads; the hand-in then says which of its
// lines it lacks, for the person. Shared: no node built-ins.
//
//   note(before, after)     the comment of the gate; '' where no line differs
//   lost(comments, body)    { gone: [lines that came and are not in body], back: [lines that went and are in it again] }
'use strict';
const { trusted, ofTool } = require('../answers.js');
const { clean } = require('../private.js');

const HEAD = 'The text of this issue changed while somebody works on it. The hand-in keeps the change, or its comment names what is gone.';
const FENCE = '`'.repeat(5);
const linesOf = (t) => String(t || '').replace(/\r\n/g, '\n').split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());

function note(before, after) {
  const [was, now] = [linesOf(before), linesOf(after)];
  const rows = [...was.filter((l) => !now.includes(l)).map((l) => '- ' + l), ...now.filter((l) => !was.includes(l)).map((l) => '+ ' + l)];
  return rows.length ? [HEAD, '', FENCE + 'diff', clean(rows.join('\n')), FENCE].join('\n') : '';
}

function lost(comments, body) {
  const all = (comments || []).filter((c) => trusted(c) && ofTool(c));
  const mine = all.slice(all.findLastIndex((c) => /^Handed in \(/.test(c.body)) + 1).filter((c) => c.body.startsWith(HEAD));
  // The newest word on a line counts: one that came and went again is gone for good.
  const word = new Map();
  for (const c of mine) for (const l of c.body.replace(/\r\n/g, '\n').split(FENCE + 'diff\n').slice(1).join('').split('\n' + FENCE)[0].split('\n')) if (/^[+-] /.test(l)) word.set(l.slice(2), l[0]);
  const has = new Set(linesOf(body));
  const pick = (sign, there) => [...word].filter(([l, s]) => s === sign && has.has(l) === there).map(([l]) => l);
  return { gone: pick('+', false), back: pick('-', true) };
}

module.exports = { note, lost };
