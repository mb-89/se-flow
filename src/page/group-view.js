// The Groups view (SPEC R5.e to R5.h): all waiting cards of one group on one screen, each with its brief and its
// answers, and one act that blesses the group. What it shows is decided in groups.js; what it writes, the cockpit
// writes (cockpit.js quick), through src/acts.js. This file is the screen between them.
'use strict';
const { SILENT } = require('../template/checks.js');
const G = require('./groups.js');
const PACE = require('./pace.js');
const { behind } = require('./order.js');

const DONE_WORD = { bless: 'Blessed', 'bless-with-changes': 'Blessed with your note', 'send-back': 'Sent back', later: 'Set aside for later', drop: 'Dropped into the backlog', gone: 'Moved on before your answer, so nothing was written' };
const KEYS = [['j k', 'next and previous card'], ['y', 'yes to its next question'], ['b', 'bless'], ['n', 'note'], ['s', 'send back'], ['l', 'later'], ['x', 'in or out of the group'], ['o', 'full text'], ['Shift B', 'bless the group'], ['[ ]', 'other group']];

// p: what the page gives: { $, el, ready, deck() the waiting cards that are not parked, parked() their number, repos(),
// waiters() -> Map key -> Set, titleOf(key), tabOf(issue), lines(key, issue) the person's answers to its lines, replies(key) -> element,
// canWrite() -> null or why not, quick(key, act, text, issue) -> { ok, note }, full(key, box), read(keys), log, setLog }
function groupView(p) {
  const { $, el } = p;
  const SAID = { 'send-back': 'You sent it back', bless: 'You blessed it before', 'bless-with-changes': 'You blessed it before, with a note', drop: 'You dropped it before' };
  const root = $('#groups');
  const box = $('#g-cards'), pick = $('#g-pick'), foot = $('#g-foot'), head = $('#g-what');
  let cur = null;                  // the group on screen: { firm: chosen from all cards, not while they load, at: its place, key, name, element, unlocks, keys }; it stays while the person works
  let list = [];                   // the groups as drawn last
  let readFor = '';
  const cards = new Map();         // key -> the card on screen: { e, issue, brief, ... }
  const drafts = new Map(p.typed); // key -> the note typed
  const seen = new Map();          // key -> the body the person saw here last
  const out = new Set();           // the cards the person took out of the group's bless
  const answered = new Map();      // key -> { act, state: 'writing' | 'done' | 'undoing', title, note: why no undo, was: the card's last change before it }: until it waits again
  const said = new Map();          // key -> what went wrong
  const briefs = new WeakMap();    // issue -> its brief: one per body read
  const briefOf = (i) => { let b = briefs.get(i); if (!b) { b = G.brief(i, p.tabOf(i)); briefs.set(i, b); } return b; };

  // ---------- Text ----------
  // Markdown of one line: code, bold and the text of a link. Everything goes in as text.
  function rich(tag, text, attrs) {
    const e = el(tag, attrs);
    String(text || '').split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/).forEach((t) => {
      if (/^`.+`$/.test(t)) e.append(el('code', { text: t.slice(1, -1) }));
      else if (/^\*\*.+\*\*$/.test(t)) e.append(el('b', { text: t.slice(2, -2) }));
      else if (/^\[.+\]\(.+\)$/.test(t)) e.append(/^\[([^\]]+)\]/.exec(t)[1]);
      else if (t) e.append(t);
    });
    return e;
  }
  // Two sentences of a text, and the rest on a tap.
  function clip(text, cls) {
    const short = G.sentences(text, 2);
    const e = rich('p', short, { class: cls });
    if (short.length < text.replace(/\s+/g, ' ').trim().length) {
      const more = el('button', { type: 'button', class: 'gc-more', text: 'more' });
      more.addEventListener('click', () => e.replaceWith(rich('p', text, { class: cls })));
      e.append(' ', more);
    }
    return e;
  }
  const many = (n, one, more) => n + ' ' + (n === 1 ? one : more || one + 's');
  function minutes(m) {
    if (m < 1) return 'under a minute';
    if (m < 60) return Math.round(m) + ' min';
    return Math.floor(m / 60) + ' h' + (Math.round(m % 60) ? ' ' + Math.round(m % 60) + ' min' : '');
  }

  // ---------- What a card waits for ----------
  const open = (k) => cards.has(k) && !answered.has(k);
  const ansOf = (c) => p.lines(c.key, c.issue).ans;
  const waitsFor = (c) => c.brief.points.map((x) => x.id).filter((id) => ansOf(c)[id] !== 'bless')
    .concat(c.brief.lines.map((l) => l.id).filter((id) => ansOf(c)[id] === 'send-back' && !c.brief.points.some((x) => x.id === id)));
  const canBless = (c) => (c.brief.item || c.brief.summary) && !waitsFor(c).length;
  const inGroup = (c) => canBless(c) && !out.has(c.key);
  const noteOf = (k) => (drafts.get(k) || '').trim();

  // ---------- One card ----------
  // What a card gives, and the plan or the result.
  function gist(b, tab) {
    const out = b.outcome ? [rich('p', b.outcome, { class: 'gc-out' })] : [];
    if (b.see) { const s = rich('p', b.see, { class: 'gc-see' }); s.prepend(el('b', { text: tab === 'output' ? 'You get: ' : 'The plan: ' })); out.push(s); }
    return out;
  }
  // What a card that comes back needs first: the person's own last word, the newest version, the replies.
  function again(s, replies) {
    const out = [];
    if (s && SAID[s.act]) {
      out.push(el('p', { class: 'gc-again', text: SAID[s.act] + (s.text ? ': “' + s.text + '”' : '.') }));
      if (s.since) { const x = rich('p', s.since); x.prepend(el('b', { text: 'Its newest version: ' })); out.push(x); }
    }
    return replies ? out.concat(replies) : out;
  }
  function draw(c) {
    const { issue: i, brief: b, key: k } = c;
    const result = c.tab === 'output';
    const id = 'g-' + k.replace(/[^\w-]/g, '_');
    const e = c.e = el('article', { class: 'gc', tabindex: '-1', 'data-key': k, 'data-card': String(i.number), 'aria-labelledby': id });
    c.tick = el('input', { type: 'checkbox', 'aria-label': 'Bless it with the group' });
    c.tick.addEventListener('change', () => { if (c.tick.checked) out.delete(k); else out.add(k); update(); });
    c.inText = el('span');
    e.append(el('div', { class: 'gc-head' }, el('span', { class: 'gc-kind', 'data-kind': c.tab, text: result ? 'Result' : 'Design' }),
      el('a', { class: 'num', href: i.html_url || 'https://github.com/' + i._repo + '/issues/' + i.number, target: '_blank', rel: 'noopener noreferrer', text: '#' + i.number }),
      el('label', { class: 'gc-in' }, c.inText, c.tick)), el('h3', { id, text: i.title }));
    if (c.changed) e.append(el('p', { class: 'gc-changed', text: 'The text changed since you read it here. This is the new version.' }));
    e.append(...gist(b, c.tab));
    c.later = el('p', { class: 'gc-later' });
    e.append(c.later);
    c.replies = el('div');
    e.append(c.replies);
    if (b.summary) e.append(el('ul', { class: 'gc-sum' }, ...b.summary.map((x) => rich('li', x))));
    if (!b.item && !b.summary) e.append(el('p', { class: 'gc-none', text: 'It has no summary for you, so there is nothing to bless. Send it back.' }));
    c.asks = new Map();
    // The lines to answer, each with its two buttons. A choice has the other option; a bless does not wait for it.
    const asks = (list) => {
      const ul = el('ul', { class: 'gc-asks' });
      for (const x of list) {
        const yes = el('button', { type: 'button', 'data-line-act': 'bless', text: x.ask ? 'Yes' : 'Fine' }), no = el('button', { type: 'button', 'data-line-act': 'send-back', text: x.ask ? 'No' : 'Not fine' });
        for (const btn of [yes, no]) btn.addEventListener('click', () => { say(c, x.id, btn.dataset.lineAct); });
        const li = el('li', { 'data-line': x.id }, rich('p', x.text, { class: 'gc-q' }));
        if (x.why) li.append(clip(x.why, x.ask ? 'gc-why' : ''));
        for (const [head, text] of [['Your options: ', x.options], ['Instead of: ', x.instead], ['Yes means: ', x.yes]]) if (text) { const y = rich('p', text); y.prepend(el('b', { text: head })); li.append(y); }
        li.append(el('span', { class: 'buttons', role: 'group', 'aria-label': 'Answer ' + x.id }, yes, no, el('span', { class: 'meta', text: x.id })));
        c.asks.set(x.id, { li, yes, no });
        ul.append(li);
      }
      return ul;
    };
    if (b.points.length) {
      e.append(el('p', { class: 'gc-label', text: b.points.length === 1 ? 'One question for you' : b.points.length + ' questions for you' }), asks(b.points));
    } else if (b.doubt) {
      const d = rich('p', b.doubt.text, { class: 'gc-doubt' });
      d.prepend(el('b', { text: (b.loose.length ? '' : 'No question for you. ') + 'Check this first: ' }));
      d.append(el('span', { class: 'meta', text: ' (' + b.doubt.from + ': ' + b.doubt.why + ')' }));
      e.append(d);
    }
    if (b.choices.length) e.append(el('p', { class: 'gc-label', text: b.choices.length === 1 ? 'One choice the worker made' : b.choices.length + ' choices the worker made' }), asks(b.choices));
    for (const x of b.taken) { const t = rich('p', x.id + ' ' + x.text + ' (' + x.issue + ')'); t.prepend(el('b', { text: 'With an issue already: ' })); e.append(t); }
    for (const l of [...new Set(b.loose.map((x) => x.list))]) e.append(el('p', { class: 'gc-label', text: 'Outside the table of ' + l + ', so no button answers it' }), el('ul', { class: 'gc-sum' }, ...b.loose.filter((x) => x.list === l).map((x) => rich('li', x.text))));
    if (b.silent) e.append(el('p', { class: 'meta', text: SILENT }));
    c.waits = el('p', { class: 'gc-waits' });
    c.note = el('textarea', { class: 'answer-text', rows: '1', 'aria-label': 'Your note on ' + i.title, placeholder: 'Your note' });
    c.note.value = drafts.get(k) || '';
    c.note.addEventListener('input', () => { drafts.set(k, c.note.value); grow(c); update(); });
    c.note.addEventListener('focus', () => grow(c));
    c.note.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Escape') { ev.preventDefault(); e.focus(); }
    });
    c.acts = {};
    const bar = el('div', { class: 'buttons gc-acts', role: 'group', 'aria-label': 'Answer ' + i.title });
    for (const [act, text] of [['bless', 'Bless'], ['send-back', 'Send back'], ['later', 'Later'], ...(result ? [] : [['drop', 'Drop']]), ['full', 'Full text']]) {
      const btn = c.acts[act] = el('button', { type: 'button', 'data-act': act, text });
      btn.addEventListener('click', () => act === 'full' ? full(c) : answer(c, act));
      bar.append(btn);
    }
    if (c.acts.drop) c.acts.drop.addEventListener('blur', () => { c.sure = false; update(); });
    c.acts.full.setAttribute('aria-expanded', 'false');
    c.msg = el('p', { class: 'msg', role: 'status' });
    c.full = el('div', { class: 'gc-full' });
    c.full.hidden = true;
    // A line answered in the full text is the same answer as here.
    c.full.addEventListener('click', () => setTimeout(update, 0));
    e.append(c.waits, c.msg, c.note, bar, c.full);
    return e;
  }
  function grow(c) { c.note.style.height = 'auto'; c.note.style.height = Math.max(c.note.scrollHeight + 2, document.activeElement === c.note ? 72 : 0) + 'px'; }
  function say(c, id, act) {
    const ans = ansOf(c);
    if (ans[id] === act) delete ans[id]; else ans[id] = act;
    said.delete(c.key);
    if (ans[id] === 'send-back' && !noteOf(c.key)) c.note.focus();
    update();
  }
  // The parts of a card that change while it is on screen; the note and the focus stay.
  function update() {
    if (!cur) return;
    const block = p.canWrite();
    for (const k of cur.keys) {
      const c = cards.get(k);
      if (!c) continue;
      const a = answered.get(k);
      c.e.dataset.done = a ? a.act : '';
      if (a) {
        if (!c.over) {
          const b = el('button', { type: 'button', 'data-act': 'undo', text: 'Undo' });
          b.addEventListener('click', () => undo([k]));
          c.over = { box: el('div', { class: 'gc-over' }, el('p'), b), b };
          c.e.append(c.over.box);
        }
        c.over.box.firstChild.textContent = DONE_WORD[a.act] + (p.unsent(k) ? ', not sent yet' : '') + ': ' + a.title + (a.note ? '. ' + a.note : '');
        c.over.b.hidden = !!a.note || a.state === 'undoing' || !p.canUndo(k);
        continue;
      }
      if (c.over) { c.over.box.remove(); c.over = null; }
      const ans = ansOf(c), waits = waitsFor(c), ok = canBless(c), note = noteOf(k);
      for (const [id, q] of c.asks) { q.yes.setAttribute('aria-pressed', String(ans[id] === 'bless')); q.no.setAttribute('aria-pressed', String(ans[id] === 'send-back')); }
      c.tick.checked = inGroup(c);
      c.tick.disabled = !ok;
      c.inText.textContent = ok ? 'with the group' : waits.length ? 'waits for you' : '';
      c.acts.bless.textContent = note ? 'Bless with note' : 'Bless';
      c.acts.bless.hidden = !c.brief.item && !c.brief.summary;
      c.acts.bless.setAttribute('aria-disabled', String(!ok));
      c.acts.bless.title = ok ? '' : 'Waits for your answer to ' + waits.join(', ');
      if (c.acts.drop) c.acts.drop.textContent = c.sure ? 'Drop it: tap again' : 'Drop';
      for (const x of ['bless', 'send-back', 'later', 'drop']) if (c.acts[x]) c.acts[x].disabled = !!block;
      c.later.textContent = p.later(c.issue);
      c.later.hidden = !c.later.textContent;
      const u = G.unlockOf(c.issue, p.waiters());
      const names = [...u.keys].map(p.titleOf).filter(Boolean);
      c.waits.textContent = !u.n ? '' : many(u.n, 'card waits', 'cards wait') + ' on it' + (names.length ? ': ' + names.slice(0, 3).join('; ') + (u.n > Math.min(3, names.length) ? ' and ' + (u.n - Math.min(3, names.length)) + ' more' : '') : '') + '.';
      c.msg.textContent = said.get(k) || '';
      const r = p.replies(k), s = p.said(k), sig = JSON.stringify(s) + (r ? r.textContent : '');
      if (c.sig !== sig) {
        c.sig = sig;
        c.replies.textContent = '';
        c.replies.append(...again(s, r));
      }
    }
    drawFoot(block);
    drawProgress();
  }

  // ---------- The group's own act, after its last card ----------
  function drawFoot(block) {
    const left = cur.keys.filter(open).map((k) => cards.get(k));
    const had = foot.contains(document.activeElement);
    foot.textContent = '';
    if (left.length) {
      const yes = left.filter(inGroup);
      const id = (c) => c.issue.title.split(' ')[0];
      const b = el('button', { type: 'button', 'data-group-act': 'bless', text: yes.length ? 'Bless ' + (yes.length === 1 ? 'this card: ' : 'these ' + yes.length + ': ') + yes.map(id).join(', ') : 'Nothing to bless together yet' });
      b.disabled = !!block || !yes.length;
      b.addEventListener('click', blessGroup);
      foot.append(el('div', { class: 'buttons' }, b));
      const ask = left.filter((c) => !canBless(c)), taken = left.filter((c) => canBless(c) && out.has(c.key));
      const why = [];
      if (ask.length) why.push(ask.map(id).join(', ') + (ask.length === 1 ? ' waits' : ' wait') + ' for your answer');
      if (taken.length) why.push('you took out ' + taken.map(id).join(', '));
      if (why.length) foot.append(el('p', { class: 'meta', text: 'Not with the group: ' + why.join('; ') + '.' }));
      if (block) foot.append(el('p', { class: 'msg', text: block }));
    } else {
      const next = list.length > 1 ? beside(1) : null;
      const can = cur.keys.filter((k) => answered.has(k) && p.canUndo(k));
      foot.append(el('p', { class: 'g-done', text: cur.title + ' is done.' }));
      if (next) {
        const b = el('button', { type: 'button', 'data-group-act': 'next', text: 'Next: ' + next.title + ' (' + many(next.cards.length, 'card') + ')' });
        b.addEventListener('click', () => go(next.key));
        foot.append(el('div', { class: 'buttons' }, b));
      } else foot.append(el('p', { class: 'meta', text: 'Nothing else waits for you.' }));
      if (can.length > 1) {
        const b = el('button', { type: 'button', 'data-group-act': 'undo', text: 'Undo all ' + can.length });
        b.addEventListener('click', () => undo(can));
        foot.append(el('div', { class: 'buttons' }, b));
      }
    }
    if (had) { const b = $('button', foot); if (b) b.focus({ preventScroll: true }); }
  }
  function drawProgress() {
    const now = Date.now(), log = p.log();
    const wait = p.deck().filter((i) => !answered.has(i._key));
    const t = PACE.left(log, wait.length, wait.reduce((n, i) => n + G.wordsOf(briefOf(i)), 0));
    const later = p.parked();
    $('#g-front').textContent = p.front();
    $('#g-progress').textContent = !wait.length ? PACE.today(log, now) + ' answered today' + (later ? ' · ' + later + ' for later' : '')
      : wait.length + ' wait · ' + PACE.today(log, now) + ' answered today · about ' + minutes(t.min) + (t.guess ? ' to read' : ' at your pace') + (later ? ' · ' + later + ' for later' : '');
  }

  // ---------- The answers ----------
  function leave(c, act, title) {
    const next = cur.keys.slice(cur.keys.indexOf(c.key) + 1).find((k) => open(k) && k !== c.key);
    const mine = c.e.contains(document.activeElement);
    answered.set(c.key, { act, state: 'writing', title, was: c.issue.updated_at });
    said.delete(c.key);
    update();
    // The card folds to one line. The next one takes its place on the screen, and the keyboard goes on there.
    const t = next && cards.get(next).e;
    const top = $('#g-bar').getBoundingClientRect().bottom + 8;
    if (t && t.getBoundingClientRect().top < top) window.scrollBy(0, t.getBoundingClientRect().top - top);
    if (mine) { if (t) t.focus({ preventScroll: true }); else { const b = $('button', foot); if (b) b.focus(); } }
  }
  async function write(c, act) {
    const r = await p.quick(c.key, act, noteOf(c.key), c.issue);
    // Later writes no note, so the note stays.
    if (r.undone) { render(); return; }
    if (r.ok) { if (act !== 'later') drafts.delete(c.key); if (answered.has(c.key)) answered.get(c.key).state = 'done'; }
    // A card that no longer waits leaves one line that says so; any other comes back with the reason.
    else if (r.gone) answered.set(c.key, { act: 'gone', state: 'done', title: c.issue.title });
    else { answered.delete(c.key); said.set(c.key, r.note); }
    render();
  }
  function answer(c, act) {
    if (!open(c.key) || p.canWrite()) return;
    const note = noteOf(c.key), ans = ansOf(c);
    const ask = (text) => { said.set(c.key, text); update(); };
    if (act === 'bless' && !canBless(c)) {
      const q = [...c.asks].find(([id]) => waitsFor(c).includes(id));
      ask('Bless waits for your answer to ' + waitsFor(c).join(', ') + '. Answer each, or send the card back.');
      if (q) q[1].yes.focus();
      return;
    }
    if (act === 'send-back' && !note && !Object.values(ans).includes('send-back')) { ask('Say in one sentence what to change, then Send back again.'); c.note.focus(); return; }
    if (act === 'drop' && !c.sure) { c.sure = true; update(); return; }
    p.setLog(PACE.add(p.log(), Date.now(), 1));
    leave(c, act === 'bless' && note ? 'bless-with-changes' : act, c.issue.title);
    return write(c, act);
  }
  function blessGroup() {
    const yes = cur.keys.filter(open).map((k) => cards.get(k)).filter(inGroup);
    if (!yes.length || p.canWrite()) return;
    p.setLog(PACE.add(p.log(), Date.now(), yes.length));
    for (const c of yes) { answered.set(c.key, { act: noteOf(c.key) ? 'bless-with-changes' : 'bless', state: 'writing', title: c.issue.title, was: c.issue.updated_at }); said.delete(c.key); }
    update();
    return Promise.all(yes.map((c) => write(c, 'bless')));
  }
  // Takes answers back: the card stands here again, with its note.
  async function undo(keys) {
    p.setLog(PACE.add(p.log(), Date.now(), -keys.length));
    await Promise.all(keys.map(async (k) => {
      const a = answered.get(k);
      a.state = 'undoing';
      const r = await p.undo(k);
      if (r.ok || r.undone) answered.delete(k); else { a.state = 'done'; a.note = r.note; }
    }));
    render();
  }
  async function full(c) {
    const on = c.full.hidden;
    c.full.hidden = !on;
    c.acts.full.setAttribute('aria-expanded', String(on));
    c.acts.full.textContent = on ? 'Close the full text' : 'Full text';
    if (on) { c.full.textContent = 'Reading…'; await p.full(c.key, c.full); c.acts.full.parentElement.scrollIntoView({ block: 'start' }); }
  }

  // ---------- The screen ----------
  // The group that holds a card, with the card in sight.
  function open1(k) {
    render();
    const g = list.find((x) => (x.cards || []).some((i) => i._key === k));
    if (g) go(g.key);
    if (cards.has(k)) { cards.get(k).e.scrollIntoView({ block: 'start' }); cards.get(k).e.focus({ preventScroll: true }); }
  }
  function go(key) {
    cur = null;
    answered.clear();
    render(key);
    window.scrollTo(0, 0);
    const first = $('.gc', box);
    if (first) first.focus({ preventScroll: true });
  }
  function render(key) {
    if (root.hidden) return;
    const deck = p.deck();
    const by = new Map(deck.map((i) => [i._key, i]));
    // A card in the deck after its answer was written waits again: a redo, or one no longer parked. A read from before
    // the answer says nothing.
    for (const [k, a] of answered) if (a.state === 'done' && by.has(k) && by.get(k).updated_at !== a.was) answered.delete(k);
    // The group on screen stays as it is while the person works on it; the others are made of the cards outside it.
    const pinned = cur && cur.firm && !key ? cur : null;
    const others = G.groups(deck.filter((i) => !(pinned && pinned.keys.includes(i._key))), { repos: p.repos(), waiters: p.waiters(), all: p.issues() });
    if (!pinned) {
      const g = others.find((x) => x.key === key) || others[0];
      cur = g ? { firm: p.ready(), at: others.indexOf(g), key: g.key, name: g.name, title: g.title, element: g.element, unlocks: g.unlocks, keys: g.cards.map((i) => i._key) } : null;
      list = others;
    } else {
      list = others.slice();
      list.splice(pinned.at, 0, Object.assign({}, pinned, { cards: pinned.keys.filter((k) => by.has(k) && !answered.has(k)) }));
    }
    $('#g-empty').hidden = !!cur;
    $('#g-empty').textContent = p.ready() ? 'Nothing waits for you.' : 'Reading the cards…';
    for (const x of [box, foot, head, $('#g-title'), pick.parentElement]) x.hidden = !cur;
    if (!cur) { box.textContent = ''; drawProgress(); return; }
    drawPick();
    $('#g-title').textContent = cur.title;
    head.textContent = [cur.name, cur.element, cur.unlocks ? many(cur.unlocks, 'card waits', 'cards wait') + ' on this group' : 'nothing waits on this group'].filter(Boolean).join(' · ');
    for (const k of [...cards.keys()]) if (!cur.keys.includes(k)) { cards.get(k).e.remove(); cards.delete(k); }
    cur.keys.forEach((k, at) => {
      const i = by.get(k), c = cards.get(k);
      // Answered elsewhere, or moved on: it leaves the screen.
      if (!i && !answered.has(k)) { if (c) { c.e.remove(); cards.delete(k); } return; }
      if (i && (!c || c.issue.body !== i.body || c.issue.title !== i.title || c.tab !== p.tabOf(i))) {
        const n = { key: k, issue: i, tab: p.tabOf(i), brief: briefOf(i), changed: seen.has(k) && seen.get(k) !== i.body };
        // A new text needs a new look, and text no button answers needs one too: the card is not in the group's bless
        // until the person puts it there.
        // So does a card behind the front: the person works layer by layer.
        if (n.changed || ((n.brief.loose.length || behind(i)) && !seen.has(k))) out.add(k);
        seen.set(k, i.body);
        cards.set(k, n);
        const e = draw(n);
        if (c) c.e.replaceWith(e);
      } else if (i) c.issue = i;
      const e = cards.get(k).e;
      if (box.children[at] !== e) box.insertBefore(e, box.children[at] || null);
    });
    update();
    const want = cur.keys.join();
    if (p.ready() && want !== readFor) { readFor = want; p.read(cur.keys); }
  }
  function drawPick() {
    const sig = list.map((g) => g.key + g.title + g.cards.length).join('|') + cur.key;
    if (pick.dataset.sig === sig) return;
    pick.dataset.sig = sig;
    pick.textContent = '';
    for (const g of list) pick.append(el('option', { value: g.key, text: g.title + (/[, ]/.test(g.name) ? '' : ' (' + g.name + ')') + ' · ' + many(g.cards.length, 'card') + (g.unlocks ? ' · unlocks ' + g.unlocks : '') }));
    pick.value = cur.key;
  }
  const beside = (d) => { const at = list.findIndex((g) => g.key === cur.key); return list[(at + d + list.length) % list.length]; };
  const step = (d) => { if (cur && list.length > 1) go(beside(d).key); };
  pick.addEventListener('change', () => go(pick.value));
  $('#g-prev').addEventListener('click', () => step(-1));
  $('#g-next').addEventListener('click', () => step(1));
  $('#g-keys').append(...KEYS.flatMap(([k, what]) => [el('kbd', { text: k }), ' ' + what + '  ']));

  // ---------- The keyboard ----------
  document.addEventListener('keydown', (e) => {
    if (root.hidden || !cur || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
    if (e.target.closest && e.target.closest('textarea, input:not([type="checkbox"]), select')) return;
    const left = cur.keys.filter(open);
    const on = document.activeElement && document.activeElement.closest('.gc');
    const at = on ? cur.keys.indexOf(on.dataset.key) : -1;
    const c = cards.get(on && open(on.dataset.key) ? on.dataset.key : left[0]);
    const move = (k) => { if (!k) return; const x = cards.get(k).e; x.focus({ preventScroll: true }); x.scrollIntoView({ block: 'start' }); };
    const act = {
      j: () => move(at < 0 ? left[0] : cur.keys.slice(at + 1).find(open)),
      k: () => move(cur.keys.slice(0, Math.max(0, at)).reverse().find(open)),
      y: () => { const id = c && waitsFor(c)[0]; if (id && c.asks.has(id)) say(c, id, 'bless'); },
      b: () => c && answer(c, 'bless'), s: () => c && answer(c, 'send-back'), l: () => c && answer(c, 'later'),
      n: () => c && c.note.focus(), o: () => c && full(c),
      x: () => { if (c && canBless(c)) { if (!out.delete(c.key)) out.add(c.key); update(); } },
      B: blessGroup, '[': () => step(-1), ']': () => step(1),
    }[e.key];
    if (!act) return;
    e.preventDefault();
    act();
  });

  // The head of a card for the other views.
  const intro = (k, i, tab) => gist(G.brief(i, tab), tab).concat(again(p.said(k), p.replies(k)));

  return { intro, render: () => render(), open: open1, notes: () => [...drafts].filter(([, t]) => t.trim()), keys: () => (cur ? cur.keys : []) };
}

module.exports = { groupView };
