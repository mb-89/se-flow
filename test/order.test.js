// The one order (SPEC R3.c): the page, `waiting`, `pull`, `propose` and `round` give the same cards in the same order.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const O = require('../src/order.js');
const pull = require('../src/pull.js');
const plan = require('../src/plan.js');
const card = require('../src/card.js');
const github = require('../src/node/github.js');
const PAGE = require('../src/page/order.js');
const { propose } = require('../src/node/runner/propose.js');
const { round } = require('../src/node/round.js');
const settings = require('../src/settings.js').defaults();

const REPO = 'o/r';
const has = (i, name) => i.labels.some((l) => l.name === name);
const parked = (i) => has(i, 'se:parked');

// Issues as GitHub's lists give them: [number, blockers, minutes, day of the last change, more labels].
function issues(rows, state) {
  return rows.map(([number, blockedBy, min, day, ...labels]) => ({
    number, title: `AB1.${number} Card`, state: 'open', body: min == null ? '---\nid: A\n---\n' : `---\nestimate_min: ${min}\n---\n`, _repo: REPO, _key: `${REPO}#${number}`, _blockedBy: blockedBy,
    labels: ['se:package', state, ...labels].filter(Boolean).map((name) => ({ name })), author_association: 'OWNER', user: { login: 'me' }, comments: 0, updated_at: `2026-12-${day}T00:00:00Z`,
    issue_dependencies_summary: { blocked_by: blockedBy.length, blocking: rows.filter((r) => r[1].includes(number)).length },
  }));
}
const ROWS = [
  [1, [], 30, 20], [2, [], 90, 20], [3, [2], 20, 20], [4, [2], 10, 20], [5, [], 60, 20], [6, [5], 60, 20], [7, [6], 60, 20, 'se:urgent'],
  [8, [], 30, 11], [9, [], null, 20], [10, [], 30, 20], [11, [3], 30, 20],
];
const WANT = [5, 6, 7, 2, 8, 1, 10, 3, 4, 11];

// The list each of them gives, by number.
const planOf = (list) => plan.build(list.map((i) => card.fromIssue(i, { repo: REPO, blockedBy: i._blockedBy })), { repo: REPO });
const good = (list) => list.filter((i) => card.fromIssue(i, { repo: REPO }) && !/^---\nid: A\n---\n$/.test(i.body));
function page(list) {
  const key = (n) => `${REPO}#${n}`;
  const by = new Map(list.map((i) => [i._key, i]));
  const urgent = O.path(list.filter((i) => has(i, 'se:urgent')).map((i) => i._key), (k) => by.get(k)._blockedBy.map(key));
  return O.sort(good(list), (i) => O.ofIssue(i, { repos: [REPO], parked, urgent: (x) => urgent.has(x._key) })).map((i) => i.number);
}
const queue = (role, list) => pull.order({ role, plan: planOf(list), settings, lift: true }).order.map((x) => x.card.number);

test('R3.c: one list for the page, waiting, pull, propose and round', async () => {
  const waits = issues(ROWS, 'se:wait-input');
  assert.deepStrictEqual(page(waits), WANT, 'the page');
  assert.deepStrictEqual(queue('person', waits), WANT, 'waiting');
  const work = issues(ROWS);
  assert.deepStrictEqual(page(work), WANT);
  assert.deepStrictEqual(queue('agent', work), WANT, 'pull');
  assert.deepStrictEqual(propose({ plan: planOf(work), settings, lift: true }).cards.map((x) => x.number), WANT, 'propose');
  const p = planOf(work);
  const r = await round({
    repo: REPO, lift: true, me: 'session_x', settings: { ...settings, max_workers: 50, merge: 'off' }, store: { get: () => ({}), set: () => {} },
    deps: { watchdog: async () => [], read: async () => ({ repo: REPO, plan: p, cards: [...p.cards.values()], unread: [] }) }, gh: { runs: async () => { throw Object.assign(new Error('none'), { status: 404 }); }, api: async () => [], signedIn: async () => false },
  });
  assert.deepStrictEqual(r.start.map((x) => x.card), WANT, 'round');
  assert.ok(r.tell.some((l) => /form is broken: #9\./.test(l)), r.tell.join('\n'));
});

test('R3.c: on the recorded plan of SE the page\'s own order is the one order, for all 125 cards that wait', async () => {
  const rec = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'fixtures', 'se-recorded.json.gz'))));
  const { plan: p } = await github.read(rec.repo, github.fixtureApi(rec));
  const all = new Map();
  for (const [k, list] of Object.entries(rec.responses)) if (/\/issues\?/.test(k)) for (const i of list) if (!i.pull_request) all.set(i.number, { ...i, _repo: rec.repo });
  const waits = [...all.values()].filter((i) => i.labels.some((l) => /^se:wait-/.test(l.name)));
  const waiting = pull.order({ role: 'person', plan: p, settings }).order.map((x) => x.card.number);
  assert.strictEqual(waiting.length, 125);
  assert.deepStrictEqual(PAGE.reviewOrder(waits, { repos: [rec.repo], parked }).map((i) => i.number), waiting);
});
