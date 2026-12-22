// How an agent run ended (SPEC R7.e): `done`; `released`, the platform's fault, with the reason and its kind (nothing
// the card caused, so a later run takes it again); or `stopped`, the card's fault, with the reason. Only a stop
// raises the model or marks the card.
// The kinds of a release: api-closed (the API takes no work now: no credits, the spend limit, billing), sign-in
// (the API refused the sign-in), setup (Claude Code or the project's agent_setup failed), agent (the agent did not
// acknowledge), platform (GitHub, the Claude API or the agent program failed). A stop has the kind budget when the run's budget ran out. An api-closed release is never a failure
// of the card: no step up of the model, no mark with-person, and it counts toward nothing (the person, 21 Dec).

const { API_CLOSED } = require('../../api.js');
const PLATFORM = 'platform';
const RELEASES = [API_CLOSED, 'sign-in', 'setup', 'agent', PLATFORM];

// The words of Claude Code for an API it could not reach.
const UNREACHED = /overloaded|connection error|socket hang up|fetch failed|request timed out|econnreset|etimedout|enotfound/;

// Why the API takes no work now, from what it said and its HTTP status; '' when it is something else.
function apiClosed(text, status) {
  const t = String(text || '').toLowerCase();
  if (t.includes('credit balance')) return 'the API credits are used up';
  if (/usage limit|spend(ing)? limit|spend cap/.test(t)) return 'the API usage limit is reached';
  if (Number(status) === 402 || (/billing|payment/.test(t) && (Number(status) === 400 || !status))) return 'the API refuses work for billing';
  return '';
}

function verdict(result, problems, budget) {
  if (!result) return { how: 'released', kind: PLATFORM, why: "the agent's step ended without a result" };
  // The project's agent_setup failed: no agent ran, and nothing the card caused.
  if (result.setup) return { how: 'released', kind: 'setup', why: result.setup };
  // A part before the work found why the run cannot go on (the sign-in, the agent's acknowledgement).
  if (result.released) return { how: 'released', kind: result.released.kind || '', why: result.released.why };
  const said = [result.crash, result.result, ...(result.errors || [])].filter(Boolean).map(String).join(' ');
  const closed = apiClosed(said, result.api_error_status);
  if (closed) return { how: 'released', kind: API_CLOSED, why: closed };
  const low = said.toLowerCase();
  if (result.api_error_status === 401 || result.api_error_status === 403) return { how: 'released', kind: 'sign-in', why: `the API refused the key (${result.api_error_status})` };
  if (low.includes('token exchange failed') || low.includes('authentication_error')) return { how: 'released', kind: 'sign-in', why: 'the API refused the sign-in' };
  if (low.includes('not logged in')) return { how: 'released', kind: 'sign-in', why: 'the agent found no sign-in to the API' };
  if (result.subtype === 'error_max_budget_usd') return { how: 'stopped', kind: 'budget', why: `the run's budget of $${Number(budget).toFixed(2)} was used up before the work was done` };
  if (result.out_of_time) return { how: 'stopped', kind: 'time', why: 'the time limit work_minutes passed before the work was done' };
  const status = Number(result.api_error_status) || 0;
  if (status === 404) return { how: 'released', kind: PLATFORM, why: `the API does not know the model or the address (404: ${said.slice(0, 200)}); remedy: node flow.html platform names a model that is retired` };
  if (status === 408 || status === 429 || status >= 500 || ((result.is_error || !result.ended) && UNREACHED.test(low))) {
    return { how: 'released', kind: PLATFORM, why: `the API gave the agent no answer (${status || said.slice(0, 200)})` };
  }
  if (result.crash || !result.ended) return { how: 'released', kind: PLATFORM, why: `the agent program ended without a result (${result.crash || `exit ${result.exit ?? '?'}${result.said ? `: ${result.said}` : ''}`})` };
  if (result.is_error) return { how: 'stopped', why: `the agent ended with an error (${result.subtype || 'no result'})` };
  if (problems && problems.length) return { how: 'stopped', why: 'the agent ended, but the card is not in shape: ' + problems.join('; ') };
  return { how: 'done', why: '' };
}

// The cost line of a report.
function costLine(result, model) {
  if (!result || result.cost_usd === undefined || result.cost_usd === null) return 'Cost: not reported.';
  return `Cost: $${Number(result.cost_usd).toFixed(2)} of API credits, ${result.turns ?? '?'} turns, ${result.minutes ?? '?'} min, model \`${result.model || model}\`.`;
}

module.exports = { verdict, costLine, apiClosed, PLATFORM, RELEASES };
