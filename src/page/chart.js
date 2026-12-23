// A chart of numbers over days, as SVG in the page's own colours (SPEC R5.e). It has the width of its box, so its text is never scaled.
// Under the title stand the numbers of the last day that has some, and where the days go on after it, that they end there. Under a finger,
// the mouse or the arrow keys stand those of that day.
'use strict';
const HEIGHT = 200, TOP = 8, BOTTOM = 24, LEFT = 48, RIGHT = 10;

// The steps of the axis of numbers, from 0 to the first one at or over `max`: three to five clean ones, and whole numbers.
function ticks(max) {
  const raw = Math.max(max, 1) / 4, ten = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map((n) => n * ten).find((n) => n >= raw && Number.isInteger(n)) || 1);
  return Array.from({ length: Math.ceil(Math.max(max, 1) / step) + 1 }, (_, i) => i * step);
}
const short = (n, top) => (top < 10000 || !n ? n.toLocaleString() : n >= 1e6 ? n / 1e6 + 'M' : n / 1000 + 'K');
const dayText = (day) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); };

// o: { el, title, series: [{ key, name }], points: [{ day, <key>: number or undefined }], none: what stands there without a point }. Gives the figure; draw() draws it
// in the width that it has now.
function chart({ el, title, series, points, none }) {
  const svg = (tag, attrs, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) e.setAttribute(k, attrs[k]); e.append(...kids); return e; };
  const read = el('p', { class: 'chart-read' });
  const box = el('div', { class: 'chart-box' });
  const fig = el('figure', { class: 'chart' }, el('figcaption', { text: title }), read, box);
  if (!points.length) { read.textContent = none; return { fig, draw() {} }; }
  const lastAt = points.length - 1, end = points.findLastIndex((p) => series.some((s) => p[s.key] != null));
  let at = end, show = () => {};
  const text = (p, key) => p[key].toLocaleString();
  const has = (p, s) => p[s.key] != null;
  function say(i) {
    const p = points[i];
    read.replaceChildren(...series.filter((s) => has(p, s)).map((s, n) => el('span', {}, s.name ? el('i', { class: 'key s' + (n + 1), 'aria-hidden': 'true' }) : null, s.name ? s.name + ' ' : '', el('b', { text: text(p, s.key) }))), el('span', { class: 'chart-day', text: (i === end && end < lastAt ? 'Last updated ' : '') + dayText(p.day) }));
  }
  function draw() {
    const width = Math.floor(box.clientWidth);
    if (!width) return;
    const steps = ticks(Math.max(...points.flatMap((p) => series.map((s) => p[s.key] || 0)))), top = steps[steps.length - 1];
    const left = LEFT;
    const x = (i) => (lastAt ? left + i * (width - left - RIGHT) / lastAt : (left + width - RIGHT) / 2), y = (n) => TOP + (HEIGHT - TOP - BOTTOM) * (1 - n / top);
    const g = svg('svg', { width, height: HEIGHT, viewBox: `0 0 ${width} ${HEIGHT}`, tabindex: '0', role: 'img', 'aria-label': `${title}, ${dayText(points[0].day)} to ${dayText(points[lastAt].day)}: ${series.filter((s) => has(points[end], s)).map((s) => `${s.name || ''} ${text(points[end], s.key)}`.trim()).join(', ')}` });
    for (const n of steps) g.append(svg('line', { class: 'grid', x1: left, x2: width - RIGHT, y1: y(n), y2: y(n) }), svg('text', { x: left - 6, y: y(n) + 4, 'text-anchor': 'end' }, short(n, top)));
    // The days stand at even steps, back from the last one.
    const by = Math.max(1, Math.ceil(points.length / (width < 480 ? 4 : 7)));
    for (let i = lastAt; i >= 0; i -= by) g.append(svg('text', { x: x(i), y: HEIGHT - 6, 'text-anchor': i === lastAt && lastAt ? 'end' : 'middle' }, dayText(points[i].day)));
    series.forEach((s, n) => g.append(svg('path', { class: 's' + (n + 1), d: points.map((p, i) => (has(p, s) ? `${points.slice(0, i).some((q) => has(q, s)) ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p[s.key]).toFixed(1)}` : '')).join('') })));
    const line = svg('line', { class: 'cross', y1: TOP, y2: HEIGHT - BOTTOM });
    const dots = series.map((s, n) => svg('circle', { class: 's' + (n + 1), r: 4.5 }));
    g.append(line, ...dots);
    show = (i) => {
      at = Math.min(lastAt, Math.max(0, i));
      line.setAttribute('x1', x(at)); line.setAttribute('x2', x(at));
      line.style.display = at === end ? 'none' : '';
      dots.forEach((d, n) => { const there = has(points[at], series[n]); d.style.display = there ? '' : 'none'; if (there) { d.setAttribute('cx', x(at)); d.setAttribute('cy', y(points[at][series[n].key])); } });
      say(at);
    };
    const under = (ev) => show(Math.round((ev.clientX - g.getBoundingClientRect().left - left) / Math.max(1, width - left - RIGHT) * lastAt));
    g.addEventListener('pointerdown', under);
    g.addEventListener('pointermove', under);
    g.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse') show(end); });
    g.addEventListener('blur', () => show(end));
    g.addEventListener('keydown', (ev) => { const by = { ArrowLeft: -1, ArrowRight: 1 }[ev.key]; if (by) { ev.preventDefault(); show(at + by); } });
    box.replaceChildren(g);
    show(at);
  }
  return { fig, draw };
}

module.exports = { chart, ticks };
