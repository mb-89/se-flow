// The Versions of a card (the person's decision of 21 Dec, se-flow #27): every card update names its model, so the
// send-back rate per model can be measured. The section `## Versions` holds one table:
//   | Version | Date | Event | Model | What changed |
// A row's Model is the tier (haiku, sonnet, opus), a model id (claude-...), or person. `push` fills an empty Model cell
// of the new row with the tier of the card's phase, so no agent writes a model name; it refuses an update whose newest
// row is not new. The runner and the sweep stamp their own row. Shared: no node built-ins.
'use strict';

const HEAD = ['Version', 'Date', 'Event', 'Model', 'What changed'];
const MODEL = /^(haiku|sonnet|opus|person|claude-[\w.-]+)$/;
const ROW_FORM = `| v<n> | <YYYY-MM-DD> | <event> | <model> | <what changed> |`;

// The word a row names for a model id: its tier (claude-sonnet-… is sonnet), or the id itself.
const modelWord = (model) => { const m = /^claude-(haiku|sonnet|opus)(-|$)/.exec(String(model || '')); return m ? m[1] : String(model || ''); };

const cellsOf = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
const lineOf = (cells) => `| ${cells.join(' | ')} |`;
const clean = (t) => String(t == null ? '' : t).replace(/\|/g, '/').replace(/\s+/g, ' ').trim();

// The section's table: { lines, at: index of its first line in the body's lines, head, model: column or -1,
// rows: [{ v, cells, i }] }, or null where the body has none.
function parse(body) {
  const lines = String(body || '').replace(/\r\n/g, '\n').split('\n');
  const h = lines.findIndex((l) => /^##\s+Versions\s*$/.test(l));
  if (h < 0) return null;
  let end = lines.findIndex((l, i) => i > h && /^##\s/.test(l));
  if (end < 0) end = lines.length;
  const first = lines.findIndex((l, i) => i > h && i < end && /^\s*\|/.test(l));
  if (first < 0) return { lines, section: h, at: -1, head: [], model: -1, rows: [] };
  let last = first;
  while (last + 1 < end && /^\s*\|/.test(lines[last + 1])) last++;
  const head = cellsOf(lines[first]);
  const rows = [];
  for (let i = first + 1; i <= last; i++) {
    if (/^\s*\|?\s*:?-{2,}/.test(lines[i])) continue;
    const cells = cellsOf(lines[i]);
    const m = /^v(\d+)$/i.exec(cells[0] || '');
    if (m) rows.push({ v: Number(m[1]), cells, i });
  }
  return { lines, section: h, at: first, last, head, model: head.map((x) => x.toLowerCase()).indexOf('model'), rows };
}

const newest = (t) => (t && t.rows.length ? t.rows.reduce((a, b) => (b.v > a.v ? b : a)) : null);
const top = (body) => { const r = newest(parse(body)); return r ? r.v : 0; };

// The problems of an update from `before` to `after`: its newest Versions row is new and names its model.
function check(before, after) {
  const t = parse(after);
  if (!t || t.at < 0) return [`the body has no "## Versions" table; every card update adds a row that names its model: ${lineOf(HEAD)}, then ${ROW_FORM}`];
  if (t.model < 0) return [`the Versions table has no Model column; expected the header ${lineOf(HEAD)}`];
  const row = newest(t);
  const was = top(before);
  if (!row || row.v <= was) return [`the newest Versions row is v${row ? row.v : 0}, as before the update; add v${was + 1}: ${ROW_FORM}`];
  const model = row.cells[t.model] || '';
  if (!MODEL.test(model)) return [`Versions row v${row.v} names no model ("${model}"); expected haiku, sonnet, opus, a claude- model id, or person`];
  return [];
}

// The body with a Model column (an older table gets one, empty in its old rows).
function withModel(t) {
  if (t.model >= 0) return t;
  const lines = t.lines.slice();
  const at = Math.min(3, t.head.length);
  for (let i = t.at; i <= t.last; i++) {
    const cells = cellsOf(lines[i]);
    const sep = /^\s*\|?\s*:?-{2,}/.test(lines[i]);
    cells.splice(at, 0, i === t.at ? 'Model' : sep ? '---' : '');
    lines[i] = lineOf(cells);
  }
  return parse(lines.join('\n'));
}

// The body after an update from `before`, with its newest row new and naming `row.model`: the writer's own new row
// gets the model; without one, a row is added. row: { date, event, model, what }.
function stamp(before, after, row) {
  let t = parse(after);
  const front = /^---[ \t]*\n[\s\S]*?\n---[ \t]*(\n|$)/.exec(String(after || ''));
  if (!t || t.at < 0) {
    const head = front ? front[0] : '';
    const rest = String(after || '').slice(head.length).replace(/^\n+/, '');
    const section = !t ? `## Versions\n\n${lineOf(HEAD)}\n|---|---|---|---|---|\n` : null;
    if (section) return stamp(before, `${head}${head ? '\n' : ''}${section}\n${rest}`, row);
    // A heading without a table: the table goes under it.
    const lines = t.lines.slice();
    lines.splice(t.section + 1, 0, '', lineOf(HEAD), '|---|---|---|---|---|');
    return stamp(before, lines.join('\n'), row);
  }
  t = withModel(t);
  const lines = t.lines.slice();
  const last = newest(t);
  const was = top(before);
  if (last && last.v > was) {
    const cells = last.cells.slice();
    cells[t.model] = row.model;
    lines[last.i] = lineOf(cells);
  } else {
    const cells = new Array(t.head.length).fill('');
    cells[0] = `v${Math.max(was, last ? last.v : 0) + 1}`;
    const put = (name, v) => { const i = t.head.map((x) => x.toLowerCase()).indexOf(name); if (i >= 0) cells[i] = clean(v); };
    put('date', row.date);
    put('event', row.event);
    put('model', row.model);
    put('what changed', row.what);
    lines.splice(t.last + 1, 0, lineOf(cells));
  }
  return lines.join('\n');
}

// The body with `model` in the Model cell of its new newest row, where that cell is empty or the table has no Model
// column; any other body as it is.
function fill(before, after, model) {
  const t = parse(after);
  const row = t && t.at >= 0 ? newest(t) : null;
  if (!row || row.v <= top(before)) return after;
  if (t.model >= 0 && String(row.cells[t.model] || '').trim()) return after;
  return stamp(before, after, { model });
}

module.exports = { HEAD, MODEL, parse, check, stamp, fill, newest, modelWord };
