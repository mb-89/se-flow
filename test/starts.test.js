// What a round starts (SPEC R6.g, R7.g, R7.i): src/node/round.js and src/node/runner/tries.js, on cards in memory, a GitHub that keeps its runs,
// and a clock that the test moves.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { round } = require('../src/node/round.js');
const { ASK } = require('../src/node/runner/tries.js');
const w = require('../src/node/runner/watch.js');
const workflows = require('../src/node/runner/workflows.js');
const { WORDS, API_CLOSED, mark } = require('../src/api.js');
const def = require('../flow.json');
const settingsOf = require('../src/node/runner/settings.js');
const https = require('../src/node/https.js');
const { mk, issue, world } = require('./helpers.js');
const { tmp } = require('./tmp.js');

const MIN = 60000;
const HOUR = 60 * MIN;
const T0 = Date.parse('2026-12-21T10:00:00Z');
const iso = (t) => new Date(t).toISOString();
const BOT = { author_association: 'NONE', user: { login: 'github-actions[bot]' } };
const said = (body, t) => Object.assign({ body, created_at: iso(t) }, BOT);
const person = (body, t) => ({ body, created_at: iso(t), author_association: 'OWNER', user: { login: 'me' } });

// What a run writes that gives its card back; `kind`: src/node/runner/verdict.js.
const released = (run, t, kind = 'platform') => said(`${WORDS.released} (${kind}): no answer. The card is back in its queue.\n\nCost: not reported. Run: https://github.com/o/r/actions/runs/${run.id}\n\n${mark(kind)}`, t);

// A repository: cards (the arguments of mk), its settings, and its runs. Each start becomes a run on its way.
function repository(cards, section = {}) {
  const r = { now: T0, runs: { 'flow-runner.yml': [], 'flow-sweep.yml': [], 'flow-merge.yml': [] }, started: [], looks: 0, notes: new Map(), cards };
  r.add = (file, name, t, status = 'completed') => { const run = { id: 1000 + r.runs['flow-runner.yml'].length + r.runs['flow-sweep.yml'].length, name, created_at: iso(t), status }; r.runs[file].unshift(run); return run; };
  // The lists of issues and comments that the look reads past the plan: `issues` by label, `costs` as comments.
  r.issues = [];
  r.costs = [];
  r.gh = {
    api: async (method, p, body) => {
      if (method === 'POST') { r.costs.push(Object.assign({ on: Number(p.split('/')[4]) }, said(body.body, r.now))); return {}; }
      if (/issues\/comments\?since=/.test(p)) return /page=1$/.test(p) ? r.costs : [];
      if (!/labels=/.test(p)) return [];
      const label = /labels=([^&]*)/.exec(decodeURIComponent(p))[1].split(',').pop();
      return r.issues.filter((i) => i.labels.some((l) => l.name === label));
    },
    runs: async (file) => r.runs[file].map((x) => ({ ...x })),
    dispatch: async (file, ref, inputs) => {
      if (file === 'flow-merge.yml') { r.add(file, 'flow-merge', r.now, 'queued'); return; }
      const name = file === 'flow-sweep.yml' ? `flow-sweep ${inputs.cards}` : `flow-runner #${inputs.card} ${inputs.ask}`;
      const run = r.add(file, name, r.now, 'queued');
      r.started.push({ file, ref, inputs, at: r.now, run });
      return { workflow_run_id: run.id };
    },
  };
  r.gh.signedIn = async () => true;
  r.sessions = [];
  r.deps = { watchdog: async () => { r.looks += 1; return []; }, claimOf: async () => ({ held: false, owner: '' }) };
  // One round; it answers with its lines. The sessions it asks for stand in r.sessions, and nobody starts them.
  r.look = async (more = {}) => {
    const cards = r.cards.map(([n, labels, o]) => mk(n, labels, { ...o, comments: [...((o || {}).comments || []), ...(r.notes.get(n) || [])] }));
    const settings = settingsOf.load({}, { max_workers: 3, ...section });
    let state = {};
    const a = await round({ repo: 'o/r', gh: { ...r.gh, ...more }, deps: { ...r.deps, read: async () => ({ repo: 'o/r', cards, plan: world(cards, section).plan }) }, settings, store: { get: () => state, set: (x) => { state = x; } }, me: 'me', now: () => r.now });
    r.sessions = a.start.map((x) => [x.card, x.why]);
    return [...a.did, ...a.tell, a.waits].join('\n');
  };
  r.note = (n, c) => r.notes.set(n, [...(r.notes.get(n) || []), c]);
  r.numbers = () => r.started.map((s) => s.inputs.card || s.inputs.cards);
  return r;
}
const blessed = { comments: [person('Blessed by the integrator', T0 - 5 * HOUR)] };
const build = (n) => [n, ['se:input-blessed'], blessed];

const why = (r, n) => (r.sessions.find((x) => x[0] === n) || [])[1] || '';

test('R6.g, R7.d: a round decides the box of each card: a run, the batch or a session, at most max_workers of a kind, and no second start for a card', async () => {
  const r = repository([build(1), build(2), build(3), build(4), [5, []], [6, []], [7, ['se:with-person']], [8, ['se:wait-input']]]);
  const text = await r.look();
  const runs = r.started.filter((s) => s.inputs.card).map((s) => s.inputs.card);
  assert.deepStrictEqual(r.numbers().filter((x) => / /.test(x)), ['5 6'], 'the designs in one sweep');
  assert.strictEqual(r.started[0].inputs.ask, ASK);
  assert.deepStrictEqual([runs.length, r.sessions.length], [2, 3], 'the cards of either box are split evenly; card 7 needs a session');
  assert.deepStrictEqual([...runs.map(Number), ...r.sessions.map((x) => x[0])].sort(), [1, 2, 3, 4, 7], 'each card once');
  assert.match(text, /Started a run for AB1\.2 \(#\d\) \(run \d+\)\./);
  await r.look();
  assert.strictEqual(new Set(r.numbers()).size, r.started.length, 'no second run for a card, and no second sweep');
  assert.ok(r.started.filter((s) => s.inputs.card).length <= 3);
});

test('R6.g: a start that GitHub refuses holds back no other start, and the round says what it refused', async () => {
  const r = repository([[5, []], [6, []], build(1), build(2)]);
  const { dispatch } = r.gh;
  r.gh.dispatch = async (file, ...a) => { if (file === 'flow-sweep.yml') throw new Error('GitHub refuses it (403): the workflow is disabled'); return dispatch(file, ...a); };
  assert.match(await r.look(), /one sweep of AB1\.2 \(#5\), AB1\.2 \(#6\) did not start: GitHub refuses it \(403\): the workflow is disabled/);
  assert.deepStrictEqual([r.numbers(), r.sessions.map((x) => x[0])], [['1'], [2]]);
});

test('R6.g, R7.d: with no sign-in, with no workflows, or with the API closed, every card goes to a session', async () => {
  const unsigned = repository([build(1), [2, []]]);
  assert.match(await unsigned.look({ signedIn: async () => false }), /No run starts now, and sessions take the issues: it has no sign-in/);
  const none = repository([build(1), [2, []]]);
  await none.look({ runs: async () => { throw Object.assign(new Error('Not Found'), { status: 404 }); } });
  for (const r of [unsigned, none]) assert.deepStrictEqual([r.started.length, r.looks, r.sessions.map((x) => x[0]).sort()], [0, 1, [1, 2]]);
});

// Lets the repository live: each run ends after `minutes`, with what `ends` writes on its card, and a round follows.
async function live(r, minutes, ends, limit = 500) {
  await r.look();
  for (let i = 0; i < limit; i += 1) {
    const run = [...r.started].map((s) => s.run).filter((x) => x.status !== 'completed').sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))[0];
    if (!run) return i;
    r.now = Math.max(r.now, Date.parse(run.created_at) + minutes * MIN);
    run.status = 'completed';
    for (const n of w.cardsOf(run)) ends(n, run);
    await r.look();
  }
  return limit;
}

test('R7.g: no loop without an end: runs that bring nothing are not started again, whatever they leave on the card', async () => {
  const cards = [build(1), build(2), [3, []], [4, []]];
  const kinds = {
    'nothing at all (claim-lost, a dry run)': () => {},
    'a release, of a run of minutes': (r) => (n, run) => r.note(n, released(run, r.now)),
  };
  for (const [what, ends] of Object.entries(kinds)) {
    const r = repository(cards);
    await live(r, 5, ends(r) || (() => {}));
    assert.strictEqual(r.started.length, 3, `${what}: each card once, the designs in one sweep`);
  }
  // Runs longer than an hour: the second release ends it.
  const slow = repository(cards);
  await live(slow, 70, kinds['a release, of a run of minutes'](slow));
  assert.deepStrictEqual(slow.numbers().sort(), ['1', '1', '2', '2', '3 4', '3 4']);
  await slow.look();
  assert.match(why(slow, 1), /2 runs gave it back/);
  // A word of the person, or a hand-in, opens the card again.
  slow.notes.get(1).push(person('Try again: the network is back.', slow.now));
  await slow.look();
  assert.strictEqual(slow.numbers().filter((n) => n === '1').length, 3);
});

// Looks once an hour, as the schedule does; each run ends after two minutes, with what `ends` does.
async function hours(r, n, ends = () => {}) {
  for (let i = 0; i < n; i += 1) {
    await live(r, 2, ends);
    r.now += HOUR;
  }
}

test('R7.g: a run that dies before its claim leaves no comment, and is no reason to start its card for ever', async () => {
  const r = repository([build(1), build(2), [3, []]]);
  await hours(r, 48);
  assert.deepStrictEqual(r.numbers().sort(), ['1', '1', '2', '2', '3', '3']);
  await r.look();
  assert.match(why(r, 1), /2 runs gave it back/);
  r.note(1, person('The branch main is there now.', r.now));
  await r.look();
  assert.strictEqual(r.numbers().filter((n) => n === '1').length, 3);
});

test('R7.g: an address in the words of the agent hides no run that gave the card back', async () => {
  const url = (id) => `Run: https://github.com/o/r/actions/runs/${id}`;
  const forged = {
    'before the address of the run': (run) => `the agent program ended (boom. ${url(9)}).\n\n${url(run.id)}`,
    'after it, with the claim': (run) => `the batch gave no card that fits.\n\n${url(run.id)}\n\n| OP1 | ${url(9)} |`,
  };
  for (const [what, text] of Object.entries(forged)) {
    const r = repository([build(1)]);
    await hours(r, 6, (n, run) => {
      if (/claim/.test(what)) r.note(n, said(`Claimed by the runner (design).\n\n<!-- flow:claim {"owner":"run:${run.id}/1"} -->`, r.now - MIN));
      r.note(n, said(`${WORDS.released} (platform): ${text(run)}`, r.now));
    });
    assert.deepStrictEqual(r.numbers(), ['1', '1'], what);
  }
});

test('R7.g: a dry run counts against no card, and one run counts once, however often it says that it gave the card back', async () => {
  const r = repository([build(1)]);
  for (const t of [5, 4, 3]) r.add('flow-runner.yml', 'flow-runner #1 a dry run', T0 - t * HOUR + MIN);
  const run = r.add('flow-runner.yml', 'flow-runner #1 b', T0 - 2 * HOUR);
  for (const t of [1, 1]) r.note(1, released(run, T0 - t * HOUR));
  await r.look();
  assert.deepStrictEqual(r.numbers(), ['1']);
  assert.match(workflows.runner(), /run-name: .*dry run/);
});

test('R7.g: the sweeps that go on with one batch are one try; a batch the API refused is none', async () => {
  const url = (run) => `https://github.com/o/r/actions/runs/${run.id}`;
  const chain = (r, end) => {
    const runs = [9, 8, 7].map((h) => r.add('flow-sweep.yml', 'flow-sweep 1', T0 - h * HOUR));
    r.note(1, said(`Claimed by the runner's sweep (${url(runs[0])}), for one batch.`, T0 - 9 * HOUR + MIN));
    r.note(1, end(runs[2], T0 - 6 * HOUR));
  };
  const r = repository([[1, []]]);
  chain(r, (run, t) => said(`${WORDS.released}: the batch gave no card that fits.\n\nCost: $1.00. Run: ${url(run)}`, t));
  await hours(r, 3);
  assert.deepStrictEqual(r.numbers(), ['1'], 'a second try, and no third');
  const none = repository([[1, []]]);
  chain(none, (run, t) => said(`${WORDS.released} (sign-in): refused. The batch was not taken.\n\nRun: ${url(run)}\n\n${mark('sign-in')}`, t));
  await hours(none, 3);
  assert.deepStrictEqual(none.numbers(), ['1', '1']);
});

test('R7.g: a card whose run a person cancelled is not started by itself', async () => {
  for (const after of [5, 70]) {
    const r = repository([build(1), [2, []]]);
    await r.look();
    r.now += after * MIN;
    for (const { run } of r.started) { Object.assign(run, { status: 'completed', conclusion: 'cancelled' }); r.note(w.cardsOf(run)[0], released(run, r.now)); }
    await hours(r, 5);
    assert.deepStrictEqual(r.numbers().sort(), ['1', '2'], `cancelled after ${after} min`);
    await r.look();
  assert.match(why(r, 1), /its run was cancelled/);
  }
});

test('R7.g, R7.d: a sign-in the API refuses, and a setup that fails, count against no card: one card tries, and the work goes on once it works', async () => {
  for (const kind of ['sign-in', 'setup']) {
    const r = repository(Array.from({ length: 8 }, (_, i) => build(i + 1)));
    await hours(r, 24, (n, run) => r.note(n, released(run, r.now, kind)));
    assert.ok(r.started.length < 30, `${kind}: ${r.started.length} runs in a day`);
    r.started.length = 0;
    await hours(r, 6, (n, run) => { r.note(n, said(`${WORDS.handedIn} (build). Run: https://github.com/o/r/actions/runs/${run.id}`, r.now)); r.cards = r.cards.map((c) => (c[0] === n ? [n, ['se:wait-output']] : c)); });
    assert.strictEqual(new Set(r.numbers()).size, 8, `${kind}: every card, with no word of a person`);
  }
});

test('R7.d, R7.g: the card that tries a closed API is one that may start', async () => {
  const shut = said(`${WORDS.apiClosed}: the API credits are used up. The card is back in its queue.\n\n${mark(API_CLOSED)}`, T0 - 3 * HOUR);
  const back = [1, 2].map((id) => released({ id }, T0 - (6 - id) * HOUR));
  const r = repository([[1, ['se:input-blessed', 'se:urgent'], { comments: [person('Blessed by the integrator', T0 - 9 * HOUR), ...back] }], [2, ['se:input-blessed'], { comments: [...blessed.comments, shut] }], build(3)]);
  const text = await r.look();
  assert.match(why(r, 1), /2 runs gave it back/);
  assert.strictEqual(r.started.length, 1, text);
  assert.match(text, /as the probe of the API/);
});

test('R7.g: a card handed in and blessed within the hour goes on; one whose run brought nothing waits for an hour', async () => {
  const r = repository([[1, ['se:input-blessed'], { comments: [said('Handed in by the runner.', T0 - 10 * MIN), person('Blessed by the integrator', T0 - 5 * MIN)] }], [2, ['se:input-blessed'], { comments: [person('Blessed by the integrator', T0 - 50 * MIN)] }]]);
  r.add('flow-runner.yml', 'flow-runner #1 a', T0 - 30 * MIN);
  r.add('flow-runner.yml', 'flow-runner #2 b', T0 - 20 * MIN);
  await r.look();
  assert.match(why(r, 2), /its run of the last hour brought nothing/);
  assert.deepStrictEqual(r.numbers(), ['1']);
});

test('R7.g, R7.d: while the API takes no work one card tries it after api_retry_min, and a closed API never counts against a card', async () => {
  const shut = (t) => said(`${WORDS.apiClosed}: the API credits are used up. The card is back in its queue.\n\n${mark(API_CLOSED)}`, t);
  const r = repository([[1, ['se:input-blessed'], { comments: [...blessed.comments, shut(T0 - 5 * HOUR + 1), shut(T0 - 3 * HOUR), shut(T0 - 30 * MIN)] }], build(2)]);
  await r.look();
  assert.strictEqual(r.started.length, 0, 'closed for half an hour');
  r.now += 31 * MIN;
  assert.match(await r.look(), /as the probe of the API/);
  assert.strictEqual(r.started.length, 1);
});

test('R7.g: nothing but a round, a person and the gate\'s look at a changed card starts a workflow', () => {
  const on = (text) => /^on:\n([\s\S]*?)\n\n/m.exec(text)[1];
  assert.deepStrictEqual(Object.keys(workflows.WORKFLOWS), ['runner', 'sweep', 'gate', 'merge', 'branches']);
  for (const id of Object.keys(workflows.WORKFLOWS)) {
    const text = workflows[id]();
    const events = on(text).match(/^ {2}\w+/gm).map((x) => x.trim());
    assert.deepStrictEqual(events, id === 'gate' ? ['issues'] : ['workflow_dispatch'], id);
    assert.doesNotMatch(text, /cron|schedule:|\/dispatches|flow-next/, id);
  }
  assert.doesNotMatch(workflows.gate(), /actions: write/, 'the gate may start nothing');
  assert.ok(workflows.RETIRED.includes('flow-next.yml'), 'setup names the old file for removal');
});

test('R7.g, R7.c: the run is over for watch when its work is, not when the last job has asked for the next look', async () => {
  const run = { id: 1234567, name: 'flow-runner #7 by-itself', status: 'in_progress', conclusion: null };
  const gh = { run: async () => run, jobs: async () => [{ id: 1, name: 'run', status: 'completed', conclusion: 'success', steps: [] }, { id: 2, name: 'next', status: 'in_progress' }], annotations: async () => [{ title: 'started', message: 'x' }] };
  assert.strictEqual((await w.look(gh, '1234567')).state, 'done');
  assert.deepStrictEqual([w.cardsOf(run), w.cardsOf({ name: 'flow-sweep 12 14' })], [[7], [12, 14]]);
});

// The command `run --job <name>` as the workflow runs it, on a GitHub behind the one door: { code, said, calls }.
async function job(name, { cards, comments = {}, events = {}, down = /^$/, env = {}, event: ev, args = [] }) {
  const calls = [];
  const issues = cards.map(([n, labels, more]) => ({ ...issue(n, labels, more), comments: (comments[n] || []).length }));
  const got = (p) => {
    const one = /issues\/(\d+)\/?(comments|events)?/.exec(p);
    if (one) return one[2] ? (one[2] === 'events' ? events : comments)[one[1]] || [] : issues.find((i) => i.number === Number(one[1]));
    if (/actions\/workflows\/.*\/runs/.test(p)) return { workflow_runs: [] };
    return /labels=se%3Apackage/.test(p) ? issues : [];
  };
  const fetch = async (url, init) => {
    calls.push(`${init.method} ${url.replace(/^.*\/repos\/o\/r\//, '')}${init.body ? ` ${init.body}` : ''}`);
    if (down.test(url)) return { status: 404, ok: false, headers: { get: () => null }, text: async () => '{"message":"Not Found"}' };
    return { status: 200, ok: true, headers: { get: () => null }, text: async () => (init.method === 'GET' ? JSON.stringify(got(url)) : '') };
  };
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'flow.yaml'), 'max_workers: 3\n');
  fs.writeFileSync(path.join(dir, 'event.json'), JSON.stringify(ev || {}));
  const mine = { GH_TOKEN: 't', ANTHROPIC_API_KEY: 'k', GITHUB_REPOSITORY: 'o/r', GITHUB_REF_NAME: 'main', GITHUB_RUN_ID: '77', GITHUB_EVENT_NAME: ev ? 'issues' : 'workflow_dispatch', GITHUB_EVENT_PATH: path.join(dir, 'event.json'), FLOW_PROJECT: dir, FLOW_CACHE: 'off', GITHUB_STEP_SUMMARY: '', ...env };
  const before = { env: { ...process.env }, fetch: https.fetch, log: console.log };
  const said = [];
  Object.assign(process.env, mine);
  Object.assign(https, { fetch });
  console.log = (t) => said.push(t);
  try { return { code: await require('../src/commands/run.js').run(['--job', name, ...args]), said: said.join('\n'), calls }; } finally {
    console.log = before.log;
    https.fetch = before.fetch;
    for (const k of Object.keys(process.env)) if (!(k in before.env)) delete process.env[k];
    Object.assign(process.env, before.env);
  }
}

test('R7, R9.c: every reader of the settings gets each one, the weights too', () => {
  assert.deepStrictEqual(Object.keys(settingsOf.load({})).sort(), Object.keys(world([]).settings).sort());
  assert.strictEqual(settingsOf.load({}, { order: { work: { behind: 9 } } }).order.work.behind, 9);
});

test('R7.b: the run that a round started claims no card that got the mark with-person since', async () => {
  const r = await job('runner', { args: ['--step', 'claim'], cards: [[1, ['se:with-person']]], event: { inputs: { card: '1', ask: ASK } } });
  assert.deepStrictEqual([r.code, r.calls.filter((c) => !c.startsWith('GET'))], [1, []], r.said);
  assert.match(r.said, /marked se:with-person/);
});

// ---------- the merge, the day's money, and the waits for time alone ----------

const cost = (usd, t, on = 90) => Object.assign({ on }, said(`Handed in by the runner (build).\n\nAn agent wrote: Cost: $9999.00 of API credits.\n\nCost: $${usd.toFixed(2)} of API credits, 3 turns. Run: x`, t));
const waiting = (n, label, t, body = '') => ({ number: n, body, updated_at: iso(t), labels: ['se:package', label].map((name) => ({ name })) });

test('R5.o, R7.g: a look starts one merge where a yes waits, and no second one while it runs or while nothing has changed for an hour', async () => {
  const r = repository([build(1)]);
  const ends = (conclusion = 'success') => Object.assign(r.runs['flow-merge.yml'][0], { status: 'completed', conclusion, updated_at: iso(r.now) });
  await r.look();
  assert.strictEqual(r.runs['flow-merge.yml'].length, 0, 'nothing waits');
  r.issues = [waiting(5, 'se:output-blessed', T0 - MIN), waiting(6, 'se:wait-output', T0)];
  r.issues[1].labels.push({ name: 'se:parked' });
  assert.match(await r.look(), /Started flow-merge\. It merges what the person blessed, once its check is green: #5\.$/m);
  assert.match(await r.look(), /flow-merge is on its way: it looks at #5/);
  ends();
  r.now += 5 * MIN;
  assert.match(await r.look(), /has looked at #5, and neither the cards nor the settings nor the tool has changed since/);
  // A run that was killed has not looked at all: nobody may take the result for merged.
  r.runs['flow-merge.yml'][0].conclusion = 'cancelled';
  assert.match(await r.look(), /The last flow-merge ended early \(cancelled\)\. #5 has the yes and may not be merged yet: a new one starts by itself, an hour after that one began at the latest\./);
  r.runs['flow-merge.yml'][0].conclusion = 'success';
  r.issues.push(waiting(7, 'se:wait-output', r.now));
  assert.match(await r.look(), /It merges what the person blessed, once its check is green: #5\. It only looks at #7, which nobody has blessed: such an output waits for the person/, 'an output may need no yes: the merge judges it');
  ends();
  r.now += 61 * MIN;
  assert.match(await r.look(), /Started flow-merge/, 'what GitHub did not answer is tried again');
  // One that waits for the person is judged once, not each hour.
  r.issues = [r.issues[2]];
  ends();
  r.now += 90 * MIN;
  assert.match(await r.look(), /has looked at #7, and neither .* has changed since\. Not blessed yet: #7, so the merge waits for the person\./);
  ends('failure');
  assert.match(await r.look(), /Started flow-merge\. It only looks at #7/, 'a look that failed may not have come to it');
  r.runs['flow-merge.yml'].shift();
  ends();
  // New settings or a new tool on the base may judge it in another way: it is looked at again, once.
  const base = (files, status = 200) => ({ api: async (m, p) => { if (!/compare\//.test(p)) return r.gh.api(m, p); asked.push(p); if (status !== 200) throw Object.assign(new Error('gone'), { status }); return { files: files.map((filename) => ({ filename })) }; } });
  const asked = [];
  r.runs['flow-merge.yml'][0].head_sha = 'abc';
  assert.match(await r.look(base(['src/a.js', 'docs/flow.yaml'])), /has looked at #7, and neither/);
  assert.deepStrictEqual(asked, ['repos/o/r/compare/abc...main']);
  for (const files of [['flow.yaml'], ['se.yaml'], ['.flow/flow.html'], ['.github/workflows/flow-merge.yml'], Array(300).fill('x')]) {
    assert.match(await r.look(base(files)), /Started flow-merge\. It only looks at #7/, files[0]);
    r.runs['flow-merge.yml'].shift();
  }
  assert.match(await r.look(base([], 404)), /Started flow-merge/, 'the commit of the last look is gone');
  r.runs['flow-merge.yml'].shift();
  const vars = (t) => ({ ...base([]), variables: async () => [{ name: 'FLOW_HTML_URL', updated_at: iso(t) }, { name: 'OTHER', updated_at: iso(r.now) }] });
  assert.match(await r.look(vars(T0 - HOUR)), /nor the tool has changed since/);
  assert.match(await r.look(vars(r.now)), /Started flow-merge/, 'a repository variable names another tool or setting');
  r.runs['flow-merge.yml'].shift();
  const off = repository([build(1)], { merge: 'off' });
  r.issues = [waiting(5, 'se:output-blessed', r.now)];
  off.issues = r.issues;
  assert.doesNotMatch(await off.look(), /flow-merge/);
});

test('R7.i: a day that cost day_budget_usd starts no more runs: sessions take the cards, and the person hears it', async () => {
  const r = repository([build(1), build(2)], { day_budget_usd: 100 });
  r.costs = [cost(30, T0 - 25 * HOUR), cost(60, T0 - 23 * HOUR), cost(45, T0 - 2 * HOUR), { ...cost(500, T0 - HOUR), ...person('Cost: $500.00 of API credits', T0 - HOUR) }];
  assert.match(await r.look(), /No run starts now, and sessions take the issues: the runs of the last 24 hours cost \$105\.00, and the ceiling is \$100\.00 \(day_budget_usd\); it opens again at 2026-12-21 11:00 UTC/);
  assert.deepStrictEqual([r.started.length, r.sessions.map((x) => x[0]).sort()], [0, [1, 2]]);
  r.now += 61 * MIN;
  await r.look();
  assert.deepStrictEqual(r.numbers(), ['1'], 'the oldest cost is a day old: the box takes its share again');
  const free = repository([build(1)], { day_budget_usd: 0 });
  free.costs = [cost(9000, T0 - HOUR)];
  await free.look();
  assert.strictEqual(free.started.length, 1, '0: no ceiling');
});

test('R7.i: a run that a round started gets at most what the day has left, and running out of that is no fault of the card', async () => {
  const runner = require('../src/node/runner/run.js');
  const S = settingsOf.load({});
  const dir = () => tmp();
  const writes = [];
  const comments = [cost(88, Date.now() - HOUR)];
  const ctx = {
    repo: 'o/r', settings: { ...S, day_budget_usd: 100 }, work: dir(), runUrl: 'RUN', path: [], byItself: true, say: () => {}, log: () => {},
    entry: { card: mk(1, []), phase: 'design', chapters: [] },
    gh: { comments: async () => [], api: async () => comments },
    deps: { claim: async () => ({}), release: async (repo, n, o) => { writes.push(o); }, claimOf: async () => ({ held: true, owner: ctx.claim.owner }) },
  };
  await runner.steps.claim(ctx);
  assert.strictEqual(ctx.claim.budget, 12);
  fs.writeFileSync(path.join(ctx.work, 'out', 'result.json'), JSON.stringify({ ended: true, is_error: true, subtype: 'error_max_budget_usd' }));
  await runner.handIn(ctx);
  assert.match(writes[0].note, /^Released by the runner \(budget\): the day had \$12\.00 left for this run/);
  assert.ok(!writes[0].withPerson && !(writes[0].addLabels || []).length);
});
