// A step of the process as a card (SPEC R2.e, R5.v): made with its result, blessed once, merged with who blessed it. The acts run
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

test('R2.e: only a person lets a step in, and a step sent back is a rework of its output', () => {
  const said = (act, text, by) => ({ id: 1, author_association: 'OWNER', user: { login: 'ann' }, created_at: '2026-12-22T21:08:00Z', body: bless.record({ tab: 'output', act, body: BODY, text, by }) });
  const at = (state, comments) => Object.assign(acts.cardOf(issue(70, [L(state)], { body: BODY })), { comments, answer: answers.newest(comments) });
  assert.strictEqual(merge.judge(at('wait-output', []), { files: [{ file: 'a.go', text: '', whole: '' }], visible: 'x/', branch: true }).to, 'wait');
  const back = at('sent-back', [said('send-back', 'the budget is wrong')]);
  assert.strictEqual(engine.reworkPhase(back), 'build');
  assert.strictEqual(engine.reworkPhase(at('sent-back', [])), 'build');
  assert.ok(bless.standsFor(BODY, answers.newest([said('bless')])));
  assert.ok(!bless.standsFor(BODY.replace('chapter 5 passes', 'chapter 5 fails'), answers.newest([said('bless')])));
});

test('R5.v: Git reads who blessed a merged card and when, and which step it was; the tool writes nobody', () => {
  const git = (message) => spawnSync('git', ['interpret-trailers', '--parse'], { input: message, encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean);
  const yes = { act: 'bless', tab: 'output', c: { user: { login: 'ann' }, created_at: '2026-12-22T21:08:00Z' } };
  const said = (o) => git(`Merge work/gate-5: x\n\nThe output of the card 70, blessed by the person.\n\n${trailers({ body: BODY, id: 'gate-5', seen: true, yes, issue: 'o/r#70', ...o })}`);
  assert.deepStrictEqual(said({}), ['SE-Issue: o/r#70', 'SE-Blessed: ann 2026-12-22T21:08:00Z', 'SE-Step: gate-5']);
  assert.deepStrictEqual(said({ body: '---\nid: A1\nstep: gate-5\n---\n# A1 One\n' }), ['SE-Issue: o/r#70', 'SE-Blessed: ann 2026-12-22T21:08:00Z']);
  assert.deepStrictEqual(said({ yes: { ...yes, by: 'tool' } }), []);
  // The newest checkpoint of each step that names its output; a bless that somebody wrote on the branch is not taken over.
  const mark = (step, hash, more = '') => `SE-Step: ${step}\nSE-Version: 9\nSE-Inputs: i${hash}\n${more}SE-Output: o${hash}\n`;
  const steps = checkpoints([mark('gate-5', 4), `SE-Blessed: eve now\n${mark('5.2', 3, 'SE-Review: the change\n')}`, 'Co-authored-by: Ann <a@x>', mark('gate-5', 2), 'SE-Step: 5.0\nSE-Inputs: i0', mark('5.1', 1), ''].join('\x1e'));
  const blessed = ['SE-Issue: o/r#70', 'SE-Blessed: ann 2026-12-22T21:08:00Z', 'SE-Step: gate-5', 'SE-Inputs: i4', 'SE-Output: o4'];
  const others = ['SE-Step: 5.1', 'SE-Inputs: i1', 'SE-Output: o1', 'SE-Step: 5.2', 'SE-Inputs: i3', 'SE-Output: o3', 'SE-Review: the change'];
  assert.deepStrictEqual(said({ steps }), blessed);
  assert.deepStrictEqual(said({ steps, squash: true }), [...others, ...blessed]);
  assert.deepStrictEqual(said({ steps, squash: true, yes: { ...yes, by: 'tool' } }), [...others, 'SE-Step: gate-5', 'SE-Inputs: i4', 'SE-Output: o4']);
  assert.deepStrictEqual(said({ body: BODY.replace('step: gate-5', 'step: gate-5 and more') }).length, 2);
});
