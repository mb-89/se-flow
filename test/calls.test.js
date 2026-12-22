// The count of the calls to GitHub (SPEC R3.g): each door's own, for the last hour, and what GitHub said last of its hour.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const calls = require('../src/calls.js');
const here = require('../src/node/calls.js');
const door = require('../src/node/door.js');
const cache = require('../src/node/cache.js');
const { tmp } = require('./tmp.js');

const NOW = Date.parse('2026-12-22T12:00:30Z');

test('R3.g: the minutes of a door hold the totals of the last hour, and what is older goes', () => {
  let m = calls.add([], {}, NOW - 61 * 60000);
  for (const c of [{}, { conditional: true }, { conditional: true, unchanged: true }]) m = calls.add(m, c, NOW - 60000);
  m = calls.add(m, {}, NOW);
  assert.strictEqual(m.length, 2, 'one entry for each minute, and none for each call');
  assert.deepStrictEqual(calls.sum(m, NOW), { asked: 4, conditional: 2, unchanged: 1 });
  assert.deepStrictEqual(calls.sum(m, NOW + 59 * 60000), { asked: 1, conditional: 0, unchanged: 0 });
  assert.deepStrictEqual(calls.sum([], NOW), { asked: 0, conditional: 0, unchanged: 0 });
});

test('R3.g: three calls, one of them answered with 304, count as 3 and 1, and the rate that GitHub names last stands beside them', async () => {
  const env = { FLOW_CACHE: tmp() };
  const reset = Math.round(Date.now() / 1000) + 600;
  let left = 4990;
  const headers = (h) => ({ etag: '"a"', 'x-ratelimit-used': 5000 - left, 'x-ratelimit-remaining': left, 'x-ratelimit-reset': reset }[h] ?? null);
  const fetchImpl = async (u, i) => {
    const same = i.headers['If-None-Match'] === '"a"';
    left -= same ? 0 : 1;
    return { status: same ? 304 : 200, ok: !same, headers: { get: headers }, text: async () => (same ? '' : '{"a":1}') };
  };
  const api = door.github({ token: 'x', cache: cache.open('o/r', env), fetchImpl, env });
  for (const p of ['repos/o/r/issues/1', 'repos/o/r/issues/1', 'repos/o/r/issues/2']) await api('GET', p);
  const r = here.lastHour(env);
  const mine = process.env.GITHUB_ACTIONS === 'true' ? 'job' : 'commands';
  assert.deepStrictEqual(r, { doors: { [mine]: { asked: 3, conditional: 1, unchanged: 1 } }, rates: { core: { of: 'core', used: 12, left: 4988, reset: reset * 1000 } } });
  const text = fs.readFileSync(path.join(env.FLOW_CACHE, 'calls'), 'utf8');
  assert.ok(!/issues|o\/r/.test(text), 'totals, and no list of what was asked');
});

test('R3.g: a torn line and a folder that nobody can write stop no call, and a big file keeps the last hour alone', async () => {
  const env = { FLOW_CACHE: tmp() };
  const file = path.join(env.FLOW_CACHE, 'calls');
  const old = JSON.stringify({ door: 'mcp', minutes: calls.add([], {}, Date.now() - 2 * calls.HOUR), rates: {} }) + '\n';
  fs.writeFileSync(file, old.repeat(3000) + JSON.stringify({ door: 'mcp', minutes: calls.add([], {}) }) + '\n{"door":"mc\n');
  here.count({}, null, env);
  assert.strictEqual(here.lastHour(env).doors.mcp.asked, 1);
  assert.ok(fs.statSync(file).size < 1000);
  here.count({}, null, { FLOW_CACHE: '/dev/null/x' });
  assert.deepStrictEqual(here.lastHour({ FLOW_CACHE: 'off' }), { doors: {}, rates: {} });
});

test('R3.g: what a round asks besides the cards is conditional, and within an hour the money of the day is the same question', async () => {
  const env = { FLOW_CACHE: tmp() };
  const seen = [];
  const fetchImpl = async (u, i) => {
    const same = i.headers['If-None-Match'] === '"a"';
    seen.push([u.replace(/^.*github\.com\//, ''), same]);
    return { status: same ? 304 : 200, ok: !same, headers: { get: (h) => (h === 'etag' ? '"a"' : null) }, text: async () => (same ? '' : '[]') };
  };
  const { day } = require('../src/node/runner/money.js');
  const from = Date.parse('2026-12-22T12:05:00Z');
  for (const at of [from, from + 20 * 60000]) {
    const copy = cache.open('o/r', env, 'asked.json');
    const { api } = require('../src/node/runner/rest.js').door('o/r', 'x', { fetchImpl, cache: copy });
    await day(api, 'o/r', 5, at);
    copy.save(Date.now());
  }
  assert.deepStrictEqual(seen.map((x) => x[1]), [false, true]);
  assert.strictEqual(seen[0][0], seen[1][0]);
});

test('R3.g: a folder that went before the count is written is not made again', () => {
  const env = { FLOW_CACHE: path.join(tmp(), 'gone') };
  here.count({}, null, env);
  fs.rmSync(env.FLOW_CACHE, { recursive: true, force: true });
  here.lastHour(env);
  assert.ok(!fs.existsSync(env.FLOW_CACHE));
});
