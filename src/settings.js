// The settings (SPEC R9.c, R8.a): the defaults of flow.json, the runner's and the project's own, overridden by the
// project's section. The section is `components.flow` of `se.yaml` where it holds a setting, else the whole of `flow.yaml`, else none
// (src/node/project.js reads them). The person writes the project's values there, from the phone too; a repository
// variable is only an override (the runner's FLOW_<NAME>). Shared: runs in node and in the browser.
const def = require('./definition.js');
const yaml = require('./yaml.js');
const { TESTS } = require('./test-files.js');

// The runner's own values (SPEC R7), from SE's card-runner.yml, card_runner.py and card_batch.py. The project's
// section sets them like flow.json's settings; the runner reads a repository variable FLOW_<NAME> over it.
const RUNNER = [
  { id: 'runner_budget_usd', value: 50, does: 'The most one run may spend, in US dollars: a ceiling against a run that does not end. No agent is told it.' },
  { id: 'batch_budget_usd', value: 50, does: "The most one batch may spend, in US dollars: the sweep adds cards while the batch's estimate stays within it; the rest wait for the next sweep. No agent is told it." },
  { id: 'runner_effort', value: '', does: "The agent's effort; empty: the model's own." },
  { id: 'runner_base', value: 'main', does: 'The base branch: work starts from it and goes back into it.' },
  { id: 'runner_check', value: 'check.yml', does: "The workflow the base branch requires of a pull request. The workflows of a pull request that a workflow's token opens wait for a person's approval, so the runner starts it on the branch." },
  { id: 'runner_check_jobs', value: '', does: 'The jobs of runner_check that must be green, by their names: a list, like [check, "real (ubuntu-latest, 22)"], or a text with commas between them. Another job that is red holds up no merge, and the comment of the merge names it. Empty: the whole run must be green.' },
  { id: 'work_minutes', value: 300, does: "The minutes after which the tool ends the agent, so that the hand-in still has time: GitHub ends each job after 360 minutes. It is no failure of the card: a later run or a session goes on." },
  { id: 'start_check_min', value: 3, does: 'Minutes within which the integrator knows that a run works its issue, or why not (watch).' },
  { id: 'api_retry_min', value: 60, does: 'Minutes after the API took no work (api-closed) before propose lets one card through to it again, as a probe.' },
  { id: 'merge', value: 'on', does: 'on: the tool merges each blessed output by itself, once runner_check is green on it with the newest base (flow-merge). off: somebody merges by hand.' },
  { id: 'bless_frees', value: 'on', does: 'on: where the person blesses a design that says implementation_api: true, its mark with-person was of the design, and the runner may build it. off: the build waits for a session until somebody takes the mark off.' },
  { id: 'visible', value: '', does: `What a person sees: paths separated by spaces, with * and **; ! before one names what nobody sees, and the last that fits counts. Tests are never seen, whatever a path here says: ${TESTS.join(' ')}. An output with green checks that changes none of it, and no text in the code, is accepted without a yes. Empty: every output waits for one.` },
  { id: 'red_tests', value: 'off', does: 'on: a design brings its new tests as code blocks, and the tool runs them before anything is built: each must fail at its own check. off: a design needs no tests.' },
  { id: 'contracts', value: '', does: 'The files that hold the contracts of the project: a list, or a text with commas between them. A build that changes one names what it changes in D2 of its Design, or in a deviation. Empty: none.' },
  { id: 'shared_files', value: '', does: 'Files in which parts only register themselves, a list or a text with commas: two builds that both change one of them are no news. Empty: none.' },
  { id: 'after_merge', value: '', does: 'Workflows the tool starts on the base after each merge, separated by spaces, like pages.yml: a push by the tool starts none by itself. Empty: none.' },
  { id: 'day_budget_usd', value: 50, does: 'The most the runs may cost in any 24 hours, in US dollars, before the round starts no more: sessions take the cards then, until the oldest cost is a day old. A run it starts gets at most what is left. A run by hand is not held back. 0: no ceiling.' },
  { id: 'batch_rounds', value: 3, does: 'Rounds per batch request: the first round and the retry rounds of the refused answers.' },
  { id: 'batch_poll_s', value: 60, does: 'Seconds between two polls of a batch.' },
  { id: 'batch_wait_min', value: 330, does: 'Minutes a job waits for its batch; then it keeps the state file, and the next sweep goes on.' },
  { id: 'batch_model', value: require('./model.js').TIERS.opus, does: 'The model of the batch sweep.' },
  { id: 'batch_effort', value: 'medium', does: 'The effort of the batch sweep.' },
];

// The project's own values: files of the project, as paths inside it. Empty: none.
const PROJECT = [
  { id: 'trace', value: '', does: "The project's trace file (JSON: { facets: { <unit>: <sentence> } }; SE: ch6/i2/trace65.json). Optional: levels, the steps from a requirement up to its value, and items, each { kind, title, text, why, path, up, way, every, quality, implied }: up names the items it serves, way is the one item on each step above a requirement, every marks what holds for every card, quality is the ISO quality of a quality requirement, and implied marks a value that a story serves without naming it; the page draws from them what a card is for. check, new, push, the gate and the runner's hand-in refuse a card that serves a facet the trace lacks." },
  { id: 'streams', value: '', does: "The project's file of its streams (YAML: streams: { <id>: { title, elements: [..] } }; SE: ch6/i2/streams.yaml). An issue is in the stream that names its element. The command streams says when each one ends. Empty: the group of an issue is its stream." },
  { id: 'requirements', value: '', does: "The project's file of requirements, for a design that starts by the rule (by_rule): it must serve one that exists. Empty: SPEC.md or requirements.md at the root. A project with a trace needs none." },
  { id: 'records', value: '', does: "The project's decision records: Markdown files, separated by spaces (SE: ch5/i2/records.md). A record is a heading ### DEC-<id> with a bullet Applies to. A design then names each record that applies to it, as kept or replaced. Empty: no design is asked." },
  { id: 'agent_setup', value: '', does: "A script the runner runs before the agent, as sh <checkout>/<script> <checkout> (SE: tools/cloud-setup.sh). Empty: nothing runs." },
];
// What stands between the tool and the issues: only the project's file says it, no variable of a workflow.
const CONNECTION = [
  { id: 'connection', value: 'github', does: 'On trial. none: the project has no GitHub issues. Its issues are text files in a folder beside it, nothing leaves the machine, and node flow.html local checks and merges.' },
];
const PATHS = PROJECT.map((x) => x.id);
// The paths of a setting that names several.
const filesOf = (value) => String(value || '').split(/\s+/).filter(Boolean);

// Every setting: flow.json's, the runner's and the project's, each { id, value, does }.
const all = () => def.settings.concat(RUNNER, PROJECT, CONNECTION);

// The default weights: the `order` setting is "the weights in section 5", the terms of flow.json's work order. The order of
// the person's queue has none (src/order.js).
const defaultWeights = () => ({ work: Object.fromEntries(def.order.work.terms.map((t) => [t.id, t.weight])) });

function defaults() {
  const out = {};
  for (const s of all()) out[s.id] = s.id === 'order' ? defaultWeights() : s.value;
  return out;
}

// The settings of text that may be a list of texts.
const LISTS = ['runner_check_jobs', 'contracts', 'shared_files'];
// The settings that take one of two words, and those that take a word, or paths and groups (src/design-rule.js `narrowed`). A path has a
// slash, a star or a dot: a bare word is a slip.
const SWITCHES = ['merge', 'design_look', 'red_tests', 'batch', 'bless_frees'];
const NARROWED = ['by_rule', 'provisional'];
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
    if (typeof value !== 'string' || filesOf(value).some((p) => /^\//.test(p) || p.split('/').includes('..'))) {
      throw new Error(`the setting ${id} is ${JSON.stringify(value)}; expected a path inside the project, like "tools/setup.sh"; remedy: write the path from the project's root`);
    }
    return value;
  }
  if (typeof dflt === 'number' && (typeof value !== 'number' || value < 0)) {
    throw new Error(`the setting ${id} is ${JSON.stringify(value)}; expected a number like the default ${dflt}; remedy: write a number`);
  }
  if (LISTS.includes(id) && Array.isArray(value) && value.every((x) => typeof x === 'string')) return value;
  if (typeof dflt === 'string' && typeof value !== 'string') {
    throw new Error(`the setting ${id} is ${JSON.stringify(value)}; expected text like the default "${dflt}"; remedy: write text`);
  }
  if (SWITCHES.includes(id) && !['on', 'off'].includes(value)) throw new Error(`the setting ${id} is ${JSON.stringify(value)}; expected on or off; remedy: write one of the two`);
  if (id === 'connection' && !['github', 'none'].includes(value)) throw new Error(`the setting connection is ${JSON.stringify(value)}; expected github or none; remedy: write one of the two`);
  if (NARROWED.includes(id) && !['on', 'off'].includes(value.trim())) {
    const slip = filesOf(value).find((p) => !/[/*.]|^!?group:./.test(p));
    if (slip) throw new Error(`the setting ${id} names ${JSON.stringify(slip)}; expected on, off, or paths and groups with spaces between them, like !src/api/ !group:ER1; remedy: write one of these; a folder ends with /`);
  }
  return value;
}

// The settings, from the project's section (a map, or null for none). `from` names where the section is.
// Settings the tool read once and reads no more (the integrator starts each run; a claim ends with its owner): a project's section may
// still hold them; they are left out, and setup names them for removal.
const RETIRED = ['runs_per_hour', 'integrator_check_min', 'lease', 'runner_switch', 'box_preference', 'fallback_start', 'failed_in_a_row', 'runner_runs', 'loop_free_workers', 'integrator_fire_url', 'ring_cooldown_s', 'heartbeat_s'];

// Answers { values, source: { id: 'default' | from }, retired: [ids the section names and the tool reads no more] }.
function resolve(section, from) {
  const dflt = defaults();
  const values = Object.assign({}, dflt);
  const source = {};
  for (const id of Object.keys(dflt)) source[id] = 'default';
  const retired = [];
  if (section == null) return { values, source, from: null, retired };
  if (typeof section !== 'object' || Array.isArray(section)) {
    throw new Error(`the settings in ${from} are no map; expected key: value lines; remedy: write the settings as a map`);
  }
  for (let [id, v] of Object.entries(section)) {
    if (RETIRED.includes(id)) { retired.push(id); continue; }
    if (!(id in dflt)) {
      throw new Error(`${from} names the setting "${id}"; expected one of ${Object.keys(dflt).join(', ')}; remedy: remove it or fix its name (node flow.html settings)`);
    }
    // The person's queue had weights once.
    if (id === 'order' && v && v.review) { retired.push('order.review'); delete (v = { ...v }).review; }
    values[id] = check(id, v, dflt[id]);
    source[id] = from;
  }
  return { values, source, from, retired };
}

// The project's section from the texts of its files: se.yaml's `components.flow`, else flow.yaml, else none. An entry that only pins
// the tool holds no settings, so it hides no flow.yaml.
const PIN = ['source', 'channel', 'version', 'sha256'];
function section(se, files) {
  // SE names the tool in the same section: the pin is no setting.
  const own = Object.assign({}, se && se.components && se.components.flow);
  for (const k of PIN) delete own[k];
  if (Object.keys(own).length) {
    const inner = own.settings && typeof own.settings === 'object' ? own.settings : own;
    return resolve(inner, 'se.yaml components.flow');
  }
  if (files['flow.yaml'] != null) return resolve(yaml.parse(files['flow.yaml']), 'flow.yaml');
  return resolve(null, null);
}

// The deadline that `se cfg set plan.deadline` wrote, as text, or ''. SE takes the key dotted or nested, and the value plain or beside its why.
function deadlineOfSE(se) {
  let v = (((se || {}).components || {}).se || {}).config;
  v = v && v.work;
  if (v) v = v['plan.deadline'] !== undefined ? v['plan.deadline'] : (v.plan || {}).deadline;
  if (v && typeof v === 'object') v = v.value;
  return v == null ? '' : String(v);
}

// Whether settings files that `fromFiles` refused name another connection than GitHub, however it is written: then nothing may ask GitHub. A file that
// can be read is read; one that cannot counts with each line outside a comment. Of se.yaml only what stands in a section flow is the tool's.
const NAMES_IT = /\bconn?ection\b/i, IN_WORDS = /^\s*conn?ection\s*[:=]?\s*none\b/i;
function namesOther(files) {
  const other = (v) => (v && typeof v === 'object' ? Object.entries(v).some(([k, x]) => (NAMES_IT.test(k) && x !== 'github') || other(x)) : IN_WORDS.test(v));
  const flows = (v) => (v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => [...(/\bflow\b/i.test(k) ? [x] : []), ...flows(x)]) : []);
  return Object.entries(files).some(([name, text]) => {
    let map;
    try { map = yaml.parse(text); } catch (e) {
      const lines = String(text).split(/\r?\n/).map((l) => l.replace(/(^|\s)#.*$/, ''));
      return (name !== 'se.yaml' || lines.some((l) => /\bflow\b/i.test(l))) && lines.some((l) => NAMES_IT.test(l) && !/\bconnection["']?\s*:\s*["']?github\b/.test(l));
    }
    return name === 'se.yaml' ? flows(map).some(other) : other(map);
  });
}

// The settings from the texts of the project's files. The deadline of the section goes before SE's.
function fromFiles(files) {
  const se = files['se.yaml'] == null ? null : yaml.parse(files['se.yaml']);
  const s = section(se, files);
  if (s.values.connection !== 'none' && files['flow.yaml'] != null && s.from && s.from !== 'flow.yaml') {
    // That file does not count, and may be of another tool: only its word about the connection matters.
    let there = {};
    try { there = yaml.parse(files['flow.yaml']) || {}; } catch (e) { if (namesOther({ 'flow.yaml': files['flow.yaml'] })) there = { connection: 'none' }; }
    if (there.connection === 'none') throw new Error('flow.yaml says connection: none, and the section flow in se.yaml counts, which does not say it; expected one of them to hold the settings; remedy: write connection: none into se.yaml, or take that section out');
  }
  const theirs = s.source.deadline === 'default' && deadlineOfSE(se);
  if (theirs) { s.values.deadline = theirs; s.source.deadline = 'se.yaml plan.deadline'; }
  // Work ahead of the yes needs a shared branch, which only a project on GitHub has yet.
  if (s.values.connection === 'none') { s.values.provisional = 'off'; s.source.provisional = 'connection: none'; }
  return s;
}

module.exports = { namesOther, filesOf, defaults, resolve, fromFiles, all, RUNNER, PROJECT, RETIRED };
