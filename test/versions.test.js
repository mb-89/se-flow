// Every card update names its model (the person's decision of 21 Dec, se-flow #27, point 2): the Versions table's
// Model column, push's refusal, and the runner's own row. SPEC R4.a, R7.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { TIERS } = require('../src/model.js');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const versions = require('../src/template/versions.js');
const acts = require('../src/acts.js');
const def = require('../flow.json');
const runner = require('../src/node/runner/run.js');

const BODY = fs.readFileSync(path.join(__dirname, 'fixtures', 'work-item.md'), 'utf8');
const ROW = { date: '2026-12-21', event: 'Build', model: 'sonnet', what: 'Built it.' };

test('R4.a: a Versions row names its model: the check refuses an update without one, with the remedy', () => {
  const before = versions.stamp('', BODY, Object.assign({}, ROW, { event: 'Design', model: 'opus' }));
  assert.deepStrictEqual(versions.check('', before), []);
  assert.match(versions.check(before, BODY)[0], /no "## Versions" table/);
  assert.match(versions.check(before, before)[0], /the newest Versions row is v1, as before the update; add v2/);
  const noModel = before.replace('| Version | Date | Event | Model | What changed |', '| Version | Date | Event | What changed |').replace(/\| Design \| opus \|/, '| Design |');
  assert.match(versions.check('', noModel)[0], /no Model column/);
  const bad = versions.stamp(before, before, Object.assign({}, ROW, { model: '' }));
  assert.match(versions.check(before, bad)[0], /row v2 names no model/);
  assert.deepStrictEqual([TIERS.sonnet, TIERS.opus, TIERS.haiku, 'person', ''].map(versions.modelWord), ['sonnet', 'opus', 'haiku', 'person', '']);
  for (const m of ['haiku', 'sonnet', 'opus', 'person', TIERS.sonnet]) assert.deepStrictEqual(versions.check(before, versions.stamp(before, before, Object.assign({}, ROW, { model: m }))), [], m);
});

test('R4.a: stamp adds the runner\'s row, fills the model into the writer\'s own new row, and gives an old table its Model column', () => {
  const old = '---\nid: A\n---\n## Versions\n\n| Version | Date | Event | What changed |\n|---|---|---|---|\n| v1 | 2026-12-14 | Initial version | x |\n\n## Overview\n';
  const added = versions.stamp(old, old, ROW);
  assert.match(added, /\| Version \| Date \| Event \| Model \| What changed \|/);
  assert.match(added, /\| v1 \| 2026-12-14 \| Initial version \|  \| x \|\n\| v2 \| 2026-12-21 \| Build \| sonnet \| Built it\. \|/);
  const own = added.replace('| v2 | 2026-12-21 | Build | sonnet | Built it. |', '| v2 | 2026-12-21 | Build |  | My own words. |');
  assert.match(versions.stamp(old, own, Object.assign({}, ROW, { model: 'haiku' })), /\| v2 \| 2026-12-21 \| Build \| haiku \| My own words\. \|/);
  // A body with no section gets one after its front matter.
  assert.match(versions.stamp('', '---\nid: A\n---\n# T\n', ROW), /^---\nid: A\n---\n\n## Versions\n\n\| Version/);
});

test('R4.a: push refuses an update whose Versions row names no model; the same body with the row passes', () => {
  const card = { number: 7, title: 'ER1.4', body: 'old', labels: [def.states.find((s) => s.id === 'design').labels[0]], open: true, state: 'design', marks: {} };
  assert.throws(() => acts.steps(card, 'push', { role: 'agent', body: BODY }), /#7: the update names no model: .*remedy: add the row, then push again/);
  const ok = acts.steps(card, 'push', { role: 'agent', body: versions.stamp('old', BODY, Object.assign({}, ROW, { event: 'Design', model: 'opus' })) });
  assert.strictEqual(ok.to, 'wait-input');
  assert.doesNotThrow(() => acts.steps(Object.assign({}, card, { body: BODY }), 'push', { role: 'agent' }), 'no change of the body, nothing to name');
});

test('R4.a: push fills an empty Model cell of the new row with the tier of the phase, and keeps a named one', () => {
  const card = { number: 7, title: 'ER1.4', body: 'old', labels: [def.states.find((s) => s.id === 'design').labels[0]], open: true, state: 'design', marks: {} };
  const empty = versions.stamp('old', BODY, Object.assign({}, ROW, { event: 'Design', model: '' }));
  const filled = acts.steps(card, 'push', { role: 'agent', body: empty }).steps.find((s) => s.method === 'PATCH').body.body;
  assert.match(filled, /\| v1 \| 2026-12-21 \| Design \| opus \| Built it\. \|/);
  const named = versions.stamp('old', BODY, Object.assign({}, ROW, { event: 'Design', model: 'person' }));
  assert.strictEqual(versions.fill('old', named, 'opus'), named);
});

test('R7: the runner stamps its row with the model it ran on before it pushes', async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-models-'));
  for (const d of ['in', 'out']) fs.mkdirSync(path.join(work, d));
  const old = BODY.replace(/^## Design[\s\S]*$/m, '');
  fs.writeFileSync(path.join(work, 'in', 'card.md'), old);
  fs.writeFileSync(path.join(work, 'out', 'card.md'), BODY);
  fs.writeFileSync(path.join(work, 'out', 'report.md'), 'Design written.\nMore.');
  fs.writeFileSync(path.join(work, 'out', 'result.json'), JSON.stringify({ ended: true, is_error: false, model: TIERS.opus }));
  fs.writeFileSync(path.join(work, 'claim.json'), JSON.stringify({ number: 7, title: 'ER1.4', phase: 'design', model: TIERS.opus, base: 'main' }));
  const pushed = [];
  const ctx = { work, repo: 'o/r', runUrl: 'RUN', settings: { runner_budget_usd: 100 }, say: () => {}, deps: { claimOf: async () => ({ held: true }), push: async (repo, n, body) => { pushed.push(body); } } };
  assert.strictEqual(await runner.handIn(ctx), 0);
  assert.strictEqual(pushed.length, 1);
  assert.match(pushed[0], /\| v1 \| \d{4}-\d\d-\d\d \| Design \| opus \| Design written\. \|/);
  assert.deepStrictEqual(versions.check(old, pushed[0]), [], 'the push the runner makes passes the check');
});

