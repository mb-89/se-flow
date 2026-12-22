// The one reader of the answers in a card's comments (src/answers.js, SPEC R5.a, R3.f): the guard, the claim, the end of
// a claim and the page's proof say the same of the same comments, and only a trusted writer counts.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const acts = require('../src/acts.js');
const answers = require('../src/answers.js');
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

test('R5.a, R5.o: a comment that the tool wrote with the token of a person is no word of theirs, by its mark; a person\'s is, whatever its first words', async () => {
  const merge = require('../src/merge.js');
  const act = require('../src/node/act.js');
  const { issue, fake, body } = require('./fixtures/acts/github.js');
  const owner = (text, i) => ({ id: i, body: text, author_association: 'OWNER', user: { login: 'person' }, created_at: `2026-12-22T0${i}:00:00Z` });
  // What a session writes with the token of the person: a refused hand-in, a hand-in, a claim and its end.
  const wrote = async (label, name, o, notes = []) => {
    const gh = fake({ 'GET issues/7': issue(7, [label]), 'GET issues/7/comments?per_page=100&page=1': notes });
    await act.run(7, name, { role: 'agent', ...o }, { request: gh.request, repo: gh.repo, env: { CLAUDE_CODE_REMOTE_SESSION_ID: 'cse_a' } }).catch(() => {});
    return gh.writes().filter((c) => c.method === 'POST' && /comments$/.test(c.path)).map((c) => c.body.body);
  };
  const claim = owner('Claimed by a worker session (design).\n\n<!-- flow:claim {"owner":"session:session_a"} --' + '>', 1);
  const texts = [
    ...await wrote('se:design', 'push', { body: body.replace(/^\*\*Bottom line.*$/gm, '').replace(/^Bottom line: .*$/gm, '') }, [claim]),
    ...await wrote('se:design', 'push', { body }, [claim]), ...await wrote('', 'pull', {}), ...await wrote('se:design', 'lease ends', { role: 'tool', owner: 'session:session_a', note: 'Released: it stops (session:session_a). The card is back in its queue.' }, [claim]),
  ];
  assert.strictEqual(texts.length, 4, JSON.stringify(texts.map((t) => t.slice(0, 60))));
  const back = (i) => ({ ...owner(require('../src/template/bless.js').record({ tab: 'output', act: 'send-back', by: 'tool', body, text: 'x' }), i), user: { login: 'github-actions[bot]' }, author_association: 'NONE' });
  for (const t of texts) {
    assert.ok(answers.ofTool(owner(t, 2)), t);
    assert.strictEqual(merge.tries([back(1), owner(t, 2), back(3)]), 2, t.slice(0, 60));
  }
  for (const t of ['Released the brake: go on.', 'Handed in to me by mistake, redo it.', 'Claimed by nobody? Then try again.']) assert.strictEqual(merge.tries([back(1), owner(t, 2), back(3)]), 1, t);
});
