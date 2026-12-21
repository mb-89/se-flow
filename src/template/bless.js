// The bless records (SPEC R5.a, R4.b): the comment a person's bless or send-back writes, the part of the body it
// covers, and its hash. Ported from SE's cockpit (blessedPart, the answer comment) and tools/card_runner.py
// (blessed_part, blessed_as_it_stands). Shared: plain JS, no node built-ins, so the page writes the same record.
//
// The record is the first line of the comment: an HTML comment `<!-- se:answer {...} -- >` (without the space):
//   { v: 1, tab: 'input'|'output', act: 'bless'|'bless-with-changes'|'send-back'|'drop', body_sha256, part_sha256?,
//     lines?: { <row id>: act }, notes?: { <row id>: text } }
// The marker keeps SE's name, so the records SE's cards hold today stay readable.
'use strict';
const B = require('../body.js');
const sha256 = require('../sha256.js');
const template = require('./index.js');
const { isWorkItem, TEMPLATE } = require('./checks.js');

const MARK = 'se:answer';
const CLOSE = '--' + '>';

// The tab a waiting state answers: the design input or the design output.
const TAB = { 'wait-input': 'input', 'wait-output': 'output' };

// The template whose chapters a bless covers: the one the body names, else the work item's where the checks take the
// body for one; null for a body of no template.
const kindOf = (body) => template.kindOf(body) || (isWorkItem(body) ? TEMPLATE.name : null);

// The part of a body a bless of `tab` covers: for input the front matter and the template's input chapters; for
// output its output chapters. A body of no template is covered whole.
function blessedPart(body, tab) {
  const b = B.withoutFooter(body);
  const kind = kindOf(b);
  if (!kind) return b;
  const chapters = B.chapters(b);
  const out = (template.get(kind).blessed[tab] || []).flatMap((name) => chapters.filter((c) => B.same(c.name, name)).map((c) => c.text.trimEnd()));
  const front = tab === 'input' ? B.front(b).raw.trim() : '';
  return (front ? [front] : []).concat(out).join('\n\n');
}

const HUMAN = { bless: 'Blessed', 'bless-with-changes': 'Blessed with changes', 'send-back': 'Sent back', drop: 'Dropped' };
const PART = { input: 'design input', output: 'design output' };

// The comment of an answer. a: { tab, act, body, text?, lines?, notes? }.
function record(a) {
  const rec = { v: 1, tab: a.tab, act: a.act, body_sha256: sha256(a.body || '') };
  if (kindOf(a.body)) rec.part_sha256 = sha256(blessedPart(a.body, a.tab));
  if (a.lines && Object.keys(a.lines).length) rec.lines = a.lines;
  if (a.notes && Object.keys(a.notes).length) rec.notes = a.notes;
  const text = String(a.text || '').trim();
  return `<!-- ${MARK} ${JSON.stringify(rec)} ${CLOSE}\n**${HUMAN[a.act]}** (${PART[a.tab]})${text ? '\n\n' + text : ''}\n`;
}

// The record of a comment, or null; { bad: true } where the line cannot be read. `text` holds the person's words.
function parse(comment) {
  const body = String((comment && comment.body) || '').replace(/\r\n/g, '\n');
  const m = new RegExp('^<!-- ' + MARK + ' (\\{.*?\\}) ' + CLOSE + '\\n?').exec(body);
  if (!m) return null;
  try {
    return Object.assign(JSON.parse(m[1]), { text: body.slice(m[0].length).replace(/^\*\*[^*]+\*\*[^\n]*\n?/, '').trim() });
  } catch (e) {
    return { bad: true };
  }
}

// The newest record among the comments, or null.
function newest(comments) {
  for (const c of (comments || []).slice().reverse()) {
    const r = parse(c);
    if (r && !r.bad) return Object.assign(r, { by: (c.user && c.user.login) || null, at: c.created_at || null });
  }
  return null;
}

// The body without the Versions rows of escalations: an escalation logs a move, not a change of the text.
function withoutEscalations(body) {
  const at = B.lines(body);
  return body.split('\n').filter((l, i) => at[i].inert || !/^\| v\d+ \| [^|]* \| Escalated \|/.test(l)).join('\n');
}

// Whether a bless is of the body as it stands: the body has the hash of the text the person read, or the part the
// bless covers has the hash it names. A bless that names no hash (the integrator's) stands.
function standsFor(body, rec) {
  if (!rec || (rec.act !== 'bless' && rec.act !== 'bless-with-changes')) return false;
  const b = String(body || '');
  if (!rec.part_sha256 && !rec.body_sha256) return true;
  if (rec.body_sha256 && [b, withoutEscalations(b)].some((x) => sha256(x) === rec.body_sha256)) return true;
  return !!rec.part_sha256 && rec.part_sha256 === sha256(blessedPart(b, rec.tab || 'input'));
}

module.exports = { MARK, TAB, blessedPart, record, parse, newest, standsFor };
