// The one order of what waits for the person (SPEC R3.e): the page, `waiting` and `pull --as person` give the same cards in the
// same order.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const pull = require('../src/pull.js');
const card = require('../src/card.js');
const plan = require('../src/plan.js');
const github = require('../src/node/github.js');
const PAGE = require('../src/page/order.js');
const waiting = require('../src/commands/waiting.js');
const pullCommand = require('../src/commands/pull.js');
const settings = require('../src/settings.js').defaults();
const { tmp } = require('./tmp.js');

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

// The list of the page, by number.
const good = (list) => list.filter((i) => card.fromIssue(i, { repo: REPO }) && !/^---\nid: A\n---\n$/.test(i.body));
function page(list) {
  const key = (n) => `${REPO}#${n}`;
  const by = new Map(list.map((i) => [i._key, i]));
  const urgent = PAGE.path(list.filter((i) => has(i, 'se:urgent')).map((i) => i._key), (k) => by.get(k)._blockedBy.map(key));
  return PAGE.reviewOrder(good(list), { repos: [REPO], parked, urgent: (x) => urgent.has(x._key) }).map((i) => i.number);
}
// What a command prints as JSON, over a recording of the issues.
async function says(run, args, list) {
  const at = (p, answer) => ({ [`GET repos/${REPO}/${p}per_page=100&page=1`]: answer });
  const plain = list.map(({ _repo, _key, _blockedBy, ...i }) => ({ ...i, repository_url: `https://api.github.com/repos/${REPO}` }));
  const responses = Object.assign(at('issues?state=open&labels=se%3Apackage&', plain), at('issues?state=open&labels=se%3Amilestone&', []),
    ...list.filter((i) => i._blockedBy.length).map((i) => at(`issues/${i.number}/dependencies/blocked_by?`, i._blockedBy.map((n) => plain.find((x) => x.number === n)))));
  const file = path.join(tmp(), 'cards.json');
  fs.writeFileSync(file, JSON.stringify({ repo: REPO, responses }));
  const out = [];
  const log = console.log;
  console.log = (l) => out.push(l);
  try { await run([...args, '--fixture', file, '--all', '--json']); } finally { console.log = log; }
  return JSON.parse(out.join('\n'));
}

test('R3.e: one list for the page, waiting and pull --as person', async () => {
  const waits = issues(ROWS, 'se:wait-input');
  assert.deepStrictEqual(page(waits), WANT, 'the page');
  for (const a of [await says(waiting.run, [], waits), await says(pullCommand.run, ['--as', 'person'], waits)]) {
    assert.deepStrictEqual(a.order.map((x) => x.card.number), WANT);
    assert.deepStrictEqual(a.broken.map((x) => x.card), ['o/r#9'], 'a broken card is named apart (R3.h)');
  }
});

test('R3.e: a design for a human comes after every other card, urgent or not, and before the parked ones; a result with the same mark keeps its place', async () => {
  const mark = 'se:with-person';
  const list = [...issues([[1, [], 10, 20, mark, 'se:urgent'], [2, [], 20, 20, mark], [3, [], 90, 20], [4, [], 10, 20, 'se:parked'], [5, [], 10, 20, mark, 'se:parked']], 'se:wait-input'), ...issues([[6, [], 30, 20, mark]], 'se:wait-output')];
  const want = [6, 3, 1, 2, 4, 5];
  assert.deepStrictEqual(page(list), want, 'the page');
  const a = await says(waiting.run, [], list);
  assert.deepStrictEqual(a.order.map((x) => x.card.number), want, 'waiting');
  assert.strictEqual(a.next.card.number, 6, 'and its first');
});

test('R3.e: a card with an open question to the person comes first, before an urgent one; one whose question an issue took does not', async () => {
  const { body } = require('./fixtures/acts/github.js');
  const ask = (disposition) => body.slice(0, body.indexOf('\n## Implementation')).replace(/### Open points[\s\S]*$/, `### Open points\n\n| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |\n|---|---|---|---|---|---|---|\n| OP1 | Rename it? | | decision | Rename it now or keep the name. | Keep it. | ${disposition} |\n\nBottom line: one.\n`);
  const list = issues([[1, [], 10, 20, 'se:urgent'], [2, [], 10, 20], [3, [], 90, 20], [4, [], 90, 20], [5, [], 10, 20, 'se:parked']], 'se:wait-input');
  Object.assign(list[2], { body: ask('#1') });
  Object.assign(list[3], { body: ask('') });
  Object.assign(list[4], { body: ask('') });
  const want = page(list);
  assert.deepStrictEqual([want[0], want[1], want[4]], [4, 1, 5]);
  assert.deepStrictEqual((await says(waiting.run, [], list)).order.map((x) => x.card.number), want);
});

test('R3.e: on the recorded plan of SE the page and the queue give the same order, for all 125 cards that wait', async () => {
  const rec = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'fixtures', 'se-recorded.json.gz'))));
  const { plan: p } = await github.read(rec.repo, github.fixtureApi(rec));
  const all = new Map();
  for (const [k, list] of Object.entries(rec.responses)) if (/\/issues\?/.test(k)) for (const i of list) if (!i.pull_request) all.set(i.number, { ...i, _repo: rec.repo });
  const waits = [...all.values()].filter((i) => i.labels.some((l) => /^se:wait-/.test(l.name)));
  const inOrder = pull.order({ role: 'person', plan: p, settings }).order.map((x) => x.card.number);
  assert.strictEqual(inOrder.length, 125);
  assert.deepStrictEqual(PAGE.reviewOrder(waits, { repos: [rec.repo], parked }).map((i) => i.number), inOrder);
});

// ---------- The rank (SPEC R5.s) ----------
test('R5.s: the page gives the work in the order in which `pull` gives it, the milestone first', async () => {
  const list = [...issues([[1, [], 30, 20], [2, [], 30, 20], [3, [], 30, 20], [4, [6], 30, 20], [6, [], 30, 20], [9, [], 30, 20, 'se:parked']]), ...issues([[5, [], 30, 20]], 'se:sent-back'), ...issues([[7, [], 30, 20]], 'se:input-blessed'), ...issues([[8, [], 30, 20]], 'se:wait-input')];
  const mile = { ...issues([[20, [3], null, 20]])[0], title: 'M1 Milestone', labels: [{ name: 'se:milestone' }] };
  const cardOf = PAGE.cardsOf({ labels: (i) => i.labels.map((l) => l.name), blockers: (i) => i._blockedBy.map((n) => `${REPO}#${n}`), comments: () => undefined });
  const inTurn = PAGE.workOrder();
  const cards = [...list, mile].map(cardOf);
  const { order } = pull.order({ role: 'agent', plan: plan.build([...list, mile].map((i) => card.fromIssue(i, { repo: REPO, blockedBy: i._blockedBy.map((n) => `${REPO}#${n}`) })), { repo: REPO }), settings });
  const got = inTurn(cards, settings, REPO);
  assert.deepStrictEqual(got, order.map((x) => x.card.ref));
  assert.ok(got.indexOf('o/r#3') < got.indexOf('o/r#1'), 'the card on the way to the milestone is before the others');
  assert.ok(!got.includes('o/r#8') && !got.includes('o/r#9'), 'neither what waits for the person nor what is parked');
  assert.strictEqual(inTurn([...list, mile].map(cardOf), settings, REPO), got, 'nothing changed, nothing worked out again');
});

test('R5.s: when enough cards wait for the person, a new design keeps its rank behind the work that can start', () => {
  const many = Array.from({ length: settings.review_ceiling }, (x, n) => [100 + n, [], 30, 20]);
  const list = [...issues([[1, [], 30, 20]]), ...issues([[2, [], 30, 20]], 'se:sent-back'), ...issues(many, 'se:wait-input')];
  const cardOf = PAGE.cardsOf({ labels: (i) => i.labels.map((l) => l.name), blockers: () => [], comments: () => undefined });
  assert.deepStrictEqual(PAGE.workOrder()(list.map(cardOf), settings, REPO), ['o/r#2', 'o/r#1']);
});

test('R5.s: ranked: what waits, what can start, what is in work, what is blocked, the problems; the parked ones last', () => {
  const at = { problem: [1], blocked: [2, 3], working: [4], buffer: [5, 6], waiting: [7, 8] };
  assert.deepStrictEqual(PAGE.ranked(at, (n) => n === 5 || n === 7), [8, 6, 4, 2, 3, 1, 7, 5]);
});
