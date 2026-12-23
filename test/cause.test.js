// Why a check is red (SPEC R5.o), read from the log of its job: the names of the tests that failed, and the lines before the error.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { causeIn } = require('../src/node/runner/cause.js');
const door = require('../src/node/door.js');

test('R5.o: the cause of a red check names each test that failed and ends at the error, not at the cleaning up', () => {
  const t = '2026-12-23T10:00:00.1234567Z ';
  const said = causeIn(['##[group]Run npm test', 'ok 1 - fine', 'not ok 2 - R1.a: sorts', '--- FAIL: TestCount (0.00s)', 'FAILED tests/test_a.py::test_b - x', '\x1b[31m✖ a page\x1b[0m', 'not ok 2 - R1.a: sorts', '##[error]Process completed with exit code 1.', 'Post job cleanup.'].map((l) => t + l).join('\n'));
  assert.match(said, /^Failed tests:\n\n- `R1\.a: sorts`\n- `TestCount`\n- `tests\/test_a\.py::test_b`\n- `a page`\n\nThe last lines before the error:\n\n```\n/);
  assert.match(said, /exit code 1\.\n```$/);
  assert.doesNotMatch(said, /cleanup|2026-|group/);
  assert.match(causeIn('one line'), /one line/, 'a log with no error line shows its end');
  assert.strictEqual(causeIn(''), 'Its log is empty.');
});

test('R5.o: 200 kB of log stay within what GitHub takes for a comment, and no line ends the block it stands in', () => {
  const said = causeIn(Array.from({ length: 4000 }, (_, i) => `not ok ${i} - ${'x'.repeat(60)} ${i}`).join('\n') + '\n```\n' + 'y'.repeat(9000));
  assert.ok(said.length < 15000, String(said.length));
  assert.match(said, /and 3980 more/);
  assert.strictEqual(said.match(/```/g).length, 2);
});

test('R5.o, R7.e: the log of a job lies on another host: its address gets no token, and no refusal names the address', async () => {
  const seen = [];
  const fetchImpl = async (u, i) => {
    seen.push([u, i.headers.Authorization]);
    const there = !u.startsWith('https://api.github.com/');
    return { status: there ? 200 : 302, ok: there, headers: { get: (h) => (h === 'location' && !there ? 'https://logs.example.com/a?sig=s' : null) }, text: async () => (there ? 'the log' : '') };
  };
  const api = door.github({ token: 't', fetchImpl, env: { FLOW_CACHE: 'off' } });
  assert.strictEqual(await api.text('repos/o/r/actions/jobs/1/logs'), 'the log');
  assert.deepStrictEqual(seen, [['https://api.github.com/repos/o/r/actions/jobs/1/logs', 'Bearer t'], ['https://logs.example.com/a?sig=s', undefined]]);
  const gone = door.github({ token: 't', env: { FLOW_CACHE: 'off' }, wait: async () => {}, say: () => {}, fetchImpl: async (u, i) => (u.startsWith('https://api') ? fetchImpl(u, i) : { status: 403, ok: false, headers: { get: () => null }, text: async () => 'expired' }) });
  await assert.rejects(gone.text('repos/o/r/actions/jobs/1/logs'), (e) => /the text/.test(e.message) && !/sig=/.test(e.message));
});
