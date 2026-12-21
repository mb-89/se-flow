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
  assert.match((await doorbell.ring({ url: '', token: 't', text: '', fetch: never })).why, /integrator_fire_url is empty; the integrator looks every integrator_check_min/);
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

test('R7.a: only the hand-in step and the doorbell workflow see the token; never the agent\'s step', () => {
  const text = workflows.runner();
  const at = text.indexOf('FLOW_INTEGRATOR_FIRE_TOKEN: ${{ secrets.FLOW_INTEGRATOR_FIRE_TOKEN }}');
  assert.ok(at > text.indexOf('- name: Hand in'), 'in the hand-in step');
  assert.strictEqual(text.split('secrets.FLOW_INTEGRATOR_FIRE_TOKEN').length, 2, 'once');
  assert.match(text, /FLOW_INTEGRATOR_FIRE_URL: \$\{\{ vars\.FLOW_INTEGRATOR_FIRE_URL \}\}/);
  const bell = workflows.doorbell();
  assert.match(bell, /pull_request:\n {4}types: \[opened, reopened, closed, ready_for_review\]/);
  assert.match(bell, /run --stage ring --repo "\$\{\{ github.repository \}\}" --ring-event "\$EVENT" --number "\$NUMBER"/);
  assert.doesNotMatch(bell, /github\.event\.pull_request\.(title|body)/, 'no text from outside in the ring');
});

test('R7.a: run --stage ring without the secret says so and ends well', () => {
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'flow.html'), 'run', '--stage', 'ring', '--repo', 'o/r', '--ring-event', 'pull_request opened', '--number', '5'],
    { encoding: 'utf8', env: Object.assign({}, process.env, { FLOW_INTEGRATOR_FIRE_TOKEN: '', FLOW_INTEGRATOR_FIRE_URL: URL }) });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout + r.stderr, /No ring: the secret FLOW_INTEGRATOR_FIRE_TOKEN is not set/);
});

test('R6.a: how relay prints the relay\'s steps; the integrator and the runner name the doorbell', () => {
  const v = settings.resolve(null).values;
  const relay = roles.text(roles.how('relay', v));
  for (const re of [/on haiku/, /A running integrator <owner>\/<name> in the session list\? .* yes: go to 3; no: go to 4/, /Message it what happened, then end/, /Work waits in the repository\?/, /Start the integrator on opus, then end/, /End: nothing to do/]) assert.match(relay, re);
  assert.match(roles.text(roles.how('integrator', v)), /or the doorbell's relay/);
  assert.match(roles.text(roles.how('runner', v)), /ring the integrator's doorbell/);
});
