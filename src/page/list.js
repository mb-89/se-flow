// The list (SPEC R5.s): one table over the waiting cards, the work and the buffer, like the generic tables of obs-html
// (https://github.com/mb-89/obs-html, cef5a090, src/obs_html/table.js, filter-fields.js and tables.css; MIT, the same
// owner). One line of column heads; under it a header per section, which folds; under that a row per card. A tap on a
// column head sorts inside each section; the funnel filters by group. Fold, sort and filter stay on the device. A row that
// the filter leaves out is hidden, never dropped: what the person typed in it stays, and MVP still shows its card.
'use strict';
const ORDER = require('./order.js');
const { optionsMenu } = require('./options-menu.js');

// Two texts that differ only in capitals are one value: "tf" and "TF" are one group.
const small = (v) => v.toLowerCase();
const same = (v) => (x) => small(x) === small(v);
// The values of the cards with their counts, in natural order (obs-html, artifact.js, facetFields; without its cutoff).
function facet(cards, valueOf) {
  const counts = new Map();
  for (const c of cards) { const v = valueOf(c); if (!v) continue; const x = counts.get(small(v)) || [v, 0]; x[1] += 1; counts.set(small(v), x); }
  return [...counts.values()].sort(([a], [b]) => compare(a, b));
}
// Two sort values, each a text or a list of numbers.
function compare(a, b) {
  if (Array.isArray(a)) { for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] - b[k]; return 0; }
  return ORDER.natural(small(a), small(b));
}
// The rows sorted by a column; ties keep their order, and rows without a value come last.
function sorted(rows, valueOf, dir) {
  return rows.map((r) => [r, valueOf(r) || null]).sort(([, a], [, b]) => (!a || !b ? !a - !b : compare(a, b) * (dir === 'desc' ? -1 : 1))).map(([r]) => r);
}

// o: { el, root: the element of the table, state: what the device kept, keep(state), changed(sort): draws the list again,
//      columns: [{ key, label, name, value(card), filter }], last: the head over the buttons }; name is said where the
//      label is only a sign.
function listTable({ el, root, state, keep, changed, columns, last }) {
  const st = Object.assign({ folds: {}, sort: null, filter: [] }, state);
  const by = columns.find((c) => c.filter);
  const save = () => keep(st);
  const redraw = (sort) => { save(); drawHead(); changed(sort); };

  const heads = new Map();
  const head = el('div', { class: 'list-head' });
  for (const c of columns) {
    const b = el('button', { type: 'button', 'data-sort': c.key }, el('span', { text: c.label }), el('span', { class: 'dir', 'aria-hidden': 'true' }));
    // Ascending, then descending, then the list's own order again.
    b.addEventListener('click', () => {
      const dir = st.sort && st.sort.key === c.key ? st.sort.dir : null;
      st.sort = dir === 'desc' ? null : { key: c.key, dir: dir ? 'desc' : 'asc' };
      redraw(true);
    });
    heads.set(c, b);
    head.append(el('div', { class: 'list-col', 'data-col': c.key }, b));
  }
  const funnel = () => el('span', { class: 'funnel', 'aria-hidden': 'true' });
  const menu = optionsMenu({ label: 'Filter by ' + by.name.toLowerCase(), toggleClass: 'list-filter', panelClass: 'list-values' });
  menu.toggle.append(funnel());
  heads.get(by).parentElement.append(menu.toggle, menu.panel);
  // In the head line, so the table does not move under the open menu, and the sign stays while the page scrolls.
  const clear = el('button', { type: 'button', class: 'list-clear', 'aria-label': 'Clear the filter' }, 'Filtered', el('span', { 'aria-hidden': 'true', text: '×' }));
  clear.addEventListener('click', () => { st.filter = []; menu.close(); redraw(); menu.toggle.focus({ preventScroll: true }); });
  heads.get(columns[0]).parentElement.append(clear);
  head.append(el('div', { class: 'list-col', 'data-col': 'last', text: last }));
  root.append(head);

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
    for (const v of st.filter) if (!all.some(([x]) => same(v)(x))) all.push([v, 0]);
    const sig = JSON.stringify(all);
    if (sig !== drawn) {
      drawn = sig;
      const had = menu.panel.contains(document.activeElement) ? document.activeElement.dataset.value : null;
      menu.panel.replaceChildren(...all.map(([v, n]) => {
        const b = el('button', { type: 'button', 'data-value': v }, el('span', { text: v }), el('small', { text: String(n) }));
        b.addEventListener('click', () => { const rest = st.filter.filter((x) => !same(v)(x)); st.filter = rest.length < st.filter.length ? rest : st.filter.concat(v); redraw(); });
        return b;
      }));
      const again = had != null && [...menu.panel.children].find((b) => b.dataset.value === had);
      if (again) again.focus();
    }
    for (const b of menu.panel.children) b.setAttribute('aria-pressed', String(st.filter.some(same(b.dataset.value))));
  }
  drawHead();

  return {
    // A header that folds: its name and its count. It keeps its fold on the device; `closed` is how it starts.
    section(id, attrs, name, closed) {
      const d = el('details', attrs, el('summary', {}, el('span', { class: 'name', text: name }), ' ', el('span', { class: 'count' })));
      d.open = id in st.folds ? st.folds[id] : !closed;
      d.addEventListener('toggle', () => {
        if (d.open === (id in st.folds ? st.folds[id] : !closed)) return;
        st.folds[id] = d.open;
        save();
      });
      return d;
    },
    values: drawValues,
    // The rows of a section: sorted, else in the order they came.
    rows(list, cardOf) {
      const c = st.sort && columns.find((x) => x.key === st.sort.key);
      return c ? sorted(list, (r) => c.value(cardOf(r)), st.sort.dir) : list;
    },
    lets: (card) => !st.filter.length || st.filter.some(same(by.value(card))),
  };
}

module.exports = { listTable };
