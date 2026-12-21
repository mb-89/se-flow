// The runner's settings (SPEC R7, R9.c). The flow's own settings come from flow.json (and a project's section,
// card A2); the values below are the runner's decided values, moved from SE as SE has them (card A4: "keep every
// decided value"). A project changes one by a repository variable of the same name, FLOW_<NAME>; an empty
// variable takes the default.
const def = require('../../definition.js');

// The runner's own values, from SE's card-runner.yml, card_runner.py and card_batch.py.
const DECIDED = [
  { id: 'runner_budget_usd', value: 100, does: 'The most one run may spend, in US dollars: a ceiling against a run that does not end. The agent is not told it.' },
  { id: 'runner_effort', value: '', does: "The agent's effort; empty: the model's own." },
  { id: 'runner_base', value: 'main', does: 'The integration branch.' },
  { id: 'runner_check', value: 'check.yml', does: "The workflow the base branch requires of a pull request. A pull request a workflow's token opens starts no workflow, so the runner starts it on the branch." },
  { id: 'runner_switch', value: 'off', does: 'on: the hourly start works a card. Any other value: only a run by hand works one.' },
  { id: 'loop_free_workers', value: 0, does: 'Free workers of a loop runner that the runner may leave a card to (box_preference subscription). 0: no loop runner runs.' },
  { id: 'job_minutes', value: 350, does: "The runner job's time limit, in minutes." },
  { id: 'work_minutes', value: 300, does: "The agent step's time limit, in minutes." },
  { id: 'watchdog_minutes', value: 10, does: "The watchdog's and the chain's time limit, in minutes." },
  { id: 'heartbeat_s', value: 300, does: 'Seconds between two heartbeats of a working job.' },
  { id: 'fallback_cron', value: '17 * * * *', does: 'The cron line of the fallback start (flow.json: fallback_start).' },
  { id: 'batch_rounds', value: 3, does: 'Rounds per batch request: the first round and the retry rounds of the refused answers.' },
  { id: 'batch_poll_s', value: 60, does: 'Seconds between two polls of a batch.' },
  { id: 'batch_wait_min', value: 330, does: 'Minutes a job waits for its batch; then it keeps the state file, and the next sweep goes on.' },
  { id: 'batch_model', value: 'claude-opus-5-5', does: 'The model of the batch sweep.' },
  { id: 'batch_effort', value: 'medium', does: 'The effort of the batch sweep.' },
];

// The model tiers, weakest first (SE's RUN4).
const TIERS = { haiku: 'claude-haiku-5-5', sonnet: 'claude-sonnet-5-5', opus: 'claude-opus-5-5' };
// Dollars per million tokens of the default model, and the batch's share of the price (SE's card_batch.py).
const PRICE = { input: 4.0, output: 20.0, cache_write: 5.0, cache_read: 0.2 };
const BATCH_FACTOR = 0.5;
const MAX_TOKENS = 32000;

const envName = (id) => 'FLOW_' + id.toUpperCase();

function flowValue(id) {
  const s = def.settings.find((x) => x.id === id);
  if (!s) throw new Error(`runner: flow.json has no setting "${id}"; expected it in flow.json's settings; remedy: add it there`);
  return s.value;
}

// Every value the runner reads: flow.json's, then the project's (`project`, from card A2's settings reader when it
// lands), then the environment. A number stays a number.
function load(env = process.env, project = {}) {
  const out = {};
  const take = (id, fallback) => {
    const raw = env[envName(id)];
    let v = project[id] !== undefined ? project[id] : fallback;
    if (raw !== undefined && String(raw).trim() !== '') {
      const t = String(raw).trim();
      if (typeof fallback === 'number') {
        if (!/^\d+(\.\d+)?$/.test(t)) throw new Error(`runner: ${envName(id)} is "${t}"; expected a number; remedy: set it to a number or leave it empty`);
        v = Number(t);
      } else v = t;
    }
    out[id] = v;
  };
  for (const s of def.settings) if (typeof s.value === 'number' || ['box_preference', 'batch', 'fallback_start'].includes(s.id)) take(s.id, s.value);
  for (const s of DECIDED) take(s.id, s.value);
  return out;
}

module.exports = { DECIDED, TIERS, PRICE, BATCH_FACTOR, MAX_TOKENS, load, envName, flowValue };
