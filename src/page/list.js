// The list (SPEC R5.s): one table over the waiting cards, the work and the buffer, like the generic tables of obs-html
// (https://github.com/mb-89/obs-html, cef5a090, src/obs_html/table.js, filter-fields.js and tables.css; MIT, the same
// owner). One line of column heads; under it a header per section, which folds; under that a row per card. A tap on a
// column head sorts inside each section; the funnel filters by group. Fold, sort and filter stay on the device.
'use strict';
const ORDER = require('./order.js');
const { optionsMenu } = require('./options-menu.js');

// The values of the rows with their counts, in natural order (obs-html, artifact.js, facetFields; without its cutoff).
function facet(rows, valueOf) {
  const counts = new Map();
  for (const r of rows) { const v = valueOf(r); if (v) counts.set(v, (counts.get(v) || 0) + 1); }
  return [...counts].sort(([a], [b]) => ORDER.natural(a, b));
}
// Two sort values, each a text, a list of numbers, or null for none.
function compare(a, b) {
  if (Array.isArray(a)) { for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] - b[k]; return 0; }
  return ORDER.natural(a, b);
}
// The rows sorted by a column; ties keep their order, and rows without a value come last.
function sorted(rows, valueOf, dir) {
  return rows.map((r) => [r, valueOf(r) || null]).sort(([, a], [, b]) => (!a || !b ? !a - !b : compare(a, b) * (dir === 'desc' ? -1 : 1))).map(([r]) => r);
}

// o: { el, root: the element of the table, state: what the device kept, keep(state), changed(): draws the list again,
//      columns: [{ key, label, name, value(card), filter }] }; name is said where the label is only a sign.
function listTable({ el, root, state, keep, changed, columns }) {
  const st = Object.assign({ folds: {}, sort: null, filter: [] }, state);
  const by = columns.find((c) => c.filter);
  const save = () => keep(st);
  const redraw = () => { save(); drawHead(); changed(); };

  const heads = new Map();
  const head = el('div', { class: 'list-head' });
  for (const c of columns) {
    const b = el('button', { type: 'button', 'data-sort': c.key }, el('span', { text: c.label }), el('span', { class: 'dir', 'aria-hidden': 'true' }));
    // Ascending, then descending, then the list's own order again.
    b.addEventListener('click', () => {
      const dir = st.sort && st.sort.key === c.key ? st.sort.dir : null;
      st.sort = dir === 'desc' ? null : { key: c.key, dir: dir ? 'desc' : 'asc' };
      redraw();
    });
    heads.set(c, b);
    head.append(el('div', { class: 'list-col', 'data-col': c.key }, b));
  }
  const funnel = () => el('span', { class: 'funnel', 'aria-hidden': 'true' });
  const menu = optionsMenu({ label: 'Filter by ' + by.name.toLowerCase(), toggleClass: 'list-filter', panelClass: 'list-values' });
  menu.toggle.append(funnel());
  heads.get(by).parentElement.append(menu.toggle, menu.panel);
  const clear = el('button', { type: 'button', class: 'list-clear', 'aria-label': 'Clear the filter' }, funnel(), 'Filtered', el('span', { 'aria-hidden': 'true', text: '×' }));
  clear.addEventListener('click', () => { st.filter = []; menu.close(); redraw(); menu.toggle.focus({ preventScroll: true }); });
  root.append(clear, head);

  function drawHead() {
    for (const [c, b] of heads) {
      const dir = st.sort && st.sort.key === c.key ? st.sort.dir : '';
      b.dataset.dir = dir;
      b.setAttribute('aria-label', c.name + (dir ? ', sorted ' + (dir === 'asc' ? 'ascending' : 'descending') : ''));
      b.lastElementChild.textContent = dir === 'asc' ? '↑' : dir === 'desc' ? '↓' : '';
    }
    clear.hidden = !st.filter.length;
    root.dataset.filtered = st.filter.length ? '1' : '';
  }
  // The values stay in place while the person picks: only a new set of values or counts draws them again.
  let drawn = null;
  function drawValues(cards) {
    const all = facet(cards, by.value);
    // A chosen value whose last card has gone stays in the list, to take it back.
    for (const v of st.filter) if (!all.some(([x]) => x === v)) all.push([v, 0]);
    const sig = JSON.stringify(all);
    if (sig !== drawn) {
      drawn = sig;
      const had = menu.panel.contains(document.activeElement) ? document.activeElement.dataset.value : null;
      menu.panel.replaceChildren(...all.map(([v, n]) => {
        const b = el('button', { type: 'button', 'data-value': v }, el('span', { text: v }), el('small', { text: String(n) }));
        b.addEventListener('click', () => { st.filter = st.filter.includes(v) ? st.filter.filter((x) => x !== v) : st.filter.concat(v); redraw(); });
        return b;
      }));
      const again = had != null && [...menu.panel.children].find((b) => b.dataset.value === had);
      if (again) again.focus();
    }
    for (const b of menu.panel.children) b.setAttribute('aria-pressed', String(st.filter.includes(b.dataset.value)));
  }
  drawHead();

  return {
    // A header that folds: its name and its count. It keeps its fold on the device; `closed` is how it starts.
    section(id, attrs, name, closed) {
      const d = el('details', attrs, el('summary', {}, el('span', { class: 'name', text: name }), ' ', el('span', { class: 'count', text: '–' })));
      d.open = id in st.folds ? st.folds[id] : !closed;
      d.addEventListener('toggle', () => {
        if (d.open === (id in st.folds ? st.folds[id] : !closed)) return;
        st.folds[id] = d.open;
        save();
      });
      return d;
    },
    values: drawValues,
    // The rows of a section: those the filter lets through, sorted, else in the order they came.
    rows(list, cardOf) {
      const c = st.sort && columns.find((x) => x.key === st.sort.key);
      const kept = st.filter.length ? list.filter((r) => st.filter.includes(by.value(cardOf(r)))) : list;
      return c ? sorted(kept, (r) => c.value(cardOf(r)), st.sort.dir) : kept;
    },
  };
}

module.exports = { facet, sorted, listTable };
