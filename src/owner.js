// Who holds a claim (SPEC R3.f). The claim's comment names its owner, machine-readable, and the claim ends with that
// owner, never by a clock. An owner is one text:
//   run:<id>/<attempt>   a run of a workflow; GitHub says whether it has ended
//   session:<id>         a Claude session; the tool cannot ask whether it lives, so nothing here ends its claim
//   ''                   nobody named: a person's claim
// Shared: runs in node and in the browser.
const { trusted } = require('./card.js');

const MARK = 'flow:claim';
const mark = (owner) => (owner ? `\n\n<!-- ${MARK} ${JSON.stringify({ owner })} --` + '>' : '');

const isClaim = (c) => /^Claimed by /.test(c.body || '');
// The owners of a card's claims, from its comments, oldest first. A claim comment with no mark that names its run by the run's
// address counts too.
const ownersOf = (comments) => (comments || []).filter((x) => trusted(x) && isClaim(x)).map(namedIn);
const ownerOf = (comments) => ownersOf(comments).pop() || '';
function namedIn(c) {
  const m = new RegExp(`<!-- ${MARK} (\\{.*?\\}) --` + '>').exec(c.body);
  if (m) try { return String(JSON.parse(m[1]).owner || ''); } catch (e) { return ''; }
  const run = /\/actions\/runs\/(\d+)/.exec(c.body);
  return run ? `run:${run[1]}` : '';
}

// The parts of a run's owner text, or null: { id, attempt } (attempt null where the claim names none).
function runOf(owner) {
  const m = /^run:(\d+)(?:\/(\d+))?$/.exec(owner || '');
  return m && { id: m[1], attempt: m[2] ? Number(m[2]) : null };
}

module.exports = { mark, isClaim, ownerOf, ownersOf, runOf };
