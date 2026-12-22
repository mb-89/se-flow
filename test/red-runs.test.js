// The runs on main that are red (SPEC R5.q, R6.g).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, redRuns, ownerTask, sentence, told, age, LAST } = require('../src/red-runs.js');
const { WORKFLOWS } = require('../src/parts.js');

const NOW = Date.parse('2026-12-22T12:00:00Z');
const at = (h) => new Date(NOW - h * 3600000).toISOString();
const flow = (over) => ({ id: 1, name: 'pages', path: '.github/workflows/pages.yml', state: 'active', html_url: 'w', ...over });
const runs = (...ends) => new Map([[1, ends.map((conclusion, i) => ({ id: 10 + i, conclusion, created_at: at(i + 1), html_url: `r${i}` }))]]);
const judge = (over, ...ends) => redRuns([flow(over)], runs(...ends), NOW)[0];

test('R5.q: the newest finished run decides; the streak and the age go back to the first red one', () => {
  assert.strictEqual(judge({}, 'success', 'failure'), undefined);
  assert.strictEqual(judge({}), undefined, 'no finished run is not judged');
  const x = judge({}, 'failure', 'timed_out', 'startup_failure', 'success', 'failure');
  assert.deepStrictEqual([x.count, x.since, x.run, x.href, x.atLeast], [3, Date.parse(at(3)), 10, 'r0', false]);
  assert.strictEqual(judge({}, 'cancelled', 'skipped', 'failure', 'success').count, 1, 'a cancelled run says nothing');
  const all = judge({}, ...Array(LAST).fill('failure'));
  assert.strictEqual(sentence({ ...all, reason: 'No artifact' }, NOW), 'red for at least 20 h, at least 20 runs in a row. No artifact.');
});

test('R5.q: what the round starts again is red from the second run on; a workflow that GitHub switched off is named, one that a person did is not', () => {
  for (const w of [WORKFLOWS.runner, WORKFLOWS.sweep]) {
    assert.strictEqual(judge({ path: `.github/workflows/${w.file}` }, 'failure', 'success'), undefined);
    assert.strictEqual(judge({ path: `.github/workflows/${w.file}` }, 'failure', 'failure').count, 2);
  }
  assert.strictEqual(judge({ state: 'disabled_inactivity' }).off, true);
  assert.strictEqual(judge({ state: 'disabled_manually' }, 'failure'), undefined);
});

test('R5.q: what only the owner can repair is named, and nothing for another failure', () => {
  for (const m of ['Resource not accessible by integration', 'Resource not accessible by personal access token', 'gh: HTTP 403', 'remote: Permission to o/r.git denied to x', 'refusing to allow it without `workflows` permission']) assert.match(ownerTask([m]), /^Give this workflow the right it lacks/, m);
  for (const m of ['Bad credentials', 'HTTP 401: x']) assert.match(ownerTask([m]), /^Renew the token/, m);
  assert.strictEqual(ownerTask(['Multiple artifacts named "github-pages" were unexpectedly found for this workflow run. Artifact count is 2.']), '');
  assert.deepStrictEqual([45 * 60000, 5 * 3600000, 47 * 3600000, 49 * 3600000].map(age), ['45 min', '5 h', '47 h', '2 d']);
});

// GitHub's answers by the start of the path; a number is a refusal.
const github = (answers, asked = []) => async (path, pick) => {
  asked.push(path);
  const k = Object.keys(answers).filter((x) => path.startsWith(x)).sort((a, b) => b.length - a.length)[0];
  const a = answers[k];
  if (typeof a === 'number') throw Object.assign(new Error('no'), { status: a });
  return pick(a);
};
const run = (id, conclusion, h) => ({ id, workflow_id: 1, conclusion, created_at: at(h), html_url: `https://github.com/o/r/actions/runs/${id}` });
const ANSWERS = {
  '': { default_branch: 'main' }, '/actions/workflows?': { workflows: [flow(), flow({ id: 2, name: 'gone', path: '.github/workflows/gone.yml' }), flow({ id: 3, name: 'quiet', path: '.github/workflows/quiet.yml' })] },
  '/actions/runs?': { workflow_runs: [] }, '/actions/runs?branch=main&status=failure': { workflow_runs: [run(5, 'failure', 1), { ...run(6, 'failure', 2), workflow_id: 2 }] },
  '/contents/.github/workflows': [{ name: 'pages.yml' }, { name: 'quiet.yml' }], '/actions/workflows/1/runs': { workflow_runs: [run(5, 'failure', 1), run(4, 'success', 3)] },
  '/actions/runs/5/jobs': { jobs: [{ id: 50, conclusion: 'failure' }, { id: 51, conclusion: 'success' }] },
  '/check-runs/50/': [{ annotation_level: 'warning', message: 'old node' }, { annotation_level: 'failure', message: 'Process completed with exit code 1.' }, { annotation_level: 'failure', message: 'Error: Two\n artifacts' }],
};

test('R5.q: a quiet main costs five questions; the runs and the reason are asked only of a workflow with a failure whose file is there', async () => {
  const asked = [];
  const { red } = await read({ ask: github(ANSWERS, asked), now: NOW });
  assert.deepStrictEqual(red.map(told), ['`pages` is red on main: Two artifacts. https://github.com/o/r/actions/runs/5']);
  assert.strictEqual(asked.length, 9);
  assert.ok(!asked.some((p) => /workflows\/[23]\/|check-runs\/51/.test(p)));
  const quiet = [];
  assert.deepStrictEqual(await read({ ask: github({ ...ANSWERS, '/actions/runs?branch=main&status=failure': { workflow_runs: [] } }, quiet) }), { red: [] });
  assert.strictEqual(quiet.length, 5);
});

test('R5.q: runs that the token may not read are unread, not green; a reason that it may not read is said; a wait of GitHub is neither', async () => {
  assert.deepStrictEqual(await read({ ask: github({ ...ANSWERS, '/actions/workflows?': 403 }) }), { unread: true });
  const { red } = await read({ ask: github({ ...ANSWERS, '/check-runs/50/': 403 }), now: NOW });
  assert.strictEqual(sentence(red[0], NOW), 'red for 1 h, 1 run. Reason not read.');
  await assert.rejects(read({ ask: github({ ...ANSWERS, '/actions/workflows?': 403 }), waits: () => true }));
});
