// The templates (SPEC R2.a): each kind of card, with its versions. Work goes in and comes back only through them.
// Shared: runs in node and in the page.
//
//   kinds()              the kind names
//   get(kind, version?)  the template; the latest when no version is given; a refusal for an unknown kind
//   kindOf(body)         the kind a body names in `template:` of its front matter, or null
//   skeleton(kind)       the body to fill: front matter, chapters, question rows, point tables
//   gaps(body, state, opts)  every gap of a body in a state, at once (the checks of src/template/checks.js)
'use strict';
const { front } = require('../body.js');

const KINDS = {
  'work-item': [require('./work-item.js')],
  milestone: [require('./milestone.js')],
};

const kinds = () => Object.keys(KINDS);

function get(kind, version) {
  const all = KINDS[kind];
  if (!all) {
    throw new Error(`no template "${kind}": the kinds are ${kinds().join(', ')}; remedy: node flow.html template <kind> with one of them`);
  }
  const latest = all.reduce((a, b) => (b.version > a.version ? b : a));
  if (version == null || version === '') return latest;
  const one = all.find((t) => String(t.version) === String(version));
  // An older card keeps the rows of its own version where the template still knows it (PLAN: Versions).
  return one || (Number(version) < latest.version ? latest : null) || refuseVersion(kind, version, all);
}

function refuseVersion(kind, version, all) {
  throw new Error(`template ${kind} has no version ${version}: it has ${all.map((t) => t.version).join(', ')}; remedy: write template_version: ${all[all.length - 1].version}, or leave it out for the latest`);
}

function kindOf(body) {
  const t = String(front(body).fields.template || '').split('@')[0].trim();
  return KINDS[t] ? t : null;
}

const row = (cells) => '| ' + cells.join(' | ') + ' |';
const table = (head, rows) => [row(head), row(head.map(() => '---')), ...rows.map(row)];

// The body to fill. Each answer cell holds what its evidence must say, in angle brackets.
function skeleton(kind) {
  const t = get(kind);
  const out = ['---', `template: ${t.name}`, `template_version: ${t.version}`];
  for (const f of t.metadata) if (f.key !== 'template_version') out.push(f.required ? `${f.key}: <${f.says || f.label}>` : `${f.key}:`);
  out.push('---', '# <id> <title>', '');
  // Every update adds a row; push fills By (src/template/versions.js).
  if ((t.other || []).includes('Versions')) out.push('## Versions', '', ...table(require('./versions.js').HEAD, [['v1', '<YYYY-MM-DD>', 'Card', '', '<what this version is>']]), '');
  for (const ch of t.chapters) {
    out.push(`## ${ch.name}`, '');
    if (ch === t.chapters[0]) out.push('Outcome: <what works when it is done>', '');
    const ev = (q) => `<${q.kinds ? `only for kind ${q.kinds.join(', ')}, any other kind leaves this row out: ` : ''}${q.evidence}>`;
    const rows = ch.questions.map((q) => (ch.shape === 'checklist' ? [q.id, q.question, '', '', ev(q)] : [q.id, q.question, '', ev(q)]));
    out.push(...table(t.heads[ch.shape], rows), '');
    for (const p of (ch.points || []).filter((x) => !x.setting || recordsOf())) out.push(`### ${p.name}`, '', ...table(t.heads[p.shape], []), '');
    out.push('Bottom line: <one sentence>', '');
  }
  return out.join('\n');
}

// The checks of card A1. Loaded when first needed, so a module that only reads the template does not need them.
let checks = null;
function useChecks(c) { checks = c; }
function loadChecks() {
  if (!checks) {
    try { checks = require('./checks.js'); } catch (e) {
      throw new Error(`the checks are not there (${e.message}): src/template/checks.js of card A1; remedy: build flow.html from a main that holds it`);
    }
  }
  return checks;
}

// The project's trace for the checks (the setting `trace`): a function that answers it, or null. Node sets it at the
// start of a command (src/cli.js), so new, push, the gate and the runner's hand-in all check against it.
let traceOf = () => null;
function useTrace(fn) { traceOf = fn; }

// The project's decision records (the setting `records`), the same way: { files, records } or null (src/template/records.js).
let recordsOf = () => null;
function useRecords(fn) { recordsOf = fn; }
const records = () => recordsOf();

// The metadata a template asks for: every required key, filled.
function metadataGaps(t, fields) {
  return t.metadata.filter((f) => f.required && (fields[f.key] == null || fields[f.key] === '' || (Array.isArray(fields[f.key]) && !fields[f.key].length)))
    .map((f) => `metadata ${f.key} (${f.label}) is missing in the front matter`);
}

// The keys every card may have beside its template's: they are read by src/acts.js and src/card.js.
const OWN = ['template', 'id', 'size'];
// What a new card's front matter holds and nothing reads: it is refused, for its writer believes that it does something.
// A card that is there keeps such a line.
function strays(body) {
  const { fields, unread } = front(body);
  const known = [...OWN, ...(get(kindOf(body) || 'work-item').metadata.map((f) => f.key))];
  return Object.keys(fields).filter((k) => !known.includes(k)).map((k) => `front matter ${k} does nothing; expected one of ${known.join(', ')}; remedy: take it out${k === 'milestone' ? ', and name the milestone with plan' : ''}`)
    .concat(unread.map((l) => `front matter holds "${l}", which is no "key: value"; remedy: write a list in its line, like blocked_by: ["#12", "#13"]`));
}

// Every gap of a body in a state (a state id of flow.json), at once. opts: { kind, comments, trace }; without
// opts.trace, the project's trace (useTrace).
function gaps(body, state, opts = {}) {
  const kind = kindOf(body) || opts.kind;
  if (!kind) return [`the body names no template: write \`template: <kind>\` in its front matter, one of ${kinds().join(', ')}`];
  const fields = front(body).fields;
  if (!kindOf(body)) return [`metadata template is missing: write \`template: ${kind}\` in the front matter`];
  const t = get(kind, fields.template_version);
  if (!t.chapters.length) return metadataGaps(t, fields);
  // A1's checks take a card (`open`, a state id, the body) and, for an answered state, its comments.
  const c = loadChecks();
  const card = { open: true, state: state || 'backlog', labels: [], body };
  return [...new Set(c.problems(card, opts.comments || null, opts.trace !== undefined ? opts.trace : traceOf()))];
}

// What is wrong in the form of a card, in the state it is in: the checks that the page runs, without a trace. Its
// answers are not judged here.
const problems = (card) => loadChecks().problems(card, null, null);

// The chapters a state needs, by name.
function due(kind, state) {
  return get(kind).chapters.filter((c) => c.due.includes(state || 'backlog')).map((c) => c.name);
}

module.exports = { kinds, get, kindOf, skeleton, gaps, strays, problems, due, useChecks, useTrace, useRecords, records, table };
