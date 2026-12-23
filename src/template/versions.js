// The Versions of a card: each update of its text adds a row that says when, by whom and what changed. The section
// `## Versions` holds one table:
//   | Version | Date | Event | By | What changed |
// By is the owner of the work, as its claim names it (session:<id>, run:<id>), or person. `push` fills an empty one, so an
// agent writes none. No row asks for a model: a cloud session may not write one into a repository. The runner and the sweep
// stamp their own row. An older table with a Model column keeps it, and new rows leave it empty. Shared: no node built-ins.
'use strict';
const B = require('../body.js');

const HEAD = ['Version', 'Date', 'Event', 'By', 'What changed'];
// What changed is a label of a few words: the page shows it as the one line of its version (SPEC R5.f).
const WORDS = 6;
const wordsOf = (t) => String(t || '').trim().split(/\s+/).filter(Boolean);
const firstWords = (t) => wordsOf(t).slice(0, WORDS).join(' ') + (wordsOf(t).length > WORDS ? '…' : '');
const ROW_FORM = `| v<n> | <YYYY-MM-DD> | <event> | | <what changed, in at most ${WORDS} words> |`;

const lineOf = (cells) => `| ${cells.map((c) => c.replace(/\|/g, '\\|')).join(' | ')} |`;
const clean = (t) => String(t == null ? '' : t).replace(/\|/g, '/').replace(/\s+/g, ' ').trim();

// The section's table: { lines, at: index of its first line in the body's lines, head, by: column or -1,
// rows: [{ v, cells, i }] }, or null where the body has none.
function parse(body) {
  const all = B.lines(body);
  const lines = all.map((l) => l.text);
  const h = all.findIndex((l) => l.level === 2 && B.same(l.name, 'Versions'));
  if (h < 0) return null;
  let end = all.findIndex((l, i) => i > h && (l.level === 1 || l.level === 2));
  if (end < 0) end = lines.length;
  const first = all.findIndex((l, i) => i > h && i < end && l.row);
  if (first < 0) return { lines, section: h, at: -1, head: [], by: -1, rows: [] };
  let last = first;
  while (last + 1 < end && all[last + 1].row) last++;
  const head = B.cells(lines[first]);
  const rows = [];
  for (let i = first + 1; i <= last; i++) {
    if (B.isRule(lines[i])) continue;
    const cells = B.cells(lines[i]);
    const m = /^v(\d+)$/i.exec(cells[0] || '');
    if (m) rows.push({ v: Number(m[1]), cells, i });
  }
  return { lines, section: h, at: first, last, head, by: head.map((x) => x.toLowerCase()).indexOf('by'), rows };
}

const newest = (t) => (t && t.rows.length ? t.rows.reduce((a, b) => (b.v > a.v ? b : a)) : null);
const top = (body) => { const r = newest(parse(body)); return r ? r.v : 0; };

// The problems of an update from `before` to `after`: its newest Versions row is new and says what changed.
function check(before, after) {
  const t = parse(after);
  if (!t || t.at < 0) return [`the body has no "## Versions" table; every update of a card adds a row: ${lineOf(HEAD)}, then ${ROW_FORM}; leave By empty, push fills it`];
  const row = newest(t);
  const was = top(before);
  if (!row || row.v <= was) return [`the newest Versions row is v${row ? row.v : 0}, as before the update; add v${was + 1}: ${ROW_FORM}; leave By empty, push fills it`];
  return [];
}

const whatOf = (t, row) => { const i = t.head.findIndex((x) => B.same(x, 'What changed')); return i < 0 ? '' : row.cells[i]; };
// The new rows of an update that say more than a label. An old row stays as it is, also where the writer gave it another number.
function long(before, after) {
  const t = parse(after), was = top(before);
  const old = new Set(B.lines(before).filter((l) => l.row).flatMap((l) => B.cells(l.text)));
  return (t ? t.rows : []).filter((r) => r.v > was && !old.has(whatOf(t, r)) && wordsOf(whatOf(t, r)).length > WORDS)
    .map((r) => `the Versions row v${r.v} has ${wordsOf(whatOf(t, r)).length} words in What changed; expected at most ${WORDS}; remedy: name the change in ${WORDS} words, and write the rest into its chapter`);
}

// The body with a By column (an older table gets one, empty in its old rows).
function withBy(t) {
  if (t.by >= 0) return t;
  const lines = t.lines.slice();
  const at = Math.min(3, t.head.length);
  for (let i = t.at; i <= t.last; i++) {
    const cells = B.cells(lines[i]);
    const sep = B.isRule(lines[i]);
    cells.splice(at, 0, i === t.at ? 'By' : sep ? '---' : '');
    lines[i] = lineOf(cells);
  }
  return parse(lines.join('\n'));
}

// The body after an update from `before`, with its newest row new and naming `row.by`: the writer's own new row
// gets it; without one, a row is added. row: { date, event, by, what }.
function stamp(before, after, row) {
  let t = parse(after);
  if (!t || t.at < 0) {
    const { raw: head, rest: text } = B.front(after);
    const rest = text.replace(/^\n+/, '');
    const section = !t ? `## Versions\n\n${lineOf(HEAD)}\n|---|---|---|---|---|\n` : null;
    if (section) return stamp(before, `${head}${head ? '\n' : ''}${section}\n${rest}`, row);
    // A heading without a table: the table goes under it.
    const lines = t.lines.slice();
    lines.splice(t.section + 1, 0, '', lineOf(HEAD), '|---|---|---|---|---|');
    return stamp(before, lines.join('\n'), row);
  }
  t = withBy(t);
  const lines = t.lines.slice();
  const last = newest(t);
  const was = top(before);
  if (last && last.v > was) {
    const cells = last.cells.slice();
    cells[t.by] = row.by;
    // A run has nobody who writes the row anew, so its words are cut; a session is told (long).
    const at = t.head.findIndex((x) => B.same(x, 'What changed'));
    if (row.what !== undefined && at >= 0) cells[at] = firstWords(cells[at]);
    lines[last.i] = lineOf(cells);
  } else {
    const cells = new Array(t.head.length).fill('');
    cells[0] = `v${Math.max(was, last ? last.v : 0) + 1}`;
    const put = (name, v) => { const i = t.head.map((x) => x.toLowerCase()).indexOf(name); if (i >= 0) cells[i] = clean(v); };
    put('date', row.date);
    put('event', row.event);
    put('by', row.by);
    put('what changed', firstWords(clean(row.what)));
    lines.splice(t.last + 1, 0, lineOf(cells));
  }
  return lines.join('\n');
}

// The body with `by` in the By cell of its new newest row, where that cell is empty or the table has no such column; any
// other body as it is.
function fill(before, after, by) {
  const t = parse(after);
  const row = t && t.at >= 0 ? newest(t) : null;
  if (!row || row.v <= top(before)) return after;
  if (t.by >= 0 && String(row.cells[t.by] || '').trim()) return after;
  return stamp(before, after, { by });
}

module.exports = { HEAD, WORDS, firstWords, parse, check, long, stamp, fill, newest, lineOf };
