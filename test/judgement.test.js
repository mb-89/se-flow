// What waits for the person where the setting `judgement` is on (SPEC R5.o, R5.p, R5.aa): each line of who gets a result, and of what stays the person's
// whatever a reader said. With the setting off nothing of this runs: merge.test.js and into-main.test.js hold those cases, and stand as they were.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const merge = require('../src/merge.js');
const rule = require('../src/design-rule.js');
const acts = require('../src/acts.js');
const answers = require('../src/answers.js');
const bless = require('../src/template/bless.js');
const card = require('../src/card.js');
const { defaults, resolve } = require('../src/settings.js');
const { body: BODY, issue } = require('./fixtures/acts/github.js');

const OWNER = { author_association: 'OWNER', user: { login: 'person' } }, BOT = { author_association: 'NONE', user: { login: 'github-actions[bot]' } };
const at = (n) => ({ id: n, created_at: `2026-12-27T0${n}:00:00Z` });
const PLAIN = BODY.replace(/^\| (DV|OP|CH)\d+ .*\n/gm, '').replace('| partly | | Met:', '| yes | | Met:').replace('| ! | In SE:', '| | In SE:');
const SHA = 'a'.repeat(40), LOOK = 'README.md docs/ !flow.yaml !.claude/**';
const c = (body, comments, labels = [], state = 'se:wait-output') => card.fromIssue(issue(7, [state, ...labels], { body }), { repo: 'o/r', comments });
const rec = (tab, act, body, n, more = {}) => ({ ...(more.by === 'tool' ? BOT : OWNER), ...at(n), body: bless.record({ tab, act, body, ...more }) });
const yes = (body, more) => rec('input', 'bless', body, 1, more);
const claim = (who, n) => ({ ...OWNER, ...at(n), body: `Claimed by it.\n\n<!-- flow:claim {"owner":"${who}"} --` + '>' });
const handed = (n, sha = SHA) => ({ ...BOT, ...at(n), body: `Handed in (wait-output).${merge.headMark(sha)}` });
const word = (body, found, n, more = {}) => ({ ...OWNER, ...at(n), body: answers.marked(rule.lookRecord({ by: 'session:reader', body, head: SHA, found, evidence: 'Is the shorter heading right for you?', changed: 'README.md: one line more', ...more })) });
const diff = (file, text = '+x := 1') => ({ file, text, whole: text });
const SEEN = [diff('README.md')], INSIDE = [diff('se/count.go')];
// How the merge asks: the reader is what the issue says of this commit.
const got = (x, o = {}) => merge.judge(x, { files: SEEN, visible: LOOK, branch: true, reader: rule.readerOf(x, SHA), ...o });
const why = (x, o) => { const j = got(x, o); return `${j.to}: ${j.why}`; };
const base = (more = [], body = PLAIN, by) => c(body, [yes(body, by), claim('session:worker', 2), handed(3), ...more]);
const row = (list, id, cells) => PLAIN.replace(/(## Implementation[\s\S]*?)(### Deviations)/, `$1### ${list}\n\n${cells}\n\n$2`);

test('R5.o: a result that the person may see, and whose design they blessed, needs a reader; its `nothing` lets it in', () => {
  assert.match(why(base()), /^look: .*README\.md/);
  const j = got(base([word(PLAIN, 'nothing', 4)]));
  assert.deepStrictEqual([j.to, j.reader.by, j.design], ['accept', 'session:reader', 'person']);
  assert.strictEqual(got(base(), { files: INSIDE }).to, 'accept', 'what nobody sees goes in by the rule, as today');
  assert.match(why(base(), { visible: '', files: INSIDE }), /^look: /, 'a project that does not say what a person sees: all of it counts as seen');
  assert.match(merge.judge(base([word(PLAIN, 'nothing', 4)]), { files: SEEN, visible: LOOK, branch: true }).why, /^a person may see what it changes: README\.md/, 'with the setting off the word counts for nothing');
});

test('R5.o: `seen` asks the person that one point, and `fix` sends it to a worker with the evidence; the second one goes to the integrator', () => {
  assert.strictEqual(why(base([word(PLAIN, 'seen', 4)])), 'ask: Is the shorter heading right for you?');
  assert.match(why(base([word(PLAIN, 'fix', 4)])), /^back: .*Is the shorter heading right for you/);
  const other = 'b'.repeat(40);
  assert.match(why(base([word(PLAIN, 'fix', 4, { head: other }), handed(5), word(PLAIN, 'fix', 6)])), /^stuck: /);
  assert.match(why(base([word(PLAIN, 'fix', 4, { head: other }), rec('output', 'bless', PLAIN, 5), handed(6), word(PLAIN, 'fix', 7)])), /^back: /, 'an answer of the person starts the count again');
});

test('R5.aa: a word of the author, of another commit, of another text or of a stranger counts for nothing', () => {
  for (const [name, w] of [['a worker of the issue', word(PLAIN, 'nothing', 4, { by: 'session:worker' })], ['nobody named', word(PLAIN, 'nothing', 4, { by: '' })], ['an older commit', word(PLAIN, 'nothing', 4, { head: 'b'.repeat(40) })],
    ['another text', word(`${PLAIN.replace('| M1 |', '| M1 | x')}`, 'nothing', 4)], ['a stranger', { ...word(PLAIN, 'nothing', 4), author_association: 'NONE' }]]) assert.match(why(base([w])), /^look: /, name);
  const early = c(PLAIN, [yes(PLAIN), claim('session:reader', 2), claim('session:worker', 2), handed(3), word(PLAIN, 'nothing', 4)]);
  assert.match(why(early), /^look: /, 'each worker of the issue, not the last one alone');
  assert.match(why(base([word(PLAIN, 'fix', 4), word(PLAIN, 'nothing', 5)])), /^back: /, 'no `nothing` takes a known fault away');
});

test('R5.o: what stays the person\'s comes to them whatever a reader said', () => {
  const all = (x, o, re, name) => { assert.match(why(x, o), re, name); };
  const w = [word(PLAIN, 'nothing', 4)];
  all(base(w, PLAIN, { by: 'tool' }), {}, /^wait: .*neither its design nor the result/, 'never read: the rule let the design start');
  assert.strictEqual(got(base(w, PLAIN, { by: 'session', text: 'They want small things to go on.' })).why, merge.UNREAD, 'promised by a session');
  assert.strictEqual(got(base(w, PLAIN, { by: 'session', text: 'They want small things to go on.' }), { files: INSIDE }).why, merge.UNREAD, 'also where nobody would notice it');
  for (const f of ['flow.yaml', 'se.yaml', '.claude/agents/worker.md', '.flow/flow.html', '.github/workflows/x.yml', 'sub/flow.yaml', 'sub/.claude/settings.json']) all(base(w), { files: [diff(f)] }, /^wait: .*a setting or a lock/, f);
  const release = PLAIN.replace(/^kind: .*$/m, 'kind: release');
  all(base([word(release, 'nothing', 4)], release), {}, /^wait: .*release/, 'a release');
  all(base(w), { byRule: 'the setting by_rule leaves README.md to the person' }, /^wait: the setting by_rule/, 'their brake');
  all(c(PLAIN, [yes(PLAIN), handed(3), ...w], ['se:with-person']), { marked: 'person' }, /^wait: it has the mark/, 'their mark');
  all(c(PLAIN, [yes(PLAIN), rec('output', 'send-back', PLAIN, 2, { text: 'x' }), handed(3), ...w]), {}, /^wait: the person sent it back before/, 'their send-back');
  all(c(PLAIN, [yes(PLAIN), handed(3), ...w], ['se:provisional']), {}, /^wait: it is provisional/, 'provisional work');
  const op = row('Open points', 'OP3', '| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |\n|---|---|---|---|---|---|---|\n| OP3 | Which name? | two fit | decision | a or b | a |  |');
  all(base([word(op, 'nothing', 4)], op), {}, /^wait: OP3 asks the person/, 'an open decision');
  all(c(PLAIN, [handed(3), ...w]), {}, /^wait: neither the person nor the rule let its design start/, 'no yes to the design');
});

test('R5.o: the words of a yes that a session entered count only where the reader finds them to be about this issue', () => {
  const by = { by: 'session', text: 'They said "yes, build #7 as it is".' };
  assert.match(why(base([], PLAIN, by), { files: INSIDE }), /^look: .*words/);
  assert.strictEqual(got(base([word(PLAIN, 'nothing', 4)], PLAIN, by), { files: INSIDE }).to, 'accept');
});

test('R5.o: a design that is not the blessed one goes to the reader; of a design that the person never read it stays theirs', () => {
  const now = PLAIN.replace(/^serves: .*$/m, 'serves: [R9.a]');
  const x = (by, more = []) => c(now, [yes(PLAIN, by), claim('session:worker', 2), handed(3), ...more]);
  assert.match(why(x()), /^look: .*Design/);
  assert.strictEqual(got(x(undefined, [word(now, 'nothing', 4)])).to, 'accept');
  assert.match(why(x({ by: 'tool' })), /^wait: its design has changed/);
});

test('R5.o: red, a loose text or a hand-in that does not fit goes to a worker, after two reworks to a stronger one, then to the integrator, and never to the person', () => {
  const red = PLAIN.replace('| yes | | Met:', '| partly | | Missing: the count. Met:');
  const n = (k, body = red) => c(body, [yes(body), ...Array.from({ length: k }, (_, i) => rec('output', 'send-back', body, 2 + i, { by: 'tool', text: 'red' })), handed(8)]);
  assert.deepStrictEqual([0, 1, 2, 3, 4].map((k) => got(n(k)).to), ['back', 'back', 'back', 'stuck', 'stuck']);
  const way = PLAIN.replace(/\| yes \| \| Met:[^|]*\|/, '| partly | | Met: a. Missing: b. In the way: no Windows here. |');
  assert.match(why(n(0, way)), /^stuck: .*no Windows here/, 'a worker could do no more');
  const loose = row('Open points', '', 'Somebody should look at the name.');
  assert.strictEqual(got(n(0, loose)).to, 'back');
  assert.strictEqual(got(base(), { files: null, unfit: true }).to, 'back');
  assert.match(why(base(), { files: null }), /^wait: only the merge looks/);
  assert.match(why(n(1, PLAIN), { files: [] }), /^stuck: it changes nothing/);
  assert.match(why(n(0, PLAIN), { branch: false }), /^back: .*no branch/);
});

test('R5.o: a fault that agents find while a result waits sends it back in the name of the tool, whoever found it and whatever the tool asked', () => {
  const asked = { ...BOT, ...at(4), body: `${merge.WAITS}Is it right?` };
  assert.match(why(base([asked, word(PLAIN, 'fix', 5, { by: 'session:worker', evidence: 'On Windows it ends with exit 3.' })])), /^back: .*exit 3/);
  assert.match(why(base([asked])), /^wait: the tool asked/);
});

test('R5.p: a yes that a merge sent back stands by the same measure', () => {
  const back = (body, n) => ({ ...BOT, ...at(n), body: acts.steps(c(body, [], [], 'se:output-blessed'), 'merge fails', { text: 'It conflicts.', conflict: true }).steps[0].body.body });
  const S = { ...defaults(), merge: 'on', visible: LOOK, judgement: 'on' };
  const x = (now, more = []) => c(now, [yes(PLAIN), handed(2, 'c'.repeat(40)), rec('output', 'bless', PLAIN, 3), back(PLAIN, 4), handed(5), ...more]);
  const of = (now, files, more, o = {}) => { const y = x(now, more); return merge.standing(y, merge.yesBefore(y, S), files, { visible: LOOK, base: 'main', reader: rule.readerOf(y, SHA), ...o }); };
  const hand = (f) => ({ ...diff(f), same: false });
  assert.strictEqual(of(PLAIN, []).to, 'stands');
  assert.strictEqual(of(PLAIN, null).to, 'look');
  assert.strictEqual(of(PLAIN, null, [], { ours: 'it stands beside provisional work' }).to, 'ask');
  assert.strictEqual(of(PLAIN, [hand('README.md')]).to, 'look');
  const fine = of(PLAIN, [hand('README.md')], [word(PLAIN, 'nothing', 6)]);
  assert.deepStrictEqual([fine.to, fine.reader.by], ['stands', 'session:reader']);
  assert.deepStrictEqual([of(PLAIN, [hand('README.md')], [word(PLAIN, 'seen', 6)]).to, of(PLAIN, [hand('README.md')], [word(PLAIN, 'fix', 6)]).to], ['ask', 'back']);
  assert.strictEqual(of(PLAIN, [hand('flow.yaml')], [word(PLAIN, 'nothing', 6)]).to, 'ask', 'a setting');
  assert.strictEqual(of(PLAIN, [hand('se/a_test.go')], [], { narrow: () => 'the setting by_rule is off' }).to, 'ask');
  const design = PLAIN.replace(/^serves: .*$/m, 'serves: [R9.a]');
  assert.strictEqual(of(design, []).to, 'look');
  const choice = row('Choices', 'CH9', '| ID | Choice | Instead of | Why |\n|---|---|---|---|\n| CH9 | Take a. | b | c |');
  assert.strictEqual(of(choice, []).to, 'look');
  const op = row('Open points', 'OP3', '| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |\n|---|---|---|---|---|---|---|\n| OP3 | Which name? | two fit | decision | a or b | a |  |');
  assert.strictEqual(of(op, [], [word(op, 'nothing', 6)]).to, 'ask', 'a question to them');
  assert.strictEqual(of(PLAIN.replace('| yes | | Met:', '| partly | | Met:'), []).to, 'back');
});

test('R5.o: the setting judgement is off, takes on or paths and groups, ends with by_rule, and no variable sets it', () => {
  const s = defaults();
  assert.strictEqual(s.judgement, 'off');
  assert.deepStrictEqual([{}, s, { ...s, judgement: 'on' }, { ...s, judgement: 'docs/' }, { ...s, judgement: 'on', by_rule: 'off' }].map(merge.judging), [false, false, true, true, false]);
  assert.strictEqual(resolve({ judgement: '!docs/ !group:ER1' }, 'flow.yaml').values.judgement, '!docs/ !group:ER1');
  assert.throws(() => resolve({ judgement: 'yes' }, 'flow.yaml'), /the setting judgement names "yes"/);
  assert.strictEqual(require('../src/node/runner/settings.js').load({ FLOW_JUDGEMENT: 'on' }, {}).judgement, 'off');
});

test('R5.o: what holds a result for the integrator or for a hand in GitHub ends with an answer, a hand-in or one more try', () => {
  const held = (kind) => ({ ...BOT, ...at(4), body: answers.marked(`${kind}it is red.\n\nmore`) });
  assert.deepStrictEqual(merge.stopped([handed(3), held(merge.STUCK)]), { who: 'integrator', why: 'it is red.' });
  assert.strictEqual(merge.stopped([handed(3), held(merge.HAND)]).who, 'person');
  for (const x of [handed(5), rec('output', 'bless', PLAIN, 5), { ...BOT, ...at(5), body: answers.marked(`${merge.ONCE}the merge looks again.`) }]) assert.strictEqual(merge.stopped([handed(3), held(merge.HAND), x]), null);
  assert.strictEqual(merge.waitsFor([handed(3), held(merge.STUCK)]), '', 'it asks the person nothing');
  assert.match(why(base([held(merge.STUCK)])), /^stuck: it is red\./);
});

test('R5.o, R5.aa: look reads a finished result where judgement is on: the commit, the list of what changed and another agent than its worker; a fault takes any agent\'s word, also after the yes', async () => {
  const https = require('../src/node/https.js'), { tmp } = require('./tmp.js'), look = require('../src/commands/look.js');
  const fs = require('node:fs'), path = require('node:path');
  const [real, log, env, said, posted] = [https.fetch, console.log, { ...process.env }, [], []];
  const dir = (text) => { const d = tmp(); fs.mkdirSync(path.join(d, '.git')); fs.writeFileSync(path.join(d, 'flow.yaml'), text); return d; };
  const [on, off] = [dir('judgement: "on"\nvisible: README.md\n'), dir('visible: README.md\n')];
  let state = 'se:wait-output';
  const notes = [yes(PLAIN), claim('session:worker', 2), handed(3)];
  https.fetch = async (url, init) => { if (init.method === 'POST') posted.push(JSON.parse(init.body).body); return { status: 200, ok: true, headers: { get: () => null }, text: async () => JSON.stringify(/comments/.test(url) ? notes : issue(7, [state], { body: PLAIN })) }; };
  const run = (me, ...a) => { Object.assign(process.env, { GH_TOKEN: 'x', GITHUB_ACTIONS: '', CLAUDE_CODE_REMOTE_SESSION_ID: '', CLAUDE_CODE_SESSION_ID: me }); return look.run(['7', '--repo', 'o/r', ...a]); };
  const nothing = ['--found', 'nothing', '--head', SHA, '--evidence', 'It is built as D1 says, and no text changed.', '--changed', 'src/a.js: one function more'];
  const without = (k) => nothing.filter((x, i, all) => x !== k && all[i - 1] !== k);
  console.log = (t) => said.push(t);
  try {
    process.env.FLOW_PROJECT = off;
    await assert.rejects(run('reader', ...nothing), /#7 is wait-output; expected a design that waits/);
    process.env.FLOW_PROJECT = on;
    await run('reader', '--json');
    const gave = JSON.parse(said.pop());
    assert.deepStrictEqual([gave.head, gave.branch, gave.design], [SHA, 'work/ER1.4', undefined]);
    assert.match(gave.ask, /What changed since their yes[\s\S]*matter of taste[\s\S]*You doubt\? Then: seen/);
    await assert.rejects(run('reader', ...without('--changed')), /nothing says what changed; .*remedy: /);
    await assert.rejects(run('reader', ...without('--head')), /waits at a{40}; expected the commit that you have read/);
    await assert.rejects(run('worker', ...nothing), /session:worker worked on this issue itself/);
    assert.deepStrictEqual(posted, []);
    await run('reader', ...nothing);
    const x = c(PLAIN, [...notes, { ...OWNER, ...at(4), body: posted[0] }]);
    assert.strictEqual(got(x).to, 'accept');
    assert.match(posted[0], /\*\*A second agent read the result\*\* \(session:reader, at aaaaaaa\)[\s\S]*What changed:\n\nsrc\/a\.js/);
    state = 'se:output-blessed';
    await assert.rejects(run('reader', ...nothing), /expected a design that waits/);
    await run('worker', '--found', 'fix', '--evidence', 'On Windows it ends with exit 3.');
    assert.match(posted[1], /it has a fault, so it goes back to a worker[\s\S]*exit 3/);
  } finally { https.fetch = real; console.log = log; for (const k of Object.keys(process.env)) if (!(k in env)) delete process.env[k]; Object.assign(process.env, env); }
});

test('R6.a, R6.e: with judgement on each role hears its part of it, and with it off no word', () => {
  const roles = require('../src/roles.js'), text = (role, judgement) => roles.text(roles.how(role, { ...defaults(), judgement }, 'o/r'));
  for (const [role, re] of [['agent', /You find a fault in a finished result that waits/], ['integrator', /a result whose why says that it waits for you/], ['dispatcher', /how many results went in without them/]]) {
    assert.match(text(role, 'on'), re);
    assert.doesNotMatch(text(role, 'off'), re);
  }
});
