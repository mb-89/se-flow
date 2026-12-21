// The page's own store (SE cockpit CP1.17): one IndexedDB database with one object store, "state". The page keeps its
// last read there, each card whole, so a start draws at once and asks GitHub only with ETags (SPEC R5.d).
'use strict';

function open(name) {
  function db() {
    return new Promise((ok, fail) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('state');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => fail(r.error);
    });
  }
  // One transaction: act(store) gives a request; its result is the answer.
  async function stateDo(mode, act) {
    const d = await db();
    try {
      return await new Promise((ok, fail) => {
        const t = d.transaction('state', mode);
        const r = act(t.objectStore('state'));
        t.oncomplete = () => ok(r && r.result);
        t.onerror = t.onabort = () => fail(t.error);
      });
    } finally { d.close(); }
  }
  return { stateDo };
}

module.exports = { open };
