// What the tests of the outbox share: a browser that keeps things, for one or more tabs, without a browser.
'use strict';

// The storage and the database of one browser. room: how many characters the storage has; blocked, noDb: it keeps nothing there.
function browser({ room = Infinity } = {}) {
  const b = { room, blocked: false, noDb: false, kept: new Map(), data: new Map() };
  b.load = (k) => (b.kept.has(k) && !b.blocked ? b.kept.get(k) : null);
  b.store = (k, text) => { if (b.blocked || (text.length > b.room && text.length > (b.kept.get(k) || '').length)) return false; b.kept.set(k, text); return true; };
  // As stateDo of src/page/store.js: one transaction at a time, and each answer comes later.
  let last = Promise.resolve();
  b.db = (mode, act) => {
    const p = last.then(async () => {
      if (b.noDb) throw new Error('no database');
      const asks = [], copy = (x) => (x === undefined ? x : structuredClone(x));
      const r = act({ get: (k) => { const g = {}; asks.push(() => { g.result = copy(b.data.get(k)); if (g.onsuccess) g.onsuccess(); }); return g; }, put: (v, k) => { if (mode !== 'readwrite') throw new Error('read only'); b.data.set(k, copy(v)); } });
      for (const f of asks) { await null; f(); }
      return r && r.result;
    });
    last = p.catch(() => {});
    return p;
  };
  // One tab at a time, as navigator.locks; with a stopped tab the wait ends by the signal.
  let held = Promise.resolve();
  b.lock = (name, { signal }, f) => {
    const before = held;
    let open;
    held = new Promise((ok) => { open = ok; });
    return new Promise((ok, no) => {
      let on = false;
      signal.addEventListener('abort', () => { if (!on) { before.then(open); no(signal.reason); } });
      before.then(() => { if (signal.aborted) return; on = true; Promise.resolve().then(f).then(ok, no).finally(open); });
    });
  };
  return b;
}

// Writes down each call of the page's ports, in order. answers: what a port gives back.
function ports(names, answers = {}) {
  const log = [];
  return { log, page: Object.fromEntries(names.map((n) => [n, (...x) => { log.push([n, ...x]); return answers[n] ? answers[n](...x) : undefined; }])) };
}

module.exports = { browser, ports };
