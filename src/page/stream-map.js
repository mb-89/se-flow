// The progress map of a repository in the Plan (SPEC R5.v): one row for each stream, with how much is left, when it probably ends
// and whether that is in time. It draws the answer of src/streams.js; it asks nothing and stores nothing.
'use strict';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// The parts of a bar, in their order, by the category of the Plan (planState), each with its word.
const PARTS = [['working', 'in work'], ['waiting', 'wait for you', 'waits for you'], ['ready', 'ready'], ['blocked', 'blocked'], ['problem', 'problem']];
// An issue with your answer goes on by itself: it counts as ready, or as blocked while one that it waits for is open.
const partOf = (cat, blocked) => (cat === 'answered' ? (blocked ? 'blocked' : 'ready') : cat);

function said(day, today) {
  const [y, m, d] = day.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}${String(y) === today.slice(0, 4) ? '' : ` ${y}`}`;
}
const number = (day) => Date.parse(`${day}T00:00:00Z`) / 86400000;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many || `${one}s`}`;

// The one line of the folded map. A stream counts where something is left in it.
function headline(result, today) {
  const at = result.streams.filter((s) => s.left);
  if (!at.length) return 'Nothing left';
  const dated = at.filter((s) => s.end), late = dated.filter((s) => s.spare != null && s.spare < 0).length;
  if (!dated.length) return `${plural(at.length, 'stream')}, no date yet`;
  if (!result.deadline) return `The last stream ends about ${said(dated.map((s) => s.end).sort().pop(), today)}`;
  const day = said(result.deadline, today), all = plural(at.length, 'stream');
  if (late) return `${late} of ${all} ${late === 1 ? 'ends' : 'end'} after ${day}`;
  return dated.length === at.length ? `${all} in time for ${day}` : `${dated.length} of ${all} in time for ${day}, the others have no date`;
}

// How a stream stands to the deadline: [text, class].
function spare(s) {
  if (!s.left || s.spare == null) return ['', ''];
  return s.spare < 0 ? [`${-s.spare} d late`, 'late'] : [`${s.spare} d`, 'fits'];
}

// ctx: { el, today, partOf(ref) -> a category of the Plan, rows(refs, more) -> the element with their rows as in the Plan; more(ref):
// what stands after the state; short(ref), title(ref), href(ref), open: a Set of what the person opened, note: why there is no map }.
function streamMap({ result, points = [], ctx }) {
  const { el, today, open } = ctx;
  // A part that folds, and stays as the person left it when the page draws again.
  const fold = (id, attrs, summary, fill) => {
    const d = el('details', attrs, el('summary', {}, ...summary));
    const filled = () => { if (d.open && !d.dataset.filled) { d.dataset.filled = '1'; fill(d); } };
    d.open = open.has(id);
    filled();
    d.addEventListener('toggle', () => { if (d.open) open.add(id); else open.delete(id); filled(); });
    return d;
  };
  const cell = (cls, text) => el('span', { class: cls, text });
  const nothing = !result;
  return fold('map', { class: 'stream-map' }, [el('h4', { text: 'Progress map' }), cell('sm-head', nothing ? ctx.note : headline(result, today))], (map) => {
    if (nothing) return;
    const table = el('div', { class: 'sm-table' });
    map.append(table);
    const wide = result.deadline != null && result.streams.some((s) => s.spare != null);
    table.append(el('div', { class: 'sm-row sm-names' }, cell('sm-name', 'Stream'), cell('sm-left', 'Left'), cell('sm-end', 'Ends'), cell('sm-spare', wide ? 'To spare' : '')));
    // One scale for all bars: from today to the latest end or the deadline.
    const ends = result.streams.map((s) => s.end).concat(result.deadline).filter(Boolean).map(number);
    const from = number(today), span = Math.max(1, ...ends.map((n) => n - from));
    const mark = result.deadline && number(result.deadline) > from ? `${((number(result.deadline) - from) / span) * 100}%` : null;
    for (const s of result.streams) {
      const count = new Map(PARTS.map(([id]) => [id, 0]));
      for (const i of s.issues) { const p = ctx.partOf(i.ref); count.set(p, count.get(p) + 1); }
      const [far, cls] = spare(s);
      const words = PARTS.filter(([id]) => count.get(id)).map(([id, many, one]) => `${count.get(id)} ${count.get(id) === 1 && one ? one : many}`);
      const bar = el('span', { class: 'sm-bar', 'aria-hidden': 'true' });
      const fill = el('span', { class: 'sm-fill' });
      fill.style.width = s.end ? `${Math.max(1, ((number(s.end) - from) / span) * 100)}%` : '100%';
      if (!s.end) fill.classList.add('open-end');
      for (const [id] of PARTS) if (count.get(id)) { const p = el('span', { 'data-part': id }); p.style.flexGrow = String(count.get(id)); fill.append(p); }
      if (s.left) bar.append(fill);
      if (s.left && mark) { const m = el('span', { class: 'sm-until' }); m.style.left = mark; bar.append(m); }
      const waits = new Map(s.waits.map((w) => [w.ref, w]));
      const day = new Map(s.issues.map((i) => [i.ref, i.end]));
      const why = new Map(s.held.map((h) => [h.ref, h.why]));
      const name = new Map(result.streams.map((x) => [x.id, x.title]));
      const more = (ref) => [day.get(ref) ? `about ${said(day.get(ref), today)}` : why.get(ref),
        waits.has(ref) && `waits for ${ctx.short(waits.get(ref).for)} of ${name.get(waits.get(ref).stream) || 'no stream'}`].filter(Boolean).join(' · ');
      table.append(fold(`stream ${s.id}`, { class: 'sm-stream', 'data-stream': String(s.id) },
        [el('span', { class: 'sm-row' }, el('span', { class: 'sm-name' }, s.title, s.left ? bar : null), cell('sm-left', String(s.left)), cell('sm-end', s.left && s.end ? said(s.end, today) : ''), cell(`sm-spare ${cls}`, far))],
        (d) => {
          d.append(el('p', { class: 'sm-words', text: [...(s.left ? words : ['Nothing left']), `${s.finished} finished in 14 days`].join(', ') }));
          if (s.issues.length) d.append(ctx.rows(s.issues.map((i) => i.ref), more));
        }));
    }
    if (result.note) map.append(el('p', { class: 'sm-note', text: result.note }));
    if (points.length) {
      const box = el('div', { class: 'sm-table sm-points' });
      box.append(el('div', { class: 'sm-row sm-names' }, cell('sm-name', 'Green point'), cell('sm-left', 'Left'), cell('sm-end', 'Due'), cell('sm-spare', '')));
      for (const p of points) {
        box.append(fold(`point ${p.name}`, { class: 'sm-stream', 'data-point': p.name },
          [el('span', { class: 'sm-row' }, cell('sm-name', p.name), cell('sm-left', String(p.left)), cell('sm-end', p.due ? said(p.due, today) : ''), el('span', { class: 'sm-spare', 'data-state': p.state, text: p.state }))],
          (d) => d.append(el('ul', { class: 'sm-needs' }, ...p.needs.map((n) => el('li', {}, n.ref ? el('a', { href: ctx.href(n.ref), target: '_blank', rel: 'noopener noreferrer', text: `${ctx.short(n.ref)} ${ctx.title(n.ref)}` }) : n.id, ` · ${n.ref ? 'open' : 'no open issue'}`))))));
      }
      map.append(box);
    }
    if (result.refused.length) {
      const box = el('div', { class: 'sm-refused' }, el('h5', { text: `Refused (${result.refused.length})` }));
      for (const r of result.refused) {
        box.append(el('div', { 'data-refused': r.ref }, el('a', { href: ctx.href(r.ref), target: '_blank', rel: 'noopener noreferrer', text: `${ctx.short(r.ref)} ${ctx.title(r.ref)}` }),
          el('p', { text: `${r.cause}; expected ${r.expectation}; remedy: ${r.remedy}.` })));
      }
      map.append(box);
    }
  });
}

module.exports = { streamMap, headline, partOf, said };
