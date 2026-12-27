// The layout of a drawing of the flow page (SPEC R1.d, R5.d): what one drawing holds, and where its boxes stand. How it looks with a
// real font is tested in test/page/run.cjs.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { drawing, wrap, esc } = require('../src/page/draw.js');

// A font of one width.
const measure = (text, px) => text.length * px * 0.55;
const n = (id, words, more) => ({ id, text: [[words, 24]], ...more });
const spec = {
  nodes: [n('start', 'A new issue', { kind: 'end' }), n('ready', 'Is it ready to start now?', { kind: 'decision' }), n('work', 'An agent works on it'), n('wait', 'It waits for you', { person: true }), n('done', 'It is done', { kind: 'end' })],
  edges: [{ from: 'start', to: 'ready', text: [] }, { from: 'ready', to: 'work', text: [['yes', 24]] }, { from: 'ready', to: 'done', text: [['nothing is left', 24]] }, { from: 'work', to: 'wait', text: [['push · worker', 28]] },
    { from: 'wait', to: 'work', text: [['send back · person', 28]], reserved: true }, { from: 'wait', to: 'done', text: [['bless · person', 28]], reserved: true }],
};
const all = (svg, pattern) => [...svg.matchAll(pattern)].map((m) => m[1]);
const nodes = (d) => all(d.svg, /data-node="([^"]*)"/g), moves = (d) => all(d.svg, /data-move="([^"]*)"/g).sort();
// The boxes and labels: { x, y, w, h }, from their upper left corner, and how far the drawing is moved to the right.
const rects = (d) => [...d.svg.matchAll(/<rect[^>]*? x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map((m) => m.slice(1).map(Number)).map(([x, y, w, h]) => ({ x, y, w, h }));
const shift = (d) => Number(/<g transform="translate\(([\d.]+) 0\)">/.exec(d.svg)[1]);

test('R1.d: a drawing holds each step and each move, at every width', () => {
  for (const width of [320, 412, 800, 1240]) {
    const d = drawing('f-x', spec, width, measure);
    assert.deepStrictEqual(nodes(d), spec.nodes.map((x) => x.id), width + ' px: the steps, in their order');
    assert.deepStrictEqual(moves(d), spec.edges.map((e) => e.from + ' ' + e.to).sort(), width + ' px: the moves');
    assert.strictEqual((d.svg.match(/marker-end/g) || []).length >= new Set(spec.edges.map((e) => e.to)).size, true, 'an arrow at each step that a move leads to');
  }
});

test('R5.d: a drawing shrinks no further than its smallest text can be read, and no box lies on another or outside', () => {
  for (const width of [320, 412, 800, 1240]) {
    const d = drawing('f-x', spec, width, measure), boxes = rects(d), right = shift(d);
    assert.ok(d.w * 11 / 12 <= width, `${width} px: ${d.w} wide`);
    for (const b of boxes) assert.ok(b.x + right >= 0 && b.x + right + b.w <= d.w && b.y >= 0 && b.y + b.h <= d.h, `${width} px: inside: ${JSON.stringify(b)}`);
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => assert.ok(a.x + a.w <= b.x + 1 || b.x + b.w <= a.x + 1 || a.y + a.h <= b.y + 1 || b.y + b.h <= a.y + 1, `${width} px: ${JSON.stringify([a, b])}`)));
  }
});

test('R1.d: what waits for a person, an end and a move that only a person makes have their marks', () => {
  const { svg } = drawing('f-x', spec, 800, measure);
  assert.match(svg, /class="n person  " data-node="wait"/);
  assert.match(svg, /class="n   end" data-node="done"/);
  assert.deepStrictEqual(all(svg, /class="e reserved" data-move="([^"]*)"/g).sort(), ['wait done', 'wait work']);
  assert.match(svg, /data-node="ready"><polygon/, 'a decision is a rhomb');
});

test('R5.d: the words of a box break into even lines; the dot between two parts stays with the part before it', () => {
  assert.strictEqual(wrap('An issue that waits for the person', 20).length, 2);
  assert.strictEqual(wrap('An issue that waits for the person', 20).join(' '), 'An issue that waits for the person', 'no word is lost');
  assert.ok(!wrap('lease ends · tool', 12).some((l) => l.startsWith('·')));
});

test('R1.d: words of the definition are text, never markup', () => {
  assert.strictEqual(esc('<b> & "x"'), '&lt;b&gt; &amp; &quot;x&quot;');
  const { svg } = drawing('f-x', { nodes: [n('a', 'if x <script>')], edges: [] }, 800, measure);
  assert.ok(!svg.includes('<script>') && svg.includes('&lt;script&gt;'), svg);
});

// The layout library as far as the drawing asks it: each step under the other, `apart` px from the last one.
const dagreOf = (apart) => ({
  graphlib: { Graph: class { constructor() { this.nodes = new Map(); this.edges = new Map(); } setGraph() {} setDefaultEdgeLabel() {} setNode(id, x) { this.nodes.set(id, x); } node(id) { return this.nodes.get(id); } setEdge(a, b, x, name) { this.edges.set(name, { ...x, a, b }); } edge(a, b, name) { return this.edges.get(name); } graph() { return this.size; } } },
  layout(g) {
    let y = 0, w = 0;
    for (const x of g.nodes.values()) { x.x = 200; x.y = y + x.height / 2; y += x.height + apart; w = Math.max(w, x.width, 400); }
    for (const e of g.edges.values()) { const [a, b] = [g.node(e.a), g.node(e.b)]; e.x = 200; e.y = (a.y + b.y) / 2; e.points = [{ x: a.x, y: a.y }, { x: b.x, y: b.y }]; }
    g.size = { width: w, height: y };
  },
});
test('R5.d: with the layout library a tree is drawn where it fits; a mostly empty or a too wide one gives way to the column', () => {
  assert.strictEqual(drawing('f-x', spec, 800, measure, dagreOf(20)).by, 'tree');
  assert.strictEqual(drawing('f-x', spec, 800, measure, dagreOf(2000)).by, 'column', 'mostly empty');
  assert.strictEqual(drawing('f-x', spec, 330, measure, dagreOf(20)).by, 'column', 'too wide for a phone');
  assert.strictEqual(drawing('f-x', spec, 800, measure).by, 'column', 'the library did not load');
});
