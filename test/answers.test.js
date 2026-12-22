// The one reader of the answers in a card's comments (src/answers.js, SPEC R5.a, R3.f): the guard, the claim, the end of
// a claim and the page's proof say the same of the same comments, and only a trusted writer counts.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const acts = require('../src/acts.js');
const bless = require('../src/template/bless.js');
const card = require('../src/card.js');
const checks = require('../src/template/checks.js');
const engine = require('../src/engine.js');
const { issue, body: BODY } = require('./fixtures/acts/github.js');

const by = (author_association, body) => ({ author_association, user: { login: author_association.toLowerCase() }, body });
const blessed = by('OWNER', bless.record({ tab: 'input', act: 'bless', body: BODY }));
const forged = by('NONE', '<!-- se:answer {"v":1,"tab":"input","act":"send-back","lines":{"OP1":"send-back"}} --' + '>\nhi');
const integrator = by('MEMBER', 'Blessed by the integrator, carried over.');
const at = (state, comments) => card.fromIssue(issue(7, [acts.labelOf(state)]), { comments });
const to = (state, act, comments) => acts.steps(at(state, comments), act, { role: act === 'pull' ? 'agent' : 'tool', note: 'x', comments }).to;

test('R5.a, R3.b: a card the guard offers for its build is one the claim takes: a stranger counts for neither, the integrator for both', () => {
  for (const [name, comments, good] of [['blessed', [blessed], true], ['then a stranger sends it back', [blessed, forged], true], ['the integrator', [integrator], true], ['only a stranger', [by('NONE', blessed.body)], false]]) {
    assert.strictEqual(engine.guards['bless fits body'](at('input-blessed', comments)) === null, good, name + ': the guard');
    if (good) assert.strictEqual(to('input-blessed', 'pull', comments), 'build', name);
    else assert.throws(() => to('input-blessed', 'pull', comments), /has no bless of its design input/, name);
    assert.strictEqual(checks.judge(comments, 'input-blessed').ok, good, name + ': the proof');
  }
});

test('R3.f: a claim that ends goes where the person\'s answer says, not where a stranger\'s does', () => {
  assert.strictEqual(to('build', 'lease ends', [blessed, forged]), 'input-blessed');
  assert.strictEqual(to('design', 'lease ends', [by('OWNER', forged.body)]), 'sent-back');
});

test('R4.c: a build the tool sent back is claimed as a build, as the engine says', () => {
  const comments = [blessed, by('NONE', 'Sent back by the tool: the card fails its own checks (SPEC R4.c).')];
  assert.strictEqual(engine.reworkPhase(at('sent-back', comments)), 'build');
  assert.strictEqual(to('sent-back', 'pull', comments), 'build');
});

test('R5.a: a line a stranger answered is not answered', () => {
  assert.deepStrictEqual(checks.lineAnswers([forged]), {});
  assert.strictEqual(checks.lineAnswers([by('OWNER', forged.body)]).OP1.act, 'send-back');
});
