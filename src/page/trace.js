// What a card is for (SPEC R5.u), read from the project's trace file (the setting `trace`): `levels` names the steps,
// bottom to top, and `items` maps an id to { kind, title, text, why, path, up, way, every, quality, implied }. `up`
// names the items it serves. The project states the `way` of each requirement and part: the item on each step above it,
// null where nobody names one; `every` marks what holds for every card, and `quality` is the ISO quality of a quality
// requirement, and `implied` marks a value that a story serves without naming it. `chain` picks from that file; `draw`
// makes the diagram of it.
'use strict';

// A value of another form in the file counts as none.
const list = (x) => (Array.isArray(x) ? x : []);

// The picture is the way of the first requirement the card serves that is not marked `every`, else of the first; beside it
// stands only what is on the same way: the same use case and the same value. The rest is not in it: the page names all that
// the card serves beside it. Null where the file states no way for the card.
//   rows: the requirements first, each { level, boxes: [{ key, id, units }] }. A box with no id is a step nobody names.
//   lines: [key below, key above, true where the file does not name it], step by step, the lowest first.
//   every: the other units of the card, which hold for every card.
function chain(trace, serves) {
  const items = (trace && trace.items) || {}, levels = list(trace && trace.levels), top = levels.length - 1;
  const units = serves.filter((u) => list((items[u] || {}).way).length).map((u) => ({
    u, id: items[u].kind === levels[0] ? u : list(items[u].up)[0] || u, way: levels.slice(1).map((l, k) => (typeof items[u].way[k] === 'string' ? items[u].way[k] : '')), every: !!items[u].every,
  }));
  const main = units.find((x) => !x.every) || units[0];
  if (!main || top < 1) return null;
  // One box for the parts of a requirement.
  const boxes = new Map();
  for (const x of units.filter((y) => y === main || (!y.every && y.way[0] === main.way[0] && y.way[top - 1] === main.way[top - 1]))) {
    const b = boxes.get(x.id) || { key: '0:' + x.id, id: x.id, units: [] };
    if (x.u !== x.id) b.units.push(x.u);
    boxes.set(x.id, b);
  }
  const rows = [{ level: levels[0], boxes: [...boxes.values()] }], lines = [];
  for (let k = 1; k <= top; k++) {
    const id = main.way[k - 1], key = k + ':' + id;
    for (const b of rows[k - 1].boxes) lines.push([b.key, key, !id || !b.id || (k > 1 && !(items[id] || {}).implied && !list((items[b.id] || {}).up).includes(id))]);
    rows.push({ level: levels[k], boxes: [{ key, id, units: [] }] });
  }
  return { rows, lines, every: units.filter((x) => x !== main && x.every).map((x) => x.u) };
}

const LINE = 14, AIR = 8, STEP = 20;     // the height of a line of text, of the rest of a box, and between two rows, in px
const GAP = 3, WIDE = 84;                // between two boxes, and the most of a box, in per cent

// The diagram, or null without a chain: the card at the bottom, and each step above what serves it. Hover, focus or a tap
// on a box shows its details. `el` is the page's maker of elements; card: { id, title, serves, repo }. On a `narrow` page
// at most two boxes stand side by side, else three, and the next ones in a row above; where they are small, a box has three
// lines of text, else two.
function draw(el, trace, card, narrow) {
  const c = chain(trace, card.serves), side = narrow ? 2 : 3;
  if (!c) return null;
  const tall = narrow || c.rows[0].boxes.length > 2 ? 3 : 2, BOX = tall * LINE + AIR;
  const svgEl = (tag, attrs) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
  const item = (id) => trace.items[id] || {}, at = (id) => trace.levels.indexOf(item(id).kind);
  // A few words for a box: the title, else what the thing shall do. An id with no number is a name and needs none.
  const words = (id) => item(id).title || (/\d/.test(id) ? String(item(id).text || '').replace(/^[^.:]*?\b(shall|should)\s+/i, '') : '');
  // [id, words] of a box: "F2.a, b" names two parts of F2, and one part alone speaks for itself.
  const named = (b) => (b.card ? [card.id, card.title] : !b.units.length ? [b.id, words(b.id)]
    : [b.units.map((u, n) => (n && u.startsWith(b.id + '.') ? u.slice(b.id.length + 1) : u)).join(', '), words(b.units.length === 1 ? b.units[0] : b.id)]);
  const code = (text) => String(text || '').split('`').map((t, n) => (n % 2 ? el('code', { text: t }) : t));
  const par = (id, title, text, cls) => el('p', cls ? { class: cls } : {}, el('b', { text: id }), title ? ' ' + title + (text ? ':' : '') : '', ...(text ? [' ', ...code(text)] : []));
  const quality = (id) => (item(id).quality ? [el('p', { class: 'meta', text: item(id).quality })] : []);
  function details(b) {
    if (b.card) return [par(card.id, card.title), ...(c.every.length ? [el('p', { class: 'meta', text: 'As every issue, it also keeps:' })] : []), ...c.every.flatMap((u) => [par(u, item(u).title, item(u).text), ...quality(u)])];
    const x = item(b.id), out = [par(b.id, x.title), ...quality(b.id)];
    for (const u of b.units) out.push(par(u, item(u).title, item(u).text));
    if (x.text) out.push(el('p', {}, ...code(x.text)));
    if (x.why) out.push(el('p', { class: 'meta' }, ...code(x.why)));
    const line = c.lines.find((l) => l[1] === b.key);
    if (line && line[2]) out.push(el('p', { class: 'meta', text: (line[0].slice(2) || 'No ' + trace.levels[line[0][0]]) + ' does not name it.' }));
    // What it also comes from, which is no step above it: a risk, a decision, another requirement.
    for (const u of list(x.up)) if (at(u) <= at(b.id)) out.push(par(u, item(u).kind, words(u), 'meta'));
    if (x.path && typeof x.path === 'string') out.push(el('p', {}, el('a', { href: 'https://github.com/' + card.repo + '/blob/HEAD/' + x.path.split('/').map(encodeURIComponent).join('/'), target: '_blank', rel: 'noopener noreferrer', text: x.path.split('/').pop() })));
    return out;
  }

  // Each box has its place in per cent, so the lines need no measuring and fit any width.
  const [needs, ...above] = c.rows, first = [];
  for (let n = 0; n < needs.boxes.length; n += side) first.push({ level: '', boxes: needs.boxes.slice(n, n + side) });
  first[first.length - 1].level = needs.level;
  const rows = [{ level: '', boxes: [{ key: 'card', id: card.id, card: true }] }, ...first, ...above];
  const height = (BOX + STEP) * (rows.length - 1) + BOX;
  const svg = svgEl('svg', { viewBox: '0 0 100 ' + height, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const plot = el('div', { class: 't-plot' }, svg);
  const root = el('div', { class: 'trace', role: 'group', 'aria-label': 'What ' + card.id + ' serves' }, plot);
  root.style.height = height + 'px';
  root.style.setProperty('--box', BOX + 'px');
  root.style.setProperty('--lines', tall);
  const spots = new Map(); // key -> { x, top, box, b }
  for (let k = rows.length - 1; k >= 0; k--) {
    const { level, boxes } = rows[k], top = height - BOX - (BOX + STEP) * k;
    const room = 100 - GAP * (boxes.length - 1), w = Math.min(WIDE, room / boxes.length);
    let x = (room - w * boxes.length) / 2;
    if (level) root.append(el('span', { class: 't-level', 'aria-hidden': 'true', text: level, style: `top:${top}px` }));
    for (const b of boxes) {
      const style = `left:${x}%;top:${top}px;width:${w}%;height:var(--box)`, name = b.card ? '' : needs.boxes.includes(b) ? needs.level : level;
      const [id, text] = named(b);
      const box = b.id
        ? el('button', { type: 'button', class: 't-box' + (b.card ? ' t-card' : ''), style, 'aria-label': [name, id, text].filter(Boolean).join(' ') }, el('span', {}, el('b', { text: id }), text ? ' ' + text : ''))
        : el('span', { class: 't-box t-none', style, role: 'img', 'aria-label': 'no ' + level });
      box.dataset.box = b.key;
      spots.set(b.key, { x: x + w / 2, top, box, b });
      plot.append(box);
      x += w + GAP;
    }
  }
  const lines = c.rows[0].boxes.map((b) => ['card', b.key, false]).concat(c.lines).map(([a, b, standIn]) => {
    const s = spots.get(a), t = spots.get(b), y = t.top + BOX, m = (s.top + y) / 2;
    const path = svgEl('path', { d: `M${s.x} ${s.top}C${s.x} ${m} ${t.x} ${m} ${t.x} ${y}` });
    if (standIn) path.setAttribute('class', 't-none');
    svg.append(path);
    return { a, b, path };
  });

  // The details: one box over the page. The mouse shows them while it is there; a tap, a click or Enter keeps them.
  const tip = el('div', { class: 't-tip', role: 'note' });
  let shown = null, kept = false, timer = null;
  const outside = (e) => { if (!root.contains(e.target)) hide(); };
  function hide() {
    clearTimeout(timer);
    if (!shown) return;
    if (tip.contains(document.activeElement)) shown.box.focus();
    tip.remove();
    for (const e of root.querySelectorAll('.on')) e.classList.remove('on');
    document.removeEventListener('pointerdown', outside);
    shown = null; kept = false;
  }
  function show(s) {
    clearTimeout(timer);
    if (shown === s) return;
    hide();
    shown = s;
    tip.replaceChildren(...details(s.b));
    // Beside the diagram on a wide page, under the box on a narrow one (the styles read --top); never under the edge.
    tip.style.setProperty('--top', s.top + 'px');
    tip.style.marginTop = '';
    s.box.after(tip);
    const r = tip.getBoundingClientRect(), beside = r.right <= root.getBoundingClientRect().left;
    if (beside) tip.style.marginTop = -Math.max(0, Math.min(r.bottom - innerHeight + 8, r.top - 60)) + 'px';
    // The way through this box, down to the card and up to the value.
    s.box.classList.add('on');
    for (const [from, to] of [['a', 'b'], ['b', 'a']]) {
      const way = new Set([s.b.key]);
      for (const l of from === 'a' ? lines : lines.slice().reverse()) if (way.has(l[from])) { way.add(l[to]); l.path.classList.add('on'); svg.append(l.path); }
    }
    document.addEventListener('pointerdown', outside);
  }
  const later = (fn, ms) => { clearTimeout(timer); timer = setTimeout(fn, ms); };
  // On its way to the details the mouse crosses other boxes: only one it rests on changes them.
  for (const s of spots.values()) {
    if (!s.box.matches('button')) continue;
    s.box.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && !kept) later(() => show(s), shown ? 250 : 60); });
    s.box.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && shown) clearTimeout(timer); });
    s.box.addEventListener('focus', () => { if (s.box.matches(':focus-visible')) show(s); });
    s.box.addEventListener('click', () => { if (shown === s && kept) hide(); else { show(s); kept = true; tip.scrollIntoView({ block: 'nearest' }); } });
  }
  tip.addEventListener('pointerenter', () => clearTimeout(timer));
  root.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !kept) later(hide, 250); });
  root.addEventListener('focusout', (e) => { if (shown && !kept && !root.contains(e.relatedTarget)) hide(); });
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && shown) { e.stopPropagation(); hide(); } });
  return root;
}

module.exports = { chain, draw };
