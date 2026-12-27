// A step of the process as a card (SPEC R2.e, R5.w): made with its result, blessed once, merged with who blessed it. The acts run
// against recorded answers of GitHub, with the real checks.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');

const acts = require('../src/acts.js');
const act = require('../src/node/act.js');
const answers = require('../src/answers.js');
const bless = require('../src/template/bless.js');
const checks = require('../src/template/checks.js');
const engine = require('../src/engine.js');
const merge = require('../src/merge.js');
const template = require('../src/template/index.js');
const { checkpoints, trailers } = require('../src/release-note.js');
const { fake, issue } = require('./fixtures/acts/github.js');

const L = acts.labelOf;
const TIP = 'b'.repeat(40);
const BODY = `---
template: step
step: gate-5
estimate_min: 10
---
# gate-5 The architecture holds

## Versions

| Version | Date | Event | By | What changed |
| --- | --- | --- | --- | --- |
| v1 | 2026-12-22 | Card | | the first report |

## Result

Outcome: chapter 5 is reviewed, and chapter 6 may start.

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| S1 | What is the result? | yes | | the review proposes that chapter 5 passes: ch5/gate/report.md |
| S2 | Does the step pass its checks? | yes | | \`se gate-5\`: committed |

### Open points

| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| OP1 | F12 Cold start is in the backlog | no customer asks | decision | \`it stays\` or \`into the work\` | it stays | |

Bottom line: the reviewer proposes: passed.
`;
const github = (over = {}) => fake({ 'GET branches/work/gate-5': { commit: { sha: TIP } }, 'GET compare/main...work%2Fgate-5': { files: [{ filename: 'ch5/gate/report.md' }] },
  'GET pulls?state=open&head={repo.owner}:work%2Fgate-5': [], 'GET pulls?state=open&head=o:work%2Fgate-5': [], 'POST issues': { id: 9070, number: 70 }, 'POST pulls': { number: 71, html_url: 'https://x/71' }, ...over });
const make = (gh, body = BODY) => act.run(null, 'create', { body, kind: 'step', role: 'agent', built: { local: () => '' } }, { request: gh.request, repo: gh.repo });

test('R2.e: a new step waits for the bless of its output at once, with its pull request and its commit', async () => {
  const gh = github();
  const out = await make(gh);
  assert.deepStrictEqual([out.to, out.number, out.branch], ['wait-output', 70, 'work/gate-5']);
  const [made, pull, said] = gh.writes();
  assert.deepStrictEqual(made.body.labels, ['se:package', L('wait-output')]);
  assert.match(pull.body.body, /^Step: #70\.\n/);
  assert.deepStrictEqual([pull.body.head, said.path], ['work/gate-5', 'issues/70/comments']);
  assert.strictEqual(merge.handedHead([{ author_association: 'OWNER', body: said.body.body }]), TIP);
  const card = acts.cardOf(issue(70, [L('wait-output')], { body: BODY, title: 'gate-5 The architecture holds' }));
  assert.deepStrictEqual(template.problems(card), []);
  assert.deepStrictEqual(checks.bottomLine(checks.workItem(BODY), 'implementation').questions.map((q) => q.id), ['OP1']);
});

test('R2.e: a step with no work on its branch, with no id, or with a gap writes nothing', async () => {
  for (const [gh, body, why] of [
    [github({ 'GET compare/main...work%2Fgate-5': { files: [] } }), BODY, /holds no work/],
    [github({ 'GET branches/work/gate-5': undefined }), BODY, /404|no recorded answer/],
    [github(), BODY.replace('# gate-5 The', '# The'), /no id.*remedy/],
    [github(), BODY.replace('step: gate-5\n', '').replace(/\| S2 .*\n/, ''), /metadata step[\s\S]*row S2/],
  ]) {
    await assert.rejects(make(gh, body), why);
    assert.deepStrictEqual(gh.writes(), []);
  }
});

test('R2.e: only a person lets a step in that does not say otherwise, and a step sent back is a rework of its output', () => {
  const said = (act, text, by) => ({ id: 1, author_association: 'OWNER', user: { login: 'ann' }, created_at: '2026-12-22T21:08:00Z', body: bless.record({ tab: 'output', act, body: BODY, text, by }) });
  const at = (state, comments) => Object.assign(acts.cardOf(issue(70, [L(state)], { body: BODY })), { comments, answer: answers.newest(comments) });
  assert.strictEqual(merge.judge(at('wait-output', []), { files: [{ file: 'a.go', text: '', whole: '' }], visible: 'x/', branch: true }).to, 'wait');
  const back = at('sent-back', [said('send-back', 'the budget is wrong')]);
  assert.strictEqual(engine.reworkPhase(back), 'build');
  assert.strictEqual(engine.reworkPhase(at('sent-back', [])), 'build');
  assert.ok(bless.standsFor(BODY, answers.newest([said('bless')])));
  assert.ok(!bless.standsFor(BODY.replace('chapter 5 passes', 'chapter 5 fails'), answers.newest([said('bless')])));
});

test('R5.w: Git reads who blessed a merged card and when, and which step it was; the tool writes nobody', () => {
  const git = (message) => spawnSync('git', ['interpret-trailers', '--parse'], { input: message, encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean);
  const yes = { act: 'bless', tab: 'output', c: { user: { login: 'ann' }, created_at: '2026-12-22T21:08:00Z' } };
  const said = (o) => git(`Merge work/gate-5: x\n\nThe output of the card 70, blessed by the person.\n\n${trailers({ body: BODY, id: 'gate-5', seen: true, yes, issue: 'o/r#70', pressed: true, ...o })}`);
  assert.deepStrictEqual(said({}), ['SE-Issue: o/r#70', 'SE-Blessed: ann 2026-12-22T21:08:00Z', 'SE-Blessed-By: person', 'SE-Step: gate-5']);
  assert.deepStrictEqual(said({ body: '---\nid: A1\nstep: gate-5\n---\n# A1 One\n' }), ['SE-Issue: o/r#70', 'SE-Blessed: ann 2026-12-22T21:08:00Z']);
  // A step says whose word it was; every other issue has the lines that it had, whoever wrote its yes.
  const whose = (o) => said({ yes: { ...yes, ...o } }).filter((l) => l.startsWith('SE-Blessed-By')).join();
  const app = { c: { ...yes.c, performed_via_github_app: { slug: 'claude' } } };
  assert.deepStrictEqual([whose({}), whose({ by: 'session' }), whose(app), whose({ c: { ...yes.c, user: { login: 'x[bot]', type: 'Bot' } } })], ['SE-Blessed-By: person', ...Array(3).fill('SE-Blessed-By: session')]);
  assert.deepStrictEqual(said({ body: '---\nid: A1\nstep: gate-5\n---\n# A1 One\n', yes: { ...yes, by: 'session' } }), ['SE-Issue: o/r#70', 'SE-Blessed: ann 2026-12-22T21:08:00Z']);
  assert.deepStrictEqual(said({ yes: { ...yes, by: 'tool' } }), []);
  assert.deepStrictEqual(said({ pressed: false }), ['SE-Issue: o/r#70', 'SE-Blessed: ann 2026-12-22T21:08:00Z', 'SE-Step: gate-5'], 'a press for another text is not said to be theirs');
  // The newest checkpoint of each step that names its output; a bless that somebody wrote on the branch is not taken over.
  const mark = (step, hash, more = '') => `SE-Step: ${step}\nSE-Version: 9\nSE-Inputs: i${hash}\n${more}SE-Output: o${hash}\n`;
  const steps = checkpoints([mark('gate-5', 4), `SE-Blessed: eve now\n${mark('5.2', 3, 'SE-Review: the change\n')}`, 'Co-authored-by: Ann <a@x>', mark('gate-5', 2), 'SE-Step: 5.0\nSE-Inputs: i0', mark('5.1', 1), ''].join('\x1e'));
  const blessed = ['SE-Issue: o/r#70', 'SE-Blessed: ann 2026-12-22T21:08:00Z', 'SE-Blessed-By: person', 'SE-Step: gate-5', 'SE-Inputs: i4', 'SE-Output: o4'];
  const others = ['SE-Step: 5.1', 'SE-Inputs: i1', 'SE-Output: o1', 'SE-Step: 5.2', 'SE-Inputs: i3', 'SE-Output: o3', 'SE-Review: the change'];
  assert.deepStrictEqual(said({ steps }), blessed);
  assert.deepStrictEqual(said({ steps: [{ step: 'gate-5', inputs: 'late', output: 'late' }, ...steps], at: steps }).slice(-2), ['SE-Inputs: i4', 'SE-Output: o4'], 'the evidence of the commit that they pressed for');
  assert.deepStrictEqual(said({ steps, squash: true }), [...others, ...blessed]);
  assert.deepStrictEqual(said({ steps, squash: true, yes: { ...yes, by: 'tool' } }), [...others, 'SE-Step: gate-5', 'SE-Inputs: i4', 'SE-Output: o4']);
  assert.deepStrictEqual(said({ body: BODY.replace('step: gate-5', 'step: gate-5 and more') }).length, 2);
});

test('R5.o, R2.e: a step takes only the own yes of the person; every other issue, and a step that needs no yes, go on as before', () => {
  const { yesOf } = require('../src/node/covered.js');
  const say = (more, by) => ({ id: 2, author_association: 'OWNER', user: { login: 'ann' }, created_at: '2026-12-22T21:08:00Z', body: bless.record({ tab: 'output', act: 'bless', body: BODY, by, text: 'They said "yes, #70 is good".' }), ...more });
  const handed = { id: 1, author_association: 'OWNER', user: { login: 'ann' }, created_at: '2026-12-22T20:00:00Z', body: `Handed in (wait-output).${merge.headMark(TIP)}` };
  const step = (yes, body = BODY) => ({ ...acts.cardOf(issue(70, [L('done')], { body })), comments: [handed, yes] });
  const app = { performed_via_github_app: { slug: 'claude' } };
  assert.strictEqual(yesOf(step(say({}))).head, TIP);
  for (const yes of [say({}, 'session'), say(app)]) assert.match(yesOf(step(yes)).why, /takes only your own/);
  const goesOn = { ...say({}, 'tool'), id: 3, body: bless.record({ tab: 'output', act: 'bless', body: BODY, by: 'tool', stands: 2 }) };
  assert.match(yesOf({ ...step(say({}, 'session')), comments: [handed, say({}, 'session'), goesOn] }).why, /takes only your own/, 'the tool goes on with the yes of a session');
  // The three ways past it that SE's readers found, and two more.
  const press = say({ created_at: '2026-12-22T21:08:00Z', updated_at: '2026-12-22T21:08:00Z' });
  assert.strictEqual(yesOf(step(press)).head, TIP);
  assert.strictEqual(yesOf({ ...step(press), comments: [handed, press, { ...goesOn, ...app }] }).head, TIP, 'it names a press for this very text');
  const words = { ...press, body: bless.record({ tab: 'output', act: 'bless-with-changes', body: BODY, text: 'Good. Tell me when it is in.' }) };
  assert.match(yesOf({ ...step(words), comments: [handed, words] }).why, /newest answer is no yes/, 'its words are not settled yet');
  assert.strictEqual(yesOf({ ...step(words), comments: [handed, words, goesOn] }).head, TIP, 'a press with words, settled by the tool');
  const no = { ...press, body: bless.record({ tab: 'output', act: 'send-back', body: BODY, text: 'No.' }) }, plain = { ...goesOn, body: bless.record({ tab: 'output', act: 'bless', body: BODY, by: 'tool' }) };
  const older = { ...press, body: bless.record({ tab: 'output', act: 'bless', body: `${BODY}\nMore.` }) };
  for (const [name, all, why] of [['no press at all', [handed, plain], /takes only your own/], ['it names none', [handed, press, plain], /takes only your own/], ['it names a send back', [handed, no, goesOn], /takes only your own/],
    ['it names a press for another text', [handed, older, goesOn], /its text has changed/], ['a red check came between', [handed, press, { ...say({}), id: 9, body: bless.record({ tab: 'output', act: 'send-back', body: BODY, by: 'tool' }) }, goesOn], /takes only your own/]]) assert.match(yesOf({ ...step(press), comments: all.map((c) => ({ ...c, ...(c === goesOn || c === plain ? app : {}) })) }).why, why, name);
  assert.match(yesOf({ ...step(press), comments: [handed, press, { ...handed, id: 4, body: `Handed in (wait-output).${merge.headMark('c'.repeat(40))}` }, goesOn] }).why, /handed in again since/, 'the tool goes on with a press over a rework');
  for (const other of [BODY.replace('step: gate-5', 'step: gate-6'), BODY.replace('estimate_min: 10', 'estimate_min: 10\nwith_person: true'), BODY.replace('The architecture holds', 'Another title')]) assert.match(yesOf(step(press, other)).why, /its text has changed since/, 'the front matter and all the rest');
  assert.match(yesOf(step({ ...press, updated_at: '2026-12-22T22:00:00Z' })).why, /was changed after/, 'an old press that somebody made fit');
  // A comment that was changed since the press: a send back that is none any more, or the hand-in that they read.
  const later = '2026-12-22T23:00:00Z', plainWord = { ...say({}), id: 6, body: 'x', created_at: '2026-12-22T21:30:00Z' };
  assert.strictEqual(yesOf({ ...step(press), comments: [handed, press, { ...plainWord, updated_at: plainWord.created_at }] }).head, TIP, 'a plain word changes nothing');
  for (const all of [[handed, press, { ...plainWord, updated_at: later }], [{ ...handed, updated_at: later }, press]]) assert.match(yesOf({ ...step(press), comments: all }).why, /changed since your yes/);
  assert.strictEqual(yesOf({ ...step(press), comments: [{ ...plainWord, created_at: '2026-12-22T19:00:00Z', updated_at: '2026-12-22T19:30:00Z' }, handed, press] }).head, TIP, 'one that was changed before it');
  const gate = { ...plainWord, author_association: 'NONE', user: { login: 'github-actions[bot]' }, updated_at: later };
  assert.strictEqual(yesOf({ ...step(press), comments: [handed, press, { ...gate, body: 'Template check: the body passes.' }] }).head, TIP, 'the gate changes its own comment');
  assert.match(yesOf({ ...step(press), comments: [handed, press, gate] }).why, /changed since your yes/, 'and nobody else changes one of the bot');
  // `bless: no` that came after the press: the step needs no yes, and nobody says that this one was theirs.
  const free = BODY.replace('step: gate-5', 'step: gate-6\nbless: no');
  assert.deepStrictEqual([merge.notOwn(step(press, free)), !!merge.notPressed(step(press, free)), !!merge.notPressed(step({ ...press, body: bless.record({ tab: 'output', act: 'bless', body: free }) }, free))], ['', true, false]);
  const needs = (body, yes) => !!merge.notOwn({ body, comments: [yes] });
  assert.deepStrictEqual([needs(BODY, say(app)), needs(BODY.replace('step: gate-5', 'step: gate-5\nbless: no'), say(app)), needs('---\ntemplate: work-item\nstep: gate-5\n---\n# X', say({}, 'session'))], [true, false, false]);
  const asks = { merge: 'on', visible: 'x/' };
  const back = { ...say({}), id: 5, body: bless.record({ tab: 'output', act: 'send-back', body: BODY, by: 'tool', rows: bless.rowsOf(BODY) }) };
  assert.strictEqual(merge.yesBefore({ ...acts.cardOf(issue(70, [L('wait-output')], { body: BODY })), comments: [handed, press, back] }, asks), null, 'nobody tells them that their yes stands');
});

// ---------- a step before its result ----------
const { mk, world } = require('./helpers.js');
const pull = require('../src/pull.js');
const steps = require('../src/steps.js');
const defaults = require('../src/settings.js').defaults();
const { stands } = require('../src/stands.js');
const todo = (step, more = '') => `---\ntemplate: step\nstep: ${step}\nestimate_min: 10\n${more}---\n# ${step} Write it\n\n## Work\n\nWrite the chapter.\n`;
const OWNER = { author_association: 'OWNER', user: { login: 'ann' } };
const create = (gh, body) => act.run(null, 'create', { body, kind: 'step', role: 'agent', settings: defaults, built: { local: () => '' } }, { request: gh.request, repo: gh.repo });

test('R2.e: a step without its result is ready, and has no branch and no pull request', async () => {
  const gh = github();
  const out = await create(gh, todo('5.1'));
  assert.deepStrictEqual([out.to, out.branch, out.pull], ['ready', null, undefined]);
  assert.deepStrictEqual(gh.writes().map((c) => [c.path, c.body.labels]), [['issues', ['se:package']]]);
  assert.deepStrictEqual(template.problems(mk(70, [], { body: todo('5.1') })), []);
  await assert.rejects(create(github(), todo('5.1').replace('## Work', '## Results')), /extra section "## Results"/, 'a result with another name is no step to do');
});

test('R2.e, R3.b: the first four chapters are done with the person, whatever the text says; a later step where it says so', async () => {
  for (const [step, more, marked] of [['4.2', '', true], ['gate-3', 'bless: no\n', true], ['5.1', '', false], ['5.1', 'with_person: true\n', true]]) {
    const gh = github();
    await create(gh, todo(step, more));
    assert.strictEqual(gh.writes()[0].body.labels.includes('se:with-person'), marked, step + more);
  }
  assert.strictEqual(steps.withYou(todo('4.2'), { person_chapters: 0 }), false, 'the project sets how far');
});

test('R2.e: after links to the open issue of the step it names, also past the first hundred, and a name with no open step is refused', async () => {
  const open = [...Array.from({ length: 100 }, (_, i) => issue(200 + i, [], { body: 'x' })), issue(12, [], { body: todo('5.0') }), issue(13, [], { body: todo('5.10') })];
  const list = (n) => `GET issues?state=open&labels=se%3Apackage&per_page=100&page=${n}`;
  const gh = github({ [list(1)]: open.slice(0, 100), [list(2)]: open.slice(100), 'GET issues/12': open[100] });
  const out = await create(gh, todo('5.1', 'after: ["5.0"]\n'));
  assert.deepStrictEqual(out.behind, ['#12']);
  assert.deepStrictEqual(gh.writes().pop(), { method: 'POST', path: 'issues/70/dependencies/blocked_by', body: { issue_id: 9012 } });
  const none = github({ [list(1)]: open.slice(100) });
  await assert.rejects(create(none, todo('5.2', 'after: [5.1]\n')), /after names the step "5\.1", and no open issue has it.*remedy/);
  assert.deepStrictEqual(none.writes(), []);
});

test('R2.e: a step is pulled into its build with no design; its branch begins with its name, and a claim that ends keeps the branch', async () => {
  const gh = fake({ 'GET git/ref/heads/work/5.1': { status: 404 }, 'GET git/ref/heads/main': { object: { sha: 'm' } }, 'GET git/commits/m': { tree: { sha: 't' } }, 'POST git/commits': { sha: 'c' }, 'POST issues/7/comments': { id: 5, created_at: '2026-12-22T10:00:00Z' }, 'GET issues/7': issue(7, [], { body: todo('5.1') }) });
  const card = acts.cardOf(issue(7, [], { body: todo('5.1'), title: '5.1 Write it' }));
  const s = acts.steps(card, 'pull', { role: 'agent', comments: [], owner: 'session:a' });
  assert.deepStrictEqual([s.to, s.branch], ['build', 'work/5.1']);
  await acts.perform(s.steps, gh.request, { repo: gh.repo });
  assert.match(gh.calls.find((c) => c.path === 'git/commits').body.message, /^5\.1: step 5\.1 \(#7\)\n$/);
  const held = acts.cardOf(issue(7, ['se:build'], { body: todo('5.1') }));
  const ends = acts.steps(held, 'lease ends', { comments: [], note: 'x' });
  assert.strictEqual(ends.to, 'ready');
  assert.ok(!ends.steps.some((x) => /git/.test(x.path)), 'the branch stays');
  assert.strictEqual(acts.steps(acts.cardOf(issue(8, ['se:build'])), 'lease ends', { comments: [], note: 'x' }).to, 'input-blessed', 'another card goes back as before');
  assert.strictEqual(acts.steps(acts.cardOf(issue(8, [])), 'pull', { role: 'agent', comments: [] }).to, 'design');
});

const queue = (cards, role = 'agent') => pull.order({ role, ...world(cards) });
test('R3.b: nobody is given a step with the person, also after a send back; a claim by its number works, and a round starts nothing for it', () => {
  const said = [{ ...OWNER, id: 1, created_at: '2026-12-22T21:08:00Z', body: bless.record({ tab: 'output', act: 'send-back', body: todo('5.3'), text: 'x' }) }];
  const cards = [mk(1, [], { body: todo('4.1') }), mk(2, ['se:with-person'], { body: todo('5.2') }), mk(3, ['se:sent-back', 'se:with-person'], { body: todo('5.3'), comments: said }), mk(4, [], { body: todo('5.4') }), mk(5, ['se:with-person'])];
  for (const role of ['agent', 'person']) {
    const o = role === 'person' ? pull.order({ role, queue: 'work', ...world(cards) }) : queue(cards, role);
    assert.deepStrictEqual(o.order.map((x) => x.card.number).sort(), [4, 5], role);
    assert.deepStrictEqual(o.held.filter((h) => h.held.id === 'with_person').map((h) => h.card.number), [1, 2, 3]);
  }
  assert.strictEqual(queue(cards).order.find((x) => x.card.number === 4).move.to, 'build');
  const { propose } = require('../src/node/runner/propose.js');
  const p = propose({ ...world(cards), settings: { ...defaults } });
  assert.ok(!JSON.stringify(p).match(/"number":[123]\b/), 'no box for it');
  assert.strictEqual(acts.steps(cards[0], 'pull', { role: 'agent', comments: [], only: defaults }).to, 'build', 'a claim by its number');
  assert.throws(() => acts.steps(cards[3], 'pull', { role: 'agent', comments: [], only: defaults }), /#4 is no step that is done with the person/);
  assert.match(stands(cards[0], defaults), /^It is a step with you\. Say in your session/);
  assert.strictEqual(stands(mk(1, [], { body: todo('4.1'), blockedBy: [9] }), defaults), '', 'it waits for the step before it');
});

test('R2.e: a hand-in keeps who does the step and whether it needs a bless, and brings the result; no `where` holds its files', async () => {
  const was = todo('gate-5');
  const card = acts.cardOf(issue(70, ['se:build'], { body: was, title: 'gate-5 x' }));
  const push = (body, gh = github()) => acts.perform(acts.steps(card, 'push', { role: 'agent', body, comments: [], built: { local: () => '' } }).steps, gh.request, { repo: gh.repo }).then(() => gh.writes());
  for (const [body, why] of [[BODY.replace('step: gate-5', 'step: gate-5\nbless: no'), /front matter bless was "" and is "no"/], [BODY.replace('step: gate-5', 'step: gate-6'), /front matter step was "gate-5" and is "gate-6"/], [was.replace('Write the', 'Wrote the'), /chapter "Result" is missing/]]) {
    assert.throws(() => acts.steps(card, 'push', { role: 'agent', body, comments: [] }), why);
  }
  const writes = await push(BODY);
  assert.ok(writes.some((c) => c.path === 'issues/70/labels' && c.body.labels.includes(L('wait-output'))));
  assert.doesNotMatch(JSON.stringify(writes), /changes the text the person blessed/);
});

test('R5.o: a step that says bless: no goes in with green checks; the mark, a question, a red row, a send back and by_rule hold it, and nobody is named as who blessed', () => {
  const free = BODY.replace('step: gate-5', 'step: gate-5\nbless: no').replace(/### Open points[\s\S]*?(?=Bottom line)/, '');
  const at = (body, comments = [], labels = []) => mk(70, ['se:wait-output', ...labels], { body, comments });
  const files = [{ file: 'ch5/report.md', text: '+x', whole: 'x' }];
  const to = (card, o) => { const j = merge.judge(card, { files, visible: 'ch5/', branch: true, settings: defaults, ...o }); return `${j.to}: ${j.why}`; };
  assert.strictEqual(to(at(free)), 'accept: ');
  assert.strictEqual(to(at(free), { visible: '' }), 'accept: ', 'what it changes asks nobody');
  for (const file of ['.flow/flow.html', '.github/workflows/check.yml']) assert.match(to(at(free), { files: [{ file, text: '+x', whole: 'x' }] }), /^wait: a person may see what it changes/, 'what runs with the rights of the tool waits always');
  assert.match(to(at(free.replace('\nbless: no', ''))), /^wait: .*the person blesses its result/);
  assert.match(to(at(free, [], ['se:with-person']), { marked: 'tool' }), /^wait: .*with-person/);
  assert.match(to(at(free.replace('step: gate-5', 'step: gate-4'))), /^wait: .*with-person/, 'the first four chapters');
  assert.match(to(at(BODY.replace('step: gate-5', 'step: gate-5\nbless: no'))), /^wait: OP1 asks the person/);
  const red = free.replace('its checks? | yes', 'its checks? | no');
  assert.match(to(at(red)), /^back: S2/);
  assert.match(to(at(free), { byRule: 'the setting by_rule is off' }), /^wait: the setting by_rule/);
  assert.match(to(at(free, [{ ...OWNER, id: 1, body: bless.record({ tab: 'output', act: 'send-back', body: free, text: 'x' }) }])), /^wait: the person sent it back/);
  const on = { ...defaults, visible: '' };
  assert.deepStrictEqual([merge.moves(at(free), on), merge.mayMove(at(free), on), merge.moves(at(BODY), on)], [true, true, false], 'the round looks at it');
  assert.strictEqual(trailers({ body: free, id: 'gate-5', yes: { act: 'bless', by: 'tool', c: { user: { login: 'github-actions[bot]' } } }, issue: 'o/r#70' }), '');
});
