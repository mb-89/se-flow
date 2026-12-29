// The merge without an integrator (SPEC R5.c, R5.o): who a merge needs, which commit was blessed, and the acts of the tool.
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
const { body: BODY, body, issue, fake } = require('./fixtures/acts/github.js');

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
const why = (x, o = {}) => { const j = merge.judge(x, { files: inside, visible: LOOK, branch: true, ...o }); return `${j.to}: ${j.why}`; };
const OP = (needs, disp = '') => PLAIN.replace(/(## Implementation[\s\S]*?### Open points\n+)[\s\S]*?(?=\nBottom line)/, `$1| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |\n|---|---|---|---|---|---|---|\n| OP3 | Which name? | two fit | ${needs} | a or b | a | ${disp} |\n`);
test('R5.o: an output is accepted by one rule: its design has the yes, its checks are green, and nothing a person sees has changed', () => {
  const at0 = (b, labels) => c('se:wait-output', b, [yes('input', b, 1)], labels);
  assert.strictEqual(why(at0(PLAIN)), 'accept: ');
  // What the worker did on its own stops nothing: the record lists it, a line each.
  const off = body.replace('| partly | | Met:', '| yes | | Met:').replace(/\| OP3 [^\n]*\n/, '').replace(/ER1\.4/g, 'ER1.4');
  const j = merge.judge(at0(off), { files: inside, visible: LOOK, branch: true });
  assert.strictEqual(j.to, 'accept', j.why);
  assert.ok(j.notes.some((l) => /^DV1: .*split into two errors/.test(l)) && j.notes.some((l) => /^OP2: /.test(l)), j.notes.join('\n'));
  assert.match(why(at0(OP('decision'))), /wait: OP3 asks the person/);
  assert.match(why(at0(OP('mechanism', 'person'))), /wait: OP3 asks the person/);
  assert.match(why(at0(OP('decision', '#12'))), /^accept/, 'an issue took the question');
  assert.match(why(at0(PLAIN), { files: [diff('README.md')] }), /wait: a person may see what it changes: README\.md/);
  assert.match(why(at0(PLAIN), { visible: '' }), /wait: .*setting visible/);
  // It changes nothing: git says whether the work is there. A question and a no of the person stay theirs.
  assert.strictEqual(why(at0(PLAIN), { files: [], stood: 'commit abc' }), 'same: commit abc');
  assert.strictEqual(why(at0(PLAIN), { files: [], stood: 'commit abc', visible: '' }), 'same: commit abc');
  assert.strictEqual(why(at0(PLAIN), { files: [], stood: 'commit abc', byRule: 'the group is theirs' }), 'wait: the group is theirs', 'the setting by_rule holds here too');
  assert.match(why(at0(OP('decision')), { files: [], stood: 'commit abc' }), /wait: OP3 asks the person/);
  assert.match(why(at0(PLAIN), { files: [] }), /back: it changes nothing, and its Implementation names no commit that has its work/);
  assert.match(why(c('se:wait-output', PLAIN, [])), /wait: neither the person nor the rule let its design start/);
  assert.match(why(c('se:wait-output', PLAIN, [{ ...OWNER, ...at(1), body: 'Blessed by the integrator: fine' }])), /wait: neither the person nor the rule/);
  assert.match(why(c('se:wait-output', PLAIN, [yes('input', PLAIN, 1), { ...OWNER, ...at(2), body: bless.record({ tab: 'output', act: 'send-back', body: PLAIN, text: 'x' }) }])), /wait: the person sent it back before/);
});

test('R5.o: a yes that a session wrote starts a design; on an output it counts only with the words of the person about that issue', () => {
  const say = (text, tab = 'output') => answers.newest([yes(tab, PLAIN, 1, { by: 'session', text })]);
  const words = 'The person said in the chat: "take 7 as it is, it looks good" (#7).';
  assert.strictEqual(answers.heard(say(words), 7), true);
  assert.strictEqual(answers.wordsOf(say(words)), '"take 7 as it is, it looks good"');
  for (const [text, why] of [['Looks fine to me.', 'no word of the person'], ['The person said "go on with these" in the chat.', 'no issue is named'], [words.replace('#7)', '#77)'), 'another issue'], ['They said "ok" (#7).', 'one word is no sentence'], ['', 'nothing']]) assert.strictEqual(answers.heard(say(text), 7), false, why);
  assert.strictEqual(answers.heard(say('', 'input'), 7), true, 'a design');
  assert.strictEqual(answers.heard(answers.newest([yes('output', PLAIN, 1)]), 7), true, 'the person themselves');
  assert.throws(() => bless.record({ tab: 'output', act: 'bless', by: 'session', number: 7, body: PLAIN, text: 'Looks fine.' }), /holds no word of the person about it; expected what they said, in quotation marks, and #7; remedy: ask the person/);
});

test('R5.o: a result whose design a session started without the person comes to them, whatever the settings say', () => {
  const { stands } = require('../src/stands.js');
  const of = (text, more = {}) => c('se:wait-output', PLAIN, [yes('input', PLAIN, 1, { by: 'session', text, ...more })]);
  const look = (text, o) => merge.judge(of(text), { files: inside, visible: LOOK, branch: true, ...o });
  // The words of real records: a general sentence that names no issue, and an answer about this one.
  const general = 'Started without the owner reading this design. On 23 December they said in the chat: "Are there any issues that are non-controversial that you can just start without me? Like screen them." The owner sees the result before it is taken.';
  const older = 'Given by the owner in the chat on 22 December, entered for them by session_a. Asked "Do you bless these five designs?" (2558, 7), they said: "Bless all five"';
  const theirs = 'Given by the owner in the chat on 22 December, entered for them by session_a. Asked "Do you bless the design of #7?", they said "yes, go on with it".';
  assert.deepStrictEqual([look(theirs).to, look(theirs).design], ['accept', 'session'], 'their words about this issue count, and the record still says who entered them');
  for (const [text, why] of [[general, 'no issue is named'], ['', 'no text'], [`${general} This is #7.`, 'the session names the issue, and the words of the person do not'], [theirs.replace('#7', '#77'), 'another issue'], [older, 'an older record that names no #7: in doubt it is the person\'s']]) {
    assert.deepStrictEqual([look(text).to, look(text).why], ['wait', merge.UNREAD], why);
    // Nothing to read is no reason either: a commit that has the work closes no such issue.
    assert.strictEqual(look(text, { files: [], stood: 'commit abc' }).to, 'wait', why);
  }
  assert.match(merge.UNREAD, /^A session let its design start, and nothing shows that you said yes to it/);
  assert.strictEqual(merge.moves(of(general), S52), false, 'no look of the merge starts for it');
  assert.strictEqual(stands(of(general), S52), `${merge.UNREAD}.`, 'the round tells the person');
  assert.strictEqual(stands(of(theirs), S52), '');
  // A worker makes a red check green first, and the person's own yes, or that of the rule, stands as before.
  const red = PLAIN.replace('| yes | | Met:', '| partly | | Met:');
  assert.match(why(c('se:wait-output', red, [yes('input', red, 1, { by: 'session', text: general })])), /^back: M1/);
  assert.match(why(c('se:wait-output', PLAIN, [yes('input', PLAIN, 1, { by: 'session', text: general }), yes('input', PLAIN, 2)])), /^accept/);
  assert.match(why(c('se:wait-output', PLAIN, [yes('input', PLAIN, 1, { by: 'tool' })])), /^accept/);
  // One yes to a provisional output is for its design too, with the same words.
  const both = (text) => merge.judge(c('se:wait-output', PLAIN, [{ ...OWNER, ...at(1), body: bless.record({ tab: 'output', act: 'bless', by: 'session', both: true, body: PLAIN, text }) }]), { files: inside, visible: LOOK, branch: true });
  assert.deepStrictEqual([both(theirs).to, both(general).why], ['accept', merge.UNREAD]);
});

test('R5.o: a check that is not green, and a branch that is not there, go back to a worker once, and then to the person', () => {
  const red = PLAIN.replace('| yes | | Met:', '| partly | | Met:');
  assert.notStrictEqual(red, PLAIN);
  const blessed = yes('input', red, 1);
  const back = { ...BOT, ...at(2), body: bless.record({ tab: 'output', act: 'send-back', by: 'tool', body: red, text: 'M1' }) };
  assert.match(why(c('se:wait-output', red, [blessed])), /^back: M1 .*partly/);
  assert.match(why(c('se:wait-output', red, [blessed, back])), /^ask: M1 .*partly/);
  assert.match(why(c('se:wait-output', PLAIN, [yes('input', PLAIN, 1)]), { branch: false }), /^back: it has no branch/);
  const asked = { ...BOT, ...at(3), body: `${merge.WAITS}x` };
  assert.match(why(c('se:wait-output', red, [blessed, back, asked])), /^wait: the tool asked/, 'asked once');
});

test('R5.o: a check that is not green goes to the person at once where its row says what stands in the way, and only then', () => {
  const M1 = /(\| M1 \|[^|]*\|) yes \| \| Met:[^|]*\|/;
  assert.match(PLAIN, M1);
  const row = (met, evidence) => PLAIN.replace(M1, `$1 ${met} | | ${evidence} |`);
  const look = (body, o) => why(c('se:wait-output', body, [yes('input', body, 1)]), o);
  const told = 'Met: the tests; the gate. Missing: a run of an agent. In the way: the case is written and needs a paid run; nobody has started it.';
  assert.match(look(row('partly', told)), /^ask: M1 is not green \(partly: Missing: a run of an agent\. In the way: the case is written/, 'the reason, not what is met');
  assert.match(look(row('no', 'It ran nowhere. In the way: no machine here has Windows.')), /^ask: M1 /);
  assert.deepStrictEqual(merge.judge(c('se:wait-output', row('partly', told), [yes('input', row('partly', told), 1)])).stands, ['M1: the case is written and needs a paid run; nobody has started it']);
  // What is missing is no reason, and an empty reason is none.
  for (const e of ['It ran nowhere, in the way: no machine here has Windows.', 'in the way: no licence', 'IN THE WAY: no licence']) assert.match(look(row('no', e)), /^ask: M1 /, e);
  for (const e of ['In the way: <why it cannot be done now>.', 'In the way: <why>', 'In the way: -', 'In the way: ...', 'In the way: n/a.', 'Nothing stands in the way: the tests ran.', 'Met: the tests. Missing: a run of an agent.', 'Met: the tests. Missing: a run, for the case has not run.', 'Met: the tests. Missing: a run. In the way:', 'Met: the tests. Missing: a run. In the way: nothing.']) assert.match(look(row('partly', e)), /^back: M1 /, e);
  assert.match(look(row('partly', told), { branch: false }), /^back: it has no branch, so there is nothing to merge$/, 'the worker gets only what it can do');
});

test('R5.o: only a mark with-person that the person set waits; one the tool set ends with the bless of the design', () => {
  const marked = c('se:wait-output', PLAIN, [yes('input', PLAIN, 1)], ['se:with-person']);
  const event = (login, n, e = 'labeled') => ({ event: e, label: { name: 'se:with-person' }, actor: { login }, created_at: `2026-12-22T0${n}:00:00Z` });
  const by = (...events) => merge.markedBy(marked, events);
  assert.strictEqual(by(event('github-actions[bot]', 1)), 'tool');
  assert.strictEqual(by(event('person', 1)), 'person');
  assert.strictEqual(by(event('github-actions[bot]', 1), event('person', 2, 'unlabeled'), event('person', 3)), 'person', 'the last one counts');
  assert.strictEqual(by(), 'person', 'in doubt it is the person\'s');
  const said = c('se:wait-output', PLAIN, [yes('input', PLAIN, 1), { ...BOT, created_at: '2026-12-22T02:00:01Z', body: 'Stopped by the cloud runner: x. It has the label se:with-person.' }], ['se:with-person']);
  assert.strictEqual(merge.markedBy(said, [event('person', 2)]), 'tool', 'the tool wrote it with the token of a person, and said so in the same minute');
  assert.match(why(marked, { marked: 'person' }), /^wait: .*with-person/);
  assert.match(why(marked, { marked: 'tool' }), /^accept/);
});

test('R5.o: what a person sees: a path the project names, a text in the code, and in doubt', () => {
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

test('R5.o: nobody sees a test: a file that is one by its usual name is not seen, also where a path of the setting covers it', () => {
  const text = (file) => diff(file, '+const x = `never seen\n+before`; say("the file is gone")');
  const seen = (file, setting = 'README.md') => merge.visible([text(file)], setting).length > 0;
  for (const f of ['test/names.test.js', 'test/command.test.js', 'test/data.json', 'a/tests/x.txt', 'a/__tests__/x.js', 'testdata/x.yaml', 'src/a.spec.ts', 'se/a_test.go', 'tools/test_a.py']) assert.strictEqual(seen(f), false, f);
  for (const f of ['src/a.js', 'src/latest/a.js', 'src/contest.js', 'src/test_a.js', 'docs/test.md']) assert.strictEqual(seen(f), true, f);
  for (const all of ['README.md test/', '**', 'src/']) assert.strictEqual(seen('src/a/testdata/x.md', all) || seen('test/names.test.js', all), false, all);
  assert.strictEqual(seen('src/a.md', 'src/'), true);
  for (const f of ['.flow/flow.html', '.github/workflows/a.test.yml']) assert.strictEqual(seen(f, '!**'), true, `${f} runs with the rights of the tool`);
  // The setting's text and the spec say the same list.
  for (const [name, said] of [['the setting', require('../src/settings.js').RUNNER.find((s) => s.id === 'visible').does], ['SPEC.md', require('fs').readFileSync(require('path').join(__dirname, '..', 'SPEC.md'), 'utf8')]]) for (const p of merge.TESTS) assert.ok(said.includes(p), `${name} names ${p}`);
});

const SHA = 'a'.repeat(40);
const head = (sha, n) => ({ ...BOT, ...at(n), body: `Handed in (wait-output).${merge.headMark(sha)}` });
test('R5.o: the blessed commit is the one the newest hand-in before the bless names', () => {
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

test('R5.o, R4.b: a hand-in of a build names the commit of its branch', async () => {
  const notes = [{ ...BOT, ...at(1), body: 'Claimed by the runner (build).' }];
  const b = issue(7, ['se:build']);
  const { request, writes, repo } = fake({ 'GET branches/work/ER1.4': { name: 'work/ER1.4', commit: { sha: SHA } }, 'GET compare/main...work%2FER1.4': { files: [] }, 'GET pulls?state=open&head=o:work%2FER1.4': [{ number: 3 }] });
  const s = acts.steps(card.fromIssue(b), 'push', { role: 'runner', body: b.body, comments: notes });
  await acts.perform(s.steps, request, { repo });
  assert.ok(writes().pop().body.body.includes(merge.headMark(SHA)));
});

test('R5.o: the tool passes, sends back and hands over only by the moves of flow.json, and its record is no word of the person', async () => {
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
  assert.strictEqual(merge.waitsFor([note, { ...OWNER, ...at(4), body: 'I look at it tomorrow.' }]), 'Say which way.', 'a plain comment is no answer: the tool asks once');
  assert.strictEqual(merge.waitsFor([note, head(SHA, 4)]), '', 'a new hand-in is judged anew');
  assert.strictEqual(merge.blessedHead([note, yes('output', BODY, 4)]), SHA, 'the next bless is for the commit the note names');

  const done = acts.steps(c('se:output-blessed', BODY, []), 'merge', { text: 'Merged.' });
  assert.deepStrictEqual(done.steps.pop(), { method: 'PATCH', path: 'issues/7', body: { state: 'closed', state_reason: 'completed' } });
  assert.throws(() => acts.steps(c('se:wait-output', BODY, []), 'merge', { text: 'x' }), /no move "merge"/);
});

test('R5.o: two reworks of the tool, then the person; an answer of the person starts the count again', () => {
  const back = (n) => ({ ...BOT, ...at(n), body: bless.record({ tab: 'output', act: 'send-back', by: 'tool', body: BODY, text: 'red' }) });
  assert.strictEqual(merge.tries([back(1), yes('output', BODY, 2), back(3)]), 2);
  const note = (n) => ({ ...OWNER, ...at(n), body: 'I read this later.' });
  assert.strictEqual(merge.tries([back(1), back(2), note(3), back(4)]), 3, 'a plain comment is no answer, and a session writes with the token of the person');
  assert.strictEqual(merge.tries([back(1), back(2), yes('output', BODY, 3, { act: 'send-back', text: 'Do it the other way.' }), note(4)]), 0);
  assert.strictEqual(merge.tries([back(1), back(2), yes('output', BODY, 3, { act: 'bless-with-changes', text: 'Shorter.' }), back(4)]), 1, 'changes the person asks for are a word of theirs');
  // The question of the tool says that a bless lets it try once more.
  const asks = (n) => ({ ...BOT, ...at(n), body: `${merge.WAITS}Send it back, or ${merge.ONCE_MORE}.` });
  assert.strictEqual(merge.tries([back(1), back(2), asks(3), yes('output', BODY, 4)]), merge.TRIES - 1, 'one rework more');
  assert.strictEqual(merge.tries([back(1), back(2), { ...asks(3), body: `${merge.WAITS}Read it once more.` }, yes('output', BODY, 4)]), merge.TRIES, 'another question promises nothing');
  assert.strictEqual(merge.tries([back(1), back(2), asks(3), yes('output', BODY, 4), back(5), yes('output', BODY, 6)]), merge.TRIES, 'and then they are asked again');
  const g = engine.guards['a rework is left'];
  assert.strictEqual(g(c('se:output-blessed', BODY, [back(1)])), null);
  assert.match(g(c('se:output-blessed', BODY, [back(1), back(2)])), /2/);
});

test('R3.b, R5.o: a blessed output that is not merged frees no build; a design may go ahead of it', () => {
  const mk = (n, label, blockedBy) => card.fromIssue({ ...issue(n, [label]), body: BODY }, { repo: 'o/r', blockedBy });
  const p = plan.build([mk(1, 'se:output-blessed'), mk(2, 'se:input-blessed', [1]), mk(3, '', [1])], { repo: 'o/r' });
  assert.deepStrictEqual([p.openDeps(2), p.depth(3)], [['o/r#1'], 0]);
  assert.strictEqual(p.done(1), false);
});

test('R6.e: an output that the merge may move with no word of the person is work for a round; one that waits for them is none', () => {
  const S = { merge: 'on', visible: 'README.md !a*' };
  const it = (label, body, comments, o = {}) => card.fromIssue({ ...issue(7, [label, ...(o.labels || [])]), body }, { repo: 'o/r', comments, blockedBy: o.blockedBy });
  assert.strictEqual(merge.moves(it('se:output-blessed', BODY, null), S), true, 'it has its yes');
  assert.strictEqual(merge.moves(it('se:output-blessed', BODY, null), { ...S, merge: 'off' }), false);
  assert.strictEqual(merge.moves(it('se:output-blessed', BODY, null, { blockedBy: [3] }), S), false, 'its merge waits for another one');
  assert.strictEqual(merge.moves(it('se:wait-output', BODY, []), S), false, 'a check is not green: the round of its hand-in sends it back');
  assert.strictEqual(merge.moves(it('se:wait-output', BODY, [], { labels: ['se:parked'] }), S), false);
  assert.strictEqual(merge.moves(it('se:wait-output', PLAIN, [yes('input', PLAIN, 1)]), S), true, 'only what it changes decides');
  assert.strictEqual(merge.moves(it('se:wait-output', PLAIN, [yes('input', PLAIN, 1)]), { ...S, visible: '' }), false, 'every output waits for the person');
  assert.strictEqual(merge.moves(it('se:wait-output', PLAIN, []), S), false);
});

test('R6.e, R6.g: what a look of the merge left to the person is no work until it changes; `waiting` and the round ask one function', () => {
  const { due } = require('../src/node/runner/merge.js');
  const now = Date.parse('2026-12-23T10:00:00Z');
  const run = (from, to, o = {}) => ({ status: 'completed', conclusion: 'success', created_at: `2026-12-${from}:00Z`, run_started_at: `2026-12-${from}:00Z`, updated_at: `2026-12-${to}:00Z`, ...o });
  const left = { n: 'left', done: false, updatedAt: '2026-12-22T19:00:00Z' };
  const fresh = { n: 'fresh', done: false, updatedAt: '2026-12-22T22:00:00Z' };
  const blessed = { n: 'blessed', done: true, updatedAt: '2026-12-22T19:00:00Z' };
  const got = (runs, at = now) => due([left, fresh, blessed], runs, at).map((c) => c.n).join(' ');
  const look = run('22T21:48', '22T21:52');
  assert.strictEqual(got([]), 'left fresh blessed', 'no look yet');
  assert.strictEqual(got([look]), 'fresh blessed', 'one with the yes is tried again after an hour');
  assert.strictEqual(got([look], Date.parse('2026-12-22T22:10:00Z')), 'fresh');
  assert.strictEqual(got([run('20T21:00', '20T21:04'), look]), 'fresh blessed', 'the newest look counts');
  assert.strictEqual(got([{ ...look, conclusion: 'failure' }]), 'left fresh blessed', 'a look that failed may not have come to each');
  assert.strictEqual(got([run('22T21:48', '23T01:30')]), 'left fresh blessed', 'nor one that ended at its limit');
  assert.strictEqual(got([run('23T09:58', '23T09:58', { status: 'in_progress', conclusion: null }), look]), '', 'one is on its way, and sees them all');
});

test('R6.e: `work` names only what an agent can do now, and stays empty where every issue waits for the person', async () => {
  const { workOf } = require('../src/commands/pull.js');
  const values = require('../src/settings.js').resolve({ merge: 'on', visible: 'README.md !a*' }).values;
  const now = Date.parse('2026-12-23T10:00:00Z');
  const mk = (n, label, o = {}) => card.fromIssue({ ...issue(n, [label], o), body: o.text || PLAIN }, { repo: o.repo || 'o/r', comments: o.comments, blockedBy: o.blockedBy });
  const work = (cards, runs = []) => workOf({ plan: plan.build(cards, { repo: 'o/r' }), repo: 'o/r', api: async (m, p) => {
    if (/flow-merge\.yml\/runs/.test(p)) return { workflow_runs: runs };
    return [];
  } }, values, values, now);
  const look = { status: 'completed', conclusion: 'success', created_at: '2026-12-22T21:48:00Z', updated_at: '2026-12-22T21:50:00Z' };
  const output = (o) => mk(7, 'se:wait-output', { comments: [yes('input', PLAIN, 1)], ...o });
  assert.deepStrictEqual(await work([output()]), { 'o/r': 1 }, 'the merge has not looked at it');
  assert.deepStrictEqual(await work([output()], [look]), {}, 'it has, and left it to the person');
  assert.deepStrictEqual(await work([output({ updated_at: '2026-12-23T09:00:00Z' })], [look]), { 'o/r': 1 }, 'handed in anew');
  assert.deepStrictEqual(await work([mk(8, 'se:wait-input'), mk(9, 'se:backlog')], [look]), {});
  assert.deepStrictEqual(await work([mk(5, 'se:build', { updated_at: '2026-12-23T09:30:00Z' })]), {}, 'a worker has it');
  assert.deepStrictEqual(await work([mk(5, 'se:build', { updated_at: '2026-12-23T07:00:00Z' })]), { 'o/r': 1 }, 'nobody seems to work it any more');
  assert.deepStrictEqual(await work([mk(5, '', { text: BODY })]), { 'o/r': 1 }, 'ready');
  assert.deepStrictEqual(await work([output(), mk(6, '', { repo: 'o/other', text: BODY })], [look]), { 'o/other': 1 }, 'only the repository that has some');
  const word = (text, n) => ({ ...OWNER, ...at(n), body: text });
  const asks = (o) => mk(8, 'se:wait-input', { comments: [word('Can it also show the owner?', 2)], updated_at: '2026-12-23T09:00:00Z', ...o });
  assert.deepStrictEqual(await work([asks()], [look]), { 'o/r': 1 }, 'the person wrote, and nobody has answered (R5.af)');
  assert.deepStrictEqual(await work([asks({ updated_at: '2026-12-10T09:00:00Z' })], [look]), { 'o/r': 1 }, 'also after days with no session');
  assert.deepStrictEqual(await work([asks({ updated_at: '2026-11-20T09:00:00Z' })], [look]), {}, 'one of a month ago is read no more');
  const gave = [yes('input', BODY, 1), word('Released: the person must say it (session:session_a). The card is back in its queue.', 2)];
  assert.deepStrictEqual(await work([mk(5, 'se:input-blessed', { text: BODY, comments: gave })], [look]), {}, 'a worker gave it back, and no round starts it before a word');
  assert.deepStrictEqual(await work([mk(5, 'se:input-blessed', { text: BODY, comments: gave.slice(0, 1) })], [look]), { 'o/r': 1 });
  // A list of issues brings no comments of one that is ready: they are asked for, where nothing else is work for sure.
  const bare = (n) => card.fromIssue({ ...issue(n, []), body: BODY, comments: 1 }, { repo: 'o/r' });
  const asks4 = [];
  const read = (cards, last) => workOf({ plan: plan.build(cards, { repo: 'o/r' }), repo: 'o/r', api: async (m, p) => { if (/issues\/\d+\/comments/.test(p)) { asks4.push(p); return [last]; } return /runs/.test(p) ? { workflow_runs: [look] } : []; } }, values, values, now);
  assert.deepStrictEqual(await read([bare(5)], gave[1]), {}, 'its design was given back');
  assert.deepStrictEqual(await read([bare(5)], word('Claimed by it (design).', 2)), { 'o/r': 1 });
  asks4.length = 0;
  assert.deepStrictEqual(await read([bare(5), mk(6, '', { text: BODY })], gave[1]), { 'o/r': 2 });
  assert.deepStrictEqual(asks4, [], 'another card is work for sure, so nothing is read');
});

test('R5.p: an output that went back after its yes asks for a second one, with why, and what is different since', () => {
  const DEV = BODY.replace(/^## Overview$/m, '## Versions\n\n| Version | Date | Event | By | What changed |\n|---|---|---|---|---|\n| v1 | 2026-12-20 | Build | a | Built. |\n| v2 | 2026-12-22 | Rework | b | The new base is merged in. |\n\n## Overview');
  const back = (n) => ({ ...BOT, ...at(n), body: bless.record({ tab: 'output', act: 'send-back', by: 'tool', body: DEV, text: 'The merge into `main` did not go: it conflicts with main.\n\nmore' }) });
  const { stands } = require('../src/stands.js');
  const say = (state, comments) => stands(c(state, DEV, comments), require('../src/settings.js').defaults());
  const once = [yes('output', DEV, 1), back(2)];
  assert.match(say('se:wait-output', once), /^Bless it again: your yes ended when it went back to a worker \(The merge into `main` did not go: it conflicts with main\.\) What the worker did since: The new base is merged in\. Where it differs from what you blessed: DV1: .*split into two errors.* Why: /);
  assert.strictEqual(say('se:sent-back', once), '', 'the worker has it');
  assert.strictEqual(say('se:wait-output', [yes('output', DEV, 1)]), '');
  assert.strictEqual(say('se:wait-output', [back(1)]), '', 'no yes was there');
  assert.strictEqual(say('se:wait-output', [...once, yes('output', DEV, 3)]), '');
  const both = say('se:wait-output', [...once, { ...BOT, ...at(3), body: `${merge.WAITS}Send it back.` }]);
  assert.strictEqual(both, 'Send it back.', 'what the tool asked last comes first');
});

// ---------- a yes that outlives a join ----------
const S52 = { ...require('../src/settings.js').defaults(), merge: 'on', visible: LOOK };
// An output with its yes, sent back by the tool for a conflict, and handed in again as `now`.
const failed = (body, n, conflict = true) => ({ ...BOT, ...at(n), body: acts.steps(c('se:output-blessed', body, []), 'merge fails', { text: 'It conflicts.', conflict }).steps[0].body.body });
const joined = (now = PLAIN, o = {}) => c('se:wait-output', now, [yes('input', PLAIN, 1), head(SHA, 2), yes('output', PLAIN, 3, o.yes), o.back || failed(PLAIN, 4), head('b'.repeat(40), 5), ...(o.more || [])], o.labels);
const hand = (file, text, same = false) => ({ ...diff(file, text), same });
const look52 = (now, files, o = {}) => { const x = joined(now, o); const b = merge.yesBefore(x, S52); return b && merge.standing(x, b, files, { visible: LOOK, base: 'main', ...o }); };

test('R5.o: after a join the yes stands where the worker changed nothing by hand that the person sees, and decided nothing new', () => {
  assert.deepStrictEqual(look52(PLAIN, []), { asks: false, text: 'Your yes stands: the join with main changed nothing by hand.' });
  assert.strictEqual(look52(PLAIN, [hand('se/count_test.go')]).text, 'Your yes stands: the join with main changed only `se/count_test.go` by hand, and nobody sees that.');
  assert.match(look52(PLAIN, [hand('README.md', '+a', true)]).text, /^Your yes stands: .*the issue changes the same lines there as before\.$/);
  assert.match(look52(PLAIN, [hand('se/count.go')]).text, /^Your yes stands/, 'code with no text of it changed');
  const says = (x) => { assert.strictEqual(x.asks, true, x.text); return x.text; };
  assert.match(says(look52(PLAIN, [hand('se/count_test.go'), hand('README.md')])), /^Bless it again: the join with main changed `README\.md` by hand, and you may see that\.$/);
  assert.match(says(look52(PLAIN, null)), /^Bless it again: the tool cannot say what changed/);
  assert.match(says(look52(PLAIN, [hand('se/a_test.go')], { narrow: () => 'the setting by_rule is off' })), /`se\/a_test\.go` by hand, and the setting by_rule is off/);
  // The text: the words around the rows may change, the rows of the person's concern may not.
  const list = (p, text) => PLAIN.replace(/(## Implementation[\s\S]*?)(### Deviations)/, `$1### Choices\n\n| ID | Choice | Instead of | Why |\n|---|---|---|---|\n| ${p} | ${text} | b | c |\n\n$2`);
  assert.match(says(look52(list('CH9', 'Take <!-- a -->.'), [])), /the worker decided something new, CH9: Take\s+!-- a --\s+\.$/, 'no mark of a worker comes into the sentence');
  assert.match(says(look52(PLAIN.replace('| yes | | Met:', '| partly | | Met:'), [])), /M1 is not green any more/);
  assert.match(says(look52(PLAIN.replace(/^serves: .*$/m, 'serves: [R9.a]'), [])), /its Design is not the one that you blessed/);
  assert.strictEqual(look52(PLAIN.replace(/(\| M1 \|.*?)Met:/, '$1Ran after the join. Met:'), []).asks, false);
});

test('R5.o: a yes with changes, a mark with-person, a send back that holds no rows and a project with no word on what is seen ask as before', () => {
  assert.ok(merge.yesBefore(joined(), S52));
  assert.strictEqual(merge.yesBefore(joined(PLAIN, { yes: { by: 'session', text: 'Looks good.' } }), S52), null, 'the word of a session alone stands for nothing');
  assert.ok(merge.yesBefore(joined(PLAIN, { yes: { by: 'session', text: 'They said "yes, #7 is good".' } }), S52));
  assert.strictEqual(merge.yesBefore(joined(PLAIN, { yes: { act: 'bless-with-changes', text: 'Shorter.' } }), S52), null);
  assert.strictEqual(merge.yesBefore(joined(PLAIN, { labels: ['se:with-person'] }), S52), null);
  assert.strictEqual(merge.yesBefore(joined(PLAIN, { back: { ...BOT, ...at(4), body: bless.record({ tab: 'output', act: 'send-back', by: 'tool', body: PLAIN, text: 'x' }) } }), S52), null);
  assert.strictEqual(merge.yesBefore(joined(), { ...S52, visible: '' }), null);
  assert.strictEqual(merge.yesBefore(joined(PLAIN, { more: [{ ...BOT, ...at(6), body: `${merge.WAITS}x` }] }), S52), null, 'asked once');
  // The rule's own yes is none of the person.
  const rule = { ...BOT, ...at(3), body: bless.record({ tab: 'output', act: 'bless', by: 'tool', body: PLAIN }) };
  assert.strictEqual(merge.yesBefore(c('se:wait-output', PLAIN, [yes('input', PLAIN, 1), rule, failed(PLAIN, 4)]), S52), null);
});

test('R5.o: after a second join the yes of the tool leads to that of the person; a conflict it stood over counts no more, a red check does', () => {
  const stood = (n) => ({ ...BOT, ...at(n), body: acts.steps(joined(), 'pass', { text: 'Your yes stands.', stands: 3 }).steps[0].body.body });
  const twice = joined(PLAIN, { more: [stood(6), failed(PLAIN, 7), head('c'.repeat(40), 8)] });
  assert.deepStrictEqual([merge.yesBefore(twice, S52).yes.id, merge.yesBefore(twice, S52).head], [3, 'b'.repeat(40)]);
  assert.strictEqual(merge.tries(twice.comments), 1);
  const red = [yes('output', PLAIN, 3), failed(PLAIN, 4, false), head('c'.repeat(40), 4), stood(5), failed(PLAIN, 6, false), head('d'.repeat(40), 6), stood(7)];
  assert.strictEqual(merge.tries(red), 2, 'a check that is red for good ends with the person');
  assert.strictEqual(merge.tries([yes('output', PLAIN, 3), failed(PLAIN, 4, false), stood(5)]), 0, 'with no hand-in between, the tool took its send-back back');
});

test('R5.p: `stands` asks for no second yes before the merge has looked, and the look counts as work', () => {
  const { stands } = require('../src/stands.js');
  assert.strictEqual(stands(joined(), S52), '');
  assert.match(stands(joined(), { ...S52, merge: 'off' }), /^Bless it again/);
  assert.strictEqual(merge.moves(joined(), S52), true);
  assert.strictEqual(stands(joined(PLAIN, { more: [{ ...BOT, ...at(6), body: `${merge.WAITS}Bless it again: x.` }] }), S52), 'Bless it again: x.');
});

test('R5.o: the words of a yes with changes are its text and the note on each line', () => {
  const said = (o) => ({ id: 1, body: bless.record({ tab: 'output', act: 'bless-with-changes', body: PLAIN, ...o }), author_association: 'OWNER', user: { login: 'alice' }, created_at: '2026-12-24T10:00:00Z' });
  const words = (o) => merge.openWords({ body: PLAIN, state: 'done', comments: [said(o)] });
  assert.strictEqual(words({ notes: { M1: 'Make it 13.' } }), 'M1: Make it 13.');
  assert.strictEqual(words({ text: 'Good.', notes: { M1: 'Make it 13.', CH2: 'No.' } }), 'Good. M1: Make it 13. CH2: No.');
  assert.strictEqual(merge.openWords({ body: PLAIN, state: 'done', comments: [{ ...said({ text: 'x' }), author_association: 'NONE' }] }), '');
});

test('R5.o, R5.a: the words of a yes that a session wrote without the words of the person settle nothing; and no count of reworks goes below none', () => {
  const said = (text) => ({ id: 1, body: bless.record({ tab: 'output', act: 'bless-with-changes', by: 'session', body: PLAIN, text }), author_association: 'OWNER', user: { login: 'alice' }, created_at: '2026-12-24T10:00:00Z' });
  const card = (text) => ({ number: 7, body: PLAIN, state: 'done', comments: [said(text)] });
  assert.strictEqual(merge.openWords(card('Shorter.')), '');
  assert.strictEqual(merge.lastYes(card('Shorter.')), null);
  assert.strictEqual(merge.openWords(card('They said "yes, #7, but shorter".')), 'They said "yes, #7, but shorter".');
  const stood = (n) => ({ ...BOT, ...at(n), body: bless.record({ tab: 'output', act: 'bless', by: 'tool', body: PLAIN, stands: 6 }) });
  assert.strictEqual(merge.tries([yes('output', PLAIN, 3), failed(PLAIN, 4), head('b'.repeat(40), 5), { ...yes('output', PLAIN, 6), body: bless.record({ tab: 'output', act: 'bless-with-changes', body: PLAIN, text: 'x' }) }, stood(7)]), 0);
});

test('R5.o: a yes to a result that says it is the tool\'s counts only from the bot of GitHub, or where it names a yes that counts by itself', () => {
  const { yesOf } = require('../src/node/covered.js');
  const app = { performed_via_github_app: { slug: 'claude' } };
  const handed = { ...OWNER, ...at(1), body: `Handed in (wait-output).${merge.headMark('a'.repeat(40))}` };
  const say = (n, more, who = OWNER) => ({ ...who, ...at(n), body: bless.record({ tab: 'output', act: 'bless', body: PLAIN, ...more }) });
  const id = say(3, {}).id, asTool = (n, more, who = { ...OWNER, ...app }) => say(n, { by: 'tool', ...more }, who);
  const go = (...said) => { const x = c('se:output-blessed', PLAIN, [yes('input', PLAIN, 0), handed, ...said]); return [yesOf(x).head ? 'in' : yesOf(x).why, !!merge.lastYes(x)]; };
  const NO = ['a comment says that the tool said yes, and the tool did not write it', false];
  assert.deepStrictEqual(go(asTool(3)), NO, 'a session writes as the tool');
  assert.deepStrictEqual(go(asTool(3, {}, BOT)), ['in', true], 'the rule, from a workflow');
  assert.deepStrictEqual(go(say(3), asTool(4, { stands: id }))[0], 'in', 'the integrator settles the words of a press');
  assert.deepStrictEqual(go(say(3, { by: 'session', text: `They said "yes, do it" to #${c('ready', PLAIN).number}.` }), asTool(4, { stands: id }))[0], 'in', 'and those of a yes with their words');
  assert.deepStrictEqual(go(asTool(3, {}, BOT), asTool(4, { stands: id }))[0], 'in', 'and it goes on with the rule');
  assert.deepStrictEqual(go(asTool(3), asTool(4, { stands: id }))[0], NO[0], 'one false yes behind another');
  assert.deepStrictEqual(go(asTool(4, { stands: id }))[0], NO[0], 'it names none that is there');
  assert.deepStrictEqual(go({ ...asTool(3, {}, BOT), updated_at: '2026-12-22T09:00:00Z' }), NO, 'a comment of the bot that somebody changed');
  const moved = { ...BOT, ...at(4), body: `Waits for you: Look.${merge.headMark('b'.repeat(40))}` };
  assert.deepStrictEqual([merge.handedHead([handed, moved]), merge.handedHead([handed, { ...moved, updated_at: '2026-12-22T09:00:00Z' }])].map((x) => x[0]), ['b', 'a'], 'the bot names where the branch is, but not where somebody changed its words');
  const again = (who) => ({ ...who, ...at(5), body: `Handed in (wait-output).${merge.headMark('b'.repeat(40))}` });
  assert.deepStrictEqual(go(say(3), again(OWNER), asTool(6, { stands: id }))[0], NO[0], 'something was handed in since');
  assert.deepStrictEqual(go(say(3), again(OWNER), asTool(6, { stands: id }, BOT))[0], 'in', 'the merge itself goes on over a join');
  assert.deepStrictEqual(go(asTool(4, { stands: say(4, {}).id }))[0], NO[0], 'it names itself');
  assert.deepStrictEqual(go(say(3, { act: 'send-back', text: 'No.' }), asTool(4, { stands: id }))[0], NO[0], 'it names a no');
});
