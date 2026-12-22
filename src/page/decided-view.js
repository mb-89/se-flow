// What the person decided, and where each card is now (SPEC R5.m): the last decisions of this browser, then what they
// dropped or set aside, each with its way back. whereNow is the logic; the rest draws it.
'use strict';
const API = require('../api.js');
const B = require('../body.js');

const DID = { bless: 'You blessed it', 'send-back': 'You sent it back', later: 'You set it aside', drop: 'You dropped it' };

// Where a decided card is now: { now: a word for tests and colours, text }.
// p: state(issue), labelsOf(issue), LABEL, PARKED, WITH_PERSON, issue(key), blockers(key) -> the open ones, planState.
function whereNow(d, p) {
  const i = p.issue(d.k), e = p.unsent(d.k);
  if (e) return p.offline() ? { now: 'unsent', text: 'Not sent yet: it waits for the network.' } : { now: 'unsent', text: 'On its way to GitHub.' };
  if (d.note) return { now: 'failed', text: d.note };
  if (!i) return { now: 'closed', text: d.act === 'bless' && d.tab === 'output' ? 'Done: merged and closed.' : 'Closed on GitHub.' };
  const s = p.state(i), L = p.LABEL, person = p.labelsOf(i).includes(p.WITH_PERSON);
  if (p.labelsOf(i).includes(p.PARKED)) return { now: 'aside', text: 'Set aside. Nothing happens until you bring it back.' };
  if (s === L['wait-input'] || s === L['wait-output']) return { now: 'again', text: s === L['wait-output'] && d.tab === 'input' ? 'Built. The result waits for you.' : 'It waits for you again.' };
  if (s === L['build']) return { now: 'runs', text: 'A worker builds it now.' };
  if (s === L['design']) return { now: 'runs', text: 'A worker designs it now.' };
  if (s === L['backlog']) return { now: 'dropped', text: 'In the backlog. No worker takes it.' };
  if (s === L['done']) return { now: 'merge', text: 'The integrator merges it when its checks pass.' };
  if (p.planState(i)[0] === 'problem') return { now: 'failed', text: 'It has two state labels. The integrator repairs it.' };
  const what = s === L['input-blessed'] ? 'build' : s === L['sent-back'] ? 'rework' : 'design';
  const by = p.blockers(d.k);
  const open = Math.max(by.length, (i.issue_dependencies_summary || {}).blocked_by || 0);
  // A design may run ahead of what it waits for; a build may not.
  if (what === 'build' && open) {
    const first = by.map((k) => p.issue(k)).filter(Boolean)[0];
    return { now: 'blocked', text: 'Its build waits for ' + (first ? first.title + ' (' + p.planState(first)[1] + ')' : 'another card') + (open > 1 ? ' and ' + (open - 1) + ' more' : '') + '.' };
  }
  return person ? { now: 'session', text: 'Its ' + what + ' waits for a session: the runner does not take it.' } : { now: 'queue', text: 'Its ' + what + ' waits for the next free runner.' };
}

function decidedView(p) {
  const { $, el } = p;
  const root = $('#decided');
  let sig = '', asked = '';
  const dayOf = (at) => { const d = new Date(at), n = new Date(), y = new Date(n); y.setDate(n.getDate() - 1); return d.toDateString() === n.toDateString() ? 'Today' : d.toDateString() === y.toDateString() ? 'Yesterday' : d.toLocaleDateString(); };
  function row(k, title, said, w, back) {
    const e = el('div', { class: 'dc', 'data-key': k, 'data-card': k.split('#')[1], 'data-now': w.now });
    e.append(el('div', {}, el('p', { text: title }), el('p', { class: 'dc-now', text: w.text }), said ? el('p', { class: 'meta', text: said }) : ''));
    const b = w.now === 'again' ? ['Look', () => p.show(k)] : w.now === 'failed' && p.issue(k) ? ['Look', () => p.show(k)] : back && p.canUndo(k) ? [back, () => p.undo(k).then((r) => { if (r.note) { e.querySelector('.dc-now').textContent = r.note; } })] : null;
    if (b) { const x = el('button', { type: 'button', text: b[0] }); x.addEventListener('click', b[1]); e.append(x); }
    return e;
  }
  function render() {
    if (root.hidden) return;
    const list = p.decided(), mine = new Set(list.map((d) => d.k));
    const rows = list.map((d) => ({ d, w: whereNow(d, p) }));
    const others = p.all().filter((i) => !mine.has(i._key));
    const dropped = others.filter((i) => p.state(i) === p.LABEL['backlog'] && !!B.chapter(i.body, 'Design'));
    const aside = others.filter((i) => p.labelsOf(i).includes(p.PARKED));
    const want = keys().join();
    if (p.ready() && want !== asked) { asked = want; p.read(); }
    // The runner says on a card when it can take no work: then nothing the person decided goes on by itself.
    const api = API.state(list.map((d) => ({ comments: p.comments(d.k) })));
    const now = JSON.stringify([rows.map((r) => [r.d, r.w, p.canUndo(r.d.k)]), dropped.map((i) => i._key), aside.map((i) => i._key), api.open]);
    if (now === sig) return;
    sig = now;
    root.textContent = '';
    if (!api.open) root.append(el('p', { class: 'notice', text: 'The runner takes no work since ' + new Date(api.since).toLocaleString() + ': ' + api.why + '. Until that is repaired, only a session works your cards.' }));
    const again = rows.filter((r) => r.w.now === 'again').length;
    root.append(el('p', { class: 'meta', text: !list.length ? 'Nothing decided on this device yet.' : again ? again + (again === 1 ? ' of them waits' : ' of them wait') + ' for you again.' : 'None of them waits for you.' }));
    let day = '';
    // What came back to the person first, then the days.
    const back = (r) => (r.w.now === 'again' ? 0 : 1);
    for (const { d, w } of rows.slice().sort((a, b) => back(a) - back(b))) {
      const head = w.now === 'again' ? 'Waits for you again' : dayOf(d.at);
      if (head !== day) { day = head; root.append(el('h2', { text: day })); }
      root.append(row(d.k, d.title, DID[d.act] + (d.text ? ': “' + d.text + '”' : ''), w, d.act === 'drop' || d.act === 'later' ? 'Bring back' : 'Undo'));
    }
    for (const [head, cards] of [['Dropped before', dropped], ['Set aside before', aside]]) {
      if (!cards.length) continue;
      root.append(el('h2', { text: head }));
      for (const i of cards) root.append(row(i._key, i.title, '', whereNow({ k: i._key, act: '', tab: 'input' }, p), 'Bring back'));
    }
  }
  // The cards whose comments and links it needs: those that wait for a worker.
  function keys() {
    return p.decided().filter((d) => { const i = p.issue(d.k); return i && [p.LABEL['input-blessed'], p.LABEL['sent-back']].includes(p.state(i)); }).map((d) => d.k).slice(0, 30);
  }
  return { render, keys };
}

module.exports = { DID, whereNow, decidedView };
