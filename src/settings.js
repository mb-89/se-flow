// The settings (SPEC R9.c, R8.a): the defaults of flow.json, the runner's and the project's own, overridden by the
// project's section. The section is `components.flow` of `se.yaml`, else the whole of `flow.yaml`, else none
// (src/node/project.js reads them). The person writes the project's values there, from the phone too; a repository
// variable is only an override (the runner's FLOW_<NAME>). Shared: runs in node and in the browser.
const def = require('./definition.js');
const yaml = require('./yaml.js');

// The runner's own values (SPEC R7), from SE's card-runner.yml, card_runner.py and card_batch.py. The project's
// section sets them like flow.json's settings; the runner reads a repository variable FLOW_<NAME> over it.
const RUNNER = [
  { id: 'runner_budget_usd', value: 50, does: 'The most one run may spend, in US dollars: a ceiling against a run that does not end. No agent is told it.' },
  { id: 'batch_budget_usd', value: 50, does: "The most one batch may spend, in US dollars: the sweep adds cards while the batch's estimate stays within it; the rest wait for the next sweep. No agent is told it." },
  { id: 'integrator_fire_url', value: '', does: "The fire URL of the repository's relay task (its API trigger): the doorbell. Part of the repository's setup, not its source: set it as the repository variable FLOW_INTEGRATOR_FIRE_URL, never in flow.yaml. The runner's hand-in, the sweep's end and the repository's events ring it; its token is the repository secret FLOW_INTEGRATOR_FIRE_TOKEN. Empty: nothing rings, and the integrator looks every integrator_check_min." },
  { id: 'runner_effort', value: '', does: "The agent's effort; empty: the model's own." },
  { id: 'runner_base', value: 'main', does: 'The integration branch.' },
  { id: 'runner_check', value: 'check.yml', does: "The workflow the base branch requires of a pull request. A pull request a workflow's token opens starts no workflow, so the runner starts it on the branch." },
  { id: 'work_minutes', value: 300, does: "The agent's time limit, in minutes: the tool stops the agent when it passes. (The workflow files fix the job's limit, 360 minutes.)" },
  { id: 'start_check_min', value: 3, does: 'Minutes within which the integrator knows that a worker it started runs, or what is wrong: the worker signs in, claims, and acknowledges (watch).' },
  { id: 'api_retry_min', value: 60, does: 'Minutes after the API took no work (api-closed) before propose lets one card through to it again, as a probe.' },
  { id: 'ring_cooldown_s', value: 240, does: "Seconds of quiet after a ring of the integrator's doorbell before the next: one ring at a time, so at most one ring every four minutes." },
  { id: 'heartbeat_s', value: 300, does: 'Seconds between two heartbeats of a working job.' },
  { id: 'batch_rounds', value: 3, does: 'Rounds per batch request: the first round and the retry rounds of the refused answers.' },
  { id: 'batch_poll_s', value: 60, does: 'Seconds between two polls of a batch.' },
  { id: 'batch_wait_min', value: 330, does: 'Minutes a job waits for its batch; then it keeps the state file, and the next sweep goes on.' },
  { id: 'batch_model', value: 'claude-opus-5-5', does: 'The model of the batch sweep.' },
  { id: 'batch_effort', value: 'medium', does: 'The effort of the batch sweep.' },
];

// The project's own values: files of the project, as paths inside it. Empty: none.
const PROJECT = [
  { id: 'trace', value: '', does: "The project's trace file (JSON: { facets: { <unit>: <sentence> } }; SE: ch6/i2/trace65.json). check, new, push, the gate and the runner's hand-in refuse a card that serves a facet the trace lacks." },
  { id: 'agent_setup', value: '', does: "A script the runner runs before the agent, as sh <checkout>/<script> <checkout> (SE: tools/cloud-setup.sh). Empty: nothing runs." },
];
const PATHS = PROJECT.map((x) => x.id);

// Every setting: flow.json's, the runner's and the project's, each { id, value, does }.
const all = () => def.settings.concat(RUNNER, PROJECT);

// The default weights: the `order` setting is "the weights in section 4", the terms of flow.json's order.
function defaultWeights() {
  const out = {};
  for (const queue of Object.keys(def.pull)) {
    out[queue] = {};
    for (const t of def.order[def.pull[queue].order].terms) out[queue][t.id] = t.weight;
  }
  return out;
}

function defaults() {
  const out = {};
  for (const s of all()) out[s.id] = s.id === 'order' ? defaultWeights() : s.value;
  return out;
}

// A duration like "1 h", "30 min" or a number of hours, in minutes.
function minutes(value) {
  if (typeof value === 'number') return value * 60;
  const m = /^\s*(\d+(?:\.\d+)?)\s*(h|hours?|min|minutes?|m|d|days?)\s*$/.exec(String(value));
  if (!m) throw new Error(`the duration "${value}" is not understood; expected a number and h, min or d; remedy: write it like "1 h"`);
  const n = Number(m[1]);
  return m[2].startsWith('h') ? n * 60 : m[2].startsWith('d') ? n * 1440 : n;
}

function check(id, value, dflt) {
  if (id === 'order') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error(`the setting order is ${JSON.stringify(value)}; expected a map of queues to term weights; remedy: write order: { work: { behind: 3 } }`);
    }
    const out = JSON.parse(JSON.stringify(dflt));
    for (const [queue, terms] of Object.entries(value)) {
      if (!out[queue]) throw new Error(`the setting order names the queue "${queue}"; expected one of ${Object.keys(out).join(', ')}; remedy: name a queue of flow.json's pull`);
      for (const [term, w] of Object.entries(terms || {})) {
        if (!(term in out[queue])) throw new Error(`the setting order.${queue} names the term "${term}"; expected one of ${Object.keys(out[queue]).join(', ')}; remedy: a new term is a change to the tool, not a setting`);
        if (typeof w !== 'number' || w < 0) throw new Error(`the weight order.${queue}.${term} is ${JSON.stringify(w)}; expected a number of 0 or more; remedy: write a number`);
        out[queue][term] = w;
      }
    }
    return out;
  }
  if (PATHS.includes(id)) {
    if (typeof value !== 'string' || /^\//.test(value) || value.split('/').includes('..')) {
      throw new Error(`the setting ${id} is ${JSON.stringify(value)}; expected a path inside the project, like "tools/setup.sh"; remedy: write the path from the project's root`);
    }
    return value;
  }
  if (typeof dflt === 'number' && (typeof value !== 'number' || value < 0)) {
    throw new Error(`the setting ${id} is ${JSON.stringify(value)}; expected a number like the default ${dflt}; remedy: write a number`);
  }
  if (id === 'lease') {
    minutes(value);
    return value;
  }
  if (typeof dflt === 'string' && typeof value !== 'string') {
    throw new Error(`the setting ${id} is ${JSON.stringify(value)}; expected text like the default "${dflt}"; remedy: write text`);
  }
  return value;
}

// The settings, from the project's section (a map, or null for none). `from` names where the section is.
// Answers { values, source: { id: 'default' | from } }.
function resolve(section, from) {
  const dflt = defaults();
  const values = Object.assign({}, dflt);
  const source = {};
  for (const id of Object.keys(dflt)) source[id] = 'default';
  if (section == null) return { values, source, from: null };
  if (typeof section !== 'object' || Array.isArray(section)) {
    throw new Error(`the settings in ${from} are no map; expected key: value lines; remedy: write the settings as a map`);
  }
  for (const [id, v] of Object.entries(section)) {
    if (!(id in dflt)) {
      throw new Error(`${from} names the setting "${id}"; expected one of ${Object.keys(dflt).join(', ')}; remedy: remove it or fix its name (node flow.html settings)`);
    }
    values[id] = check(id, v, dflt[id]);
    source[id] = from;
  }
  return { values, source, from };
}

// The project's section from the texts of its files: se.yaml's `components.flow`, else flow.yaml, else none.
function fromFiles(files) {
  if (files['se.yaml'] != null) {
    const doc = yaml.parse(files['se.yaml']);
    const sec = doc && doc.components && doc.components.flow;
    if (sec != null) {
      // SE names the tool in the same section (PLAN.md, B2): source, channel, version and sha256 are no settings.
      const own = Object.assign({}, sec);
      for (const k of ['source', 'channel', 'version', 'sha256']) delete own[k];
      const inner = own.settings && typeof own.settings === 'object' ? own.settings : own;
      return resolve(inner, 'se.yaml components.flow');
    }
  }
  if (files['flow.yaml'] != null) return resolve(yaml.parse(files['flow.yaml']), 'flow.yaml');
  return resolve(null, null);
}

module.exports = { defaults, resolve, fromFiles, minutes, all, RUNNER, PROJECT };
