// Where a command gets its cards (node only): a recorded fixture (--fixture <file>, .json or .json.gz, or
// FLOW_FIXTURE), else GitHub
// (--repo <owner/name>, or GITHUB_REPOSITORY), through the saved copy of its answers (cache.js).
//   cardsFor(opts)     every open card, and the plan over them
//   cardFor(opts, x)   one card and the blockers it waits on; whole() reads the plan too, where the answer needs it
//   gaps(src)          what a read could not get, as fields of a --json answer: unread, partial
//   incomplete(src)    the same in lines for a plain answer
const fs = require('fs');
const github = require('./github.js');
const cache = require('./cache.js');

function open(opts) {
  const file = opts.fixture || process.env.FLOW_FIXTURE;
  if (file) {
    const raw = fs.readFileSync(file);
    const fixture = JSON.parse((file.endsWith('.gz') ? require('zlib').gunzipSync(raw) : raw).toString('utf8'));
    return { repo: opts.repo || fixture.repo, api: github.fixtureApi(fixture) };
  }
  const repo = opts.repo || process.env.GITHUB_REPOSITORY;
  if (!repo) throw new Error('no repository named; expected --repo <owner/name> or GITHUB_REPOSITORY; remedy: add --repo <owner/name>');
  const copy = cache.open(repo);
  const api = github.restApi(github.token(), { cache: copy });
  return { repo, api, stats: api.stats, save: () => copy.save() };
}

async function cardsFor(opts, src = open(opts)) {
  const out = await github.read(src.repo, src.api);
  if (src.save) src.save();
  return Object.assign(out, { stats: src.stats, save: src.save });
}

// The read of one card saves no copy: the copy holds what one read of the whole plan used.
async function cardFor(opts, x) {
  const src = open(opts);
  return Object.assign(await github.readCard(src.repo, src.api, x, { role: opts.as }), { whole: () => cardsFor(opts, src) });
}

const gaps = ({ partial, unread = [] }) => ({ ...(unread.length ? { unread } : {}), ...(partial ? { partial } : {}) });

function incomplete({ partial, unread = [] }) {
  const out = [];
  if (partial) out.push(`Not complete: the plan reaches more than ${github.FOREIGN} issues of other repositories, and the rest are not read, so the order may be wrong. Remedy: cut links between the repositories.`);
  if (unread.length) out.push(`Not complete: could not read ${unread.join(', ')}; each counts as an open issue. Remedy: use a token that reads ${unread.length > 1 ? 'them' : 'it'}.`);
  return out;
}

module.exports = { cardsFor, cardFor, gaps, incomplete };
