// The templates (SPEC R2.a): each kind of card, with its versions. Work goes in and comes back only through them.
// Shared: runs in node and in the page.
//
//   kinds()              the kind names
//   get(kind, version?)  the template; the latest when no version is given; a refusal for an unknown kind
//   kindOf(body)         the kind a body names in `template:` of its front matter, or null
//   skeleton(kind)       the body to fill: front matter, chapters, question rows, point tables
//   rules(template)      what the check asks beside the words in the cells, a line each
//   gaps(body, state, opts)  every gap of a body in a state, at once (the checks of src/template/checks.js)
'use strict';
const { front } = require('../body.js');

const KINDS = {
  'work-item': [require('./work-item.js')],
  milestone: [require('./milestone.js')],
  step: [require('./step.js')],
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

// What the check asks beside the words in the cells, from the data that the check reads (src/template/checks.js): whoever fills the
// template finds here what it would refuse.
function rules(t) {
  const { WORDS } = require('./versions.js');
  const qs = t.chapters.flatMap((c) => c.questions);
  const keys = t.metadata.map((f) => f.key);
  const points = [...new Map(t.chapters.flatMap((c) => c.points || []).map((p) => [p.name, p])).values()];
  const facts = qs.filter((q) => q.fact);
  const flags = keys.filter((k) => /_(api|trivial)$/.test(k));
  const first = t.chapters.filter((c) => c.due.includes('backlog')).map((c) => c.name);
  return [
    'Fill each <...>. A key that stands empty here may stay empty. No other key and no other "## " section.',
    ...(keys.includes('estimate_min') ? ['estimate_min is a number.'] : []),
    ...(flags.length ? [`${flags.join(', ')}: true or false.`] : []),
    ...(t.trivial ? [`Trivial means: ${t.trivial}. A card that is trivial says why in row O3.`] : []),
    'A list stands in its line: ["a", "b"].',
    ...(keys.includes('blocked_by') ? ['blocked_by holds issues: "#12" or "owner/name#12"; or the word backlog, for a card that nobody starts now.'] : []),
    ...(keys.includes('where') ? ['where names files and folders that are there; one that the work makes says so: "src/x.js (new)".'] : []),
    ...((t.other || []).includes('Versions') ? [`Versions: each update adds a row; What changed has at most ${WORDS} words; By stays empty.`] : []),
    ...(t.opening ? [`The Overview opens for one person on a phone who did not follow the work, with ${t.opening.map((x) => `"**${x}**"`).join(', ')}: no commit, branch, file, name in the code or history there, and none in a question or a choice. Such things go under "### ${t.builder}". node flow.html template worker says how ("What the person reads").`] : []),
    ...(t.chapters.length ? [`${first.length ? `A new card has the chapter ${first.join(', ')}` : 'A new card may have no chapter yet'}. Leave out each chapter whose work is not done: one with empty rows is refused.`,
      'The first chapter has its line "Outcome: ". Each chapter ends with its line "Bottom line: ".'] : []),
    ...(t.met && qs.length ? [`Met is ${t.met.join(', ')}. Each one but ${t.met[0]} says why in its Evidence; partly says "${t.partly[0]} <item>; <item>. ${t.partly[1]} <item>."`, 'The column ! holds ! for what the person must see, or nothing.'] : []),
    ...(facts.length ? [`${facts.map((q) => q.id).join(', ')} state facts: yes or no.${facts.some((q) => q.flag) ? ` ${facts.filter((q) => q.flag).map((q) => `${q.id} says the same as ${q.flag}`).join(', ')}.` : ''}`] : []),
    ...(qs.some((q) => q.id === 'O2') ? ['O2 names a requirement of serves for its tests.'] : []),
    ...(points.length ? [`Each point has an ID that no other row has: ${points.map((p) => `${p.prefix}1 under ${p.name}`).join(', ')}. Each cell of its row is filled${points.some((p) => p.shape === 'open points') ? ', but for Disposition, which stays empty' : ''}. Under a list stand rows only.`] : []),
    ...(t.needs && points.some((p) => p.shape === 'open points') ? [`Needs is ${t.needs.join(', ')}. "Why not you" names for each:`, ...Object.entries(t.why_not).map(([n, x]) => `  ${n}: ${x.says}.`)] : []),
    'No secret, no email address, no name of a machine or of a user in a path.',
  ];
}

// What stands behind each part of the opening (reader.js says how to write it).
const OPEN = ['the thing, for somebody who never heard of it', 'what they will see, do or lose that is not so today', 'what their yes does, and how many questions and choices follow below, or: Nothing else to decide.'];
// The body to fill. Each answer cell holds what its evidence must say, in angle brackets.
function skeleton(kind) {
  const t = get(kind);
  const out = ['---', `template: ${t.name}`, `template_version: ${t.version}`];
  for (const f of t.metadata) if (f.key !== 'template_version') out.push(f.required ? `${f.key}: <${f.says || f.label}>` : `${f.key}:`);
  out.push('---', '# <id> <title>', '', `<!-- What the check asks. Take this comment out.\n${rules(t).map((r) => (r.startsWith(' ') ? r : `- ${r}`)).join('\n')}\n--${'>'}`, '');
  // Every update adds a row; push fills By (src/template/versions.js).
  if ((t.other || []).includes('Versions')) out.push('## Versions', '', ...table(require('./versions.js').HEAD, [['v1', '<YYYY-MM-DD>', 'Card', '', `<what this version is, in at most ${require('./versions.js').WORDS} words>`]]), '');
  for (const ch of t.chapters) {
    out.push(`## ${ch.name}`, '');
    if (ch === t.chapters[0]) out.push(...(t.opening ? OPEN.flatMap((x, i) => [`**${t.opening[i]}** <${x}>`, '']) : []), 'Outcome: <what works when it is done>', '');
    const ev = (q) => `<${q.kinds ? `only for kind ${q.kinds.join(', ')}, any other kind leaves this row out: ` : ''}${q.evidence}>`;
    const rows = ch.questions.map((q) => (ch.shape === 'checklist' ? [q.id, q.question, '', '', ev(q)] : [q.id, q.question, '', ev(q)]));
    out.push(...table(t.heads[ch.shape], rows), '');
    if (t.builder && (ch.points || []).some((p) => p.shape === 'choices')) out.push(`### ${t.builder}`, '', '- <what you chose, instead of what, and why; and what else only a builder needs>', '');
    for (const p of (ch.points || []).filter((x) => !x.setting || recordsOf())) out.push(`### ${p.name}`, '', ...table(t.heads[p.shape], []), '');
    out.push('Bottom line: <one sentence>', '');
  }
  return out.join('\n');
}

// The checks. Loaded when first needed, so a module that only reads the template does not need them.
let checks = null;
function useChecks(c) { checks = c; }
function loadChecks() {
  if (!checks) {
    try { checks = require('./checks.js'); } catch (e) {
      throw new Error(`the checks are not there (${e.message}): expected src/template/checks.js in the build; remedy: node build.js`);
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

module.exports = { kinds, get, kindOf, rules, skeleton, gaps, strays, problems, due, useChecks, useTrace, useRecords, records, table };
