// The page's own store (SE cockpit CP1.17): one IndexedDB database with one object store, "state". The page keeps its
// last read there, each card whole, so a start draws at once and asks GitHub only with ETags (SPEC R5.d).
//
//   open(name, most) -> { stateDo, askDb }
//     stateDo(mode, act)     one transaction: act(store) gives a request, and its result is the answer
//     askDb(mode, act, ms)   the same for whatever an answer, a poll or the start of the page waits for: it ends after ms, else after `most`,
//                            and counts as refused. act(store, late): late() says that nobody waits any more
'use strict';

// A healthy database answers in some ms.
const MOST = 3000;

function open(name, most = MOST) {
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
  // A browser may leave a question to its database without an answer for good, as Safari has done after a page came back from the
  // background. While it is silent each question is still asked, but nobody waits for it; one that is answered in time ends the silence.
  let silent = false;
  async function askDb(mode, act, ms = most) {
    let from = Date.now(), late = silent, t;
    const asked = stateDo(mode, (st) => act(st, () => late)), heard = () => { silent = late && Date.now() - from >= ms; };
    asked.then(heard, heard);
    const end = new Promise((ok, no) => {
      const stop = () => {
        // The browser had stopped the tab, and not the database: it has its time from now on.
        if (!late && Date.now() - from > 2 * ms) { from = Date.now(); t = setTimeout(stop, ms); return; }
        late = silent = true;
        no(new Error('the database of the browser does not answer'));
      };
      if (late) stop(); else t = setTimeout(stop, ms);
    });
    try { return await Promise.race([asked, end]); } finally { clearTimeout(t); }
  }
  return { stateDo, askDb };
}

module.exports = { open, MOST };
