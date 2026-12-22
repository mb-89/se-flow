// A table of a card never needs a sideways scroll (SPEC R5.d). A table that fits stays as it is. In one that does not, the
// long words break; where its columns still do not fit, each row stands as a block, with the name of its column before
// each cell.
'use strict';

const LONG = /(\S{15,})/;

const watch = new ResizeObserver((seen) => {
  for (const { target: wrap, contentRect } of seen) {
    if (!contentRect.width || wrap._width === contentRect.width) continue;
    wrap._width = contentRect.width;
    wrap.classList.remove('tight', 'stacked');
    for (const step of ['tight', 'stacked']) if (wrap.scrollWidth > wrap.clientWidth) wrap.classList.add(step);
  }
});

// `wrap` holds one table, made by the page itself.
function fitTable(wrap) {
  const heads = [...wrap.querySelectorAll('tr:first-child > th')].map((h) => h.textContent.trim());
  for (const tr of wrap.querySelectorAll('tr')) [...tr.children].forEach((c, i) => { if (c.tagName === 'TD' && heads[i]) c.dataset.head = heads[i]; });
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
