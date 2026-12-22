// The Groups view's logic (SPEC R5.e, R5.f): the waiting cards by group, the groups by what a bless unlocks, and the
// brief of one card: what it gives, what the person sees or decides, the lines to answer, and what to check first.
// Pure functions of the issues the page holds, each keyed "owner/name#number" in i._key. No DOM.
'use strict';
const B = require('../body.js');
const C = require('../template/checks.js');
const ORDER = require('./order.js');

// ---------- Text ----------
// The first `max` sentences of a text. A full stop ends a sentence only before a space and a capital, a quote or a
// code mark, so `main.go` and "e.g. this" stay whole.
function sentences(text, max) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  const out = [];
  let from = 0;
  const end = /[.!?]["'”’)`]*\s+(?=[A-Z0-9`"“'(])/g;
  for (let m; out.length < max && (m = end.exec(t));) {
    if (/\b(?:e\.g|i\.e|vs|no)\.\s*$/i.test(t.slice(from, m.index + 2))) continue;
    out.push(t.slice(from, m.index + m[0].trimEnd().length));
    from = m.index + m[0].length;
  }
  if (out.length < max && from < t.length) out.push(t.slice(from));
  return out.join(' ');
}
const plain = (s) => String(s || '').replace(/\*\*([^*]+)\*\*/g, '$1').trim();
// The first sentence, without the number of a list.
const first = (t) => sentences(String(t || '').trim().replace(/^(?:\(\d+\)|\d+[.)])\s+/, ''), 1);
const capital = (s) => s.replace(/^[a-z]/, (c) => c.toUpperCase());

// ---------- The brief of a card ----------
// The Outcome of the Overview, with its wrapped lines: the parser of the checks keeps its first line only.
function outcomeOf(w, body) {
  const all = B.lines((B.chapter(body, 'Overview') || { inner: '' }).inner);
  const at = all.findIndex((l) => !l.inert && /^Outcome:[ \t]*\S/.test(l.text));
  if (at < 0) return (w.chapters.Overview || {}).outcome || '';
  const end = all.findIndex((l, i) => i > at && (l.inert || l.level || !l.text.trim() || l.row || /^Bottom line:/.test(l.text)));
  return all.slice(at, end < 0 ? all.length : end).map((l) => l.text).join('\n').replace(/^Outcome:[ \t]*/, '');
}
// The section "For the person" of a card that is no work item, as plain lines, from the raw text; null without one.
function summaryLines(body, tab) {
  const lines = B.lines(B.front(body).rest);
  const head = (l) => (l.level ? { level: l.level, text: l.name.replace(/\s*:$/, '').toLowerCase() } : null);
  const at = lines.findIndex((l) => { const h = head(l); return h && h.text === 'design output'; });
  if (tab === 'output' && at < 0) return null;
  const part = tab === 'output' ? lines.slice(at + 1) : at < 0 ? lines : lines.slice(0, at);
  const k = part.findIndex((l) => { const h = head(l); return (h && h.text === 'for the person') || (!l.inert && /^for the person:/i.test(l.text.trim())); });
  if (k < 0) return null;
  const h0 = head(part[k]);
  const out = h0 ? [] : [part[k].text.replace(/^\s*for the person:\s*/i, '')];
  let open = !h0;
  for (const l of part.slice(k + 1)) {
    const h = head(l);
    if (h && (!h0 || h.level <= h0.level)) break;
    if (!l.text.trim()) { open = false; if (!h0 && out.length > 1) break; continue; }
    const item = /^\s*(?:[-*]|\d+\.)\s+(.*)$/.exec(l.text);
    if (item || !open) { out.push(item ? item[1] : l.text.trim()); open = true; } else out[out.length - 1] += ' ' + l.text.trim();
  }
  return out.map((x) => x.trim()).filter(Boolean);
}

// A line of the Bottom line, as the person answers it: { id, ask: a point the person decides (else a row that the
// person finds fine or not), text, why, options: between what the person decides, yes: what a yes does }.
function pointOf(l, w) {
  if (l.kind === 'point') {
    return { id: l.id, ask: true, text: (C.deviationOf(w, l) || l).text, why: l.problem || l.why || '', options: l.needs === 'decision' ? l.whyNot : '', yes: l.proposal || '' };
  }
  const p = C.partsOf(l.evidence);
  return { id: l.id, ask: false, text: l.question, why: p ? 'Missing: ' + p.missing.join('; ') : l.evidence, options: '', yes: '' };
}

// What to check first on a card with no line to answer: each source in turn, the first that says something. It is a
// guess from the card's own words, and `from` names the row it comes from.
const DOUBTS = {
  output: [
    (w) => unsure(w),
    (w) => missing(w, ['M1']),
    (w) => { const d = w.chapters.Implementation && w.chapters.Implementation.points.find((x) => x.shape === 'deviations'); return d && { from: d.id, text: d.text, why: 'it differs from the design' }; },
    (w) => bottom(w, 'Implementation'),
  ],
  input: [
    (w) => missing(w, ['D1', 'D3', 'D7', 'O1', 'O2', 'O3']),
    (w) => { const r = row(w, 'D3'); const s = r && r.met !== 'n/a' && first(r.evidence); return s && !/^(no|none|nothing)\b/i.test(s) && { from: 'D3', text: s, why: 'the trap that could sink it' }; },
    (w) => bottom(w, 'Design'),
  ],
};
// What the worker decided alone and is not sure of: F2 names its choices and deviations by their ID, so the text is the
// point's. An older card says it in F2 itself.
function unsure(w) {
  const f = row(w, 'F2');
  const said = f ? split(f.evidence) : [];
  const s = said.find((x) => /\blow\b/i.test(x)) || said.find((x) => /\bmedium\b/i.test(x));
  if (!s) return null;
  const p = Object.values(w.chapters).flatMap((c) => c.points).find((x) => new RegExp('\\b' + x.id + '\\b').test(s) && x.id);
  return { from: p ? p.id : 'F2', text: p ? p.text : s, why: 'the worker decided it alone and is not sure' };
}
const row = (w, id) => Object.values(w.chapters).flatMap((c) => c.rows).find((r) => r.id === id);
const split = (t) => String(t || '').split(/;\s+|(?<=[.!?])\s+(?=[A-Z`"])/).map((x) => x.trim()).filter(Boolean);
function missing(w, ids) {
  for (const id of ids) {
    const r = row(w, id);
    const p = r && r.met === 'partly' && C.partsOf(r.evidence);
    if (p) return { from: id, text: p.missing.join('; '), why: 'the card says that this is missing' };
  }
  return null;
}
const bottom = (w, name) => { const c = w.chapters[name]; return c && c.bottom ? { from: name, text: c.bottom, why: 'the whole card rests on it' } : null; };

// brief(issue, tab): { item: a work item or not, outcome, see, lines: every line of the Bottom line, points: those that
// a bless waits for, choices: what the worker chose in place of a question, taken: the questions an issue took, loose:
// the text outside the table of a point list, silent: a design that names neither a question
// nor a choice, doubt, summary }. summary is null where a card that is no work item has none: nothing to bless.
function brief(i, tab) {
  if (!C.isWorkItem(i.body)) {
    const s = summaryLines(i.body, tab);
    return { item: false, outcome: '', see: '', lines: [], points: [], choices: [], taken: [], loose: [], silent: false, doubt: null, summary: s && s.map(plain) };
  }
  const w = C.workItem(i.body);
  const b = C.bottomLine(w, tab === 'output' ? 'implementation' : 'design');
  const { lines, choices } = b;
  const waits = C.blockers(lines, {});
  const points = lines.filter((l) => waits.includes(l.id)).map((l) => pointOf(l, w));
  const see = (w.chapters[tab === 'output' ? 'Implementation' : 'Design'] || {}).bottom || '';
  const outcome = capital(plain(sentences(outcomeOf(w, i.body), 2)));
  let doubt = null;
  if (!points.length) for (const f of DOUBTS[tab === 'output' ? 'output' : 'input']) { doubt = f(w) || null; if (doubt) break; }
  if (!points.length && !doubt) doubt = { from: 'Outcome', text: outcome, why: 'the whole card rests on it' };
  if (doubt) doubt.text = capital(plain(first(doubt.text)));
  return { item: true, outcome, see: capital(plain(see)), lines, points, choices: choices.map((c) => ({ id: c.id, text: c.text, instead: c.instead, why: c.why })), taken: b.taken.map((l) => ({ id: l.id, text: l.text, issue: l.disp })), loose: b.loose, silent: tab !== 'output' && C.silent(b), doubt, summary: null };
}
// The words of a brief, for the first guess of the time it takes.
const wordsOf = (b) => [b.outcome, b.see, b.doubt && b.doubt.text, ...(b.summary || []), ...b.points.flatMap((p) => [p.text, sentences(p.why, 2), p.options, p.yes]), ...b.choices.flatMap((c) => [c.text, c.instead, sentences(c.why, 2)]), ...b.taken.concat(b.loose).map((x) => x.text)]
  .join(' ').split(/\s+/).filter(Boolean).length;

// ---------- The groups ----------
// The group of a card: `group` of its front matter, else its id; the part before the first dot.
function groupOf(i) {
  const g = B.front(i.body).fields.group;
  const id = g != null && String(g).trim() !== '' ? String(g).trim() : ORDER.packageId(i);
  return id ? id.split('.')[0] : 'No group';
}
const elementOf = (i) => String(B.front(i.body).fields.element || '').trim();

// The cards that wait on a card: { keys: those the page knows, n: their number at least }. GitHub counts the direct
// ones in the list it sends, so n is right also where the page has not read the links.
function unlockOf(i, waiters) {
  const keys = new Set(waiters.get(i._key) || []);
  return { keys, n: Math.max(keys.size, (i.issue_dependencies_summary || {}).blocking || 0) };
}
// groups(cards, ctx): [{ key, repo, name, title, element, cards, front, unlocks }], the group whose bless unlocks most first.
// ctx: { repos, waiters: Map of key -> Set of keys, all: every card the page holds }. A group with one card would be a screen of its own: such cards
// stand together by the letters of their group (PG2, PG3, PG4: "PG"), then by their element, then ALONE to a screen.
const ALONE = 8;
// The plain title of a group: that of the card which has the group's code as its id; else its first card's; for cards
// that only share a screen, their element.
const bare = (i) => { const id = ORDER.packageId(i); return id && i.title.startsWith(id) ? i.title.slice(id.length).trim() || id : i.title; };
function titleOf(g, all) {
  if (g.cards.length > 1 && new Set(g.cards.map(groupOf)).size > 1) return (g.element ? g.element + ': ' : '') + g.cards.length + ' separate topics';
  const own = all.find((i) => i._repo === g.repo && ORDER.packageId(i) === g.name);
  return own ? bare(own) : bare(g.cards[0]) + (g.cards.length > 1 ? ' and ' + (g.cards.length - 1) + ' more' : '');
}
function groups(cards, ctx) {
  const plan = ORDER.planCmp(ctx.repos);
  const unlock = new Map(cards.map((i) => [i._key, unlockOf(i, ctx.waiters)]));
  // The front of a group first (SPEC R5.m).
  const most = (a, b) => ORDER.behind(a) - ORDER.behind(b) || unlock.get(b._key).n - unlock.get(a._key).n || plan(a, b);
  const out = [];
  // Splits the cards by a name: a name with several cards is a group; the others come back, for the next split.
  const split = (list, nameOf, title) => {
    const by = new Map();
    for (const i of list) { const n = nameOf(i); const k = i._repo + ' ' + n; if (!by.has(k)) by.set(k, { name: n, cards: [] }); by.get(k).cards.push(i); }
    const single = [];
    for (const g of by.values()) if (g.cards.length > 1 && g.name) out.push({ name: title(g.name, g.cards), cards: g.cards }); else single.push(...g.cards);
    return single;
  };
  const names = (list) => [...new Set(list.map(groupOf))].sort(ORDER.natural).join(', ');
  let rest = split(cards, groupOf, (n) => n);
  rest = split(rest, (i) => (/^[A-Z]+(?=\d|$)/.exec(groupOf(i)) || [''])[0], (n, list) => names(list));
  rest = split(rest, elementOf, (n, list) => names(list)).sort(most);
  if (rest.length === 1) out.push({ name: groupOf(rest[0]), cards: rest });
  else for (let k = 0; k < rest.length; k += ALONE) out.push({ name: 'Single cards: ' + names(rest.slice(k, k + ALONE)), cards: rest.slice(k, k + ALONE) });
  for (const g of out) {
    g.cards.sort(most);
    // What waits behind the front opens nothing yet.
    const now = g.cards.filter((i) => !ORDER.behind(i));
    g.front = now.length;
    const known = new Set(now.flatMap((i) => [...unlock.get(i._key).keys]));
    // A card of the group that waits on another one of the group is answered here too: the group does not unlock it.
    for (const i of g.cards) known.delete(i._key);
    g.unlocks = known.size + now.reduce((t, i) => t + unlock.get(i._key).n - unlock.get(i._key).keys.size, 0);
    const els = [...new Set(g.cards.map(elementOf).filter(Boolean))];
    g.element = els.length <= 2 ? els.join(', ') : '';
    g.repo = g.cards[0]._repo;
    g.title = titleOf(g, ctx.all || cards);
    // The first card may leave the group while the person works on it; the name stays.
    g.key = g.repo + ' ' + g.name;
  }
  return out.sort((a, b) => !a.front - !b.front || b.unlocks - a.unlocks || b.cards.length - a.cards.length || plan(a.cards[0], b.cards[0]));
}

module.exports = { sentences, summaryLines, brief, wordsOf, groupOf, unlockOf, groups };
