// The price (SPEC R7.d): an urgent card goes at once at the full price; `propose` sends a design that is not urgent
// to the batch at half the price. "Urgent" for the price is the urgent mark, the urgent tier (on the path to an urgent
// card), or at least `price_urgent_behind` open cards behind it. An entry is what pull gives per card (card A2):
// `{ card, tier?, tiers?, terms? }`.

function urgentPrice(entry, settings) {
  const card = entry.card || {};
  if (card.marks && card.marks.urgent) return 'the card is marked urgent';
  if (entry.tier === 'urgent' || (entry.tiers && entry.tiers.urgent)) return 'it is on the path to an urgent card';
  const behind = entry.terms && typeof entry.terms.behind === 'number' ? entry.terms.behind : entry.behind;
  if (typeof behind === 'number' && behind >= settings.price_urgent_behind) return `${behind} open cards wait behind it`;
  return '';
}

module.exports = { urgentPrice };
