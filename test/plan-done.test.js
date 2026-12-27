// What is done of the plan (SPEC R5.x, R5.i): what the Plan reads of it, how often, and what it keeps.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { PACKAGE } = require('../src/page/labels.js');
const { planDone } = require('../src/page/plan-done.js');

const closed = (number, title, more) => ({ number, title, body: '', state: 'closed', state_reason: 'completed', updated_at: `2026-12-0${number}T10:00:00Z`, labels: [{ name: PACKAGE }], ...more });
// pages: the answers of GitHub, one after the other; a number is a refusal. kept: what the device has. wait: so many ms nothing may be asked.
function plan(pages, { kept = null } = {}) {
  const w = { asked: [], kept, wait: 0, drawn: 0, failed: [] };
  const make = () => planDone({
    gh: async (path) => { w.asked.push(path); const x = pages.shift(); if (x === undefined) throw new Error('asked too often'); if (typeof x === 'number') throw Object.assign(new Error('no'), { status: x }); return { data: x.issues || x, link: x.next || null }; },
    repoPath: (r) => '/repos/' + r, nextLink: (link) => link, load: () => (w.kept ? JSON.parse(w.kept) : {}), store: (text) => { w.kept = text; }, wait: () => w.wait, changed: () => { w.drawn += 1; }, failed: (e) => w.failed.push(e.status),
  });
  w.d = make();
  w.again = () => { w.d = make(); return w.d; }; // the next visit of the page
  w.names = (repo = 'acme/proj') => (w.d.of(repo) || []).map((x) => x.number + ' ' + x.title).join(', ');
  return w;
}
const rest = () => new Promise(setImmediate);

test('R5.x: until they are read the done issues are not known; then all pages count, and a pull request or a dropped issue does not', async () => {
  const w = plan([{ issues: [closed(1, 'AB1 One'), closed(2, 'AB2 Dropped', { state_reason: 'not_planned' })], next: '/page2' }, [closed(3, 'AB3 Three'), closed(4, 'A pull request', { pull_request: {} })]]);
  assert.strictEqual(w.d.of('acme/proj'), null, 'not read: this is no 0');
  w.d.read(['acme/proj']);
  await rest();
  assert.strictEqual(w.names(), '1 AB1 One, 3 AB3 Three');
  assert.strictEqual(w.d.of('acme/proj')[0].pid, 'AB1', 'its ID, for its line');
  assert.ok(w.asked[0].startsWith('/repos/acme/proj/issues?') && w.asked[0].includes('state=closed') && w.asked[0].includes(encodeURIComponent(PACKAGE)), w.asked[0]);
  assert.strictEqual(w.drawn, 1);
});

test('R5.i: one visit asks once, and the next one only for what changed since', async () => {
  const w = plan([[closed(1, 'AB1 One'), closed(2, 'AB2 Two')], [closed(2, 'AB2 Two', { state: 'open', updated_at: '2026-12-05T10:00:00Z' }), closed(4, 'AB4 Four')]]);
  w.d.read(['acme/proj']);
  await rest();
  w.d.read(['acme/proj']);
  await rest();
  assert.strictEqual(w.asked.length, 1);
  w.again();
  assert.strictEqual(w.names(), '1 AB1 One, 2 AB2 Two', 'the device has them at once');
  w.d.read(['acme/proj']);
  await rest();
  assert.ok(w.asked[1].endsWith('&since=' + encodeURIComponent('2026-12-02T10:00:00Z')), w.asked[1]);
  assert.strictEqual(w.names(), '1 AB1 One, 4 AB4 Four', 'one that opened again is not done');
});

test('R5.x: a poll that sees an issue close or open again moves it, with no read', async () => {
  const w = plan([[closed(1, 'AB1 One')]]);
  w.d.see('acme/proj', closed(9, 'AB9 Early'));
  assert.strictEqual(w.d.of('acme/proj'), null, 'one issue is not all of them');
  w.d.read(['acme/proj']);
  await rest();
  w.d.see('acme/proj', closed(5, 'AB5 Five'));
  w.d.see('acme/proj', closed(1, 'AB1 One', { state: 'open' }));
  assert.strictEqual(w.names(), '5 AB5 Five');
  assert.strictEqual(w.asked.length, 1);
  w.again();
  assert.strictEqual(w.names(), '5 AB5 Five', 'and the device keeps it');
});

test('R5.x: while GitHub wants the page to wait nothing is asked, and after that it reads', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const w = plan([[closed(1, 'AB1 One')]]);
  w.wait = 5000;
  w.d.read(['acme/proj']);
  assert.deepStrictEqual([w.asked.length, w.drawn], [0, 0]);
  w.wait = 0;
  t.mock.timers.tick(5001);
  assert.strictEqual(w.drawn, 1, 'it asks to be drawn, and so read, again');
  w.d.read(['acme/proj']);
  await rest();
  assert.strictEqual(w.names(), '1 AB1 One');
});

test('R5.x: a repository that fails says so, holds up no other, and is asked again after a minute', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const w = plan([500, [closed(1, 'OB1 One')], [closed(2, 'AB2 Two')]]);
  w.d.read(['acme/proj', 'acme/obs']);
  await rest();
  assert.deepStrictEqual([w.failed, w.d.of('acme/proj'), w.names('acme/obs')], [[500], null, '1 OB1 One']);
  w.d.read(['acme/proj']);
  assert.strictEqual(w.asked.length, 2, 'not at once');
  t.mock.timers.tick(60000);
  w.d.read(['acme/proj']);
  await rest();
  assert.strictEqual(w.names(), '2 AB2 Two');
});

test('R5.x: a kept record of another shape is read anew; "forget" takes all from the device, also what is still on its way', async () => {
  const w = plan([[closed(1, 'AB1 One')], [closed(2, 'AB2 Two')]], { kept: JSON.stringify({ 'acme/proj': { list: 3 } }) });
  assert.strictEqual(w.d.of('acme/proj'), null);
  w.d.read(['acme/proj']);
  await rest();
  assert.strictEqual(w.names(), '1 AB1 One');
  w.d.forget();
  assert.deepStrictEqual([w.kept, w.d.of('acme/proj')], [null, null]);
  w.d.read(['acme/proj']);
  w.d.forget();
  await rest();
  assert.deepStrictEqual([w.kept, w.d.of('acme/proj')], [null, null], 'the answer that came late');
});
