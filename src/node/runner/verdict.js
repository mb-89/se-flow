// How an agent run ended (SPEC R7; SE's card_runner.py verdict): `done`; `released` with the reason (the API's
// credits or sign-in: nothing the card caused, so a later run takes it again); or `stopped` with the reason.

function verdict(result, problems, budget) {
  if (!result) return { how: 'stopped', why: "the agent's step ended without a result" };
  // The project's agent_setup failed: no agent ran, and nothing the card caused.
  if (result.setup) return { how: 'released', why: result.setup };
  const said = [result.crash, result.result, ...(result.errors || [])].filter(Boolean).map(String).join(' ').toLowerCase();
  if (said.includes('credit balance')) return { how: 'released', why: 'the API credits are used up' };
  if (result.api_error_status === 401 || result.api_error_status === 403) return { how: 'released', why: `the API refused the key (${result.api_error_status})` };
  if (said.includes('token exchange failed') || said.includes('authentication_error')) return { how: 'released', why: 'the API refused the sign-in' };
  if (said.includes('not logged in')) return { how: 'released', why: 'the agent found no sign-in to the API' };
  if (result.subtype === 'error_max_budget_usd') return { how: 'stopped', why: `the run's budget of $${Number(budget).toFixed(2)} was used up before the work was done` };
  if (result.crash || result.is_error || !result.ended) {
    return { how: 'stopped', why: `the agent ended with an error (${result.crash || result.subtype || 'no result'})` };
  }
  if (problems && problems.length) return { how: 'stopped', why: 'the agent ended, but the card is not in shape: ' + problems.join('; ') };
  return { how: 'done', why: '' };
}

// The cost line of a report.
function costLine(result, model) {
  if (!result || result.cost_usd === undefined || result.cost_usd === null) return 'Cost: not reported.';
  return `Cost: $${Number(result.cost_usd).toFixed(2)} of API credits, ${result.turns ?? '?'} turns, ${result.minutes ?? '?'} min, model \`${result.model || model}\`.`;
}

module.exports = { verdict, costLine };
