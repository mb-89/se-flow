// The start check (the person, 21 Dec; PLAN.md "How the work runs", step 4): within start_check_min of starting a
// runner workflow, the integrator knows that it runs or what is wrong. GitHub shows a step's status and its
// annotations once the step ends, so each part of the runner's job is its own step and signs its state in an
// annotation whose title is the state (run.js `sign`). A release also writes the card's comment at once: that is the
// lasting record. `look` reads one run; `watch` looks again until the run is past its start, or the time is up;
// `start` starts a run for one card and watches it.
const { WORKFLOWS, RUNNER_STEPS } = require('./workflows.js');

// What a run is: on its way (queued, starting), going (started), or ended before or after the work.
const STATES = ['queued', 'starting', 'started', 'claim-lost', 'api-closed', 'sign-in-refused', 'budget-out', 'released', 'stopped', 'done'];
const GOING = ['queued', 'starting'];
// A step that failed without its sign: what it means.
const FAILED = { claim: 'claim-lost', 'sign-in': 'released', ack: 'released', work: 'stopped', 'hand-in': 'stopped' };

// GitHub gives a run a name (the workflow's, or the run-name) and a display_title (the run-name): read both.
const nameOf = (r) => `${r.name || ''} ${r.display_title || ''}`;

// The run a start names: its id, or the ask its name carries (run-name "flow-runner #<card> <ask>").
async function find(gh, run) {
  if (/^\d{6,}$/.test(String(run))) return gh.run(run);
  const runs = await gh.runs(WORKFLOWS.runner.file, 50);
  return runs.find((r) => nameOf(r).split(/\s+/).includes(String(run))) || null;
}

const cardOf = (r) => Number((/#(\d+)/.exec(nameOf(r)) || [])[1]) || null;
// The cards a run works: the runner's one, or those a sweep was given (run-name "flow-sweep <cards>").
const cardsOf = (r) => (nameOf(r).includes(WORKFLOWS.sweep.name) ? [...new Set((nameOf(r).match(/\b\d+\b/g) || []).map(Number))] : [cardOf(r)].filter(Boolean));

// One look at a run: { run, url, state, card, model, why, steps }.
async function look(gh, run) {
  const r = typeof run === 'object' ? run : await find(gh, run);
  if (!r) return { run: null, url: '', state: 'queued', card: null, model: '', why: 'no run of the runner carries that id or ask yet', steps: {} };
  const out = { run: r.id, url: r.html_url || '', state: 'queued', card: cardOf(r), model: '', why: '', steps: {} };
  if (['queued', 'waiting', 'requested', 'pending'].includes(r.status)) { out.why = `the run is ${r.status}`; return out; }
  const job = (await gh.jobs(r.id)).find((j) => j.name === 'run') || null;
  if (!job) { out.why = 'the run has no job yet'; return out; }
  for (const s of job.steps || []) {
    const part = RUNNER_STEPS.find((x) => x.name === s.name);
    if (part) out.steps[part.part] = s.conclusion || s.status;
  }
  // The run goes on for a moment after its work: a second job asks for the next look (workflows.js).
  const end = job.status === 'completed' ? job : r;
  // The signs, oldest first: the last one is the state.
  const signs = ((await gh.annotations(job.id)) || []).filter((a) => a.title === 'claimed' || STATES.includes(a.title));
  const last = signs[signs.length - 1];
  for (const a of signs) {
    const m = /\b(claude-[\w.-]*\w)/.exec(a.message || '');
    if (m) out.model = m[1];
  }
  if (last && last.title !== 'claimed') {
    out.state = last.title;
    out.why = last.message || '';
  } else {
    const failed = RUNNER_STEPS.find((x) => out.steps[x.part] === 'failure');
    if (failed) { out.state = FAILED[failed.part]; out.why = `the step ${failed.name} failed; the card's comments say why`; } else if (end.status === 'completed') { out.state = end.conclusion === 'success' ? 'done' : 'stopped'; out.why = `the run ended: ${end.conclusion}`; } else { out.state = 'starting'; out.why = last ? last.message : 'the run is on its way to the claim'; }
  }
  if (out.state === 'started' && end.status === 'completed') { out.state = end.conclusion === 'success' ? 'done' : 'stopped'; out.why = `the run ended: ${end.conclusion}`; }
  return out;
}

// Looks until the run is past its start (started, or ended), or `within` minutes are up. A run still on its way then
// is reported as not started.
async function watch(gh, run, { within = 3, every = 10, now = () => Date.now(), sleep = (s) => new Promise((r) => setTimeout(r, s * 1000)) } = {}) {
  const until = now() + within * 60000;
  for (;;) {
    const got = await look(gh, run);
    if (got.run && typeof run !== 'object') run = String(got.run);
    if (!GOING.includes(got.state)) return got;
    if (now() >= until) return Object.assign(got, { why: `not started within ${within} min: ${got.why}` });
    await sleep(every);
  }
}

// Starts a run for one card, with an ask, and watches it. GitHub may answer the start with the run's id; else the
// ask finds it.
async function start(gh, { card, ask, ref, dryRun = false, lift = false, within, every, now, sleep }) {
  const inputs = { card: String(card), ask };
  if (dryRun) inputs.dry_run = 'true';
  if (lift) inputs.lift = 'true';
  const answer = await gh.dispatch(WORKFLOWS.runner.file, ref, inputs);
  const id = answer && (answer.workflow_run_id || answer.id);
  const got = await watch(gh, id ? String(id) : ask, { within, every, now, sleep });
  return Object.assign({ ask }, got);
}

module.exports = { look, watch, start, find, cardsOf, STATES };
