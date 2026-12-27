// One answer of the person goes to GitHub (SPEC R5.l). Right before it writes, it reads the card: with another state or text than the
// answer was given on, nothing is written, and no label is ever put back. The record goes first, then the labels, one by one, and before
// each write the entry says what is on its way: so the next try, of any page, knows where to go on.
//
//   makeSend({ gh, repoPath, nextLink, rateLimited, paused, note, entries, page })
//     gh(path, options), repoPath(repo), nextLink(link), rateLimited(error): how the page asks GitHub; an error has a status, -1: no network
//     paused() -> whether GitHub has asked the page to wait; note(entry, more): of outbox.js; entries: planOf, waitState, hasRecord of entries.js
//     page: what the page does with it:
//       moved(k, repo, issue): the card is another one than the answer was given on; answered(k, record): its answer is written
//       mayWrite(repo, yes): what a write told of the token; failed(error): GitHub refused, or was not there
//       say(text, kind): the banner; save(): the saved copy; drawSoon()
//   -> send(entry) -> { ok: true } | { wait: true } | { later: true } for outbox.js, or the answer is not written:
//      { ok: false, note: why, gone: the card waits no more, fresh: { etag, issue, repo } as read }
'use strict';
const ACTS = require('../acts.js');
const FORWARD = require('../forward.js');
const TRAVEL = require('../travel.js');
const sha256 = require('../sha256.js');
const { setsOf } = require('../card.js');
const { canon, STATES } = require('./page-checks.js');

// An answer that is thrown away: one sentence.
const CHANGED = 'This issue changed somewhere else, your answer was not sent. Reload.';

function makeSend({ gh, repoPath, nextLink, rateLimited, paused, note, entries, page }) {
  const { planOf, waitState, hasRecord } = entries;
  // Whether a comment with these words stands on the card since `seen`, GitHub's own time of the last change before the first
  // try: an earlier yes with the same words is another one.
  async function isWritten(path, seen, words) {
    for (let p = path + '/comments?per_page=100&since=' + encodeURIComponent(seen); p;) {
      const r = await gh(p, { short: true });
      if (r.data.some((c) => c.created_at > seen && String(c.body).trim() === words.trim())) return true;
      p = nextLink(r.link);
    }
    return false;
  }
  // Whether the label by which the card waits was set once more since the person answered. An answer that an earlier page kept has
  // no such time: the time before its first try stands for it. With none at all it counts as asked again where the label was
  // set more than once, and the person answers once more.
  async function askedAgain(path, e) {
    let events = [];
    for (let p = path + '/events?per_page=100'; p;) { const r = await gh(p, { short: true }); events = events.concat(r.data); p = nextLink(r.link); }
    const sets = setsOf(events, waitState(e)), at = e.given || e.seen;
    return at ? sets.some((x) => x > at) : !e.sent && sets.length > 1;
  }
  return async function send(e) {
    const p = planOf(e), k = e.k, path = repoPath(e.repo) + '/issues/' + e.number;
    // Unpark takes a mark off, whatever the text says by now.
    const anyText = !!p.opts.off;
    // It stays, and its card says so.
    const stays = (r) => { if (!e.held) { note(e, { held: true }); page.drawSoon(); } return r; };
    const back = (why, more) => Object.assign({ ok: false, note: why }, more);
    const done = () => { page.answered(k, hasRecord(e.act)); page.save(); return { ok: true }; };
    if (paused()) return stays({ wait: true });
    try {
      const read = await gh(path, { media: 'application/vnd.github.full+json', short: true });
      const now = read.data, nameOf = (l) => canon([l.name])[0];
      // GitHub may have taken the record, and then the card has one comment more.
      if (e.words && !e.sent && now.comments > e.had && await isWritten(path, e.seen, e.words)) note(e, { sent: true });
      const st = now.labels.map(nameOf).filter((l) => STATES.includes(l)), to = p.ov.add.find((l) => STATES.includes(l));
      const here = now.state === 'open' && st.includes(p.from) && st.every((l) => l === p.from || (e.sent && l === to));
      // Where the card was put back to the person since, with the same text, that is another question. Only a card that has changed is asked.
      const over = here && !anyText && now.updated_at !== e.given && await askedAgain(path, e);
      if (!here || over || (!anyText && sha256(now.body) !== e.sha)) {
        page.moved(k, e.repo, now);
        if (e.sent) return done();
        return back(here ? CHANGED : '', { gone: !here, fresh: { etag: read.etag, issue: now, repo: e.repo } });
      }
      const issue = Object.assign({}, now, { labels: now.labels.filter((l) => nameOf(l) !== to) });
      const ask = async (method, at, body) => (await gh(at.startsWith('/') ? at : repoPath(e.repo) + '/' + at, { method, body, short: true })).data;
      const card = ACTS.cardOf(issue), fix = p.act === 'bless' ? FORWARD.split(p.opts.text) : { lines: [] };
      if (fix.lines.length) Object.assign(p.opts, { text: fix.text, forwards: fix.lines });
      if (p.act === 'send back' && card.state === 'wait-output' && !e.sent) p.opts.waiting = await TRAVEL.waiting(ask, card);
      const steps = ACTS.steps(card, p.act, Object.assign({ role: 'person' }, p.opts)).steps;
      // The fixes for later issues go first: a refusal stops the bless with nothing written.
      if (fix.lines.length && !e.sent) await FORWARD.forward(ask, card, fix.lines);
      for (const s of steps) {
        const record = s.path.endsWith('/comments');
        if (record && e.sent) continue;
        note(e, record ? { had: now.comments, seen: now.updated_at, words: s.body.body } : { sent: true });
        await ACTS.perform([s], ask);
      }
      page.mayWrite(e.repo, true);
      return done();
    } catch (x) {
      if (x.status === 403 && !rateLimited(x)) page.mayWrite(e.repo, false);
      // No network, a token that has run out, or a wait that GitHub asks for: the answer stays, and goes out later.
      if (x.status === -1 || x.status === 401 || rateLimited(x)) { page.failed(x); return stays({ wait: true }); }
      if (e.sent && hasRecord(e.act)) {
        page.say(e.title + ': your answer is written, but the label change failed: ' + x.message + '. The page tries again.', 'error');
        return stays({ later: true });
      }
      // A fault of GitHub: the next try looks first whether the record stands already.
      if (x.status >= 500) {
        note(e, { late: true });
        page.say(e.title + ': GitHub answered ' + x.status + ', so your answer is kept, and goes out by itself.', 'late');
        return stays({ later: true });
      }
      page.failed(x);
      return back('Not written: ' + x.message + '.');
    }
  };
}

module.exports = { makeSend, CHANGED };
