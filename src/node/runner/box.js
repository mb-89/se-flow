// The price (SPEC R7.d): an urgent card goes at once at the full price; `propose` sends a design that is not urgent
// to the batch at half the price. "Urgent" for the price is the urgent mark, the key urgent (on the path to an urgent
// card), or at least `price_urgent_behind` open cards behind it. An entry is what pull gives per card (card A2):
// `{ card, keys, behind }`.

function urgentPrice(entry, settings) {
  const card = entry.card || {};
  if (card.marks && card.marks.urgent) return 'the card is marked urgent';
  if (entry.keys && entry.keys.urgent) return 'it is on the path to an urgent card';
  if (entry.behind >= settings.price_urgent_behind) return `${entry.behind} open cards wait behind it`;
  return '';
}

module.exports = { urgentPrice };
