// What the runs of a card brought, from GitHub's list of runs and the card's comments, so no state is kept (SPEC R7.g). A card
// whose run is on its way gets no second one. A card whose run of the last hour brought nothing, one that two runs gave back,
// and one whose run was cancelled, goes to a session until it is handed in or a person writes on it, in a comment or a
// label. A run that died before its claim leaves no comment: the list of the last 100 runs of each workflow names it.
const def = require('../../definition.js');
const { WORDS, closes } = require('../../api.js');
const { trusted } = require('../../card.js');
const { ofTool } = require('../../answers.js');
const { isClaim, ownerOf, runOf } = require('../../owner.js');
const { cardsOf } = require('./watch.js');

const HOUR = 3600000;
// How many runs may give a card back before the round gives it to a session.
const GIVEN_BACK = 2;
// The ask of a start by the round: the run's name carries it.
const ASK = 'by-round';
// How the name of a run that writes nothing ends (workflows.js).
const DRY = / dry run$/;
// The same for a sweep whose list waits for a session.
const LIST = / list$/;

const at = (x) => Date.parse(x.created_at || '') || 0;

// The comments of a card since it last moved on: since its last hand-in, or the last word or label of a person.
function since(card) {
  const list = (card.comments || []).filter(trusted);
  const i = list.findLastIndex((c) => String(c.body || '').startsWith('Handed in') || !ofTool(c));
  const moved = Math.max(i < 0 ? 0 : at(list[i]), Date.parse(card.labelledAt || '') || 0);
  return { moved, after: list.slice(i + 1).filter((c) => at(c) >= moved) };
}

// The run a comment reports on: a run's own report ends with its address, after any words of the agent, and the look at the
// claims names the run that ended (deps.js). A comment that names none stands for itself.
const reportsOn = (body) => ([...body.matchAll(/\bRun: \S*\/runs\/(\d+)/g)].pop() || /\brun (\d+) (?:has ended|is gone)/.exec(body) || [])[1] || body;

const worksOn = (card, runs) => runs.filter((r) => cardsOf(r).includes(card.number));
const going = (card, runs) => (worksOn(card, runs).some((r) => r.status !== 'completed') ? 'its run is on its way' : '');

// Why the round starts no run for this card, or ''. `runs`: the runs GitHub lists.
function heldBack(card, runs, now) {
  const { moved, after } = since(card);
  const tried = worksOn(card, runs).filter((r) => r.status === 'completed' && at(r) > moved && !DRY.test(r.display_title || r.name));
  if (tried.some((r) => r.conclusion === 'cancelled')) return 'its run was cancelled';
  if (tried.some((r) => at(r) > now - HOUR)) return 'its run of the last hour brought nothing';
  // Each try counts once: a run that wrote nothing by its place in the list, any other by the comment that ends its
  // claim. The sweeps that went on with one batch share one claim. A try that the API took no work of, or that raised
  // the card's model, gave nothing back.
  const back = new Set(tried.map((r) => String(r.id)));
  let claim = null;
  for (const c of after) {
    const body = c.body || '';
    if (isClaim(c)) { claim = c; continue; }
    const ends = closes(body) || body.startsWith(WORDS.escalated);
    if (!ends && !body.startsWith(WORDS.released)) continue;
    // The claim names the run in the tool's own words.
    const run = (claim && runOf(ownerOf([claim])) || {}).id || reportsOn(body);
    if (claim) {
      for (const r of tried) if (at(r) >= at(claim) && at(r) <= at(c)) back.delete(String(r.id));
    }
    if (ends) back.delete(run); else back.add(run);
    claim = null;
  }
  return back.size >= GIVEN_BACK ? `${back.size} runs gave it back` : '';
}

// Where the batch stands that the sweep `id` claimed this card for: { live: the sweep that works on it now, resume: the ids of
// the runs whose artifact may hold its state, the newest first }; neither: it is over. A card stays claimed until its answer is
// on it, so each later sweep that names it went on with the same batch. It is over when two sweeps failed one after the other,
// when a person cancelled one, or when many brought nothing: somebody has to look at the cause. A list waits for a session, and
// a dry run holds no card.
const MOST = 20;
function batchOf(sweeps, id, card) {
  const real = sweeps.filter((r) => !DRY.test(r.display_title || r.name) && !LIST.test(r.display_title || r.name) && cardsOf(r).includes(card));
  const first = real.find((r) => String(r.id) === String(id));
  if (!first) return {};
  const chain = real.filter((r) => at(r) >= at(first)).sort((a, b) => at(b) - at(a) || b.id - a.id);
  const on = chain.find((r) => r.status !== 'completed');
  if (on) return { live: on.id };
  const bad = (r) => r && r.conclusion !== 'success';
  if (chain[0].conclusion === 'cancelled' || (bad(chain[0]) && bad(chain[1])) || chain.length > MOST) return {};
  return { resume: chain.map((r) => r.id) };
}

module.exports = { going, heldBack, batchOf, ASK };
