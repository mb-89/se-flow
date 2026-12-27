// The two marks of the person's queue (SPEC R6.b, R6.d): review_floor and review_ceiling, for each caller that starts a
// design: pull by an agent and by the runner, propose, the runner's run, the sweep, and a claim with its plan.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const engine = require('../src/engine.js');
const pull = require('../src/pull.js');
const deps = require('../src/node/runner/deps.js');
const runner = require('../src/node/runner/run.js');
const watch = require('../src/node/runner/watch.js');
const { propose } = require('../src/node/runner/propose.js');
const { sweep } = require('../src/node/runner/sweep.js');
const { fromIssue } = require('../src/card.js');
const { mk, issue, world } = require('./helpers.js');
const { tmp } = require('./tmp.js');
const BUILT = require('./built.js');

const blessed = { comments: [{ body: 'Blessed by the integrator', author_association: 'OWNER' }] };
const many = (n, labels, from) => Array.from({ length: n }, (_, i) => mk(from + i, labels));
// `n` cards wait for the person, designs and outputs together; the cards from 1 on are the work.
const waiting = (n) => many(n - 4, ['se:wait-input'], 100).concat(many(4, ['se:wait-output'], 200));
const numbers = (o) => o.map((x) => x.card.number).sort((a, b) => a - b);
const pulled = (cards, role, more) => pull.order({ role, ...world(cards), ...more });

// The runner's doors over cards in memory; every write is recorded.
function doors(cards) {
  const w = world(cards);
  const mods = { ...deps.modules(), source: { cardsFor: async () => ({ cards, plan: w.plan }) }, project: { load: () => ({ values: w.settings }) } };
  const claims = [];
  const d = { ...deps.make({ mods }), watchdog: async () => [], claim: async (repo, n) => { claims.push(n); } };
  return { d, claims, settings: w.settings };
}
async function run(cards, card, more) {
  const { d, settings } = doors(cards);
  const lines = [];
  const ctx = { deps: d, repo: 'o/r', settings, wanted: card, dryRun: true, path: [], say: (l) => lines.push(l), work: os.tmpdir(), ...more };
  return { end: await runner.walk(ctx, 'started', ['claim_lost', 'claim']), text: lines.join('\n') };
}
async function swept(cards, named, more) {
  const { d, claims, settings } = doors(cards);
  const out = tmp();
  const r = await sweep({ repo: 'o/r', deps: d, settings, numbers: named, out, door: 'list', ...more });
  return { claims, out, rows: r.rows.map((x) => [x.number, x.result]), report: r.report };
}

// At 10 the mark is reached and not passed: one design starts, and the next one would be above it.
const STARTS = { 9: [1, 2], 10: [1], 11: [] };
const three = [mk(1), mk(2), mk(3)];
for (const [n, starts] of Object.entries(STARTS)) {
  const cards = waiting(Number(n)).concat(three);

  test(`R6.d: ${n} cards wait: pull gives an agent and the runner ${starts.length} new design(s)`, () => {
    for (const role of ['agent', 'runner']) {
      const o = pulled(cards, role);
      assert.deepStrictEqual(numbers(o.order), starts, role);
      assert.deepStrictEqual(o.held.filter((h) => h.held.id === 'review_ceiling').length, 3 - starts.length);
      assert.deepStrictEqual([o.review.waiting, o.review.held], [Number(n), 3 - starts.length]);
      assert.match(o.review.why, /^no more new designs start: \d+ card\(s\) wait for the person.*review_ceiling is 10; remedy: build the blessed inputs, fix what was sent back; --lift /);
    }
    assert.deepStrictEqual(numbers(pulled(cards, 'agent', { lift: true }).order), [1, 2, 3], '--lift');
    assert.deepStrictEqual(numbers(pulled(cards, 'person', { queue: 'work' }).order), [1, 2, 3], 'the person is no worker');
  });

  test(`R6.d: ${n} cards wait: propose starts ${starts.length} new design(s) and says why no more`, () => {
    const w = world(cards);
    const r = propose(w);
    assert.deepStrictEqual(r.cards.map((x) => x.number), starts);
    assert.deepStrictEqual(r.start.sweep && r.start.sweep.inputs, starts.length ? { cards: starts.join(' ') } : null);
    assert.match(r.review.why, /review_ceiling is 10/);
    const all = propose({ ...w, lift: true });
    assert.deepStrictEqual([all.start.sweep.inputs, all.review.why], [{ cards: '1 2 3', lift: 'true' }, ''], 'the starts carry the lift');
  });

  test(`R6.d: ${n} cards wait: a run of the runner and a claim ${starts.length ? 'take' : 'do not take'} a design they are started for`, async () => {
    // The run was started for card 3: its rank among the others is no matter now.
    const r = await run(cards, 3);
    const claim = () => engine.act(cards[cards.length - 1], 'pull', 'agent', { ...world(cards), role: 'agent' }).to;
    if (starts.length) {
      assert.strictEqual(r.end, 'claim', r.text);
      assert.strictEqual(claim(), 'design');
      return;
    }
    assert.strictEqual(r.end, 'claim_lost');
    assert.match(r.text, /no more new designs start: 11 card\(s\) wait for the person/);
    assert.throws(claim, /no more new designs start: 11 card/);
    assert.strictEqual((await run(cards, 3, { lift: true })).end, 'claim');
  });

  test(`R6.d: ${n} cards wait: a sweep of three designs takes ${starts.length} and says why not the others`, async () => {
    const r = await swept(cards, [1, 2, 3]);
    assert.deepStrictEqual(r.claims, starts);
    assert.deepStrictEqual(r.rows.filter((x) => x[1] === 'not taken').map((x) => x[0]), [1, 2, 3].filter((x) => !starts.includes(x)));
    assert.match(r.report, /not taken \| 0 \| \$0\.00 \| no more new designs start/);
    assert.deepStrictEqual((await swept(cards, [1, 2, 3], { lift: true })).claims, [1, 2, 3]);
  });
}

test('R6.d: above the mark a blessed build, a card the person sent back, and an urgent card with its path still go', async () => {
  const back = { comments: [{ body: '<!-- se:answer {"act":"send-back","tab":"input"} --\x3e', author_association: 'OWNER', user: {} }] };
  const cards = waiting(30).concat([mk(1), mk(2, ['se:input-blessed'], blessed), mk(3, ['se:sent-back'], back), mk(4), mk(5, ['se:urgent'], { blockedBy: [4] })]);
  assert.deepStrictEqual(numbers(pulled(cards, 'agent').order), [2, 3, 4, 5]);
  assert.deepStrictEqual(propose(world(cards)).cards.map((x) => x.number).sort(), [2, 3, 4, 5]);
  assert.deepStrictEqual((await swept(cards, [1, 3, 4])).claims.sort(), [3, 4]);
  for (const n of [2, 3, 4]) assert.strictEqual((await run(cards, n)).end, 'claim', '#' + n);
});

test('R6.d: what workers have now and what starts first counts, a parked card too; the mark is a setting', () => {
  const work = [mk(1), mk(2)];
  const at = (cards, section) => numbers(pull.order({ role: 'agent', ...world(cards.concat(work), section) }).order);
  assert.deepStrictEqual(at(waiting(9).concat(mk(50, ['se:design']), mk(51, ['se:build']))), [], '9 wait and 2 are under way');
  assert.deepStrictEqual(at(waiting(9).concat(mk(50, ['se:design']))), [1]);
  assert.deepStrictEqual(at(waiting(9).concat(mk(50, ['se:input-blessed'], blessed), mk(51, ['se:input-blessed'], blessed))), [50, 51], 'two builds start first');
  assert.deepStrictEqual(at(waiting(8).concat(mk(50, ['se:wait-input', 'se:parked']))), [1, 2]);
  assert.deepStrictEqual(at(waiting(9).concat(many(2, ['se:wait-output', 'se:parked'], 50))), [], 'they are the second half of the same queue');
  assert.deepStrictEqual(at(waiting(11), { review_ceiling: 20 }), [1, 2]);
});

test('R6.d: a sweep that resumes goes on with the answer it has, however many cards wait', async () => {
  const before = await swept(waiting(9).concat(mk(1)), [1]);
  assert.deepStrictEqual(before.claims, [1]);
  const after = await swept(waiting(40).concat(mk(1)), [], { resume: true, out: before.out });
  assert.deepStrictEqual([after.claims, after.rows], [[1], [[1, 'waiting']]]);
});

test('R6.d: a run and a sweep say why they leave a card: by the rule that holds it, and by its own repository', async () => {
  // A run started by hand takes a card marked with-person: what holds it back here is the mark of the queue.
  const r = await run(waiting(11).concat(mk(3, ['se:with-person'])), 3);
  assert.strictEqual(r.end, 'claim_lost');
  assert.match(r.text, /no more new designs start/);
  const at = (repo, n, labels, blockedBy) => fromIssue(issue(n, labels), { repo, blockedBy });
  const cards = [at('o/r', 5, ['se:parked'], ['x/y#5']), at('x/y', 5, []), at('o/r', 6, [], ['x/y#6']), at('x/y', 6, [])];
  const other = await run(cards, 5);
  assert.deepStrictEqual([other.end, /the person keeps it back/.test(other.text)], ['claim_lost', true], 'not x/y#5 in its place');
  const s = await swept(cards, [5, 6, 77]);
  assert.deepStrictEqual([s.claims, s.rows], [[6], [[5, 'not taken'], [77, 'not taken'], [6, 'waiting']]]);
  assert.match(s.report, /#77 .*it is no open card of this repository/);
});

test('R6.b: while fewer than review_floor cards wait, a design may run one step further than depth', () => {
  const work = [mk(1, ['se:design']), mk(2, [], { blockedBy: [1] }), mk(3, [], { blockedBy: [2] }), mk(4, [], { blockedBy: [3] })];
  const at = (n, more) => numbers(pull.order({ role: 'agent', ...world(many(n, ['se:wait-input'], 100).concat(work), { depth: 1 }), ...more }).order);
  assert.deepStrictEqual([at(2), at(3)], [[2, 3], [2]]);
  assert.deepStrictEqual(at(0, { deeper: 5 }), [2, 3, 4], 'two steps further at most');
});

test('R6.d: start --lift gives the workflow the input lift, and leaves it out without it', async () => {
  const sent = [];
  const gh = { dispatch: async (f, ref, inputs) => { sent.push(inputs); }, runs: async () => [] };
  for (const lift of [true, false]) await watch.start(gh, { card: 7, ask: 'abcd', ref: 'main', lift, within: 0 });
  assert.deepStrictEqual(sent, [{ card: '7', ask: 'abcd', lift: 'true' }, { card: '7', ask: 'abcd' }]);
});

test('R6.d: the runner\'s job in flow.html holds a design of SE\'s recorded plan back, and takes it with the input lift', () => {
  const dir = tmp();
  const file = path.join(dir, 'event.json');
  for (const [lift, status, says] of [['false', 1, /^Not taken: #2447 .*no more new designs start: 125 card/m], ['true', 0, /^Dry run: a real run would claim #2447 /m]]) {
    fs.writeFileSync(file, JSON.stringify({ inputs: { card: '2447', lift } }));
    const env = { ...process.env, GITHUB_EVENT_PATH: file, GITHUB_REPOSITORY: 'mb-89/SE', FLOW_PROJECT: dir, FLOW_FIXTURE: path.join(__dirname, 'fixtures', 'se-recorded.json.gz') };
    for (const k of Object.keys(env)) if (/^(GH_TOKEN|GITHUB_TOKEN|GITHUB_STEP_SUMMARY|GITHUB_OUTPUT|VARS|ANTHROPIC_.*)$/.test(k)) delete env[k];
    const r = spawnSync(process.execPath, [BUILT, 'run', '--job', 'runner', '--step', 'claim'], { encoding: 'utf8', cwd: dir, env });
    assert.strictEqual(r.status, status, r.stdout + r.stderr);
    assert.match(r.stdout, says);
  }
});

test('R2.b: a round starts no design of an agent\'s own find before the person knows of it: a link, urgent or trivial lets it start, and a person\'s card starts as before', () => {
  const body = (by, flags = 'false') => `---\ntemplate: work-item\ndesign_trivial: ${flags}\nimplementation_trivial: ${flags}\n---\n# A One\n\n## Versions\n\n| Version | Date | Event | By | What changed |\n|---|---|---|---|---|\n| v1 | 2026-12-27 | Design | ${by} | The find |\n`;
  const find = (n, more = {}, by = 'session:s1', flags) => mk(n, more.labels || [], { ...more, body: body(by, flags) });
  const ctx = (c, more) => { const w = world([c]); return [w.plan.card(c.ref) || c, { queue: 'work', role: 'agent', ...w, ...more }, { act: 'pull', from: c.state, to: c.state === 'ready' ? 'design' : 'build', rework: false }]; };
  const held = (c, more) => !!pull.filters.own_find(...ctx(c, more));
  assert.strictEqual(held(find(1)), true);
  assert.match(pull.filters.own_find(...ctx(find(1))), /remedy: the person links it/);
  assert.strictEqual(held(find(1, {}, 'run:12/1')), true);
  assert.strictEqual(held(find(1, {}, '')), false, 'the person wrote it, or nobody says who');
  assert.strictEqual(held(find(1, {}, 'session:s1', 'true')), false, 'trivial');
  assert.strictEqual(held(find(1, { labels: ['se:urgent'] })), false, 'urgent');
  assert.strictEqual(held(find(1), { lift: true }), false, 'the person asks for more designs');
  assert.strictEqual(held(find(1), { role: 'person' }), false);
  assert.strictEqual(held(find(1), { planLinked: true }), false);
  assert.strictEqual(held(find(1, { labels: ['se:input-blessed'] })), false, 'its design has the yes');
  // A whole pull names it, and the other card goes on.
  const o = pulled([mk(1, [], { body: mk(2, []).body + body('session:s1').replace(/^[^]*(?=## Versions)/, '\n') }), mk(2, [])], 'agent');
  assert.deepStrictEqual([numbers(o.order), o.review.finds.length], [[2], 1]);
});
