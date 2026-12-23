// The issues that an agent finished a step of in the last 60 minutes (SPEC R5.s): a design or a result handed in, or the issue
// closed as completed. What the person does themselves is no hand-in, so it counts nothing.
//
//   none()                         nothing heard yet: { steps, closed }, each key of an issue with the time (ms) of its last one
//   hear(done, repo, comments)     the comments of a repository: their hand-ins
//   see(done, key, issue)          an issue as it is now: closed, or open again
//   count(all, now)                how many issues, over the records of all repositories, each once
'use strict';
const { HOUR } = require('../calls.js');
const { handIn } = require('../version-order.js');
const R = require('../ref.js');

const none = () => ({ steps: {}, closed: {} });
const recent = (times, now) => Object.entries(times).filter(([, t]) => t > now - HOUR);

function hear(done, repo, comments, now = Date.now()) {
  for (const c of comments) {
    if (!handIn(c)) continue;
    const key = R.make(repo, c.issue_url.split('/').pop());
    done.steps[key] = Math.max(done.steps[key] || 0, Date.parse(c.created_at));
  }
  // Older ones never count again.
  for (const k of ['steps', 'closed']) done[k] = Object.fromEntries(recent(done[k], now));
}

function see(done, key, issue) {
  if (issue.state === 'closed' && issue.state_reason === 'completed') done.closed[key] = Date.parse(issue.closed_at);
  else delete done.closed[key];
}

const count = (all, now = Date.now()) => new Set(all.flatMap((d) => [d.steps, d.closed]).flatMap((times) => recent(times, now)).map(([k]) => k)).size;

module.exports = { none, hear, see, count };
