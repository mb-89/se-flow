// Where a command gets its cards (node only): a recorded fixture (--fixture <file>, .json or .json.gz, or
// FLOW_FIXTURE), else GitHub
// (the project's repository, repoOf of github-write.js), through the saved copy of its answers (cache.js).
//   cardsFor(opts)     every open card, and the plan over them
//   cardFor(opts, x)   one card and the blockers it waits on; whole() reads the plan too, where the answer needs it
//   gaps(src)          what a read could not get, as fields of a --json answer: unread, partial
//   incomplete(src)    the same in lines for a plain answer, and how old the answer is where GitHub was not asked
// A copy that is at most FRESH_S old answers with no question to GitHub, unless the caller asks for the cards of now
// (`now`): what then acts by itself does. A claim and each other act read their card from GitHub anyway (act.js).
const fs = require('fs');
const github = require('./github.js');
const cache = require('./cache.js');
const { repoOf } = require('./github-write.js');
const { waitingIn } = require('../pull.js');

const FRESH_S = 60;

function open(opts) {
  const file = opts.fixture || process.env.FLOW_FIXTURE;
  if (file) {
    const raw = fs.readFileSync(file);
    const fixture = JSON.parse((file.endsWith('.gz') ? require('zlib').gunzipSync(raw) : raw).toString('utf8'));
    return { repo: opts.repo || fixture.repo, api: github.fixtureApi(fixture) };
  }
  const repo = repoOf(opts.repo, process.env, opts.dir).full;
  const copy = cache.open(repo);
  const age = Date.now() - copy.at;
  copy.fresh = !opts.now && age >= 0 && age <= FRESH_S * 1000;
  // The token is asked for with the first question: an answer of the copy needs none.
  let token;
  const api = github.restApi(() => { token = token || github.token(); return token; }, { cache: copy });
  return { repo, api, stats: api.stats, copy, save: () => copy.save() };
}

async function cardsFor(opts, src = open(opts)) {
  const { copy } = src;
  const at = copy && copy.fresh ? copy.at : Date.now();
  const out = await github.read(src.repo, src.api);
  if (copy) copy.save(at);
  if (copy && !copy.fresh) cache.waiting(src.repo, at, waitingIn(out.plan).map((c) => ({ card: c.ref, state: c.state })));
  return Object.assign(out, { stats: src.stats, save: src.save, age: Math.round((Date.now() - at) / 1000), copied: !!copy && copy.fresh });
}

// The read of one card saves no copy: the time of the copy says when all cards were read.
async function cardFor(opts, x) {
  const src = open(opts);
  if (src.copy && src.copy.fresh) {
    const all = await cardsFor(opts, src);
    const card = all.plan.card(x);
    if (card && card.kind !== 'issue') return Object.assign(all, { card, linked: all.linked.has(card.ref), whole: async () => all });
    src.copy.fresh = false; // not in the plan: the copy may hold it from an earlier day
  }
  return Object.assign(await github.readCard(src.repo, src.api, x, { role: opts.as }), { whole: () => cardsFor(opts, src) });
}

const gaps = ({ partial, unread = [] }) => ({ ...(unread.length ? { unread } : {}), ...(partial ? { partial } : {}) });

function incomplete({ partial, unread = [], copied, age }) {
  const out = [];
  if (copied) out.push(`From the saved copy: GitHub was asked ${age} s ago.`);
  if (partial) out.push(`Not complete: the plan reaches more than ${github.FOREIGN} issues of other repositories, and the rest are not read, so the order may be wrong. Remedy: cut links between the repositories.`);
  if (unread.length) out.push(`Not complete: could not read ${unread.join(', ')}; each counts as an open issue. Remedy: use a token that reads ${unread.length > 1 ? 'them' : 'it'}.`);
  return out;
}

module.exports = { cardsFor, cardFor, gaps, incomplete };
