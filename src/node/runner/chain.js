// The chain (SPEC R7.a, R7.c): a run that hands a card in, stops on it or dies starts the next run at once; after
// failed_in_a_row failed runs in a row the chain stops, and the fallback start begins it again.
const { flowValue } = require('./settings.js');

// Whether the run starts the next one, and why. `runs` are the workflow's other runs, newest first, as GitHub
// lists them; `failed` says whether this run failed.
function chainOn(runs, failed, limit = flowValue('failed_in_a_row')) {
  const done = runs.filter((r) => r.status === 'completed').slice(0, limit - 1);
  if (failed && done.length === limit - 1 && done.every((r) => r.conclusion === 'failure')) {
    return { go: false, why: `${limit} runs failed in a row; the fallback start begins the chain again` };
  }
  return { go: true, why: 'the next card starts now' };
}

// Starts the next run of the same slot through `gh` (see rest.js): reads the workflow's last runs, then dispatches
// it. A run that handed nothing in and did not fail starts none. The fallback start also starts every other slot of
// `runs` (runner_runs, card #12); in a slot where one run waits already, GitHub keeps one waiting.
async function next(gh, { workflow, runId, ref, failed, slot = '0', chain = true, fallback = false, runs = 1 }) {
  let out = { go: false, why: 'no card was handed in' };
  if (chain || failed) {
    const listed = (await gh.runs(workflow)) || [];
    const others = listed.filter((r) => String(r.id) !== String(runId));
    out = chainOn(others, failed);
    if (out.go) await gh.dispatch(workflow, ref, { chained: 'true', slot: String(slot) });
  }
  const started = [];
  if (fallback) {
    for (let i = 0; i < runs; i += 1) {
      if (String(i) === String(slot)) continue;
      await gh.dispatch(workflow, ref, { slot: String(i) });
      started.push(i);
    }
  }
  return Object.assign(out, { started });
}

module.exports = { chainOn, next };
