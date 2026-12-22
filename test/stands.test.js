// What stands still without an integrator (SPEC R5.p): one sentence per card, and none for a card that goes on by itself.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { stands } = require('../src/stands.js');
const settings = require('../src/settings.js').defaults();
const { mk } = require('./helpers.js');

const NOW = Date.parse('2026-12-20T01:00:00Z');
const say = (labels, o, s = {}, now = NOW) => stands(mk(9, labels, o), { ...settings, ...s }, now);
const BOT = { author_association: 'NONE', user: { login: 'github-actions[bot]' } };
const front = (x) => `---\nestimate_min: 30\n${x}\n---\n\n# T\n`;

test('R5.p: each card that no run takes says so and how it goes on', () => {
  assert.match(say(['se:with-person']), /^No run takes its design by itself: it is marked se:with-person\. Start a session .* flow-runner by hand with card 9\.$/);
  assert.match(say([], { body: front('design_api: false') }), /its design_api is false\. Start/);
  assert.match(say(['se:input-blessed'], { body: front('implementation_api: false') }), /takes its build by itself: its implementation_api is false/);
  assert.match(say(['se:input-blessed'], { comments: [{ ...BOT, body: 'Stopped by the runner: x', created_at: '2026-12-20T00:00:00Z' }] }), /a run stopped on it before/);
  assert.match(say(['se:build']), /A session holds it.*tell the integrator, or run node flow\.html release 9 --owner/);
  assert.match(say(['se:wait-output'], { comments: [{ ...BOT, body: 'Waits for you: Look at its branch.\n\nmore' }] }), /^Look at its branch\.$/);
  assert.match(say(['se:output-blessed'], {}, {}, NOW + 7 * 3600000), /not merged: the last run of the workflow flow-merge says why/);
  assert.match(say(['se:output-blessed'], {}, { merge: 'off' }), /merge its pull request/);
});

test('R5.p: a card that goes on by itself, or that waits for its review alone, is not in the list', () => {
  for (const l of [[], ['se:input-blessed'], ['se:wait-input'], ['se:wait-output'], ['se:output-blessed'], ['se:build', 'se:runner'], ['se:backlog'], ['se:sent-back']]) assert.strictEqual(say(l), '', l.join(' '));
  assert.strictEqual(say(['se:with-person'], { closed: true }), '');
});
