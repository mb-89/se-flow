// The model follows the card, in a run and in a session (se-flow #27, point 1; SE's RUN4): the API runner runs it, and `pull --json`
// names it for the integrator's workers. A card names its tier per phase in its front matter
// (`design_model`, `implementation_model`); without one, the rule of tierOf picks it. A stop below the top tier
// raises the card one tier by the label `<prefix>model-<tier>`, and the next run takes it again.
// Shared: runs in node and in the browser.
const B = require('./body.js');

// The model tiers, weakest first: the only place a model id is written; everything else reads it from here.
const TIERS = { haiku: 'claude-haiku-5-5', sonnet: 'claude-sonnet-5-6', opus: 'claude-opus-5-6' };

// The model of the integrator, by the name that a session and an agent file take.
const INTEGRATOR = 'opus';

const ORDER = Object.keys(TIERS);

// The value of one key of a body's front matter, in lower case, or "".
const frontValue = (body, key) => String(B.front(body).fields[key] || '').toLowerCase();

// The prefix of the card's labels ("se:", "flow:"): the one its own labels use, so a project keeps its names.
function prefixOf(card) {
  const l = (card.labels || []).find((x) => /^[a-z]+:/.test(x));
  return l ? l.slice(0, l.indexOf(':') + 1) : 'flow:';
}

const modelLabel = (tier, card) => `${prefixOf(card)}model-${tier}`;
const raisedTo = (card) => ORDER.filter((t) => (card.labels || []).some((l) => l.endsWith(`:model-${t}`) || l === `model-${t}`));

// The tier of the card's phase ("design" or "build"): the card's own word, else the rule: a design is opus, sonnet
// where it is trivial; a build is sonnet, haiku where it is trivial; a page, or a card with the mark with-person,
// is opus. A model label from an escalation raises it.
function tierOf(card, phase) {
  const body = card.body || '';
  const key = phase === 'design' ? 'design' : 'implementation';
  const named = frontValue(body, `${key}_model`);
  const trivial = frontValue(body, `${key}_trivial`) === 'true';
  const withPerson = !!(card.marks && card.marks.withPerson);
  let tier;
  if (TIERS[named]) tier = named;
  else if (frontValue(body, 'kind') === 'page' || withPerson) tier = 'opus';
  else if (key === 'design') tier = trivial ? 'sonnet' : 'opus';
  else tier = trivial ? 'haiku' : 'sonnet';
  return [tier, ...raisedTo(card)].reduce((a, b) => (ORDER.indexOf(b) > ORDER.indexOf(a) ? b : a));
}

const modelOf = (card, phase) => TIERS[tierOf(card, phase)];

// The model a card starts its phase on: { tier, id }. The phase is a target state of pull (design, build).
const modelFor = (c, phase) => ({ tier: tierOf(c, phase), id: modelOf(c, phase) });

// The next tier above a model, or null at the top.
function higher(model) {
  const i = Object.values(TIERS).indexOf(model);
  return i >= 0 && i < ORDER.length - 1 ? ORDER[i + 1] : null;
}

module.exports = { INTEGRATOR, TIERS, frontValue, tierOf, modelOf, modelFor, higher, modelLabel, prefixOf, ORDER };
