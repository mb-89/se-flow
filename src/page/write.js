// The page's writes (SE cockpit D9): one function, write(plan). The comment is the record; the labels follow. Card
// A3's src/acts.js (what to write for an act) makes the plans when it lands; this function carries them out.
//
// plan: { rp: '/repos/owner/name', n: issue number, comment: text or null, remove: [labels], add: [labels],
//         retry: true }
// With retry, a label change that fails stays queued and retry() runs it again at the next poll; the comment is never
// written twice. A failure after the comment throws an Error with recordWritten: true.
'use strict';

function makeWriter(gh) {
  const pending = [];
  async function labels(x) {
    while (x.remove.length) {
      try { await gh(x.rp + '/issues/' + x.n + '/labels/' + encodeURIComponent(x.remove[0]), { method: 'DELETE' }); }
      catch (e) { if (e.status !== 404) throw e; }
      x.remove.shift();
    }
    if (x.add.length) { await gh(x.rp + '/issues/' + x.n + '/labels', { method: 'POST', body: { labels: x.add } }); x.add = []; }
  }
  async function retry() {
    while (pending.length) {
      await labels(pending[0]);
      pending.shift();
    }
  }
  async function write(plan) {
    const x = { rp: plan.rp, n: plan.n, remove: (plan.remove || []).slice(), add: (plan.add || []).slice() };
    if (plan.comment != null) await gh(plan.rp + '/issues/' + plan.n + '/comments', { method: 'POST', body: { body: plan.comment } });
    try {
      if (plan.retry === false) await labels(x);
      else { pending.push(x); await retry(); }
    } catch (e) {
      if (plan.comment != null) e.recordWritten = true;
      throw e;
    }
  }
  return { write, retry, pending };
}

module.exports = { makeWriter };
