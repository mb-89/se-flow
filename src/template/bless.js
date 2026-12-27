// The bless records (SPEC R5.a, R4.b): the comment a person's bless or send-back writes, the part of the body it
// covers, and its hash. Ported from SE's cockpit (blessedPart, the answer comment) and tools/card_runner.py
// (blessed_part, blessed_as_it_stands). Shared: plain JS, no node built-ins, so the page writes the same record.
//
// The record is the first line of the comment: an HTML comment `<!-- se:answer {...} -- >` (without the space):
//   { v: 1, tab: 'input'|'output', act: 'bless'|'bless-with-changes'|'send-back'|'take-back'|'drop', body_sha256, part_sha256?,
//     chat?: { session, at } of a word in the chat that a session entered: whose record holds it, and when it was typed (src/chat-yes.js);
//     lines?: { <row id>: act }, notes?: { <row id>: text }, forwards?: [{ to, fix }],
//     rows?: of a send back by the tool after a yes: rowsOf the text that had the yes; conflict?: true where it
//     conflicts with the base; stands?: of a yes by the tool: the id
//     of the comment with the yes of the person that it goes on with; reader?: of a yes by the tool: the second agent that read the
//     output in place of the person (the setting judgement);
//     design?: the hash of the design that an output's bless covers too }
// The marker keeps SE's name, so the records SE's cards hold today stay readable. src/answers.js reads it.
'use strict';
const B = require('../body.js');
const sha256 = require('../sha256.js');
const template = require('./index.js');
const { isWorkItem, sayings, TEMPLATE } = require('./checks.js');
const answers = require('../answers.js');
const { MARK } = answers;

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

const HUMAN = { bless: 'Blessed', 'bless-with-changes': 'Blessed with changes', 'send-back': 'Sent back', drop: 'Dropped', 'take-back': 'Yes taken back' };
// How a word of the person in the chat reads, which a session entered (SPEC R5.ah).
const CHAT = ' in the chat';
const PART = { input: 'design input', output: 'design output', both: 'design, its decisions and the output' };

// How the tool's own records read. They are no word of the person: `by` says so to every reader.
const TOOL = { bless: 'Passed by the tool', 'send-back': 'Sent back by the tool' };

// What a text says, as short hashes: each row and point by its ID, and under `design` the part that a bless of the input covers.
// A later text is compared with it, for GitHub gives no old text of an issue.
const short = (t) => sha256(t).slice(0, 16);
const rowsOf = (body) => ({ design: short(blessedPart(body, 'input')), ...Object.fromEntries(Object.entries(sayings(body)).filter(([id]) => /^\w+$/.test(id)).map(([id, t]) => [id, short(t)])) });

// The comment of an answer. a: { tab, act, body, text?, lines?, notes?, forwards?, by?, rows?, conflict?, stands?, both?, built? }. `by`: 'tool' for the
// tool's own. `both`: the yes to a provisional output is one to its design too. `built`: the issues that stand on work that is sent back.
function record(a) {
  const rec = { v: 1, tab: a.tab, act: a.act, ...(a.by ? { by: a.by } : {}), ...(a.chat ? { chat: a.chat } : {}), body_sha256: sha256(a.body || '') };
  if (kindOf(a.body)) rec.part_sha256 = sha256(blessedPart(a.body, a.tab));
  if (a.lines && Object.keys(a.lines).length) rec.lines = a.lines;
  if (a.notes && Object.keys(a.notes).length) rec.notes = a.notes;
  if (a.rows) rec.rows = a.rows;
  if (a.conflict) rec.conflict = true;
  if (a.stands) rec.stands = a.stands;
  if (a.reader) rec.reader = a.reader;
  if (a.forwards && a.forwards.length) rec.forwards = a.forwards;
  const both = a.both && a.act !== 'send-back' && a.act !== 'drop';
  if (both) rec.design = sha256(blessedPart(a.body, 'input'));
  const built = a.built && a.built.length ? `; built on it, so look at them too: ${a.built.join(', ')}` : '';
  if (a.by === 'session' && a.number && !answers.heard({ ...a, text: a.text }, a.number)) throw new Error(`a session's yes to the output of #${a.number} holds no word of the person about it; expected what they said, in quotation marks, and #${a.number}; remedy: ask the person, or let them bless it on the page`);
  const text = [...(a.forwards || []).map((f) => `Forwarded to ${/^\d/.test(f.to) ? '#' : ''}${f.to}: ${f.fix}`), String(a.text || '').trim()].filter(Boolean).join('\n\n');
  return `<!-- ${MARK} ${JSON.stringify(rec).replace(/[<>]/g, (c) => (c === '<' ? '\\u003c' : '\\u003e'))} ${CLOSE}\n**${(a.by === 'tool' ? TOOL : HUMAN)[a.act]}${a.chat ? CHAT : ''}** (${PART[both ? 'both' : a.tab]}${built})${text ? '\n\n' + text : ''}\n`;
}

// The body without the Versions rows of escalations: an escalation logs a move, not a change of the text.
function withoutEscalations(body) {
  const at = B.lines(body);
  return body.split('\n').filter((l, i) => at[i].inert || !/^\| v\d+ \| [^|]* \| Escalated \|/.test(l)).join('\n');
}

// Whether an answer is of the body as it stands: the body has the hash of the text the person read, or the part the
// answer covers has the hash it names.
function fits(body, rec) {
  const b = String(body || '');
  if (rec.body_sha256 && [b, withoutEscalations(b)].some((x) => sha256(x) === rec.body_sha256)) return true;
  return !!rec.part_sha256 && rec.part_sha256 === sha256(blessedPart(b, rec.tab || 'input'));
}
// Whether a bless stands: it fits the body. One that names no hash (the integrator's) stands too.
function standsFor(body, rec) {
  if (!rec || (rec.act !== 'bless' && rec.act !== 'bless-with-changes')) return false;
  return (!rec.part_sha256 && !rec.body_sha256) || fits(body, rec);
}

// Whether the yes of the person to the design holds now (SE's F56.b): from their bless on, until the issue goes back to its design.
// An issue that was sent back from its result keeps it. comments: of the issue, or null where they are not read.
const HELD = ['input-blessed', 'build', 'wait-output', 'done'];
function heldBy(comments, state) {
  const all = answers.records(comments).filter((r) => !r.bad);
  const input = all.filter((r) => r.tab === 'input').pop();
  const last = all[all.length - 1];
  return input && (HELD.includes(state) || (state === 'sent-back' && last.tab === 'output')) ? input : null;
}

// The yes that keeps the design as it is, of the person or of the rule, or null: what "take back" ends.
const heldYes = (comments, state) => { const r = heldBy(comments, state); return r && /^bless/.test(r.act) ? r : null; };
// Whether the newest answer took that yes back.
const takenBack = (comments) => (answers.newest(comments) || {}).act === 'take-back';

// Whether the text from `before` to `after` changes what the person said yes to, while that yes holds: null, or the refusal. A yes that
// did not fit the text before freezes nothing, and neither does one that names no hash.
function frozenChange(before, after, comments, state) {
  const yes = heldBy(comments, state);
  if (!yes || !(yes.part_sha256 || yes.body_sha256) || !standsFor(before, yes) || standsFor(after, yes)) return null;
  // An old yes names the whole text alone: then its part is compared.
  if (!yes.part_sha256 && blessedPart(before, 'input') === blessedPart(after, 'input')) return null;
  return 'the front matter, the Overview or the Design is not as the person blessed it; expected the blessed text until the issue goes back to its design (input.frozen); remedy: keep that text, and write what differs as a row of Deviations in the Implementation; where the design itself is wrong, the person opens the issue in the List of the page and taps "Take back the yes"';
}

module.exports = { TAB, blessedPart, rowsOf, record, fits, standsFor, heldYes, takenBack, frozenChange };
