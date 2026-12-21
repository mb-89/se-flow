// The integrator's doorbell (se-flow #27, the person's decision of 21 Dec): the runner's hand-in and the repository's
// pull request events fire the integrator task; the fired relay hands the ring on.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const doorbell = require('../src/node/runner/doorbell.js');
const workflows = require('../src/node/runner/workflows.js');
const roles = require('../src/roles.js');
const settings = require('../src/settings.js');

const URL = 'https://api.anthropic.com/v1/claude_code/routines/trig_01ABC/fire';
const calls = [];
const fake = (status, body) => async (url, init) => { calls.push({ url, init }); return { status, ok: status === 200, text: async () => body }; };

test('R7.a: the doorbell POSTs the ring to the fire URL with the token and the beta header', async () => {
  calls.length = 0;
  const r = await doorbell.ring({ url: URL, token: 'sk-tok', text: 'what happened', fetch: fake(200, '{"type":"routine_fire","claude_code_session_url":"https://claude.ai/code/session_X"}') });
  assert.deepStrictEqual(r, { rang: true, session: 'https://claude.ai/code/session_X' });
  assert.strictEqual(calls[0].url, URL);
  assert.strictEqual(calls[0].init.method, 'POST');
  assert.deepStrictEqual([calls[0].init.headers.Authorization, calls[0].init.headers['anthropic-beta']], ['Bearer sk-tok', 'experimental-cc-routine-2026-04-01']);
  assert.deepStrictEqual(JSON.parse(calls[0].init.body), { text: 'what happened' });
});

test('R7.a: without a URL or a token nothing rings; a bad URL, a refusal or no network fail no run', async () => {
  const never = async () => assert.fail('no request');
  assert.match((await doorbell.ring({ url: '', token: 't', text: '', fetch: never })).why, /the repository variable FLOW_INTEGRATOR_FIRE_URL is not set; the integrator looks every integrator_check_min/);
  assert.match((await doorbell.ring({ url: URL, token: '', text: '', fetch: never })).why, /secret FLOW_INTEGRATOR_FIRE_TOKEN is not set/);
  assert.match((await doorbell.ring({ url: 'https://example.com/fire', token: 't', text: '', fetch: never })).why, /is no fire URL; expected .*remedy:/);
  const refused = await doorbell.ring({ url: URL, token: 't', text: '', fetch: fake(401, 'bad token') });
  assert.strictEqual(refused.rang, false);
  assert.match(refused.why, /answered 401: bad token; .*remedy:/);
  const gone = await doorbell.ring({ url: URL, token: 't', text: '', fetch: async () => { throw new Error('ECONNRESET'); } });
  assert.match(gone.why, /could not be reached \(ECONNRESET\)/);
});

test('R7.a: the ring says what happened, as plain lines', () => {
  assert.strictEqual(doorbell.payload({ repo: 'o/r', event: 'hand-in', number: 7, outcome: 'escalated to opus', why: 'no result', link: 'RUN' }),
    'se-flow doorbell for o/r\nevent: hand-in\ncard or pull request: #7\noutcome: escalated to opus\nwhy: no result\nlink: RUN');
});

test('R7.a: the doorbell rings from the events workflow; the agent never holds its token, and the ring no text from outside', () => {
  const events = workflows.gate();
  assert.match(events, /pull_request:\n {4}types: \[opened, reopened, closed, ready_for_review\]/);
  assert.match(events, /pull_request_review:\n {4}types: \[submitted\]/);
  assert.match(events, /run: node "\$FLOW" run --job events/);
  assert.doesNotMatch(events, /github\.event\.(pull_request|issue|comment)\.(title|body)/, 'no text from outside in the file');
  const agentEnv = require('../src/node/runner/agent.js').agentEnv;
  const env = agentEnv({ FLOW_INTEGRATOR_FIRE_TOKEN: 't', GH_TOKEN: 'g', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'i', ACTIONS_ID_TOKEN_REQUEST_URL: 'u', ANTHROPIC_IDENTITY_TOKEN_FILE: '/f', PATH: '/bin' });
  assert.deepStrictEqual(Object.keys(env).sort(), ['ANTHROPIC_IDENTITY_TOKEN_FILE', 'PATH']);
});

test('R7.a: run --stage ring without the secret says so and ends well', () => {
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'flow.html'), 'run', '--stage', 'ring', '--repo', 'o/r', '--ring-event', 'pull_request opened', '--number', '5'],
    { encoding: 'utf8', env: Object.assign({}, process.env, { FLOW_INTEGRATOR_FIRE_TOKEN: '', FLOW_INTEGRATOR_FIRE_URL: URL }) });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout + r.stderr, /No ring: the secret FLOW_INTEGRATOR_FIRE_TOKEN is not set/);
});

test('R6.a: how relay prints the relay\'s steps, its prompt, the integrator\'s prompt and the setup; the runner names the doorbell', () => {
  const v = settings.resolve(null).values;
  const relay = roles.text(roles.how('relay', v, 'mb-89/SE'));
  for (const re of [/on haiku, titled relay <owner>\/<name>/, /A running integrator mb-89\/SE in the session list\? .* yes: go to 3; no: go to 4/, /Message it that the relay woke/, /Work waits in the repository\?/,
    /create_session: model opus, source_url https:\/\/github\.com\/mb-89\/SE, title integrator mb-89\/SE, tag integrator/, /Nothing to do: sleep until the next wake/,
    /Your prompt \(your own hourly task wakes you with it\):\n\n {4}You are the relay of se-flow for the repository mb-89\/SE\./, /node flow\.html how relay --repo mb-89\/SE/,
    /The integrator's prompt \(give it to the session you start\):\n\n {4}You are the integrator of se-flow for the repository mb-89\/SE/,
    /make its own hourly scheduled task \(create_trigger, default mode\)/, /No API trigger: leave FLOW_INTEGRATOR_FIRE_URL unset for now/]) assert.match(relay, re);
  assert.match(roles.text(roles.how('integrator', v)), /Started by the relay, or by the person/);
  assert.match(roles.text(roles.how('runner', v)), /Ring the integrator's doorbell with the outcome: one ring at a time, ring_cooldown_s apart/);
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'flow.html'), 'how', 'relay', '--repo', 'not a repo'], { encoding: 'utf8' });
  assert.match(r.stderr, /--repo is "not a repo"; expected owner\/name; remedy:/);
});

test('R7.a: run --job events: a pull request rings, a bot\'s comment does not, an unknown event asks nothing', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-ev-'));
  const run = (name, payload, output = '') => {
    const file = path.join(dir, name + '.json');
    fs.writeFileSync(file, JSON.stringify(payload));
    return spawnSync(process.execPath, [path.join(__dirname, '..', 'flow.html'), 'run', '--job', 'events'], {
      encoding: 'utf8', cwd: dir,
      env: Object.assign({}, process.env, { GITHUB_EVENT_NAME: name, GITHUB_EVENT_PATH: file, GITHUB_REPOSITORY: 'o/r', VARS: JSON.stringify({ FLOW_INTEGRATOR_FIRE_URL: URL }), FLOW_INTEGRATOR_FIRE_TOKEN: '', GH_TOKEN: '', GITHUB_OUTPUT: output }),
    });
  };
  const pr = run('pull_request', { action: 'closed', pull_request: { number: 9, merged: true } });
  assert.strictEqual(pr.status, 0, pr.stderr);
  assert.match(pr.stdout, /No ring: the secret FLOW_INTEGRATOR_FIRE_TOKEN is not set/, 'the URL came from VARS; the token is missing');
  // In a workflow the ring goes to the ring job (one ring at a time), as the output ring.
  const out = path.join(dir, 'output');
  fs.writeFileSync(out, '');
  const later = run('pull_request', { action: 'opened', pull_request: { number: 9 } }, out);
  assert.match(later.stdout, /The ring goes to the ring job: pull_request opened\./);
  assert.deepStrictEqual(JSON.parse(/^ring=(.*)$/m.exec(fs.readFileSync(out, 'utf8'))[1]), { event: 'pull_request opened', number: 9 });
  const bot = run('issue_comment', { action: 'created', issue: { number: 4, labels: [{ name: 'se:package' }] }, comment: { author_association: 'NONE', user: { login: 'github-actions[bot]' } } });
  assert.match(bot.stdout, /not a person's on a card or a pull request: no ring/);
  const other = run('release', {});
  assert.match(other.stdout, /The event release asks nothing of the tool now/);
  const bad = spawnSync(process.execPath, [path.join(__dirname, '..', 'flow.html'), 'run', '--job', 'nope'], { encoding: 'utf8' });
  assert.match(bad.stderr, /the job is "nope"; expected one of runner, sweep, events, ring; remedy:/);
});

test('R6.a: the gate rings when a label change makes work pullable: blessed, sent back, unparked, a new card, a closed one', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-gate-ring-'));
  const def = require('../src/definition.js');
  const ring = (payload, url = URL) => {
    const file = path.join(dir, 'ev.json');
    const out = path.join(dir, 'out');
    fs.writeFileSync(file, JSON.stringify(payload));
    fs.writeFileSync(out, '');
    const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'flow.html'), 'run', '--job', 'events'], {
      encoding: 'utf8', cwd: dir,
      env: Object.assign({}, process.env, { GITHUB_EVENT_NAME: 'issues', GITHUB_EVENT_PATH: file, GITHUB_REPOSITORY: 'o/r', GITHUB_OUTPUT: out, GH_TOKEN: '', FLOW_INTEGRATOR_FIRE_URL: url }),
    });
    const m = /^ring=(.*)$/m.exec(fs.readFileSync(out, 'utf8'));
    return m ? JSON.parse(m[1]).event : null;
  };
  const issue = (labels) => ({ number: 5, labels: labels.map((name) => ({ name })) });
  const blessed = def.states.find((s) => s.id === 'input-blessed').labels[0];
  assert.strictEqual(ring({ action: 'labeled', label: { name: blessed }, issue: issue([def.github.card, blessed]), sender: { login: 'me' } }), `issues labeled: ${blessed} added`);
  assert.strictEqual(ring({ action: 'unlabeled', label: { name: def.marks.parked.label }, issue: issue([def.github.card]), sender: { login: 'me' } }), `issues unlabeled: ${def.marks.parked.label} removed`);
  assert.strictEqual(ring({ action: 'closed', issue: issue([def.github.card]), sender: { login: 'me' } }), 'issues closed: a card closed; it may block others');
  assert.strictEqual(ring({ action: 'labeled', label: { name: def.marks.urgent.label }, issue: issue([def.github.card]), sender: { login: 'me' } }), null, 'urgent alone makes nothing pullable');
  assert.strictEqual(ring({ action: 'closed', issue: issue([]), sender: { login: 'me' } }), null, 'an issue that is no card');
  assert.strictEqual(ring({ action: 'closed', issue: issue([def.github.card]), sender: { login: 'me' } }, ''), null, 'no fire URL: no ring, and no ring job');
});
