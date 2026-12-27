// The acts: put in, push back, bless, send back, park, urgent, the claim and the gate. Every act runs
// against recorded GitHub answers (test/fixtures/acts/github.js), never the network. The checks are a
// stub here, so these tests judge the acts; test/acts-checks.test.js runs them with the real checks.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');

const acts = require('../src/acts.js');
const template = require('../src/template/index.js');
const bless = require('../src/template/bless.js');
const answers = require('../src/answers.js');
const sha256 = require('../src/sha256.js');
const act = require('../src/node/act.js');
const { fake, issue, body: BODY, handedIn } = require('./fixtures/acts/github.js');

const L = acts.labelOf;
let gapsFor = () => [];
template.useChecks({ problems: (card) => gapsFor(card) });
test.beforeEach(() => { gapsFor = () => []; });

const run = (gh, n, name, opts) => act.run(n, name, opts, { request: gh.request, repo: gh.repo });
const person = { role: 'person' };
// A new card that waits for nothing.
const FREE = BODY.replace(/^blocked_by: .*\n/m, '');

// ---------- R1.b: every act looks up its transition ----------

test('R1.b: a move flow.json does not list is refused, and the refusal names the moves listed', () => {
  const card = acts.cardOf(issue(7, [L('ready')]));
  assert.throws(() => acts.steps(card, 'push', { role: 'agent', body: BODY }), (e) => {
    assert.match(e.message, /no move "push" from ready/);
    assert.match(e.message, /pull \(agent, runner, person\) to design/);
    assert.match(e.message, /remedy: /);
    return true;
  });
});

test('R1.b: an unknown act is refused with the acts there are', () => {
  assert.throws(() => acts.steps(acts.cardOf(issue(7, [])), 'conjure', person), /no act "conjure"; expected one of .*bless.*remedy:/);
});

// ---------- R2.a, R2.b: putting work in ----------

test('R2.a: new refuses with every gap at once and writes nothing', async () => {
  gapsFor = () => ['row O1 has no Met', 'metadata kind (Kind) is missing', 'Overview has no "Outcome:" line'];
  const gh = fake();
  await assert.rejects(run(gh, null, 'create', { body: FREE, role: 'agent' }), (e) => {
    assert.match(e.message, /3 gap\(s\)/);
    for (const g of gapsFor()) assert.ok(e.message.includes(g), g);
    assert.match(e.message, /remedy: /);
    assert.strictEqual(e.gaps.length, 3);
    return true;
  });
  assert.deepStrictEqual(gh.calls, []);
});

test('R2.a: new checks the card in the state it will have', async () => {
  const seen = [];
  gapsFor = (c) => { seen.push(c.state); return []; };
  await run(fake(), null, 'create', { body: FREE, role: 'agent' });
  await run(fake({ 'POST issues': { id: 9050, number: 50 }, 'GET issues/3': issue(3, []) }), null, 'create', { body: FREE, role: 'agent', plan: 3 });
  assert.deepStrictEqual(seen, ['ready', 'ready']);
});

// The same card, with the word that puts it into the backlog.
const LATER = FREE.replace(/^blocked_by:.*\n/m, '').replace('---\n', '---\nblocked_by: [backlog]\n');
test('R2.b: a new card with no plan link is ready; it goes to the backlog only where its blocked_by says backlog', async () => {
  assert.notStrictEqual(LATER, FREE);
  for (const role of ['agent', 'person']) for (const [body, to, labels] of [[FREE, 'ready', ['se:package']], [LATER, 'backlog', ['se:package', L('backlog')]]]) {
    const gh = fake({ 'POST issues': { id: 9050, number: 50 } });
    const out = await run(gh, null, 'create', { body, role });
    assert.deepStrictEqual(gh.writes(), [{ method: 'POST', path: 'issues', body: { title: 'ER1.4 Error IDs for notes and the log', body, labels } }]);
    assert.deepStrictEqual([out.number, out.to], [50, to]);
  }
});

test('R2.b: the word backlog stands beside the issues that a card waits for, and with a plan or in a milestone it is refused', async () => {
  const gh = fake({ 'POST issues': { id: 9050, number: 50 }, 'GET issues/3': issue(3, []) });
  const out = await run(gh, null, 'create', { body: LATER.replace('[backlog]', '["#3", "Backlog"]'), role: 'agent' });
  assert.strictEqual(out.to, 'backlog');
  assert.deepStrictEqual(gh.writes()[1], { method: 'POST', path: 'issues/50/dependencies/blocked_by', body: { issue_id: 9003 } });
  const none = fake({ 'GET issues/3': issue(3, []) });
  await assert.rejects(run(none, null, 'create', { body: LATER, role: 'agent', plan: 3 }), /says backlog, and it is linked into a plan.*remedy: /);
  await assert.rejects(run(none, null, 'create', { body: '---\ntemplate: milestone\nblocked_by: [backlog]\n---\n# M1 One\n', role: 'person' }), /says backlog, and a milestone does no work/);
  assert.deepStrictEqual(none.writes(), []);
});

const ROWS = '## Versions\n\n| Version | Date | Event | By | What changed |\n|---|---|---|---|---|\n| v1 | 2026-12-27 | Design | | The find |\n';
test('R2.b: a new card of an agent names its session in its first version, and that of a person names nobody', async () => {
  const versions = require('../src/template/versions.js');
  for (const [role, by] of [['agent', 'session:s1'], ['person', '']]) {
    const gh = fake({ 'POST issues': { id: 9050, number: 50 } });
    await run(gh, null, 'create', { body: FREE.replace(/\n*$/, `\n\n${ROWS}`), role, owner: 'session:s1' });
    const t = versions.parse(gh.writes()[0].body.body);
    assert.strictEqual(t.rows.find((r) => r.v === 1).cells[t.by] || '', by, role);
  }
});

test('R2.b: a card linked into a plan is ready, and the milestone depends on it', async () => {
  const gh = fake({ 'POST issues': { id: 9050, number: 50 }, 'GET issues/3': issue(3, []) });
  await run(gh, null, 'create', { body: FREE, role: 'agent', plan: '#3' });
  const w = gh.writes();
  assert.deepStrictEqual(w[0].body.labels, ['se:package']);
  assert.deepStrictEqual(w[1], { method: 'POST', path: 'issues/3/dependencies/blocked_by', body: { issue_id: 9050 } });
});

test('R2.c: a milestone has no content; it depends on each card it names', async () => {
  const ms = '---\ntemplate: milestone\nblocked_by: ["#4", "#5"]\n---\n# M1 The first iteration\n';
  assert.deepStrictEqual(template.gaps('---\ntemplate: milestone\n---\n# M1\n', 'backlog'), [], 'one that is made before its cards names none');
  const gh = fake({ 'POST issues': { id: 9060, number: 60 }, 'GET issues/4': issue(4, []), 'GET issues/5': issue(5, []) });
  await run(gh, null, 'create', { body: ms, role: 'person' });
  assert.deepStrictEqual(gh.writes().slice(1), [
    { method: 'POST', path: 'issues/60/dependencies/blocked_by', body: { issue_id: 9004 } },
    { method: 'POST', path: 'issues/60/dependencies/blocked_by', body: { issue_id: 9005 } },
  ]);
});

test('R4.b: a card whose id Git takes for no branch builds on the branch of its number', () => {
  const branch = (id) => acts.branchOf({ number: 7, title: 'One', body: `---\nid: ${id}\n---\n` });
  assert.strictEqual(branch('CP1.6-b'), 'work/CP1.6-b');
  for (const id of ['CP1..6', 'CP1.', 'CP1.lock']) {
    assert.notStrictEqual(require('child_process').spawnSync('git', ['check-ref-format', `refs/heads/work/${id}`]).status, 0, id);
    assert.strictEqual(branch(id), 'work/7', id);
  }
});

test('R2.c: a milestone may wait on cards of other repositories; a name that is no card is refused, not left out', async () => {
  const ms = (list) => `---\ntemplate: milestone\nblocked_by: ${list}\n---\n# M1 The first iteration\n`;
  const gh = fake({ 'POST issues': { id: 9060, number: 60 }, 'GET issues/4': issue(4, []), 'GET /repos/o/other/issues/5': { id: 77, number: 5 } });
  await run(gh, null, 'create', { body: ms('["#4", "o/other#5"]'), role: 'person' });
  assert.deepStrictEqual(gh.writes().slice(1).map((w) => w.body.issue_id), [9004, 77]);
  const none = fake();
  await assert.rejects(run(none, null, 'create', { body: ms('["#4", "ER1.4"]'), role: 'person' }), /"ER1.4" names no issue.*remedy: /);
  await assert.rejects(run(none, null, 'create', { body: FREE, role: 'agent', plan: 'the first one' }), /names no issue/);
  assert.deepStrictEqual(none.calls, []);
  const linked = fake({ 'POST issues': { id: 9050, number: 50 }, 'GET /repos/o/other/issues/3': { id: 78, number: 3 } });
  assert.strictEqual((await run(linked, null, 'create', { body: FREE, role: 'agent', plan: 'o/other#3' })).to, 'ready');
  assert.deepStrictEqual(linked.writes()[1], { method: 'POST', path: '/repos/o/other/issues/3/dependencies/blocked_by', body: { issue_id: 9050 } });
});

test('R2.a: a card is written only once what it names is read; a link that fails after it says the card is there', async () => {
  const none = fake({ 'POST issues': { id: 9050, number: 50 } });
  await assert.rejects(run(none, null, 'create', { body: FREE, role: 'agent', plan: 999 }), /issues\/999/);
  await assert.rejects(run(none, null, 'create', { body: '---\ntemplate: milestone\nblocked_by: [998]\n---\n# M1 One\n', role: 'person' }), /issues\/998/);
  assert.deepStrictEqual(none.writes(), []);
  const half = fake({ 'POST issues': { id: 9050, number: 50 }, 'GET issues/3': issue(3, []), 'POST issues/3/dependencies/blocked_by': { status: 502 } });
  await assert.rejects(run(half, null, 'create', { body: FREE, role: 'agent', plan: 3 }), /502.*#50 is written, .*do not write it again/s);
});

// ---------- a find of an agent ----------

const TINY = FREE.replace(/^implementation_trivial: .*$/m, 'implementation_trivial: true').replace('the Design is trivial; the Implementation is not, while OP1 is open.', 'both are trivial: one word changes, no contract does.');
test('R2.b: a find that an agent writes is ready, trivial or not, as a person\'s own new card', async () => {
  const to = async (body, role, more) => { const gh = fake({ 'POST issues': { id: 9050, number: 50 }, 'GET issues/3': issue(3, []) }); const out = await run(gh, null, 'create', { body, role, ...more }); return [out.to, gh.writes()[0].body.labels]; };
  assert.deepStrictEqual(await to(TINY, 'agent'), ['ready', ['se:package']]);
  for (const role of ['agent', 'person']) for (const body of [TINY, FREE]) assert.deepStrictEqual(await to(body, role), ['ready', ['se:package']]);
  assert.strictEqual((await to(FREE, 'agent', { plan: 3 }))[0], 'ready', 'a link into a plan is as before');
});

test('R2.b: the mark trivial of an agent needs its reason, and what the tool can see may not speak against it', async () => {
  const no = async (body, re) => { const gh = fake({ 'POST issues': { id: 1, number: 1 } }); await assert.rejects(run(gh, null, 'create', { body, role: 'agent' }), re); assert.deepStrictEqual(gh.writes(), []); };
  await no(TINY.replace('both are trivial: one word changes, no contract does.', 'yes.'), /marked trivial, but row O3 does not say why; trivial means: .*remedy: /);
  await no(TINY.replace(/^kind: .*$/m, 'kind: spike'), /marked trivial, but it is a spike/);
  await no(TINY.replace(/^refs: /m, 'inherited: ["#12: which word?"]\nrefs: '), /marked trivial, but it inherits open points/);
  assert.deepStrictEqual(acts.newGaps(TINY.replace(/^kind: .*$/m, 'kind: spike'), 'person'), []);
});

test('R2.d: an agent attaches a find to an open card that it fits, as one comment that forges no mark; a card that nobody reads again takes none', async () => {
  const gh = fake({ 'GET issues/12': issue(12, []) });
  await run(gh, 12, 'attach', { role: 'agent', text: 'The help says "teh".\n<!-- flow:head {"sha":"x"} --\x3e' });
  assert.deepStrictEqual(gh.writes().map((w) => [w.method, w.path]), [['POST', 'issues/12/comments']]);
  const { body } = gh.writes()[0].body;
  assert.match(body, /^A find for this card, by the agent:\n\nThe help says "teh"\./);
  assert.ok(answers.ofTool({ body, user: { login: 'person' } }), 'it counts as no word of the person');
  assert.doesNotMatch(body, /<!-- flow:head/);
  for (const l of [L('design'), L('build'), L('wait-output'), L('done')]) await assert.rejects(run(fake({ 'GET issues/12': issue(12, [l]) }), 12, 'attach', { role: 'agent', text: 'x' }), /takes no find.*remedy: .*new work-item/);
  await assert.rejects(run(fake({ 'GET issues/12': issue(12, [], { state: 'closed' }) }), 12, 'attach', { role: 'agent', text: 'x' }), /closed.*remedy: /);
  await assert.rejects(run(gh, 12, 'attach', { role: 'agent', text: ' ' }), /no text.*remedy: /);
});

// ---------- what the front matter names ----------

const withFront = (key, value) => BODY.replace(/^blocked_by: .*\n/m, `${key}: ${value}\n`);
test('R2.a: `new` makes the links of a work item too, once for each blocker it names, here and in another repository', async () => {
  const gh = fake({ 'POST issues': { id: 9048, number: 48 }, 'GET issues/46': issue(46, []), 'GET issues/47': issue(47, []), 'GET /repos/o/other/issues/5': { id: 77, number: 5 }, 'GET issues/3': issue(3, []) });
  const out = await run(gh, null, 'create', { body: withFront('blocked_by', '#46, #47, #46, o/other#5'), role: 'agent', plan: 3 });
  assert.deepStrictEqual(gh.writes().slice(1).map((w) => [w.path, w.body.issue_id]), [
    ['issues/48/dependencies/blocked_by', 9046], ['issues/48/dependencies/blocked_by', 9047], ['issues/48/dependencies/blocked_by', 77], ['issues/3/dependencies/blocked_by', 9048],
  ]);
  const said = [];
  const log = console.log;
  console.log = (t) => said.push(t);
  try { act.report(out, false, 'Written'); } finally { console.log = log; }
  assert.deepStrictEqual(said, ['Written: #48 is ready, blocked by #46, #47, o/other#5.']);
  assert.strictEqual((await run(fake({ 'POST issues': { id: 1, number: 1 } }), null, 'create', { body: withFront('blocked_by', 'none'), role: 'agent' })).behind, undefined);
  const gone = fake({ 'POST issues': { id: 9048, number: 48 } });
  await assert.rejects(run(gone, null, 'create', { body: withFront('blocked_by', '["#998"]'), role: 'agent' }), /issues\/998/);
  await assert.rejects(run(gone, null, 'create', { body: withFront('blocked_by', '["ER1.0"]'), role: 'agent' }), /"ER1.0" names no issue.*remedy: /);
  assert.deepStrictEqual(gone.writes(), [], 'a blocker it cannot link writes no card');
});

test('R2.a: `new` drops nothing of the front matter in silence: a key that does nothing, and a line it cannot read, are refused', async () => {
  const no = async (body, re) => { const gh = fake({ 'POST issues': { id: 1, number: 1 } }); await assert.rejects(run(gh, null, 'create', { body, role: 'agent' }), re); assert.deepStrictEqual(gh.writes(), []); };
  await no(withFront('milestone', '"#3"'), /front matter milestone does nothing.*remedy: .*plan/);
  await no(withFront('urgent', 'true'), /front matter urgent does nothing/);
  await no(withFront('blocked_by', '\n  - "#46"'), /front matter holds "- "#46"".*\["#12", "#13"\]/);
});

test('R4.b: a hand-in keeps the blockers of its card, however it writes them: a push makes no link', () => {
  const card = acts.cardOf(issue(7, ['se:design'], { body: withFront('blocked_by', '["#46", "#47"]') }));
  const gaps = (v) => acts.refusals(card, withFront('blocked_by', v), 'wait-input', {}).filter((g) => /blocked_by/.test(g));
  assert.deepStrictEqual(gaps('#47, #46'), []);
  assert.match(gaps('["#46"]')[0], /blocked_by.*a hand-in keeps it; remedy: .*open point/);
  assert.match(gaps('["#46", "#47", "#50"]')[0], /blocked_by/);
});

test('R4.a: the template and the guide say before the work what the check asks: a row for one kind only, and the form of an ID', () => {
  assert.match(template.skeleton('work-item'), /\| D6 \|.*only for kind page, any other kind leaves this row out/);
  const guide = require('../src/template/worker.js');
  assert.match(guide, /D6 for page\. Any other card leaves the row out/);
  assert.match(guide, /CH1 under Choices, OP1 under Open points, DV1 under Deviations/);
  assert.match(guide, /Always with the card for a rework/);
});

test('R2.a: template gives the template before any writing, every row of it', () => {
  const s = template.skeleton('work-item');
  for (const ch of template.get('work-item').chapters) {
    assert.ok(s.includes('## ' + ch.name), ch.name);
    for (const q of ch.questions) assert.ok(s.includes(`| ${q.id} | ${q.question} |`), q.id);
  }
  assert.match(s, /^---\ntemplate: work-item\ntemplate_version: 2\n/);
  assert.match(s, /^serves: <.*first the requirement this issue is for>$/m, 'its order says what the card is for (R5.u)');
  assert.throws(() => template.get('epic'), /no template "epic": the kinds are work-item, milestone, step; remedy: /);
  assert.strictEqual(template.kindOf(BODY), 'work-item');
});

// ---------- R4.a, R4.b: pushing work and Git ----------

test('R4.a: push refuses with every gap of the target state; the card keeps its body and its state', async () => {
  gapsFor = (c) => (c.state === 'wait-input' ? ['chapter "Design" is missing; it is due in wait-input', 'row D7 is missing'] : []);
  const gh = fake({ 'GET issues/7': issue(7, [L('design')]) });
  await assert.rejects(run(gh, 7, 'push', { body: BODY, role: 'agent' }), /2 gap\(s\) for wait-input:[\s\S]*Design[\s\S]*D7[\s\S]*remedy:/);
  // Only the points of the refused hand-in are written, as a comment (R4.d, test/kept.test.js).
  assert.deepStrictEqual(gh.writes().map((w) => `${w.method} ${w.path}`), ['POST issues/7/comments']);
});

// Made up, and put together here, so that no reader of the repository takes it for a real one.
const MAIL = 'jane.roe' + '@corp.net';
test('R4.a: a hand-in with private data in a new line is refused by line and kind, never by its text; a line that stood there passes', async () => {
  const gh = fake({ 'GET issues/7': issue(7, [L('design')], { body: BODY }) });
  // A gap may quote the line.
  gapsFor = () => [`row O1 says "ask ${MAIL}"`];
  await assert.rejects(run(gh, 7, 'push', { body: `${BODY}\nAsk ${MAIL}.\n`, role: 'agent' }), (e) => {
    assert.ok(e.gaps.includes(`line ${BODY.split('\n').length + 1} holds an email address, and an issue can be public; remedy: write who is meant without the address`), e.message);
    assert.ok(!e.message.includes(MAIL), e.message);
    return true;
  });
  assert.ok(gh.writes().every((w) => /comments$/.test(w.path) && !JSON.stringify(w.body).includes(MAIL)), 'only the points, and no private text');
  gapsFor = () => [];
  const card = acts.cardOf(issue(7, [L('design')], { body: `${BODY}\r\nAsk ${MAIL}.` }));
  assert.deepStrictEqual(acts.refusals(card, `${BODY}\nAsk ${MAIL}.\nMore.`, 'wait-input', {}).filter((g) => /^line/.test(g)), []);
});

test('R4.a: a new card, its title, a find and an answer from a terminal are refused for private data too, in a dry run as well, and nothing is written', async () => {
  const no = async (n, name, opts, says = /line 1 holds an email address.*remedy: /) => {
    const gh = fake({ 'GET issues/7': issue(7, [L('wait-input')]) });
    for (const dry of [false, true]) await assert.rejects(run(gh, n, name, { ...opts, dry }), (e) => says.test(e.message) && !e.message.includes(MAIL), name);
    assert.deepStrictEqual(gh.writes(), []);
  };
  await no(null, 'create', { ...person, body: `${FREE}\nAsk ${MAIL}.\n` }, new RegExp(`line ${FREE.split('\n').length + 1} holds an email address`));
  assert.deepStrictEqual(acts.newGaps(`${FREE}\nAsk ${MAIL}.\n`, 'person').length, 1, 'check asks the same');
  await no(null, 'create', { ...person, body: FREE, title: `Ask ${MAIL}` });
  await no(7, 'attach', { role: 'agent', text: `Ask ${MAIL}.` });
  await no(7, 'send back', { ...person, text: `Ask ${MAIL}.` });
  await no(7, 'bless', { ...person, notes: { O1: `Ask ${MAIL}.` } });
});

test('R4.a: a design is pushed back: the body, then the wait state, then a comment; no branch', async () => {
  const gh = fake({ 'GET issues/7': issue(7, [L('design')], { body: 'old' }) });
  // The update names its model (se-flow #27).
  const body = require('../src/template/versions.js').stamp('old', BODY, { date: '2026-12-21', event: 'Design', model: 'opus', what: 'The design.' });
  const out = await run(gh, 7, 'push', { body, role: 'agent' });
  assert.deepStrictEqual(gh.writes().map((c) => `${c.method} ${c.path}`), [
    'PATCH issues/7', 'POST issues/7/labels', `DELETE issues/7/labels/${encodeURIComponent(L('design'))}`, 'POST issues/7/comments']);
  assert.deepStrictEqual(gh.writes()[1].body, { labels: [L('wait-input')] });
  assert.strictEqual(out.to, 'wait-input');
  assert.strictEqual(out.branch, null);
});

test('R4.b: pushing the build opens the pull request of work/<id>', async () => {
  const gh = fake({
    'GET issues/7': issue(7, [L('build')]),
    'GET branches/work/ER1.4': { name: 'work/ER1.4', commit: { sha: 'abc' } },
    'GET compare/main...work%2FER1.4': { files: [] }, 'GET pulls?state=open&head=o:work%2FER1.4': [],
    'POST pulls': { number: 31, html_url: 'https://github.com/o/r/pull/31' },
  });
  const out = await run(gh, 7, 'push', { body: BODY, role: 'runner' });
  const pr = gh.writes().find((c) => c.path === 'pulls');
  assert.strictEqual(pr.body.head, 'work/ER1.4');
  assert.strictEqual(pr.body.base, 'main');
  assert.match(pr.body.body, /#7/);
  assert.strictEqual(out.to, 'wait-output');
  assert.strictEqual(out.pull, 'https://github.com/o/r/pull/31');
});

test('R4.b: a pull request that is open already stays; a branch not on GitHub is refused', async () => {
  const gh = fake({
    'GET issues/7': issue(7, [L('build')]),
    'GET branches/work/ER1.4': { name: 'work/ER1.4' },
    'GET compare/main...work%2FER1.4': { files: [] }, 'GET pulls?state=open&head=o:work%2FER1.4': [{ number: 31 }],
  });
  await run(gh, 7, 'push', { body: BODY, role: 'agent' });
  assert.ok(!gh.writes().some((c) => c.path === 'pulls'));
  const none = fake({ 'GET issues/7': issue(7, [L('build')]) });
  await assert.rejects(run(none, 7, 'push', { body: BODY, role: 'agent' }), /branches\/work\/ER1.4/);
});

test('R4.b: claiming a build makes work/<id> from main, with the blessed text as its first commit', async () => {
  const blessed = { id: 1, body: bless.record({ tab: 'input', act: 'bless', body: BODY }), author_association: 'OWNER', user: { login: 'person' } };
  const gh = fake({
    'GET issues/7': issue(7, [L('input-blessed')]),
    'GET issues/7/comments?per_page=100&page=1': [blessed],
    'GET git/ref/heads/main': { ref: 'refs/heads/main', object: { sha: 'm41n' } },
    'GET git/commits/m41n': { sha: 'm41n', tree: { sha: 'tr33' } },
    'POST git/commits': { sha: 'f1rst' },
  });
  const out = await run(gh, 7, 'pull', { role: 'runner', by: 'the runner' });
  const w = gh.writes();
  // The git steps first, then the comment that names the owner, then the label.
  assert.deepStrictEqual(w.map((c) => `${c.method} ${c.path}`), ['POST git/commits', 'POST git/refs', 'POST issues/7/comments', 'POST issues/7/labels', `DELETE issues/7/labels/${encodeURIComponent(L('input-blessed'))}`]);
  assert.deepStrictEqual(w[3], { method: 'POST', path: 'issues/7/labels', body: { labels: [L('build'), 'se:runner'] } });
  const commit = w.find((c) => c.path === 'git/commits');
  assert.deepStrictEqual(commit.body.parents, ['m41n']);
  assert.strictEqual(commit.body.tree, 'tr33');
  assert.ok(commit.body.message.includes(bless.blessedPart(BODY, 'input')));
  assert.deepStrictEqual(w.find((c) => c.path === 'git/refs').body, { ref: 'refs/heads/work/ER1.4', sha: 'f1rst' });
  assert.strictEqual(out.branch, 'work/ER1.4');
});

// SE run 50866118298: a claim of #2503 died on "POST git/refs: 422 Reference already exists", and left the card
// labelled build. The branch of an earlier claim stays; the git steps come before the label.
const blessedOf = () => ({ id: 1, body: bless.record({ tab: 'input', act: 'bless', body: BODY }), author_association: 'OWNER', user: { login: 'person' } });
const designMessage = () => `ER1.4: the blessed design (#7)\n\n${bless.blessedPart(BODY, 'input')}\n`;

test('R4.b: a claim keeps the branch of an earlier claim and adds the blessed-design commit on its tip', async () => {
  const gh = fake({
    'GET issues/7': issue(7, [L('input-blessed')]),
    'GET issues/7/comments?per_page=100&page=1': [blessedOf()],
    'GET git/ref/heads/work/ER1.4': { ref: 'refs/heads/work/ER1.4', object: { sha: 't1p' } },
    'GET commits?sha=work%2FER1.4&per_page=100': [{ sha: 't1p', commit: { message: 'ER1.4: an older build step' } }],
    'GET git/commits/t1p': { sha: 't1p', tree: { sha: 'tr33' } },
    'POST git/commits': { sha: 'bl3ss' },
    'POST git/refs': { status: 422 },
  });
  const out = await run(gh, 7, 'pull', { role: 'runner', by: 'the runner' });
  const w = gh.writes();
  assert.deepStrictEqual(w.map((c) => `${c.method} ${c.path}`), ['POST git/commits', 'PATCH git/refs/heads/work/ER1.4', 'POST issues/7/comments', 'POST issues/7/labels', `DELETE issues/7/labels/${encodeURIComponent(L('input-blessed'))}`]);
  assert.deepStrictEqual(w[0].body, { message: designMessage(), tree: 'tr33', parents: ['t1p'] }, 'on the tip, with its tree: no file changes');
  assert.deepStrictEqual(w[1].body, { sha: 'bl3ss' });
  assert.strictEqual(out.branch, 'work/ER1.4');
});

test('R4.b: a branch that carries the blessed design already is taken as it is', async () => {
  const gh = fake({
    'GET issues/7': issue(7, [L('input-blessed')]),
    'GET issues/7/comments?per_page=100&page=1': [blessedOf()],
    'GET git/ref/heads/work/ER1.4': { ref: 'refs/heads/work/ER1.4', object: { sha: 't1p' } },
    'GET commits?sha=work%2FER1.4&per_page=100': [{ sha: 't1p', commit: { message: 'later' } }, { sha: 'f1rst', commit: { message: designMessage() } }],
  });
  await run(gh, 7, 'pull', { role: 'runner', by: 'the runner' });
  assert.deepStrictEqual(gh.writes().map((c) => `${c.method} ${c.path}`), ['POST issues/7/comments', 'POST issues/7/labels', `DELETE issues/7/labels/${encodeURIComponent(L('input-blessed'))}`]);
});

test('R4.b: a git step that fails leaves the card as it was: no label, no comment', async () => {
  const gh = fake({
    'GET issues/7': issue(7, [L('input-blessed')]),
    'GET issues/7/comments?per_page=100&page=1': [blessedOf()],
    'GET git/ref/heads/main': { ref: 'refs/heads/main', object: { sha: 'm41n' } },
    'GET git/commits/m41n': { sha: 'm41n', tree: { sha: 'tr33' } },
    'POST git/commits': { sha: 'f1rst' },
    'POST git/refs': { status: 422 },
  });
  await assert.rejects(run(gh, 7, 'pull', { role: 'runner', by: 'the runner' }), /422/);
  assert.ok(!gh.writes().some((c) => c.path.startsWith('issues/')), 'no label and no comment: ' + JSON.stringify(gh.writes().map((c) => c.path)));
});

test('R4.b: a claim whose bless no longer fits the body is refused; a design makes no branch', async () => {
  const old = { body: bless.record({ tab: 'input', act: 'bless', body: BODY.replace('## Design', '## Design\n\nAn older text.') }), author_association: 'OWNER' };
  const gh = fake({ 'GET issues/7': issue(7, [L('input-blessed')]), 'GET issues/7/comments?per_page=100&page=1': [old] });
  await assert.rejects(run(gh, 7, 'pull', { role: 'agent' }), /no bless of its design input as it stands/);
  assert.deepStrictEqual(gh.writes(), []);
  const ready = fake({ 'GET issues/8': issue(8, [L('ready')]) });
  const out = await run(ready, 8, 'pull', { role: 'agent' });
  assert.strictEqual(out.to, 'design');
  assert.ok(!ready.calls.some((c) => c.path.startsWith('git/')));
});

test('R3.f: a card sent back goes back to the phase its send-back names', async () => {
  const back = { body: bless.record({ tab: 'output', act: 'send-back', body: BODY, text: 'M1 fails.' }), author_association: 'OWNER' };
  const gh = fake({ 'GET issues/7': issue(7, [L('sent-back')]), 'GET issues/7/comments?per_page=100&page=1': [back] });
  assert.strictEqual((await run(gh, 7, 'pull', { role: 'agent' })).to, 'build');
});

// ---------- R5.a, R5.b: review ----------

test('R5.a: only a person blesses, sends back, parks and marks urgent', () => {
  const card = acts.cardOf(issue(7, [L('wait-input')]));
  for (const [name, o] of [['bless', {}], ['send back', { text: 'no' }], ['park', {}], ['urgent', {}]]) {
    for (const role of ['agent', 'runner']) {
      assert.throws(() => acts.steps(card, name, Object.assign({ role }, o)), (e) => /person/.test(e.message) && /remedy: /.test(e.message), `${name} by ${role}`);
    }
  }
});

// What Claude Code sets, by its documentation (code.claude.com/docs/en/env-vars) and the variables of a real cloud session.
const TOOL_CALL = { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'a', CLAUDE_CODE_CHILD_SESSION: '1' };
for (const [who, env] of Object.entries({
  'an interactive session': { ...TOOL_CALL, CLAUDE_CODE_ENTRYPOINT: 'cli' },
  'a session in the terminal of an IDE': { ...TOOL_CALL, TERM_PROGRAM: 'vscode' },
  'a cloud session': { ...TOOL_CALL, CLAUDE_CODE_REMOTE: 'true', CLAUDE_CODE_REMOTE_SESSION_ID: 'cse_a' },
  'a subagent, which has the session of its parent': { ...TOOL_CALL, CLAUDE_PID: '7' },
  'claude -p': { ...TOOL_CALL, CLAUDE_CODE_ENTRYPOINT: 'sdk-cli' },
  'an MCP server, which is marked as no child': { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'a' },
  'a command that knows no session': { CLAUDECODE: '1', CLAUDE_CODE_CHILD_SESSION: '1' },
  'a workflow of GitHub': { GITHUB_ACTIONS: 'true' },
  'an agent in a workflow of GitHub': { ...TOOL_CALL, GITHUB_ACTIONS: 'true' },
})) {
  test(`R5.a: ${who} cannot pass as a person`, () => {
    assert.throws(() => act.roleOf({ as: 'person' }, env), /this runs in a (Claude Code session|GitHub Actions run).*remedy: ask the person/);
    assert.strictEqual(act.roleOf({}, env), 'agent');
  });
}

test('R5.a: the person acts in their own terminal, and in that of an IDE, where an extension sets CLAUDECODE', () => {
  for (const env of [{}, { CLAUDECODE: '1', TERM_PROGRAM: 'vscode' }]) for (const a of [{}, { as: 'person' }]) assert.strictEqual(act.roleOf(a, env), 'person');
  assert.throws(() => act.roleOf({ as: 'boss' }, {}), /no role "boss".*remedy: --as/);
});

test('R5.a: a bless writes the record first, then the labels; a park goes with the wait label', async () => {
  const gh = fake({ 'GET issues/7': issue(7, [L('wait-input'), L('parked')]) });
  const out = await run(gh, 7, 'bless', person);
  const [rec, add, ...rm] = gh.writes();
  const r = answers.parse(rec.body);
  assert.deepStrictEqual([r.v, r.tab, r.act], [1, 'input', 'bless']);
  assert.strictEqual(r.body_sha256, crypto.createHash('sha256').update(BODY).digest('hex'));
  assert.strictEqual(r.part_sha256, crypto.createHash('sha256').update(bless.blessedPart(BODY, 'input')).digest('hex'));
  assert.deepStrictEqual(add.body, { labels: [L('input-blessed')] });
  assert.deepStrictEqual(rm.map((c) => decodeURIComponent(c.path.split('/').pop())), [L('parked'), L('wait-input')]);
  assert.strictEqual(out.to, 'input-blessed');
});

test('R5.a: a bless with text is a bless with changes; an output bless ends in done', async () => {
  const gh = fake({ 'GET issues/7': issue(7, [L('wait-output')]) });
  const out = await run(gh, 7, 'bless', { role: 'person', text: 'Rename OP3.' });
  const r = answers.parse(gh.writes()[0].body);
  assert.deepStrictEqual([r.tab, r.act, r.text], ['output', 'bless-with-changes', 'Rename OP3.']);
  assert.strictEqual(out.to, 'done');
});

test('R5.a: a send back needs its reason', async () => {
  const gh = fake({ 'GET issues/7': issue(7, [L('wait-output')]) });
  await assert.rejects(run(gh, 7, 'send back', person), /a send back needs a reason.*remedy: /);
  await run(gh, 7, 'send back', { role: 'person', text: 'M1 is not reached.' });
  const r = answers.parse(gh.writes()[0].body);
  assert.deepStrictEqual([r.act, r.text], ['send-back', 'M1 is not reached.']);
  assert.deepStrictEqual(gh.writes()[1].body, { labels: [L('sent-back')] });
});

test('R5.b: only a card that waits for a person can be parked', async () => {
  const ready = fake({ 'GET issues/7': issue(7, [L('ready')]) });
  await assert.rejects(run(ready, 7, 'park', person), /waits for a person.*wait-input or wait-output.*remedy: /);
  const waits = fake({ 'GET issues/7': issue(7, [L('wait-output')]) });
  await run(waits, 7, 'park', person);
  assert.deepStrictEqual(waits.writes(), [{ method: 'POST', path: 'issues/7/labels', body: { labels: [L('parked')] } }]);
  const off = fake({ 'GET issues/7': issue(7, [L('ready'), L('parked')]) });
  await run(off, 7, 'park', { role: 'person', off: true });
  assert.deepStrictEqual(off.writes().map((c) => c.method), ['DELETE']);
});

test('R5.a: a drop takes a design that waits into the backlog: one record with the hash of the text, then the labels', async () => {
  const gh = fake({ 'GET issues/7': issue(7, [L('wait-input'), L('parked')]) });
  const out = await run(gh, 7, 'backlog', { role: 'person', text: 'We do not need this.' });
  const [rec, add, ...rm] = gh.writes();
  const r = answers.parse(rec.body);
  assert.deepStrictEqual([r.tab, r.act, r.text], ['input', 'drop', 'We do not need this.']);
  assert.strictEqual(r.part_sha256, sha256(bless.blessedPart(BODY, 'input')));
  assert.deepStrictEqual(add.body, { labels: [L('backlog')] });
  assert.deepStrictEqual(rm.map((c) => decodeURIComponent(c.path.split('/').pop())), [L('parked'), L('wait-input')]);
  assert.strictEqual(out.to, 'backlog');
  // A drop is no bless: the old text cannot be built from it.
  assert.strictEqual(bless.standsFor(BODY, r), false);
});

test('R5.a: a drop is the person\'s, and a result has none; a ready card goes to the backlog with no record', async () => {
  const waits = fake({ 'GET issues/7': issue(7, [L('wait-input')]) });
  await assert.rejects(run(waits, 7, 'backlog', { role: 'agent' }), /a move of person, not of agent/);
  const built = fake({ 'GET issues/7': issue(7, [L('wait-output')]) });
  await assert.rejects(run(built, 7, 'backlog', person), /no move "backlog" from wait-output/);
  const ready = fake({ 'GET issues/7': issue(7, [L('ready')]) });
  await run(ready, 7, 'backlog', person);
  assert.deepStrictEqual(ready.writes().map((c) => `${c.method} ${c.path}`), ['POST issues/7/labels']);
});

test('R5.a: urgent goes on any open card, and off again', async () => {
  const gh = fake({ 'GET issues/7': issue(7, [L('ready')]) });
  await run(gh, 7, 'urgent', person);
  await run(gh, 7, 'urgent', { role: 'person', off: true });
  assert.deepStrictEqual(gh.writes().map((c) => `${c.method} ${c.path}`), ['POST issues/7/labels', `DELETE issues/7/labels/${encodeURIComponent(L('urgent'))}`]);
});

test('R4.c: a card that fails its own checks is sent back by the tool, with its problems', () => {
  const card = acts.cardOf(issue(7, [L('wait-input')]));
  const p = acts.steps(card, 'checks fail', { problems: ['row D1 has no Met'] });
  assert.strictEqual(p.to, 'sent-back');
  assert.match(p.steps[p.steps.length - 1].body.body, /- row D1 has no Met/);
  assert.throws(() => acts.transition('wait-input', 'checks fail', 'person'), /a move of tool, not of person/);
});

test('R1.b: a dry run reads, refuses or passes, and writes nothing', async () => {
  const gh = fake({ 'GET issues/7': issue(7, [L('wait-input')]) });
  const out = await run(gh, 7, 'bless', { role: 'person', dry: true });
  assert.strictEqual(out.dry, true);
  assert.ok(out.steps.length >= 2);
  assert.deepStrictEqual(gh.writes(), []);
});

// ---------- the records ----------

test('R5.a: the part a bless covers has the hashes SE records for the same card', () => {
  const cut = { input: sha256(bless.blessedPart(BODY, 'input')).slice(0, 16), output: sha256(bless.blessedPart(BODY, 'output')).slice(0, 16) };
  assert.deepStrictEqual(cut, { input: '9fa16bfaa0e4dae7', output: '9591357892795737' });
});

test('R5.a: a bless stands while its part stands; writing outside it leaves it standing', () => {
  const rec = answers.parse({ body: bless.record({ tab: 'input', act: 'bless', body: BODY }) });
  assert.ok(bless.standsFor(BODY, rec));
  assert.ok(bless.standsFor(BODY + '\n\n---\n_Generated by [Claude Code](https://claude.ai/code)_\n', rec));
  assert.ok(bless.standsFor(BODY.replace('Work 41 min', 'Work 42 min'), rec));
  assert.ok(!bless.standsFor(BODY.replace('learn/notes, log/write', 'learn/notes'), rec));
  assert.ok(!bless.standsFor(BODY, answers.parse({ body: bless.record({ tab: 'input', act: 'send-back', body: BODY, text: 'x' }) })));
});

test('R5.a: the newest readable record counts; a broken one is skipped', () => {
  const a = { body: bless.record({ tab: 'input', act: 'send-back', body: BODY, text: 'first' }), author_association: 'OWNER', user: { login: 'p' } };
  const b = { body: bless.record({ tab: 'input', act: 'bless', body: BODY }), author_association: 'OWNER', user: { login: 'q' } };
  const broken = { author_association: 'OWNER', body: '<!-- se:answer {nope} --' + '>' };
  const n = answers.newest([a, b, broken, { body: 'a plain comment' }]);
  assert.deepStrictEqual([n.act, n.c.user.login], ['bless', 'q']);
});

test('R4.b, R5.g: text in curly braces reaches GitHub as it is, in a hand-in, a claim and an answer', async () => {
  const braces = '${process.env.HOME}, {repo.owner}/{repo.name} and {user.name}';
  const gh = fake({ 'GET issues/7': issue(7, [L('design')], { body: 'old' }) });
  const design = require('../src/template/versions.js').stamp('old', BODY.replace('learn/notes, log/write', () => braces), { date: '2026-12-21', event: 'Design', by: 'person', what: 'x' });
  await run(gh, 7, 'push', { body: design, role: 'agent' });
  assert.strictEqual(gh.writes()[0].body.body, design);
  // The claim of a build commits the blessed text.
  const rec = { body: bless.record({ tab: 'input', act: 'bless', body: design }), author_association: 'OWNER', user: { login: 'p' } };
  const claim = fake({ 'GET issues/7': issue(7, [L('input-blessed')], { body: design }), 'GET issues/7/comments?per_page=100&page=1': [rec],
    'GET git/ref/heads/work/ER1.4': () => { throw Object.assign(new Error('none'), { status: 404 }); }, 'GET git/ref/heads/main': { object: { sha: 'base' } },
    'GET git/commits/base': { tree: { sha: 'tree' } }, 'POST git/commits': { sha: 'first' } });
  await run(claim, 7, 'pull', { role: 'agent' });
  const [commit, ref] = claim.writes();
  assert.ok(commit.body.message.includes(braces), commit.body.message);
  assert.deepStrictEqual([commit.body.tree, commit.body.parents, ref.body], ['tree', ['base'], { ref: 'refs/heads/work/ER1.4', sha: 'first' }]);
  const wait = fake({ 'GET issues/7': issue(7, [L('wait-input')], { body: design }) });
  await run(wait, 7, 'bless', { role: 'person', text: braces });
  assert.ok(wait.writes()[0].body.body.includes(braces));
});

test('R4.a, R5.aa: the evidence of a second look holds no private data either', async () => {
  const https = require('../src/node/https.js');
  const [real, env, asked] = [https.fetch, { ...process.env }, []];
  https.fetch = async (url, init) => { asked.push(init.method); const x = /comments/.test(url) ? [] : issue(7, [L('wait-input')]); return { status: 200, ok: true, headers: { get: () => null }, text: async () => JSON.stringify(x) }; };
  Object.assign(process.env, { GH_TOKEN: 'x', FLOW_PROJECT: require('./tmp.js').tmp() });
  try {
    await assert.rejects(require('../src/commands/look.js').run(['7', '--found', 'fix', '--evidence', `The page shows ${MAIL} to each reader.`, '--repo', 'o/r']), /line 1 holds an email address.*remedy: /);
    await assert.rejects(require('../src/commands/look.js').run(['7', '--found', 'seen', '--evidence', 'The page shows a new word.', '--repo', 'o/r']), /goes to the person anyway.*expected nothing or fix/);
  } finally { https.fetch = real; process.env = env; }
  assert.ok(!asked.includes('POST'));
});

test('R5.aa: the second look reads the comments too: one may say what the text does not', async () => {
  const https = require('../src/node/https.js');
  const [real, log, env, said] = [https.fetch, console.log, { ...process.env }, []];
  https.fetch = async (url) => { const x = /comments/.test(url) ? [{ id: 1, body: 'There is no server any more.', user: { login: 'person' }, author_association: 'OWNER', created_at: '2026-12-23T10:00:00Z' }] : issue(7, [L('wait-input')]); return { status: 200, ok: true, headers: { get: () => null }, text: async () => JSON.stringify(x) }; };
  Object.assign(process.env, { GH_TOKEN: 'x', FLOW_PROJECT: require('./tmp.js').tmp() });
  console.log = (t) => said.push(t);
  try { for (const how of [[], ['--json']]) await require('../src/commands/look.js').run(['7', '--repo', 'o/r', ...how]); } finally { https.fetch = real; process.env = env; console.log = log; }
  assert.match(said[0], /There is no server any more\./);
  assert.match(JSON.stringify(JSON.parse(said[1]).comments), /There is no server any more\./);
});

// ---------- the gate (SE's tools/card_gate.py) ----------

const event = (action, labels, over = {}, extra = {}) => Object.assign({ action, issue: issue(7, labels, over) }, extra);
// GitHub as the gate finds it: the issue of the event as it is by now, and the gate's own comment.
const nowIs = (e, over = {}, notes = []) => fake({ 'GET issues/7': { ...e.issue, ...over }, 'GET issues/7/comments?per_page=100&page=1': notes });
const judge = async (e, over, notes) => { const gh = nowIs(e, over, notes); await act.gate(e, gh); return gh.writes(); };
const BOT = { user: { login: 'github-actions[bot]' }, author_association: 'NONE' };

test('R2.a: the gate lets a good body pass and writes nothing', async () => {
  assert.deepStrictEqual(await judge(event('edited', [L('design')])), []);
});

test('R2.a: the gate undoes a failing edit where the body before it passed', async () => {
  gapsFor = (c) => (c.body.includes('BROKEN') ? ['row O1 has no Met'] : []);
  const [revert, note] = await judge(event('edited', [L('wait-input')], { body: BODY + 'BROKEN' }, { changes: { body: { from: BODY } } }));
  assert.deepStrictEqual(revert, { method: 'PATCH', path: 'issues/7', body: { body: BODY } });
  assert.match(note.body.body, /^Template check: [\s\S]*The edit is undone[\s\S]*- row O1 has no Met[\s\S]*node flow.html new/);
});

test('R4.a: the gate brings no private data back that the edit took out', async () => {
  gapsFor = (c) => (c.body.includes('BROKEN') ? ['row O1 has no Met'] : []);
  const writes = await judge(event('edited', [L('wait-input')], { body: BODY + 'BROKEN' }, { changes: { body: { from: `${BODY}\nAsk ${MAIL}.` } } }));
  assert.deepStrictEqual(writes.map((w) => w.method), ['POST']);
  assert.match(writes[0].body.body, /The edit stays: the body before it holds private data/);
});

test('R2.a: the gate closes a failing new card as not planned', async () => {
  gapsFor = () => ['row O1 has no Met'];
  const closed = { state: 'closed', state_reason: 'not_planned' };
  assert.deepStrictEqual((await judge(event('opened', [L('backlog')])))[0].body, closed);
  // The card label makes an issue a card: that card is new too.
  assert.deepStrictEqual((await judge(event('labeled', [L('backlog')], {}, { label: { name: 'se:package' } })))[0].body, closed);
});

test('R2.a: the gate closes no card that was there: a claim, a bless or a step to the backlog of a card that fails gets the comment only', async () => {
  gapsFor = () => ['row O1 has no Met'];
  for (const state of ['design', 'input-blessed', 'backlog']) {
    const writes = await judge(event('labeled', [L(state)], {}, { label: { name: L(state) } }));
    assert.deepStrictEqual(writes.map((c) => c.method), ['POST'], state);
  }
});

test('R2.a: the gate judges the text the card has now: an event that waited undoes no newer text and closes no card that is right by now', async () => {
  gapsFor = (c) => (c.body.includes('BROKEN') ? ['row O1 has no Met'] : []);
  const bad = { body: BODY + 'BROKEN' };
  const mended = { body: BODY + 'mended' };
  assert.deepStrictEqual(await judge(event('edited', [L('wait-input')], bad, { changes: { body: { from: BODY } } }), mended), []);
  assert.deepStrictEqual(await judge(event('opened', [L('backlog')], bad), mended), []);
  assert.deepStrictEqual(await judge(event('opened', [L('backlog')], bad), { state: 'closed' }), []);
});

test('R2.a: a body that failed before the edit too stays, with one comment; a fixed one gets the comment it passes', async () => {
  gapsFor = () => ['row O1 has no Met'];
  assert.deepStrictEqual((await judge(event('edited', [L('design')], {}, { changes: { body: { from: 'old' } } }))).map((c) => c.method), ['POST']);
  gapsFor = () => [];
  const said = { id: 55, body: 'Template check: the body breaks its template.', ...BOT };
  const stranger = { id: 56, body: 'Template check: mine.', user: { login: 'mallory' }, author_association: 'NONE' };
  assert.deepStrictEqual(await judge(event('edited', [L('design')]), {}, [said, stranger]), [{ method: 'PATCH', path: 'issues/comments/55', body: { body: 'Template check: the body passes.' } }]);
});

test('R2.a: the gate judges only open cards, never pull requests or plain issues', async () => {
  gapsFor = () => ['x'];
  const gh = fake();
  await act.gate(event('edited', [L('design')], { state: 'closed' }), gh);
  await act.gate(event('edited', [L('design')], { pull_request: {} }), gh);
  await act.gate(event('opened', [], { body: 'A plain issue.', labels: [] }), gh);
  assert.deepStrictEqual(gh.calls, []);
});

test('R8.b: a flag the command does not know is refused with the flags it knows', () => {
  assert.throws(() => act.parse(['7', '--force'], { as: 'role' }), /unknown flag --force; expected one of --as; remedy:/);
  assert.deepStrictEqual(act.parse(['7', '--as=agent', '--off'], { as: 'role', off: true }), { _: ['7'], as: 'agent', off: true });
  assert.throws(() => act.numberOf('x7'), /no card number.*remedy:/);
});

test('R4.b: a session\'s build is handed in only with its commits on GitHub, or with the word that nothing had to change', async () => {
  const [old, sha] = ['a', 'b'].map((x) => x.repeat(40));
  const world = (files, notes = []) => fake({
    'GET issues/7': issue(7, [L('build')]), 'GET issues/7/comments?per_page=100&page=1': notes, 'GET branches/work/ER1.4': { commit: { sha } },
    'GET compare/main...work%2FER1.4': { files }, 'GET pulls?state=open&head=o:work%2FER1.4': [], 'POST pulls': { number: 31 },
  });
  const push = (gh, built) => run(gh, 7, 'push', { body: BODY, role: 'agent', built: { nothing: false, local: () => sha, ...built } });
  const refused = async (gh, built, why) => { await assert.rejects(push(gh, built), why); assert.deepStrictEqual(gh.writes(), []); };
  await refused(world([]), {}, /work\/ER1\.4 on GitHub holds no work of this build.*remedy: git push origin HEAD:work\/ER1\.4/s);
  await refused(world([{ filename: 'se/internal/log/a.go' }]), { local: () => old }, /your checkout has work\/ER1\.4 at aaaaaaa, and GitHub has it at bbbbbbb; expected the same commit in both; remedy: git push origin HEAD/s);
  // A rework: the commits of the hand-in before are there, and nothing new.
  const before = [{ id: 1, body: `Handed in (wait-output).${require('../src/merge.js').headMark(sha)}`, author_association: 'OWNER', user: { login: 'person' } }];
  await refused(world([{ filename: 'se/internal/log/a.go' }], before), {}, /holds no work of this build/);
  await push(world([{ filename: 'se/internal/log/a.go' }]), {});
  await push(world([{ filename: 'se/internal/log/a.go' }]), { local: () => '' });
  const none = world([]);
  await push(none, { nothing: true });
  assert.match(none.writes().pop().body.body, /nothing had to change: this hand-in brings no commit/);
  await refused(world([]), { nothing: true, local: () => old }, /git push origin/);
});

// A card whose Design brings a test, and a build of it that did more than that.
const TESTED = handedIn.replace('Bottom line: 14 errors', `### Tests\n\n${'```'}go se/internal/log/id_test.go\npackage log\n${'```'}\n\nBottom line: 14 errors`).replace('| D2 | Does it change a contract? | no | | No |', '| D2 | Does it change a contract? | yes | | `vc/log` gets an ID |');
// The row that each update of a text brings.
const V = '\n## Versions\n\n| Version | Date | Event | By | What changed |\n|---|---|---|---|---|\n| v1 | 2026-12-22 | Build | | It is built. |\n';
const b64 = (t) => ({ encoding: 'base64', content: Buffer.from(t).toString('base64').replace(/(.{8})/g, '$1\n') });
const builtWorld = (over = {}) => fake({
  'GET issues/7': issue(7, [L('build')], { body: TESTED, repository_url: 'https://api.github.com/repos/o/r' }), 'GET branches/work/ER1.4': { commit: { sha: 'c'.repeat(40) } },
  'GET compare/main...work%2FER1.4': { merge_base_commit: { sha: 'ba5e' }, files: [{ filename: 'se/internal/log/id.go', additions: 9, deletions: 2 }, { filename: 'cue/msg {a.b}.cue', additions: 1, deletions: 1 }] },
  'GET contents/se/internal/log/id_test.go?ref=work%2FER1.4': b64('package log\n'),
  'GET contents/cue/msg%20%7Ba.b%7D.cue?ref=ba5e': b64('"vc/log": 1\n"vc/read": "\u00e9"\n'), 'GET contents/cue/msg%20%7Ba.b%7D.cue?ref=work%2FER1.4': b64('"vc/log": 2\n"vc/read": "\u00e9"\n'),
  'GET pulls?state=open&head=o:work%2FER1.4': [], 'POST pulls': { number: 31 }, ...over,
});
const CONTRACTS = ['cue/msg {a.b}.cue', 'cue/other.cue'];
const MORE = TESTED.replace(/(\| DV1 \|.*\n)/, '$1| DV2 | `cue/msg {a.b}.cue`: the ID of a log entry. | The Design forgot the file in where. |\n');

test('R4.f: a refused build says all that is wrong at once, and writes no text, no label and no pull request; a build that keeps to its design brings the list of its changes', async () => {
  const bad = builtWorld({ 'GET contents/se/internal/log/id_test.go?ref=work%2FER1.4': undefined, 'GET contents/cue/msg%20%7Ba.b%7D.cue?ref=work%2FER1.4': b64('"vc/log": 2\n') });
  await assert.rejects(run(bad, 7, 'push', { body: TESTED, role: 'runner', contracts: CONTRACTS, tests: true, red: [] }), (e) => {
    for (const re of [/the build has 4 gap\(s\) for wait-output/, /`cue\/msg \{a\.b\}\.cue` changed, and `where`/, /`se\/internal\/log\/id_test\.go` of the Design is not in the branch/, /contract .* changed in `vc\/read`,/, /no test of the Design fails/]) assert.match(e.message, re);
    return true;
  });
  assert.deepStrictEqual(bad.writes().map((c) => `${c.method} ${c.path}`), ['POST issues/7/comments'], 'its points stay on the card (R4.d)');
  assert.match(bad.writes()[0].body.body, /^The check refused a hand-in/);
  const good = builtWorld();
  await run(good, 7, 'push', { body: MORE + V, role: 'runner', contracts: CONTRACTS, tests: true, red: [{ test: 'TestID', file: 'se/internal/log/id_test.go', class: 'check', line: '' }] });
  assert.ok(!good.calls.some((c) => /other\.cue/.test(c.path)), 'a contract that did not change is not read');
  const text = good.writes().find((c) => c.method === 'PATCH').body.body;
  assert.ok(text.includes('## Implementation\n\n### Changes\n\n- `cue/msg {a.b}.cue` +1 -1\n- `se/internal/log/id.go` +9 -2\n\n| ID |'), text);
  assert.strictEqual(bless.blessedPart(text, 'input'), bless.blessedPart(TESTED, 'input'), 'the bless of the design stands');
});

test('R4.f, R4.h, R5.af: an output that the tool sent back for its merge asks for no word about what the person saw with their yes: its files outside `where`, and a time in its report', async () => {
  const TIMED = MORE.replace(/^(\| F1 \|[^\n]*?)\|[^|\n]*\|$/m, '$1| About 40 minutes, most of it tests. |').replace(/\| DV2 \|.*\n/, '');
  assert.match(TIMED, /About 40 minutes/);
  const sha = 'd'.repeat(40);
  const OWNER = { author_association: 'OWNER', user: { login: 'person' } };
  const note = (id, body, who = OWNER) => ({ ...who, id, created_at: `2026-12-22T0${id}:00:00Z`, body });
  const yes = note(2, bless.record({ tab: 'output', act: 'bless', body: TIMED }));
  const notes = [note(1, `Handed in (wait-output).\n\n<!-- flow:head {"sha":"${sha}"} --` + '>'), yes];
  const back = acts.steps({ ...acts.cardOf(issue(7, ['se:output-blessed'], { body: TIMED })), comments: notes }, 'merge fails', { text: 'It conflicts.', conflict: true }).steps[0].body.body;
  const world = (files, more = {}) => builtWorld({
    'GET issues/7': issue(7, [L('build')], { body: TIMED, repository_url: 'https://api.github.com/repos/o/r' }),
    'GET issues/7/comments?per_page=100&page=1': [...notes, note(3, back, { author_association: 'NONE', user: { login: 'github-actions[bot]' } })],
    'GET compare/main...work%2FER1.4': { merge_base_commit: { sha: 'ba5e' }, files },
    [`GET compare/main...${sha}`]: { files: [{ filename: 'docs/far.md' }] }, ...more,
  });
  const at = (filename) => ({ filename, additions: 1, deletions: 0 });
  const go = (w) => run(w, 7, 'push', { body: TIMED + V, role: 'runner' });
  await go(world([at('se/internal/log/id.go'), at('docs/far.md')]));
  await assert.rejects(go(world([at('docs/far.md'), at('docs/new.md')])), (e) => /has 1 gap\(s\)/.test(e.message) && /`docs\/new\.md` changed, and `where`/.test(e.message));
});

test('R4.f: a build may change the file to which one of its `where` was moved since the card was made', async () => {
  const [old] = /^where: \[([^,\]]+)/m.exec(TESTED).slice(1), now = 'se/internal/other/moved.go';
  const since = `GET commits?sha=main&path=${encodeURIComponent(old.replace(/\/$/, ''))}&since=2026-12-20T10%3A00%3A00Z&per_page=1`;
  const world = (files) => builtWorld({
    'GET compare/main...work%2FER1.4': { merge_base_commit: { sha: 'ba5e' }, files: [{ filename: now, additions: 1, deletions: 1 }] },
    [since]: [{ sha: 'm0ve' }], 'GET commits/m0ve?page=1': { files },
  });
  const push = (gh) => run(gh, 7, 'push', { body: TESTED + V, role: 'runner', tests: true, red: [{ test: 'TestID', file: 'se/internal/log/id_test.go', class: 'check', line: '' }] });
  assert.strictEqual((await push(world([{ status: 'renamed', filename: now, previous_filename: old.replace(/\/$/, '') }]))).to, 'wait-output');
  await assert.rejects(push(world([{ status: 'renamed', filename: 'se/internal/other/else.go', previous_filename: old.replace(/\/$/, '') }])), /`se\/internal\/other\/moved\.go` changed, and `where` does not name it/);
});

test('R4.e: a design is handed in only with its tests, where the project asks for them; one that waits already is asked nothing', async () => {
  const world = (state = 'design') => fake({ 'GET issues/7': issue(7, [L(state)]) });
  const push = (gh, body, more) => run(gh, 7, 'push', { body, role: 'agent', ...more });
  const seen = [];
  const prove = (rows) => async (card) => { seen.push(card.number); return rows; };
  const row = { test: 'TestID', file: 'se/internal/log/id_test.go', class: 'pass', line: '' };
  const none = world();
  await assert.rejects(push(none, BODY, { tests: true }), /the Design brings no test/);
  const green = world();
  await assert.rejects(push(green, TESTED + V, { tests: true, prove: prove([row]) }), /the test "TestID" in `se\/internal\/log\/id_test\.go` passes before anything is built/);
  for (const gh of [none, green]) assert.ok(gh.writes().every((c) => /comments$/.test(c.path)));
  assert.strictEqual((await push(world(), TESTED + V, { tests: true, prove: prove([{ ...row, class: 'check' }]) })).to, 'wait-input');
  assert.strictEqual((await push(world(), BODY, {})).to, 'wait-input', 'the setting is off');
  assert.deepStrictEqual(seen, [7, 7]);
  assert.strictEqual((await run(world('wait-input'), 7, 'bless', person)).to, 'input-blessed');
});

test('R4.b: a claim in a project whose runner_base is no branch says so, and writes nothing', async () => {
  const gh = fake({ 'GET issues/7': issue(7, [L('input-blessed')]), 'GET issues/7/comments?per_page=100&page=1': [{ id: 1, body: bless.record({ tab: 'input', act: 'bless', body: BODY }), author_association: 'OWNER', user: { login: 'person' } }] });
  await assert.rejects(run(gh, 7, 'pull', { role: 'agent', base: 'main' }), /the repository has no branch main; expected the integration branch that the setting runner_base names; remedy: .*runner_base/);
  assert.deepStrictEqual(gh.writes(), []);
});
