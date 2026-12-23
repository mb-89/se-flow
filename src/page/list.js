// The list (SPEC R5.s): one table over the waiting cards, the work and the buffer, as the generic tables of obs-html
// (https://github.com/mb-89/obs-html, cef5a090, src/obs_html/table.js and tables.css; MIT, the same owner). One line of
// column heads; under it a header per group, which folds; under that a row per card. A tap on a head sorts inside each
// group; the options menu at the end of the heads has the panels Filter, Group / Sort and Properties. The device keeps what
// was picked. Changed: one level of groups; a row that the filter leaves out is hidden, never dropped, so what the person
// typed in it stays and MVP still shows its card; on a phone the further columns stand under the title, for nothing scrolls
// sideways. Left out: the query line and its YAML, the pages, the views, moving and resizing a column.
'use strict';
const ORDER = require('./order.js');
const { optionsMenu } = require('./options-menu.js');
const { filterFields } = require('./filter-fields.js');
const { compile } = require('./query.js');

// Two texts that differ only in capitals are one value: "tf" and "TF" are one group.
const small = (v) => String(v).toLowerCase();
const none = (v) => v == null || v === '';
const compare = (a, b) => (typeof a === 'number' ? a - b : ORDER.natural(small(a), small(b)));
// The values of the cards with their counts, in natural order (obs-html, artifact.js, facetFields; without its cutoff).
function facet(cards, valueOf) {
  const counts = new Map();
  for (const c of cards) { const v = valueOf(c); if (none(v)) continue; const x = counts.get(small(v)) || [v, 0]; x[1] += 1; counts.set(small(v), x); }
  return [...counts.values()].sort(([a], [b]) => compare(a, b));
}
// The cards by the sort levels [[valueOf, dir]], the first one first. Equal ones keep their order, and a card without a
// value comes last in both directions.
function sorted(cards, levels) {
  return cards.map((c) => [c, levels.map(([valueOf]) => valueOf(c))]).sort(([, a], [, b]) => {
    for (const [n, [, dir]] of levels.entries()) {
      const d = none(a[n]) || none(b[n]) ? none(a[n]) - none(b[n]) : compare(a[n], b[n]) * (dir === 'desc' ? -1 : 1);
      if (d) return d;
    }
    return 0;
  }).map(([c]) => c);
}

// o: { el, root: the element of the table, state: what the device kept, keep(state), changed(sort): draws the list again,
//      columns, last: the head over the buttons, by: the key of the group the table starts with }.
// A column: { key, label, value(card): what it sorts by; and where it needs them: short: its head on a phone, menu: its name
// in the menu, name: its name for a reader of the screen, text(card) or draw(cell, card): what it shows, cls, em: its width, unique: no two cards have one value, shown: from the
// start, stays: cannot be hidden, pick: the filter offers it, groups: true, or its values [{ id, name, closed, stands: its header is there with no card too }] in order,
// also: a second name of it for the filter, marks(card): words that the filter finds in it beside what it shows }.
function listTable({ el, root, state, keep, changed, columns, last, by }) {
  const lead = columns.filter((c) => c.shown);
  const st = Object.assign({ folds: {}, group: { key: by, dir: 'asc' }, sorts: [{ key: lead[0].key, dir: 'asc' }], picked: {}, words: '', good: '', shown: lead.map((c) => c.key) }, state);
  const of = (key) => columns.find((c) => c.key === key);
  const nameOf = (c) => c.menu || c.label;
  const textOf = (c, card) => { const v = c.text ? c.text(card) : c.value(card); return none(v) ? '' : String(v); };
  // The filter language reads the words. A text that it cannot read keeps the filter of the last one that it could (`good`).
  const names = columns.flatMap((c) => [nameOf(c), c.also]).filter(Boolean).map(small);
  // The device may remember anything: what is no filter, or one that this version cannot read, filters nothing.
  for (const k of ['words', 'good']) if (typeof st[k] !== 'string') st[k] = '';
  st.picked = Object.fromEntries(Object.entries(st.picked || {}).filter(([k, vs]) => of(k) && Array.isArray(vs)));
  let query = compile(''), unread;
  function read(text) {
    try { query = compile(text, names); st.good = text; unread = ''; } catch (e) { unread = e.message; }
  }
  // What the filter finds in a card: each column by its name in the menu; one with nothing in it is not there.
  function record(card) {
    const all = columns.map((c) => [c, [textOf(c, card), ...(c.marks ? c.marks(card) : [])].filter(Boolean).join(' ')]);
    return { text: all.map(([, t]) => t).join(' '), fields: Object.fromEntries(all.filter(([, t]) => t).flatMap(([c, t]) => [nameOf(c), c.also].filter(Boolean).map((n) => [small(n), t]))) };
  }
  read(st.good);
  if (unread) st.good = '';
  read(st.words);
  // One more sort level. No two cards have one rank, so a level after it would sort nothing: the rank stays the last one.
  const also = (key, dir) => { const isLast = (s) => !!of(s.key).unique; return [...st.sorts.filter((s) => !isLast(s)), { key, dir }, ...st.sorts.filter(isLast)]; };
  const redraw = (sort) => { keep(st); drawHead(); drawOrder(); drawColumns(); changed(sort); };

  // ---------- The heads ----------
  const heads = new Map();
  const head = el('div', { class: 'list-head' });
  for (const c of columns) {
    const b = el('button', { type: 'button', 'data-sort': c.key }, el('span', { class: c.short ? 'long' : '', text: c.label }), c.short ? el('span', { class: 'short', text: c.short }) : null, el('span', { class: 'dir', 'aria-hidden': 'true' }));
    // Ascending, then descending; with Shift as a further level.
    b.addEventListener('click', (e) => {
      const was = st.sorts.find((s) => s.key === c.key), dir = was && was.dir === 'asc' ? 'desc' : 'asc';
      if (!e.shiftKey) st.sorts = [{ key: c.key, dir }];
      else if (was) was.dir = dir;
      else st.sorts = also(c.key, dir);
      redraw(true);
    });
    const cell = el('div', { class: 'list-col', 'data-col': c.key }, b);
    if (!c.shown) cell.dataset.more = '1';
    heads.set(c, { b, cell });
    head.append(cell);
  }
  head.append(el('div', { class: 'list-col', 'data-col': 'last', text: last }));

  const funnel = () => el('span', { class: 'funnel', 'aria-hidden': 'true' });
  const menu = optionsMenu({ label: 'Table options', toggleClass: 'list-options', panelClass: 'list-menu' });
  menu.toggle.append(el('span', { class: 'sign', 'aria-hidden': 'true' }, '\u2637', funnel()));
  head.append(menu.toggle, menu.panel);
  const clear = el('button', { type: 'button', class: 'list-clear', 'aria-label': 'Clear the filter', text: '×' });
  const filtered = el('div', { class: 'list-filtered' }, el('span', {}, funnel(), 'Filtered', clear));
  clear.addEventListener('click', () => { st.picked = {}; find.value = ''; typed(); menu.close(); redraw(); menu.toggle.focus({ preventScroll: true }); });
  root.append(filtered, head);

  const isFiltered = () => !!st.good.trim() || Object.keys(st.picked).length > 0;
  const isShown = (c) => st.shown.includes(c.key);
  // While the menu is open the sign takes and gives no room: nothing moves under the finger that picks.
  const drawFiltered = () => { if (menu.panel.hidden) filtered.hidden = !isFiltered(); };
  menu.panel.addEventListener('toggle', drawFiltered);
  function drawHead() {
    for (const [c, { b, cell }] of heads) {
      const s = st.sorts.find((x) => x.key === c.key), dir = s ? s.dir : '';
      cell.hidden = !isShown(c);
      b.dataset.dir = dir;
      b.setAttribute('aria-label', (c.name || c.label) + (dir ? ', sorted ' + (dir === 'asc' ? 'ascending' : 'descending') : ''));
      b.lastElementChild.textContent = dir ? SIGN[dir] : '';
    }
    // The widths of the columns: --lead of the table's own, --more of the further ones (src/page/index.html).
    root.style.setProperty('--lead', lead.filter(isShown).map((c) => (c.stays ? 'minmax(0, 1fr)' : `var(--w-${c.key})`)).join(' '));
    root.style.setProperty('--more', columns.filter((c) => !c.shown && isShown(c)).map((c) => (c.em || 8) + 'em').join(' '));
    root.style.setProperty('--title-at', 1 + lead.filter(isShown).findIndex((c) => c.stays));
    root.dataset.filtered = isFiltered() ? '1' : '';
    drawFiltered();
    fit();
  }
  // Where the further columns go: into the line of the row, with the buttons under it, or under the title. The title keeps
  // its room.
  function fit() {
    const title = [...heads].find(([c]) => c.stays)[1].cell;
    const roomy = (room) => { root.dataset.room = room; return title.getBoundingClientRect().width >= 12 * parseFloat(getComputedStyle(root).fontSize); };
    if (!columns.some((c) => !c.shown && isShown(c))) root.dataset.room = '';
    else if (root.clientWidth && !roomy('row') && !roomy('acts')) root.dataset.room = 'below';
    // The last head keeps the place of the options free where no head of the buttons is there.
    const end = columns.filter((c) => isShown(c) && (c.shown || root.dataset.room !== 'below')).pop();
    for (const [c, { cell }] of heads) cell.classList.toggle('end', c === end);
  }
  new ResizeObserver(fit).observe(root);

  // ---------- The menu: Filter, Group / Sort, Properties ----------
  const tabs = el('div', { class: 'pills' });
  menu.panel.append(tabs);
  const panels = [];
  function panel(name) {
    const b = el('button', { type: 'button', class: 'pill', 'aria-expanded': 'false', text: name });
    const box = el('section', { 'aria-label': name });
    box.hidden = true;
    b.addEventListener('click', () => {
      const open = box.hidden;
      for (const p of panels) { p.box.hidden = p.box !== box || !open; p.b.setAttribute('aria-expanded', String(!p.box.hidden)); }
    });
    panels.push({ b, box });
    tabs.append(b);
    menu.panel.append(box);
    return box;
  }
  const pill = (attrs, text, click) => { const b = el('button', { type: 'button', class: 'pill', ...attrs }, text); b.addEventListener('click', click); return b; };
  // A panel drawn again keeps the focus: on the same pill, else on the first one after it is gone.
  function refill(box, ...kids) {
    const at = box.contains(document.activeElement) ? document.activeElement.dataset.pill : null;
    box.replaceChildren(...kids);
    if (at != null) ([...box.querySelectorAll('.pill')].find((b) => b.dataset.pill === at) || box.querySelector('.pill')).focus({ preventScroll: true });
  }

  const filterBox = panel('Filter');
  const find = el('input', { type: 'search', class: 'list-find', 'aria-label': 'Filter table', placeholder: 'Filter table', autocomplete: 'off', 'data-dictate': 'off' });
  find.value = st.words;
  // Why the text cannot be read. It stands there only then.
  const why = el('p', { class: 'list-why', id: 'list-why', role: 'status' });
  const drawWhy = () => { why.textContent = unread; why.hidden = !unread; if (unread) { find.setAttribute('aria-invalid', 'true'); find.setAttribute('aria-describedby', why.id); } else for (const a of ['aria-invalid', 'aria-describedby']) find.removeAttribute(a); };
  const typed = () => { st.words = find.value; read(st.words); drawWhy(); };
  drawWhy();
  find.addEventListener('input', () => { typed(); redraw(); });
  const fieldBox = el('div', { class: 'pills' });
  filterBox.append(find, why, fieldBox);
  const isPicked = (key, v) => (st.picked[key] || []).some((x) => small(x) === small(v));
  const fields = filterFields({ el, container: fieldBox, isSelected: isPicked, onSelect(key, v) {
    const was = st.picked[key] || [], now = isPicked(key, v) ? was.filter((x) => small(x) !== small(v)) : was.concat(v);
    if (now.length) st.picked[key] = now; else delete st.picked[key];
    redraw();
  } });
  function drawFields(cards, more) {
    fields.draw(columns.filter((c) => c.pick).map((c) => {
      const values = facet(cards, c.value);
      // A picked value whose last card has gone stays in the list, to take it back.
      for (const v of st.picked[c.key] || []) if (!values.some(([x]) => small(x) === small(v))) values.push([v, 0]);
      return { key: c.key, label: c.label, values, more };
    }).filter((f) => f.values.length > 1 || st.picked[f.key]));
  }

  const SIGN = { asc: '↑', desc: '↓' };
  const orderBox = panel('Group / Sort');
  function drawOrder() {
    const part = (label, id, among, levels, add, set) => el('section', { 'aria-label': label }, el('h3', { text: label }),
      levels.length ? el('div', { class: 'pills' }, ...levels.flatMap((l, n) => [
        pill({ 'data-pill': id + '-turn-' + l.key, title: 'Reverse' }, `${n + 1}. ${nameOf(of(l.key))} ${SIGN[l.dir]}`, () => { l.dir = l.dir === 'asc' ? 'desc' : 'asc'; redraw(true); }),
        pill({ 'data-pill': id + '-off-' + l.key, 'aria-label': 'Remove ' + nameOf(of(l.key)) }, '×', () => set(levels.filter((x) => x !== l)))])) : null,
      el('div', { class: 'pills' }, ...among.map((c) => {
        const on = levels.some((l) => l.key === c.key);
        return pill({ 'data-pill': id + '-' + c.key, 'aria-pressed': String(on) }, nameOf(c), () => set(on ? levels.filter((l) => l.key !== c.key) : add(c.key, 'asc')));
      })));
    refill(orderBox,
      part('Group by', 'group', columns.filter((c) => c.groups), st.group ? [st.group] : [], (key, dir) => [{ key, dir }], (l) => { st.group = l[0] || null; redraw(true); }),
      part('Sort by', 'sort', columns, st.sorts, also, (l) => { st.sorts = l; redraw(true); }));
  }
  const columnBox = panel('Properties');
  function drawColumns() {
    refill(columnBox, el('div', { class: 'pills' }, ...columns.map((c) => {
      const b = pill({ 'data-pill': c.key, 'aria-pressed': String(isShown(c)) }, nameOf(c), () => {
        st.shown = isShown(c) ? st.shown.filter((k) => k !== c.key) : st.shown.concat(c.key);
        redraw();
      });
      b.disabled = !!c.stays;
      return b;
    })));
  }
  drawHead();
  drawOrder();
  drawColumns();

  // ---------- The groups and the rows ----------
  const sections = new Map();      // id -> <details>
  // A header that folds: its caption and its count. `closed` is how it starts.
  function section(id, caption, closed) {
    let d = sections.get(id);
    if (!d) {
      d = el('details', { class: 'queue' + (caption ? '' : ' bare'), 'data-queue': id }, el('summary', {}, el('span', { class: 'name', text: caption, title: caption }), ' ', el('span', { class: 'count' })), el('div', { class: 'items' }));
      const start = () => (id in st.folds ? st.folds[id] : !closed);
      d.open = start();
      d.firstElementChild.addEventListener('click', (e) => { if (d.dataset.empty) e.preventDefault(); });
      d.addEventListener('toggle', () => { if (d.open !== start()) { st.folds[id] = d.open; keep(st); } });
      sections.set(id, d);
    }
    return d;
  }
  // The headers of the grouping with their cards, in order. Without a grouping: one, and no line for it.
  function groups(cards) {
    const c = st.group && of(st.group.key);
    if (!c) return [{ el: section('all', ''), cards }];
    // A sort by the grouped column turns the headers too.
    const turned = (st.sorts.find((s) => s.key === c.key) || st.group).dir === 'desc';
    const listed = Array.isArray(c.groups) ? c.groups : facet(cards, c.value).map(([v]) => ({ id: c.key + ':' + small(v), value: v, name: c.label + ': ' + v }));
    const out = turned ? [...listed].reverse() : [...listed];
    if (listed !== c.groups && cards.some((x) => none(c.value(x)))) out.push({ id: c.key + ':', value: '', name: c.label + ': none' });
    return out.map((g) => ({ el: section(g.id, g.name, g.closed), stands: g.stands, cards: cards.filter((x) => small(c.value(x) || '') === small('value' in g ? g.value : g.name)) }));
  }

  return {
    // What to draw: [{ el: a header that folds, its rows in .items; cards: its cards in order }], for the cards in the order
    // of the rank. The headers stand in the table, those of another grouping are gone.
    // `more`: there are cards that are not read yet, so a count is the least there is.
    groups(cards, more) {
      drawFields(cards, more);
      const levels = st.sorts.map((s) => [of(s.key).value, s.dir]);
      const now = groups(sorted(cards, levels));
      // First those that are no more, so that no other one moves: a row that moves loses the focus.
      for (const [id, d] of sections) if (!now.some((g) => g.el === d)) { d.remove(); sections.delete(id); }
      let at = head;
      for (const g of now) { if (at.nextElementSibling !== g.el) at.after(g.el); at = g.el; }
      return now;
    },
    // Exactly these rows in a header, in order. The row that has the focus stands still, and the others move around it.
    put(box, rows) {
      for (const x of [...box.children]) if (!rows.includes(x)) x.remove();
      const still = Math.max(0, rows.findIndex((x) => x.parentNode === box && x.contains(document.activeElement)));
      if (rows.length && rows[still].parentNode !== box) box.prepend(rows[still]);
      for (let n = still - 1; n >= 0; n--) if (rows[n + 1].previousElementSibling !== rows[n]) rows[n + 1].before(rows[n]);
      for (let n = still + 1; n < rows.length; n++) if (rows[n - 1].nextElementSibling !== rows[n]) rows[n - 1].after(rows[n]);
    },
    // A header says how many rows it shows; one that shows none is not there. One that stands says 0 once all is read, and
    // has nothing to unfold then.
    count({ el: d, cards, stands }, more) {
      const n = d.querySelectorAll('.items > :not([hidden])').length, empty = !!stands && !cards.length && !more;
      d.hidden = !n && !empty;
      d.dataset.empty = empty ? '1' : '';
      if (empty) d.firstElementChild.tabIndex = -1; else d.firstElementChild.removeAttribute('tabindex');
      d.querySelector('.count').textContent = n + (more ? '+' : '');
    },
    // The cells of a row, into `box`, before what else is in it.
    cells(box, card) {
      const want = columns.filter(isShown);
      if (box.dataset.cols !== want.map((c) => c.key).join()) {
        box.dataset.cols = want.map((c) => c.key).join();
        for (const x of box.querySelectorAll(':scope > .cell, :scope > .more')) x.remove();
        // Each names its place: the mark of a row stands over the title, and no cell gives way to it.
        const cell = (c, n) => el('span', { class: 'cell ' + (c.cls || ''), 'data-col': c.key, 'data-label': c.label, style: 'grid-column: ' + (n + 1) });
        const own = want.filter((c) => c.shown), more = want.filter((c) => !c.shown).map((c, n) => cell(c, own.length + n));
        box.prepend(...own.map(cell), ...(more.length ? [el('span', { class: 'more' }, ...more)] : []));
      }
      for (const x of box.querySelectorAll('.cell')) {
        const c = of(x.dataset.col);
        if (c.draw) c.draw(x, card);
        else if (x.textContent !== textOf(c, card)) x.textContent = textOf(c, card);
      }
    },
    // Whether the filter lets a card through: one of the picked values of each field, and what the words ask.
    lets(card) {
      if (!Object.entries(st.picked).every(([key, vs]) => vs.some((v) => small(of(key).value(card) || '') === small(v)))) return false;
      try { return query.match(record(card)); } catch (e) { return true; } // a fault of the filter hides nothing
    },
  };
}

module.exports = { listTable };
