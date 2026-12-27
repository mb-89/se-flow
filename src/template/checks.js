// The item checks (SPEC R2.a, R4.a, R4.c): the page and every writer use this same code. `node flow.html check`
// runs it on a card before an agent writes it; the page lists its problems. Plain functions of the issue or card and
// its comments: no page, no network, no node built-ins. Ported from SE's cockpit (`<script id="item-checks">`).
'use strict';
const flowDef = require('../definition.js');
const B = require('../body.js');
const ANSWERS = require('../answers.js');

// ---------- States ----------
// A check works on the state ids of flow.json. A card (src/card.js) carries its state already. A raw GitHub issue
// carries labels, read by flow.json's mapping: each state lists its labels, the first one written, the others older
// names of the same state.
// A card with no state label is in the queue: ready, or the backlog. Only the Overview is due.
const NO_STATE = 'ready';
const STATE_IDS = flowDef.states.map((s) => s.id);
const END = flowDef.states.filter((s) => s.end).map((s) => s.id);
// { label: stateId } of every state label.
const LABEL_STATE = Object.fromEntries(flowDef.states.flatMap((s) => s.labels.map((l) => [l, s.id])));
// The state id a label names, or null.
const stateOfLabel = (name) => (Object.prototype.hasOwnProperty.call(LABEL_STATE, name) ? LABEL_STATE[name] : null);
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
// The states an integrator's bless fits: an output it blessed, and an input whose bless it carries over.
const INTEGRATOR_STATES = ['input-blessed', 'done'];
function estimateOf(body) {
  const n = B.front(body).fields.estimate_min;
  return typeof n === 'number' && n >= 0 ? n : null;
}
// The newest record must fit the answered state. Which trusted writer wrote it is shown, not judged.
function judge(comments, st) {
  const a = ANSWERS.records(comments).pop();
  if (!a) return { ok: false, why: 'has no answer comment' };
  const app = a.c.performed_via_github_app;
  const by = (a.c.user && a.c.user.login) || 'unknown';
  const via = app ? (app.slug || app.name || 'an app') : null;
  if (a.integrator) {
    return INTEGRATOR_STATES.includes(st) ? { ok: true, by, via, integrator: true, at: a.c.created_at } : { ok: false, why: 'does not fit the newest answer comment (a bless by the integrator)' };
  }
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
// chapter the page generates. The template is src/template/work-item.js: it exists once.
const TEMPLATE = require('./work-item.js');
// A step (src/template/step.js) has chapters of the same rows, so everything here reads it too, by its own template.
const STEP = require('./step.js');
// A work item says `template: work-item`. A body with the chapter `## Overview` is one too: the card runner takes a
// card as in the template by that chapter alone, so the two never differ. The check then asks for the line.
const templateOf = (fields) => String(fields.template || '').split('@')[0];
const isStep = (body) => templateOf(B.front(body).fields) === STEP.name;
function isWorkItem(body) {
  return isStep(body) || templateOf(B.front(body).fields) === TEMPLATE.name || !!B.chapter(body, TEMPLATE.chapters[0].name);
}
const norm = (s) => String(s || '').trim().toLowerCase();
// The shape of a table by its header: one the template names, or null.
function shapeOf(head) {
  const h = head.map(norm);
  return Object.keys(TEMPLATE.heads).find((s) => norm(TEMPLATE.heads[s].join('|')) === h.join('|')) || null;
}
const POINT_SHAPES = ['choices', 'deviations', 'records', 'open points'];
const HEADS = Object.fromEntries(Object.entries(TEMPLATE.heads).map(([s, h]) => [s, h.join(' | ')]));
// The work item of a body: its metadata, its chapters with rows, points and bottom lines, its other sections, and the
// loose text under its point lists: { chapter, list, text } per line that is no row.
// Each row keeps its body order (seq), so the Bottom line can list it stably.
const pointList = (ch, sub) => !!ch && (ch.def.points || []).some((l) => norm(l.name) === norm(sub));
function workItem(body) {
  // A session's GitHub tools add their footer at the end of what they write; it is no part of the last chapter.
  const text = B.withoutFooter(body);
  const lines = B.lines(text);
  const T = isStep(text) ? STEP : TEMPLATE;
  const w = { template: T, front: B.front(text).fields, chapters: {}, order: [], extra: [], tables: [], loose: [] };
  let ch = null, sub = null, seq = 0;
  for (let k = 0; k < lines.length; k++) {
    const { text: line, inert, level, name, row } = lines[k];
    // Under a point list stand its rows and its bottom line, or "None.". Any other text the person would miss.
    if (!row && !level && pointList(ch, sub) && /[\p{L}\p{N}?]/u.test(line.replace(/<[^>]*>/g, '')) && !/^[\s*_-]*(none\b[^?]*$|bottom line:)/i.test(line)) w.loose.push({ chapter: ch.name, list: sub, text: line.trim() });
    if (inert) { if (ch) ch.last = ''; continue; }
    if (level === 2) {
      const def = T.chapters.find((c) => B.same(c.name, name));
      if (!def) { if (!T.other.some((o) => B.same(o, name))) w.extra.push(name); ch = null; continue; }
      ch = { name: def.name, def, rows: [], points: [], bottom: null, outcome: null, last: '', text: [], builder: '' };
      w.chapters[def.name] = ch;
      w.order.push(def.name);
      sub = null;
      continue;
    }
    if (level === 1) { ch = null; continue; }
    if (!ch) continue;
    if (level === 3) { sub = name; ch.last = line; continue; }
    if (row) {
      const block = [];
      while (k < lines.length && lines[k].row) block.push(lines[k++].text);
      k--;
      ch.last = block[block.length - 1];
      const head = B.cells(block[0]);
      if ((ch.def.generated || []).some((g) => B.same(g.name, sub) && norm(g.head.join('|')) === norm(head.join('|')))) continue;
      const shape = shapeOf(head);
      const rows = block.slice(1).filter((l) => !B.isRule(l)).map(B.cells);
      w.tables.push({ chapter: ch.name, under: sub, shape, head });
      if (shape === 'checklist' || shape === 'field report') {
        for (const c of rows) {
          const r = shape === 'checklist'
            ? { kind: 'question', id: c[0] || '', question: c[1] || '', met: norm(c[2]), mark: (c[3] || '').trim(), evidence: c[4] || '' }
            : { kind: 'field', id: c[0] || '', question: c[1] || '', met: '', mark: (c[2] || '').trim(), evidence: c[3] || '' };
          r.important = r.mark === '!';
          const q = ch.def.questions.find((x) => x.id === r.id);
          r.fact = !!(q && q.fact);
          r.cells = c; r.chapter = ch.name; r.seq = seq++;
          ch.rows.push(r);
        }
      } else if (POINT_SHAPES.includes(shape)) {
        for (const c of rows) {
          const x = { kind: 'point', shape, id: c[0] || '', text: c[1] || '', cells: c, list: sub, chapter: ch.name, seq: seq++ };
          if (shape === 'deviations') x.why = c[2] || '';
          else if (shape === 'records') { x.fate = norm(c[2]); x.why = c[3] || ''; }
          else if (shape === 'choices') { x.instead = c[2] || ''; x.why = c[3] || ''; }
          else { x.problem = c[2] || ''; x.needs = norm(c[3]); x.whyNot = c[4] || ''; x.proposal = c[5] || ''; x.disp = (c[6] || '').trim(); }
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
      if (norm(sub) === norm(TEMPLATE.builder)) ch.builder += `${line}\n`;
    }
  }
  return w;
}
// The deviation a point names in place of a text of its own (PS2.11), or null: that point says what the deviation says.
const deviationOf = (w, p) => Object.values(w.chapters).flatMap((c) => c.points).find((x) => x.shape === 'deviations' && x.id === p.text.trim()) || null;
// The choices and deviations of an issue: { id, tab }. Each is a row of its table, or a point `- CH1: ...` of the list for the builder.
const AS_POINT = /^\s*[-*]\s+\**((?:CH|DV)\d+)\b\**\s*[:.]/;
function decisionsOf(body) {
  const out = new Map();
  for (const ch of Object.values(workItem(body).chapters)) {
    const ids = ch.points.filter((p) => ['choices', 'deviations'].includes(p.shape)).map((p) => p.id).concat(ch.builder.split('\n').map((l) => (AS_POINT.exec(l) || [])[1]));
    for (const id of ids) if (/^(CH|DV)\d+$/.test(id || '') && !out.has(id)) out.set(id, { id, tab: ['Implementation', 'Field report'].includes(ch.name) ? 'output' : 'input' });
  }
  return [...out.values()];
}
// What each row and point of a body says, by its ID: { id: text }. An answer to one holds while its text stays (SPEC R5.g).
function sayings(body) {
  const w = workItem(body);
  const all = Object.values(w.chapters).flatMap((c) => [...c.rows, ...c.points]);
  return Object.fromEntries(all.map((x) => [x.id, JSON.stringify([x.cells, x.kind === 'point' && (deviationOf(w, x) || {}).cells])]));
}
const questionsOf = (def, kind) => def.questions.filter((q) => !q.kinds || q.kinds.includes(kind));
// The disposition of an open point (PS2.11): empty from the worker; an issue or person from the integrator.
const ISSUE = /^(#\d+|[\w.-]+\/[\w.-]+#\d+)$/;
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
// What a row says stands in the way of its check, or '' where it says nothing: what is missing is not yet why, and the text of
// the template in place of a reason is none. In other letters the words count only where a sentence or a part of one starts.
const IN_WAY = new RegExp(`(?:^|[^\\p{L}\\p{N}\\s]\\s*)${TEMPLATE.in_way}`, 'iu');
function inWay(text) {
  const s = String(text || '');
  const i = s.indexOf(TEMPLATE.in_way);
  const m = i < 0 && IN_WAY.exec(s);
  if (i < 0 && !m) return '';
  const why = s.slice(i < 0 ? m.index + m[0].length : i + TEMPLATE.in_way.length).trim().replace(/[.\s]+$/, '');
  return /^(none|nothing|n\/a)$/i.test(why) || !/\p{L}/u.test(why.replace(/<[^>]*>/g, '')) ? '' : why;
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
// The words that name options. They may stand in any cell the worker writes of the row: a question is not refused for
// the place of its options.
const OPTIONS = /\b(or|vs|versus|instead of|rather than|whether)\b|\bbetween\b.+\band\b|\boptions:/i;
// The problems of one open point's "Why not you" (20 Dec): the answer to "can you do it yourself?", checked per need.
function whyNotProblems(p, w) {
  const out = [];
  const say = (t) => out.push('open point ' + p.id + ': ' + t);
  const why = p.whyNot.trim();
  // A need's own problem: what the need asks first, the cell as it is, and the cell as it would pass.
  const need = (t) => { const x = TEMPLATE.why_not[p.needs]; say('needs ' + p.needs + ': ' + t + '; it holds | ' + why + ' |; a cell that passes: | ' + x.example + ' |'); };
  if (p.needs === 'decision') {
    // A question to the person is a good hand-in: only one with no options is refused, and the refusal keeps it.
    if (![p.text, p.whyNot, p.proposal].some((x) => OPTIONS.test(x))) need('keep the question, and name the options the person chooses from, as "<a> or <b>"');
    return out;
  }
  if (!why) { say('"Why not you" is empty: say why you cannot do it yourself; what you can do, you do and report in the Field report'); return out; }
  if (p.needs === 'mechanism') {
    const paths = [...why.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim()).filter((x) => /[\/.]/.test(x));
    const where = listOf(w.front.where);
    if (!paths.length) need('name the path outside `where` that must change, in backticks');
    for (const x of paths) if (inWhere(x, where)) say('`' + x + '` is inside `where`: it is your work; do it and report it in the Field report');
  } else if (p.needs === 'design') {
    const ids = new Set(Object.values(w.chapters).flatMap((c) => c.rows.map((r) => r.id)));
    const named = (why.match(/\b[ODM]\d+\b/g) || []).filter((x) => ids.has(x));
    if (!named.length && !/#\d+/.test(why)) need('name the row of this issue that is wrong (such as D3), or the other issue');
  } else if (p.needs === 'access') {
    if (INSTALL.test(why) && !REFUSED.test(why)) need('to install something, install it yourself and report it in the Field report; an access point quotes what refused the run');
  }
  return out;
}
const TRUE = (v) => String(v).trim().toLowerCase() === 'true';
const FACET_REMEDY = 'else add one to the verification column of the trace the project keeps';
const O2_UNTIED = 'row O2: tie each test to a requirement the issue serves (such as F56.c or R4.a), not a sentence on the issue; ' + FACET_REMEDY;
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
      if (!serves.includes(u)) out.push('row O2 names ' + u + ', which is not a facet the issue serves');
    }
  }
  return out;
}
// The problems of a work item body in a state: each names its chapter, row or field.
function workItemProblems(body, st) {
  const w = workItem(body);
  const TEMPLATE = w.template;
  const out = [];
  const kind = w.front.kind;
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
      if (!t.shape) out.push('a table in ' + def.name + ' has the header "' + t.head.join(' | ') + '"; the template knows ' + known.join(', ') + (norm(t.head[2]) === 'criticality' ? '; remedy: write the open point table' : ''));
      else if (!POINT_SHAPES.includes(t.shape) && t.shape !== def.shape) out.push('a ' + t.shape + ' table in ' + def.name + '; this chapter has a ' + def.shape);
    }
    const want = questionsOf(def, kind);
    for (const q of want) if (!ch.rows.some((r) => r.id === q.id)) out.push('row ' + q.id + ' ("' + q.question + '") is missing in ' + def.name);
    for (const r of ch.rows) {
      if (!def.questions.some((q) => q.id === r.id)) { out.push('row ' + (r.id || '(no ID)') + ' in ' + def.name + ' is not a question of the template'); continue; }
      if (!want.some((q) => q.id === r.id)) out.push('row ' + r.id + ' in ' + def.name + ' is only for ' + (def.questions.find((q) => q.id === r.id).kinds || []).join(', '));
      if (r.mark !== '' && r.mark !== '!') out.push('row ' + r.id + ': the ! column holds "' + r.mark + '"; write ! or nothing');
      if (r.kind === 'question') {
        if (!r.met) out.push('row ' + r.id + ' has no Met (' + TEMPLATE.met.join(', ') + ')');
        else if (!TEMPLATE.met.includes(r.met)) out.push('row ' + r.id + ': Met "' + r.met + '" is not one of ' + TEMPLATE.met.join(', '));
        else if (r.met !== TEMPLATE.met[0] && !r.evidence.trim()) out.push('row ' + r.id + ': Met ' + r.met + ' needs an explanation in its evidence');
        else if (r.met === 'partly' && !partsOf(r.evidence)) out.push('row ' + r.id + ': Met partly needs its evidence as "' + TEMPLATE.partly[0] + ' <what is met>. ' + TEMPLATE.partly[1] + ' <what is missing>." with the items of each separated by semicolons');
        const q = def.questions.find((x) => x.id === r.id);
        if (q.fact && TEMPLATE.met.includes(r.met)) {
          if (r.met !== 'yes' && r.met !== 'no') out.push('row ' + r.id + ' states a fact: Met is yes or no, not ' + r.met);
          else if (q.flag && w.front[q.flag] != null && w.front[q.flag] !== '' && (r.met === 'yes') !== TRUE(w.front[q.flag])) out.push('row ' + r.id + ' says ' + r.met + ', but the front matter has ' + q.flag + ': ' + w.front[q.flag] + '; make them agree');
        }
        // O2 holds for every card (21 Dec): an exemption hid 133 untied rows from the person.
        if (r.id === 'O2' && r.met !== 'n/a' && r.evidence.trim() && (!(UNIT.test(r.evidence) || listOf(w.front.serves).some((u) => r.evidence.includes(u))) || NEW_SENTENCE.test(r.evidence))) out.push(O2_UNTIED);
      } else if (!r.evidence.trim()) out.push('row ' + r.id + ' has no answer');
    }
    const lists = def.points || [];
    for (const p of ch.points) {
      const list = lists.find((l) => norm(l.name) === norm(p.list));
      if (!list) { out.push('point ' + (p.id || '(no ID)') + ' in ' + def.name + ' stands under "' + (p.list || def.name) + '"; ' + (lists.length ? 'the lists are ' + lists.map((l) => '### ' + l.name).join(', ') : 'this chapter has no point list')); continue; }
      if (!new RegExp('^' + list.prefix + '\\d+$').test(p.id)) out.push('point ' + (p.id || '(no ID)') + ' in ' + list.name + ': its ID is ' + list.prefix + ' and a number');
      if (p.shape !== list.shape) { out.push('point ' + p.id + ' stands under ### ' + list.name + ' in a table "' + HEADS[p.shape] + '"; write ' + HEADS[list.shape]); continue; }
      if (!p.text.trim()) out.push('point ' + p.id + ' says nothing');
      if (p.shape === 'deviations') {
        if (!p.why.trim()) out.push('deviation ' + p.id + ' has no why');
      } else if (p.shape === 'choices') {
        if (!p.instead.trim()) out.push('choice ' + p.id + ' names no other option: say in "Instead of" what the person can have in its place');
        if (!p.why.trim()) out.push('choice ' + p.id + ' has no why');
      } else if (p.shape === 'records') {
        const named = p.text.match(/\bDEC-\w+/g) || [];
        if (!TEMPLATE.records.includes(p.fate)) out.push('record row ' + p.id + ': "' + p.fate + '" is not one of ' + TEMPLATE.records.join(', '));
        if (!named.length) out.push('record row ' + p.id + ' names no record, such as DEC-U1');
        if (p.fate === TEMPLATE.records[1] && named.length > 1) out.push('record row ' + p.id + ' names ' + named.join(', ') + ': a replaced record has a row of its own');
        if (!p.why.trim()) out.push('record row ' + p.id + ' has no why');
      } else {
        if (!p.problem.trim() && p.needs !== 'decision') out.push('open point ' + p.id + ' has no problem: say why it is a problem');
        if (!p.proposal.trim()) out.push('open point ' + p.id + ' has no proposal: say what is done when the person blesses it');
        if (!TEMPLATE.needs.includes(p.needs)) out.push('open point ' + p.id + ': needs "' + p.needs + '" is not one of ' + TEMPLATE.needs.join(', ') + '; a bug of your own work you fix, it is no open point');
        if (p.disp && !ISSUE.test(p.disp) && norm(p.disp) !== 'person') out.push('open point ' + p.id + ': disposition "' + p.disp + '" is not an issue (#12, owner/repo#12) or person; the worker leaves it empty');
        out.push(...whyNotProblems(p, w));
        if (/^DV\d+$/.test(p.text.trim()) && !deviationOf(w, p)) out.push('open point ' + p.id + ' names ' + p.text.trim() + ', which is no deviation of this issue');
      }
    }
  }
  // The run flag implementation_trivial: true holds only by the template's rule (20 Dec).
  const design = w.chapters.Design;
  if (design && TRUE(w.front.implementation_trivial)) {
    const why = [];
    if (design.points.some((p) => p.shape === 'open points')) why.push('the Design has open points');
    const d2 = design.rows.find((r) => r.id === 'D2');
    if (d2 && d2.met === 'yes') why.push('D2 changes a contract');
    if (norm(kind) === 'spike') why.push('it is a spike');
    if (why.length) out.push('implementation_trivial is true, but ' + why.join(' and ') + '; trivial means: ' + TEMPLATE.trivial + '; remedy: write false, and keep the rows as they are');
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
    // A choice the worker made is yellow: the person sees it and may overturn it; Bless does not wait for it.
    if (x.shape === 'choices') return 'y';
    // A kept record is grey, a replaced one yellow, and one that the list leaves out (records.js) red.
    if (x.shape === 'records') return x.missing ? 'r' : x.fate === TEMPLATE.records[1] ? 'y' : 'n';
    return ISSUE.test(x.disp || '') ? 'y' : 'r';
  }
  if (x.important) return 'r';
  if (x.kind === 'field' || x.fact) return 'n';
  return { yes: 'g', partly: 'y', no: 'r' }[x.met] || 'n';
}
const RANK = { r: 0, y: 1, g: 2, n: 3 };
// A question that waits for the person.
const isQuestion = (x) => x.kind === 'point' && x.needs === 'decision' && colourOf(x) === 'r';
// How much a point matters by its own words: "criticality: high", or "impact high, likelihood low". Criticality counts as
// impact and likelihood at once; 0 where the point states none of them.
const LEVELS = ['low', 'medium', 'high', 'critical'];
const STATES_A = /\b(criticality|impact|likelihood)\b[\s:=*_]*(low|medium|high|critical)\b/gi;
const STATES_B = /\b(low|medium|high|critical)\s+(criticality|impact|likelihood)\b/gi;
function weightOf(text) {
  const t = String(text || ''), said = {};
  for (const m of t.matchAll(STATES_B)) said[m[2].toLowerCase()] = LEVELS.indexOf(m[1].toLowerCase()) + 1;
  for (const m of t.matchAll(STATES_A)) said[m[1].toLowerCase()] = LEVELS.indexOf(m[2].toLowerCase()) + 1;
  const { criticality: c, impact: i, likelihood: l } = said;
  return c ? c * c : (i || l || 0) * (l || i || 0);
}
// The order of the lines (CP1.15, PS2.13): red, then yellow; inside a colour what states its weight, the highest first; then
// what the person decides; then the order of the card.
const weigh = (l) => (l.kind === 'point' ? weightOf((l.cells || []).join(' ')) : 0);
// A gap of the blessed design that the worker closed alone stands above the other lines of its colour.
const closesGap = (l) => l.shape === 'choices' && String(l.text).startsWith(TEMPLATE.gap);
const byWeight = (a, b) => RANK[a.colour] - RANK[b.colour] || closesGap(b) - closesGap(a) || weigh(b) - weigh(a) || isQuestion(b) - isQuestion(a) || a.seq - b.seq;
// Whether a text names the thing `id`: a row that starts with "OP2:" says what became of OP2.
const naming = (id) => new RegExp('(?<![\\w.])' + id.replace(/[^\w]/g, '\\$&') + '(?![\\w]|\\.\\w)');
// The open points of the design that still wait for the person, each with the choice of the implementation that decides it, if one does.
function decided(w) {
  const of = (review, shape) => w.template.chapters.filter((c) => c.review === review && w.chapters[c.name]).flatMap((c) => w.chapters[c.name].points).filter((p) => p.shape === shape);
  return of('design', 'open points').filter((p) => colourOf(p) === 'r').map((p) => [p, of('implementation', 'choices').find((x) => naming(p.id).test(x.text)) || null]);
}
const undecided = (w) => decided(w).filter(([, by]) => !by).map(([p]) => p);
// The generated Bottom line of a review (design, implementation, or both, SPEC R5.y): the lines to answer, most critical first, the
// shares of the status bar, and each chapter's bottom line. `more`: lines of a design that stand in no text (records.js).
function bottomLine(w, review, more = []) {
  const all = more.map((x) => ({ ...x, colour: colourOf(x) }));
  const inIt = (def) => def.review && (review === 'both' || def.review === review);
  // Of both, an open point that the worker decided stands in the line of its decision.
  const pairs = review === 'both' ? decided(w).filter(([, by]) => by) : [];
  for (const def of w.template.chapters) {
    const ch = w.chapters[def.name];
    if (!ch || !inIt(def)) continue;
    for (const x of [...ch.rows, ...ch.points]) {
      if (pairs.some(([p]) => p.id === x.id)) continue;
      const asked = pairs.filter(([, by]) => by.id === x.id).map(([p]) => p);
      all.push(Object.assign({}, x, { colour: colourOf(x) }, asked.length ? { asked } : {}));
    }
  }
  all.sort((a, b) => a.seq - b.seq);
  const lines = all.filter((l) => l.kind === 'point' || l.important || l.colour === 'y' || l.colour === 'r')
    .sort(byWeight);
  const counted = all.filter((l) => l.colour !== 'n');
  const n = counted.length;
  const share = (c) => (n ? Math.round(100 * counted.filter((l) => l.colour === c).length / n) : 0);
  // Both may round up.
  const g = n ? share('g') : 100, y = Math.min(share('y'), 100 - g);
  const bottoms = w.template.chapters.map((def) => ({ chapter: def.name, text: w.chapters[def.name] ? w.chapters[def.name].bottom : null }));
  // What the person decides here: the questions, and the choices the worker made in place of one.
  const questions = lines.filter(isQuestion), choices = lines.filter((l) => l.shape === 'choices');
  // Where the result differs from what the person blessed.
  const deviations = lines.filter((l) => l.shape === 'deviations');
  // A question that an issue took waits for nobody here, and text outside the table of a point list is no line: a review
  // names both.
  const taken = lines.filter((l) => l.needs === 'decision' && !isQuestion(l));
  const loose = w.loose.filter((l) => inIt(w.template.chapters.find((c) => c.name === l.chapter)));
  return { lines, questions, choices, deviations, taken, loose, shares: { g, y, r: 100 - g - y }, bottoms };
}
// Whether a card's text holds a question that waits for the person: such a card comes first in their queue (SPEC R3.e).
// The page sorts at each draw, so a text with no cell "decision" is not read in full.
const asksPerson = (body, review) => /\|[\W_]*decision[\W_]*\|/i.test(body || '') && isWorkItem(body) && bottomLine(workItem(body), review).questions.length > 0;
// The lines that keep Bless greyed out: sent back, or red and not blessed (D2).
const blockers = (lines, answers) => lines.filter((l) => (answers || {})[l.id] === 'send-back' || (l.colour === 'r' && (answers || {})[l.id] !== 'bless')).map((l) => l.id);
// The person's last answer per line ID, newest answer comment first (D3): {id: {act, note, at}}.
function lineAnswers(comments) {
  const out = {}, gone = {};
  for (const a of ANSWERS.records(comments).reverse()) {
    // A yes that was taken back takes its lines along.
    if (a.act === 'take-back') { gone[a.tab] = true; continue; }
    if (gone[a.tab] && /^bless/.test(a.act)) { gone[a.tab] = false; continue; }
    for (const id of Object.keys(a.lines || {})) if (!out[id]) out[id] = { act: a.lines[id], note: (a.notes || {})[id] || '', by: a.by || '', at: a.c.created_at || '' };
  }
  return out;
}
module.exports = { decisionsOf, STATE_IDS, ANSWERED, TEMPLATE, stateOfLabel, labelNames, states, stateIdsOf, isOpen, estimateOf,
  judge, problems, isWorkItem, isStep, workItem, deviationOf, sayings, workItemProblems, traceProblems, colourOf, isQuestion, asksPerson,
  naming, undecided, byWeight, bottomLine, blockers, lineAnswers, listOf, partsOf, inWay, inWhere };
