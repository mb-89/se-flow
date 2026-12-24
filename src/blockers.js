// The blockers that a card's text names, in `blocked_by` of its front matter. The links that GitHub keeps decide what a card
// waits for (SPEC R3.e), never the text: so `new` makes a link of each name (src/acts.js), and a name with no link is said
// (`check --issue`, `round`). Shared: runs in node and in the browser.
'use strict';
const answers = require('./answers.js');
const B = require('./body.js');
const R = require('./ref.js');

const NONE = /^(none|n\/a|[-–])$/i;
// An id of a card, like ER1.4 or UL6.1b.
const ID = /^[A-Z][A-Z0-9]*\d(?:[.-][A-Za-z0-9]+)*$/;
// { refs, ids, loose }: the issues it names, each once, as refs; the ids of cards; and each other text, whole: a sentence is no
// list of blockers. A list has its commas, or its spaces where it holds nothing but refs and ids.
function named(body, home) {
  const v = B.front(body).fields.blocked_by;
  const out = { refs: [], ids: [], loose: [] };
  const isRef = (x) => { try { return R.ref(x, home); } catch (e) { return ''; } };
  for (const part of [].concat(v == null ? [] : v).flatMap((y) => String(y).split(',')).map((y) => y.trim()).filter((y) => y && !NONE.test(y))) {
    const words = part.split(/\s+/);
    const known = words.filter((w) => isRef(w) && (/#/.test(w) || words.length === 1));
    out.refs.push(...known.map(isRef));
    if (known.length === words.length) continue;
    if (words.every((w) => known.includes(w) || ID.test(w))) out.ids.push(...words.filter((w) => !known.includes(w)));
    else out.loose.push(part);
  }
  for (const k of Object.keys(out)) out[k] = [...new Set(out[k])];
  return out;
}

// The blockers of a card's text that hold it by no link: { open: what `linked` (refs) lacks and `isOpen(ref)` says is open,
// loose: the texts that name no issue }. `idOf(id)`: the ref of the open card with that id, or nothing.
async function unlinked(card, linked, isOpen, idOf = () => null) {
  const { refs, ids, loose } = named(card.body, card.repo);
  // A link that two agents took away is not missing.
  const gone = unlinks(card.comments).filter((x) => x.done).map((x) => R.make(card.repo, x.from));
  const open = [];
  for (const r of [...new Set([...refs, ...ids.map(idOf).filter(Boolean)])]) if (!linked.includes(r) && !gone.includes(r) && await isOpen(r)) open.push(r);
  return { open: open.map((r) => R.short(r, card.repo)), loose: [...ids.filter((x) => !idOf(x)), ...loose] };
}

// What agents said about a link that is left over (`unlink`), oldest first: [{ from: its number, by, done: whether the link went }].
const [OPEN, SHUT] = ['<!-- flow:unlink ', ' --' + '>'];
const unlinkMark = (x) => `\n\n${OPEN}${JSON.stringify(x)}${SHUT}`;
function unlinks(comments) {
  return (comments || []).filter(answers.trusted).map((c) => new RegExp(`${OPEN}(\\{[^{}]*\\})${SHUT}`).exec(String(c.body || ''))).filter(Boolean).flatMap((m) => { try { return [JSON.parse(m[1])]; } catch (e) { return []; } });
}

const LINK = 'on the page of the issue on GitHub, add each under Relationships as "blocked by"';

module.exports = { named, unlinked, unlinkMark, unlinks, LINK };
