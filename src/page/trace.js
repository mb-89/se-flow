// What a card is for (SPEC R5.s): the chain from the requirements it serves up to the value, read from the project's trace
// file (the setting `trace`): `levels` names the steps, bottom to top; `items` maps an id to { kind, title, text, why,
// path, up }, where `up` names the items it serves. `chain` is a pure function of that file and the card's `serves`;
// `draw` makes the diagram of it.
'use strict';

// The items that `item` serves; a value of another form in the file counts as none.
const upOf = (item) => { const up = (item || {}).up; return Array.isArray(up) ? up : []; };

// The rows of the diagram, the requirements first, and the lines between them. Null where the file has no chain.
//   row: { level, boxes: [{ key, id, units }] }. A box with no id is a step that is missing in the file; one with `more`
//   holds the ids over `most`, the boxes side by side. line: [key below, key above, true
//   where the file does not name it]; they come step by step, the lowest first.
function chain(trace, serves, most = 3) {
  const items = trace && trace.items, levels = trace && trace.levels;
  if (!items || !Array.isArray(levels) || !levels.length) return null;
  const at = (id) => levels.indexOf((items[id] || {}).kind);
  // The nearest items on a higher step. One that is on no step, or on the same one (a requirement that comes from
  // another), is passed through.
  const above = (id, from = at(id), seen = new Set([id])) => upOf(items[id]).flatMap((u) => {
    if (seen.has(u)) return [];
    seen.add(u);
    return at(u) > from ? [u] : above(u, from, seen);
  });
  // A part of a requirement (F2.a) stands in the box of its requirement. A unit the file lacks stands alone.
  const units = new Map();
  for (const u of serves) {
    const r = at(u) < 0 ? upOf(items[u]).find((x) => at(x) === 0) || u : u;
    units.set(r, (units.get(r) || []).concat(u));
  }
  // Per requirement: the items it reaches on each step. The values it names itself count, else those of its stories.
  const top = levels.length - 1;
  const lines = new Map(), weight = levels.map(() => new Map());
  const GAP = '';
  const line = (k, a, b, standIn) => lines.set(k + a + '\n' + b, [k, a, b, standIn]);
  for (const [r, us] of units.size ? units : [[GAP, []]]) {
    const own = above(r).filter((u) => at(u) === top);
    const steps = levels.map(() => new Set());
    steps[0].add(r);
    for (let k = 0; k < top; k++) for (const id of steps[k]) for (const u of above(id, k)) if (at(u) < top || !own.length || own.includes(u)) steps[at(u)].add(u);
    steps.forEach((s, k) => {
      if (!s.size) s.add(GAP);
      for (const id of s) weight[k].set(id, (weight[k].get(id) || 0) + us.length);
      if (!k) return;
      // A step with no line from below hangs on the whole step below it: over a gap, and to a value of the requirement.
      // It only stands in, for the file does not name it.
      const joined = new Set();
      for (const a of steps[k - 1]) for (const b of a ? above(a, k - 1) : []) if (s.has(b)) { line(k - 1, a, b, false); joined.add(b); }
      for (const b of s) if (!joined.has(b)) for (const a of steps[k - 1]) line(k - 1, a, b, true);
    });
  }
  // The items that most of the card leads to come first, then the order of the file.
  const order = new Map(Object.keys(items).map((id, n) => [id, n]));
  const place = levels.map(() => new Map());
  const rows = levels.map((level, k) => {
    const ids = [...weight[k].keys()].filter((id) => id !== GAP)
      .sort((a, b) => weight[k].get(b) - weight[k].get(a) || (order.has(a) ? order.get(a) : 1e9) - (order.has(b) ? order.get(b) : 1e9));
    const boxes = ids.slice(0, most).map((id) => ({ key: k + ':' + id, id, units: k ? [] : units.get(id).filter((u) => u !== id) }));
    if (ids.length > most) boxes.push({ key: k + ':+', more: ids.slice(most) });
    if (weight[k].has(GAP)) boxes.push({ key: k + ':' });
    for (const b of boxes) for (const id of b.more || [b.id || GAP]) place[k].set(id, b.key);
    return { level, boxes };
  });
  // One line between two boxes: it stands in only where each line in it does.
  const drawn = new Map();
  for (const [k, a, b, standIn] of [...lines.values()].sort((x, y) => x[0] - y[0])) {
    const ends = [place[k].get(a), place[k + 1].get(b)], key = ends.join('\n');
    drawn.set(key, [...ends, standIn && (drawn.get(key) || [])[2] !== false]);
  }
  return { rows, lines: [...drawn.values()] };
}

const BOX = 36, STEP = 56;          // the height of a box, and from one row to the next, in px
const GAP = 3, MORE = 13, NONE = 9; // between two boxes, and the width of "+n" and of an empty box beside others, in per cent

// The diagram, or null without a chain: the card at the bottom, and each step above what serves it. Hover, focus or a tap
// on a box shows its details. `el` is the page's maker of elements; card: { id, title, serves, repo }.
function draw(el, trace, card, most) {
  const c = chain(trace, card.serves, most);
  if (!c) return null;
  const svgEl = (tag, attrs) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
  const item = (id) => trace.items[id] || {}, at = (id) => trace.levels.indexOf(item(id).kind);
  // A few words for a box: the title, else what the thing shall do. An id with no number is a name and needs none.
  const words = (id) => item(id).title || (/\d/.test(id) ? String(item(id).text || '').replace(/^[^.:]*?\b(shall|should)\s+/i, '') : '');
  // [id, words] of a box: "F2.a, b" names two parts of F2, and one part alone speaks for itself.
  const named = (b) => (b.card ? [card.id, card.title] : !b.units.length ? [b.id, words(b.id)]
    : [b.units.map((u, n) => (n && u.startsWith(b.id + '.') ? u.slice(b.id.length + 1) : u)).join(', '), words(b.units.length === 1 ? b.units[0] : b.id)]);
  const code = (text) => String(text || '').split('`').map((t, n) => (n % 2 ? el('code', { text: t }) : t));
  const par = (id, title, text, cls) => el('p', cls ? { class: cls } : {}, el('b', { text: id }), title ? ' ' + title : '', ...(text ? [' ', ...code(text)] : []));
  function details(b) {
    if (b.card) return [par(card.id, card.title)];
    if (b.more) return b.more.map((id) => par(id, item(id).title, item(id).text));
    const x = item(b.id), out = [par(b.id, x.title)];
    for (const u of b.units) out.push(par(u, item(u).title && item(u).title + ':', item(u).text));
    if (x.text) out.push(el('p', {}, ...code(x.text)));
    if (x.why) out.push(el('p', { class: 'meta' }, ...code(x.why)));
    // What it also comes from, which is no step above it: a risk, a decision, another requirement.
    for (const u of upOf(x)) if (at(u) <= at(b.id)) out.push(par(u, item(u).kind + ':', words(u), 'meta'));
    if (x.path && typeof x.path === 'string') out.push(el('p', {}, el('a', { href: 'https://github.com/' + card.repo + '/blob/HEAD/' + x.path.split('/').map(encodeURIComponent).join('/'), target: '_blank', rel: 'noopener noreferrer', text: x.path.split('/').pop() })));
    return out;
  }

  // Each box has its place in per cent, so the lines need no measuring and fit any width.
  const rows = [{ level: '', boxes: [{ key: 'card', id: card.id, card: true }] }, ...c.rows];
  const height = STEP * (rows.length - 1) + BOX;
  const svg = svgEl('svg', { viewBox: '0 0 100 ' + height, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const plot = el('div', { class: 't-plot' }, svg);
  const root = el('div', { class: 'trace', role: 'group', 'aria-label': 'What ' + card.id + ' serves' }, plot);
  root.style.height = height + 'px';
  const spots = new Map(); // key -> { x, top, box, b }
  for (let k = rows.length - 1; k >= 0; k--) {
    const { level, boxes } = rows[k], top = height - BOX - STEP * k, alone = boxes.length === 1;
    const small = (b) => (b.more ? MORE : b.id || alone ? 0 : NONE);
    const room = 100 - GAP * (boxes.length - 1) - boxes.reduce((sum, b) => sum + small(b), 0);
    const w = Math.min(46, room / boxes.filter((b) => !small(b)).length);
    let x = (room - w * boxes.filter((b) => !small(b)).length) / 2;
    if (level) root.append(el('span', { class: 't-level', 'aria-hidden': 'true', text: level, style: `top:${top}px` }));
    for (const b of boxes) {
      const width = small(b) || w, style = `left:${x}%;top:${top}px;width:${width}%;height:${BOX}px`;
      const [id, text] = b.id ? named(b) : ['+' + (b.more || []).length, ''];
      const box = b.id || b.more
        ? el('button', { type: 'button', class: 't-box' + (b.card ? ' t-card' : b.more ? ' t-more' : ''), style, 'aria-label': [level, id, text].filter(Boolean).join(' ') }, el('span', {}, el('b', { text: id }), text ? ' ' + text : ''))
        : el('span', { class: 't-box t-none', style, role: 'img', 'aria-label': 'no ' + level });
      box.dataset.box = b.key;
      spots.set(b.key, { x: x + width / 2, top, box, b });
      plot.append(box);
      x += width + GAP;
    }
  }
  const lines = c.rows[0].boxes.map((b) => ['card', b.key, !b.id && !b.more]).concat(c.lines).map(([a, b, standIn]) => {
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
