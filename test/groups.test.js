// The Groups view's logic (SPEC R5.e, R5.f, R5.h): src/page/groups.js and src/page/pace.js, on cards in memory and on the
// recorded queue of SE.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const G = require('../src/page/groups.js');
const ORDER = require('../src/page/order.js');
const PACE = require('../src/page/pace.js');
const C = require('../src/template/checks.js');

const WI = fs.readFileSync(path.join(__dirname, 'fixtures', 'work-item.md'), 'utf8');
const wi = (id, front, edit) => (edit || ((x) => x))(WI.replace('id: ER1.4', 'id: ' + id + (front ? '\n' + front : '')));
const iss = (number, title, body, more) => Object.assign({ number, title, body, state: 'open', labels: [], _repo: 'acme/proj', _key: 'acme/proj#' + number }, more);
const none = { repos: ['acme/proj'], waiters: new Map() };
const shape = (gs) => gs.map((g) => [g.name, g.cards.map((c) => c.number), g.unlocks]);
// A design with no line to answer.
const calm = (x) => x.replace('| no | ! | OP1 is open. |', '| no | | OP1 is open. |');

test('R5.e: the group is the front matter\'s, else the id before the first dot', () => {
  assert.strictEqual(G.groupOf(iss(1, 'X', wi('ER1.4', 'group: TPL1'))), 'TPL1');
  assert.strictEqual(G.groupOf(iss(1, 'PG12.3 X', WI)), 'PG12');
  assert.strictEqual(G.groupOf(iss(1, 'no id at all', 'text')), 'No group');
});

test('R5.e: the group whose bless unlocks most comes first, and its cards in the same order', () => {
  const cards = [iss(1, 'AA1.1 a', WI), iss(2, 'AA1.2 b', WI), iss(3, 'BB1.1 c', WI), iss(4, 'BB1.2 d', WI)];
  const waiters = new Map([['acme/proj#4', new Set(['acme/proj#8', 'acme/proj#9'])], ['acme/proj#3', new Set(['acme/proj#9'])], ['acme/proj#1', new Set(['acme/proj#2'])]]);
  // #9 waits on two cards of BB1 and counts once; #2 is itself in the group of #1, so AA1 unlocks nothing.
  assert.deepStrictEqual(shape(G.groups(cards, { repos: ['acme/proj'], waiters })), [['BB1', [4, 3], 2], ['AA1', [1, 2], 0]]);
});

test('R5.e: GitHub\'s own count of waiting cards is enough where the links are not read', () => {
  const cards = [iss(1, 'AA1.1 a', WI), iss(2, 'AA1.2 b', WI), iss(3, 'BB1.1 c', WI, { issue_dependencies_summary: { blocking: 3 } }), iss(4, 'BB1.2 d', WI)];
  assert.deepStrictEqual(shape(G.groups(cards, none)), [['BB1', [3, 4], 3], ['AA1', [1, 2], 0]]);
});

test('R5.e: cards alone in their group stand together: by the letters, then the element, then the rest', () => {
  const el = (x) => 'element: ' + x;
  const body = (x) => WI.replace('element: Learn', el(x));
  const cards = [iss(1, 'PG2 a', body('Pages')), iss(2, 'PG16 b', body('Pages')), iss(3, 'HUB1 c', body('Hub')), iss(4, 'MSG2 d', body('Hub')), iss(5, 'QQ1 e', body('Q')), iss(6, 'RR1 f', body('R'))];
  assert.deepStrictEqual(shape(G.groups(cards, none)), [['HUB1, MSG2', [3, 4], 0], ['PG2, PG16', [1, 2], 0], ['Single cards: QQ1, RR1', [5, 6], 0]]);
});

test('R5.f: the brief of a design: the outcome, the plan, and each line that a bless waits for', () => {
  const b = G.brief(iss(1, 'ER1.4', WI), 'input');
  assert.strictEqual(b.outcome, 'A person who sees an error of notes or the log finds its cause by searching the ID.');
  assert.strictEqual(b.see, '14 errors get IDs from the patterns learn.notes.* and log.*.');
  assert.deepStrictEqual(b.points.map((p) => p.id), ['D4']);
  assert.strictEqual(b.doubt, null);
  assert.deepStrictEqual(b.points.map((p) => p.id), C.blockers(b.lines, {}), 'the same lines that keep the page\'s Bless greyed out');
});

test('R5.f: an open point of a result says what a yes does', () => {
  const p = G.brief(iss(1, 'ER1.4', WI), 'output').points.find((x) => x.id === 'OP3');
  assert.deepStrictEqual([p.text, p.yes], ['Offer the remedy as a command?', 'Add a `--fix` flag to `se note` in a new card.']);
});

test('R5.f: an outcome over several lines is read whole, and two sentences at most', () => {
  const long = calm(WI).replace(/Outcome: .*/, 'Outcome: the first line goes\non to `main.go` here. The second one. The third one.');
  assert.strictEqual(G.brief(iss(1, 'ER1.4', long), 'input').outcome, 'The first line goes on to `main.go` here. The second one.');
});

test('R5.f: an outcome and a "For the person" that stand in a fence are examples, and are not read', () => {
  const fenced = calm(WI).replace(/Outcome: (.*)/, '```\nOutcome: an example.\n```\n\nOutcome: $1');
  assert.strictEqual(G.brief(iss(1, 'ER1.4', fenced), 'input').outcome, 'A person who sees an error of notes or the log finds its cause by searching the ID.');
  const old = '# A1\n\n```\n## For the person\n\n- An example.\n```\n\n## For the person\n\n- The real line.\n';
  assert.deepStrictEqual(G.brief(iss(1, 'A1', old), 'input').summary, ['The real line.']);
});

const CHOICES = '### Choices\n\n| ID | Choice | Instead of | Why |\n|---|---|---|---|\n| CH1 | Keep the old name. | Rename it now. | No caller asks for it. |\n\n### Open points';
test('R5.f, R5.j: a brief shows each choice the worker made, and no bless waits for one; a design that names neither says so', () => {
  const b = G.brief(iss(1, 'ER1.4', calm(WI).replace('### Open points', CHOICES)), 'input');
  assert.deepStrictEqual(b.choices, [{ id: 'CH1', text: 'Keep the old name.', instead: 'Rename it now.', why: 'No caller asks for it.' }]);
  assert.deepStrictEqual([b.points, b.silent], [[], false]);
  const none = G.brief(iss(1, 'ER1.4', calm(WI).replace(/\| OP\d.*\n/g, '')), 'input');
  assert.deepStrictEqual([none.choices, none.silent], [[], true]);
});

test('R5.f: what the worker is not sure of is named by its text, not by its ID', () => {
  const card = (said) => calm(WI).replace(/\| OP\d.*\n/g, '').replace('### Open points', CHOICES).replace(/^(\| F6 .*\|) ! \|/m, '$1 |').replace('The split of one error (medium).', said);
  const doubt = (said) => { const d = G.brief(iss(1, 'ER1.4', card(said)), 'output').doubt; return [d.from, d.text]; };
  assert.deepStrictEqual(doubt('DV1: medium; CH1: low.'), ['CH1', 'Keep the old name.']);
  assert.deepStrictEqual(doubt('The split of one error (medium).'), ['F2', 'The split of one error (medium).'], 'a card from before the choices');
});

test('R5.f: a card with no line to answer names what to check first, and where that stands', () => {
  const b = G.brief(iss(1, 'ER1.4', calm(WI)), 'input');
  assert.deepStrictEqual(b.points, []);
  assert.deepStrictEqual([b.doubt.from, b.doubt.text], ['D3', 'Wrapped errors lose the ID: errors.As in every test']);
  // With no trap named, the design's own bottom line; what the card says is missing goes before both.
  const noTrap = calm(WI).replace('Wrapped errors lose the ID: errors.As in every test', 'None.');
  assert.strictEqual(G.brief(iss(1, 'ER1.4', noTrap), 'input').doubt.from, 'Design');
  const partly = calm(WI).replace('| yes | | learn/notes, log/write |', '| partly | | Met: learn/notes. Missing: log/write; the door |');
  assert.deepStrictEqual(G.brief(iss(1, 'ER1.4', partly), 'input').doubt.text, 'Log/write; the door');
});

test('R5.f: a card that is no work item gives its "For the person" lines, and null without them', () => {
  const old = '---\nid: A1\n---\n# A1\n\n## For the person\n\n1. **What you get:** one\n   thing.\n2. Risk: none.\n\n## More\n\ntext\n\n## Design output\n\n### For the person\n\n- Built it.\n\n### Details\n\nx\n';
  assert.deepStrictEqual(G.brief(iss(1, 'A1', old), 'input').summary, ['What you get: one thing.', 'Risk: none.']);
  assert.deepStrictEqual(G.brief(iss(1, 'A1', old), 'output').summary, ['Built it.']);
  assert.strictEqual(G.brief(iss(1, 'A1', '# A1\n\ntext'), 'input').summary, null);
});

test('R5.e, R5.f: the recorded queue of SE: every waiting card is in one group, and has something to read and to judge', () => {
  const rec = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'fixtures', 'se-recorded.json.gz'))));
  const all = new Map();
  for (const [k, list] of Object.entries(rec.responses)) if (/\/issues\?/.test(k)) for (const i of list) if (!i.pull_request) all.set(i.number, Object.assign(i, { _repo: rec.repo, _key: rec.repo + '#' + i.number }));
  const cards = [...all.values()].filter((i) => i.labels.some((l) => /^se:wait-/.test(l.name)));
  const gs = G.groups(cards, { repos: [rec.repo], waiters: new Map() });
  const seen = gs.flatMap((g) => g.cards.map((c) => c.number));
  assert.strictEqual(seen.length, cards.length);
  assert.strictEqual(new Set(seen).size, cards.length);
  assert.strictEqual(new Set(gs.map((g) => g.key)).size, gs.length, 'each group has its own key');
  assert.ok(gs.every((g, k) => !k || gs[k - 1].unlocks >= g.unlocks), 'most unlocked first');
  // R5.n: the front of the recorded queue: no open blocker by GitHub's own count, the cards that open most first.
  const sum = (c) => c.issue_dependencies_summary;
  const deck = ORDER.reviewOrder(cards, { repos: [rec.repo] });
  const front = deck.filter((c) => !sum(c).blocked_by);
  assert.deepStrictEqual([deck.length, front.length], [125, 119]);
  assert.deepStrictEqual(deck.slice(0, 119), front, 'the front stands before what is behind it');
  assert.ok(front.every((c, k) => !k || sum(front[k - 1]).blocking >= sum(c).blocking), 'by the cards they open');
  assert.deepStrictEqual(ORDER.front(cards), { front: 119, open: 32, later: 6 });
  assert.ok(gs.filter((g) => g.cards.length === 1).length <= 1, 'at most one screen with one card');
  for (const i of cards) {
    const b = G.brief(i, i.labels.some((l) => l.name === 'se:wait-output') ? 'output' : 'input');
    assert.ok(b.outcome && b.see, '#' + i.number + ' has an outcome and a plan or result');
    assert.ok(b.points.length || (b.doubt && /\w{3}/.test(b.doubt.text)), '#' + i.number + ' has something to judge');
  }
});

test('R5.h: the pace: today\'s cards, the time for one, breaks left out, and the rest at that pace', () => {
  const t0 = new Date(2026, 0, 5, 10).getTime(), min = 60000;
  let log = [];
  assert.deepStrictEqual(PACE.left(log, 10, 400), { min: 2, guess: true }, 'no pace yet: from the words');
  for (const [at, n] of [[t0 - 24 * 60 * min, 9], [t0, 1], [t0 + min, 1], [t0 + 2 * min, 1], [t0 + 60 * min, 1], [t0 + 62 * min, 2]]) log = PACE.add(log, at, n);
  assert.strictEqual(PACE.today(log, t0 + 63 * min), 6);
  // Timed: 1 card in 1 min, 1 in 1, 2 in 2.
  assert.strictEqual(PACE.perCard(log), min);
  assert.deepStrictEqual(PACE.left(log, 10, 400), { min: 10, guess: false });
});

test('R5.f, R5.j: a brief says what stands under a point list outside its table, and which questions an issue took', () => {
  const at = (body) => G.brief(iss(1, 'X', body), 'input');
  const took = at(calm(WI));
  assert.deepStrictEqual([took.points, took.taken.map((t) => t.id + ' ' + t.issue), took.loose, took.silent], [[], ['OP1 #2772'], [], false]);
  const text = at(calm(WI).replace(/\| ID \| Point[^]*?\n\n/, '- OP1: Delete the user data, or keep it?\n\n'));
  assert.deepStrictEqual([text.loose.map((l) => l.text), text.silent], [['- OP1: Delete the user data, or keep it?'], false]);
  assert.strictEqual(at(calm(WI).replace(/\| ID \| Point[^]*?\n\n/, 'None.\n\n')).silent, true);
});
