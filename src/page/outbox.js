// The person's answers on their way to GitHub (SPEC R5.l). An answer waits here for a moment, so an undo in that moment
// leaves no trace; with no network, or with a token that has run out, it stays until it can go out, also over a restart
// of the page. The answers go one after the other, in their order. Pure: the clock, the storage and the sending come in.
//
//   makeOutbox({ read, write, hold, now, later, send, changed })
//     read() -> [entries], write(entries): the storage; hold: the moment in ms; later(f, ms): a timer
//     send(entry) -> { ok: true } | { wait: true }: nothing can go out now | { later: true }: this one is not over, and holds
//     back no other | anything else: the answer is over, and add's promise gives it
//   add(entry) -> a promise of what became of it; an entry is plain data with `k`, the card's key
//   note(entry, more): keeps more data with an entry on its way; one with `tried` is not taken back any more
'use strict';

function makeOutbox(o) {
  const waiting = new Map();       // id -> the function that settles add's promise
  let going = null, busy = null, timer = 0;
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
    wake(o.hold);
    o.changed();
    return p;
  }
  function wake(ms) { const n = ++timer; o.later(() => { if (n === timer) pump(); }, Math.max(0, ms)); }
  // Sends what is due; with `all`, also what is still in its moment.
  function pump(all) {
    if (!going) going = run(all).finally(() => { going = null; busy = null; });
    return going;
  }
  async function run(all) {
    const kept = new Set();
    for (;;) {
      const e = o.read().find((x) => !kept.has(x.id));
      if (!e) return;
      const wait = e.at + (e.act === 'unpark' ? 0 : o.hold) - o.now();
      if (!all && wait > 0) { wake(wait); return; }
      busy = e.id;
      const r = await o.send(e);
      busy = null;
      if (r.wait) return;
      if (r.later) kept.add(e.id); else remove(e.id, r);
    }
  }
  function note(e, more) {
    Object.assign(e, more);
    o.write(o.read().map((x) => (x.id === e.id ? Object.assign({}, x, more) : x)));
  }
  const find = (k) => o.read().filter((e) => e.k === k).pop() || null;
  // Takes an answer back before it went out; false when it is out, or on its way.
  function cancel(k) {
    const e = find(k);
    if (!e || e.id === busy || e.tried) return false;
    remove(e.id, { undone: true });
    return true;
  }
  return { add, pump, note, find, cancel, list: () => o.read() };
}

module.exports = { makeOutbox };
