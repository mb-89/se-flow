// The person's answers on their way to GitHub (SPEC R5.l). An answer goes out at once; with no network, or with a token that
// has run out, it stays until it can go out, also over a restart of the page. The answers go one after the other, in their
// order. Pure: the clock, the storage and the sending come in.
//
//   makeOutbox({ read, write, now, send, changed, alone })
//     read() -> [entries], write(entries): the storage
//     send(entry) -> { ok: true } | { wait: true }: nothing can go out now | { later: true }: this one is not over, and holds
//     back no other | anything else: the answer is over, and add's promise gives it
//     alone(f) -> what f answers: runs f while no other page that shares the storage runs its own. Each answer goes out that
//     way, so two tabs never send the same one
//   add(entry) -> a promise of what became of it; an entry is plain data with `k`, the card's key
//   note(entry, more): keeps more data with an entry on its way
'use strict';

function makeOutbox(o) {
  const alone = o.alone || ((f) => f());
  const waiting = new Map();       // id -> the function that settles add's promise
  let going = null;
  const remove = (id, r) => {
    o.write(o.read().filter((e) => e.id !== id));
    const f = waiting.get(id);
    waiting.delete(id);
    if (f) f(r);
    o.changed();
  };
  function add(entry) {
    const e = Object.assign({ id: entry.k + '|' + o.now() + '|' + Math.random().toString(36).slice(2, 7), at: o.now() }, entry);
    o.write(o.read().concat(e));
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
    const kept = new Set();
    const first = () => o.read().find((x) => !kept.has(x.id));
    try {
      while (first()) {
        const on = await alone(async () => {
          const e = first();       // another page may have sent it while this one waited
          const r = e ? await o.send(e) : {};
          if (r.later) kept.add(e.id); else if (e && !r.wait) remove(e.id, r);
          return !r.wait;
        });
        if (!on) return;
      }
    } finally { going = null; }
  }
  function note(e, more) {
    Object.assign(e, more);
    o.write(o.read().map((x) => (x.id === e.id ? Object.assign({}, x, more) : x)));
  }
  const find = (k) => o.read().filter((e) => e.k === k).pop() || null;
  return { add, pump, note, find, list: () => o.read() };
}

module.exports = { makeOutbox };
