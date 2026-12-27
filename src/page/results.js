// What became of the answers of the person (SPEC R5.l), for each tab of the browser, also for one that opens later: a list in the browser's
// database, where a tab reads what another one has just written. It alone writes the list. It draws nothing: it tells the page.
//
//   makeResults({ db, inSight, hasRecord, box, page })
//     db: askDb of store.js; inSight() -> whether the person sees this page; hasRecord(act): of entries.js
//     box: { mine, list, hear } of outbox.js
//     page: what the page does with it:
//       hides(k, id) -> whether the card is moved by this answer; unmove(k, id): then it goes back;
//       unmoveAll(keep) -> whether a card went back: each whose answer `keep(id)` does not know
//       answered(k, record): the answer to this card is written; what was read and said for it is over
//       lost(r): its title in the box "changed somewhere else"; sayAtTop(title, note)
//       noted(k) -> {ID: text}, the notes that this page has on its lines; words(k, words, note): the comment of the card on MVP takes
//       them, and they are saved before it returns; note: why they are back
//       said() -> { kind, text }, say(text): the banner; draw(), drawSoon()
//   tell(entry, result)  this tab has sent an answer, and it is over: { ok, gone, note }
//   hear() -> whether the browser could tell. What other tabs have sent
//   over(id) -> what became of an answer: a result; null: nothing yet; undefined: nobody can tell. For outbox.js
//   isOut(id) -> whether it is written
//   inFront(words, has) -> what goes before the words `has` of a comment, or '' where they stand there already
//
// A result: { id, k, title, act, text, notes, ok, gone, note, seen: whether a page in sight has said it }. An earlier page reads it too.
'use strict';
const { CHANGED } = require('./send.js');

const LIST = 'answers', MOST = 200;

// The page that has read them from the store has them already.
const inFront = (words, has) => (has.trim() === words || has.startsWith(words + ' ') ? '' : words + (has.trim() ? ' ' : ''));

function makeResults({ db, inSight, hasRecord, box, page }) {
  const results = new Map();       // id -> what this tab knows
  // The list; undefined where the browser keeps none, or does not answer.
  const read = async () => { try { return (await db('readonly', (st) => st.get(LIST))) || []; } catch (e) { return undefined; } };
  // Changed in one transaction, so no other tab comes between.
  const change = async (f) => { try { await db('readwrite', (st) => { const g = st.get(LIST); g.onsuccess = () => st.put(f(g.result || []).slice(-MOST), LIST); return g; }); } catch (e) { /* no database: this tab alone knows */ } };
  const fromOther = (r) => Object.assign({ other: true }, r);
  const isOut = (id) => (results.get(id) || {}).ok === true;

  // The words of an answer, and its notes that this page has not on the lines themselves.
  function wordsOf({ k, text, notes = {} }) {
    const had = page.noted(k);
    return [text, ...Object.keys(notes).filter((id) => (had[id] || '').trim() !== notes[id]).map((id) => id + ': ' + notes[id])].filter(Boolean).join(' ');
  }
  // An answer that is not written: its card is as it was before. It says why in its place; where this page was not given the
  // answer, at the top, and the comment of the card on MVP keeps the words.
  function comeBack(r) {
    const mine = box.mine(r.id);
    page.unmove(r.k, r.id);
    if (r.gone) page.lost(r);
    else if (!mine) {
      const words = wordsOf(r);
      if (words) page.words(r.k, words, r.note);
      page.sayAtTop(r.title, r.note + (words && r.note !== CHANGED ? ' Your words are kept in the comment of this issue on MVP.' : ''));
    }
    page.draw();
  }
  async function tell(e, r) {
    const x = { id: e.id, k: e.k, title: e.title, act: e.act, text: e.text || '', notes: e.notes || {}, ok: !!r.ok, gone: !!r.gone, note: r.note || '', seen: !!r.ok || inSight() };
    results.set(x.id, x);
    if (!x.ok) comeBack(x);
    else {
      // What the top of the page said of an earlier try is over.
      const top = page.said();
      if (top.kind === 'error' && top.text.startsWith(e.title + ': ')) page.say('');
    }
    await change((l) => l.concat(x));
  }
  async function hear() {
    const all = await read(), said = [];
    for (const r of all || []) {
      if (results.has(r.id)) continue;
      results.set(r.id, r);
      const mine = box.mine(r.id), hidden = page.hides(r.k, r.id);
      if (r.ok && mine) page.answered(r.k, hasRecord(r.act));
      if (!r.ok && (mine || hidden || !r.seen)) { comeBack(r); if (!r.seen) said.push(r.id); }
      box.hear(r.id, fromOther(r));
    }
    if (said.length && inSight()) await change((l) => l.map((r) => (said.includes(r.id) ? Object.assign(r, { seen: true }) : r)));
    // A card is moved only while its answer waits in the outbox, or stands here as written.
    const waits = new Set(box.list().map((e) => e.id));
    if (page.unmoveAll((id) => waits.has(id) || isOut(id))) page.drawSoon();
    return !!all;
  }
  async function over(id) {
    const told = await hear(), r = results.get(id);
    return r ? fromOther(r) : told ? null : undefined;
  }
  return { tell, hear, over, isOut };
}

module.exports = { makeResults, inFront };
