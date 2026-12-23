// The start check (PLAN.md "How the work runs", step 4): `watch` reads a run's state from its steps and their signs;
// `start` starts a run for one card and watches it.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const w = require('../src/node/runner/watch.js');
const contract = require('../contract/run.js');

const cue = contract.cueBinary();
const STEPS = ['Claim', 'Sign in', 'Agent acknowledged', 'Work', 'Hand in'];

// A fake GitHub: one run, its job's steps (name -> conclusion or status), and its annotations.
function fakeGh({ status = 'in_progress', conclusion = null, steps = {}, signs = [], name = 'flow-runner #7 ab12cd' } = {}) {
  const calls = [];
  const run = { id: 1234567, name, status, conclusion, html_url: 'https://github.com/o/r/actions/runs/1234567' };
  return {
    calls,
    run: async (id) => { calls.push(['run', id]); return run; },
    runs: async () => [{ id: 999999, name: 'flow-runner #3 other' }, run],
    jobs: async () => [{ id: 42, name: 'run', steps: STEPS.filter((s) => s in steps).map((s) => ({ name: s, status: steps[s] === 'in_progress' ? 'in_progress' : 'completed', conclusion: steps[s] === 'in_progress' ? null : steps[s] })) }],
    annotations: async () => signs.map(([title, message]) => ({ title, message })),
    dispatch: async (wf, ref, inputs) => { calls.push(['dispatch', wf, ref, inputs]); return { workflow_run_id: 1234567 }; },
  };
}

test('R7.c: watch reads the state from the signs: claimed is on its way, started runs, with the card and the model', async () => {
  const going = await w.look(fakeGh({ steps: { Claim: 'success', 'Sign in': 'in_progress' }, signs: [['claimed', '#7 claimed, model claude-opus-5-5']] }), 'ab12cd');
  assert.deepStrictEqual([going.state, going.card, going.model, going.steps], ['starting', 7, 'claude-opus-5-5', { claim: 'success', 'sign-in': 'in_progress' }]);
  const started = await w.look(fakeGh({ steps: { Claim: 'success', 'Sign in': 'success', 'Agent acknowledged': 'success', Work: 'in_progress' }, signs: [['claimed', '#7 claimed, model claude-opus-5-5'], ['started', '#7 claimed, signed in, the agent runs on claude-opus-5-5']] }), '1234567');
  assert.deepStrictEqual([started.state, started.run, started.url], ['started', 1234567, 'https://github.com/o/r/actions/runs/1234567']);
  if (cue) assert.deepStrictEqual(contract.vet(cue, path.join(__dirname, '..', 'contract', 'flow.cue'), '#Watch', started), []);
});

test('R7.c: watch names why a run did not start: claim-lost, api-closed, a failed step without its sign, queued', async () => {
  const lost = await w.look(fakeGh({ status: 'completed', conclusion: 'failure', steps: { Claim: 'failure' }, signs: [['claim-lost', "#7 is not the runner's to take now: it has a lease"]] }), 'ab12cd');
  assert.deepStrictEqual([lost.state, lost.why], ['claim-lost', "#7 is not the runner's to take now: it has a lease"]);
  const closed = await w.look(fakeGh({ status: 'completed', conclusion: 'failure', steps: { Claim: 'success', 'Sign in': 'failure', 'Hand in': 'success' }, signs: [['claimed', 'x'], ['api-closed', 'the API credits are used up'], ['api-closed', '#7 released (api-closed): the API credits are used up']] }), 'ab12cd');
  assert.strictEqual(closed.state, 'api-closed');
  const silent = await w.look(fakeGh({ steps: { Claim: 'success', 'Sign in': 'failure' }, signs: [['claimed', 'x']] }), 'ab12cd');
  assert.deepStrictEqual([silent.state, silent.why], ['released', "the step Sign in failed; the card's comments say why"]);
  const queued = await w.look(fakeGh({ status: 'queued' }), 'ab12cd');
  assert.deepStrictEqual([queued.state, queued.why], ['queued', 'the run is queued']);
  const none = await w.look(fakeGh(), 'nosuchask');
  assert.deepStrictEqual([none.state, none.run], ['queued', null]);
  const done = await w.look(fakeGh({ status: 'completed', conclusion: 'success', steps: { Claim: 'success', 'Hand in': 'success' }, signs: [['claimed', 'x'], ['started', 'y'], ['done', '#7 handed in (design)']] }), 'ab12cd');
  assert.strictEqual(done.state, 'done');
});

test('R7.c: watch waits while the run is on its way, and says "not started" when start_check_min passes', async () => {
  let t = 0;
  const gh = fakeGh({ status: 'queued' });
  const r = await w.watch(gh, 'ab12cd', { within: 3, every: 10, now: () => t, sleep: async (s) => { t += s * 1000; } });
  assert.strictEqual(r.state, 'queued');
  assert.match(r.why, /^not started within 3 min: the run is queued$/);
  assert.strictEqual(t, 180000);
});

test('R7.c: start dispatches flow-runner.yml with the card and the ask, and watches the run GitHub names', async () => {
  const gh = fakeGh({ steps: { Claim: 'success', 'Sign in': 'success', 'Agent acknowledged': 'success' }, signs: [['started', '#7 claimed, signed in, the agent runs on claude-sonnet-5-5']] });
  const r = await w.start(gh, { card: 7, ask: 'ab12cd', ref: 'main', within: 3, sleep: async () => {} });
  assert.deepStrictEqual(gh.calls[0], ['dispatch', 'flow-runner.yml', 'main', { card: '7', ask: 'ab12cd' }]);
  assert.deepStrictEqual(gh.calls[1], ['run', '1234567']);
  assert.deepStrictEqual([r.ask, r.state, r.model], ['ab12cd', 'started', 'claude-sonnet-5-5']);
});

test('R5.o, R7.c: a run that was started a moment ago and that GitHub does not show yet is on its way; any other that is not there is an error', async () => {
  let early = 1;
  const json = (status, body) => new Response(JSON.stringify(body), { status });
  const door = () => require('../src/node/runner/rest.js').door('o/r', 'x', { wait: async () => {}, fetchImpl: async (url, init) => {
    if (init.method === 'POST') return json(200, { workflow_run_id: 7 });
    if (/runs\/7$/.test(url) && !early) return json(200, { id: 7, status: 'queued' });
    early = Math.max(0, early - 1);
    return json(404, { message: 'Not Found' });
  } });
  const gh = door();
  await gh.dispatch('check.yml', 'main', {});
  assert.strictEqual(await gh.run(7), null, 'too early');
  assert.strictEqual((await gh.run(7)).status, 'queued');
  early = 9;
  await assert.rejects(gh.run(7), /404/, 'it was there, and is gone');
  await assert.rejects(door().run(7), /404/, 'nobody started it here');
});

test('R7.c: watch finds a run by its ask where GitHub answers the workflow\'s name in name and the run\'s name in display_title', async () => {
  const gh = fakeGh({ status: 'queued' });
  gh.runs = async () => [{ id: 1234567, name: 'flow-runner', display_title: 'flow-runner #7 ab12cd', status: 'queued' }];
  const r = await w.look(gh, 'ab12cd');
  assert.deepStrictEqual([r.run, r.card], [1234567, 7]);
});

test('R7.c, R7.d: a run without a Claude sign-in is named so, not as done; the agent\'s job cannot say it', async () => {
  const gh = fakeGh({ status: 'completed', conclusion: 'success', steps: { Claim: 'success' }, signs: [['no-sign-in', 'x']] });
  const none = await w.look(gh, '1234567');
  assert.deepStrictEqual([none.state, none.why, none.signedIn], ['no-sign-in', 'no sign-in, took no card', false]);
  gh.jobs = async () => [{ id: 42, name: 'work', status: 'completed', conclusion: 'success', steps: [] }];
  assert.deepStrictEqual([(await w.look(gh, '1234567')).signedIn, (await w.look(fakeGh({ signs: [['claimed', 'x']] }), '1234567')).signedIn], [null, true]);
});
