// Cards in memory for the tests: GitHub issues in REST shape, made into cards by src/card.js.
const card = require('../src/card.js');
const plan = require('../src/plan.js');
const settings = require('../src/settings.js');

const PLAN_CARD = '---\nid: AB1.2\ntitle: Count the words\nestimate_min: 40\n---\n\n# AB1.2 Count the words\n\n## Overview\n\n**Outcome:** Count the words.\n';

function issue(number, labels, more) {
  more = more || {};
  return {
    number, title: more.title || `Card ${number}`, state: more.closed ? 'closed' : 'open', body: more.body == null ? PLAN_CARD : more.body,
    labels: (more.milestone ? ['se:milestone'] : ['se:package']).concat(labels).map((name) => ({ name })),
    author_association: more.association || 'OWNER', user: { login: more.login || 'alice' }, comments: (more.comments || []).length,
    updated_at: '2026-12-20T00:00:00Z',
  };
}

// mk(number, labels, { blockedBy, comments, body, milestone, closed, association })
function mk(number, labels, more) {
  more = more || {};
  return card.fromIssue(issue(number, labels || [], more), { blockedBy: more.blockedBy, comments: more.comments });
}

function world(cards, section) {
  return { plan: plan.build(cards), settings: settings.resolve(section || null, 'test').values };
}

module.exports = { mk, issue, world, PLAN_CARD };
