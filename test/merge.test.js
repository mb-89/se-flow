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

const LOOK = 'README.md docs/ **/help.go !**/*_test.go !**/testdata/**';
const diff = (file, text = '+x := 1') => ({ file, text, whole: text });
const inside = [diff('se/count.go', '-x := 1\n+x := 2 // counts from two'), diff('se/count_test.go', '+t.Fatal("this text is for nobody but us")')];
test('R5.k: an output is accepted by one rule: its design has the yes, it went to plan, and nothing a person sees has changed', () => {
  for (const b of [PLAIN, PLAIN.replace('implementation_trivial: true', 'implementation_trivial: false')]) {
    assert.strictEqual(merge.needsPerson(c('se:wait-output', b, [yes('input', b, 1)]), { files: inside, visible: LOOK }), '', 'the old flag says nothing any more');
  }
  const ok = [yes('input', PLAIN, 1)];
  const why = (x, o = {}) => merge.needsPerson(x, { files: inside, visible: LOOK, ...o });
  assert.match(why(c('se:wait-output', PLAIN, [])), /no bless of the person/);
  assert.match(why(c('se:wait-output', PLAIN, [yes('input', `${PLAIN}x`.replace('One table', 'Two tables'), 1)])), /design has changed since/);
  assert.match(why(c('se:wait-output', PLAIN, ok, ['se:with-person'])), /with-person/);
  assert.match(why(c('se:wait-output', PLAIN, [...ok, { ...OWNER, ...at(2), body: bless.record({ tab: 'output', act: 'send-back', body: PLAIN, text: 'x' }) }])), /sent it back/);
  assert.match(why(c('se:wait-output', PLAIN, [{ ...yes('input', PLAIN, 1), author_association: 'NONE' }])), /no bless/);
  assert.match(why(c('se:wait-output', PLAIN, [{ ...OWNER, ...at(1), body: 'Blessed by the integrator: fine' }])), /no bless/);
  const off = PLAIN.replace(/(### Deviations\n+)([\s\S]*?)(?=\n### )/, '$1| ID | Deviation | Why |\n|---|---|---|\n| DV1 | Another name | the old one was taken |\n');
  assert.match(why(c('se:wait-output', off, [yes('input', off, 1)])), /DV1/);
  const x = c('se:wait-output', PLAIN, ok);
  assert.match(why(x, { visible: '' }), /setting visible/, 'a project that names nothing leaves all to the person');
  assert.match(why(x, { files: null }), /what it changes/);
  assert.match(why(x, { files: [] }), /changes nothing/);
});

test('R5.k: what a person sees: a path the project names, a text in the code, and in doubt', () => {
  const seen = (...files) => merge.visible(files, LOOK);
  assert.deepStrictEqual(seen(...inside), []);
  assert.match(seen(diff('README.md'))[0], /README\.md/);
  assert.match(seen(diff('docs/a/b.go'))[0], /docs\/a\/b\.go/);
  assert.match(seen(diff('se/cmd/help.go'))[0], /help\.go/);
  assert.match(seen(diff('se/a.go', '+return fmt.Errorf("the file %s is gone", f)'))[0], /se\/a\.go.*a text/);
  assert.match(seen(diff('se/a.go', "-say('one word more')"))[0], /a text/, 'a text that goes is a change too');
  assert.match(seen({ file: 'se/a.go', text: '+never seen before', whole: 'x := `\nnever seen before\n`' })[0], /over several lines/);
  assert.match(seen(diff('se/limits.yaml', '+max: 3'))[0], /nothing says whether/, 'no code, and no pattern names it');
  assert.deepStrictEqual(seen(diff('se/testdata/x.yaml', '+a: "two words here"')), []);
  assert.deepStrictEqual(seen(diff('se/a.go', '+import "a/b"\n+key := "id"')), [], 'a name is no text');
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
  const passed = acts.steps(c('se:wait-output', PLAIN, []), 'pass', { text: 'Nothing visible changed.' });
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
