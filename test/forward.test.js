// A fix that a bless forwards to a later issue (SPEC R5.ad). The checks are the real ones; GitHub is recorded.
'use strict';
const test = require('node:test');
const assert = require('node:assert');

const forward = require('../src/forward.js');
const act = require('../src/node/act.js');
const acts = require('../src/acts.js');
const B = require('../src/body.js');
const C = require('../src/template/checks.js');
const answers = require('../src/answers.js');
const { fake, issue, body: FULL } = require('./fixtures/acts/github.js');

const L = acts.labelOf;
const FIX = 'the list needs a search field';
const TO12 = `forward to #12: ${FIX}`;
// The sample up to its Design, whose open points stand, and up to its Overview.
const DESIGN = FULL.slice(0, FULL.indexOf('\n## Implementation')).replace(/^implementation_trivial: true$/m, 'implementation_trivial: false');
const OVERVIEW = FULL.slice(0, FULL.indexOf('\n## Design'));
const FROM = 'Found at the bless of #31.';
const link = (n, over = {}) => ({ number: n, state: 'open', ...over });

// #31 waits for the bless of its result; #12 waits for #20, and #20 for #31.
function world({ target = {}, state = 'wait-input', links = {}, comments = {}, from = {} } = {}) {
  const store = { 31: issue(31, [L('wait-output')], from), 12: issue(12, [L(state)], { body: DESIGN, ...target }), 20: issue(20, ['']) };
  const waits = { 12: [20], 20: [31], 31: [], ...links };
  const said = {};
  for (const n of Object.keys(store)) {
    said[`GET issues/${n}`] = () => store[n];
    said[`PATCH issues/${n}`] = (b) => Object.assign(store[n], b);
    said[`GET issues/${n}/dependencies/blocked_by?per_page=100&page=1`] = waits[n].map((x) => (typeof x === 'number' ? link(x) : x));
    said[`GET issues/${n}/comments?per_page=100&page=1`] = comments[n] || [];
  }
  const f = fake(said);
  return { ...f, store, bless: (text, more) => act.run(31, 'bless', { text, role: 'person', ...more }, { request: f.request, repo: f.repo, env: {} }) };
}
const points = (body) => C.workItem(body).chapters.Design.points.filter((p) => p.shape === 'open points');
const answerOf = (w) => w.writes().find((c) => c.path === 'issues/31/comments').body.body;

test('R5.ad: the lines come out of the text, whatever their case; a line that names no issue or no fix is refused', () => {
  assert.deepStrictEqual(forward.split(`Good.\n${TO12}\r\n  Forward to 7:  say "why" \nAll else is fine.`),
    { text: 'Good.\nAll else is fine.', lines: [{ to: '#12', fix: FIX }, { to: '7', fix: "say 'why'" }] });
  assert.deepStrictEqual(forward.split('forward to me/other#3: x').lines, [{ to: 'me/other#3', fix: 'x' }]);
  assert.deepStrictEqual(forward.split('Take it forward to #12: now'), { text: 'Take it forward to #12: now', lines: [] });
  assert.deepStrictEqual(forward.split(undefined), { text: '', lines: [] });
  for (const bad of ['forward to #12', 'forward to #12:  ', 'forward to the next: x', 'forward to']) assert.throws(() => forward.split(bad), /forward to #<number>: <fix>.*remedy/, bad);
});

test('R5.ad: the fix is an open point of the named later issue, and nothing else of the plan changes (T1, T2, T5)', async () => {
  const w = world();
  const before = points(DESIGN).map((p) => p.id);
  const labels = JSON.stringify(w.store[12].labels);
  const out = await w.bless(TO12);
  assert.deepStrictEqual(out.forwarded, [{ to: '#12', fix: FIX, again: false }]);
  const now = points(w.store[12].body);
  assert.strictEqual(now.length, before.length + 1);
  const p = now[now.length - 1];
  assert.deepStrictEqual([p.text, p.problem, p.needs, p.disp, C.colourOf(p)], [FIX, FROM, 'design', '', 'r']);
  assert.ok(!before.includes(p.id), p.id);
  assert.match(w.store[12].body, /\| Forward \| person \| Fix from the bless of #31\. \|/);
  assert.strictEqual(JSON.stringify(w.store[12].labels), labels);
  // Only the text of #12, then the answer and the labels of #31.
  const writes = w.writes();
  assert.deepStrictEqual(Object.keys(writes[0].body), ['body']);
  assert.strictEqual(writes[0].path, 'issues/12');
  assert.ok(writes.slice(1).every((c) => c.path.startsWith('issues/31/')), JSON.stringify(writes.map((c) => c.path)));
  // A bless with only such lines is a plain bless: the result goes back to nobody.
  const text = answerOf(w);
  const [rec] = answers.records([{ body: text, author_association: 'OWNER', user: { login: 'me' } }]);
  assert.strictEqual(rec.act, 'bless');
  assert.ok(text.includes(`Forwarded to #12: ${FIX}`), text);
});

test('R5.ad: other text beside the line is a bless with changes, and a send back keeps the line as text', async () => {
  const w = world();
  await w.bless(`${TO12}\nRename the button.`);
  assert.match(answerOf(w), /"act":"bless-with-changes"[^]*Forwarded to #12[^]*Rename the button\./);
  const s = world();
  await act.run(31, 'send back', { text: TO12, role: 'person' }, { request: s.request, repo: s.repo, env: {} });
  assert.ok(answerOf(s).includes(TO12));
  assert.strictEqual(s.store[12].body, DESIGN);
});

test('R5.ad: an issue with no design yet takes the fix into `inherited`, also beside what stands there', async () => {
  const w = world({ state: 'backlog', target: { body: OVERVIEW } });
  await w.bless(`forward to #12: say "why", a | b`);
  const body = w.store[12].body;
  assert.deepStrictEqual(B.front(body).fields.inherited, ["#31: say 'why', a | b"]);
  assert.strictEqual(B.front(body).fields.id, B.front(OVERVIEW).fields.id);
  const v = world({ state: 'backlog', target: { body: OVERVIEW.replace(/^---\n/, '---\ninherited: [OP3 of the old plan]\n') } });
  await v.bless(TO12);
  assert.deepStrictEqual(B.front(v.store[12].body).fields.inherited, ['OP3 of the old plan', `#31: ${FIX}`]);
});

test('R5.ad: a list that says None, and a design without the list, get the table; a pipe in the fix stays in its cell', async () => {
  const at = DESIGN.indexOf('### Open points');
  const bottom = DESIGN.slice(DESIGN.lastIndexOf('Bottom line:'));
  for (const lists of ['### Open points\n\nNone.\n\n', '### Open points\n\n', '']) {
    const w = world({ target: { body: DESIGN.slice(0, at) + lists + bottom } });
    await w.bless('forward to #12: a | b');
    const now = points(w.store[12].body);
    assert.deepStrictEqual(now.map((p) => [p.id, p.text, p.disp]), [['OP1', 'a | b', '']], JSON.stringify(lists));
    assert.doesNotMatch(w.store[12].body, /None\./);
    assert.match(w.store[12].body.trimEnd(), /\nBottom line: [^\n]*$/);
  }
});

test('R5.ad: a target that is not later, done, no work item or blessed already is refused, and nothing is written (T3)', async () => {
  const sentBack = (tab) => ({ 12: [{ body: `<!-- se:answer {"v":1,"tab":"${tab}","act":"send-back"} -->\nx`, author_association: 'OWNER', user: { login: 'me' } }] });
  for (const [name, w, why] of [
    ['not later', world({ links: { 20: [] } }), /#12 does not come after #31/],
    ['behind a closed issue', world({ links: { 12: [link(20, { state: 'closed' })] } }), /does not come after/],
    ['done', world({ target: { state: 'closed' } }), /#12 is done/],
    ['no work item', world({ target: { body: '# A note' } }), /is no work item/],
    ['blessed', world({ state: 'input-blessed' }), /a design you blessed already.*send #12 back with the fix as text/],
    ['in build', world({ state: 'build' }), /a design you blessed already/],
    ['its result waits', world({ state: 'wait-output' }), /a design you blessed already/],
    ['its result was sent back', world({ state: 'sent-back', comments: sentBack('output') }), /a design you blessed already/],
    ['its build is trivial', world({ target: { body: DESIGN.slice(0, DESIGN.indexOf('### Open points')).replace('implementation_trivial: false', 'implementation_trivial: true').replace(/^\| D4 \|.*$/m, '| D4 | Will the implementation be trivial? | yes | | One line. |').replace(/^\| D2 \|.*$/m, '| D2 | Does it change a contract? | no | | None. |') + '\nBottom line: x.\n' } }), /cannot take the fix: .*open points/],
  ]) {
    await assert.rejects(w.bless(TO12), (e) => why.test(e.message) && /remedy: /.test(e.message) || assert.fail(`${name}: ${e.message}`));
    assert.deepStrictEqual(w.writes(), [], name);
  }
  await assert.rejects(world().bless('forward to #31: x'), /does not come after/);
  // One wrong line stops the good one too.
  const w = world();
  await assert.rejects(w.bless(`${TO12}\nforward to #20: x\nforward to #99: y`));
  assert.deepStrictEqual(w.writes(), []);
  await world({ state: 'sent-back', comments: sentBack('input') }).bless(TO12);
});

test('R5.ad, R2.e: a step forwards to an issue that has no link to it, and stays a plain bless', async () => {
  const step = { body: require('node:fs').readFileSync(require('node:path').join(__dirname, 'fixtures/step.md'), 'utf8') };
  const w = world({ from: step, links: { 20: [] } });
  await w.bless(TO12);
  assert.deepStrictEqual(points(w.store[12].body).at(-1).text, FIX);
  assert.match(answerOf(w), /"act":"bless"/);
  await assert.rejects(world({ from: step, links: { 20: [] }, state: 'build' }).bless(TO12), /a design you blessed already/);
});

test('R5.ad: a loop of links ends; an agent forwards nothing, for the bless is the person\'s', async () => {
  await assert.rejects(world({ links: { 20: [12] } }).bless(TO12), /does not come after/);
  const w = world();
  await assert.rejects(w.bless(TO12, { role: 'agent' }), /a move of person/);
  assert.deepStrictEqual(w.writes(), []);
});

test('R5.ad: the same line twice gives one open point, and a dry run writes nothing (T4)', async () => {
  const w = world();
  const dry = await w.bless(TO12, { dry: true });
  assert.deepStrictEqual([dry.forwarded[0].to, w.writes()], ['#12', []]);
  await w.bless(`${TO12}\n${TO12}`);
  const body = w.store[12].body;
  const again = await w.bless(TO12);
  assert.strictEqual(again.forwarded[0].again, true);
  assert.strictEqual(w.store[12].body, body);
});

test('R5.ad: an issue of another repository is read and written there, and names this one whole', async () => {
  const there = { repository_url: 'https://api.github.com/repos/o/other' }, here = { repository_url: 'https://api.github.com/repos/o/r' };
  const target = issue(12, [L('wait-input')], { body: DESIGN, ...there });
  const f = fake({
    'GET issues/31': issue(31, [L('wait-output')], here), 'GET /repos/o/other/issues/12': () => target, 'PATCH /repos/o/other/issues/12': (b) => Object.assign(target, b),
    'GET /repos/o/other/issues/12/dependencies/blocked_by?per_page=100&page=1': [link(31, here)],
  });
  await act.run(31, 'bless', { text: `forward to o/other#12: ${FIX}`, role: 'person' }, { request: f.request, repo: f.repo, env: {} });
  assert.strictEqual(points(target.body).pop().problem, 'Found at the bless of o/r#31.');
});
