// What an agent can do never waits for the person (SPEC R5.ag). Most of all a session of an agent, to show that a thing works: a worker starts none, so it asks
// the integrator, which does. The rule stands here once: the hand-in refuses what breaks it, and the texts of the roles say it.
//   gaps(body)   the rows and the open points of a hand-in that wait for a session of an agent
//   WORKER, INTEGRATOR, DISPATCHER   the rule, in the words that each of them needs. `say(name)`: how a text calls the message to another session
// Shared: runs in node and in the browser.
'use strict';
const checks = require('./template/checks.js');

const SESSION = String.raw`(?:(?:live|real|agent|cloud|interactive|claude(?: code)?)[ -]+)+sessions?\b|\bclaude -p\b`;
const LACKS = new RegExp(String.raw`\b(?:needs?|requires?|takes?|wants?|without|lacks?|no|only|missing|not (?:run|tried|shown|proved|seen))\b[^.;|]{0,60}?\b(?:${SESSION})`, 'i');
// Where the integrator could not do it either, its words say so, and the person may hear of it.
const waits = (text) => LACKS.test(text) && !/\bintegrator\b/i.test(text);

const HOW = 'message the integrator what the session shall do, on which branch, and what counts as passed; it starts one, and what that saw comes back to you, into this same hand-in';
const RUN = 'a run of the API gives the issue back with that as its reason';

function gaps(body) {
  if (!checks.isWorkItem(body)) return [];
  const all = Object.values(checks.workItem(body).chapters);
  const rows = all.flatMap((c) => c.rows).filter((r) => r.met && !['yes', 'n/a'].includes(r.met) && waits(r.evidence)).map((r) => `row ${r.id}`);
  const points = all.flatMap((c) => c.points).filter((p) => p.shape === 'open points' && !p.disp && waits([p.text, p.problem, p.whyNot, p.proposal].join(' | '))).map((p) => `open point ${p.id}`);
  return [...rows, ...points].map((x) => `${x} waits for a session of an agent, which an agent can start; expected what that session showed; remedy: ${HOW}; ${RUN}; could the integrator not do it either? Then say so there, with its words`);
}

const WORKER = `What an agent can do never waits for the person, and is no open point. A check needs a session of an agent, or something else that you may not do and another agent may? Before you hand in, ${HOW}. Go on with the rest meanwhile. (${RUN[0].toUpperCase()}${RUN.slice(1)}.)`;
const INTEGRATOR = (start, send) => `A worker asks you for a session of an agent, to try or to show something: ${start} with the title "helper <owner>/<name>#<n>", the same source_url and permission_mode as a worker, model sonnet, and as prompt the words of the worker, with: write nothing on GitHub, ${send} to the worker's session what you saw, then end. Ask nobody first, and archive it once the worker has its answer. You cannot start it? Send the worker why, in the words of the refusal.`;
const DISPATCHER = 'What an agent can do never goes to the person: a request for a session of an agent is the integrator\'s, so pass it on, and tell them only what came of it';

module.exports = { gaps, WORKER, INTEGRATOR, DISPATCHER };
