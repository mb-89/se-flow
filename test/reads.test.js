// A command reads what it needs, and says when it could not read it (SPEC R8.a, R8.c, R9.c, R3.a).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { spawnSync } = require('node:child_process');
const github = require('../src/node/github.js');
const engine = require('../src/engine.js');
const pull = require('../src/pull.js');
const { look } = require('../src/commands/moves.js');
const settings = require('../src/settings.js').defaults();
const project = require('../src/node/project.js');

const recorded = path.join(__dirname, 'fixtures', 'se-recorded.json.gz');
const fixture = JSON.parse(zlib.gunzipSync(fs.readFileSync(recorded)).toString('utf8'));
const BODY = fs.readFileSync(path.join(__dirname, 'fixtures', 'work-item.md'), 'utf8');
const run = (args, opts = {}) => spawnSync(process.execPath, [path.join(__dirname, '..', 'flow.html'), ...args],
  { encoding: 'utf8', ...opts, env: { ...process.env, FLOW_PROJECT: '', FLOW_FIXTURE: '', FLOW_CACHE: 'off', ...opts.env } });

// A folder tree: { path: text }; `git` marks its top as a Git tree.
function tree(files, git = true) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-reads-')));
  if (git) fs.mkdirSync(path.join(dir, '.git'));
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
  return dir;
}

test('R9.c: check finds the project from a subfolder, so a card with an invented facet fails there too', () => {
  const dir = tree({
    'se.yaml': 'components:\n  flow:\n    trace: ch6/trace.json\n', 'ch6/trace.json': '{"facets":{"Q5":"Test: x"}}',
    'se/internal/bad.md': BODY.replace('serves: [Q5]', 'serves: [F999.z]'), 'se/internal/good.md': BODY,
  });
  for (const cwd of [dir, path.join(dir, 'se', 'internal')]) {
    const at = (f) => run(['check', path.join(dir, 'se/internal', f), '--state', 'wait-output'], { cwd });
    assert.deepStrictEqual([at('bad.md').status, /serves F999\.z/.test(at('bad.md').stdout)], [1, true], cwd);
    assert.deepStrictEqual([at('good.md').status, at('good.md').stderr], [0, ''], cwd);
  }
});

test('R8.c: a command that finds no settings says so and where it looked; the search ends at the top of the Git tree', () => {
  const dir = tree({ 'flow.yaml': 'depth: 7\n', 'other/.git/HEAD': '', 'other/sub/good.md': BODY });
  const sub = path.join(dir, 'other', 'sub');
  const r = run(['check', 'good.md', '--state', 'wait-output'], { cwd: sub });
  assert.strictEqual(r.status, 0);
  assert.ok(r.stderr.startsWith(`flow: no se.yaml or flow.yaml in ${sub}, nor above it up to ${path.join(dir, 'other')}: every setting is its default, and no card is checked against a trace;`), r.stderr);
  assert.match(r.stderr, /remedy: /);
  assert.strictEqual(r.stderr.split('\n').length, 2, 'once');
  const s = run(['settings', '--json'], { cwd: sub });
  assert.strictEqual(JSON.parse(s.stdout).from, null, 'the answer stays JSON');
  // Outside a Git tree nothing says where the project ends.
  const plain = tree({ 'flow.yaml': 'depth: 7\n', 'sub/x': '' }, false);
  assert.deepStrictEqual([project.load(plain).values.depth, project.load(path.join(plain, 'sub')).from], [7, null]);
});

test('R8.c: the runner does not go on with defaults where the project\'s settings cannot be read', () => {
  const { make } = require('../src/node/runner/deps.js');
  const prev = process.env.FLOW_PROJECT;
  process.env.FLOW_PROJECT = tree({ 'flow.yaml': 'dept: 1\n' });
  try { assert.throws(() => make().settings(), /names the setting "dept"/); } finally {
    if (prev === undefined) delete process.env.FLOW_PROJECT; else process.env.FLOW_PROJECT = prev;
  }
});

// The recording, and how many answers a read takes.
function counted() {
  const api = github.fixtureApi(fixture);
  const t = { n: 0, api: (m, p) => { t.n += 1; return api(m, p); } };
  return t;
}

test('R8.a: moves and why of one card read the card and what it waits on, and answer as the whole plan does', async () => {
  const all = counted();
  const { plan, cards } = await github.read(fixture.repo, all.api);
  assert.strictEqual(all.n, 176);
  const cost = [];
  let wholes = 0;
  for (const c of cards.filter((x) => x.repo === plan.home)) {
    const t = counted();
    const one = await github.readCard(fixture.repo, t.api, c.number);
    cost.push(t.n);
    const { list } = await look(Object.assign(one, { whole: async () => { wholes += 1; return { plan }; } }), 'agent', settings);
    assert.deepStrictEqual(list,
      engine.moves(c, 'agent', { plan, settings, role: 'agent' }), `moves ${c.ref}`);
    const why = (p) => pull.why(c.number, { role: 'agent', plan: p, settings });
    const { held } = why(one.plan);
    if (!pull.needsWhole(held)) assert.deepStrictEqual(held, why(plan).held, `why ${c.ref}`);
  }
  cost.sort((a, b) => a - b);
  assert.deepStrictEqual([cost.length, cost[142], cost[256], cost[284]], [285, 3, 8, 93], 'the median, nine of ten, the most');
  assert.strictEqual(wholes, 144, 'the designs that only the queue or the depth may hold');
});

test('R8.c: pull, propose, why and moves name in their plain answer what they could not read', () => {
  const at = (...args) => run([...args, '--fixture', recorded], { cwd: __dirname });
  const line = /Not complete: could not read mb-89\/se-sandbox#34; each counts as an open issue\. Remedy: /;
  for (const args of [['pull', '--as', 'agent'], ['pull', '--as', 'person', '--all'], ['propose'], ['why', String(waiting), '--queue', 'review', '--as', 'person']]) {
    const r = at(...args);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, line, args.join(' '));
    assert.deepStrictEqual(JSON.parse(at(...args, '--json').stdout).unread.includes('mb-89/se-sandbox#34'), true, args.join(' '));
  }
  assert.match(at('moves', String(behindForeign)).stdout, line);
  const { incomplete, gaps } = require('../src/node/cards-source.js');
  assert.match(incomplete({ partial: true }).join(), /more than 60 issues of other repositories.* Remedy: /);
  assert.deepStrictEqual([incomplete({ unread: [] }), gaps({ unread: [] })], [[], {}]);
});
const waiting = fixture.responses[Object.keys(fixture.responses)[0]].find((i) => i.labels.some((l) => l.name === 'se:wait-input')).number;
const behindForeign = Number(/issues\/(\d+)/.exec(Object.keys(fixture.responses).find((k) => /blocked_by/.test(k) && fixture.responses[k].some((b) => b.state === 'open' && /se-sandbox$/.test(b.repository_url))))[1]);

// GitHub over a set of issues { n: { labels?, open?, at, by: [blockers], comments? } }, with ETags, and the saved copy.
function hub(issues) {
  const store = {};
  const cache = { get: (p) => store[p] || null, set: (p, etag, data, mark) => { store[p] = { etag, data, mark }; } };
  const isOpen = (n) => issues[n].open !== false;
  const issue = (n) => {
    const x = issues[n];
    const waits = Object.keys(issues).filter((m) => isOpen(m) && (issues[m].by || []).includes(Number(n)));
    return {
      number: Number(n), state: isOpen(n) ? 'open' : 'closed', updated_at: x.at || 't0', author_association: 'OWNER', comments: (x.comments || []).length,
      labels: (x.labels || ['se:package']).map((name) => ({ name })), repository_url: 'https://api.github.com/repos/o/r',
      issue_dependencies_summary: { blocked_by: (x.by || []).filter(isOpen).length, total_blocked_by: (x.by || []).length, blocking: waits.length },
    };
  };
  const answer = (p) => {
    const label = /labels=([^&]+)/.exec(p);
    if (label) return Object.keys(issues).filter(isOpen).map(issue).filter((i) => i.labels.some((l) => l.name === decodeURIComponent(label[1])));
    const [, n, rest] = /issues\/(\d+)(?:\/([\w/]+))?/.exec(p);
    return rest === 'comments' ? issues[n].comments : rest === 'dependencies/blocked_by' ? (issues[n].by || []).map(issue)
      : rest === 'dependencies/blocking' ? Object.keys(issues).filter((m) => (issues[m].by || []).includes(Number(n))).map(issue) : issue(n);
  };
  return async () => {
    const asked = [];
    const api = github.restApi('x', { cache, fetch: async (url, init) => {
      const p = url.replace('https://api.github.com/', '');
      const text = JSON.stringify(answer(p));
      const etag = require('node:crypto').createHash('sha1').update(text).digest('hex');
      asked.push(p.replace('repos/o/r/', '').replace(/\?.*/, ''));
      const status = init.headers['If-None-Match'] === etag ? 304 : 200;
      return { status, ok: status === 200, headers: { get: (h) => (h === 'etag' ? etag : null) }, text: async () => (status === 304 ? '' : text) };
    } });
    const r = await github.read('o/r', api);
    const by = Object.fromEntries(r.cards.map((c) => [c.number, c.blockedBy.map((b) => Number(b.split('#')[1]))]));
    return { by, asked: asked.filter((p) => p !== 'issues').sort(), cards: r.cards };
  };
}

test('R3.a: the next read of the plan asks nothing of a card that did not change', async () => {
  const issues = { 1: {}, 2: {}, 3: { by: [1] }, 4: { by: [1, 2] }, 5: { labels: ['se:package', 'se:sent-back'], comments: [{ body: 'x', author_association: 'OWNER', user: {} }] }, 6: { labels: ['se:milestone'], by: [3, 4] } };
  const read = hub(issues);
  const M = 'issues/6/dependencies/blocked_by';
  assert.deepStrictEqual((await read()).asked, ['issues/3/dependencies/blocked_by', 'issues/4/dependencies/blocked_by', 'issues/5/comments', M]);
  let r = await read();
  assert.deepStrictEqual([r.asked, r.by], [[M], { 1: [], 2: [], 3: [1], 4: [1, 2], 5: [], 6: [3, 4] }]);
  assert.strictEqual(r.cards.find((c) => c.number === 5).comments.length, 1);
  // A changed card is asked, and then not again.
  issues[4].at = 't1';
  assert.deepStrictEqual((await read()).asked, ['issues/4/dependencies/blocked_by', M]);
  assert.deepStrictEqual((await read()).asked, [M]);
  // A new link changes the counts, not the time.
  issues[3].by = [1, 2];
  r = await read();
  assert.deepStrictEqual([r.asked, r.by[3]], [['issues/3/dependencies/blocked_by', M], [1, 2]]);
  // One blocker for another: no count of the card changes.
  issues[3].by = [2, 5];
  assert.deepStrictEqual((await read()).by[3], [2, 5]);
  // One blocker closes and another opens again.
  Object.assign(issues, { 7: { open: false }, 8: { by: [2, 7] } });
  assert.deepStrictEqual((await read()).by[8], [2]);
  issues[2].open = false;
  issues[7].open = true;
  assert.deepStrictEqual((await read()).by[8], [7]);
});

test('R3.a: an exchange of blockers is seen also where an issue that is no card waits on the old one', async () => {
  const issues = { 1: {}, 2: {}, 3: { by: [1] }, 9: { labels: [], by: [1] } };
  const read = hub(issues);
  assert.deepStrictEqual((await read()).by[3], [1]);
  issues[3].by = [2];
  assert.deepStrictEqual((await read()).by[3], [2]);
});

test('R3.a: what no count and no time shows is seen the next day: a saved answer without a request holds for one day', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2030, 0, 1, 12) });
  const issues = { 1: {}, 2: {}, 3: { by: [1] }, 4: { by: [2] } };
  const read = hub(issues);
  await read();
  Object.assign(issues[3], { by: [2] });
  Object.assign(issues[4], { by: [1] });
  t.mock.timers.setTime(Date.UTC(2030, 0, 2, 12));
  const r = await read();
  assert.deepStrictEqual([r.by[3], r.by[4]], [[2], [1]]);
  assert.deepStrictEqual((await read()).asked, []);
});

test('R8.c: the channel of serve gives a refusal alone, and the note on the settings goes to standard error', () => {
  const one = run(['serve'], { cwd: tree({}), input: '{"id":2,"cmd":"how","args":["boss"]}\n' });
  assert.match(JSON.parse(one.stdout).error, /^flow: how: no role "boss"/);
  assert.match(one.stderr, /^flow: no se\.yaml or flow\.yaml/);
});

test('R3.a: on the recorded plan of 286 cards, a second read with nothing changed asks 8 answers, not 176', async () => {
  const store = {};
  const cache = { get: (p) => store[p] || null, set: (p, etag, data, mark) => { store[p] = { etag, data, mark }; } };
  const answers = github.fixtureApi(fixture);
  const read = async () => {
    const api = github.restApi('x', { cache, fetch: async (url, init) => {
      let a;
      try { a = await answers('GET', url.replace('https://api.github.com/', '')); } catch (e) { return { status: 404, ok: false, headers: { get: () => null }, text: async () => '{}' }; }
      const status = init.headers['If-None-Match'] === 'e' ? 304 : 200;
      return { status, ok: status === 200, headers: { get: (h) => (h === 'etag' ? 'e' : null) }, text: async () => (status === 304 ? '' : JSON.stringify(a)) };
    } });
    const r = await github.read(fixture.repo, api);
    return [api.stats.requests, JSON.stringify(r.cards)];
  };
  const [first, cards] = await read();
  const [second, same] = await read();
  assert.strictEqual(same, cards);
  // The lists, the issue of another repository, and three cards with a blocker that the lists do not hold.
  assert.deepStrictEqual([first, second], [176, 8]);
});
