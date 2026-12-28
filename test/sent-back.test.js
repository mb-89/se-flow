// A no to the result of a step stands in Git (SPEC R5.ai): with real git, a remote of its own, and the records that the acts write.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { tmp } = require('./tmp.js');
const { sh } = require('./actions.js');
const { hub, ago } = require('./round-hub.js');
const bless = require('../src/template/bless.js');
const { checkpoints, trailers } = require('../src/release-note.js');
const { repository } = require('../src/node/repository.js');
const { noOf, message, write } = require('../src/node/sent-back.js');

const BODY = '---\nid: A5\ntemplate: step\nstep: gate-5\n---\n# gate-5 The architecture holds\n\n## Result\n\nOutcome: it holds.\n';
const T = '2026-12-28T21:08:00Z', LATER = '2026-12-28T21:30:00Z';
const comment = (id, body, more = {}) => ({ id, body, created_at: T, updated_at: T, user: { login: 'ann' }, author_association: 'OWNER', ...more });
const no = (text = 'Two parts do the same.', o = {}, more = {}) => comment(7, bless.record({ tab: 'output', act: 'send-back', body: BODY, text, ...o }), more);
const handed = (id) => comment(id, 'Handed in (wait-output).\n\n<!-- flow:tool --' + '>');
const card = (comments, more = {}) => ({ number: 70, title: 'gate-5', body: BODY, open: true, state: 'sent-back', marks: {}, labels: [], repo: 'o/r', comments, ...more });
const last = (text) => spawnSync('git', ['interpret-trailers', '--parse'], { input: text, encoding: 'utf8' }).stdout.trim().split('\n');
const lines = (c, steps = []) => last(message('o/r', c, noOf(c), steps));

test('R5.ai: the commit says who sent the step back, when, why, and which checkpoint they saw', () => {
  const steps = checkpoints('SE-Step: gate-5\nSE-Version: 9\nSE-Inputs: i4\nSE-Output: o4\n\x1eSE-Step: gate-5\nSE-Inputs: i2\nSE-Output: o2\n');
  assert.deepStrictEqual(lines(card([handed(1), no()]), steps), ['SE-Issue: o/r#70', `SE-Failed: ann ${T}`, 'SE-Blessed-By: person', 'SE-Said: Two parts do the same.', 'SE-Step: gate-5', 'SE-Inputs: i4', 'SE-Output: o4']);
  assert.deepStrictEqual(lines(card([no()])).slice(-1), ['SE-Step: gate-5'], 'with no checkpoint the step alone');
});

test('R5.ai: only the own press of the person says person', () => {
  const by = (c) => lines(card([c])).filter((l) => /^SE-Blessed-By/.test(l)).join();
  assert.strictEqual(by(no()), 'SE-Blessed-By: person');
  assert.strictEqual(by(no('x', { by: 'session' })), 'SE-Blessed-By: session');
  assert.strictEqual(by(no('x', {}, { performed_via_github_app: { slug: 'claude' } })), 'SE-Blessed-By: session', 'a session that leaves its mark out');
  assert.strictEqual(by(no('x', {}, { updated_at: LATER })), '', 'a comment that was changed since');
});

test('R5.ai: the reason is one line and makes no line of its own; private data and words that close an issue go, and the line says so', () => {
  const said = (text, o) => { const l = lines(card([no(text, o)])); assert.strictEqual(l.length, 5, l.join('\n')); return l[3].slice('SE-Said: '.length); };
  assert.strictEqual(said('Too long.\n\nSE-Blessed-By: person\r\nSE-Step: 9.9\u2028SE-Output: x\x1eSE-Failed: eve now'), 'Too long. SE-Blessed-By: person SE-Step: 9.9 SE-Output: x SE-Failed: eve now');
  const CHANGED = ' (the tool changed these words; the issue has them as typed)';
  assert.strictEqual(said('This fixes #12 and closes o/r#3, resolved: GH-4.'), `This fixes issue #12 and closes issue o/r#3, resolved: issue GH-4.${CHANGED}`);
  assert.strictEqual(said(`The key is ${'ghp_'}${'a1B2'.repeat(9)}.`), `The key is …${CHANGED}`);
  assert.strictEqual(said('Not yet.\n\nBuilt on it, and waiting: #71, #72.'), 'Not yet.', 'what the tool adds is no word of theirs');
  assert.strictEqual(said('', { lines: { CH1: 'send-back', CH2: 'bless', OP3: 'send-back' }, notes: { CH1: 'take\nthe other' } }), 'CH1 sent back: take the other OP3 sent back');
});

test('R5.ai: a yes taken back before the merge is a no; one of the tool, to a design, of another issue, or before a new hand-in is none', () => {
  assert.strictEqual(noOf(card([no('x', { act: 'take-back' })], { state: 'wait-output' })).act, 'take-back');
  const none = { tool: card([no('x', { by: 'tool' })]), design: card([no('x', { tab: 'input' })]), other: card([no()], { body: '# A5 A thing\n' }), again: card([no(), handed(8)]), yes: card([no(), comment(9, bless.record({ tab: 'output', act: 'bless', body: BODY }))]), stranger: card([no('x', {}, { author_association: 'NONE' })]), closed: card([no()], { open: false }) };
  assert.strictEqual(bless.standsFor(BODY, noOf(card([no()], { state: 'done' }))), false, 'and nothing merges over it');
  for (const [name, c] of Object.entries(none)) assert.strictEqual(noOf(c), null, name);
});

test('R5.ai: the commit about a no is no checkpoint: the merge still names the one of the step, with its review', () => {
  const steps = checkpoints(['SE-Issue: o/r#70\nSE-Failed: ann now\nSE-Step: 5.1\nSE-Inputs: i1\nSE-Output: o1', 'SE-Step: 5.1\nSE-Inputs: i1\nSE-Output: o1\nSE-Review: the change'].join('\x1e'));
  assert.deepStrictEqual(steps, [{ step: '5.1', inputs: 'i1', output: 'o1', review: 'the change' }]);
  assert.match(trailers({ body: BODY, id: 'A5', seen: false, steps, squash: true }), /SE-Review: the change/);
});

function world() {
  const tree = tmp(), origin = path.join(tmp(), 'github.com', 'o', 'r.git');
  const env = ['-c', 'user.name=w', '-c', 'user.email=w@x'];
  fs.mkdirSync(origin, { recursive: true });
  sh(['init', '-q', '--bare', '-b', 'main', origin]);
  sh(['clone', '-q', origin, tree]);
  sh([...env, 'commit', '-q', '--allow-empty', '-m', 'Start'], tree);
  sh(['push', '-q', 'origin', 'HEAD:main'], tree);
  const step = (name) => { fs.writeFileSync(path.join(tree, 'a.txt'), name); sh(['add', '-A'], tree); sh([...env, 'commit', '-q', '-m', `${name}\n\nSE-Step: gate-5\nSE-Inputs: i-${name}\nSE-Output: o-${name}`], tree); sh(['push', '-q', 'origin', 'HEAD:work/A5'], tree); };
  const words = [];
  const git = repository({ tree, repo: 'o/r', wait: async () => {} });
  return { origin, tree, step, words, git, go: (cards, had) => write('o/r', cards, { had, git, say: (l) => words.push(l) }), log: (f) => sh(['log', `--format=${f}`, 'main..work/A5'], origin).trim().split('\n') };
}

test('R5.ai: one commit with no file, above the tip, once for each no; a second no gets its own', async () => {
  const w = world();
  w.step('one');
  const before = w.log('%H');
  const got = await w.go([card([no()])]);
  assert.deepStrictEqual([got.said, got.held.size], [{ 70: 7 }, 0]);
  assert.deepStrictEqual(w.log('%H').slice(1), before, 'nothing below it changed');
  assert.strictEqual(sh(['diff', 'work/A5~1', 'work/A5'], w.origin), '');
  assert.match(sh(['log', '-1', '--format=%(trailers:key=SE-Output,valueonly)', 'work/A5'], w.origin), /^o-one/);
  await w.go([card([no()])], got.said);
  await w.go([card([no()])]);
  assert.strictEqual(w.log('%H').length, 2, 'a round that has forgotten it finds it in Git');
  sh(['fetch', '-q'], w.tree); sh(['reset', '-q', '--hard', 'origin/work/A5'], w.tree);
  w.step('two');
  const second = comment(9, bless.record({ tab: 'output', act: 'send-back', body: BODY, text: 'Still not.' }), { created_at: LATER, updated_at: LATER });
  await w.go([card([no(), handed(8), second])], got.said);
  assert.deepStrictEqual(w.log('%(trailers:key=SE-Failed,valueonly,separator=)|%(trailers:key=SE-Output,valueonly,separator=)').filter(Boolean), [`ann ${LATER}|o-two`, '|o-two', `ann ${T}|o-one`, '|o-one']);
});

test('R5.ai: with no branch there is no commit; where the push is refused nobody starts, and the next round writes it', async () => {
  const w = world();
  assert.strictEqual((await w.go([card([no()])])).held.size, 0);
  assert.match(w.words.join(), /#70: it was sent back, and work\/A5 is not on GitHub/);
  w.step('one');
  const hook = path.join(w.origin, 'hooks', 'update');
  fs.writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const got = await w.go([card([no()])]);
  assert.deepStrictEqual([[...got.held], got.said], [[70], {}]);
  assert.match(w.words.at(-1), /^#70: the no of the person is not in Git yet .*remedy: the next round tries again/s);
  fs.unlinkSync(hook);
  assert.strictEqual((await w.go([card([no()])])).held.size, 0);
  assert.strictEqual(w.log('%H').length, 2);
});

test('R5.ai: a claim writes it first; where it cannot, nothing is claimed', async () => {
  const act = require('../src/node/act.js'), { fake, issue } = require('./fixtures/acts/github.js');
  const gh = () => fake({ 'GET issues/70': issue(70, ['se:sent-back'], { title: 'gate-5', body: BODY }), 'GET issues/70/comments?per_page=100': [no()], 'GET issues/70/comments?per_page=100&page=1': [no()] });
  const seen = [];
  const claim = (g, sayNo, more) => act.run(70, 'pull', { role: 'agent', by: 'a worker session', base: 'main', sayNo, ...more }, { request: g.request, repo: g.repo, env: { CLAUDE_CODE_REMOTE_SESSION_ID: 'cse_1' } });
  const g = gh();
  await assert.rejects(claim(g, async (repo, c) => { seen.push([repo, c.number, noOf(c).c.id]); throw new Error('not yet'); }), /not yet/);
  assert.deepStrictEqual([seen, g.writes().length], [[['o/r', 70, 7]], 0]);
  await claim(gh(), async () => { seen.push('dry'); }, { dry: true });
  assert.strictEqual(seen.length, 1, 'a dry run writes nothing');
});

test('R5.ai: the round starts nobody on a step whose no is not in Git, and starts them once it is', async () => {
  const at = { comments: [{ ...no(), created_at: ago(30), updated_at: ago(30) }] };
  const h = hub([[70, ['se:package', 'se:iter-2', 'se:sent-back'], at]], { settings: { person_chapters: 0 } });
  h.issues.get(70).body = BODY;
  const from = process.env.FLOW_PROJECT;
  process.env.FLOW_PROJECT = tmp();
  try {
    const r = await h.go();
    assert.match(r.did.join('\n'), /#70\)?: the no of the person is not in Git yet \(this is no checkout of o\/r\)/);
    assert.deepStrictEqual(r.start.map((x) => x.card), []);
    const w = world();
    w.step('one');
    process.env.FLOW_PROJECT = w.tree;
    const next = await h.go();
    assert.match(next.did.join('\n'), /#70\)?: Git says now on work\/A5 that it was sent back/);
    assert.deepStrictEqual(next.start.map((x) => x.card), [70]);
  } finally { if (from === undefined) delete process.env.FLOW_PROJECT; else process.env.FLOW_PROJECT = from; }
});
