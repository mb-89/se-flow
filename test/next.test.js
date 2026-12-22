// The runner starts on its own (SPEC R7.g): src/node/runner/next.js, on cards in memory, a GitHub that keeps its runs,
// and a clock that the test moves.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { next, makesWork, ask, ASK } = require('../src/node/runner/next.js');
const event = require('../src/node/runner/event.js');
const w = require('../src/node/runner/watch.js');
const workflows = require('../src/node/runner/workflows.js');
const { WORDS, API_CLOSED, mark } = require('../src/api.js');
const def = require('../flow.json');
const settingsOf = require('../src/node/runner/settings.js');
const https = require('../src/node/https.js');
const { mk, issue, world } = require('./helpers.js');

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
  const r = { now: T0, runs: { 'flow-runner.yml': [], 'flow-sweep.yml': [], 'flow-merge.yml': [] }, started: [], again: 0, looks: 0, notes: new Map(), cards };
  r.add = (file, name, t, status = 'completed') => { const run = { id: 1000 + r.runs['flow-runner.yml'].length + r.runs['flow-sweep.yml'].length, name, created_at: iso(t), status }; r.runs[file].unshift(run); return run; };
  // The lists of issues and comments that the look reads past the plan: `issues` by label, `costs` as comments.
  r.issues = [];
  r.costs = [];
  r.gh = {
    api: async (method, p, body) => {
      if (method === 'POST') { r.costs.push(Object.assign({ on: Number(p.split('/')[4]) }, said(body.body, r.now))); return {}; }
      if (/issues\/comments\?since=/.test(p)) return /page=1$/.test(p) ? r.costs : [];
      const label = /labels=([^&]*)/.exec(decodeURIComponent(p))[1].split(',').pop();
      return r.issues.filter((i) => i.labels.some((l) => l.name === label));
    },
    runs: async (file) => r.runs[file].map((x) => ({ ...x })),
    dispatch: async (file, ref, inputs) => {
      if (file === 'flow-next.yml') { r.again += 1; return; }
      if (file === 'flow-merge.yml') { r.add(file, 'flow-merge', r.now, 'queued'); return; }
      const name = file === 'flow-sweep.yml' ? `flow-sweep ${inputs.cards}` : `flow-runner #${inputs.card} ${inputs.ask}`;
      r.started.push({ file, ref, inputs, at: r.now, run: r.add(file, name, r.now, 'queued') });
    },
  };
  r.deps = { watchdog: async () => { r.looks += 1; return []; } };
  r.look = async (more = {}) => {
    const lines = [];
    const plan = () => world(r.cards.map(([n, labels, o]) => mk(n, labels, { ...o, comments: [...((o || {}).comments || []), ...(r.notes.get(n) || [])] })), section);
    const values = settingsOf.load({}, { max_workers: 3, runs_per_hour: 6, ...section });
    await next({ repo: 'o/r', ref: 'main', gh: r.gh, deps: r.deps, settings: values, signedIn: true, say: (l) => lines.push(l), read: async () => ({ repo: 'o/r', plan: plan().plan }), now: () => r.now, sleep: async (ms) => { r.now += ms; }, ...more });
    return lines.join('\n');
  };
  r.note = (n, c) => r.notes.set(n, [...(r.notes.get(n) || []), c]);
  r.numbers = () => r.started.map((s) => s.inputs.card || s.inputs.cards);
  return r;
}
const blessed = { comments: [person('Blessed by the integrator', T0 - 5 * HOUR)] };
const build = (n) => [n, ['se:input-blessed'], blessed];

test('R7.g: a look starts one run per ready card and one sweep, up to max_workers runs at once, and no second one for a card', async () => {
  const r = repository([build(1), build(2), build(3), build(4), [5, []], [6, []], [7, ['se:with-person']], [8, ['se:wait-input']]]);
  const text = await r.look();
  assert.deepStrictEqual(r.numbers().sort(), ['1', '2', '3', '5 6'], text);
  assert.strictEqual(r.started[0].inputs.ask || ASK, ASK);
  assert.match(text, /1 more wait: the end of a run looks again/);
  await r.look();
  assert.strictEqual(r.started.length, 4, 'three runs are on their way');
  // One ends with its card handed in: the next look takes the card that waited, and none of the others again.
  r.runs['flow-runner.yml'].find((x) => x.name.includes('#1 ')).status = 'completed';
  r.cards = r.cards.map((c) => (c[0] === 1 ? [1, ['se:wait-output']] : c));
  await r.look();
  assert.deepStrictEqual(r.numbers().slice(4), ['4']);
});

test('R7.g: a start that GitHub refuses holds back no other start, and the look ends red with what it refused', async () => {
  const r = repository([[5, []], [6, []], build(1), build(2)]);
  const { dispatch } = r.gh;
  r.gh.dispatch = async (file, ...a) => { if (file === 'flow-sweep.yml') throw new Error('GitHub refuses it (403): the workflow is disabled'); return dispatch(file, ...a); };
  await assert.rejects(r.look(), /one sweep of #5, #6 did not start: GitHub refuses it \(403\): the workflow is disabled/);
  assert.deepStrictEqual(r.numbers().sort(), ['1', '2']);
});

test('R7.g: nothing starts where no card waits, without a sign-in, or with runs_per_hour 0; the claims are looked at all the same', async () => {
  const none = repository([[1, ['se:wait-input']], [2, ['se:with-person']]]);
  assert.match(await none.look(), /Nothing to start/);
  const unsigned = repository([build(1)]);
  assert.match(await unsigned.look({ signedIn: false }), /No sign-in/);
  const off = repository([build(1)], { runs_per_hour: 0 });
  assert.match(await off.look(), /runs_per_hour is 0/);
  for (const r of [none, unsigned, off]) assert.deepStrictEqual([r.started.length, r.looks], [0, 1]);
  assert.deepStrictEqual([event.hasSignIn({}), event.hasSignIn({ ANTHROPIC_API_KEY: 'k' }), event.hasSignIn({ ANTHROPIC_FEDERATION_RULE_ID: 'a', ANTHROPIC_ORGANIZATION_ID: 'b' })], [false, true, true]);
});

// Lets the repository live: each run ends after `minutes`, with what `ends` writes on its card, and its end looks again.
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
const most = (r) => Math.max(...r.started.map((s) => r.started.filter((x) => x.at >= s.at && x.at < s.at + HOUR).length));

test('R7.g: never more than runs_per_hour runs in any 60 minutes, and the work goes on with no schedule and no event', async () => {
  const r = repository(Array.from({ length: 20 }, (_, i) => build(i + 1)));
  const ends = await live(r, 5, (n) => { r.cards = r.cards.map((c) => (c[0] === n ? [n, ['se:wait-output']] : c)); });
  assert.strictEqual(r.started.length, 20, 'each card once');
  assert.deepStrictEqual([new Set(r.numbers()).size, ends, most(r)], [20, 20, 6]);
  assert.ok(r.now - T0 < 4 * HOUR, 'as fast as the bound lets it');
  // A run that a person or the integrator started counts too.
  const other = repository([build(1), build(2)], { runs_per_hour: 2 });
  other.add('flow-runner.yml', 'flow-runner #90 x', T0 - 50 * MIN);
  other.add('flow-sweep.yml', 'flow-sweep 91 92', T0 - 40 * MIN);
  assert.match(await other.look(), /Room again at 10:10 UTC/);
  assert.deepStrictEqual(other.started.map((s) => Math.round((s.at - T0) / MIN)), [10], 'the look waits until the oldest run is an hour old');
});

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
  assert.match(await slow.look(), /#1: not started by itself, 2 runs gave it back/);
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
  assert.match(await r.look(), /#1: not started by itself, 2 runs gave it back/);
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
    assert.match(await r.look(), /#1: not started by itself, its run was cancelled/);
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
  assert.match(text, /#1: not started by itself, 2 runs gave it back/);
  assert.strictEqual(r.started.length, 1, text);
  assert.match(text, /as the probe of the API/);
});

test('R7.g: a card handed in and blessed within the hour goes on; one whose run brought nothing waits for an hour', async () => {
  const r = repository([[1, ['se:input-blessed'], { comments: [said('Handed in by the runner.', T0 - 10 * MIN), person('Blessed by the integrator', T0 - 5 * MIN)] }], [2, ['se:input-blessed'], { comments: [person('Blessed by the integrator', T0 - 50 * MIN)] }]]);
  r.add('flow-runner.yml', 'flow-runner #1 a', T0 - 30 * MIN);
  r.add('flow-runner.yml', 'flow-runner #2 b', T0 - 20 * MIN);
  assert.match(await r.look(), /#2: not started by itself, its run of the last hour brought nothing/);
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

// GitHub's answers for the cards an event names.
function answers(cards, blocking = {}) {
  const calls = [];
  const api = async (m, p) => {
    calls.push(p);
    const b = /issues\/(\d+)\/dependencies\/blocking/.exec(p);
    if (b) return (blocking[b[1]] || []).map((n) => ({ number: n, state: 'open', repository_url: 'https://api.github.com/repos/o/r' }));
    const i = cards[/issues\/(\d+)$/.exec(p)[1]];
    if (!i) throw Object.assign(new Error('Not Found'), { status: 404 });
    return i;
  };
  return { api, calls };
}
const issueOf = (number, labels, more) => ({ number, title: 'T', body: '---\nsize: 30\n---\n', state: 'open', author_association: 'OWNER', user: { login: 'me' }, comments: 0, labels: labels.map((name) => ({ name })), ...more });

test('R7.g: an event asks for a look only where it makes a card ready for the runner', async () => {
  const { settings } = world([]);
  const { api, calls } = answers({
    1: issueOf(1, [def.github.card]), 2: issueOf(2, [def.github.card, 'se:with-person']), 3: issueOf(3, [def.github.card, 'se:wait-input']), 9: issueOf(9, ['bug']),
  }, { 5: [1] });
  const at = (action, n, label) => makesWork({ action, issue: { number: n }, label: label && { name: label } }, { repo: 'o/r', api, settings });
  assert.strictEqual(await at('unlabeled', 1, 'se:backlog'), '#1 is ready', 'planned by the person');
  assert.strictEqual(await at('unlabeled', 1, 'se:parked'), '#1 is ready');
  assert.strictEqual(await at('reopened', 1), '#1 is ready');
  assert.strictEqual(await at('closed', 5), '#5 is closed, and #1 waited on it');
  assert.strictEqual(await at('labeled', 2, def.github.card), '', 'it may need a person');
  assert.strictEqual(await at('labeled', 9, def.github.card), '', 'no card');
  assert.strictEqual(await at('closed', 6), '');
  const n = calls.length;
  for (const [a, i, l] of [['labeled', 3, 'se:wait-input'], ['unlabeled', 1, 'se:wait-input'], ['labeled', 1, 'bug'], ['edited', 1], ['opened', 1]]) assert.strictEqual(await at(a, i, l), '', a);
  assert.strictEqual(calls.length, n, 'and asks GitHub nothing for the others');
});

test('R7.g, R6.d: an event asks for a look where it frees a place in the person\'s queue, lifts its mark for a card, or ends a claim', async () => {
  const { settings } = world([]);
  const { api } = answers({ 1: issueOf(1, [def.github.card]), 3: issueOf(3, [def.github.card, 'se:wait-input']), 4: issueOf(4, [def.github.card, 'se:output-blessed']), 5: issueOf(5, [def.github.card, 'se:backlog']) });
  const at = (action, n, label, labels = []) => makesWork({ action, issue: { number: n, labels: labels.map((name) => ({ name })) }, label: { name: label } }, { repo: 'o/r', api, settings });
  assert.match(await at('unlabeled', 4, 'se:wait-output', ['se:output-blessed']), /#4 left the person's queue/);
  assert.match(await at('unlabeled', 5, 'se:wait-input', ['se:backlog']), /#5 left the person's queue/);
  assert.match(await at('closed', 6, undefined, ['se:wait-output']), /#6 left the person's queue/);
  assert.strictEqual(await at('labeled', 5, 'se:backlog', ['se:backlog']), '', 'a new card of the backlog');
  assert.strictEqual(await at('unlabeled', 3, 'se:wait-input', ['se:input-blessed']), '', 'its new label asked already');
  assert.match(await at('labeled', 1, 'se:urgent'), /#1 is urgent/);
  assert.strictEqual(await at('unlabeled', 1, 'se:design'), '#1 is ready', 'a session gave its claim up');
  assert.strictEqual(await at('unlabeled', 3, 'se:design'), '', 'a session handed it in');
});

test('R7.g: a project with older workflow files keeps its gate: the event says what is missing', async () => {
  const { settings } = world([]);
  const { api } = answers({ 1: issueOf(1, [def.github.card]) });
  const sent = [];
  const go = (dispatch) => ask({ action: 'reopened', issue: { number: 1 } }, { repo: 'o/r', api, settings, ref: 'main', gh: { dispatch } });
  assert.match(await go(async (...a) => { sent.push(a); }), /^#1 is ready: flow-next looks/);
  assert.deepStrictEqual(sent, [['flow-next.yml', 'main']]);
  assert.match(await go(async () => { throw Object.assign(new Error('Not Found'), { status: 404 }); }), /remedy: node flow\.html setup --write/);
  await assert.rejects(go(async () => { throw Object.assign(new Error('no answer'), { status: 500 }); }), /no answer/);
});

test('R7.g: the end of each run asks for the next look, also where the run died; looks run one at a time, and no workflow has a schedule', () => {
  for (const [id, job] of [['runner', 'hand-in'], ['sweep', 'sweep']]) {
    const text = workflows[id]();
    assert.match(text, new RegExp(`\\n {2}next:\\n {4}needs: ${job}\\n {4}if: \\$\\{\\{ always\\(\\) && !inputs\\.dry_run \\}\\}\\n`), id);
    assert.match(text, /workflows\/flow-next\.yml\/dispatches/, id);
    assert.doesNotMatch(text, /cron/, id);
  }
  const text = workflows.next();
  assert.match(text, /concurrency:\n {2}group: flow-next\n {2}cancel-in-progress: false\n(?! {2}queue)/, 'GitHub keeps one waiting: many events ask for one look');
  for (const id of Object.keys(workflows.WORKFLOWS)) assert.doesNotMatch(workflows[id](), /schedule:|cron/, id);
  assert.strictEqual(settingsOf.load({}).runs_per_hour, 0, 'no run starts by itself');
  assert.match(workflows.gate(), /actions: write/);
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-next-'));
  fs.writeFileSync(path.join(dir, 'flow.yaml'), 'max_workers: 3\nruns_per_hour: 6\n');
  fs.writeFileSync(path.join(dir, 'event.json'), JSON.stringify(ev || {}));
  const mine = { GH_TOKEN: 't', ANTHROPIC_API_KEY: 'k', GITHUB_REPOSITORY: 'o/r', GITHUB_REF_NAME: 'main', GITHUB_RUN_ID: '77', GITHUB_EVENT_NAME: ev ? 'issues' : 'schedule', GITHUB_EVENT_PATH: path.join(dir, 'event.json'), FLOW_PROJECT: dir, FLOW_CACHE: 'off', GITHUB_STEP_SUMMARY: '', ...env };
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
const starts = (r) => r.calls.filter((c) => /dispatches/.test(c)).map((c) => [/workflows\/([\w-]+)/.exec(c)[1], JSON.parse(c.slice(c.indexOf('{'))).inputs]);

test('R7.g: the job of flow-next starts the ready cards, with the settings the command reads: section, variables and weights', async () => {
  const cards = [[1, []], [2, []], [3, ['se:input-blessed']]];
  const comments = { 3: [person('Blessed by the integrator', T0)] };
  const r = await job('next', { cards, comments });
  assert.strictEqual(r.code, 0);
  assert.deepStrictEqual(starts(r).sort(), [['flow-runner', { card: '3', ask: ASK }], ['flow-sweep', { cards: '1 2' }]], r.said);
  assert.strictEqual(r.calls.filter((c) => /labels=se%3Apackage&/.test(c)).length, 1, 'one look reads the plan once');
  const off = await job('next', { cards, comments, env: { VARS: '{"FLOW_BATCH":"off"}' } });
  assert.deepStrictEqual(starts(off).map(([w, i]) => [w, i.card]).sort(), [['flow-runner', '1'], ['flow-runner', '2'], ['flow-runner', '3']]);
});

test('R7.g: the job of the gate asks for a look when its event makes a card ready', async () => {
  const cards = [[1, []]];
  const r = await job('events', { cards, event: { action: 'unlabeled', label: { name: 'se:with-person' }, issue: { ...issue(1, []), number: 1 } } });
  assert.deepStrictEqual([r.code, starts(r).map((s) => s[0])], [0, ['flow-next']], r.said);
});

test('R7, R9.c: every reader of the settings gets each one, the weights too', () => {
  assert.deepStrictEqual(Object.keys(settingsOf.load({})).sort(), Object.keys(world([]).settings).sort());
  assert.strictEqual(settingsOf.load({}, { order: { work: { behind: 9 } } }).order.work.behind, 9);
});

test('R7.b: the run that flow-next started claims no card that got the mark with-person since', async () => {
  const r = await job('runner', { args: ['--step', 'claim'], cards: [[1, ['se:with-person']]], event: { inputs: { card: '1', ask: ASK } } });
  assert.deepStrictEqual([r.code, r.calls.filter((c) => !c.startsWith('GET'))], [1, []], r.said);
  assert.match(r.said, /marked se:with-person/);
});

test('R7.g, R8.c: a card whose comments cannot be read is not started, and the look says so', async () => {
  const comments = { 1: [1, 2].map((id) => released({ id }, Date.now() - id * HOUR)) };
  const read = await job('next', { cards: [[1, []], [2, []]], comments });
  assert.deepStrictEqual(starts(read), [['flow-sweep', { cards: '2' }]], read.said);
  const unread = await job('next', { cards: [[1, []], [2, []]], comments, down: /issues\/1\/comments/ });
  assert.deepStrictEqual(starts(unread), [['flow-sweep', { cards: '2' }]], unread.said);
  assert.match(unread.said, /#1: not started by itself, its comments could not be read/);
});

test('R7.g: a person who changes a label of a card that runs gave back sets it free, as after a stop; the tool does not', async () => {
  const comments = { 1: [1, 2].map((id) => released({ id }, Date.now() - id * HOUR)) };
  const events = (login) => ({ 1: [{ event: 'unlabeled', created_at: iso(Date.now() - 5 * MIN), actor: { login } }] });
  assert.deepStrictEqual(starts(await job('next', { cards: [[1, []]], comments, events: events('github-actions[bot]') })), []);
  const r = await job('next', { cards: [[1, []]], comments, events: events('me') });
  assert.deepStrictEqual(starts(r), [['flow-sweep', { cards: '1' }]], r.said);
});

// ---------- the merge, the day's money, and the waits for time alone ----------

const cost = (usd, t, on = 90) => Object.assign({ on }, said(`Handed in by the runner (build).\n\nAn agent wrote: Cost: $9999.00 of API credits.\n\nCost: $${usd.toFixed(2)} of API credits, 3 turns. Run: x`, t));
const waiting = (n, label, t, body = '') => ({ number: n, body, updated_at: iso(t), labels: ['se:package', label].map((name) => ({ name })) });

test('R5.o, R7.g: a look starts one merge where a yes waits, and no second one while it runs or while nothing has changed for an hour', async () => {
  const r = repository([build(1)], { runs_per_hour: 0 });
  await r.look();
  assert.strictEqual(r.runs['flow-merge.yml'].length, 0, 'nothing waits');
  r.issues = [waiting(5, 'se:output-blessed', T0 - MIN), waiting(6, 'se:wait-output', T0)];
  r.issues[1].labels.push({ name: 'se:parked' });
  assert.match(await r.look(), /Started flow-merge for #5/);
  assert.match(await r.look(), /flow-merge is on its way for #5/);
  r.runs['flow-merge.yml'][0].status = 'completed';
  r.now += 5 * MIN;
  assert.match(await r.look(), /has looked at #5, and nothing has changed since/);
  r.issues.push(waiting(7, 'se:wait-output', r.now));
  assert.match(await r.look(), /Started flow-merge for #5, #7/, 'an output may need no yes: the merge judges it');
  r.runs['flow-merge.yml'][0].status = 'completed';
  r.now += 61 * MIN;
  assert.match(await r.look(), /Started flow-merge/, 'what GitHub did not answer is tried again');
  // One that waits for the person is judged once, not each hour.
  r.issues = [r.issues[2]];
  r.runs['flow-merge.yml'][0].status = 'completed';
  r.now += 90 * MIN;
  assert.match(await r.look(), /has looked at #7, and nothing has changed since/);
  const off = repository([build(1)], { runs_per_hour: 0, merge: 'off' });
  r.issues = [waiting(5, 'se:output-blessed', r.now)];
  off.issues = r.issues;
  assert.doesNotMatch(await off.look(), /flow-merge/);
});

test('R7.i: a day that cost day_budget_usd starts nothing more by itself: one card says so once, and the looks go on until the oldest cost is a day old', async () => {
  const r = repository([build(1), build(2)], { day_budget_usd: 100 });
  r.costs = [cost(30, T0 - 25 * HOUR), cost(60, T0 - 23 * HOUR), cost(45, T0 - 2 * HOUR), { ...cost(500, T0 - HOUR), ...person('Cost: $500.00 of API credits', T0 - HOUR) }];
  const text = await r.look();
  assert.match(text, /the runs of the last 24 hours cost \$105\.00, and the ceiling is \$100\.00 \(day_budget_usd\)\. It goes on by itself at 2026-12-21 11:00 UTC/);
  assert.deepStrictEqual([r.started.length, r.again], [0, 1], 'it asks for the next look itself');
  assert.strictEqual(Math.round((r.now - T0) / MIN), 60);
  assert.strictEqual(r.costs.filter((c) => c.on === 1).length, 1, 'the card says so');
  await r.look();
  assert.strictEqual(r.costs.filter((c) => c.on === 1).length, 1, 'once');
  assert.deepStrictEqual(r.numbers(), ['1', '2'], 'the oldest cost is a day old');
  const free = repository([build(1)], { day_budget_usd: 0 });
  free.costs = [cost(9000, T0 - HOUR)];
  await free.look();
  assert.strictEqual(free.started.length, 1, '0: no ceiling');
});

test('R7.g, R7.d: a closed API is tried again with no schedule and no event: the look waits, and asks for the next one', async () => {
  const shut = said(`${WORDS.apiClosed}: the API credits are used up. The card is back in its queue.\n\n${mark(API_CLOSED)}`, T0 - 30 * MIN);
  const r = repository([[1, ['se:input-blessed'], { comments: [person('Blessed by the integrator', T0 - 5 * HOUR), shut] }]]);
  assert.match(await r.look(), /1 card\(s\) wait: the API takes no work/);
  assert.deepStrictEqual([r.started.length, r.again], [0, 1]);
  assert.match(await r.look(), /as the probe of the API/);
});

test('R7.i: a run that the tool started gets at most what the day has left, and running out of that is no fault of the card', async () => {
  const runner = require('../src/node/runner/run.js');
  const S = settingsOf.load({});
  const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'flow-day-'));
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
