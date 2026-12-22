// The answers a card holds: the one reader of the records in its comments (SPEC R5.a). A record is the person's answer
// comment (src/template/bless.js writes it), or the integrator's bless, a plain comment that starts with its words. It
// counts only from a trusted writer: on a public repository anybody can write a comment with the marker.
// Shared: runs in node and in the browser.
//
//   trusted(item)      whether the writer of an issue or a comment counts: flow.json's associations and bots
//   parse(comment)     the record of a comment, whoever wrote it, or null: { v, tab, act, lines?, notes?, ..hashes, text },
//                      { bad: true } where its line cannot be read, or { integrator: true, tab, act, text }
//   records(comments)  the records of trusted writers, oldest first, each with its comment as `c`
//   newest(comments)   the newest of them that can be read, or null
//   last(comments)     the newest record as it was written, also a take back, or null
'use strict';
const { github: gh } = require('./definition.js');

const MARK = 'se:answer';
const RECORD = new RegExp('^<!-- ' + MARK + ' (\\{.*?\\}) -{2}>\\n?');
// Older comments of the integrator start with SE's old text; they count the same, for good.
const INTEGRATOR = 'Blessed by the integrator';
const OLD_INTEGRATOR = 'Accepted by the integrator (DEC-U76)';

const trusted = (item) => gh.trusted.includes(item.author_association) || gh.bots.includes((item.user || {}).login);

function parse(comment) {
  const body = String((comment && comment.body) || '').replace(/\r\n/g, '\n');
  if (body.startsWith(OLD_INTEGRATOR) || (body.startsWith(INTEGRATOR) && !/^\w/.test(body.slice(INTEGRATOR.length)))) {
    return { act: 'bless', tab: 'input', integrator: true, text: body.trim() };
  }
  const m = RECORD.exec(body);
  if (!m) return null;
  try {
    return Object.assign(JSON.parse(m[1]), { text: body.slice(m[0].length).replace(/^\*\*[^*]+\*\*[^\n]*\n?/, '').trim() });
  } catch (e) {
    return { bad: true };
  }
}

// An answer the person took back counts no more: its record and the one that takes it back leave the list together.
function records(comments) {
  const out = [];
  for (const c of (comments || []).filter(trusted)) {
    const r = parse(c);
    if (r && r.act === 'take-back') out.pop();
    else if (r) out.push(Object.assign(r, { c }));
  }
  return out;
}
const newest = (comments) => records(comments).filter((r) => !r.bad).pop() || null;

// The newest record as it was written, also one that takes an answer back: what the card heard last.
const last = (comments) => (comments || []).filter(trusted).map((c) => ({ c, r: parse(c) })).filter((x) => x.r).map((x) => Object.assign(x.r, { c: x.c })).pop() || null;

module.exports = { MARK, trusted, parse, records, newest, last };
