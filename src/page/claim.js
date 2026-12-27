// Which tab of the browser sends the answers of the person now (SPEC R5.l). One tab at a time: it holds a lock, and it writes a claim into
// the browser's database: { tab, at: its last sign of life }. While it works it gives a sign, so a slow tab keeps its claim. A tab that is
// closed loses its lock at once. One that the phone has stopped keeps the lock, but gives no sign: after `most` ms another tab takes the
// claim, and the lock with it. With no locks, as for a page from the disk, the claim alone counts, also for a tab that is closed.
// Without a database nobody can tell: then the read before each write still holds, and nobody waits longer than `most`.
//
//   makeClaim({ db, lock, most })
//     db: askDb of store.js; lock({ signal, steal }, f): navigator.locks.request for this one lock, or null where the browser has none
//     most: 90 seconds, where no test says less
//   alone(f) -> what f answers: runs f while no other tab runs its own. For outbox.js
//   lost()   -> whether another tab may have taken over: then this one writes nothing more, and leaves the answer to it
'use strict';

const CLAIM = 'sending';
// A browser lets the clock of a tab out of sight run once a minute only, and a call to GitHub ends after 20 seconds.
const MOST = 90000;

function makeClaim({ db, lock: ask, most = MOST }) {
  const TAB = Math.random().toString(36).slice(2), beatMs = most / 6;
  // Gives this tab the claim, or a new sign of it, where may(the claim that stands) says so: in one transaction, so no other tab
  // comes between. Whether it did; undefined where the browser has no database, or one that does not answer: a claim that comes late is none.
  async function claim(may) {
    let got = false;
    try { await db('readwrite', (st, late) => { const g = st.get(CLAIM); g.onsuccess = () => { got = !late() && may(g.result); if (got) st.put({ tab: TAB, at: Date.now() }, CLAIM); }; return g; }); return got; } catch (e) { return undefined; }
  }
  const isMine = (c) => !!c && c.tab === TAB;
  // Where the database was silent when this tab began, no claim at all does not say that another one has it: it takes the claim now.
  let claimed = false;
  const lost = async () => { const got = await claim((c) => isMine(c) || (!c && !claimed)); claimed = claimed || !!got; return got === false; };
  async function giveBack() {
    try { await db('readwrite', (st, late) => { const g = st.get(CLAIM); g.onsuccess = () => { if (!late() && isMine(g.result)) st.delete(CLAIM); }; return g; }); } catch (e) { /* no database, no claim */ }
  }
  async function alone(f) {
    let work = null, waits = true;
    const from = Date.now(), old = (at) => Math.abs(Date.now() - at) >= most;
    async function works() {
      claimed = !!(await claim(() => true));
      const beat = setInterval(() => claim(isMine), beatMs);
      try { return await f(); } finally { clearInterval(beat); await giveBack(); }
    }
    const begin = () => { waits = false; work = works(); return work; };
    // Waits until the claim is free; true: this tab has it. `locked`: another tab holds the lock, so no claim at all is no sign either.
    async function free(locked) {
      while (waits) {
        const got = await claim((c) => waits && (isMine(c) || (c ? old(c.at) : !locked || old(from))));
        if (got || (got === undefined && (!locked || old(from)))) return waits;
        await new Promise((ok) => setTimeout(ok, Math.min(1000, beatMs)));
      }
      return false;
    }
    // A lock that another tab takes away ends the wait for it, and not the work.
    const lock = (how) => ask(how, begin).catch((e) => { if (work) return work; throw e; });
    if (ask) {
      const c = new AbortController();
      try {
        const mine = lock({ signal: c.signal });
        free(true).then((got) => { if (got) c.abort(); });
        return await mine;
      } catch (e) {
        if (work) throw e;
        if (c.signal.aborted) try { return await lock({ steal: true }); } catch (x) { if (work) throw x; return begin(); }
        // The browser has locks, and refuses them here.
      }
    }
    await free(false);
    return begin();
  }
  return { alone, lost };
}

module.exports = { makeClaim, CLAIM, MOST };
