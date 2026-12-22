// The person's answers on their way to GitHub (SPEC R5.l). An answer goes out at once; with no network, or with a token that
// has run out, it stays until it can go out, also over a restart of the page. The answers go one after the other, in their
// order. The tabs of a browser share the storage, and each keeps the answers it was given in its memory too, until it knows
// what became of them: a storage that is full, or that another tab wrote at the same moment, loses none. Pure: the clock, the
// storage and the sending come in.
//
//   makeOutbox({ read, write, now, send, changed, alone, over, ended })
//     read() -> [entries], write(entries): the storage; write answers false where it could not keep all
//     send(entry) -> { ok: true } | { wait: true }: nothing can go out now | { later: true }: this one is not over, and holds
//     back no other | anything else: the answer is over, and add's promise gives it
//     alone(f) -> what f answers: runs f while no other page that shares the storage runs its own. Each answer goes out that
//     way, so two tabs never send the same one
//     over(id) -> what became of an answer, from any page; null: nothing yet; undefined: nobody can tell
//     ended(entry, result): tells the other pages, before the entry leaves the storage
//   add(entry) -> a promise of what became of it; an entry is plain data with `k`, the card's key
//   note(entry, more): keeps more data with an entry on its way
//   hear(id, result): another page says what became of an answer
//   mine(id): whether this page was given the answer; unkept(): how many answers only its memory holds
'use strict';

function makeOutbox(o) {
  const alone = o.alone || ((f) => f()), over = o.over || (() => undefined), ended = o.ended || (() => {});
  const waiting = new Map();       // id -> the function that settles add's promise
  const own = new Map();           // id -> the entry of this page that is not over
  const stood = new Set();         // the ids that the storage has held
  let going = null, full = false;
  function list() {
    const kept = o.read(), ids = new Set(kept.map((e) => e.id));
    for (const id of ids) if (own.has(id)) stood.add(id);
    return kept.map((e) => Object.assign({}, own.get(e.id), e)).concat([...own.values()].filter((e) => !ids.has(e.id)));
  }
  const write = (l) => { full = o.write(l) === false; if (!full) for (const e of l) stood.add(e.id); };
  function remove(id, r) {
    own.delete(id);
    write(list().filter((e) => e.id !== id));
    const f = waiting.get(id);
    waiting.delete(id);
    if (f) f(r);
    o.changed();
  }
  function add(entry) {
    const e = Object.assign({ id: entry.k + '|' + o.now() + '|' + Math.random().toString(36).slice(2, 7), at: o.now() }, entry);
    own.set(e.id, e);
    write(list());
    const p = new Promise((ok) => waiting.set(e.id, ok));
    o.changed();
    pump();
    return p;
  }
  function pump() {
    if (!going) going = Promise.resolve().then(run);
    return going;
  }
  async function run() {
    const later = new Set();
    // First one that has left the storage: the next write would put it back before anybody asked what became of it.
    const first = () => { const ids = new Set(o.read().map((e) => e.id)), all = list().filter((x) => !later.has(x.id)); return all.find((x) => !ids.has(x.id) && stood.has(x.id)) || all[0]; };
    try {
      while (first()) {
        const on = await alone(async () => {
          const e = first();       // another page may have sent it while this one waited
          if (!e) return true;
          const known = await over(e.id);
          if (known) { remove(e.id, known); return true; }
          // Nobody can tell, and it has left the storage: another page has sent it.
          if (known === undefined && stood.has(e.id) && !o.read().some((x) => x.id === e.id)) { remove(e.id, { ok: true }); return true; }
          const r = await o.send(e);
          if (r.later) later.add(e.id); else if (!r.wait) { await ended(e, r); remove(e.id, r); }
          return !r.wait;
        });
        if (!on) return;
      }
    } finally { going = null; }
  }
  function note(e, more) {
    Object.assign(e, more);
    write(list().map((x) => (x.id === e.id ? Object.assign({}, x, more) : x)));
    if (full || own.has(e.id)) own.set(e.id, e);
  }
  const find = (k) => list().filter((e) => e.k === k).pop() || null;
  return {
    add, pump, note, find, list,
    hear: (id, r) => { if (own.has(id) || o.read().some((e) => e.id === id)) remove(id, r); },
    mine: (id) => waiting.has(id),
    unkept: () => { if (!full) return 0; const ids = new Set(o.read().map((e) => e.id)); return [...own.keys()].filter((id) => !ids.has(id)).length; },
  };
}

module.exports = { makeOutbox };
