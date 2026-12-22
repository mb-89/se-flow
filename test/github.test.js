// Reading the cards from GitHub (SPEC R3, PLAN A2): few requests, with paging; tests use recordings, never the net.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const github = require('../src/node/github.js');
const token = require('../src/node/token.js');
const { tmp } = require('./tmp.js');

const fixture = require('./fixtures/se-shaped.json');

test('R3.a: the reader asks only what pull needs: the labels\' issues, blockers of blocked ones, comments of sent-back and blessed ones', async () => {
  const asked = [];
  const api = github.fixtureApi(fixture);
  const r = await github.read('mb-89/SE', (m, p) => { asked.push(p); return api(m, p); });
  assert.strictEqual(asked.length, Object.keys(fixture.responses).length, 'every recorded answer is asked once, nothing more');
  assert.strictEqual(new Set(asked).size, asked.length);
  const c = r.plan.card(202);
  assert.deepStrictEqual([c.state, c.blockedBy], ['ready', ['mb-89/se#201']]);
  assert.deepStrictEqual(r.plan.card(201).blocking, ['mb-89/se#202']);
  assert.ok(r.plan.card(204).comments.length === 1 && r.plan.card(204).answer.act === 'bless');
  assert.strictEqual(r.plan.card(201).comments, null, 'a ready card\'s comments are not read');
});

test('R3.a: the reader goes page by page until a page is not full', async () => {
  const issue = (n) => ({ number: n, state: 'open', labels: [{ name: 'se:package' }], author_association: 'OWNER' });
  const pages = { 1: Array.from({ length: 100 }, (_, i) => issue(i + 1)), 2: [issue(101)] };
  const asked = [];
  const r = await github.read('o/r', async (m, p) => {
    asked.push(p);
    const page = Number(/&page=(\d+)/.exec(p)[1]);
    return p.includes('se%3Apackage') ? pages[page] || [] : [];
  });
  assert.strictEqual(r.cards.length, 101);
  assert.deepStrictEqual(asked.sort(), [
    'repos/o/r/issues?state=open&labels=se%3Amilestone&per_page=100&page=1',
    'repos/o/r/issues?state=open&labels=se%3Apackage&per_page=100&page=1', 'repos/o/r/issues?state=open&labels=se%3Apackage&per_page=100&page=2']);
});

test('R8.b: a request the fixture does not hold, and a bad repository name, are refused with the remedy', async () => {
  await assert.rejects(github.read('o/r', github.fixtureApi({ responses: {} })), /fixture holds no answer to GET .*remedy: record the fixture again/);
  await assert.rejects(github.read('nope', github.fixtureApi(fixture)), /is no owner\/name.*remedy: --repo/);
});

test('the token comes from GH_TOKEN, else GITHUB_TOKEN', () => {
  assert.strictEqual(token.tokenOf({ GH_TOKEN: 'a', GITHUB_TOKEN: 'b' }), 'a');
  assert.strictEqual(token.tokenOf({ GITHUB_TOKEN: 'b' }), 'b');
});

test('the recorder keeps each answer under its request', async () => {
  const into = {};
  const rec = github.recording(async () => [1], into);
  await rec('GET', 'x');
  assert.deepStrictEqual(into.responses, { 'GET x': [1] });
  assert.ok(path.isAbsolute(__dirname));
});

// A repository of `n` cards, each blocked by the one before: GitHub's answers for the reader.
function chain(n) {
  const issues = Array.from({ length: n }, (_, i) => ({ number: i + 1, state: 'open', labels: [{ name: 'se:package' }], author_association: 'OWNER', comments: 0, issue_dependencies_summary: { blocked_by: i ? 1 : 0 } }));
  const answers = { 'repos/o/r/issues?state=open&labels=se%3Apackage&per_page=100&page=1': issues, 'repos/o/r/issues?state=open&labels=se%3Amilestone&per_page=100&page=1': [] };
  for (let i = 2; i <= n; i++) answers[`repos/o/r/issues/${i}/dependencies/blocked_by?per_page=100&page=1`] = [{ number: i - 1, state: 'open' }];
  return answers;
}

// A transport like fetch over the answers, with a delay, ETags, and 304 for a matching If-None-Match.
function transport(answers, delay) {
  const seen = { inFlight: 0, most: 0, calls: 0 };
  const fetch = async (url, init) => {
    seen.calls += 1;
    seen.inFlight += 1;
    seen.most = Math.max(seen.most, seen.inFlight);
    await new Promise((r) => setTimeout(r, delay));
    seen.inFlight -= 1;
    const p = url.replace('https://api.github.com/', '');
    const body = JSON.stringify(answers[p]);
    const etag = '"' + require('node:crypto').createHash('sha1').update(body).digest('hex') + '"';
    const status = init.headers['If-None-Match'] === etag ? 304 : 200;
    return { status, ok: status === 200, headers: { get: (h) => (h === 'etag' ? etag : null) }, text: async () => (status === 304 ? '' : body) };
  };
  return { fetch, seen };
}

test('R3.a: the reader asks for the blockers of many cards at once, not one by one', async () => {
  const t = transport(chain(60), 20);
  const t0 = Date.now();
  const r = await github.read('o/r', github.restApi('x', { fetch: t.fetch }));
  assert.strictEqual(r.plan.depth(60), 59);
  assert.strictEqual(t.seen.calls, 61);
  assert.strictEqual(t.seen.most, github.POOL);
  assert.ok(Date.now() - t0 < 61 * 20 / 3, `took ${Date.now() - t0} ms`);
});

test('R3.a: the next read asks with the saved ETags, and what has not changed comes from the saved copy', async () => {
  const answers = chain(5);
  const store = {};
  const cache = { get: (p) => store[p] || null, set: (p, etag, data) => { store[p] = { etag, data }; } };
  const first = github.restApi('x', { fetch: transport(answers, 1).fetch, cache });
  await github.read('o/r', first);
  assert.deepStrictEqual([first.stats.requests, first.stats.notModified], [6, 0]);
  answers['repos/o/r/issues/5/dependencies/blocked_by?per_page=100&page=1'] = [];
  const again = github.restApi('x', { fetch: transport(answers, 1).fetch, cache });
  const r = await github.read('o/r', again);
  assert.deepStrictEqual([again.stats.requests, again.stats.notModified], [6, 5]);
  assert.deepStrictEqual(r.plan.card(5).blockedBy, [], 'the changed answer is read in full');
  assert.deepStrictEqual(r.plan.card(4).blockedBy, ['o/r#3'], 'the saved one is used');
});

test('R3.a: the saved copy is a file per repository; FLOW_CACHE=off keeps none', () => {
  const fs = require('node:fs');
  const cache = require('../src/node/cache.js');
  const dir = tmp();
  const c = cache.open('o/r', { FLOW_CACHE: dir });
  c.set('a', '"e"', [1]);
  assert.strictEqual(c.save(), true);
  assert.deepStrictEqual(cache.open('o/r', { FLOW_CACHE: dir }).get('a'), { etag: '"e"', data: [1] });
  assert.strictEqual(cache.open('o/r', { FLOW_CACHE: 'off' }).save(), false);
  assert.strictEqual(cache.folder({ XDG_CACHE_HOME: '/x' }), path.join('/x', 'se-flow'));
});

test('R3.a: pull reads the comments of the card it gives, and passes a card a run stopped on (SE pick)', async () => {
  const pullCmd = require('../src/commands/pull.js');
  const { mk, world } = require('./helpers.js');
  const card = require('../src/card.js');
  const a = mk(1, [], { body: '---\nestimate_min: 10\n---\n' });
  const b = mk(2, []);
  a.commentCount = 1;
  const w = world([a, b]);
  const read = [];
  const r = await pullCmd.settle({ role: 'runner', plan: w.plan, settings: w.settings }, async (c) => {
    read.push(c.number);
    Object.assign(c, card.fromComments([{ body: 'Stopped by the cloud runner: the budget was used up.', author_association: 'NONE', user: { login: 'github-actions[bot]' } }]));
  });
  assert.deepStrictEqual(read, [1]);
  assert.strictEqual(r.next.card.number, 2);
  const agent = await pullCmd.settle({ role: 'agent', plan: w.plan, settings: w.settings }, async () => assert.fail('no read'));
  assert.strictEqual(agent.next.card.number, 1, 'a session takes a card a run stopped on');
});

test('R3.b: a label a person changed after the stop lifts it; the label events are read only for a stopped card', async () => {
  const card = require('../src/card.js');
  const stop = { body: 'Stopped by the runner: x', created_at: '2026-12-20T19:00:00Z', author_association: 'CONTRIBUTOR', user: { login: 'github-actions[bot]' } };
  const mk = () => card.fromIssue({ number: 7, state: 'open', labels: [{ name: 'se:package' }], comments: 1, author_association: 'OWNER', user: {} }, { repo: 'o/r' });
  const answers = (events) => ({ responses: {
    'GET repos/o/r/issues/7/comments?per_page=100&page=1': [stop],
    'GET repos/o/r/issues/7/events?per_page=100&page=1': events,
  } });
  const later = { event: 'unlabeled', created_at: '2026-12-20T19:04:00Z', actor: { login: 'mb-89' } };
  const c1 = await github.comments('o/r', github.fixtureApi(answers([later])), mk());
  assert.deepStrictEqual([c1.stopped, c1.stopChecked], [false, true]);
  const byBot = Object.assign({}, later, { actor: { login: 'github-actions[bot]' } });
  const earlier = Object.assign({}, later, { created_at: '2026-12-20T18:00:00Z' });
  const c2 = await github.comments('o/r', github.fixtureApi(answers([byBot, earlier])), mk());
  assert.strictEqual(c2.stopped, true);
});
