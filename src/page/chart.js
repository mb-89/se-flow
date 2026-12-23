// A chart of numbers over days, as SVG in the page's own colours (SPEC R5.e). It has the width of its box, so its text is never scaled.
// Under the title stand the numbers of the last day that has some, and where the days go on after it, that they end there. Under a finger,
// the mouse or the arrow keys stand those of that day.
'use strict';
const HEIGHT = 200, STRIP = 100, TOP = 8, BOTTOM = 24, LEFT = 48, RIGHT = 10;

const svg = (tag, attrs, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) e.setAttribute(k, attrs[k]); e.append(...kids); return e; };

// The steps of the axis of numbers, from 0 to the first one at or over `max`: three to five clean ones, and whole numbers.
function ticks(max) {
  const raw = Math.max(max, 1) / 4, ten = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map((n) => n * ten).find((n) => n >= raw && Number.isInteger(n)) || 1);
  return Array.from({ length: Math.ceil(Math.max(max, 1) / step) + 1 }, (_, i) => i * step);
}
const short = (n, top) => (top < 10000 || !n ? n.toLocaleString() : n >= 1e6 ? n / 1e6 + 'M' : n / 1000 + 'K');
const dayText = (day) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); };

// o: { el, title, series: [{ key, name }], bars: [{ key, name, up }], points: [{ day, <key>: number or undefined }], none: what stands there without a point }.
// The bars stand in a strip under the lines, on the same days: `up` ones above its 0, the others below it.
// Gives the figure; draw() draws it
// in the width that it has now.
function chart({ el, title, series, bars = [], points, none }) {
  const read = el('p', { class: 'chart-read' });
  const box = el('div', { class: 'chart-box' });
  const when = bars.length ? el('span', { class: 'chart-day' }) : null;
  const fig = el('figure', { class: 'chart' }, el('figcaption', {}, title, when), read, box);
  if (when) read.classList.add('cols');
  if (!points.length) { read.textContent = none; return { fig, draw() {} }; }
  const lastAt = points.length - 1, end = points.findLastIndex((p) => series.some((s) => p[s.key] != null));
  let at = end, show = () => {};
  const text = (p, key) => p[key].toLocaleString();
  const has = (p, s) => p[s.key] != null;
  // With bars each number has its column, also on a day without one, so that nothing jumps under the finger.
  const column = (p, s) => el('span', {}, el('i', { class: 'key ' + (series.includes(s) ? 's' + (series.indexOf(s) + 1) : 'box ' + s.key), 'aria-hidden': 'true' }), s.name, el('b', { text: has(p, s) ? text(p, s.key) : '–' }));
  function say(i) {
    const p = points[i];
    if (bars.length) { when.textContent = dayText(p.day); read.replaceChildren(...series.concat(bars).map((s) => column(p, s))); return; }
    read.replaceChildren(...series.filter((s) => has(p, s)).map((s, n) => el('span', {}, s.name ? el('i', { class: 'key s' + (n + 1), 'aria-hidden': 'true' }) : null, s.name ? s.name + ' ' : '', el('b', { text: text(p, s.key) }))), el('span', { class: 'chart-day', text: (i === end && end < lastAt ? 'Last updated ' : '') + dayText(p.day) }));
  }
  function draw() {
    const width = Math.floor(box.clientWidth);
    if (!width) return;
    const steps = ticks(Math.max(...points.flatMap((p) => series.map((s) => p[s.key] || 0)))), top = steps[steps.length - 1];
    const left = LEFT, whole = HEIGHT + (bars.length ? STRIP : 0), base = HEIGHT - BOTTOM, wide = width - left - RIGHT;
    // With bars each day has a slot, and its point stands in the middle of it.
    const slot = wide / points.length;
    const x = (i) => (bars.length ? left + (i + 0.5) * slot : lastAt ? left + i * (width - left - RIGHT) / lastAt : (left + width - RIGHT) / 2), y = (n) => TOP + (HEIGHT - TOP - BOTTOM) * (1 - n / top);
    const g = svg('svg', { width, height: whole, viewBox: `0 0 ${width} ${whole}`, tabindex: '0', role: 'img', 'aria-label': `${title}, ${dayText(points[0].day)} to ${dayText(points[lastAt].day)}: ${series.concat(bars).filter((s) => has(points[end], s)).map((s) => `${s.name || ''} ${text(points[end], s.key)}`.trim()).join(', ')}` });
    for (const n of steps) g.append(svg('line', { class: 'grid', x1: left, x2: width - RIGHT, y1: y(n), y2: y(n) }), svg('text', { x: left - 6, y: y(n) + 4, 'text-anchor': 'end' }, short(n, top)));
    // The days stand at even steps, back from the last one.
    const by = Math.max(1, Math.ceil(points.length / (width < 480 ? 4 : 7)));
    for (let i = lastAt; i >= 0; i -= by) { const edge = i === lastAt && lastAt && (!bars.length || slot < 40); g.append(svg('text', { x: edge ? width - RIGHT : x(i), y: whole - 6, 'text-anchor': edge ? 'end' : 'middle' }, dayText(points[i].day))); }
    if (bars.length) g.append(...strip({ bars, points, x, slot, left, right: width - RIGHT, from: base + 20, to: whole - BOTTOM - 2 }));
    series.forEach((s, n) => g.append(svg('path', { class: 's' + (n + 1), d: points.map((p, i) => (has(p, s) ? `${points.slice(0, i).some((q) => has(q, s)) ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p[s.key]).toFixed(1)}` : '')).join('') })));
    const line = svg('line', { class: 'cross', y1: TOP, y2: whole - BOTTOM });
    const dots = series.map((s, n) => svg('circle', { class: 's' + (n + 1), r: 4.5 }));
    g.append(line, ...dots);
    show = (i) => {
      at = Math.min(lastAt, Math.max(0, i));
      line.setAttribute('x1', x(at)); line.setAttribute('x2', x(at));
      line.style.display = at === end ? 'none' : '';
      dots.forEach((d, n) => { const there = has(points[at], series[n]); d.style.display = there ? '' : 'none'; if (there) { d.setAttribute('cx', x(at)); d.setAttribute('cy', y(points[at][series[n].key])); } });
      say(at);
    };
    const under = (ev) => { const at_ = (ev.clientX - g.getBoundingClientRect().left - left) / Math.max(1, wide); show(bars.length ? Math.floor(at_ * points.length) : Math.round(at_ * lastAt)); };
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

// The strip of bars between the heights `from` and `to`. One scale for up and down, so that a new issue and a finished one are as long.
function strip({ bars, points, x, slot, left, right, from, to }) {
  const sum = (p, up) => bars.filter((b) => !!b.up === up).reduce((n, b) => n + (p[b.key] || 0), 0);
  const [up, down] = [true, false].map((way) => Math.max(...points.map((p) => sum(p, way)))), one = (to - from) / Math.max(1, up + down), zero = from + up * one;
  const thick = Math.max(2, Math.min(24, slot - 2)), out = [];
  const label = (n, y) => svg('text', { x: left - 6, y, 'text-anchor': 'end' }, short(n, 0));
  points.forEach((p, i) => {
    for (const way of [true, false]) {
      let edge = zero;
      for (const b of bars) if (!!b.up === way && p[b.key]) {
        // A frame stands inside its place. Two pixels at least, so that one issue is seen.
        const h = Math.max(2, p[b.key] * one), pale = b.frame ? 0.5 : 0;
        if (way) edge -= h;
        out.push(svg('rect', { class: b.key, x: x(i) - thick / 2 + pale, y: edge + pale + (way ? 0 : 1), width: thick - 2 * pale, height: Math.max(1, h - 1 - 2 * pale), rx: 1 }));
        if (!way) edge += h;
      }
    }
  });
  out.push(svg('line', { class: 'grid', x1: left, x2: right, y1: zero, y2: zero }), label(0, zero + 4));
  if (zero - from > 14) out.push(label(up, from + 8));
  if (to - zero > 14) out.push(label(down, to));
  return out;
}

// The way of a number over the days, small beside it, from 0; null with fewer than five days that have one.
function spark(points, key) {
  const W = 84, H = 28, there = points.map((p, i) => [i, p[key]]).filter(([, v]) => v != null), max = Math.max(...there.map(([, v]) => v), 1);
  if (there.length < 5) return null;
  const at = ([i, v]) => `${(3 + i * (W - 6) / (points.length - 1)).toFixed(1)} ${(H - 3 - v / max * (H - 6)).toFixed(1)}`, [cx, cy] = at(there[there.length - 1]).split(' ');
  return svg('svg', { class: 'spark', viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' }, svg('path', { d: 'M' + there.map(at).join('L') }), svg('circle', { cx, cy, r: 2.5 }));
}

module.exports = { chart, spark, svg, dayText, ticks };
