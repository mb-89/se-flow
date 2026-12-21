// Reading the cards from GitHub (SPEC R3, PLAN A2): few requests, with paging; tests use recordings, never the net.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const github = require('../src/node/github.js');

const fixture = require('./fixtures/se-shaped.json');

test('R3.a: the reader asks only what pull needs: the labels\' issues, blockers of blocked ones, comments of sent-back and blessed ones', async () => {
  const asked = [];
  const api = github.fixtureApi(fixture);
  const r = await github.read('mb-89/SE', (m, p) => { asked.push(p); return api(m, p); });
  assert.strictEqual(asked.length, Object.keys(fixture.responses).length, 'every recorded answer is asked once, nothing more');
  assert.strictEqual(new Set(asked).size, asked.length);
  const c = r.plan.card(202);
  assert.deepStrictEqual([c.state, c.blockedBy], ['ready', [201]]);
  assert.deepStrictEqual(r.plan.card(201).blocking, [202]);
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
  assert.deepStrictEqual(asked, [
    'repos/o/r/issues?state=open&labels=se%3Apackage&per_page=100&page=1', 'repos/o/r/issues?state=open&labels=se%3Apackage&per_page=100&page=2',
    'repos/o/r/issues?state=open&labels=se%3Amilestone&per_page=100&page=1']);
});

test('R8.b: a request the fixture does not hold, and a bad repository name, are refused with the remedy', async () => {
  await assert.rejects(github.read('o/r', github.fixtureApi({ responses: {} })), /fixture holds no answer to GET .*remedy: record the fixture again/);
  await assert.rejects(github.read('nope', github.fixtureApi(fixture)), /is no owner\/name.*remedy: --repo/);
});

test('the token comes from GH_TOKEN, else GITHUB_TOKEN', () => {
  assert.strictEqual(github.token({ GH_TOKEN: 'a', GITHUB_TOKEN: 'b' }), 'a');
  assert.strictEqual(github.token({ GITHUB_TOKEN: 'b' }), 'b');
});

test('the recorder keeps each answer under its request', async () => {
  const into = {};
  const rec = github.recording(async () => [1], into);
  await rec('GET', 'x');
  assert.deepStrictEqual(into.responses, { 'GET x': [1] });
  assert.ok(path.isAbsolute(__dirname));
});
