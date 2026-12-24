// The Plan, drawn as a road (SPEC R5.x; src/road.js says where each thing stands): the totals, the marks, one line for each branch with
// the two borders over them, and the goals the lines run into. What the person picks stands out, and its issues stand in a sheet: at
// the bottom of a phone, beside the map on a computer. With nothing picked, the list says what the person can free.
//
//   p: { $, el, facts(), answer(key): the issue in MVP }
//   facts() -> { repos: which ones, stops: as src/road.js takes them, and of each { number, name, title, url, word: what it is at, you: its place
//     among those that wait for the person, else 0, sure: everything that waits for it is known, mile: a milestone, no issue of the list },
//     hidden: as src/road.js takes them, done: [{ key, id, repo, name, title, url }] or null: not read yet, doneAll: each repository's are,
//     settled: each repository is read, or cannot be }
'use strict';
const { build, fit, place, branchOf, PHASES } = require('../road.js');
const R = require('../ref.js');

const WORDS = { built: 'built', provisional: 'provisional', blessed: 'blessed', design: 'designed', none: 'no design' };
const FIRST = 6, SOME = 8, MORE = 20; // rows before "more": of what waits, of one phase of a line, of any other list
const DRAW_MS = 300;               // between two draws of new data
const CLICK_MS = 60;               // from the lift of a finger to its click
const SVG = 'http://www.w3.org/2000/svg';
const s = (tag, attrs, ...kids) => {
  const e = document.createElementNS(SVG, tag);
  for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
  e.append(...kids);
  return e;
};
const px = (n) => Math.round(n * 10) / 10;
// A number of which more may come: 12+; and nothing yet: "?", never 0.
const atLeast = (n, whole) => (whole ? String(n) : n ? n + '+' : '?');

// ---------- The look of an issue: it says how far it is, also without colour ----------
// Strokes from the lower left to the upper right, cut at the shape: half(t) is its half width at the height t from its middle.
function hatch(x, y, w, h, step, half) {
  let d = '';
  for (let o = -Math.ceil((w + h) / 2 / step) * step; o <= (w + h) / 2; o += step) {
    const inside = [];
    for (let t = -h / 2; t <= h / 2; t += 0.5) if (Math.abs(o - t) <= half(t)) inside.push(t);
    if (inside.length > 1) { const [a, b] = [inside[0], inside[inside.length - 1]]; d += 'M' + px(x + o - a) + ' ' + px(y + a) + 'L' + px(x + o - b) + ' ' + px(y + b); }
  }
  return d;
}
function mark(phase, x, y, r, cls = '') {
  const g = s('g', { class: 'stop p-' + phase + cls }, s('circle', { cx: px(x), cy: px(y), r: px(phase === 'none' ? r * 0.72 : r) }));
  if (phase === 'provisional') g.append(s('path', { class: 'hatch', d: hatch(x, y, 2 * r, 2 * r, r * 0.74, (t) => Math.sqrt(Math.max(0, r * r - t * t))) }));
  if (phase === 'blessed') g.append(s('circle', { class: 'core', cx: px(x), cy: px(y), r: px(r * 0.42) }));
  return g;
}
// A stop that many wait for: wide, with their number.
function pill(phase, x, y, w, n, cls) {
  const h = 17, dot = phase === 'blessed' ? 4 : 0, long = 8 * n.length;
  w = Math.max(w, long + 3 * dot + 5);
  const text = s('text', { x: px(x + dot), y: px(y + 5) });
  text.textContent = n;
  const g = s('g', { class: 'stop wide p-' + phase + cls }, s('rect', { x: px(x - w / 2), y: px(y - h / 2), width: px(w), height: h, rx: h / 2 }));
  if (phase === 'provisional') {
    const plate = 5 + long;
    g.append(s('path', { class: 'hatch', d: hatch(x, y, w, h, 5, (t) => w / 2 - h / 2 + Math.sqrt(Math.max(0, h * h / 4 - t * t))) }), s('rect', { class: 'plate', x: px(x - plate / 2), y: px(y - h / 2 + 1), width: plate, height: h - 2, rx: 3 }));
  }
  if (dot) g.append(s('circle', { class: 'core', cx: px(x - w / 2 + 8), cy: px(y), r: 2.6 }));
  g.append(text);
  return g;
}
const icon = (phase) => s('svg', { class: 'rd-icon', viewBox: '-9 -9 18 18', width: 18, height: 18, 'aria-hidden': 'true' }, phase === 'done' ? s('circle', { class: 'bead', r: 4 }) : mark(phase, 0, 0, 7));

function roadMap(p) {
  const { $, el } = p, plan = $('#plan'), root = $('#road');
  const totals = el('div', { class: 'rd-totals', role: 'group', 'aria-label': 'Totals' }), marks = el('div', { class: 'rd-marks', role: 'group', 'aria-label': 'Show' });
  const map = el('div', { class: 'rd-map' }), goals = el('div', { class: 'rd-goals' });
  const rest = el('section', { class: 'rd-rest' }), sheet = el('section', { class: 'rd-sheet', hidden: '' }), list = el('div', { class: 'rd-body' });
  root.append(el('div', { class: 'rd-left' }, totals, marks, map, goals), rest, sheet);

  let data = null, m = null, g = null; // the facts, the road, and where it stands
  let says = '', width = 0;        // what is drawn, and how wide
  let pick = null;                 // { kind: 'line' | 'goal' | 'set', id } of what stands out; a set: a phase, 'done', 'you' or 'blocked'
  let open = null;                 // the key of the opened row, in the sheet or in the list of the page
  let keep = null;                 // the names of the lines, once the person has seen them
  let cols = [], freed = [];       // the goals, and what the person can free, as they stand: until all links are read nothing changes places
  let stood = false;               // the first map of this visit is drawn: the page went to where the work stands
  let landed = false;              // all of the map is there, or the person scrolls by themselves: from here on only still() moves the page
  let again = null;                // where the person left for MVP, with Answer: { pick, open, more, top: of the list, y: of the page }
  let back = null;                 // { from, to }: where the page stood before the sheet moved it, and where it stands since
  let timer = null, last = 0, pressed = false, missed = false;
  const more = new Set();          // the lists shown in full
  const wide = () => getComputedStyle(sheet).position !== 'fixed'; // the sheet stands beside the map

  // A button keeps its focus when it is drawn again: `id` names it.
  const button = (id, attrs, act, ...kids) => { const b = el('button', { type: 'button', 'data-f': id, ...attrs }, ...kids); b.addEventListener('click', act); return b; };
  const out = (attrs, url, ...kids) => el('a', { ...attrs, href: url, target: '_blank', rel: 'noopener noreferrer' }, ...kids);
  const stops = () => [...m.by.values()];
  // Those of the list; a milestone is none of them.
  const issues = () => stops().filter((x) => !x.mile);
  // While the list still comes in, there are more.
  const count = (n) => atLeast(n, data.settled);
  const doneCount = (n) => atLeast(n, data.doneAll);
  const toGo = (key) => atLeast(m.way(key).size, m.sure(key)) + ' to go';
  const picked = (kind, id) => !!pick && pick.kind === kind && pick.id === id;
  const pressedIf = (kind, id) => String(picked(kind, id));

  // ---------- What is in a set, and what stands out ----------
  // Of the issues before this one, those that wait for the person.
  const yoursBefore = (key) => [...m.way(key)].filter((k) => m.by.has(k) && m.by.get(k).you);
  const byHeld = (a, b) => b.held - a.held || a.level - b.level;
  const SETS = {
    you: () => issues().filter((x) => x.you).sort((a, b) => a.you - b.you),
    blocked: () => issues().filter((x) => yoursBefore(x.key).length).sort((a, b) => byHeld(holderOf(a), holderOf(b)) || a.level - b.level),
    ...Object.fromEntries(PHASES.map((phase) => [phase, () => issues().filter((x) => x.phase === phase).sort(byHeld)])),
  };
  // More may be blocked, as long as what stands before the others is not known.
  const blockedCount = () => { const n = SETS.blocked(); return atLeast(n.length, m.whole || issues().every((x) => m.sure(x.key) || n.includes(x))); };
  const holderOf = (x) => yoursBefore(x.key).map((k) => m.by.get(k)).sort(byHeld)[0];
  // The keys that stand out, or null: all do.
  function lit() {
    if (open && m.by.has(open)) return new Set([open, ...m.by.get(open).blockers, ...m.next(open)]);
    if (!pick) return null;
    if (pick.kind === 'goal') return new Set([pick.id, ...m.way(pick.id)]);
    if (pick.kind === 'line') return new Set(m.lanes.find((l) => l.name === pick.id).stops.map((x) => x.key));
    if (pick.id === 'done') return new Set();
    const keys = SETS[pick.id]().map((x) => x.key);
    return new Set(pick.id === 'blocked' ? keys.concat(keys.flatMap(yoursBefore)) : keys);
  }
  // The links that stand out: of the opened issue, of the line, or on the way to the goal.
  function links(on) {
    if (open && m.by.has(open)) return m.by.get(open).blockers.map((b) => [b, open]).concat(m.next(open).map((k) => [open, k]));
    if (!pick || pick.kind === 'set') return [];
    const into = [...on].filter((k) => m.by.has(k)).flatMap((k) => m.by.get(k).blockers.filter((b) => pick.kind === 'line' || on.has(b)).map((b) => [b, k]));
    return pick.kind === 'line' ? into.concat([...on].flatMap((b) => m.next(b).map((k) => [b, k]))) : into;
  }

  // ---------- The totals and the marks ----------
  function drawTop() {
    const you = SETS.you().length, done = data.done ? data.done.length : 0;
    const total = (id, n, word) => (n === '0' ? [] : [button('set ' + id, { 'data-set': id, 'aria-pressed': pressedIf('set', id) }, () => go({ kind: 'set', id }), el('b', { text: n }), ' ' + word)]);
    totals.replaceChildren(...total('done', done ? doneCount(done) : '0', 'done'), ...total('you', you ? count(you) : '0', you === 1 ? 'waits for you' : 'wait for you'), ...total('blocked', blockedCount(), 'blocked'));
    marks.replaceChildren(...PHASES.flatMap((id) => {
      const n = SETS[id]().length;
      return n ? [button('set ' + id, { 'data-set': id, 'aria-pressed': pressedIf('set', id) }, () => go({ kind: 'set', id }), el('span', { class: 'rd-n' }, icon(id), count(n)), el('span', { text: WORDS[id] }))] : [];
    }));
  }

  // ---------- The map ----------
  function drawMap() {
    const W = map.clientWidth, half = g.wide / 2, JOIN = m.goals.length ? 46 : 12, H = g.end + JOIN, on = lit();
    const svg = s('svg', { width: W, height: px(H), viewBox: '0 0 ' + W + ' ' + px(H), 'aria-hidden': 'true', class: on ? 'picked' : null });
    const [zones, under, lines, over, points, words] = ['zones', 'links', 'lines', 'links', 'points', 'words'].map((c) => s('g', { class: c }));
    svg.append(zones, under, lines, over, points, words);
    const say = (cls, x, y, text) => { const t = s('text', { class: cls, x: px(x), y: px(y) }); t.textContent = text; words.append(t); return t; };
    const line = (cls, d) => lines.append(s('path', { class: cls, d }));
    const isOn = (key) => (on && on.has(key) ? ' on' : '');
    const beadsOn = picked('set', 'done') ? ' on' : '';
    // The line "others" stands apart: 8 px between it and the last branch.
    const side = (i, dir) => { const l = m.lanes[i], x = g.lines[i].x + dir * half; return dir < 0 ? x + (l.others && i ? 4 : 0) : x - (m.lanes[i + 1] && m.lanes[i + 1].others ? 4 : 0); };

    g.lines.forEach((q, i) => {
      const { lane, x, top, ys } = q, n = lane.stops.length, a = side(i, -1), b = side(i, 1);
      if (q.yEnd - q.yBuilt > 1) zones.append(s('rect', { x: px(a), y: px(q.yBuilt), width: px(b - a), height: px(q.yEnd - q.yBuilt) }));
      if (picked('line', lane.name)) svg.prepend(s('rect', { class: 'line-on', x: px(a + 1), y: 0, width: px(b - a - 2), height: px(g.end), rx: 6 }));
      say('line-name', x, 14, lane.name);
      if (data.doneAll) {
        const t = say('line-done', x, 31, lane.done.length + '/' + (lane.done.length + n));
        if (t.textContent.length * 7.8 > g.wide) for (const [k, v] of [['textLength', px(g.wide - 2)], ['lengthAdjust', 'spacingAndGlyphs']]) t.setAttribute(k, v);
      }
      // What is done: beads on a full line. Where nothing is done, the line is only the way there.
      const beads = Math.min(lane.done.length, Math.floor((top - g.head - 4) / g.bead)), from = beads ? top - 4 - (beads - 0.5) * g.bead : top;
      line(beads ? 'walked' + beadsOn : 'way', 'M' + px(x) + ' ' + g.head + 'V' + px(from));
      line(beads ? 'done' + beadsOn : 'way', 'M' + px(x) + ' ' + px(from) + 'V' + px(top + (ys.length ? g.pitch / 2 : 0)));
      for (let k = 0; k < beads; k += 1) points.append(s('circle', { class: 'bead' + beadsOn, cx: px(x), cy: px(top - 4 - k * g.bead), r: 2.3 }));
      // The line splits where two issues stand side by side, and joins again.
      const xs = (k) => (k < 0 || k >= ys.length ? [x] : lane.rows[k].map((st) => g.at.get(st.key).x));
      for (let k = 0; k <= ys.length; k += 1) {
        const up = xs(k - 1), down = xs(k), y1 = k ? ys[k - 1] : top, y2 = k < ys.length ? ys[k] : g.end, mid = px((y1 + y2) / 2);
        const cls = k === ys.length ? 'l-none' : 'l-' + lane.rows[k][0].phase;
        const pairs = up.length === down.length ? up.map((u, j) => [u, down[j]]) : up.length === 1 ? down.map((d) => [up[0], d]) : up.map((u) => [u, down[0]]);
        for (const [u, d] of pairs) line(cls, 'M' + px(u) + ' ' + px(y1) + (u === d ? 'V' + px(y2) : 'C' + px(u) + ' ' + mid + ' ' + px(d) + ' ' + mid + ' ' + px(d) + ' ' + px(y2)));
      }
      for (const st of lane.stops) {
        const c = g.at.get(st.key);
        points.append(st.wide ? pill(st.phase, c.x, c.y, Math.max(28, 2 * (g.dx + g.r)), atLeast(st.held, st.sure), isOn(st.key)) : mark(st.phase, c.x, c.y, g.r, isOn(st.key)));
      }
    });

    // The two borders, over all lines.
    for (const [cls, y] of [['e-design', 'yEnd'], ['e-built', 'yBuilt']]) line('edge ' + cls, g.lines.map((q, i) => (i && !q.lane.others ? 'V' : 'M' + px(side(i, -1)) + ' ') + px(q[y]) + 'H' + px(side(i, 1))).join(''));
    // What a word would cover: { cost, at(box): it stands there }.
    const things = [...g.at].map(([k, c]) => { const w = m.by.get(k).wide ? 15 : g.r; return { cost: 9, at: (z) => c.x + w > z.x && c.x - w < z.x + z.w && c.y + g.r > z.y && c.y - g.r < z.y + 13 }; });
    g.lines.forEach((q, i) => {
      const [a, b] = [side(i, -1), side(i, 1)], cross = (y) => (z) => y > z.y - 1 && y < z.y + 14 && b > z.x && a < z.x + z.w;
      things.push({ cost: 1, at: (z) => q.x > z.x && q.x < z.x + z.w && z.y < g.end }, { cost: 4, at: cross(q.yBuilt) }, { cost: 4, at: cross(q.yEnd) });
    });
    const curve = (cost, ...p) => { const pts = Array.from({ length: 13 }, (_, n) => { const t = n / 12, u = 1 - t, on1 = (k) => u * u * u * p[k] + 3 * u * u * t * p[k + 2] + 3 * u * t * t * p[k + 4] + t * t * t * p[k + 6]; return [on1(0), on1(1)]; }); things.push({ cost, at: (z) => pts.some(([x, y]) => x > z.x - 2 && x < z.x + z.w + 2 && y > z.y - 2 && y < z.y + 15) }); };

    // At rest only a stop that holds many of one other line has a link: one thick one, to the first of them.
    for (const t of m.thick) {
      const a = g.at.get(t.from), b = t.to.map((k) => g.at.get(k)).sort((x, y) => x.y - y.y)[0], dir = Math.sign(b.x - a.x) || 1;
      const x = g.lines[m.lanes.indexOf(t.lane)].x - dir * (g.dx + g.r + 2), bow = Math.abs(x - a.x) * 0.45;
      curve(5, a.x, a.y - 8, a.x, (a.y + b.y) / 2, x - dir * bow, b.y, x - dir * 6, b.y);
      if (!on) over.append(s('path', { class: 'thick', d: 'M' + px(a.x) + ' ' + px(a.y - 8) + 'C' + px(a.x) + ' ' + px((a.y + b.y) / 2) + ' ' + px(x - dir * bow) + ' ' + px(b.y) + ' ' + px(x - dir * 6) + ' ' + px(b.y) }),
        s('path', { class: 'head', d: 'M' + px(x) + ' ' + px(b.y) + 'l' + px(-dir * 9) + ' -5.5v11z' }));
    }
    const seen = new Set();
    for (const [a, b] of on ? links(on) : []) {
      const [u, v] = [g.at.get(a), g.at.get(b)];
      if (!u || !v || seen.has(a + ' ' + b)) continue;
      seen.add(a + ' ' + b);
      const dir = Math.sign(v.x - u.x) || 1, same = m.by.get(a).lane === m.by.get(b).lane, bow = same ? g.wide * 0.42 : Math.abs(v.x - u.x) * 0.5;
      under.append(s('path', { class: 'on', d: 'M' + px(u.x) + ' ' + px(u.y) + 'C' + px(u.x + dir * bow) + ' ' + px(u.y) + ' ' + px(v.x + (same ? 1 : -1) * dir * bow) + ' ' + px(v.y) + ' ' + px(v.x) + ' ' + px(v.y) }));
    }

    // The lines run into the goals of the first row; the others end.
    const cols = m.goals.slice(0, goalCols()), cw = W / Math.max(1, cols.length);
    for (const { lane, x } of g.lines) {
      const into = cols.map((c, i) => ({ c, mid: cw * (i + 0.5), n: lane.stops.filter((st) => c.some((x) => m.way(x.key).has(st.key))).length })).filter((t) => t.n);
      for (const { c, mid, n } of into) {
        const to = mid + Math.max(-cw * 0.36, Math.min(cw * 0.36, (x - mid) * 0.5));
        curve(n >= 3 ? 5 : 1, x, g.end - 1, x, g.end + JOIN * 0.6, to, g.end + JOIN * 0.4, to, H);
        line('join' + (n >= 3 ? ' many' : '') + (c.some((x) => picked('goal', x.key)) ? ' on' : ''), 'M' + px(x) + ' ' + px(g.end - 1) + 'C' + px(x) + ' ' + px(g.end + JOIN * 0.6) + ' ' + px(to) + ' ' + px(g.end + JOIN * 0.4) + ' ' + px(to) + ' ' + px(H));
      }
      if (!into.length) line('stopper', 'M' + px(x - 6) + ' ' + px(g.end) + 'h12');
    }

    // Each border has its word beside the lines, or else at the line where it covers the least.
    const word = (cls, text, w, y, ...near) => {
      const n = g.lines.length - 1, spots = [];
      for (const dy of [5, ...near]) spots.push([side(0, -1) - w - 4, g.lines[0][y] + dy], [side(n, 1) + 4, g.lines[n][y] + dy]);
      for (const dy of near) g.lines.forEach((q, i) => spots.push([side(i, -1) + 1, q[y] + dy], [side(i, 1) - w - 1, q[y] + dy]));
      const best = spots.filter(([x]) => x >= 0 && x + w <= W).map(([x, at]) => { const z = { x, y: at - 11, w }; return { z, cost: things.reduce((sum, t) => sum + (t.at(z) ? t.cost : 0), 0) }; }).reduce((a, b) => (b.cost < a.cost ? b : a)).z;
      things.push({ cost: 20, at: (z) => best.x + w > z.x && best.x < z.x + z.w && Math.abs(best.y - z.y) < 14 });
      say('edge-word ' + cls, best.x, best.y + 11, text);
    };
    word('w-built', 'built', 32, 'yBuilt', -6, 17);
    word('w-design', 'designed', 61, 'yEnd', 17, -6);

    // A line is pressed as a whole, from its name to its end. Above its first open issue the press means the line; else the nearest stop too.
    map.replaceChildren(svg, ...g.lines.map(({ lane, x, top }) => button('line ' + lane.name, { class: 'rd-line', 'data-line': lane.name, 'aria-pressed': pressedIf('line', lane.name), 'aria-label': lane.name + ', ' + lane.stops.length + ' open', style: 'left:' + px(x - half) + 'px;width:' + px(g.wide) + 'px;height:' + px(g.end) + 'px' }, (ev) => {
      const box = map.getBoundingClientRect(), [cx, cy] = [ev.clientX - box.left, ev.clientY - box.top];
      const far = (st) => { const c = g.at.get(st.key); return Math.hypot(c.x - cx, c.y - cy); };
      const near = ev.detail && cy >= top ? lane.stops.slice().sort((a, b) => far(a) - far(b))[0] : null; // a key has no point
      go({ kind: 'line', id: lane.name }, near && near.key);
    })));
  }
  const goalCols = () => Math.max(1, Math.min(m.goals.length, Math.floor(goals.clientWidth / 160)));
  function drawGoals() {
    goals.style.setProperty('--cols', goalCols());
    goals.replaceChildren(...m.goals.map((c) => el('div', { class: 'rd-goal-col' }, ...c.map((x) => button('goal ' + x.key, { class: 'rd-goal', 'data-goal': x.key, 'data-spot': 'goal ' + x.key, 'aria-pressed': pressedIf('goal', x.key) }, () => go({ kind: 'goal', id: x.key }),
      el('span', { class: 'rd-goal-name' }, icon(x.phase), el('b', { text: x.name }), el('span', { class: 'rd-left-over', text: toGo(x.key) })), el('span', { text: x.title }))))));
  }

  // ---------- The lists ----------
  const nameOf = (k) => (m.by.has(k) ? m.by.get(k).name : k.split('/').pop());
  const some = (keys) => 'blocked by ' + keys.slice(0, 3).map(nameOf).join(', ') + (keys.length > 3 ? ' +' + (keys.length - 3) : '');
  // `here`: the list of the page, or that of the sheet; only the one the person works in has an opened row.
  function row(x, before, here) {
    const isOpen = open === x.key && here === (pick ? list : rest);
    const li = el('li', { class: 'rd-item', 'data-road-item': x.key, 'data-spot': 'row ' + x.key, 'data-phase': x.phase },
      button('row ' + x.key, { class: 'rd-row', 'aria-expanded': String(isOpen) }, () => {
        if (here === rest) pick = null;
        open = isOpen ? null : x.key;
        still(redraw, 'row ' + x.key);
        lift();
        if (open) reveal(here);
      },
        el('span', { class: 'rd-mark' }, icon(x.phase)),
        el('span', { class: 'rd-text' }, el('span', {}, el('b', { text: x.name }), ' ' + x.title), el('span', { class: 'rd-sub' }, el('span', { class: x.you ? 'you' : '', text: x.word }), before.length && !isOpen ? el('span', { text: some(before) }) : null)),
        x.held || !x.sure ? el('span', { class: 'rd-held' }, el('span', { text: 'blocks' }), ' ', el('b', { text: atLeast(x.held, x.sure) })) : null));
    if (isOpen) li.append(el('div', { class: 'rd-more' }, chips('blocked by', x.blockers, x.known), chips('blocks', m.next(x.key)), el('div', { class: 'rd-acts' },
      x.you ? button('answer', { class: 'rd-answer' }, () => answer(x.key), 'Answer') : null, out({}, x.url, '#' + x.number + ' on GitHub'))));
    return li;
  }
  function answer(key) {
    const from = { pick, open, more: [...more], top: list.scrollTop, y: scrollY };
    p.answer(key);
    again = from;
  }
  function chips(word, keys, known = true) {
    if (!keys.length && known) return null;
    const id = word + ' ' + open, n = more.has(id) || keys.length <= SOME + 1 ? keys.length : SOME;
    return el('div', { class: 'rd-chips' }, el('span', { text: word }), ...keys.slice(0, n).map((k) => {
      const x = m.by.get(k);
      // One that the page does not hold is on GitHub alone.
      return x ? button(id + ' ' + k, {}, () => go(x.isGoal ? { kind: 'goal', id: k } : { kind: 'line', id: x.lane.name }, k), icon(x.phase), x.name) : out({}, 'https://github.com/' + R.repoOf(k) + '/issues/' + R.numberOf(k), k);
    }), known ? null : el('span', { text: '?' }), n < keys.length ? moreButton(id, '+' + (keys.length - n)) : null);
  }
  const moreButton = (id, text) => button('more ' + id, { class: 'rd-all' }, () => { more.add(id); still(redraw); }, text);
  // Of a long list only the first ones; all, where the opened one is not among them.
  function rows(id, all, n, before = (x) => x.blockers, here = list) {
    const cut = all.length > n + 2 && !more.has(id) && !(here === (pick ? list : rest) && all.slice(n).some((x) => x.key === open)) ? n : all.length;
    const items = all.slice(0, cut).map((x) => row(x, before(x), here));
    return cut < all.length ? items.concat(el('li', { class: 'rd-item', 'data-phase': all[all.length - 1].phase }, moreButton(id, (all.length - cut) + ' more'))) : items;
  }
  const doneRow = (d) => el('li', { class: 'rd-item' }, out({ class: 'rd-row' }, d.url, el('span', { class: 'rd-mark' }, icon('done')), el('span', { class: 'rd-text' }, el('b', { text: d.name }), ' ' + d.title)));
  function doneFold(id, done, name) {
    if (!done.length) return [];
    const d = el('details', { class: 'rd-done' }, el('summary', { 'data-f': id }, el('span', { class: 'rd-mark' }, icon('done')), name || '', doneCount(done.length) + ' done'), el('ul', { class: 'rd-list' }, ...done.map(doneRow)));
    d.open = more.has(id);
    d.addEventListener('toggle', () => { if (d.open) more.add(id); else more.delete(id); });
    return [el('li', { class: 'rd-item', 'data-phase': 'done' }, d)];
  }
  const border = (phase) => el('li', { class: 'rd-border', 'data-border': phase }, el('span', { text: WORDS[phase] }));
  const ul = (cls, ...items) => el('ul', { class: 'rd-list' + cls }, ...items);

  // The heading and the rows of what is picked.
  function chosen() {
    if (pick.kind === 'line') {
      const l = m.lanes.find((x) => x.name === pick.id), id = 'line ' + l.name;
      return [l.name, count(l.stops.length) + ' open', ul(' road', ...doneFold('done ' + id, l.done), ...PHASES.flatMap((phase) => [
        ...(phase === 'provisional' ? [border('built')] : phase === 'none' ? [border('design')] : []), ...rows(id + phase, l.stops.filter((x) => x.phase === phase), SOME)]))];
    }
    if (pick.kind === 'goal') {
      const x = m.by.get(pick.id), way = m.way(pick.id);
      return [x.name, toGo(pick.id), ul(' road', ...rows('goal ' + x.key, stops().filter((y) => way.has(y.key)).sort((a, b) => a.level - b.level || byHeld(a, b)), MORE), row(x, x.blockers, list))];
    }
    if (pick.id === 'done') {
      const branches = new Map();
      for (const d of data.done || []) { const n = branchOf(d); branches.set(n, (branches.get(n) || []).concat(d)); }
      return ['Done', doneCount((data.done || []).length), ul('', ...[...branches].sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([n, l]) => doneFold('done ' + n, l, el('b', { text: n }))))];
    }
    const all = SETS[pick.id](), name = { you: 'Waiting for you', blocked: 'Blocked' }[pick.id] || WORDS[pick.id][0].toUpperCase() + WORDS[pick.id].slice(1);
    return [name, pick.id === 'blocked' ? blockedCount() : count(all.length), ul('', ...rows('set ' + pick.id, all, MORE, pick.id === 'blocked' ? (x) => yoursBefore(x.key) : undefined))];
  }
  function drawLists() {
    // What the person can free now: nothing of theirs stands before it, and the most stands behind it.
    const old = m.whole ? [] : freed, was = (x) => (old.includes(x.key) ? old.indexOf(x.key) : old.length);
    const free = issues().filter((x) => x.you && x.held && m.sure(x.key) && !yoursBefore(x.key).length).sort((a, b) => was(a) - was(b) || byHeld(a, b));
    freed = free.map((x) => x.key);
    rest.replaceChildren(...(free.length ? [el('h3', { text: 'Waiting for you, blocks most' }), ul('', ...rows('free', free, FIRST, undefined, rest))] : []));
    sheet.hidden = !pick;
    root.classList.toggle('has-pick', !!pick);
    if (!pick) { list.replaceChildren(); return; }
    const [name, n, body] = chosen(), names = m.lanes.map((l) => l.name);
    const turn = (d, sign, word) => (pick.kind === 'line' && names.length > 1 ? button('turn ' + d, { 'aria-label': word }, () => go({ kind: 'line', id: names[(names.indexOf(pick.id) + d + names.length) % names.length] }), sign) : null);
    list.replaceChildren(body);
    sheet.replaceChildren(el('div', { class: 'rd-head' }, turn(-1, '\u2039', 'The line before'), el('h3', {}, name + ' ', el('span', { text: String(n) })), turn(1, '\u203a', 'The next line'), button('close', { 'aria-label': 'Close' }, shut, '\u00d7')), list);
  }

  // ---------- What the person looks at stands still ----------
  // Runs `change`; then each thing that scrolls goes so far that what stood in the middle of it stands there again, or `first`.
  // Each place has a name: a stop of the map, a goal, a row.
  function still(change, first) {
    const own = (box) => box && box.clientHeight && getComputedStyle(box).overflowY === 'auto';
    const boxes = [list, rest].filter(own);
    const spots = (box) => {
      const from = map.getBoundingClientRect().top, all = !box && g ? [...g.at].map(([k, c]) => ['stop ' + k, from + c.y]) : [];
      for (const e of (box || plan).querySelectorAll('[data-spot]')) if (e.offsetParent && (box || !boxes.some((b) => b.contains(e)))) all.push([e.dataset.spot, e.getBoundingClientRect().top]);
      return all;
    };
    const was = [null, ...boxes].map((box) => {
      const r = box ? box.getBoundingClientRect() : { top: 0, bottom: innerHeight }, mid = (r.top + r.bottom) / 2;
      return { box, all: (box ? box.scrollTop : scrollY) || first ? spots(box).filter(([, y]) => y > r.top - 40 && y < r.bottom).sort((a, b) => (b[0] === first) - (a[0] === first) || Math.abs(a[1] - mid) - Math.abs(b[1] - mid)) : [] };
    });
    const top = list.scrollTop;
    change();
    list.scrollTop = top;
    for (const { box, all } of was) {
      if (!all.length) continue;
      const now = new Map(spots(box)), it = all.find(([name]) => now.has(name));
      if (it) (box || window).scrollBy({ top: now.get(it[0]) - it[1], behavior: 'instant' });
    }
  }

  // ---------- What a tap does ----------
  // The opened stop, or the picked goal, stands above the sheet and under the head of the page.
  function lift() {
    plan.style.paddingBottom = pick && !wide() ? sheet.offsetHeight + 'px' : '';
    const c = g && g.at.get(open), goal = !c && pick && pick.kind === 'goal' && goals.querySelector('[data-goal="' + CSS.escape(pick.id) + '"]');
    if (pick && (c || goal)) {
      const box = map.getBoundingClientRect(), r = goal ? goal.getBoundingClientRect() : { top: box.top + c.y - 12, bottom: box.top + c.y + 12 };
      const low = (wide() ? innerHeight : sheet.getBoundingClientRect().top) - 8, high = $('header').getBoundingClientRect().bottom + 8;
      scrollBy({ top: r.bottom > low ? r.bottom - low : r.top < high ? r.top - high : 0, behavior: 'instant' });
    } else if (pick && !wide()) inSight();
    if (back) back.to = scrollY;
  }
  // Of what a line or a number marks, as much as fits stands between the head of the page and the sheet, with the least way there.
  function inSight() {
    const high = $('header').getBoundingClientRect().bottom + 11, low = sheet.getBoundingClientRect().top - 11;
    const ys = [...map.querySelectorAll('.points .on')].map((e) => { const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2; });
    const seen = (by) => ys.filter((y) => y - by >= high - 0.5 && y - by <= low + 0.5).length;
    const ways = [...new Set([0, ...ys.flatMap((y) => [Math.round(y - high), Math.round(y - low)])])].filter((by) => scrollY + by >= 0).map((by) => ({ by, n: seen(by) }));
    const best = Math.max(...ways.map((w) => w.n));
    scrollBy({ top: ways.filter((w) => w.n === best).sort((a, b) => Math.abs(a.by) - Math.abs(b.by))[0].by, behavior: 'instant' });
  }
  // The opened row stands in its list with its buttons.
  function reveal(here) {
    const it = here.querySelector('[data-road-item="' + CSS.escape(open) + '"]');
    if (!it) return;
    const own = getComputedStyle(here).overflowY === 'auto', r = it.getBoundingClientRect(), box = own ? here.getBoundingClientRect() : { top: $('header').getBoundingClientRect().bottom, bottom: innerHeight };
    const by = Math.min(r.bottom + 8 - box.bottom, r.top - box.top);
    if (by > 0) (own ? here : window).scrollBy({ top: by, behavior: 'instant' });
  }
  function go(to, key = null) {
    if (picked(to.kind, to.id) && (!key || key === open)) { shut(); return; }
    if (!pick) back = { from: scrollY, to: scrollY };
    landed = true;
    pick = to;
    open = key;
    redraw();
    list.scrollTop = 0;
    const it = key && list.querySelector('[data-road-item="' + CSS.escape(key) + '"]');
    if (it) list.scrollTop = it.offsetTop - 8;
    lift();
  }
  function shut() {
    if (!pick) return;
    const was = back && scrollY === back.to && back;
    pick = open = back = null;
    redraw();
    lift();
    if (was) scrollTo({ top: was.from, behavior: 'instant' });
  }
  function redraw() {
    const at = document.activeElement, name = root.contains(at) && at.dataset.f;
    drawTop();
    if (data.stops.length) drawGoals(); else goals.replaceChildren();
    // Where all that is open is a goal there is no line.
    if (m.lanes.length) drawMap(); else map.replaceChildren();
    drawLists();
    if (name) { const now = [...root.querySelectorAll('[data-f]')].find((b) => b.dataset.f === name); if (now) now.focus({ preventScroll: true }); }
  }

  // ---------- New data ----------
  // Draws only where something it shows has changed, not under a finger, and not more often than a person can follow.
  function draw() {
    if (timer || pressed || plan.hidden) return;
    // Off the screen it has no width, and no word would fit: it draws once it has one.
    missed = !root.clientWidth;
    if (missed) return;
    const wait = last + DRAW_MS - performance.now();
    if (wait > 0) { timer = setTimeout(() => { timer = null; draw(); }, wait); return; }
    last = performance.now();
    const facts = p.facts(), now = JSON.stringify([facts, map.clientWidth]);
    if (now !== says) {
      // For another width, or other repositories, the lines are chosen anew.
      if (map.clientWidth !== width || (data && facts.repos !== data.repos)) { width = map.clientWidth; keep = null; cols = freed = []; }
      const was = stood && !landed ? middle() : null;
      (landed ? still : (change) => change())(() => {
        says = now;
        data = facts;
        m = build(facts.stops, { lines: fit(width), done: facts.done || [], keep, cols, hidden: facts.hidden, settled: facts.settled });
        g = place(m, width);
        cols = m.goals.map((c) => c.map((x) => x.key));
        const there = pick && (pick.kind === 'set' ? pick.id === 'done' || SETS[pick.id]().length : pick.kind === 'goal' ? m.by.has(pick.id) && m.by.get(pick.id).isGoal : m.lanes.some((l) => l.name === pick.id));
        if (open && !m.by.has(open)) open = null;
        if (pick && !there) { pick = open = back = null; plan.style.paddingBottom = ''; }
        redraw();
      });
      if (again) comeBack(); else if (!landed && facts.stops.length) land(was);
      root.dataset.ms = String(Math.round(performance.now() - last));
    }
    if (facts.settled && facts.stops.length) keep = m.lanes.map((l) => l.name);
  }
  const atOnce = () => { clearTimeout(timer); timer = null; last = -DRAW_MS; pressed = false; };
  // The band between the borders, on the screen. The line "others" is no branch: it counts only where it stands alone.
  function band() {
    const from = map.getBoundingClientRect().top, named = g.lines.filter((q) => !q.lane.others), lines = named.length ? named : g.lines;
    return { high: from + Math.min(...lines.map((q) => q.yBuilt)), low: from + Math.max(...lines.map((q) => q.yEnd)) };
  }
  const middle = () => { const { high, low } = band(); return (high + low) / 2; };
  // The Plan opens where the work stands now, with the first map there is: the band in the middle of the screen, or the page at its top, where
  // all of the band is in sight. While the rest is read the map gets higher: the band stays where it was, and in sight.
  function land(was) {
    const { high, low } = band(), head = $('header').offsetHeight, end = innerHeight - 8, mid = (high + low) / 2;
    const center = mid - (head + innerHeight) / 2;
    let by = low - high > end - head - 8 ? center : Math.max(low - end, Math.min(high - head - 8, mid - was));
    if (!stood) by = low + scrollY <= end ? -scrollY : center;
    else if (!scrollY && low <= end) by = 0;
    if (by) scrollBy({ top: by, behavior: 'instant' });
    stood = true;
    landed = data.settled && data.doneAll && m.whole;
  }
  // From MVP the person comes back to the list they left, at its place. What they answered is not in it any more.
  function comeBack() {
    const { top, y } = again;
    again = null;
    lift();
    list.scrollTop = top;
    scrollTo({ top: y, behavior: 'instant' });
    if (back) back.to = scrollY;
  }
  for (const t of ['wheel', 'touchstart', 'pointerdown', 'keydown']) addEventListener(t, () => { if (!plan.hidden) landed = true; }, { passive: true, capture: true });
  addEventListener('pointerdown', (e) => { pressed = plan.contains(e.target); }, true);
  // The click comes after it: only then may the button under the finger go.
  for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { if (pressed) setTimeout(() => { pressed = false; draw(); }, CLICK_MS); }, true);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && pick && !plan.hidden && !document.querySelector('dialog[open]')) shut(); });
  // Another width shows at once: the old drawing may not fit into it.
  new ResizeObserver(() => { if (root.clientWidth && (missed || (data && map.clientWidth !== width))) { atOnce(); draw(); } }).observe(root);

  return {
    draw,
    still,
    // Another view, or this one again: it opens new.
    opened() {
      atOnce();
      pick = open = back = keep = null;
      cols = freed = [];
      stood = landed = false;
      says = '';
      more.clear();
      plan.style.paddingBottom = '';
      if (plan.hidden) again = null;
      if (!again) return;
      ({ pick, open } = again);
      for (const x of again.more) more.add(x);
      if (pick) back = { from: 0, to: again.y };
      landed = true;
    },
  };
}

module.exports = { roadMap };
