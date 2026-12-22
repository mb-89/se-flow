// Whether the Claude API takes work now (the person, 21 Dec), from the cards themselves: no state is kept in the
// repository. A runner or a sweep that found the API closed (no credits, the spend limit, billing) released its card
// with flow.json's words github.api_closed. A sign-in the API refuses and a setup of the agent that fails close it too:
// each run of the project would end on them. A later comment of the runner that says an agent ran (handed in,
// escalated, stopped) opens it again. propose sends no card to the API while it is closed and, after api_retry_min,
// one as a probe; the integrator tells the person once when it closes and once when it opens; the page shows a notice.
// Shared: runs in node and in the browser.
const def = require('./definition.js');
const { trusted } = require('./card.js');

// How each comment of the runner starts; readers (propose, the integrator, the page) go by these words.
const WORDS = {
  claimed: 'Claimed by the runner',
  handedIn: 'Handed in by the runner',
  // flow.json's stop words: the first is the runner's; pull reads them all (card A2).
  stopped: def.github.stopped[0],
  released: 'Released by the runner',
  escalated: 'Escalated by the runner',
  // An API that takes no work now.
  apiClosed: def.github.api_closed,
};
const RAN = [WORDS.handedIn, WORDS.escalated, ...def.github.stopped];

// The kind of a release, machine-readable, at the end of the release comment: one HTML comment the page and the
// tools read (kindOf). API_CLOSED is the kind of an API that takes no work now.
const API_CLOSED = 'api-closed';
const MARK = 'flow:release';
const mark = (kind) => `<!-- ${MARK} ${JSON.stringify({ kind })} --` + '>';
function kindOf(body) {
  const m = new RegExp(`<!-- ${MARK} (\\{.*?\\}) --` + '>').exec(body || '');
  try { return m ? JSON.parse(m[1]).kind || '' : ''; } catch (e) { return ''; }
}

// Whether a comment says that the API takes no work, whatever the card.
const CLOSES = [API_CLOSED, 'sign-in', 'setup'];
const closes = (body) => CLOSES.includes(kindOf(body)) || String(body || '').startsWith(WORDS.apiClosed);

const when = (c) => Date.parse(c.created_at || '') || 0;

// { open, since, why, probe } over the cards whose comments are read. `since`: when it closed, or last opened (ISO
// time, or null when no runner said anything). `probe`: closed for at least api_retry_min, so one card may try.
function state(cards, { now = Date.now(), retryMin = 60 } = {}) {
  let closed = null;
  let opened = null;
  for (const c of cards) {
    for (const m of c.comments || []) {
      if (!trusted(m)) continue;
      const body = m.body || '';
      if (closes(body) && (!closed || when(m) > when(closed))) closed = m;
      else if (RAN.some((w) => body.startsWith(w)) && (!opened || when(m) > when(opened))) opened = m;
    }
  }
  if (closed && (!opened || when(opened) < when(closed))) {
    const why = (/^[^:]*:\s*([^\n]*?)\.(\s|$)/.exec(closed.body) || [])[1] || 'the API takes no work now';
    return { open: false, since: closed.created_at || null, why, probe: now - when(closed) >= retryMin * 60000 };
  }
  return { open: true, since: opened ? opened.created_at || null : null, why: '', probe: false };
}

module.exports = { state, WORDS, API_CLOSED, mark, kindOf, closes };
