// The answers of the person on their way (SPEC R5.l): what the page has of them. It puts the parts together: the order and the one try at a
// time (outbox.js), what an entry is and how the browser keeps it (entries.js), one answer to GitHub (send.js), which tab sends now (claim.js), and
// what became of each, for every tab (results.js). It draws nothing.
//
//   makeSending({ acts, load, store, db, lock, claimMs, now, pausedUntil, me, gh, repoPath, nextLink, rateLimited, inSight, page })
//     load, store: of entries.js; db, inSight: of results.js; gh, repoPath, nextLink, rateLimited: of send.js
//     lock, claimMs: `lock` and `most` of claim.js; me: of send.js; now(), pausedUntil(): times in ms
//     page: the ports of send.js and results.js, and move(entry): its card goes to its new state at once; changed(): the list is another one
//   add(given, title) -> a promise of what became of it: an answer of the person, from answer.js
//   pump()            the time for a try; hear(): what other tabs have sent
//   list(), find(k)   the entries; held() -> the cards whose answer did not go out at the first try; isOut(id): it is written
//   kept(quiet)       -> what the top of the page says of the answers that wait, or ''. quiet: GitHub cannot be asked now
//   planOf, hasRecord: of entries.js
'use strict';
const { makeOutbox } = require('./outbox.js');
const { makeEntries } = require('./entries.js');
const { makeSend } = require('./send.js');
const { makeClaim } = require('./claim.js');
const { makeResults } = require('./results.js');

const KEPT = 'Your answer is kept, and goes out by itself.';

function makeSending({ acts, load, store, db, lock, claimMs, now, pausedUntil, me, gh, repoPath, nextLink, rateLimited, inSight, page }) {
  const entries = makeEntries({ acts, load, store });
  const { planOf, hasRecord } = entries;
  const { alone, lost } = makeClaim({ db, lock, most: claimMs });
  const send = makeSend({ lost, me, gh, repoPath, nextLink, rateLimited, paused: () => now() < pausedUntil(), note: (e, more) => outbox.note(e, more), entries, page });
  const results = makeResults({ db, inSight, hasRecord, page, box: { mine: (id) => outbox.mine(id), list: () => outbox.list(), hear: (id, r) => outbox.hear(id, r) } });
  // An answer that met a fault of GitHub: the top of the page says so until it is over.
  function overLate(e) { if (page.said().kind === 'late' && !outbox.list().some((x) => x.late && x.id !== e.id)) page.say(''); }
  const outbox = makeOutbox({
    read: entries.read, write: entries.write, now, alone, changed: () => page.changed(), over: results.over, ended: results.tell,
    send: async (e) => { const r = await send(e); if (!r.wait && !r.later) overLate(e); return r; },
  });
  function add(given, title) {
    const e = entries.make(given, title, now());
    page.move(e);
    page.drawSoon();
    return outbox.add(e);
  }
  // Where the browser cannot keep them, always; else while GitHub cannot be asked.
  function kept(quiet) {
    const n = quiet ? outbox.list().length : 0, loose = outbox.unkept();
    if (loose) return 'This browser has no room to keep your ' + (loose === 1 ? 'answer' : 'answers') + ': leave the page open until ' + (loose === 1 ? 'it is' : 'they are') + ' sent.';
    return !n ? '' : n === 1 ? KEPT : 'Your ' + n + ' answers are kept, and go out by themselves.';
  }
  return {
    add, kept, planOf, hasRecord, pump: outbox.pump, list: outbox.list, find: outbox.find, hear: results.hear, isOut: results.isOut,
    held: () => new Set(outbox.list().filter((e) => e.held).map((e) => e.k)),
  };
}

module.exports = { makeSending, KEPT };
