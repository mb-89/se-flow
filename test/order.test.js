// The one order of what waits for the person (SPEC R3.e): the page, `waiting` and `pull --as person` give the same cards in the
// same order.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const O = require('../src/order.js');
const pull = require('../src/pull.js');
const card = require('../src/card.js');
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

// The list of the page, by number, as it asks the shared function.
const good = (list) => list.filter((i) => card.fromIssue(i, { repo: REPO }) && !/^---\nid: A\n---\n$/.test(i.body));
function page(list) {
  const key = (n) => `${REPO}#${n}`;
  const by = new Map(list.map((i) => [i._key, i]));
  const urgent = O.path(list.filter((i) => has(i, 'se:urgent')).map((i) => i._key), (k) => by.get(k)._blockedBy.map(key));
  return O.sort(good(list), (i) => O.ofIssue(i, { repos: [REPO], parked, urgent: (x) => urgent.has(x._key) })).map((i) => i.number);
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

test('R3.e: on the recorded plan of SE the page\'s own order is the one order, for all 125 cards that wait', async () => {
  const rec = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'fixtures', 'se-recorded.json.gz'))));
  const { plan: p } = await github.read(rec.repo, github.fixtureApi(rec));
  const all = new Map();
  for (const [k, list] of Object.entries(rec.responses)) if (/\/issues\?/.test(k)) for (const i of list) if (!i.pull_request) all.set(i.number, { ...i, _repo: rec.repo });
  const waits = [...all.values()].filter((i) => i.labels.some((l) => /^se:wait-/.test(l.name)));
  const inOrder = pull.order({ role: 'person', plan: p, settings }).order.map((x) => x.card.number);
  assert.strictEqual(inOrder.length, 125);
  assert.deepStrictEqual(PAGE.reviewOrder(waits, { repos: [rec.repo], parked }).map((i) => i.number), inOrder);
});
