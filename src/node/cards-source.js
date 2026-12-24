// Where a command gets its cards (node only): a recorded fixture (--fixture <file>, .json or .json.gz, or
// FLOW_FIXTURE), else GitHub
// (the project's repository, repoOf of github-write.js), through the saved copy of its answers (cache.js).
//   cardsFor(opts)     every open card, and the plan over them
//   cardFor(opts, x)   one card and the blockers it waits on; whole() reads the plan too, where the answer needs it
//   gaps(src)          what a read could not get, as fields of a --json answer: unread, partial; and the age (in s) of an
//                      answer of the copy
//   incomplete(src)    the same in lines for a plain answer, and how old the answer is where GitHub was not asked
// A copy that is at most FRESH_S old answers with no question to GitHub, unless
//   - the caller asks for the cards of now (`now`): what then acts by itself does. A claim and each other act read their card
//     from GitHub anyway (act.js);
//   - this machine wrote to GitHub since that read began (cache.js), to this repository or to another one;
//   - another token made that read: what it may read, this one may not. The next read asks the lists with this token.
const fs = require('fs');
const github = require('./github.js');
const cache = require('./cache.js');
const { lastHour } = require('./calls.js');
const tokens = require('./token.js');
const { repoOf } = require('./github-write.js');
const { ownerHere } = require('./act.js');
const { waitingIn } = require('../pull.js');

const FRESH_S = 60;
// GitHub counts 5,000 questions an hour for all that work with the sign-in of one person, and their page stops there. When so
// many are used, a session leaves the rest to the person: a read that only brings the copy up to date waits for the next
// hour. What acts (`now`), a copy that lacks what this machine wrote itself, and a person's own terminal still ask.
const SHARE = 4000;
// Where the copy keeps who read it: { who: the sign of the token, gh: the sign-in of gh that gave it (token.js) }.
const BY = 'token';
// Set while the copy holds answers of a read that was cut: some lists of it are older than others, so it answers nothing alone.
const CUT = 'cut';

function open(opts) {
  const file = opts.fixture || process.env.FLOW_FIXTURE;
  if (file) {
    const raw = fs.readFileSync(file);
    const fixture = JSON.parse((file.endsWith('.gz') ? require('zlib').gunzipSync(raw) : raw).toString('utf8'));
    return { repo: opts.repo || fixture.repo, api: github.fixtureApi(fixture) };
  }
  const repo = repoOf(opts.repo, process.env, opts.dir).full;
  const copy = cache.open(repo);
  const by = (copy.get(BY) || {}).data || {};
  const age = Date.now() - copy.at;
  const whole = !(copy.get(CUT) || {}).data;
  const inTime = !opts.now && whole && age >= 0 && age <= FRESH_S * 1000 && copy.at > copy.written;
  // The same sign-in of gh gives the same token, so an answer of the copy asks gh for none: that starts a program. That this
  // user owns the file is not enough: a session of theirs may hold a token with fewer rights in its environment.
  const gh = tokens.inEnv() ? null : tokens.signIn();
  let token = inTime && gh && gh === by.gh ? null : tokens.need();
  const who = token ? tokens.signOf(token) : by.who;
  const u = !opts.now && whole && copy.at > copy.written && by.who === who && ownerHere().startsWith('session:') ? lastHour().rates.core : null;
  copy.spared = !inTime && u && u.used >= SHARE ? u : null;
  copy.fresh = (inTime && by.who === who) || !!copy.spared;
  const api = github.restApi(() => { token = token || tokens.need(); return token; }, { cache: copy, who, now: opts.now });
  // Whose read it is stands in the copy once that read has come to its end. `mine`: no answer in it is of another token.
  const signed = () => { if (by.who !== who || (gh && gh !== by.gh)) copy.set(BY, null, { who, gh }); };
  return { repo, api, stats: api.stats, copy, signed, mine: !by.who || by.who === who, save: () => copy.save() };
}

async function cardsFor(opts, src = open(opts)) {
  const { copy } = src;
  const at = copy && copy.fresh ? copy.at : Date.now();
  // A read that is cut keeps the answers it has, under the old time: the next one asks for the rest alone.
  const out = await github.read(src.repo, src.api).catch((e) => { if (copy && src.mine) { copy.set(CUT, null, true); copy.save(); } throw e; });
  if (copy) { src.signed(); if ((copy.get(CUT) || {}).data) copy.set(CUT, null, false); copy.save(at); }
  if (copy && !copy.fresh) cache.waiting(src.repo, at, waitingIn(out.plan).map((c) => ({ card: c.ref, state: c.state })));
  return Object.assign(out, { stats: src.stats, save: src.save, age: Math.round((Date.now() - at) / 1000), copied: !!copy && copy.fresh, spared: copy && copy.spared ? spare(copy.spared) : '' });
}

// The read of one card saves no copy: the time of the copy says when all cards were read.
async function cardFor(opts, x) {
  const src = open(opts);
  if (src.copy && src.copy.fresh) {
    const all = await cardsFor(opts, src);
    const card = all.plan.card(x);
    if (card && card.kind !== 'issue') {
      // What the read of one card asks and the read of all does not.
      if (opts.as === 'runner') { await github.comments(src.repo, src.api, card); src.save(); }
      // The answer is over the card and what it waits on: a gap elsewhere in the plan is none of it.
      const chain = new Set([card.ref]);
      for (const r of chain) for (const b of (all.plan.card(r) || { blockedBy: [] }).blockedBy) chain.add(b);
      return { ...all, card, linked: all.linked.has(card.ref), unread: all.unread.filter((r) => chain.has(r)), partial: false, whole: async () => all };
    }
    src.copy.fresh = false; // not in the plan: the copy may hold it from an earlier day
  }
  return Object.assign(await github.readCard(src.repo, src.api, x, { role: opts.as }), { whole: () => cardsFor(opts, src) });
}

const spare = (u) => `${u.used} questions to GitHub are used in this hour, for the person's page and all sessions together: the rest is theirs, so this is the saved copy; it is brought up to date after ${new Date(u.reset).toISOString().slice(11, 16)} UTC.`;

const gaps = ({ partial, unread = [], copied, age, spared }) => ({ ...(spared ? { spared } : {}), ...(copied ? { age } : {}), ...(unread.length ? { unread } : {}), ...(partial ? { partial } : {}) });

function incomplete({ partial, unread = [], copied, age, spared }) {
  const out = spared ? [spared] : [];
  if (copied) out.push(`From the saved copy: GitHub was asked ${age} s ago.`);
  if (partial) out.push(`Not complete: the plan reaches more than ${github.FOREIGN} issues of other repositories, and the rest are not read, so the order may be wrong. Remedy: cut links between the repositories.`);
  if (unread.length) out.push(`Not complete: could not read ${unread.join(', ')}; each counts as an open issue. Remedy: use a token that reads ${unread.length > 1 ? 'them' : 'it'}; new rights of this token count from the next full hour.`);
  return out;
}

module.exports = { cardsFor, cardFor, gaps, incomplete };
