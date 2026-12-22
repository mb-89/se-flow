// se-flow's pull against SE's runner on SE's recorded cards (card #10): every card where the two differ has a reason,
// and the reason is the spec's. The recording: 285 open cards of mb-89/SE, 21 Dec 2026 ~16:00 UTC, trimmed to the
// fields the reader uses (test/fixtures/trim.js). SE's verdicts: test/fixtures/se_verdicts.py on the same file, with
// SE's main of 21 Dec (tools/card_runner.py and its writer check).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const github = require('../src/node/github.js');
const pull = require('../src/pull.js');
const settings = require('../src/settings.js');

const fixture = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'fixtures', 'se-recorded.json.gz'))).toString('utf8'));
const se = require('./fixtures/se-recorded-verdicts.json');
const values = settings.resolve(null).values;
// SE's runner had no high mark of the person's queue: the comparison leaves ours out.

async function load() {
  const asked = [];
  const api = github.fixtureApi(fixture);
  const r = await github.read(fixture.repo, (m, p) => { asked.push(p); return api(m, p); });
  return Object.assign(r, { asked });
}

test('R3.a: SE\'s 285 cards are read with one request per page of the listing, and blockers and comments only where needed', async () => {
  const { asked, cards, unread } = await load();
  assert.strictEqual(cards.filter((c) => c.repo === 'mb-89/se').length, 285);
  // One open blocker is in another repository (card #12): mb-89/se-sandbox#34, which blocks three SE cards. The
  // recording holds no answer for it, so it is read as an open issue that is no card, and it still blocks.
  assert.deepStrictEqual(unread, ['mb-89/se-sandbox#34']);
  assert.deepStrictEqual(cards.find((c) => c.repo !== 'mb-89/se').blocking, ['mb-89/se#2523', 'mb-89/se#2538', 'mb-89/se#2605']);
  const kinds = {};
  for (const p of asked) { const k = p.replace(/\d+/g, 'N'); kinds[k] = (kinds[k] || 0) + 1; }
  assert.deepStrictEqual(Object.values(kinds).sort((a, b) => a - b), [1, 1, 3, 18, 26, 43], JSON.stringify(kinds));
  // 4 pages of the two listings; the links of the 153 cards that count an open blocker, told by 43 of them and by 26
  // blockers, for the text of the others names as many as GitHub counts; the comments of the 18 cards whose guards read them (input blessed, sent back); the blocker in another
  // repository. 92 requests, POOL at once.
});

test('R3.b: the runner takes no card SE\'s runner leaves, but for designs that run ahead within the depth', async () => {
  const { plan } = await load();
  const o = pull.order({ role: 'runner', plan, settings: values, lift: true });
  const reasons = {};
  for (const x of o.order) {
    const s = se[x.card.number];
    if (s.take) continue;
    // A stop counts only while nothing the person did comes after it (the person, 21 Dec): on #2503 the person
    // wrote at 19:04 and blessed it today; #2797 the person sent back after its stop. SE's runner still skips both.
    if (s.why === 'a run stopped on it') {
      assert.strictEqual(x.card.stopped, false, `#${x.card.number}`);
      reasons['the person acted after the stop'] = (reasons['the person acted after the stop'] || 0) + 1;
      continue;
    }
    // SE holds every card with an open blocker; the spec lets a design run ahead of them within the depth (R3.b,
    // flow.json's sample "a design two steps out"), and a blocker that is output-blessed is done (flow.json's states).
    assert.strictEqual(s.why, 'open blocker', `#${x.card.number}: SE ${s.why}`);
    assert.strictEqual(x.move.to, 'design', `#${x.card.number}`);
    assert.ok(plan.depth(x.card.number) <= values.depth, `#${x.card.number}`);
    const key = plan.frontier(x.card.number) ? 'its blockers are done (output blessed)' : 'a design within the depth';
    reasons[key] = (reasons[key] || 0) + 1;
  }
  // One design more has design_api: false, so the runner leaves it to a session.
  assert.deepStrictEqual(reasons, { 'a design within the depth': 112, 'its blockers are done (output blessed)': 3, 'the person acted after the stop': 2 });
  for (const [n, s] of Object.entries(se)) {
    if (s.take) assert.ok(o.order.some((x) => x.card.number === Number(n)), `SE takes #${n}, se-flow does not`);
  }
});

test('R3.b: the cards SE\'s runner skips for a park or with-person, the runner skips too', async () => {
  const { plan } = await load();
  const opts = { role: 'runner', plan, settings: values, lift: true };
  for (const [n, s] of Object.entries(se)) {
    if (s.why === 'parked') assert.ok(pull.why(Number(n), opts).held, '#' + n);
    if (s.why === 'with-person') assert.strictEqual(pull.why(Number(n), opts).held.id, 'box_may_take', '#' + n);
  }
});

test('R3.d: the first card: SE\'s runner finds none, the runner takes #2447, a design one step out with 13 cards behind it', async () => {
  const { plan } = await load();
  assert.strictEqual(Object.values(se).filter((s) => s.take).length, 0);
  const r = pull.pull({ role: 'runner', plan, settings: values, lift: true });
  assert.strictEqual(r.next.card.number, 2447);
  assert.deepStrictEqual([plan.depth(2447), plan.behind(2447).length, plan.card(2447).blockedBy], [1, 13, ['mb-89/se#2446']]);
  assert.strictEqual(plan.card(2446).state, 'wait-input');
  // With SE's order as settings (designs only at the border, builds first): #2503, the build the person blessed after
  // its stop, first; then #2797, sent back after its stop; then 3 designs whose blockers are output blessed (done by
  // flow.json's states, an open blocker for SE).
  const seOrder = settings.resolve({ depth: 0, order: { work: { build: 100 } } }, 'SE').values;
  const strict = pull.order({ role: 'runner', plan, settings: seOrder, lift: true });
  const strictOrder = strict.order.map((x) => x.card.number);
  assert.deepStrictEqual(strictOrder.slice(0, 2), [2503, 2797]);
  assert.deepStrictEqual(strictOrder.slice(2).sort(), [2832, 2833, 2834]);
});

test('R6.d: on SE\'s recorded plan 125 cards wait for the person: the high mark holds the 124 new designs back, and 7 cards go', async () => {
  const { plan } = await load();
  const { propose } = require('../src/node/runner/propose.js');
  const all = propose({ plan, settings: values, lift: true });
  assert.deepStrictEqual([all.cards.length, all.review.held, all.review.why], [131, 0, '']);
  const now = propose({ plan, settings: values });
  assert.deepStrictEqual([now.review.waiting, now.review.held, now.cards.length], [125, 124, 7]);
  assert.deepStrictEqual(now.cards.filter((x) => x.phase === 'design').map((x) => plan.card(x.ref).state), Array(5).fill('sent-back'));
});
