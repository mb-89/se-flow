// A table of a card never needs a sideways scroll (SPEC R5.d). A table that fits stays as it is. In one that does not, the
// long words break; where its columns still do not fit, or get so little room that a sentence runs down in a thin strip,
// each row stands as a block, with the name of its column before each cell. Short cells share a line.
'use strict';

const LONG = /(\S{15,})/;
const ROOM = 90;   // what a column needs on average, in px
const SHORT = 12;  // a column whose cells hold no more characters than this shares its line

const watch = new ResizeObserver((seen) => {
  for (const { target: wrap, contentRect } of seen) {
    if (!contentRect.width || wrap._width === contentRect.width) continue;
    wrap._width = contentRect.width;
    wrap.classList.remove('tight', 'stacked');
    for (const step of ['tight', 'stacked']) if (wrap.scrollWidth > wrap.clientWidth) wrap.classList.add(step);
    if (contentRect.width < ROOM * wrap._columns) wrap.classList.add('stacked');
  }
});

// `wrap` holds one table, made by the page itself.
function fitTable(wrap) {
  const heads = [...wrap.querySelectorAll('tr:first-child > th')].map((h) => h.textContent.trim());
  const rows = [...wrap.querySelectorAll('tr')].map((tr) => [...tr.children]).filter((r) => r.some((c) => c.tagName === 'TD'));
  const short = heads.map((h, i) => rows.every((r) => !r[i] || r[i].textContent.trim().length <= SHORT));
  wrap._columns = Math.max(heads.length, ...rows.map((r) => r.length));
  // A short first cell and the one after it name the row: they stand first in its block, with no name of a column.
  for (const r of rows) r.forEach((c, i) => {
    const names = short[0] && i < 2;
    if (heads[i] && !names) c.dataset.head = heads[i];
    if (names || short[i]) c.classList.add('in-line');
  });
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
  watch.observe(wrap);
  return wrap;
}

module.exports = { fitTable };
