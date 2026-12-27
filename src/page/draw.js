// Lays one drawing of the docs view out for the width it has (SPEC R5.d), and gives it as the inside of an SVG.
// The layouts are tried in this order, and the first that fits is drawn:
// 1. dagre, a tree with its branches side by side, unless it is mostly empty; 2. the column: the steps one under the
// other in the order they are given, the moves of a step as labels under it, and each long move in a lane at the side: a
// move back on the left, a move further down on the right. The column first puts fewer labels side by side, then makes
// the texts narrower. It needs no dagre, so a page that could not load it draws everything too.
// A node: { id, text: [[words, most characters in a line]], sub: [..], kind: 'end' | 'decision', person, new }.
// A move: { from, to, text: [[words, characters]], new, reserved, tool }.
'use strict';

const LINE = 17, EDGE_LINE = 15, NODE_PX = 13, SMALL_PX = 12;
// The smallest text is 12 px. A drawing may shrink until that shows at 11 px, and no further.
const MIN_SCALE = 11 / SMALL_PX;
// The share of a tree that its boxes and labels must cover; one with less is mostly empty.
const MIN_COVER = 0.18;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Breaks a text into as few lines as `n` characters allow, and makes them as even as they get: no word stands alone, and
// the dot between two parts stays with the part before it.
function wrap(text, n) {
  const words = String(text).replace(/ ·/g, '\u00a0·').split(' ');
  // From the last word back: the best lines for the rest of the text: by their number, then the words that stand alone, then by their squares.
  const best = [];
  best[words.length] = { cost: 0, lines: [] };
  for (let i = words.length - 1; i >= 0; i--) {
    for (let j = i + 1, line = words[i]; j <= words.length && (j === i + 1 || line.length <= n); line += ' ' + words[j++]) {
      const cost = 1e6 + (line.includes(' ') ? 0 : 1e4) + line.length ** 2 + best[j].cost;
      if (!best[i] || cost <= best[i].cost) best[i] = { cost, lines: [line, ...best[j].lines] };
    }
  }
  return best[0].lines;
}

// The lines and the sizes of every node and move, with the texts at `scale` times their own width.
function sized(spec, scale, measure) {
  const lines = (list) => (list || []).flatMap(([t, n]) => wrap(t, Math.max(10, Math.round(n * scale))));
  const widest = (ls, px) => Math.max(0, ...ls.map((l) => measure(l, px)));
  const nodes = spec.nodes.map((n) => {
    const main = lines(n.text), sub = lines(n.sub);
    let w = Math.max(widest(main, NODE_PX), widest(sub, SMALL_PX)) + 26, h = (main.length + sub.length) * LINE + 16;
    if (n.kind === 'decision') {
      h = h * 1.6 + 6;
      // Wide enough that no line of the text crosses the slanted sides.
      w = 16 + Math.max(...main.map((l, j) => measure(l, NODE_PX) / (1 - (Math.abs(j - (main.length - 1) / 2) * LINE + 6) / (h / 2))));
    }
    return { ...n, main, sub, w: Math.ceil(w), h: Math.ceil(h) };
  });
  const edges = spec.edges.map((e, i) => {
    const ls = lines(e.text);
    return { ...e, i, lines: ls, w: ls.length ? Math.ceil(widest(ls, SMALL_PX)) + 10 : 0, h: ls.length ? ls.length * EDGE_LINE + 4 : 0 };
  });
  return { nodes, edges };
}

// ---------- dagre ----------
function byDagre(dagre, { nodes, edges }) {
  const g = new dagre.graphlib.Graph({ multigraph: true });
  g.setGraph({ rankdir: 'TB', nodesep: 26, ranksep: 44, edgesep: 12, marginx: 8, marginy: 8 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const n of nodes) g.setNode(n.id, { width: n.w, height: n.h });
  for (const e of edges) g.setEdge(e.from, e.to, { width: e.w, height: e.h, labelpos: 'c' }, 'e' + e.i);
  dagre.layout(g);
  for (const n of nodes) Object.assign(n, { x: g.node(n.id).x, y: g.node(n.id).y });
  // dagre may bend a line outside the size it gives, so the drawing is as wide as its lines.
  const xs = [0, g.graph().width];
  for (const e of edges) {
    const at = g.edge(e.from, e.to, 'e' + e.i), [from, to] = [e.from, e.to].map((id) => nodes.find((n) => n.id === id));
    // dagre takes each step for a box. A line leaves a decision at its lower tip, and reaches one at the tip it comes to.
    if (from.kind === 'decision') at.points[0] = { x: from.x, y: from.y + from.h / 2 };
    if (to.kind === 'decision') { const p = at.points; p[p.length - 1] = { x: to.x, y: to.y + Math.sign(p[p.length - 2].y - to.y) * to.h / 2 }; }
    Object.assign(e, { x: at.x, y: at.y, paths: [{ d: line(at.points), arrow: true }] });
    for (const p of at.points) xs.push(p.x - 8, p.x + 8);
  }
  const shift = -Math.min(...xs);
  return { shift, w: Math.ceil(Math.max(...xs) + shift), h: Math.ceil(g.graph().height), nodes, edges };
}

// ---------- the column ----------
const GAP = 10, LANE = 10, STEP = 26;

const line = (points) => points.map((p, i) => (i ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1)).join('');
// A path through the points, with round corners, so that one sees which way a line joins another.
function round(points, r = 6) {
  const p = points.filter((a, i) => !i || Math.abs(a.x - points[i - 1].x) + Math.abs(a.y - points[i - 1].y) > 0.5);
  let d = 'M' + p[0].x.toFixed(1) + ' ' + p[0].y.toFixed(1);
  for (let i = 1; i < p.length - 1; i++) {
    const to = (q) => { const len = Math.hypot(q.x - p[i].x, q.y - p[i].y), k = Math.min(r, len / 2) / len; return (p[i].x + (q.x - p[i].x) * k).toFixed(1) + ' ' + (p[i].y + (q.y - p[i].y) * k).toFixed(1); };
    d += 'L' + to(p[i - 1]) + 'Q' + p[i].x.toFixed(1) + ' ' + p[i].y.toFixed(1) + ' ' + to(p[i + 1]);
  }
  const z = p[p.length - 1];
  return d + 'L' + z.x.toFixed(1) + ' ' + z.y.toFixed(1);
}

// `side`: how many labels may stand on each side of the middle in one row. `share`: the way on stands in the last of these rows.
function byColumn({ nodes, edges }, { side, share }) {
  const order = nodes;
  const at = new Map(order.map((n, i) => [n.id, i]));
  const ways = order.map((n, i) => {
    const mine = edges.filter((e) => e.from === n.id);
    const on = mine.filter((e) => at.get(e.to) === i + 1);
    const back = mine.filter((e) => at.get(e.to) <= i), far = mine.filter((e) => at.get(e.to) > i + 1);
    const rows = [];
    for (let k = 0; k < Math.max(back.length, far.length); k += side) rows.push({ left: back.slice(k, k + side), right: far.slice(k, k + side), on: [] });
    if (on.length) { if (share && rows.length) rows[rows.length - 1].on = on; else rows.push({ left: [], right: [], on }); }
    return rows;
  });
  // Across: each label from the middle outwards, so x = 0 is the middle of the column.
  const wide = (es) => es.reduce((s, e) => s + e.w + GAP, 0);
  let left = Math.max(...order.map((n) => n.w / 2)), right = left;
  for (const row of ways.flat()) {
    const half = row.on.length ? (wide(row.on) - GAP) / 2 : 0;
    let x = -half;
    for (const e of row.on) { e.x = x + e.w / 2; x += e.w + GAP; }
    for (const [es, dir] of [[row.left, -1], [row.right, 1]]) {
      let o = half;
      for (const e of es) { e.x = dir * (o + GAP + e.w / 2); o += GAP + e.w; }
      if (dir < 0) left = Math.max(left, o); else right = Math.max(right, o);
    }
  }
  // Down: the box, then its rows, then the next box.
  let y = 8;
  const trunks = new Map(), stems = [];
  order.forEach((n, i) => {
    n.x = 0; n.y = y + n.h / 2; y += n.h;
    const foot = y, rows = ways[i];
    rows.forEach((row) => {
      const all = row.left.concat(row.right, row.on);
      // One label alone hangs straight under the box; more of them hang from a bar.
      const bar = y + 12, top = all.length > 1 || all[0] !== row.on[0] ? bar + 8 : y + 16;
      const tall = Math.max(...all.map((e) => e.h));
      for (const e of all) { e.y = top + e.h / 2; e.paths = []; }
      if (row === rows[rows.length - 1]) stems.push(line([{ x: 0, y: foot }, { x: 0, y: top === bar + 8 ? bar : top }]));
      if (top === bar + 8) for (const e of all) stems.push(round([{ x: 0, y: bar }, { x: e.x, y: bar }, { x: e.x, y: top }]));
      // Each side: the outermost label leaves at its side, each other one under it.
      let tracks = 0;
      for (const [es, dir] of [[row.left, -1], [row.right, 1]]) {
        [...es].reverse().forEach((e, k) => {
          const out = k || !e.h ? [{ x: e.x, y: e.y + e.h / 2 }, { x: e.x, y: top + tall + 8 * Math.max(k, 1) }] : [{ x: e.x + dir * e.w / 2, y: e.y }];
          tracks = Math.max(tracks, k || !e.h ? Math.max(k, 1) : 0);
          const key = [dir, e.to, e.reserved ? 'r' : e.tool ? 't' : e.new ? 'n' : ''].join(' ');
          if (!trunks.has(key)) trunks.set(key, { dir, to: e.to, like: e, joins: [] });
          trunks.get(key).joins.push({ e, out });
        });
      }
      y = top + tall + tracks * 8 + (row.on.length ? 0 : 4);
    });
    // The way on: from its label to the next box; two of them reach the box side by side.
    const on = rows.length ? rows[rows.length - 1].on : [];
    if (i < order.length - 1) {
      const next = order[i + 1];
      y += on.length ? (on.length > 1 ? STEP + 4 : STEP - 4) : STEP;
      on.forEach((e, k) => {
        const from = e.y + e.h / 2, x = (k - (on.length - 1) / 2) * Math.min(36, next.w / (on.length + 1));
        e.paths.push({ d: round([{ x: e.x, y: from }, { x: e.x, y: y - 16 }, { x, y: y - 16 }, { x, y }]), arrow: true });
      });
    }
  });
  // The lanes: the moves of one kind to one step share a lane; the shortest lanes are the inner ones.
  const doors = new Map();
  for (const t of trunks.values()) { const k = t.dir + t.to; doors.set(k, (doors.get(k) || []).concat(t)); }
  for (const list of doors.values()) {
    list.forEach((t, k) => {
      const n = order[at.get(t.to)];
      t.end = { x: t.dir * n.w / 2, y: n.kind === 'decision' ? n.y : n.y + (k - (list.length - 1) / 2) * Math.min(14, (n.h - 14) / list.length) };
      const ys = t.joins.map((j) => j.out[j.out.length - 1].y).concat(t.end.y);
      t.low = Math.min(...ys); t.high = Math.max(...ys);
    });
  }
  const lanes = { '-1': [], 1: [] }, out = [];
  for (const t of [...trunks.values()].sort((a, b) => (a.high - a.low) - (b.high - b.low))) {
    const used = lanes[t.dir];
    let k = used.findIndex((l) => l.every((o) => o.high + 6 < t.low || o.low - 6 > t.high));
    if (k < 0) k = used.push([]) - 1;
    used[k].push(t);
    const x = t.dir * ((t.dir < 0 ? left : right) + LANE * (k + 1));
    // The farthest move draws the lane as its own line; the others join it.
    const far = t.joins.reduce((a, b) => (Math.abs(b.out[b.out.length - 1].y - t.end.y) > Math.abs(a.out[a.out.length - 1].y - t.end.y) ? b : a));
    for (const j of t.joins) {
      const last = j.out[j.out.length - 1], way = Math.sign(t.end.y - last.y);
      if (j === far) j.e.paths.push({ d: round([...j.out, { x, y: last.y }, { x, y: t.end.y }, t.end]), arrow: true });
      else j.e.paths.push({ d: round([...j.out, { x, y: last.y }, { x, y: last.y + way * 7 }]) });
    }
  }
  const L = left + LANE * lanes['-1'].length + 6, W = L + right + LANE * lanes[1].length + 6;
  return { w: Math.ceil(W), h: Math.ceil(y + 8), nodes: order, edges, stems, shift: L };
}

// ---------- the drawing ----------
function svgOf(id, { nodes, edges, stems = [], shift = 0, w, h }) {
  const tip = 'a-' + id;
  let out = '<defs><marker id="' + tip + '" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="9" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs><g transform="translate(' + shift + ' 0)">';
  out += stems.map((d) => '<path class="stem" d="' + d + '"/>').join('');
  let labs = '';
  // What a person does lies over what the tool does, where two lines cross.
  const rank = (e) => (e.reserved ? 2 : e.tool ? 0 : 1);
  for (const e of [...edges].sort((a, b) => rank(a) - rank(b))) {
    const cls = (e.new ? ' new' : '') + (e.reserved ? ' reserved' : '') + (e.tool ? ' tool' : '');
    out += '<g class="e' + cls + '" data-move="' + esc(e.from + ' ' + e.to) + '">' + e.paths.map((p) => '<path d="' + p.d + '"' + (p.arrow ? ' marker-end="url(#' + tip + ')"' : '') + '/>').join('') + '</g>';
    if (!e.lines.length) continue;
    labs += '<g class="e"><rect class="lab" x="' + (e.x - e.w / 2) + '" y="' + (e.y - e.h / 2) + '" width="' + e.w + '" height="' + e.h + '" rx="3"/>' +
      e.lines.map((l, j) => '<text x="' + e.x + '" y="' + (e.y - (e.lines.length - 1) * EDGE_LINE / 2 + j * EDGE_LINE + 4) + '" text-anchor="middle">' + esc(l) + '</text>').join('') + '</g>';
  }
  for (const n of nodes) {
    out += '<g class="' + ['n', n.person ? 'person' : '', n.new ? 'new' : '', n.kind === 'end' ? 'end' : ''].join(' ') + '" data-node="' + esc(n.id) + '">';
    if (n.kind === 'decision') out += '<polygon points="' + [[n.x, n.y - n.h / 2], [n.x + n.w / 2, n.y], [n.x, n.y + n.h / 2], [n.x - n.w / 2, n.y]].map((p) => p.join(',')).join(' ') + '"/>';
    else out += '<rect x="' + (n.x - n.w / 2) + '" y="' + (n.y - n.h / 2) + '" width="' + n.w + '" height="' + n.h + '" rx="' + (n.kind === 'end' ? Math.min(n.h / 2, 18) : 8) + '"/>';
    const all = n.main.map((l) => [l, '']).concat(n.sub.map((l) => [l, 'sub']));
    all.forEach(([l, c], j) => { out += '<text x="' + n.x + '" y="' + (n.y - (all.length - 1) * LINE / 2 + j * LINE + 4.5) + '" text-anchor="middle"' + (c ? ' class="' + c + '"' : '') + '>' + esc(l) + '</text>'; });
    out += '</g>';
  }
  return { w, h, svg: out + labs + '</g>' };
}

// Every layout to try, from the widest to the narrowest.
function* layouts(spec, measure, dagre) {
  if (dagre) {
    const tree = byDagre(dagre, sized(spec, 1, measure));
    const covered = [...tree.nodes, ...tree.edges].reduce((sum, b) => sum + b.w * b.h, 0);
    if (covered >= MIN_COVER * tree.w * tree.h) yield { by: 'tree', ...tree };
  }
  for (const scale of [1.6, 1.25, 1, 0.85, 0.7, 0.55, 0.45, 0.38]) {
    for (const shape of [{ side: 3, share: true }, { side: 2, share: true }, { side: 1, share: true }, { side: 1, share: false }]) {
      yield { by: 'column', ...byColumn(sized(spec, scale, measure), shape) };
    }
  }
}

// Draws `spec` for `width` px: the first layout that fits, else the narrowest.
function drawing(id, spec, width, measure, dagre) {
  let best = null;
  for (const l of layouts(spec, measure, dagre)) {
    if (!best || l.w < best.w) best = l;
    if (l.w * MIN_SCALE <= width) { best = l; break; }
  }
  return { by: best.by, ...svgOf(id, best) };
}

module.exports = { drawing, wrap, esc };
