// The tab Statistics as the page shows it (SPEC R5.e): when it asks GitHub, what it keeps, and what it says when a part fails. How the
// numbers are counted is of src/statistics.js (statistics.test.js); how the tab looks is tested in test/page/run.cjs.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { page } = require('./page-el.js');
const { answer } = require('./page/fake-graphql.cjs');
const STORE = require('../src/page/store.js');
const { PACKAGE, LABEL } = require('../src/page/labels.js');
const { statistics } = require('../src/page/statistics.js');

const DAY = 86400000, ago = (days) => new Date(Date.now() - days * DAY).toISOString();
const id = (x) => crypto.createHash('sha1').update(x).digest('hex');
// A repository with a commit for each of these, { path: text }, one a day and the last one today. A path is in one folder.
function inGit(days) {
  const texts = new Map(), folders = new Map();
  const folder = (all) => { const oid = id(JSON.stringify(all.map((x) => [x.name, x.oid]))); folders.set(oid, all); return oid; };
  const commits = days.map((files, k) => {
    const by = new Map();
    for (const [path, text] of Object.entries(files)) { const [dir, name] = path.split('/'), oid = id(text); texts.set(oid, Buffer.from(text)); by.set(dir, (by.get(dir) || []).concat({ name, oid, text: Buffer.from(text) })); }
    return { sha: id('commit ' + k), top: folder([...by].map(([name, all]) => ({ name, oid: folder(all), text: null }))), date: ago(days.length - 1 - k), parents: k ? [id('commit ' + (k - 1))] : [] };
  });
  return { commits: commits.reverse(), folder: (oid) => folders.get(oid) || null, text: (oid) => texts.get(oid) || null, disk: 47000 };
}
// Each day one line of code more, and one test more.
const growing = (n) => Array.from({ length: n }, (_, k) => ({ 'src/a.js': 'x\n'.repeat(k + 1), 'test/a.js': "test('x', f);\n".repeat(k + 1) }));
const issue = (number, created, closed, labels = []) => ({ number, created_at: ago(created), closed_at: closed == null ? null : ago(closed), state_reason: closed == null ? null : 'completed', updated_at: ago(closed == null ? created : closed), labels: [PACKAGE, ...labels] });
const run = (n, days, minutes, conclusion = 'success') => { const at = Date.parse(ago(days)) - 3600000, time = (m) => new Date(at + m * 60000).toISOString(); return { id: n, workflow_id: 9, event: 'push', status: 'completed', conclusion, created_at: time(0), run_started_at: time(0), updated_at: time(minutes) }; };

// The tab over a GitHub of the test. hub: { issues, git, runs, refuse(what, path): an error, or null }; device: what is kept, by repository.
function tab(hub, { repos = ['acme/proj'], device = new Map() } = {}) {
  const p = page(), root = p.el('div', { id: 'statistics' }), w = { asked: [], objects: [], list: 0, hold: null };
  p.document.body.append(root);
  STORE.open = (name) => ({ stateDo: async (mode, act) => act({ get: (k) => device.get(k), put: (v, k) => { device.set(k, JSON.parse(JSON.stringify(v))); }, clear: () => device.clear() }) });
  const gh = async (path, o = {}) => {
    const q = (o.body || {}).query || '', what = path !== '/graphql' ? (/\/runs$/.test(path.split('?')[0]) ? 'runs' : /jobs/.test(path) ? 'jobs' : /trees/.test(path) ? 'files' : /issues/.test(path) ? 'whole issues' : 'repository') : /[^:]issues\(/.test(q) ? 'issues' : /history/.test(q) ? 'commits' : /Blob/.test(q) ? 'texts' : 'lines';
    w.asked.push(what);
    if (what === 'lines') w.objects.push((q.match(/:object\(/g) || []).length);
    if (w.hold) await w.hold;
    const no = hub.refuse && hub.refuse(what, path);
    if (no) throw no;
    if (what === 'runs') return { data: { workflow_runs: hub.runs || [] } };
    if (what === 'jobs') return { data: { jobs: [['tests', 20], ['a word', 0.2]].map(([name, m]) => ({ name, started_at: ago(0), completed_at: new Date(Date.parse(ago(0)) + m * 60000).toISOString(), html_url: 'https://github.com/j' })) } };
    if (what === 'files') return { data: { truncated: false, tree: [{ path: 'src', type: 'tree' }, { path: 'src/a.js', type: 'blob', size: 2048 }] } };
    if (what === 'whole issues') return { data: hub.issues.map((i) => ({ ...i, labels: i.labels.map((name) => ({ name })) })) };
    if (what === 'repository') return { data: { default_branch: 'main', size: 1024 } };
    const data = answer(q, hub.git, {}, hub.issues);
    o.good(data);
    return { data };
  };
  const make = () => statistics({ $: p.$, el: p.el, gh, repoPath: (r) => '/repos/' + r, nextLink: () => null, repos: () => repos, turn: () => ({ waits: 2, ready: 12, backlog: 3 }), list: () => { w.list += 1; } });
  let s = make();
  const button = () => p.$('[data-act="update-statistics"]'), rest = () => new Promise(setImmediate);
  const update = async () => { w.asked.length = 0; button().click(); while (button().disabled && !w.hold) await rest(); return w.asked.join(); };
  const row = (name) => root.querySelectorAll('.stats .row').find((x) => x.querySelector('span').textContent === name);
  return { ...p, w, root, repos, device, rest, update, row, button, show: () => s.show(), listed: () => s.listed(), forget: () => s.forget(), when: () => root.tell('.when')[0], rows: () => root.querySelectorAll('.stats .row').map((x) => x.querySelector('span').textContent + ' ' + x.querySelector('b').textContent),
    // The next start of the page, with what the device has.
    again: async () => { root.replaceChildren(); s = make(); w.asked.length = 0; await s.show(); } };
}
const refused = (status, message) => Object.assign(new Error(message), { status });
const whole = () => ({ issues: [issue(1, 5), issue(2, 5, 1, [LABEL.done]), issue(3, 2)], git: inGit(growing(3)), runs: [run(1, 0, 32), run(2, 1, 21), run(3, 2, 9, 'failure')] });
const ROWS = ['Waiting for you 2', 'Ready for agents 12', 'Backlog 3', 'Check time 32 min', 'Lines of code 3', 'Size 46 MB', 'Tests 3'];

test('R5.e: the tab asks GitHub only on the click, and then shows the plan and the rows', async () => {
  const t = tab(whole());
  await t.show();
  assert.deepStrictEqual([t.w.asked, t.when(), t.rows()], [[], 'Not updated yet', []]);
  assert.strictEqual(await t.update(), 'issues,commits,lines,lines,texts,texts,runs,runs,jobs');
  assert.match(t.when(), /^Last updated /);
  assert.deepStrictEqual(t.rows(), ROWS);
  assert.strictEqual(t.root.tell('.pace span')[0], '2Open');
});

test('R5.e: the next start shows the last numbers at once and asks nothing; the next click asks only for what is new', async () => {
  const t = tab(whole());
  await t.show();
  await t.update();
  await t.again();
  assert.deepStrictEqual([t.w.asked, t.rows()], [[], ROWS]);
  assert.strictEqual(await t.update(), 'issues,commits,runs');
  assert.deepStrictEqual(t.rows(), ROWS);
});

test('R5.e: after a new commit a click asks only for the folders that changed', async () => {
  const hub = whole(), t = tab(hub), days = growing(3);
  await t.show();
  await t.update();
  hub.git = inGit([...days, { ...days[2], 'src/b.js': 'y\ny\n' }]);
  t.w.objects.length = 0;
  await t.update();
  assert.deepStrictEqual([t.w.objects, t.rows()[4], t.rows()[6]], [[1, 1], 'Lines of code 5', 'Tests 3'], 'the commit, and its folder src; the tests are as they were');
});

test('R5.e: a part that fails says why in plain words; its old numbers stay, and the other parts are new', async () => {
  const hub = whole(), t = tab(hub);
  await t.show();
  await t.update();
  hub.issues.push(issue(4, 0));
  for (const [e, says] of [[refused(403, 'Resource not accessible'), 'the token may not read Contents.'], [refused(429, 'slow down'), 'GitHub takes no more questions for now (slow down).'], [refused(401, 'Bad credentials..'), 'GitHub lets no token in (Bad credentials).'], [refused(502, 'boom'), 'GitHub could not answer the question about the commits (boom).'], [refused(-1, 'network'), 'the connection broke off.']]) {
    hub.refuse = (what) => (what === 'commits' ? e : null);
    await t.update();
    assert.strictEqual(t.when(), 'Lines and tests not updated: ' + says);
    assert.deepStrictEqual(t.rows(), ROWS);
    assert.strictEqual(t.root.tell('.pace span')[0], '3Open', 'the burn-down is new');
  }
  hub.refuse = (what) => (what === 'commits' || what === 'runs' ? refused(-1, 'network') : null);
  await t.update();
  assert.strictEqual(t.when(), 'Lines, tests and check time not updated: the connection broke off.', 'one cause is said once');
  await t.again();
  assert.match(t.when(), /^Lines, tests and check time not updated/, 'also after a restart');
  hub.refuse = null;
  await t.update();
  assert.match(t.when(), /^Last updated /);
});

test('R5.e: where GraphQL does not give the issues they come the slow way, and the tab says so; where nothing gives them no chart changes', async () => {
  const hub = whole(), t = tab(hub);
  hub.refuse = (what) => (what === 'issues' ? refused(200, 'no issues') : null);
  await t.show();
  await t.update();
  assert.strictEqual(t.when(), 'All is updated, but the issues came the slow way: GitHub refused the question about the issues (no issues).');
  assert.strictEqual(t.root.tell('.pace span')[0], '2Open');
  hub.refuse = (what) => (/issues/.test(what) ? refused(502, 'boom') : null);
  await t.update();
  assert.strictEqual(t.when(), 'No chart updated: GitHub could not answer the question about the issues (boom).');
  assert.strictEqual(t.rows().length, 7);
});

test('R5.e: the burn-down is on the screen and on the device before the parts after it; "Clear cache" brings nothing back', async (at) => {
  const hub = whole(), t = tab(hub);
  await t.show();
  let go;
  const slow = new Promise((ok) => { go = ok; });
  at.after(go); // a red test ends at once, too
  hub.refuse = (what) => { if (what === 'issues') t.w.hold = slow; return null; };
  await t.update();
  for (let k = 0; k < 9; k += 1) await t.rest();
  assert.match(t.when(), /^Reading 1 of \d/);
  assert.strictEqual(t.root.tell('.pace span')[0], '2Open');
  assert.strictEqual(Object.keys(t.device.get('acme/proj').issues).length, 3);
  await t.forget();
  t.w.hold = null;
  hub.refuse = null;
  go();
  while (t.button().disabled) await t.rest();
  assert.deepStrictEqual([t.when(), t.rows(), t.device.size], ['Not updated yet', [], 0]);
});

test('R5.e: each repository has its own numbers; one that leaves the list leaves the tab', async () => {
  const repos = ['acme/proj', 'acme/obs'], t = tab(whole(), { repos });
  await t.show();
  await t.update();
  const [one, two] = [0, 1].map((n) => () => t.$('.names').children[n].click());
  two();
  assert.deepStrictEqual([t.when(), t.rows()], ['Not updated yet', []]);
  one();
  assert.deepStrictEqual(t.rows(), ROWS);
  repos.shift();
  t.listed();
  assert.deepStrictEqual([t.$('.names').hidden, t.when()], [true, 'Not updated yet']);
});

test('R5.e: a tap on "Waiting for you" opens the list; the row Size asks once for the largest files of a commit', async () => {
  const t = tab(whole());
  await t.show();
  await t.update();
  t.row('Waiting for you').click();
  assert.strictEqual(t.w.list, 1);
  const open = async () => { t.w.asked.length = 0; t.row('Size').click(); for (let k = 0; k < 5; k += 1) await t.rest(); return t.w.asked.join(); };
  assert.strictEqual(await open(), 'files');
  const more = t.row('Size').parentNode.tell('li');
  assert.ok(more.some((x) => x === 'a.js2 KB'), more.join());
  await open();
  assert.strictEqual(await open(), '', 'closed and opened again');
});

test('R5.e: the row of the check names the slowest jobs of its newest green run, and how many runs were red', async () => {
  const t = tab(whole());
  await t.show();
  await t.update();
  assert.deepStrictEqual(t.row('Check time').parentNode.tell('li'), ['tests20 min', 'Red runs1 of the last 3']);
  const slow = whole();
  slow.runs = [run(1, 0, 32), run(2, 1, 30), run(3, 3, 3), run(4, 5, 2), run(5, 6, 2), run(6, 7, 2)];
  const s = tab(slow);
  await s.show();
  await s.update();
  s.$('.due').click();
  await s.rest();
  assert.strictEqual(s.row('Check time').parentNode.open, true, 'the sign "Clean up" opens its row');
});
