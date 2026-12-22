// The blockers that a card's text names, in `blocked_by` of its front matter. The links that GitHub keeps decide what a card
// waits for (SPEC R3.e), never the text: so `new` makes a link of each name (src/acts.js), and a name with no link is said
// (`check --issue`, `round`). Shared: runs in node and in the browser.
'use strict';
const B = require('./body.js');
const R = require('./ref.js');

const NONE = /^(none|n\/a|[-–])$/i;
// { refs, loose }: the issues it names, each once, as refs; and the words that name none.
function named(body, home) {
  const v = B.front(body).fields.blocked_by;
  const out = { refs: [], loose: [] };
  for (const x of [].concat(v == null ? [] : v).flatMap((y) => String(y).split(/[\s,]+/)).filter((y) => y && !NONE.test(y))) {
    try { out.refs.push(R.ref(x, home)); } catch (e) { out.loose.push(x); }
  }
  return { refs: [...new Set(out.refs)], loose: [...new Set(out.loose)] };
}

// The blockers of a card's text that hold it by no link: what `linked` (refs) lacks and `isOpen(ref)` says is open.
async function unlinked(card, linked, isOpen) {
  const { refs, loose } = named(card.body, card.repo);
  const out = [];
  for (const r of refs) if (!linked.includes(r) && await isOpen(r)) out.push(r);
  return [...out.map((r) => R.short(r, card.repo)), ...loose.map((x) => `"${x}"`)];
}

const LINK = 'on the page of the issue on GitHub, add each under Relationships as "blocked by"';

module.exports = { named, unlinked, LINK };
