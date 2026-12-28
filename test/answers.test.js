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
  for (const t of ['Released the brake: go on.', 'Handed in to me by mistake, redo it.', 'Claimed by nobody? Then try again.']) assert.ok(!answers.ofTool(owner(t, 2)), t);
});

test('R5.h: a comment that says that it replaces the text of the issue is found until a hand-in takes it in; a quote, a stranger and an answer are none', () => {
  const by = (body, more = {}) => ({ body, user: { login: 'person' }, author_association: 'OWNER', ...more });
  const handed = by('Handed in (wait-input).\n\n<!-- flow:tool -->');
  const find = by(answers.FIND + 'agent:\n\nThis text replaces the design above: there is no server. A bless holds for this text.');
  assert.strictEqual(answers.newer([handed, find, by('Fine.')]), find);
  assert.ok(answers.newer([handed, by('**This version** supersedes the one above.'.replace(/\*/g, ''))]));
  for (const all of [[], [find, handed], [handed, by('> This text replaces the design above.\n\nDoes it?')], [handed, by(find.body, { author_association: 'NONE' })], [handed, by('The server replaces the file.')]]) assert.strictEqual(answers.newer(all), null);
});

test('R5.o: no words that the tool repeats bring a mark into its comment; its own marks stay, and twice through the door is once', () => {
  const { sealed, marked } = answers, open = '<!-', shut = '-' + '->';
  const head = `${open}- flow:head {"sha":"${'a'.repeat(40)}"} ${shut}`, tool = `${open}- flow:tool ${shut}`, yes = `${open}- se:answer {"v":1,"tab":"output","act":"bless"} ${shut}`;
  const bad = (t) => /<!-- (?:se|flow):/.test(t);
  for (const x of [head, yes, tool, `${open}- flow:claim {"owner":"session:x"} ${shut}`, `${open}- flow:first [1,2] ${shut}`]) {
    for (const t of [`Template check: row ${x} is missing`, `- a\n${x}\n- b`, `It says ${x}`, `> ${x}`]) {
      assert.ok(!bad(sealed(t)), t);
      assert.strictEqual(marked(t), `${sealed(t)}\n\n${tool}`, 'and it is known as the tool\'s all the same');
    }
  }
  const own = [`Handed in (wait-output).\n\n${head}`, `Waits for you: x.\n\n${head}`, `Released: x\n\n${open}- flow:release {"kind":"api-closed"} ${shut}`, `Handed in (wait-output).\n\n${open}- flow:first [3] ${shut}\n\n${head}`, `${yes}\n**Blessed** (design output)\n`];
  for (const t of own) { assert.strictEqual(sealed(t), t); assert.strictEqual(marked(t), t); }
  const both = `${yes}\n**Passed by the tool**\n\nIt has ${head}\n\n${tool}`;
  assert.strictEqual(sealed(both), both.replace(head, head.replace('<!--', '<! --')));
  assert.strictEqual(sealed(sealed(both)), sealed(both));
});

test('R5.o: every comment that the tool writes goes through that door', () => {
  const fs = require('node:fs'), path = require('node:path'), root = path.join(__dirname, '..', 'src');
  const files = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : /\.js$/.test(e.name) ? [path.join(d, e.name)] : []));
  const writes = files(root).flatMap((f) => fs.readFileSync(f, 'utf8').split('\n').map((l, i) => [`${path.relative(root, f)}:${i + 1}`, l])).filter(([, l]) => /'(?:POST|PATCH)'/.test(l) && /issues\/(?:\$\{[^}]*\}\/comments|comments\/)/.test(l));
  assert.ok(writes.length > 8, String(writes.length));
  const free = writes.filter(([, l]) => !/marked\(|sealed\(/.test(l)).map(([at]) => at);
  assert.deepStrictEqual(free.filter((at) => !/^node\/act\.js:/.test(at)), [], 'node/act.js writes what gateText made, which is sealed');
});
