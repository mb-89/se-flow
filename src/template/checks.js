// The item checks (SPEC R2.a, R4.a, R4.c): the page and every writer use this same code. `node flow.html check`
// runs it on a card before an agent writes it; the page lists its problems. Plain functions of the issue or card and
// its comments: no page, no network, no node built-ins. Ported from SE's cockpit (`<script id="item-checks">`).
'use strict';
const flowDef = require('../definition.js');

// ---------- States ----------
// A check works on the state ids of flow.json. A card (src/card.js) carries its state already. A raw GitHub issue
// carries labels: flow.json's label mapping reads them. Without a mapping, a label "<prefix>:<id>" or "<id>" names the
// state <id>, and SE's older names are aliases of the same state (SE CP1.7).
// A card with no state label is in the queue: ready, or the backlog. Only the Overview is due.
const NO_STATE = 'ready';
const STATE_IDS = flowDef.states.map((s) => s.id);
const ALIASES = { 'output-blessed': 'done', accepted: 'done' };
const END = flowDef.states.filter((s) => s.end).map((s) => s.id);
// flow.json's mapping (card A2): each state lists its labels, the first one written, the others older names of the
// same state. As { label: stateId }, or null where flow.json has none.
function labelMap() {
  if (!flowDef.states.some((s) => Array.isArray(s.labels))) return null;
  const m = {};
  for (const s of flowDef.states) for (const l of s.labels || []) m[l] = s.id;
  return m;
}
// The state id a label names, or null. With flow.json's mapping, only its labels name states.
function stateOfLabel(name) {
  const map = labelMap();
  if (map) return Object.prototype.hasOwnProperty.call(map, name) ? map[name] : null;
  const bare = String(name).replace(/^[\w.-]+:/, '');
  if (STATE_IDS.includes(bare)) return bare;
  return ALIASES[bare] || null;
}
// The label names of an issue or card, each once.
const labelNames = (i) => [...new Set(((i && i.labels) || []).map((l) => (typeof l === 'string' ? l : l && l.name)).filter(Boolean))];
// The state ids an issue's labels name, each once.
const states = (labels) => [...new Set(labels.map(stateOfLabel).filter(Boolean))];
// A card (src/card.js) has `open` and a state id; an issue has state "open" or "closed" and labels.
const isCard = (x) => !!x && typeof x.open === 'boolean';
const isOpen = (x) => (isCard(x) ? x.open : x.state !== 'closed');
function stateIdsOf(x) {
  if (isCard(x)) return x.state && STATE_IDS.includes(x.state) ? [x.state] : states(labelNames(x));
  return states(labelNames(x));
}

// ---------- Answer records ----------
// An answered state and the answers that fit it: [tab or null for either, acts]. The tab is the half of the card the
// person blessed: input (the design) or output (the build).
const ANSWERED = { 'input-blessed': ['input', ['bless', 'bless-with-changes']], 'sent-back': [null, ['send-back']], done: ['output', ['bless', 'bless-with-changes']] };
// The integrator's bless is a plain comment that starts with this text, with no answer marker. The text may go on with
// its reason in brackets or after a comma. Older comments start with SE's old text; they count the same, for good.
const INTEGRATOR = 'Blessed by the integrator';
const OLD_INTEGRATOR = 'Accepted by the integrator (DEC-U76)';
// The states an integrator's bless fits: an output it blessed, and an input whose bless it carries over.
const INTEGRATOR_STATES = ['input-blessed', 'done'];
function estimateOf(body) {
  const fm = /^---\s*\n([\s\S]*?)\n---/.exec(body || '');
  const m = fm && /^estimate_min:\s*(\d+(?:\.\d+)?)\s*$/m.exec(fm[1]);
  return m ? Number(m[1]) : null;
}
// The person's answer comment starts with `<!-- se:answer {json} --` and `>`. The marker keeps SE's name, so SE's records
// stay readable.
const ANSWER_MARK = 'se:answer';
function parseAnswer(body) {
  const m = /^<!-- se:answer (\{.*?\}) -{2}>/.exec(body || '');
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch (e) { return { bad: true }; }
}
const isIntegratorBless = (c) => !!c && (/^Blessed by the integrator[\s(,:]/.test(String(c.body || '')) || String(c.body || '').startsWith(OLD_INTEGRATOR));
// A record: the person's answer comment, or the integrator's bless.
const isRecord = (c) => !!parseAnswer(c && c.body) || isIntegratorBless(c);
// The newest record must fit the answered state. Who wrote it is shown, not judged.
function judge(comments, st) {
  const recs = (comments || []).filter(isRecord);
  const c = recs[recs.length - 1];
  if (!c) return { ok: false, why: 'has no answer comment' };
  const app = c.performed_via_github_app;
  const by = (c.user && c.user.login) || 'unknown';
  const via = app ? (app.slug || app.name || 'an app') : null;
  if (isIntegratorBless(c)) {
    return INTEGRATOR_STATES.includes(st) ? { ok: true, by, via, integrator: true, at: c.created_at } : { ok: false, why: 'does not fit the newest answer comment (a bless by the integrator)' };
  }
  const a = parseAnswer(c.body);
  if (a.bad || a.v !== 1) return { ok: false, why: 'has an answer comment that cannot be read' };
  const rule = ANSWERED[st];
  if (rule && ((rule[0] && a.tab !== rule[0]) || !rule[1].includes(a.act))) return { ok: false, why: 'does not fit the newest answer comment (' + a.act + ' of the ' + a.tab + ')' };
  return { ok: true, by, via };
}
// The problems of one issue or card, as the page lists them. comments null: not read, so the answer record is not
// judged. Closed items are not checked. A merged output needs no estimate any more. trace: optional, see
// traceProblems.
function problems(issue, comments, trace) {
  if (!isOpen(issue)) return [];
  const s = stateIdsOf(issue);
  if (s.length > 1) return ['two state labels: ' + s.join(', ') + '; remedy: keep one state label'];
  const st = s[0] || null;
  const out = [];
  if (!END.includes(st) && estimateOf(issue.body) == null) out.push('has no estimate_min in its front matter');
  if (ANSWERED[st] && comments) { const j = judge(comments, st); if (!j.ok) out.push('state ' + st + ' ' + j.why); }
  // A work item is checked against its template.
  if (isWorkItem(issue.body)) out.push(...workItemProblems(issue.body, st), ...traceProblems(issue.body, trace));
  return out;
}
// ---------- The work item template ----------
// A body whose front matter says `template: work-item` is a work item: four chapters of rows, and the Bottom line
// chapter the page generates. The template is SE's work item template (se/process/templates/work-item/work-item.cue),
// with flow.json's state ids in `due`. Card A3 moves it to src/template/ as a file of its own.
const TEMPLATE = {"name":"work-item","version":2,"met":["yes","partly","no","n/a"],"needs":["decision","mechanism","access","design"],"partly":["Met:","Missing:"],"trivial":"nothing is left open, no new interface or contract, no spike; changed texts, new files and new dependencies the design names are trivial","why_not":{"decision":"the options the person chooses from, as \"<a> or <b>\"","mechanism":"the path outside `where` that must change, in backticks","access":"what the run was refused, quoted; a tool you can install, you install","design":"the row of this card that is wrong, such as D3, or the issue"},"legacy":{"criticality":["to do","risk","breaking"],"until":"PS2.12"},"metadata":[{"key":"kind","label":"Kind","required":true},{"key":"element","label":"Element","required":true},{"key":"serves","label":"Serves","required":true},{"key":"blocked_by","label":"Blocked by","required":false},{"key":"where","label":"Where","required":true},{"key":"refs","label":"References","required":false},{"key":"inherited","label":"Inherited open points","required":false},{"key":"guidance","label":"Guidance","required":true},{"key":"design_api","label":"Design: can it run in an API session?","required":true},{"key":"design_trivial","label":"Design: is it trivial?","required":true},{"key":"implementation_api","label":"Implementation: can it run in an API session?","required":true},{"key":"implementation_trivial","label":"Implementation: is it trivial?","required":true},{"key":"design_model","label":"Design: model tier","required":false},{"key":"implementation_model","label":"Implementation: model tier","required":false},{"key":"estimate_min","label":"Estimate (minutes)","required":true},{"key":"template_version","label":"Template version","required":false}],"chapters":[{"name":"Overview","writer":"planner","review":"design","due":["backlog","ready","design","wait-input","input-blessed","build","wait-output","sent-back","done"],"shape":"checklist","questions":[{"id":"O1","question":"Is it one thing?","evidence":"one sentence of about 10 words, with no \"and\""},{"id":"O2","question":"Which checks show it is done?","evidence":"test phrases, each with the unit of a 6.5 verification sentence of a facet in `serves` (such as F56.c)"},{"id":"O3","question":"Do the run flags follow the criteria?","evidence":"the criterion behind each flag"}]},{"name":"Design","writer":"worker","review":"design","due":["wait-input","input-blessed","build","wait-output","done"],"shape":"checklist","questions":[{"id":"D1","question":"Are all interfaces named?","evidence":"links to the elements, contracts and message types"},{"id":"D2","question":"Does it change a contract?","evidence":"no, or the contract","fact":true},{"id":"D3","question":"Which traps could sink the implementation?","evidence":"each trap and how the design avoids it"},{"id":"D4","question":"Will the implementation be trivial?","evidence":"what is open, new or a spike; or nothing","fact":true,"flag":"implementation_trivial"},{"id":"D5","question":"Can the implementation run in an API session?","evidence":"what it needs from the person, or nothing","fact":true,"flag":"implementation_api"},{"id":"D6","question":"Is there a mockup?","evidence":"the link to the mockup","kinds":["page"]},{"id":"D7","question":"Does the module state only things about itself?","evidence":"each statement and what collects it, or the open point for a missing collector"}],"points":[{"name":"Open points","prefix":"OP","shape":"open points"}]},{"name":"Implementation","writer":"worker","review":"implementation","due":["wait-output","done"],"shape":"checklist","questions":[{"id":"M1","question":"Does a real session reach the new part, not only a test?","evidence":"the command and its output"}],"points":[{"name":"Deviations","prefix":"DV","shape":"deviations"},{"name":"Open points","prefix":"OP","shape":"open points"}]},{"name":"Field report","writer":"worker","review":"implementation","due":["wait-output","done"],"shape":"field report","questions":[{"id":"F1","question":"Where did your time go?","evidence":"work, overhead and lost minutes, each loss named"},{"id":"F2","question":"What did you decide without a person, and how sure are you?","evidence":"each decision and high, medium or low"},{"id":"F3","question":"Was the autonomy right for this package?","evidence":"yes or no, and why"},{"id":"F4","question":"What went badly, each with its moment in the log?","evidence":"each problem and its moment"},{"id":"F5","question":"What took the longest, and why?","evidence":"the step and the cause"},{"id":"F6","question":"Which tool did you wish for, and where does it belong?","evidence":"the tool and its place"},{"id":"F7","question":"Which rule, prompt or tool made a bad output, and what change stops it?","evidence":"the cause and the change"},{"id":"F8","question":"Start, stop, keep, more, less.","evidence":"one line each, or none"},{"id":"F9","question":"Anything else?","evidence":"free text, or none"}]}],"other":["Versions"]};
// The front matter as plain values: `key: value`, `key: [a, "b"]`, true, false and numbers. Enough for the metadata.
function frontOf(body) {
  const text = String(body || '').replace(/\r\n/g, '\n');
  const m = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(\n|$)/.exec(text);
  const fields = {};
  if (!m) return { fields, rest: text };
  const unq = (s) => { s = s.trim(); const q = /^"(.*)"$/.exec(s) || /^'(.*)'$/.exec(s); return q ? q[1] : s; };
  const scalar = (s) => { const u = unq(s); if (u !== s.trim()) return u; if (u === 'true') return true; if (u === 'false') return false; if (/^-?\d+(\.\d+)?$/.test(u)) return Number(u); return u; };
  for (const line of m[1].split('\n')) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const v = kv[2].trim();
    if (/^\[.*\]$/.test(v)) fields[kv[1]] = (v.slice(1, -1).match(/("[^"]*"|'[^']*'|[^,]+)/g) || []).map((x) => scalar(x)).filter((x) => x !== '');
    else fields[kv[1]] = scalar(v);
  }
  return { fields, rest: text.slice(m[0].length) };
}
// A work item says `template: work-item`. A body with the chapter `## Overview` is one too: the card runner takes a
// card as in the template by that chapter alone, so the two never differ. The check then asks for the line.
const templateOf = (fields) => String(fields.template || '').split('@')[0];
function isWorkItem(body) {
  const { fields, rest } = frontOf(body);
  return templateOf(fields) === TEMPLATE.name || /^## Overview\s*$/m.test(rest);
}
// The cells of one table line: the outer pipes off, split at each pipe that is not escaped.
function cellsOf(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}
const norm = (s) => String(s || '').trim().toLowerCase();
// The shape of a table by its header: a checklist, a field report, deviations, open points, or the point table of
// template version 1 (PS2.11; it goes with PS2.12).
function shapeOf(head) {
  const h = head.map(norm);
  if (h.join('|') === 'id|question|met|!|evidence') return 'checklist';
  if (h.join('|') === 'id|question|!|answer') return 'field report';
  if (h.join('|') === 'id|deviation|why') return 'deviations';
  if (h.join('|') === 'id|point|problem|needs|why not you|proposal|disposition') return 'open points';
  if (TEMPLATE.legacy && h.length === 4 && h[0] === 'id' && h[2] === 'criticality' && h[3] === 'disposition') return 'legacy points';
  return null;
}
const POINT_SHAPES = ['deviations', 'open points', 'legacy points'];
const HEADS = { checklist: 'ID | Question | Met | ! | Evidence', 'field report': 'ID | Question | ! | Answer', deviations: 'ID | Deviation | Why', 'open points': 'ID | Point | Problem | Needs | Why not you | Proposal | Disposition' };
// The work item of a body: its metadata, its chapters with rows, points and bottom lines, and its other sections.
// Each row keeps its body order (seq), so the Bottom line can list it stably.
const FOOTER = /\n+---[ \t]*\n+_Generated by \[Claude Code\]\([^)\n]*\)_\s*$/;
function workItem(body) {
  const { fields, rest } = frontOf(body);
  // A session's GitHub tools add their footer at the end of what they write; it is no part of the last chapter.
  const lines = rest.replace(FOOTER, '').split('\n');
  const w = { front: fields, chapters: {}, order: [], extra: [], tables: [] };
  let ch = null, sub = null, fence = false, seq = 0;
  for (let k = 0; k < lines.length; k++) {
    const line = lines[k];
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; if (ch) ch.last = line; continue; }
    if (fence) continue;
    const h2 = /^##\s+(.+?)\s*#*\s*$/.exec(line);
    if (h2 && !/^###/.test(line)) {
      const name = h2[1].trim();
      const def = TEMPLATE.chapters.find((c) => norm(c.name) === norm(name));
      if (!def) { if (!TEMPLATE.other.some((o) => norm(o) === norm(name))) w.extra.push(name); ch = null; continue; }
      ch = { name: def.name, def, rows: [], points: [], bottom: null, outcome: null, last: '', text: [] };
      w.chapters[def.name] = ch;
      w.order.push(def.name);
      sub = null;
      continue;
    }
    if (/^#\s/.test(line)) { ch = null; continue; }
    if (!ch) continue;
    const h3 = /^###\s+(.+?)\s*#*\s*$/.exec(line);
    if (h3) { sub = h3[1].trim(); ch.last = line; continue; }
    if (/^\s*\|/.test(line)) {
      const block = [];
      while (k < lines.length && /^\s*\|/.test(lines[k])) block.push(lines[k++]);
      k--;
      ch.last = block[block.length - 1];
      const head = cellsOf(block[0]);
      const shape = shapeOf(head);
      const rows = block.slice(1).filter((l) => !/^\s*\|?\s*:?-{2,}/.test(l)).map(cellsOf);
      w.tables.push({ chapter: ch.name, under: sub, shape, head });
      if (shape === 'checklist' || shape === 'field report') {
        for (const c of rows) {
          const r = shape === 'checklist'
            ? { kind: 'question', id: c[0] || '', question: c[1] || '', met: norm(c[2]), mark: (c[3] || '').trim(), evidence: c[4] || '' }
            : { kind: 'field', id: c[0] || '', question: c[1] || '', met: '', mark: (c[2] || '').trim(), evidence: c[3] || '' };
          r.important = r.mark === '!';
          const q = ch.def.questions.find((x) => x.id === r.id);
          r.fact = !!(q && q.fact);
          r.chapter = ch.name; r.seq = seq++;
          ch.rows.push(r);
        }
      } else if (POINT_SHAPES.includes(shape)) {
        for (const c of rows) {
          const x = { kind: 'point', shape, id: c[0] || '', text: c[1] || '', list: sub, chapter: ch.name, seq: seq++ };
          if (shape === 'deviations') x.why = c[2] || '';
          else if (shape === 'open points') { x.problem = c[2] || ''; x.needs = norm(c[3]); x.whyNot = c[4] || ''; x.proposal = c[5] || ''; x.disp = (c[6] || '').trim(); }
          else { x.crit = norm(c[2]); x.disp = (c[3] || '').trim(); }
          ch.points.push(x);
        }
      }
      continue;
    }
    if (line.trim()) {
      ch.last = line;
      const bl = /^Bottom line:\s*(.*)$/.exec(line.trim());
      if (bl) ch.bottom = bl[1];
      const oc = /^Outcome:\s*(.*)$/.exec(line.trim());
      if (oc && ch.outcome == null) ch.outcome = oc[1];
      ch.text.push(line);
    }
  }
  return w;
}
const questionsOf = (def, kind) => def.questions.filter((q) => !q.kinds || q.kinds.includes(kind));
const DISPOSITION = /^(#\d+|[\w.-]+\/[\w.-]+#\d+|none)$/;
// The disposition of an open point (PS2.11): empty from the worker; an issue or person from the integrator.
const ISSUE = /^(#\d+|[\w.-]+\/[\w.-]+#\d+)$/;
// A card of template version 1 keeps the point table of version 1 and needs no row the template added since
// (PS2.11) until PS2.12. A missing version is the latest (TR1).
const isLegacy = (front) => {
  const v = String((front || {}).template_version == null ? '' : front.template_version).trim();
  return !!TEMPLATE.legacy && v !== '' && Number(v) < Number(TEMPLATE.version);
};
const ADDED_IN_2 = ['D7'];
// The two lists of a row answered partly (20 Dec): what is met and what is missing, or null where the evidence does
// not have both parts in order.
function partsOf(text) {
  const [a, b] = TEMPLATE.partly;
  const s = String(text || '');
  const i = s.indexOf(a), j = s.indexOf(b);
  if (i < 0 || j < 0 || j < i) return null;
  const items = (x) => x.split(';').map((y) => y.trim().replace(/[.\s]+$/, '')).filter(Boolean);
  const met = items(s.slice(i + a.length, j)), missing = items(s.slice(j + b.length));
  return met.length && missing.length ? { before: s.slice(0, i).trim(), met, missing } : null;
}
// Whether a path lies inside one of the card's `where` entries: the entry itself, or under a folder entry.
function inWhere(path, where) {
  const p = String(path).replace(/^\.\//, '');
  return (where || []).some((e) => { const w = String(e).replace(/^\.\//, ''); return p === w || p.startsWith(w.endsWith('/') ? w : w + '/'); });
}
const listOf = (v) => Array.isArray(v) ? v : String(v || '').replace(/^\[|\]$/g, '').split(',').map((x) => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
// The unit of a 6.5 sentence: a facet (F56.c, IF3.b) or a requirement with one sentence (Q13).
const UNIT = /\b(?:IF|[FCQ])\d+(?:\.[a-z])?\b/;
const UNITS = /\b(?:IF|[FCQ])\d+(?:\.[a-z])?\b/g;
const NEW_SENTENCE = /new 6\.5 sentence:/i;
const INSTALL = /\b(install|pip|npm|apt(-get)?|brew|go get)\b/i;
const REFUSED = /\b(refused|denied|blocked|forbidden|401|403|404|407)\b/i;
// The problems of one open point's "Why not you" (20 Dec): the answer to "can you do it yourself?", checked per need.
function whyNotProblems(p, w) {
  const out = [];
  const say = (t) => out.push('open point ' + p.id + ': ' + t);
  const why = p.whyNot.trim();
  if (!why) { say('"Why not you" is empty: say why you cannot do it yourself; what you can do, you do and report in the Field report'); return out; }
  if (p.needs === 'mechanism') {
    const paths = [...why.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim()).filter((x) => /[\/.]/.test(x));
    const where = listOf(w.front.where);
    if (!paths.length) say('needs mechanism: name the path outside `where` that must change, in backticks');
    for (const x of paths) if (inWhere(x, where)) say('`' + x + '` is inside `where`: it is your work; do it and report it in the Field report');
  } else if (p.needs === 'design') {
    const ids = new Set(Object.values(w.chapters).flatMap((c) => c.rows.map((r) => r.id)));
    const named = (why.match(/\b[ODM]\d+\b/g) || []).filter((x) => ids.has(x));
    if (!named.length && !/#\d+/.test(why)) say('needs design: name the row of this card that is wrong (such as D3), or the issue');
  } else if (p.needs === 'access') {
    if (INSTALL.test(why) && !REFUSED.test(why)) say('needs access to install something: install it yourself and report it in the Field report; an access point quotes what refused the run');
  } else if (p.needs === 'decision') {
    if (!/\bor\b/i.test(why)) say('needs decision: name the options the person chooses from, as "<a> or <b>"; a choice you can make, you make and report in F2');
  }
  return out;
}
const TRUE = (v) => String(v).trim().toLowerCase() === 'true';
const FACET_REMEDY = 'else add one to the verification column of the trace the project keeps';
const O2_UNTIED = 'row O2: tie each test to a 6.5 unit of a facet in serves (such as F56.c), not a sentence on the card; ' + FACET_REMEDY;
// The trace (SE's TR1): `serves` names facets with a sentence in the trace; O2 names only their units. trace is
// { facets: { <unit>: <sentence> } }, given by the project (SE: ch6/i2/trace65.json). With no trace, nothing is judged.
function traceProblems(body, trace) {
  const facets = trace && trace.facets;
  if (!facets) return [];
  const w = workItem(body);
  const out = [];
  const serves = listOf(w.front.serves);
  for (const f of serves) if (!Object.prototype.hasOwnProperty.call(facets, f)) out.push('serves ' + f + ': no facet with a 6.5 sentence; ' + FACET_REMEDY);
  const o2 = w.chapters.Overview && w.chapters.Overview.rows.find((r) => r.id === 'O2');
  if (o2 && o2.met !== 'n/a') {
    for (const u of new Set(String(o2.evidence).match(UNITS) || [])) {
      if (!serves.includes(u)) out.push('row O2 names ' + u + ', which is not a facet the card serves');
    }
  }
  return out;
}
// The problems of a work item body in a state: each names its chapter, row or field.
function workItemProblems(body, st) {
  const w = workItem(body);
  const out = [];
  const kind = w.front.kind;
  const legacy = isLegacy(w.front);
  if (templateOf(w.front) !== TEMPLATE.name) out.push('metadata template is missing: write `template: ' + TEMPLATE.name + '` in the front matter');
  for (const f of TEMPLATE.metadata) {
    // estimate_min has its own problem line, for every item (DEC-U68).
    if (f.required && f.key !== 'estimate_min' && (w.front[f.key] == null || w.front[f.key] === '')) out.push('metadata ' + f.key + ' (' + f.label + ') is missing in the front matter');
  }
  for (const x of w.extra) out.push('extra section "## ' + x + '": the template has the chapters ' + TEMPLATE.chapters.map((c) => c.name).join(', ') + '; the cockpit writes the Bottom line');
  const at = w.order.map((n) => TEMPLATE.chapters.findIndex((c) => c.name === n));
  if (at.some((x, j) => j > 0 && x <= at[j - 1])) out.push('the chapters are out of order: ' + w.order.join(', ') + '; the order is ' + TEMPLATE.chapters.map((c) => c.name).join(', '));
  for (const def of TEMPLATE.chapters) {
    const ch = w.chapters[def.name];
    if (!ch) { if (def.due.includes(st || NO_STATE)) out.push('chapter "' + def.name + '" is missing; it is due in ' + (st || NO_STATE)); continue; }
    if (def.name === TEMPLATE.chapters[0].name && !ch.outcome) out.push(def.name + ' has no "Outcome:" line');
    if (!/^Bottom line:\s*\S/.test(String(ch.last).trim())) out.push(def.name + ' does not end with its "Bottom line:" line');
    for (const t of w.tables.filter((x) => x.chapter === def.name)) {
      const known = [HEADS[def.shape], ...(def.points || []).map((l) => HEADS[l.shape] + ' (### ' + l.name + ')')];
      if (!t.shape) out.push('a table in ' + def.name + ' has the header "' + t.head.join(' | ') + '"; the template knows ' + known.join(', '));
      else if (t.shape === 'legacy points' && !legacy) out.push('a table in ' + def.name + ' has the header "' + t.head.join(' | ') + '" of template version 1; this card is version ' + TEMPLATE.version + ': write ' + known.slice(1).join(', '));
      else if (!POINT_SHAPES.includes(t.shape) && t.shape !== def.shape) out.push('a ' + t.shape + ' table in ' + def.name + '; this chapter has a ' + def.shape);
    }
    const want = questionsOf(def, kind).filter((q) => !(legacy && ADDED_IN_2.includes(q.id)));
    for (const q of want) if (!ch.rows.some((r) => r.id === q.id)) out.push('row ' + q.id + ' ("' + q.question + '") is missing in ' + def.name);
    for (const r of ch.rows) {
      if (!def.questions.some((q) => q.id === r.id)) { out.push('row ' + (r.id || '(no ID)') + ' in ' + def.name + ' is not a question of the template'); continue; }
      // A card of version 1 may answer a question added since; it need not.
      if (!want.some((q) => q.id === r.id) && !(legacy && ADDED_IN_2.includes(r.id))) out.push('row ' + r.id + ' in ' + def.name + ' is only for ' + (def.questions.find((q) => q.id === r.id).kinds || []).join(', '));
      if (r.mark !== '' && r.mark !== '!') out.push('row ' + r.id + ': the ! column holds "' + r.mark + '"; write ! or nothing');
      if (r.kind === 'question') {
        if (!r.met) out.push('row ' + r.id + ' has no Met (' + TEMPLATE.met.join(', ') + ')');
        else if (!TEMPLATE.met.includes(r.met)) out.push('row ' + r.id + ': Met "' + r.met + '" is not one of ' + TEMPLATE.met.join(', '));
        else if (r.met !== TEMPLATE.met[0] && !r.evidence.trim()) out.push('row ' + r.id + ': Met ' + r.met + ' needs an explanation in its evidence');
        else if (r.met === 'partly' && !legacy && !partsOf(r.evidence)) out.push('row ' + r.id + ': Met partly needs its evidence as "' + TEMPLATE.partly[0] + ' <what is met>. ' + TEMPLATE.partly[1] + ' <what is missing>." with the items of each separated by semicolons');
        const q = def.questions.find((x) => x.id === r.id);
        if (!legacy && q.fact && TEMPLATE.met.includes(r.met)) {
          if (r.met !== 'yes' && r.met !== 'no') out.push('row ' + r.id + ' states a fact: Met is yes or no, not ' + r.met);
          else if (q.flag && w.front[q.flag] != null && w.front[q.flag] !== '' && (r.met === 'yes') !== TRUE(w.front[q.flag])) out.push('row ' + r.id + ' says ' + r.met + ', but the front matter has ' + q.flag + ': ' + w.front[q.flag] + '; make them agree');
        }
        // O2 holds for every card, version 1 too (21 Dec): the exemption hid 133 untied rows from the person.
        if (r.id === 'O2' && r.met !== 'n/a' && r.evidence.trim() && (!UNIT.test(r.evidence) || NEW_SENTENCE.test(r.evidence))) out.push(O2_UNTIED);
      } else if (!r.evidence.trim()) out.push('row ' + r.id + ' has no answer');
    }
    const lists = def.points || [];
    for (const p of ch.points) {
      const list = lists.find((l) => norm(l.name) === norm(p.list));
      if (!list) { out.push('point ' + (p.id || '(no ID)') + ' in ' + def.name + ' stands under "' + (p.list || def.name) + '"; ' + (lists.length ? 'the lists are ' + lists.map((l) => '### ' + l.name).join(', ') : 'this chapter has no point list')); continue; }
      if (!new RegExp('^' + list.prefix + '\\d+$').test(p.id)) out.push('point ' + (p.id || '(no ID)') + ' in ' + list.name + ': its ID is ' + list.prefix + ' and a number');
      if (p.shape !== 'legacy points' && p.shape !== list.shape) { out.push('point ' + p.id + ' stands under ### ' + list.name + ' in a table "' + HEADS[p.shape] + '"; write ' + HEADS[list.shape]); continue; }
      if (!p.text.trim()) out.push('point ' + p.id + ' says nothing');
      if (p.shape === 'deviations') {
        if (!p.why.trim()) out.push('deviation ' + p.id + ' has no why');
      } else if (p.shape === 'open points') {
        if (!p.problem.trim()) out.push('open point ' + p.id + ' has no problem: say why it is a problem');
        if (!p.proposal.trim()) out.push('open point ' + p.id + ' has no proposal: say what is done when the person blesses it');
        if (!TEMPLATE.needs.includes(p.needs)) out.push('open point ' + p.id + ': needs "' + p.needs + '" is not one of ' + TEMPLATE.needs.join(', ') + '; a bug of your own work you fix, it is no open point');
        if (p.disp && !ISSUE.test(p.disp) && norm(p.disp) !== 'person') out.push('open point ' + p.id + ': disposition "' + p.disp + '" is not an issue (#12, owner/repo#12) or person; the worker leaves it empty');
        if (!legacy) out.push(...whyNotProblems(p, w));
        const dv = /^DV\d+$/.exec(p.text.trim());
        if (dv && !Object.values(w.chapters).some((c) => c.points.some((x) => x.shape === 'deviations' && x.id === dv[0]))) out.push('open point ' + p.id + ' names ' + dv[0] + ', which is no deviation of this card');
      } else {
        if (!TEMPLATE.legacy.criticality.includes(p.crit)) out.push('point ' + p.id + ': criticality "' + p.crit + '" is not one of ' + TEMPLATE.legacy.criticality.join(', '));
        if (!p.disp) out.push('point ' + p.id + ' has no disposition: an issue such as #12, or none');
        else if (!DISPOSITION.test(p.disp)) out.push('point ' + p.id + ': disposition "' + p.disp + '" is not an issue (#12, owner/repo#12) or none');
      }
    }
  }
  // The run flag implementation_trivial: true holds only by the template's rule (20 Dec).
  const design = w.chapters.Design;
  if (!legacy && design && TRUE(w.front.implementation_trivial)) {
    const why = [];
    if (design.points.some((p) => p.shape === 'open points')) why.push('the Design has open points');
    const d2 = design.rows.find((r) => r.id === 'D2');
    if (d2 && d2.met === 'yes') why.push('D2 changes a contract');
    if (norm(kind) === 'spike') why.push('it is a spike');
    if (why.length) out.push('implementation_trivial is true, but ' + why.join(' and ') + '; trivial means: ' + TEMPLATE.trivial);
  }
  const seen = new Set();
  for (const n of w.order) for (const x of [...w.chapters[n].rows, ...w.chapters[n].points]) {
    if (!x.id) continue;
    if (seen.has(x.id)) out.push('ID ' + x.id + ' is used twice; each line keeps its own ID');
    seen.add(x.id);
  }
  return [...new Set(out)];
}
// The colour of a line: g green, y yellow, r red, n grey (not counted).
function colourOf(x) {
  if (x.kind === 'point') {
    // A deviation is the worker's record and counts no colour; an open point is yellow once an issue takes it,
    // red while it waits for the integrator or the person (PS2.11).
    if (x.shape === 'deviations') return 'n';
    if (x.shape === 'open points') return ISSUE.test(x.disp || '') ? 'y' : 'r';
    const c = TEMPLATE.legacy ? TEMPLATE.legacy.criticality : [];
    if (!x.disp || norm(x.disp) === 'none' || x.crit === c[c.length - 1]) return 'r';
    return x.crit === c[0] ? 'g' : 'y';
  }
  if (x.important) return 'r';
  if (x.kind === 'field' || x.fact) return 'n';
  return { yes: 'g', partly: 'y', no: 'r' }[x.met] || 'n';
}
const RANK = { r: 0, y: 1, g: 2, n: 3 };
// The generated Bottom line of a review (design or implementation): the lines to answer, most critical first, the
// shares of the status bar, and each chapter's bottom line.
function bottomLine(w, review) {
  const all = [];
  for (const def of TEMPLATE.chapters) {
    const ch = w.chapters[def.name];
    if (!ch || def.review !== review) continue;
    for (const x of [...ch.rows, ...ch.points]) all.push(Object.assign({}, x, { colour: colourOf(x) }));
  }
  all.sort((a, b) => a.seq - b.seq);
  const lines = all.filter((l) => l.kind === 'point' || l.important || l.colour === 'y' || l.colour === 'r')
    .sort((a, b) => RANK[a.colour] - RANK[b.colour] || a.seq - b.seq);
  const counted = all.filter((l) => l.colour !== 'n');
  const n = counted.length;
  const share = (c) => (n ? Math.round(100 * counted.filter((l) => l.colour === c).length / n) : 0);
  const g = n ? share('g') : 100, y = share('y');
  const bottoms = TEMPLATE.chapters.map((def) => ({ chapter: def.name, text: w.chapters[def.name] ? w.chapters[def.name].bottom : null }));
  return { lines, shares: { g, y, r: 100 - g - y }, bottoms };
}
// The lines that keep Bless greyed out: sent back, or red and not blessed (D2).
const blockers = (lines, answers) => lines.filter((l) => (answers || {})[l.id] === 'send-back' || (l.colour === 'r' && (answers || {})[l.id] !== 'bless')).map((l) => l.id);
// The person's last answer per line ID, newest answer comment first (D3): {id: {act, note, at}}.
function lineAnswers(comments) {
  const out = {};
  for (const c of (comments || []).slice().reverse()) {
    const a = parseAnswer(c && c.body);
    if (!a || a.bad || !a.lines) continue;
    for (const id of Object.keys(a.lines)) if (!out[id]) out[id] = { act: a.lines[id], note: (a.notes || {})[id] || '', at: c.created_at || '' };
  }
  return out;
}
// The part of a work item that a bless covers (21 Dec): the input tab blesses the front matter, Overview and
// Design; the output tab the Implementation and Field report. Later writing (Versions rows, new chapters, the
// footer a session's GitHub access appends) is not blessed and leaves the bless standing. card_runner.py has the
// same function, blessed_part; both tests hold the same hashes of work-item.md.
const SESSION_FOOTER = /\n+-{3,}\n_Generated by \[Claude Code\]\(https:\/\/claude\.ai\/code\)_\s*$/;
const BLESSED_PARTS = { input: ['Overview', 'Design'], output: ['Implementation', 'Field report'] };
function blessedPart(body, tab) {
  let b = String(body || '').replace(/\r\n/g, '\n');
  while (SESSION_FOOTER.test(b)) b = b.replace(SESSION_FOOTER, '');
  const out = [];
  const front = /^---[ \t]*\n[\s\S]*?\n---[ \t]*(?:\n|$)/.exec(b);
  if (tab === 'input' && front) out.push(front[0].trim());
  const heads = [...b.matchAll(/^## (.+?)[ \t]*$/gm)];
  for (const name of BLESSED_PARTS[tab] || []) {
    const i = heads.findIndex((h) => h[1] === name);
    if (i < 0) continue;
    const end = i + 1 < heads.length ? heads[i + 1].index : b.length;
    out.push(b.slice(heads[i].index, end).replace(/\s+$/, ''));
  }
  return out.join('\n\n');
}
// The order of the swipe deck: the cards that are not parked in the given order, then the parked ones in it.
function swipeOrder(items, isParked, order) {
  return order(items.filter((i) => !isParked(i))).concat(order(items.filter(isParked)));
}
module.exports = { STATE_IDS, ANSWERED, ANSWER_MARK, INTEGRATOR, TEMPLATE, stateOfLabel, labelNames, states, stateIdsOf, isOpen, estimateOf,
  parseAnswer, isIntegratorBless, isRecord, judge, problems, frontOf, isWorkItem, workItem, workItemProblems, traceProblems, colourOf,
  bottomLine, blockers, lineAnswers, partsOf, blessedPart, swipeOrder };
