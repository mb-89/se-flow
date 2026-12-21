// Where a command gets its cards (node only): a recorded fixture (--fixture <file>, .json or .json.gz, or
// FLOW_FIXTURE), else GitHub
// (--repo <owner/name>, or GITHUB_REPOSITORY), through the saved copy of its answers (cache.js).
const fs = require('fs');
const github = require('./github.js');
const cache = require('./cache.js');

async function cardsFor(opts) {
  const file = opts.fixture || process.env.FLOW_FIXTURE;
  if (file) {
    const raw = fs.readFileSync(file);
    const fixture = JSON.parse((file.endsWith('.gz') ? require('zlib').gunzipSync(raw) : raw).toString('utf8'));
    return github.read(opts.repo || fixture.repo, github.fixtureApi(fixture));
  }
  const repo = opts.repo || process.env.GITHUB_REPOSITORY;
  if (!repo) throw new Error('no repository named; expected --repo <owner/name> or GITHUB_REPOSITORY; remedy: add --repo <owner/name>');
  const copy = cache.open(repo);
  const api = github.restApi(github.token(), { cache: copy });
  const out = await github.read(repo, api);
  copy.save();
  return Object.assign(out, { stats: api.stats, save: () => copy.save() });
}

module.exports = { cardsFor };
