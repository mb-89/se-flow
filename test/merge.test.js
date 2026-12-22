// The merge without an integrator (SPEC R5.c, R5.k): who a merge needs, which commit was blessed, and the acts of the tool.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const merge = require('../src/merge.js');
const engine = require('../src/engine.js');
const acts = require('../src/acts.js');
const answers = require('../src/answers.js');
const bless = require('../src/template/bless.js');
const card = require('../src/card.js');
const plan = require('../src/plan.js');
const { WORDS } = require('../src/api.js');
const { body: BODY, issue, fake } = require('./fixtures/acts/github.js');

const OWNER = { author_association: 'OWNER', user: { login: 'person' } };
const BOT = { author_association: 'NONE', user: { login: 'github-actions[bot]' } };
const at = (n) => ({ id: n, created_at: `2026-12-22T0${n}:00:00Z` });
const TRIVIAL = BODY.replace(/^implementation_trivial: .*$/m, 'implementation_trivial: true');
const yes = (tab, body, n, more) => ({ ...OWNER, ...at(n), body: bless.record({ tab, act: 'bless', body, ...more }) });
const c = (state, body, comments, labels = []) => card.fromIssue(issue(7, [state, ...labels], { body }), { comments });
const PLAIN = TRIVIAL.replace(/^\| (DV|OP|CH)\d+ .*\n/gm, '').replace('| partly | | Met:', '| yes | | Met:').replace('| ! | In SE:', '| | In SE:');

test('R5.k: an output needs no person where the person blessed its design as trivial and it went to plan', () => {
  assert.strictEqual(merge.needsPerson(c('se:wait-output', PLAIN, [yes('input', PLAIN, 1)])), '');
  const no = {
    'is not marked implementation_trivial': c('se:wait-output', PLAIN.replace('implementation_trivial: true', 'implementation_trivial: false'), [yes('input', PLAIN.replace('implementation_trivial: true', 'implementation_trivial: false'), 1)]),
    'no bless of the person': c('se:wait-output', PLAIN, []),
    'its design has changed since': c('se:wait-output', PLAIN, [yes('input', PLAIN.replace('implementation_trivial: true', 'implementation_trivial: false'), 1)]),
    'with-person': c('se:wait-output', PLAIN, [yes('input', PLAIN, 1)], ['se:with-person']),
    'sent it back': c('se:wait-output', PLAIN, [yes('input', PLAIN, 1), { ...OWNER, ...at(2), body: bless.record({ tab: 'output', act: 'send-back', body: PLAIN, text: 'x' }) }]),
  };
  for (const [why, x] of Object.entries(no)) assert.match(merge.needsPerson(x), new RegExp(why), why);
  // A bless of an account outside, and one the integrator wrote, are no word of the person.
  assert.match(merge.needsPerson(c('se:wait-output', PLAIN, [{ ...yes('input', PLAIN, 1), author_association: 'NONE' }])), /no bless/);
  assert.match(merge.needsPerson(c('se:wait-output', PLAIN, [{ ...OWNER, ...at(1), body: 'Blessed by the integrator: fine' }])), /no bless/);
  // An output that did not go to plan: a deviation, a choice, a line that is not green, or loose words under a list.
  const off = PLAIN.replace(/(### Deviations\n+)([\s\S]*?)(?=\n### )/, '$1| ID | Deviation | Why |\n|---|---|---|\n| DV1 | Another name | the old one was taken |\n');
  assert.notStrictEqual(off, PLAIN);
  assert.match(merge.needsPerson(c('se:wait-output', off, [yes('input', off, 1)])), /DV1/);
});

const SHA = 'a'.repeat(40);
const head = (sha, n) => ({ ...BOT, ...at(n), body: `Handed in (wait-output).${merge.headMark(sha)}` });
test('R5.k: the blessed commit is the one the newest hand-in before the bless names', () => {
  const ok = [head('b'.repeat(40), 1), head(SHA, 2), yes('output', BODY, 3)];
  assert.strictEqual(merge.blessedHead(ok), SHA);
  assert.strictEqual(merge.blessedHead([...ok, head('c'.repeat(40), 4)]), SHA, 'a later hand-in is not what the person blessed');
  assert.strictEqual(merge.blessedHead([yes('output', BODY, 3)]), '');
  // The runner's report before this version names the branch and seven letters; the words of the agent do not count.
  const old = { ...BOT, ...at(2), body: `${WORDS.handedIn} (build).\n\nBranch \`x\` at \`1111111\`.\n\nBranch \`work/ER1.4\` at \`2222222\`. Cost: $1.00 of API credits` };
  assert.strictEqual(merge.blessedHead([old, yes('output', BODY, 3)]), '2222222');
  const words = { ...old, body: `${WORDS.handedIn} (build).\n\nBranch \`x\` at \`1111111\`.\n\nNothing needed changing. Branch \`work/ER1.4\`.` };
  assert.strictEqual(merge.blessedHead([head(SHA, 1), words, yes('output', BODY, 3)]), SHA, 'the mark of the hand-in goes before any words');
  assert.strictEqual(merge.blessedHead([{ ...head(SHA, 1), author_association: 'NONE', user: { login: 'mallory' } }, yes('output', BODY, 3)]), '');
});

test('R5.k, R4.b: a hand-in of a build names the commit of its branch', async () => {
  const notes = [{ ...BOT, ...at(1), body: 'Claimed by the runner (build).' }];
  const b = issue(7, ['se:build']);
  const { request, writes, repo } = fake({ 'GET branches/work/ER1.4': { name: 'work/ER1.4', commit: { sha: SHA } }, 'GET pulls?state=open&head=o:work%2FER1.4': [{ number: 3 }] });
  const s = acts.steps(card.fromIssue(b), 'push', { role: 'runner', body: b.body, comments: notes });
  await acts.perform(s.steps, request, { repo });
  assert.ok(writes().pop().body.body.includes(merge.headMark(SHA)));
});

test('R5.k: the tool passes, sends back and hands over only by the moves of flow.json, and its record is no word of the person', async () => {
  const passed = acts.steps(c('se:wait-output', PLAIN, []), 'pass', { text: 'It is trivial.' });
  assert.strictEqual(passed.to, 'done');
  const rec = { ...BOT, ...at(4), body: passed.steps[0].body.body };
  assert.match(rec.body, /\*\*Passed by the tool\*\*/);
  assert.strictEqual(answers.newest([rec]).by, 'tool');
  assert.strictEqual(bless.standsFor(PLAIN, answers.newest([rec])), true);

  const back = acts.steps(c('se:output-blessed', BODY, [], ['se:accepted']), 'merge fails', { text: 'It conflicts.' });
  assert.deepStrictEqual([back.to, back.steps.slice(1).map((s) => `${s.method} ${s.path}`)], ['sent-back', ['POST issues/7/labels', 'DELETE issues/7/labels/se%3Aoutput-blessed', 'DELETE issues/7/labels/se%3Aaccepted']]);
  const again = c('se:sent-back', BODY, [yes('output', BODY, 1), { ...BOT, ...at(2), body: back.steps[0].body.body }]);
  assert.strictEqual(engine.reworkPhase(again), 'build');
  assert.deepStrictEqual(again.sentBack, { input: 0, output: 0 }, 'only what the person sent back counts for sent_back_limit');

  const waits = acts.steps(c('se:output-blessed', BODY, []), 'merge waits', { text: 'Say which way.', head: SHA });
  assert.strictEqual(waits.to, 'wait-output');
  const note = { ...BOT, ...at(3), body: waits.steps[0].body.body };
  assert.strictEqual(merge.waitsFor([note]), 'Say which way.');
  assert.strictEqual(merge.waitsFor([note, yes('output', BODY, 4)]), '', 'the person has answered');
  assert.strictEqual(merge.blessedHead([note, yes('output', BODY, 4)]), SHA, 'the next bless is for the commit the note names');

  const done = acts.steps(c('se:output-blessed', BODY, []), 'merge', { text: 'Merged.' });
  assert.deepStrictEqual(done.steps.pop(), { method: 'PATCH', path: 'issues/7', body: { state: 'closed', state_reason: 'completed' } });
  assert.throws(() => acts.steps(c('se:wait-output', BODY, []), 'merge', { text: 'x' }), /no move "merge"/);
});

test('R5.k: two reworks of the tool, then the person; a word of the person starts the count again', () => {
  const back = (n) => ({ ...BOT, ...at(n), body: bless.record({ tab: 'output', act: 'send-back', by: 'tool', body: BODY, text: 'red' }) });
  assert.strictEqual(merge.tries([back(1), yes('output', BODY, 2), back(3)]), 2);
  assert.strictEqual(merge.tries([back(1), back(2), { ...OWNER, ...at(3), body: 'Try once more.' }, back(4)]), 1);
  assert.strictEqual(merge.tries([back(1), back(2), yes('output', BODY, 3, { act: 'bless-with-changes', text: 'Shorter.' }), back(4)]), 1, 'changes the person asks for are a word of theirs');
  const g = engine.guards['a rework is left'];
  assert.strictEqual(g(c('se:output-blessed', BODY, [back(1)])), null);
  assert.match(g(c('se:output-blessed', BODY, [back(1), back(2)])), /2/);
});

test('R3.b, R5.k: a blessed output that is not merged frees no build; a design may go ahead of it', () => {
  const mk = (n, label, blockedBy) => card.fromIssue({ ...issue(n, [label]), body: BODY }, { repo: 'o/r', blockedBy });
  const p = plan.build([mk(1, 'se:output-blessed'), mk(2, 'se:input-blessed', [1]), mk(3, '', [1])], { repo: 'o/r' });
  assert.deepStrictEqual([p.openDeps(2), p.depth(3)], [['o/r#1'], 0]);
  assert.strictEqual(p.done(1), false);
});
