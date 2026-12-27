// A table of a card never needs a sideways scroll (SPEC R5.d). A table that fits stays as it is. In one that does not, the
// long words break; where its columns still do not fit, or get so little room that a sentence runs down in a thin strip,
// each row stands as a block, with the name of its column before each cell. Short cells share a line.
// Each row shows one line, and a tap on it shows it whole (R5.f): the rule of the pipe tables of obs-html
// (https://github.com/mb-89/obs-html, cef5a09, src/obs_html/pipe-tables.js; MIT, the same owner), in part. A row has a sign to unfold it
// only while a cell of it is cut or it is open. Changed: a tap anywhere on the row counts, and a row that stands as a block is
// one line as a whole; there a checklist shows its answer beside the ID, for a long question would hide it. Left out: the titles of the cells, the search and the pages of a print.
'use strict';

const { heads: { checklist: [, , MET] } } = require('../template/work-item.js');

const LONG = /(\S{15,})/;
const ROOM = 90;   // what a column needs on average, in px
const SHORT = 12;  // a column whose cells hold no more characters than this shares its line

// Whether a box is cut: its content goes over it.
const isCut = (box) => box.scrollHeight - box.clientHeight > 1 || box.scrollWidth - box.clientWidth > 1;
const signOf = (row) => row.querySelector('.row-sign');
const isOpen = (row) => 'open' in row.dataset;
function label(row) {
  const sign = signOf(row);
  sign.setAttribute('aria-expanded', String(isOpen(row)));
  sign.setAttribute('aria-label', `${isOpen(row) ? 'Fold' : 'Unfold'} ${row.cells[0].textContent.trim()}`.trim());
}
function measure(row) {
  if (isOpen(row)) return;
  const cut = [row, ...row.querySelectorAll('.cell-box')].some((b) => b.getClientRects().length && isCut(b));
  if (!cut && signOf(row)) signOf(row).remove();
  if (!cut || signOf(row)) return;
  const sign = document.createElement('button');
  sign.type = 'button'; sign.className = 'row-sign';
  row.cells[0].firstElementChild.prepend(sign);
  label(row);
}
// A tap on a link is the link's, and a text that is being marked in the row stays marked.
const marked = (row) => { const s = getSelection(); return !!String(s) && s.containsNode(row, true); };
function turn(e) {
  const row = e.currentTarget;
  if (!signOf(row) || e.target.closest('a, summary') || marked(row)) return;
  if (isOpen(row)) delete row.dataset.open; else row.dataset.open = '';
  label(row);
  measure(row);
}

// A chapter that is folded has no width: its tables are measured when it opens.
const watch = new ResizeObserver((seen) => {
  for (const { target: wrap, contentRect } of seen) {
    if (!contentRect.width || wrap._width === contentRect.width) continue;
    wrap._width = contentRect.width;
    wrap.classList.remove('tight', 'stacked');
    for (const step of ['tight', 'stacked']) if (wrap.scrollWidth > wrap.clientWidth) wrap.classList.add(step);
    if (contentRect.width < ROOM * wrap._columns) wrap.classList.add('stacked');
    wrap._rows.forEach(measure);
    // The signs take room too.
    if (wrap.scrollWidth > wrap.clientWidth && !wrap.matches('.stacked')) { wrap.classList.add('tight', 'stacked'); wrap._rows.forEach(measure); }
  }
});

// `wrap` holds one table, made by the page itself.
function fitTable(wrap) {
  const heads = [...wrap.querySelectorAll('tr:first-child > th')].map((h) => h.textContent.trim());
  const trs = [...wrap.querySelectorAll('tr')].filter((tr) => tr.closest('.table-wrap') === wrap && tr.querySelector(':scope > td'));
  const rows = trs.map((tr) => [...tr.children]);
  const short = heads.map((h, i) => rows.every((r) => !r[i] || r[i].textContent.trim().length <= SHORT));
  wrap._columns = Math.max(heads.length, ...rows.map((r) => r.length));
  // A short first cell and the one after it name the row: they stand first in its block, with no name of a column.
  for (const r of rows) r.forEach((c, i) => {
    const names = short[0] && i < 2;
    if (heads[i] && !names) c.dataset.head = heads[i];
    if (names || short[i]) c.classList.add('in-line');
  });
  const met = heads.indexOf(MET);
  if (met > 0 && short[0]) for (const r of rows) if (r[met]) { r[met].classList.add('answer'); if (r[met].textContent.trim()) r[0].dataset.answer = r[met].textContent.trim(); }
  const texts = document.createTreeWalker(wrap, NodeFilter.SHOW_TEXT), long = [];
  while (texts.nextNode()) if (LONG.test(texts.currentNode.nodeValue)) long.push(texts.currentNode);
  for (const t of long) {
    t.replaceWith(...t.nodeValue.split(LONG).filter(Boolean).map((part) => {
      if (!LONG.test(part)) return part;
      const s = document.createElement('span');
      s.className = 'long'; s.textContent = part;
      return s;
    }));
  }
  for (const tr of trs) {
    for (const [i, c] of [...tr.children].entries()) if (!i || c.childNodes.length) { const box = document.createElement('div'); box.className = 'cell-box'; box.append(...c.childNodes); c.append(box); }
    tr.addEventListener('click', turn);
  }
  wrap._rows = trs;
  watch.observe(wrap);
  return wrap;
}

module.exports = { fitTable };
