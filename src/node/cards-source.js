// Where a command gets its cards (node only): a recorded fixture (--fixture <file>, or FLOW_FIXTURE), else GitHub
// (--repo <owner/name>, or GITHUB_REPOSITORY).
const fs = require('fs');
const github = require('./github.js');

async function cardsFor(opts) {
  const file = opts.fixture || process.env.FLOW_FIXTURE;
  if (file) {
    const fixture = JSON.parse(fs.readFileSync(file, 'utf8'));
    return github.read(opts.repo || fixture.repo, github.fixtureApi(fixture));
  }
  const repo = opts.repo || process.env.GITHUB_REPOSITORY;
  if (!repo) throw new Error('no repository named; expected --repo <owner/name> or GITHUB_REPOSITORY; remedy: add --repo <owner/name>');
  return github.read(repo, github.restApi(github.token()));
}

module.exports = { cardsFor };
