// The structure of a card's body: the one reader of its Markdown. Every module that looks for a heading, a chapter, a
// table or the front matter reads it here, because a line pattern of its own does not know what a line stands in:
// "## Design" inside a code fence is text of a draft, no chapter. Shared: no node built-ins.
//
//   front(body)          { fields, rest, has, raw, unread }: the front matter as plain values, its text, the text after it, and
//                        its lines that hold no value
//   lines(body)          [{ text, inert, level, name, row }] per line. An inert line is front matter, or stands in a code
//                        fence or in an HTML block: it has no structure. A heading has its level and its name, else 0, ''.
//                        row: it is a row of a table, with outer pipes or without, as GitHub reads it
//   fences(body)         [{ info, text }] per code fence: what stands behind its opening signs, and the lines in it, whole. A fence
//                        in a quote is none, and one that is not closed neither
//   chapters(body)       [{ name, text, inner }]: each "## " chapter up to the next one; inner is without its heading
//   chapter(body, name)  the first chapter of that name, or null
//   same(a, b)           whether two names are the same: case and outer space do not count
//   isRule(line)         whether a row is the row of dashes under the head
//   cells(line)          the cells of a table row
//   withoutFooter(body)  the body without the footers a session's GitHub access appended
'use strict';

const plain = (body) => String(body || '').replace(/\r\n/g, '\n');

const unquoted = (s) => { const q = /^"(.*)"$/.exec(s) || /^'(.*)'$/.exec(s); return q ? q[1] : s; };
function scalar(s) {
  const t = s.trim();
  const u = unquoted(t);
  if (u !== t) return u;
  if (u === 'true') return true;
  if (u === 'false') return false;
  // A name like 5.0 or 5.10 is no number: it would lose its zero.
  return /^-?\d+(\.\d+)?$/.test(u) && String(Number(u)) === u ? Number(u) : u;
}

// `key: value`, `key: [a, "b"]`, true, false and numbers: enough for the metadata of a card.
function front(body) {
  const text = plain(body);
  const m = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(\n|$)/.exec(text);
  const fields = {}, unread = [];
  if (!m) return { fields, rest: text, has: false, raw: '', unread };
  for (const line of m[1].split('\n')) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) { if (/^\s*[^#\s]/.test(line)) unread.push(line.trim()); continue; }
    const v = kv[2].trim();
    if (/^\[.*\]$/.test(v)) fields[kv[1]] = (v.slice(1, -1).match(/("[^"]*"|'[^']*'|[^,]+)/g) || []).map(scalar).filter((x) => x !== '');
    else fields[kv[1]] = scalar(v);
  }
  return { fields, rest: text.slice(m[0].length), has: true, raw: m[0], unread };
}

// What opens a block without structure, as GitHub reads Markdown. A fence may stand in a list item or a quote.
const FENCE = /^((?:[ \t]*(?:[-*+]|\d{1,9}[.)]|>)(?=[ \t`~]))*[ \t]*)(`{3,}(?=[^`]*$)|~{3,})/;
const HTML = [[/^ {0,3}<!--/, /-{2}>/], [/^ {0,3}<(?:pre|script|style|textarea)(?=[\s>]|$)/i, /<\/(?:pre|script|style|textarea)>/i],
  // The other block tags hold plain HTML up to the next empty line; after it, Markdown goes on inside the tag.
  [/^ {0,3}<\/?(?:article|aside|blockquote|center|dd|details|div|dl|dt|figure|footer|h[1-6]|header|hr|iframe|li|main|nav|ol|p|section|summary|table|tbody|td|tfoot|th|thead|tr|ul)(?=\s|\/?>|$)/i, /^[ \t]*$/]];
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+([^]*?))??(?:[ \t]+#+)?[ \t]*$/;

// A test for the last line of the block that `line` opens, or null where it opens none. The test answers 'in' for a
// line of the block, 'last' for its last one, and 'out' for a line that ended it by standing outside.
function blockOf(line) {
  const f = FENCE.exec(line);
  if (f) {
    const close = new RegExp('^[ \\t>]*' + f[2][0] + '{' + f[2].length + ',}[ \\t]*$');
    // A fence in a list item or a quote ends with it, closed or not: at a line that starts at the margin.
    const nested = /[^ ]| {4}/.test(f[1]);
    return (l) => (nested && /^[^\s>]/.test(l) ? 'out' : close.test(l) ? 'last' : 'in');
  }
  const h = HTML.find(([open]) => open.test(line));
  if (!h) return null;
  const ends = (l) => (h[1].test(l) ? 'last' : 'in');
  return ends(line) === 'last' ? () => 'out' : ends;
}

// A table's head: a line with a pipe, over a row of dashes with as many cells.
const PIPE = /(?<!\\)\|/;
const RULE = /^\s*\|?(\s*:?-+:?\s*\|)*\s*:?-+:?\s*\|?\s*$/;
const headOf = (line, next) => PIPE.test(line) && PIPE.test(next || '') && RULE.test(next) && cells(line).length === cells(next).length;

function lines(body) {
  const { raw, rest } = front(body);
  const out = raw ? raw.replace(/\n$/, '').split('\n').map((text) => ({ text, inert: true, level: 0, name: '', row: false })) : [];
  if (raw && !raw.endsWith('\n')) return out;
  let block = null, table = false, fenced = false;
  const all = rest.split('\n');
  all.forEach((text, i) => {
    const at = block ? block(text) : 'out';
    if (at === 'out') { block = blockOf(text); fenced = !!block && FENCE.test(text); }
    const h = block ? null : HEADING.exec(text);
    // A line with no pipe at its start is a row in a table whose head has its row of dashes, or it is that head.
    table = !block && !h && PIPE.test(text) && (table || headOf(text, all[i + 1]));
    out.push({ text, inert: !!block, level: h ? h[1].length : 0, name: h ? (h[2] || '').trim() : '', row: table || (!block && /^\s*\|/.test(text)), ...(fenced && block && at !== 'in' ? { fence: at === 'out' ? 'open' : 'close' } : {}) });
    if (at === 'last') block = null;
  });
  return out;
}

function fences(body) {
  const out = [];
  let on = null;
  for (const l of lines(body)) {
    if (l.fence === 'open') {
      const [all, pad] = FENCE.exec(l.text);
      // What stands before the opening signs stands before each line too.
      on = pad.includes('>') ? null : { info: l.text.slice(all.length).trim(), pad: new RegExp(`^[ \\t]{0,${pad.length}}`), text: [] };
    } else if (l.fence === 'close') {
      if (on) out.push({ info: on.info, text: on.text.map((t) => `${t}\n`).join('') });
      on = null;
    } else if (on) on.text.push(l.text.replace(on.pad, ''));
  }
  return out;
}

const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

function chapters(body) {
  const all = lines(body);
  const text = (from, to) => all.slice(from, to).map((l) => l.text).join('\n');
  const at = all.flatMap((l, i) => (l.level === 2 ? [i] : []));
  return at.map((i, k) => ({ name: all[i].name, text: text(i, at[k + 1]), inner: text(i + 1, at[k + 1]) }));
}
const chapter = (body, name) => chapters(body).find((c) => same(c.name, name)) || null;

const isRule = (line) => /^\s*\|?\s*:?-{2,}/.test(line);
// The outer pipes off, split at each pipe that is not escaped.
function cells(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

const FOOTER = /(?<!\n)\n+-{3,}[ \t]*\n+_Generated by \[Claude Code\]\([^)\n]*\)_\s*$/;
function withoutFooter(body) {
  let b = plain(body);
  while (FOOTER.test(b)) b = b.replace(FOOTER, '');
  return b;
}

module.exports = { front, lines, fences, chapters, chapter, same, isRule, cells, withoutFooter };
