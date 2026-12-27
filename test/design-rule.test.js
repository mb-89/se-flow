// The rule by which a design starts without the bless of the person (SPEC R5.aa), each part of it by itself, and the count of the retro (R5.ab).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const rule = require('../src/design-rule.js');
const merge = require('../src/merge.js');
const card = require('../src/card.js');
const bless = require('../src/template/bless.js');
const acts = require('../src/acts.js');
const answers = require('../src/answers.js');
const act = require('../src/node/act.js');
const { count } = require('../src/node/retro.js');
const { unserved } = require('../src/node/serves.js');
const { body: BODY, issue, fake } = require('./fixtures/acts/github.js');
const { tmp } = require('./tmp.js');

const CLOSE = '--' + '>';
const at = (n) => ({ id: n, created_at: `2026-12-22T0${n}:00:00Z`, author_association: 'OWNER', user: { login: 'person' } });
// A design that asks nothing, serves Q5, and says that nobody notices it.
const GOOD = BODY.slice(0, BODY.indexOf('## Implementation')).replace(/^\| OP1 .*\n/m, '').replace('refs:', 'noticed: nothing\nrefs:');
const claim = { ...at(1), body: `Claimed by it (design).\n\n<!-- flow:claim {"owner":"session:author"} ${CLOSE}` };
const handed = { ...at(2), body: 'Handed in (wait-input).' };
const look = (body, o = {}) => ({ ...at(3), body: rule.lookRecord({ by: 'session:second', body, found: 'nothing', evidence: 'I read the table of IDs and the door: only the log module changes.', ...o }) });
const mk = (body = GOOD, comments = [claim, handed, look(body)], labels = []) => card.fromIssue(issue(7, ['se:wait-input', ...labels], { body }), { repo: 'o/r', comments });
const CTX = { visible: 'README.md docs/ se/page/', byRule: 'on', unserved: (l) => (l.includes('Q5') ? '' : 'no such requirement'), group: '', hasCode: () => false };
const says = (c, o = {}) => { const j = rule.judge(c, { ...CTX, ...o }); return `${j.to}: ${j.why}`; };
const front = (key, value) => (new RegExp(`^${key}: `, 'm').test(GOOD) ? GOOD.replace(new RegExp(`^${key}: .*$`, 'm'), `${key}: ${value}`) : GOOD.replace('refs:', `${key}: ${value}\nrefs:`));

test('R5.aa, R5.af: a question that a worker asked with the token of the person stops the rule, until they answer', () => {
  const q = acts.steps(card.fromIssue(issue(7, ['se:build'], { body: GOOD }), { comments: [] }), 'ask', { role: 'agent', text: 'May the old branch go? I propose: yes.' }).steps.find((s) => /comments$/.test(s.path)).body.body;
  assert.strictEqual(says(mk(GOOD, [claim, handed, look(GOOD), { ...at(4), body: q }])), 'wait: the tool asked the person about it');
});

test('R5.aa: a design that nobody would notice, that asks nothing and serves something starts by the rule', () => {
  assert.strictEqual(says(mk()), 'pass: ');
  assert.strictEqual(rule.judge(mk(), CTX).by.by, 'session:second');
});

for (const [name, c, o, why] of [
  ['its checks are green', mk(GOOD.replace('| D1 | Are all interfaces named? | yes |', '| D1 | Are all interfaces named? | partly |').replace('| | learn/notes, log/write |', '| | Met: learn/notes. Missing: log/write. |')), {}, /^wait: (its form is broken|D1 is not green)/],
  ['it serves something', mk(front('serves', '[Q9]')), {}, /^wait: no such requirement/],
  ['somebody can say what exists', mk(), { unserved: undefined }, /^wait: nobody can say/],
  ['no open point asks the person', mk(BODY.slice(0, BODY.indexOf('## Implementation')).replace(/^(\| OP1 .*\|)[^|\n]*\|$/m, '$1  |').replace('refs:', 'noticed: nothing\nrefs:')), {}, /^wait: OP1 asks the person/],
  ['it says what a person would notice', mk(GOOD.replace('noticed: nothing\n', '')), {}, /^wait: it does not say/],
  ['and says nothing', mk(front('noticed', 'the button reads Send')), {}, /^wait: it does not say/],
  ['a second agent looked', mk(GOOD, [claim, handed]), {}, /^look: no second agent/],
  ['at this text', mk(GOOD, [claim, handed, look(`${GOOD}\nold`.replace('Outcome: a person', 'Outcome: somebody'))]), {}, /^look: no second agent/],
  ['it was another one than the author', mk(GOOD, [claim, handed, look(GOOD, { by: 'session:author' })]), {}, /^wait: nothing says that the second look came from another/],
  ['the author is known', mk(GOOD, [handed, look(GOOD)]), {}, /^wait: nothing says that the second look/],
  ['and it found nothing', mk(GOOD, [claim, handed, look(GOOD, { found: 'seen', evidence: `${'The help lists the IDs, '.repeat(20)}and this is the reason.` })]), {}, /^wait: a second agent found something that you would notice.*and this is the reason\.$/],
  ['and found it right', mk(GOOD, [claim, handed, look(GOOD, { found: 'fix', evidence: 'The name says nothing.' })]), {}, /^fix: /],
  ['it names no document', mk(front('where', '[se/internal/log/, README.md]')), {}, /^wait: a person reads what it changes: README\.md/],
  ['no folder of documents', mk(front('where', '[docs/]')), {}, /^wait: a person reads what it changes: docs\//],
  ['not the tool or a workflow', mk(front('where', '[.github/workflows/a.yml]')), {}, /^wait: a person reads what it changes/],
  ['the project says what is seen', mk(), { visible: '' }, /^wait: .*setting visible/],
  ['the person did not mark it', mk(GOOD, undefined, ['se:with-person']), {}, /^wait: the person marked or parked it/],
  ['nor park it', mk(GOOD, undefined, ['se:parked']), {}, /^wait: the person marked or parked it/],
  ['nor send it back', mk(GOOD, [claim, { ...at(2), body: bless.record({ tab: 'input', act: 'send-back', body: GOOD, text: 'x' }) }, handed, look(GOOD)]), {}, /^wait: the person sent it back before/],
  ['nor its group', mk(), { group: 'the person sent back #8 of its group ER1' }, /^wait: the person sent back #8/],
  ['the setting lets it', mk(), { byRule: 'off' }, /^wait: the setting by_rule is off/],
]) test(`R5.aa: only where ${name}`, () => assert.match(says(c, o), why));

test('R5.aa: a look of the first days, which said only nothing or not, is read as nothing or seen', () => {
  const old = (nothing) => ({ ...at(3), body: `<!-- flow:look ${JSON.stringify({ v: 1, by: 'session:second', part: rule.partOf(GOOD), nothing })} ${CLOSE}\n**A second look**\n\nx` });
  assert.deepStrictEqual([true, false].map((n) => rule.judge(mk(GOOD, [claim, handed, old(n)]), CTX).to), ['pass', 'wait']);
});

test('R5.aa: code in a folder that a person sees may start: its build is judged by what it changes', () => {
  const c = mk(front('where', '[se/page/]'));
  assert.match(says(c), /^wait: a person reads/);
  assert.strictEqual(says(c, { hasCode: (f) => f === 'se/page/' }), 'pass: ');
  assert.strictEqual(says(mk(front('where', '[se/page/a.js]'))), 'pass: ');
});

test('R5.ab: one setting switches the rule off or narrows it by path and group, for designs and builds; the last that fits counts', () => {
  const n = (s, files = ['src/a/b.js'], g = 'ER1') => rule.narrowed(s, files, g);
  assert.deepStrictEqual([n('on'), n(undefined)], ['', '']);
  assert.match(n('off'), /is off/);
  assert.match(n('!src/a/'), /leaves src\/a\/b\.js to the person/);
  assert.strictEqual(n('!src/c/'), '');
  assert.match(n('!src/a/', ['src/']), /leaves src\//, 'a folder that holds what stays theirs');
  assert.match(n('!group:ER1'), /leaves/);
  assert.strictEqual(n('!group:ER2'), '');
  assert.match(n('src/c/'), /leaves/, 'only what it names');
  assert.strictEqual(n('src/ !src/b/'), '');
  const out = card.fromIssue(issue(7, ['se:wait-output'], { body: BODY.replace(/^\| (DV|OP|CH)\d+ .*\n/gm, '').replace('| partly | | Met:', '| yes | | Met:').replace('| ! | In SE:', '| | In SE:') }), { comments: [] });
  const yes = (by) => ({ ...at(4), body: bless.record({ tab: 'input', act: 'bless', by, body: out.body }) });
  const judge = (comments, o) => merge.judge({ ...out, comments }, { files: [{ file: 'a.js', text: '+x', whole: 'x' }], visible: 'README.md', ...o });
  assert.deepStrictEqual([judge([yes('tool')]).to, judge([yes('tool')]).design, judge([yes()]).design], ['accept', 'rule', 'person'], 'a build of such a design is judged as any other');
  assert.match(judge([yes()], { byRule: n('off') }).why, /by_rule is off/);
  assert.match(judge([yes('tool')], { files: [{ file: 'README.md', text: '+x', whole: 'x' }] }).why, /a person may see/);
});

test('R5.aa, R5.a: the yes of the rule is written as the tool\'s, for the text that was judged, and never as the person\'s', async () => {
  const gh = fake({ 'GET issues/7': issue(7, ['se:wait-input'], { body: GOOD }) });
  const run = (o) => act.run(7, 'pass', { role: 'tool', text: 'Started by the rule.', ...o }, { request: gh.request, repo: gh.repo });
  await assert.rejects(run({ bodySha: 'another' }), /has changed since it was judged.*remedy: /);
  assert.strictEqual((await run({})).to, 'input-blessed');
  const [c] = gh.writes();
  const [r] = answers.records([{ ...at(4), body: c.body.body }]);
  assert.deepStrictEqual([r.by, r.tab, r.act, bless.standsFor(GOOD, r)], ['tool', 'input', 'bless', true]);
  assert.match(c.body.body, /\*\*Passed by the tool\*\* \(design input\)/);
  assert.throws(() => acts.steps(acts.cardOf(issue(7, [])), 'pass', {}), /no move "pass"/);
});

test('R5.aa: what a card serves exists in the trace, else in the file of requirements', () => {
  const project = (files) => { const dir = tmp(); fs.mkdirSync(path.join(dir, '.git')); for (const [f, t] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), t); return unserved(dir); };
  const spec = '**R1 One.** It shall:\n- a. do this\n\n**R2 Two.** It shall:\n- a. do that\n- b. and more\n';
  const at0 = project({ 'flow.yaml': 'depth: 2\n', 'SPEC.md': spec });
  assert.deepStrictEqual([at0(['R1']), at0(['R1.a', 'R2.b'])], ['', '']);
  assert.match(at0(['R1.b']), /R1\.b, and SPEC\.md has no such requirement.*remedy: /);
  assert.match(at0(['R3']), /R3/);
  assert.match(project({ 'flow.yaml': 'depth: 2\n' })(['R1']), /nothing says which requirements.*remedy: /);
  assert.strictEqual(project({ 'flow.yaml': 'requirements: r.md\n', 'r.md': spec })(['R1.a']), '');
  const traced = project({ 'flow.yaml': 'trace: t.json\n', 't.json': '{"facets":{"F1.a":"x"}}', 'SPEC.md': spec });
  assert.strictEqual(traced(['F1.a']), '');
  assert.match(traced(['R1.a']), /the trace has no such requirement/);
});

test('R5.ab: the retro counts what went in by the rule, and names what the person changed afterwards with the kind of decision', async () => {
  const note = (n, card_, body, login = 'person') => ({ ...at(n), issue_url: `https://api.github.com/repos/o/r/issues/${card_}`, body, user: { login }, author_association: login === 'person' ? 'OWNER' : 'NONE' });
  const pass = (n, c, tab) => note(n, c, bless.record({ tab, act: 'bless', by: 'tool', body: 'x' }), 'github-actions[bot]');
  const comments = [
    pass(1, 1, 'input'), pass(2, 2, 'input'), pass(3, 1, 'output'), pass(3, 3, 'output'), pass(3, 4, 'output'),
    note(4, 2, bless.record({ tab: 'output', act: 'send-back', body: 'x', lines: { CH2: 'send-back', DV1: 'bless' }, text: 'no' })),
    note(3, 8, bless.record({ tab: 'input', act: 'send-back', by: 'tool', body: 'x', text: 'weak' }), 'github-actions[bot]'),
    note(5, 9, bless.record({ tab: 'input', act: 'send-back', body: 'x', text: 'never went in by the rule' })),
    note(5, 1, bless.record({ tab: 'output', act: 'send-back', by: 'tool', body: 'x', text: 'red' }), 'github-actions[bot]'),
  ];
  const issues = [
    { number: 3, state: 'open', state_reason: 'reopened', title: 'Three', body: '', created_at: at(1).created_at },
    { number: 10, state: 'open', title: 'ER2.1 The name was wrong', body: '---\ncorrects: "#4"\n---\n', created_at: '2026-12-22T09:00:00Z' },
  ];
  const events = [{ event: 'reopened', actor: { login: 'person' }, created_at: '2026-12-22T08:00:00Z' }, { event: 'reopened', actor: { login: 'github-actions[bot]' }, created_at: '2026-12-22T08:30:00Z' }];
  const api = async (m, p) => (/comments\?/.test(p) ? comments : /events/.test(p) ? events : issues);
  const r = await count(api, 'o/r', { now: Date.parse('2026-12-22T12:00:00Z') });
  assert.deepStrictEqual([r.designs, r.builds, r.fixes], [2, 3, 1]);
  assert.deepStrictEqual(r.changed.map((c) => [c.card, c.went, c.how, c.kind]), [
    [2, 'design', 'sent back', 'a choice (CH2)'], [3, 'build', 'reopened', 'the whole build'], [4, 'build', 'corrected by #10', 'ER2.1 The name was wrong'],
  ]);
  comments[5].body = comments[5].body.replace('"act":"send-back"', '"act":"send-back","by":"session"');
  assert.strictEqual((await count(api, 'o/r', { now: Date.parse('2026-12-22T12:00:00Z') })).changed[0].how, 'sent back, entered by a session for you,', 'not a word that they gave themselves');
});

test('R5.ab: the retro counts what the readers of results said, also a yes that stood over a join, names what the person changed, and shows three by chance in full', async () => {
  const note = (n, card_, body, login = 'person') => ({ ...at(n), issue_url: `https://api.github.com/repos/o/r/issues/${card_}`, body, user: { login }, author_association: login === 'person' ? 'OWNER' : 'NONE' });
  const pass = (n, c, more) => note(n, c, bless.record({ tab: 'output', act: 'bless', by: 'tool', body: 'x', text: 'ok', ...more }), 'github-actions[bot]');
  const word = (n, c, found) => note(n, c, answers.marked(rule.lookRecord({ by: 'session:r', body: 'x', head: 'a'.repeat(40), found, evidence: `Read number ${c}.`, changed: `f${c}.md: one line` })));
  const comments = [...[1, 2, 3, 4].map((c) => word(1, c, 'nothing')), word(1, 5, 'seen'), word(1, 6, 'fix'), ...[1, 2, 3].map((c) => pass(2, c, { reader: 'session:r' })), pass(2, 4, { reader: 'session:r', stands: 9 }), pass(2, 7, { stands: 9 }), pass(2, 8),
    note(4, 2, bless.record({ tab: 'output', act: 'send-back', body: 'x', text: 'not so' })), note(4, 7, bless.record({ tab: 'output', act: 'send-back', body: 'x', text: 'not so' }))];
  const r = await count(async (m, p) => (/comments\?/.test(p) ? comments : []), 'o/r', { now: Date.parse('2026-12-22T12:00:00Z'), random: () => 0 });
  assert.deepStrictEqual([r.builds, r.read, r.stood, r.words], [1, 4, 1, { nothing: 4, seen: 1, fix: 1 }]);
  assert.deepStrictEqual(r.changed.map((c) => c.card), [2, 7]);
  assert.deepStrictEqual(r.shown.map((x) => x.card), [1, 2, 3]);
  assert.match(r.shown[0].text, /^\*\*A second agent read the result\*\*[\s\S]*Read number 1\.[\s\S]*f1\.md: one line$/);
});
