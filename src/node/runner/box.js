// The box and the price (SPEC R7.d). A card both boxes may take goes to the box `box_preference` names when it has
// a free worker. On the API, an urgent card goes at once at the full price (the standard door); the others go in
// one batch at half the price (the batch door), when the setting `batch` is on.
//
// An entry is what `pull --as runner` gives per card (card A2): `{ card, phase, tier?, terms? }`. "Urgent" for the
// price is the urgent mark, the urgent tier (on the path to an urgent card), or at least `price_urgent_behind`
// open cards behind it.

function urgentPrice(entry, settings) {
  const card = entry.card || {};
  if (card.marks && card.marks.urgent) return 'the card is marked urgent';
  if (entry.tier === 'urgent' || (entry.tiers && entry.tiers.urgent)) return 'it is on the path to an urgent card';
  const behind = entry.terms && typeof entry.terms.behind === 'number' ? entry.terms.behind : entry.behind;
  if (typeof behind === 'number' && behind >= settings.price_urgent_behind) return `${behind} open cards wait behind it`;
  return '';
}

// One decision per entry, in the order pull gave them. `free` is the number of free workers of a loop runner.
function choose(entries, settings, free = settings.loop_free_workers) {
  let left = settings.box_preference === 'subscription' ? Math.max(0, Number(free) || 0) : 0;
  return entries.map((entry) => {
    if (left > 0) {
      left -= 1;
      return { entry, box: 'subscription', door: null, price: null, why: 'box_preference is subscription and a loop runner has a free worker: it pulls the card' };
    }
    const urgent = urgentPrice(entry, settings);
    if (urgent) return { entry, box: 'api', door: 'standard', price: 'full', why: `urgent: ${urgent}` };
    if (settings.batch !== 'on') return { entry, box: 'api', door: 'standard', price: 'full', why: 'the setting batch is off' };
    if (settings.batch_key === 'no') return { entry, box: 'api', door: 'standard', price: 'full', why: 'the batch cannot sign in: the run has neither the secret ANTHROPIC_API_KEY nor the identity (ANTHROPIC_FEDERATION_RULE_ID, ANTHROPIC_ORGANIZATION_ID)' };
    // A build needs an agent with tools and a checkout; a batch request is one step, prompt in and answer out.
    if (entry.phase === 'build') return { entry, box: 'api', door: 'standard', price: 'full', why: 'a build needs the agent: one batch step cannot build' };
    return { entry, box: 'api', door: 'batch', price: 'half', why: 'not urgent: with the others in one batch, within 24 h' };
  });
}

const say = (d) => {
  const c = d.entry.card;
  const where = d.box === 'subscription' ? 'left to the loop runner (subscription)' : `API, ${d.door} door, ${d.price} price`;
  return `#${c.number} ${c.title || ''} (${d.entry.phase || '?'}): ${where}; ${d.why}`;
};

module.exports = { choose, urgentPrice, say };
