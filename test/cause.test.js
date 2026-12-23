// Why a check is red (SPEC R5.o), read from the log of its job: the names of the tests that failed, and the lines before the error.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { causeIn } = require('../src/node/runner/cause.js');
const door = require('../src/node/door.js');

const real = (name) => causeIn(fs.readFileSync(path.join(__dirname, 'fixtures', `red-run-${name}.log`), 'utf8'));

test('R5.o: the log of a real red run (se-flow, 23 Dec) gives the test that failed and what it said, and for a job with no tests the step that failed', () => {
  const page = real('page');
  assert.match(page, /^Failed tests:\n\n- `R5\.d: R1\.d: each drawing of the flow page[^\n]*`\n\nWhat the first one says:\n\n```\n/);
  assert.match(page, /error: 'assert f-pull at 390 px: words that stand alone: got "provisional\? in box_may_take", want ""'/);
  assert.doesNotMatch(page, /# pass|Cleaning|# Subtest|2026-/, 'nothing of what passed, or of the cleaning up');
  assert.match(real('check'), /^The end of the step that failed:\n\n```\nRun test "\$PAGE[\s\S]*PAGE: failure\n[\s\S]*exit code 1\.\n```$/);
  assert.doesNotMatch(real('check'), /Runner Image|Cleaning/);
});

test('R5.o: the tests that failed are named, each once, by the words of the usual runners', () => {
  const said = causeIn(['ok 1 - fine', 'not ok 2 - R1.a: sorts', '  want 1, got 2', '--- FAIL: TestCount (0.00s)', 'FAILED tests/test_a.py::test_b - x', '\x1b[31m✖ a page\x1b[0m', 'test a::b ... FAILED', 'not ok 2 - R1.a: sorts', '##[error]Process completed with exit code 1.'].join('\n'));
  assert.match(said, /^Failed tests:\n\n- `R1\.a: sorts`\n- `TestCount`\n- `tests\/test_a\.py::test_b`\n- `a page`\n- `a::b`\n\nWhat the first one says:\n\n```\n  want 1, got 2\n```$/);
  assert.match(causeIn('one line'), /one line/, 'a log with no error line shows its end');
  assert.strictEqual(causeIn(''), 'Its log is empty.');
});

test('R5.o: 200 kB of log stay within what GitHub takes for a comment, and no line ends the block it stands in', () => {
  const said = causeIn(Array.from({ length: 4000 }, (_, i) => `not ok ${i} - ${'x'.repeat(60)} ${i}\n\`\`\`${'y'.repeat(900)}`).join('\n'));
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
