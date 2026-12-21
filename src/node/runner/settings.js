// The runner's settings (SPEC R7, R9.c). The flow's own settings come from flow.json; the runner's decided values,
// moved from SE as SE has them, and the project's own values (trace, agent_setup) are in src/settings.js. The
// project's section sets any of them; a repository variable of the same name, FLOW_<NAME>, overrides the section,
// and an empty variable leaves it.
const def = require('../../definition.js');

// The runner's own values (src/settings.js, so the project's section can hold them too).
const { RUNNER: DECIDED, PROJECT } = require('../../settings.js');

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

// Every value the runner reads: the default, then the project's section (`project`: src/node/project.js), then the
// repository variable FLOW_<NAME> in the environment. A number stays a number.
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
  for (const s of PROJECT) take(s.id, s.value);
  return out;
}

// The word a Versions row names for a model (se-flow #27): its tier (haiku, sonnet, opus), or the id itself.
const tierName = (model) => Object.keys(TIERS).find((t) => TIERS[t] === model) || model;

module.exports = { DECIDED, TIERS, tierName, PRICE, BATCH_FACTOR, MAX_TOKENS, load, envName, flowValue };
