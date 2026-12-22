// The decision records of a project (SPEC R4.e): which of them apply to a design, and what its list ### Records must say of
// them. The setting `records` names the files; without it nothing here is asked. Shared: no node built-ins.
//
//   recordsOf(text)            the records of a file: [{ id, title, text, applies: [entry], holds }]
//   recordsFor(front, records) those that apply to the issue with this front matter: [{ record, words }], with the words that matched
//   rowsOf(body)               the rows of the list, each with `ids`, the records it names
//   recordsOn(card, body, given)  the same for a card
//   idsOf(text)               the IDs of records in a text
//   gaps(card, body, given)    what the hand-in of a design is refused for. given: { files, records }
//   missing(card, body, given)  the lines that the page adds for the records that such a list leaves out, [] where there is no list
//   unchanged(card, body, given, text)  why a build may not come in whose design replaces a record: `text`, the files on its
//                              branch, does not say so; or ''
'use strict';
const B = require('../body.js');
const C = require('./checks.js');
const { records: [KEPT, REPLACED] } = require('./work-item.js');

const LIST = '### Records';
const ID = /\bDEC-[A-Za-z0-9]+(?:\.[A-Za-z0-9]+)*/g;
// The text of the bullet `name`, over its lines, or ''.
const bullet = (text, name) => ((new RegExp(`^- \\*\\*${name}:\\*\\*([^\\n]*(?:\\n[ \\t]+(?![-*] )\\S[^\\n]*)*)`, 'm').exec(text) || [])[1] || '').replace(/\s+/g, ' ').trim();
const entries = (text) => text.split(/[,;]/).map((x) => x.trim().replace(/\.$/, '')).filter((x) => x && !/^none$/i.test(x));

function recordsOf(text) {
  const parts = [];
  for (const l of B.lines(String(text || ''))) {
    if (!l.inert && l.level && l.level <= 3) parts.push({ record: l.level === 3 && l.name.startsWith('DEC-'), lines: [] });
    if (parts.length) parts[parts.length - 1].lines.push(l.text);
  }
  return parts.filter((p) => p.record).map(({ lines }) => {
    const [title] = lines;
    const x = lines.join('\n');
    // An old record names its element, and nothing else.
    return { id: title.match(ID)[0], title, text: x.trim(), applies: entries(bullet(x, 'Applies to')).concat(entries(bullet(x, 'Element'))), holds: !/\(replaced by\b/.test(title) };
  });
}

const quoted = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Whether a text holds `x` as a word of its own: LN2 is neither in LN2.9 nor in DEC-LN2.
const holds = (text, x, flags) => !!x && new RegExp(`(?<![\\w.-])${quoted(x)}(?![\\w-]|\\.\\d)`, flags).test(text);
const RANGE = /(?<![\w.-])([A-Za-z]+)(\d+)(?:\.(\d+))? to \1(\d+)(?:\.(\d+))?(?![\w-])/g;
function inRange(entry, letters, group, nr) {
  const at = group * 1e6 + nr;
  return [...entry.matchAll(RANGE)].some(([, l, g1, n1 = 0, g2, n2 = 1e6 - 1]) => l === letters && at >= g1 * 1e6 + Number(n1) && at <= g2 * 1e6 + Number(n2));
}

function recordsFor(front, records) {
  const id = String(front.id || '');
  const [, group = String(front.group || ''), letters = '', g = 0, n = 0] = /^(([A-Za-z]+)(\d+))(?:\.(\d+))?/.exec(id) || [];
  // An entry of `where` may start with a repository and end with a note.
  const where = C.listOf(front.where).map((x) => String(x).replace(/^[\w.-]+\/[\w.-]+: */, '').replace(/ *\([^)]*\)$/, ''));
  const every = new RegExp(`^every (card|issue|package|element|module${front.kind ? `|${quoted(String(front.kind))}` : ''})\\b`, 'i');
  const names = (e) => holds(e, id) || holds(e, group) || (letters && (inRange(e, letters, Number(g), Number(n)) || e.replace(/\s*\(.*$/, '') === letters))
    || holds(e, String(front.element || ''), 'i') || every.test(e)
    || [...e.matchAll(/`([^`]+)`/g)].some(([, p]) => where.some((w) => w === p || w.endsWith(`/${p}`)) || C.inWhere(p, where));
  return records.filter((r) => r.holds).map((record) => ({ record, words: record.applies.length ? record.applies.find(names) : 'it does not say what it applies to' })).filter((x) => x.words);
}

const idsOf = (text) => text.match(ID) || [];
const rowsOf = (body) => ((C.workItem(body).chapters.Design || {}).points || []).filter((p) => p.shape === 'records').map((p) => ({ ...p, ids: idsOf(p.text) }));

// The records that apply to a card with this body.
const recordsOn = (card, body, { records }) => recordsFor({ ...C.workItem(body).front, id: require('../acts.js').idOf({ ...card, body }) }, records);

function left(card, body, given) {
  const said = rowsOf(body).flatMap((r) => r.ids);
  return recordsOn(card, body, given).filter((x) => !said.includes(x.record.id));
}

// A design with no list was handed in before the rule, and nothing is asked of it.
const listed = (body) => C.workItem(body).tables.some((t) => t.shape === 'records');
const missing = (card, body, given) => (given && listed(body) ? left(card, body, given) : [])
  .map(({ record, words }, i) => ({ kind: 'point', shape: 'records', id: record.id, ids: [record.id], text: `${record.title.replace(/^\S+ \S+ */, '')}: this record applies, and the list does not name it`, missing: words, seq: 1e6 + i }));

function gaps(card, body, { files, records }) {
  if (!C.isWorkItem(body)) return [];
  const rows = rowsOf(body);
  const out = [];
  for (const { id, ids } of rows) {
    for (const x of ids) {
      const r = records.find((y) => y.id === x);
      if (!r) out.push(`${id} names ${x}, and ${files.join(', ')} has no such record; remedy: name one that is there`);
      else if (!r.holds) out.push(`${id} names ${x}, which no longer holds ("${r.title}"); remedy: name the record that replaced it, or take the row out`);
    }
  }
  for (const { record, words } of left(card, body, { records })) {
    out.push(`record ${record.id} applies to this design ("${words.slice(0, 80)}"): name it under ${LIST}, as ${KEPT} or ${REPLACED}`);
  }
  return out;
}

const replaced = (body) => rowsOf(body).filter((r) => r.fate === REPLACED).flatMap((r) => r.ids);

function unchanged(card, body, { files }, text, branch) {
  const now = recordsOf(text);
  const id = require('../acts.js').idOf(card);
  const done = (x) => { const r = now.find((y) => y.id === x); return r && (!r.holds || new RegExp(`(?<![\\w/])#${card.number}(?!\\d)`).test(r.text) || holds(r.text, id)); };
  const not = replaced(body).filter((x) => !done(x));
  return not.length ? `${not.join(', ')} ${not.length > 1 ? 'are' : 'is'} replaced by this design, and ${files.join(', ')} on the branch ${branch} does not say so: expected "(replaced by <record>)" in its heading, or #${card.number} in its text; remedy: change the record there, push the branch, and hand in again` : '';
}

module.exports = { LIST, recordsOf, recordsFor, recordsOn, idsOf, rowsOf, listed, missing, gaps, replaced, unchanged };
