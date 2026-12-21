// The templates (SPEC R2.a): each kind of card, with its versions. Work goes in and comes back only through them.
// Shared: runs in node and in the page.
//
//   kinds()              the kind names
//   get(kind, version?)  the template; the latest when no version is given; a refusal for an unknown kind
//   kindOf(body)         the kind a body names in `template:` of its front matter, or null
//   front(body)          the front matter as plain values, and the text after it
//   skeleton(kind)       the body to fill: front matter, chapters, question rows, point tables
//   gaps(body, state, opts)  every gap of a body in a state, at once (the checks of src/template/checks.js)
'use strict';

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

// The front matter as plain values: `key: value`, `key: [a, "b"]`, true, false and numbers.
function front(body) {
  const text = String(body || '').replace(/\r\n/g, '\n');
  const m = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(\n|$)/.exec(text);
  const fields = {};
  if (!m) return { fields, rest: text, has: false };
  const unq = (s) => { s = s.trim(); const q = /^"(.*)"$/.exec(s) || /^'(.*)'$/.exec(s); return q ? q[1] : s; };
  const scalar = (s) => {
    const u = unq(s);
    if (u !== s.trim()) return u;
    if (u === 'true') return true;
    if (u === 'false') return false;
    if (/^-?\d+(\.\d+)?$/.test(u)) return Number(u);
    return u;
  };
  for (const line of m[1].split('\n')) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const v = kv[2].trim();
    if (/^\[.*\]$/.test(v)) fields[kv[1]] = (v.slice(1, -1).match(/("[^"]*"|'[^']*'|[^,]+)/g) || []).map(scalar).filter((x) => x !== '');
    else fields[kv[1]] = scalar(v);
  }
  return { fields, rest: text.slice(m[0].length), has: true };
}

function kindOf(body) {
  const t = String(front(body).fields.template || '').split('@')[0].trim();
  return KINDS[t] ? t : null;
}

const HEADS = {
  checklist: ['ID', 'Question', 'Met', '!', 'Evidence'],
  'field report': ['ID', 'Question', '!', 'Answer'],
  deviations: ['ID', 'Deviation', 'Why'],
  'open points': ['ID', 'Point', 'Problem', 'Needs', 'Why not you', 'Proposal', 'Disposition'],
};
const row = (cells) => '| ' + cells.join(' | ') + ' |';
const table = (head, rows) => [row(head), row(head.map(() => '---')), ...rows.map(row)];

// The body to fill. Each answer cell holds what its evidence must say, in angle brackets.
function skeleton(kind) {
  const t = get(kind);
  const out = ['---', `template: ${t.name}`, `template_version: ${t.version}`];
  for (const f of t.metadata) if (f.key !== 'template_version') out.push(f.required ? `${f.key}: <${f.label}>` : `${f.key}:`);
  out.push('---', '# <id> <title>', '');
  for (const ch of t.chapters) {
    out.push(`## ${ch.name}`, '');
    if (ch === t.chapters[0]) out.push('Outcome: <what works when it is done>', '');
    const ev = (q) => `<${q.kinds ? 'only for ' + q.kinds.join(', ') + ': ' : ''}${q.evidence}>`;
    const rows = ch.questions.map((q) => (ch.shape === 'checklist' ? [q.id, q.question, '', '', ev(q)] : [q.id, q.question, '', ev(q)]));
    out.push(...table(HEADS[ch.shape], rows), '');
    for (const p of ch.points || []) out.push(`### ${p.name}`, '', ...table(HEADS[p.shape], []), '');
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

// The metadata a template asks for: every required key, filled.
function metadataGaps(t, fields) {
  return t.metadata.filter((f) => f.required && (fields[f.key] == null || fields[f.key] === '' || (Array.isArray(fields[f.key]) && !fields[f.key].length)))
    .map((f) => `metadata ${f.key} (${f.label}) is missing in the front matter`);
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

// The chapters a state needs, by name.
function due(kind, state) {
  return get(kind).chapters.filter((c) => c.due.includes(state || 'backlog')).map((c) => c.name);
}

module.exports = { kinds, get, front, kindOf, skeleton, gaps, due, useChecks, useTrace, HEADS };
