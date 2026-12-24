// No yes waits for good (SPEC R5.z): what the person blessed goes into main, or back to a worker, or to them with a question; here in the cases
// in which the tool once said the same refusal in each look. Found by the stories of provisional-random.test.js with more issues and steps.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { sh } = require('./actions.js');
const { DEV, DESIGN, bodyOf, within } = require('./provisional-world.js');
const { uncovered } = require('../src/node/covered.js');
const { repository } = require('../src/node/repository.js');
const { shared } = require('../src/node/shared.js');

const issues = (n) => Array.from({ length: n }, (_, i) => ({ n: i + 1 }));
// #2 waits for #1 in its text.
const AFTER = bodyOf(2).replace('blocked_by: []', 'blocked_by: [1]');

test('R5.z: the shared branch is gone, and the branch of a blessed issue is at the tool\'s own commit: its work joins again from the commit that was read', within(issues(2), async (w) => {
  await w.build(1, { 'a.txt': 'a\n' });
  await w.build(2, { 'b.txt': 'b\n' });
  await w.answer(2, 'bless');
  // A check without a verdict leaves the branch at the own work of #2 alone.
  w.check = () => 'cancelled';
  await w.look();
  w.check = () => 'success';
  sh(['branch', '-D', DEV], w.git);
  assert.match((await w.sync()).did.join('\n'), /#2 joined provisional\/dev/);
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.at(2)], [['b.txt', 'shared.txt'], 'closed']);
}));

test('R5.z: a dropped issue goes out also where another one stands between its two hand-ins: that one goes back to a worker, and stands on nothing closed', within(issues(3), async (w) => {
  await w.build(1, { 'shared.txt': 'one\ntwo A\nthree\n' });
  await w.build(2, { 'shared.txt': 'one\ntwo A B\nthree\n' });
  await w.build(3, { 'c.txt': 'c\n' });
  await w.answer(1, 'send back', { text: 'And C.' });
  await w.sync();
  await w.build(1, { 'shared.txt': 'one\ntwo A B C\nthree\n' });
  await w.answer(2, 'bless');
  Object.assign(w.issues[1], { state: 'closed', state_reason: 'not_planned' });
  assert.match((await w.sync()).did.join('\n'), /#1 went out of provisional\/dev, for it was dropped\. With it went #2, for it changed the same lines\.\n#2 goes back to a worker/);
  assert.deepStrictEqual([w.show(DEV, 'shared.txt'), w.show(DEV, 'c.txt')], ['one\ntwo\nthree', 'c']);
  await w.claim(2);
  w.solve('work/ER1.2', DEV, { 'shared.txt': 'one\ntwo B\nthree\n' }, 'Take in the shared branch');
  await w.push(2, bodyOf(2));
  await w.answer(2, 'bless');
  await w.look();
  assert.deepStrictEqual([w.show('main', 'shared.txt'), w.at(2)], ['one\ntwo B\nthree', 'closed']);
}));

// #1 goes out after a no, and does not fit any more, so its worker merges the shared branch: what went out does not come back by itself.
const reworked = async (w, files) => {
  await w.answer(1, 'send back', { text: 'No.' });
  await w.sync();
  await w.build(3, { 'c.txt': 'c 3\n' });
  await w.claim(1);
  w.solve('work/ER1.1', DEV, { 'c.txt': 'c 3\nc 1\n', ...files }, 'Take in the shared branch');
  await w.push(1, bodyOf(1));
};

test('R5.z: a line that the newest work of an issue has no more is asked of nobody, though the older branch of another one still shows it', within([{ n: 1 }, { n: 2, text: DESIGN(AFTER) }, { n: 3 }], async (w) => {
  await w.build(1, { 'a.txt': 'the first try\n', 'c.txt': 'c 1\n' });
  await w.build(2, { 'shared.txt': 'one\ntwo B\nthree\n' }, AFTER);
  await reworked(w, { 'shared.txt': 'one\ntwo B A\nthree\n' });
  assert.ok(!w.files('work/ER1.1').includes('a.txt') && w.files('work/ER1.2').includes('a.txt'));
  for (const n of [1, 2, 3]) await w.answer(n, 'bless');
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.show('main', 'shared.txt'), [1, 2, 3].map(w.at)], [['c.txt', 'shared.txt'], 'one\ntwo B A\nthree', ['closed', 'closed', 'closed']]);
}));

test('R5.z: a line that an issue took away once, and that stands in its newest work again, is the line of who wrote it', within(issues(3), async (w) => {
  await w.build(2, { 'b.txt': 'b\n', 'shared.txt': 'one\ntwo B\nthree\n' });
  await w.build(1, { 'b.txt': null, 'c.txt': 'c 1\n' });
  await reworked(w, { 'shared.txt': 'one\ntwo B A\nthree\n' });
  assert.ok(w.files('work/ER1.1').includes('b.txt'));
  // Neither goes without the other.
  await w.answer(2, 'send back', { text: 'And more.' });
  await w.build(2, { 'shared.txt': 'one\ntwo B A B\nthree\n' });
  for (const n of [1, 2, 3]) await w.answer(n, 'bless');
  await w.look();
  assert.deepStrictEqual([w.files('main'), [1, 2, 3].map(w.at)], [['b.txt', 'c.txt', 'shared.txt'], ['closed', 'closed', 'closed']]);
}));

// Both take the same line away; #1 gets a no, so the line comes back on the shared branch, and #1 writes that it stays.
const both = async (w) => {
  await w.claim(1); await w.claim(2);
  // #1 writes first: a line is of the issue that wrote it first.
  w.write(1, { 'shared.txt': 'two\nthree\n' });
  w.write(2, { 'shared.txt': 'two\nthree\n', 'b.txt': 'b\n' });
  await w.push(2, bodyOf(2)); await w.push(1, bodyOf(1));
  await w.answer(1, 'send back', { text: 'Leave it.' });
  await w.sync();
  await w.build(1, { 'shared.txt': 'one\ntwo\nthree\n', 'a.txt': 'a\n' });
};

test('R5.z: one takes a line away, and another one takes it away and writes it again after the no: the last word stays, and both go in', within(issues(2), async (w) => {
  await both(w);
  for (const n of [1, 2]) await w.answer(n, 'bless');
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.show('main', 'shared.txt'), w.at(1), w.at(2)], [['a.txt', 'b.txt', 'shared.txt'], 'one\ntwo\nthree', 'closed', 'closed']);
}));

test('R5.z: where the change is not what was read, and no other open issue brings the rest, a worker gets the lines: the yes does not wait for good', within(issues(2), async (w) => {
  await both(w);
  Object.assign(w.issues[1], { state: 'closed', state_reason: 'completed' });
  await w.sync();
  await w.answer(2, 'bless');
  assert.match(await w.look(), /#2: is not what the yes was for; back for rework/);
  assert.match(w.words(2), /it is not what the yes was for\.[^]*These lines differ: shared\.txt "- one" of #1\. Take back.*write in a commit of its own\./);
  assert.deepStrictEqual([w.files('main'), w.at(2)], [['shared.txt'], 'se:provisional se:sent-back']);
}));

test('R5.z: what main took away and brought back is no removal of the worker who merged main in between, wherever git comes to that merge', within(issues(1), async (w) => {
  await w.claim(1);
  w.write(1, { 'a.txt': 'a\n' });
  const m = w.clone('work/ER1.1');
  const first = sh(['rev-parse', 'HEAD'], m);
  w.main({ 'shared.txt': 'one\nthree\n' });
  // The worker takes main in, and then the shared branch, where its first commit stands already: git comes to that one first.
  sh(['pull', '-q', '--no-rebase', '--no-edit', 'origin', 'main'], m);
  sh(['checkout', '-q', '-b', 'dev', first + '~1'], m);
  sh(['merge', '-q', '--no-ff', '-m', 'Provisional ER1.1 #1', first], m);
  w.put(m, { 'other.txt': 'o\n' }, 'Of nobody');
  sh(['checkout', '-q', 'work/ER1.1'], m);
  sh(['merge', '-q', '--no-edit', 'dev'], m);
  w.main({ 'shared.txt': 'one\ntwo\nthree\n' });
  sh(['fetch', '-q'], m);
  const [head, dev, main] = ['HEAD', 'dev', 'origin/main'].map((x) => sh(['rev-parse', x], m));
  sh(['checkout', '-q', '-B', 'alone', main], m);
  w.put(m, { 'a.txt': 'a\n' }, 'Its own work alone');
  const repo = repository({ tree: m, repo: 'o/r' });
  const ask = (tip) => uncovered(repo, { from: main, tip: sh(['rev-parse', tip], m), shared: dev, issues: [{ number: 1, head }] }).map((x) => x.line);
  assert.deepStrictEqual(ask('alone'), []);
  w.put(m, { 'shared.txt': 'one\nthree\n' }, 'And more');
  assert.deepStrictEqual(ask('alone'), ['- two']);
}));

test('R5.z: a line of main that somebody took away, and that a worker kept where the two conflict, goes back in with the yes to it; a branch that only never heard of it brings it not', within(issues(2), async (w) => {
  w.main({ 'g.txt': 'of main\n' });
  await w.sync();
  await w.claim(1); await w.claim(2);
  w.write(1, { 'g.txt': 'of main\nof 1\n' });
  w.write(2, { 'g.txt': 'of 2\n' }); await w.push(2, bodyOf(2));
  await w.answer(2, 'bless');
  await w.look();
  assert.strictEqual(w.show('main', 'g.txt'), 'of 2');
  const repo = repository({ tree: w.tree, repo: 'o/r' });
  const ask = async (text) => {
    w.solve('main', 'main', { 'g.txt': text }, 'As if it went in');
    await repo.fetch();
    const [tip, from, head] = [w.tip('main'), sh(['rev-parse', 'main~1'], w.git), w.tip('work/ER1.1')];
    sh(['update-ref', 'refs/heads/main', from], w.git);
    return uncovered(repo, { from, tip, shared: '', issues: [{ number: 1, head }] }).map((x) => x.line);
  };
  assert.deepStrictEqual(await ask('of main\nof 1\nof 2\n'), ['+ of main'], 'an older branch');
  w.solve('work/ER1.1', 'main', { 'g.txt': 'of main\nof 1\nof 2\n' }, 'Take main in, and keep the line');
  assert.deepStrictEqual(await ask('of main\nof 1\nof 2\n'), []);
  await w.push(1, bodyOf(1));
  await w.answer(1, 'bless');
  await w.look();
  assert.deepStrictEqual([w.show('main', 'g.txt'), w.at(1)], ['of main\nof 1\nof 2', 'closed']);
}));

test('R5.z: a hand-in brings the shared branch back where somebody took it away', within(issues(1), async (w) => {
  await w.claim(1);
  w.write(1, { 'a.txt': 'a\n' });
  sh(['branch', '-D', DEV], w.git);
  await w.push(1, bodyOf(1));
  assert.deepStrictEqual([w.at(1), w.show(DEV, 'a.txt')], ['se:provisional se:wait-output', 'a']);
}));

test('R5.z: where main itself conflicts with the shared branch, no work is named as tied: whoever asks on would ask without an end', within(issues(3), async (w) => {
  await w.build(1, { 'shared.txt': 'one\ntwo A\nthree\n' });
  sh(['branch', 'first', 'work/ER1.1'], w.git);
  await w.build(2, { 'shared.txt': 'one\ntwo A B\nthree\n' });
  await w.answer(1, 'send back', { text: 'And C.' });
  await w.sync();
  await w.build(1, { 'shared.txt': 'one\ntwo A B C\nthree\n' });
  Object.assign(w.issues[1], { state: 'closed', state_reason: 'not_planned' });
  await w.sync();
  await w.build(3, { 'shared.txt': 'one\ntwo X\nthree\n' });
  // A part of the work that went out is in main all the same, so all of it would come back, and does not fit.
  w.solve('main', 'first', {}, 'Merge it by hand');
  const S = shared(repository({ tree: w.tree, repo: 'o/r' }), { base: 'main', branch: DEV });
  await S.open();
  assert.deepStrictEqual(S.without([3]), { got: [], conflicts: ['shared.txt'] });
}));

for (const [to, say, begin] of [['se:sent-back', 'a send-back', async (w) => { w.check = () => 'failure'; await w.look(); w.check = () => 'success'; }],
  ['se:wait-output', 'a question', async (w) => { await w.look({ runner_check: '' }); }]]) {
  test(`R5.z: a look that died between the two labels of ${say} is ended by the next one`, within(issues(1), async (w) => {
    await w.build(1, { 'a.txt': 'a\n' });
    await w.answer(1, 'bless');
    await begin(w);
    assert.ok(w.at(1).includes(to), w.at(1));
    // The old label is still on the card.
    w.issues[1].labels.push({ name: 'se:output-blessed' });
    assert.match(await w.look(), /#1: a move to [a-z-]+ was cut short; it is ended/);
    assert.ok(w.at(1).includes(to) && !w.at(1).includes('output-blessed'), w.at(1));
  }));
}

test('R5.z: a line that both sides of a conflict hold, and that the worker kept, is no line taken away', within(issues(2), async (w) => {
  await w.claim(1); await w.claim(2);
  w.write(2, { 'g.txt': 'p\nq\n' }); await w.push(2, bodyOf(2));
  // Its own line stands first there, and somebody brought it to the shared branch at the end.
  w.write(1, { 'g.txt': 'p\nmine\n' });
  const m = w.clone(DEV);
  w.put(m, { 'g.txt': 'mine\np\nq\n' }, 'By hand');
  w.send(m);
  w.solve('work/ER1.1', DEV, { 'g.txt': 'p\nq\nmine\n' }, 'Take the shared branch in');
  const repo = repository({ tree: w.tree, repo: 'o/r' });
  await repo.fetch();
  const [from, head] = [w.tip('work/ER1.2'), w.tip('work/ER1.1')];
  const lines = uncovered(repo, { from, tip: head, base: w.tip('main'), shared: w.tip(DEV), issues: [{ number: 1, head }] }).map((x) => x.line);
  assert.ok(!lines.includes('+ mine'), lines.join('; '));
}));

test('R5.z: work that went out, and that then went into main with its yes, comes back to the shared branch, and no later work takes it out of main', within(issues(2), async (w) => {
  await w.build(1, { 'shared.txt': 'one\nof 1\ntwo\nthree\n' });
  await w.claim(2);
  await w.answer(1, 'send back', { text: 'And a.txt.' });
  await w.sync();
  assert.strictEqual(w.show(DEV, 'shared.txt'), 'one\ntwo\nthree');
  // It goes on without the shared branch, as after the yes to its design.
  w.solve('main', 'work/ER1.1', {}, 'Merge the work of 1');
  await w.sync();
  assert.strictEqual(w.show(DEV, 'shared.txt'), 'one\nof 1\ntwo\nthree');
  // The branch of #2 is from before, and its worker had taken the line out, for it was not its own.
  w.write(2, { 'shared.txt': 'one\ntwo\nthree\n', 'b.txt': 'b\n' });
  w.solve('work/ER1.2', DEV, { 'shared.txt': 'one\nof 1\ntwo\nthree\n' }, 'Take the shared branch in');
  await w.push(2, bodyOf(2));
  await w.answer(2, 'bless');
  await w.look();
  assert.deepStrictEqual([w.show('main', 'shared.txt'), w.files('main'), w.at(2)], ['one\nof 1\ntwo\nthree', ['b.txt', 'shared.txt'], 'closed']);
}));

test('R5.z: a ring over lines and over the words "blocked by", all of it blessed, goes in together; and the tool names each one whose yes is missing', within([{ n: 1 }, { n: 2, text: DESIGN(AFTER), blockedBy: [1] }, { n: 3, text: DESIGN(bodyOf(3).replace('blocked_by: []', 'blocked_by: [2]')), blockedBy: [2] }], async (w) => {
  const three = bodyOf(3).replace('blocked_by: []', 'blocked_by: [2]');
  await w.build(1, { 'a.txt': 'a\n' });
  await w.build(2, { 'b.txt': 'b\n' }, AFTER);
  await w.build(3, { 'shared.txt': 'one\ntwo 3\nthree\n' }, three);
  // The rework of #1 changes a line of #3, which waits for #2, which waits for #1.
  await w.answer(1, 'send back', { text: 'And the second line.' });
  await w.sync();
  await w.build(1, { 'shared.txt': 'one\ntwo 3 1\nthree\n' });
  await w.answer(1, 'bless'); await w.answer(3, 'bless');
  assert.match(await w.look(), /#1: its own work does not go alone; it goes into main after #2, #3: bless #2 too\./);
  assert.deepStrictEqual(w.files('main'), ['shared.txt']);
  await w.answer(2, 'bless');
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.show('main', 'shared.txt'), [1, 2, 3].map(w.at)], [['a.txt', 'b.txt', 'shared.txt'], 'one\ntwo 3 1\nthree', ['closed', 'closed', 'closed']]);
}));

test('R5.z: a blessed ring that conflicts with main goes on: the one whose turn comes gets the rework, for the other waits for it', within([{ n: 1 }, { n: 2, text: DESIGN(AFTER), blockedBy: [1] }], async (w) => {
  await w.build(1, { 'a.txt': 'a\n' });
  await w.build(2, { 'shared.txt': 'one\ntwo 2\nthree\n' }, AFTER);
  await w.answer(1, 'send back', { text: 'And the second line.' });
  await w.sync();
  await w.build(1, { 'shared.txt': 'one\ntwo 2 1\nthree\n' });
  w.main({ 'shared.txt': 'one\ntwo of main\nthree\n' });
  await w.answer(1, 'bless'); await w.answer(2, 'bless');
  assert.match(await w.look(), /#1: conflicts with main; back for rework/);
  await w.claim(1);
  w.solve('work/ER1.1', 'main', { 'shared.txt': 'one\ntwo of main 2 1\nthree\n' }, 'Take main in');
  await w.push(1, bodyOf(1));
  await w.answer(1, 'bless');
  await w.look();
  assert.deepStrictEqual([w.show('main', 'shared.txt'), w.at(1), w.at(2)], ['one\ntwo of main 2 1\nthree', 'closed', 'closed']);
}));

test('R5.z: a dropped issue takes nothing out that is in main and not yet on the shared branch, where the two conflict', within(issues(4), async (w) => {
  await w.build(1, { 'shared.txt': 'one\ntwo A\nthree\n' });
  // Its branch holds the work of #1 too, so its own goes into main as a commit of the tool.
  await w.build(3, { 'c.txt': 'c\n' });
  await w.build(2, { 'shared.txt': 'one\ntwo A B\nthree\n' });
  await w.answer(1, 'send back', { text: 'And C.' });
  await w.sync();
  await w.build(1, { 'shared.txt': 'one\ntwo A B C\nthree\n' });
  w.main({ 'shared.txt': 'one\ntwo of main\nthree\n' });
  await w.answer(3, 'bless');
  await w.look();
  Object.assign(w.issues[1], { state: 'closed', state_reason: 'not_planned' });
  assert.match((await w.sync()).did.join('\n'), /main conflicts with provisional\/dev in shared\.txt[^]*#1 went out of provisional\/dev/);
  assert.deepStrictEqual([w.files('main'), w.files(DEV)], [['c.txt', 'shared.txt'], ['c.txt', 'shared.txt']]);
  await w.sync();
  await w.build(4, { 'x.txt': 'x\n' });
  await w.answer(4, 'bless');
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.show('main', 'shared.txt')], [['c.txt', 'shared.txt', 'x.txt'], 'one\ntwo of main\nthree']);
}));

test('R5.z: of two blessed issues where one takes a line of the other away and the other keeps it, the word that joined later stands', within(issues(1), async (w) => {
  w.main({ 'g.txt': 'x\n' });
  const m = w.clone('main');
  const at = (ref) => sh(['rev-parse', ref], m);
  const go = (branch, from, text, words) => { sh(['checkout', '-q', '-B', branch, from], m); w.put(m, { 'g.txt': text }, words); };
  const join = (branch, words) => { sh(['checkout', '-q', '-B', 'dev', sh(['branch', '--list', 'dev'], m) ? 'dev' : 'main'], m); sh(['merge', '-q', '--no-ff', '-m', words, branch], m); };
  go('one', 'main', 'x\nline\n', 'Build 1');
  join('one', 'Provisional ER1.1 #1');
  go('two', 'dev', 'x\ntwo\n', 'Build 2');
  join('two', 'Provisional ER1.2 #2');
  // #1 goes on from its old branch, and keeps its line where the two conflict.
  go('one', 'one', 'x\nline\nmore\n', 'Build 1 again');
  try { sh(['merge', '-q', '--no-commit', 'dev'], m); } catch { /* they conflict */ }
  w.put(m, { 'g.txt': 'x\nline\nmore\ntwo\n' }, 'Take the shared branch in');
  join('one', 'Provisional ER1.1 #1');
  const ask = (text) => {
    go('change', 'origin/main', text, 'The change');
    return uncovered(repository({ tree: m, repo: 'o/r' }), { from: at('origin/main'), tip: at('change'), shared: at('dev'), issues: [{ number: 1, head: at('one') }, { number: 2, head: at('two') }] }).map((x) => `${x.lacks ? 'lacks ' : ''}${x.line}`);
  };
  assert.deepStrictEqual(ask('x\nline\nmore\ntwo\n'), []);
  assert.deepStrictEqual(ask('x\nmore\ntwo\n'), ['lacks + line']);
}));

test('R5.z: a dropped issue goes out also where main has changed the lines of work that is in it', within(issues(3), async (w) => {
  await w.build(3, { 'c.txt': 'c\n' });
  await w.build(1, { 'shared.txt': 'one\ntwo A\nthree\n' });
  await w.claim(2);
  w.write(2, { 'g.txt': 'of 2\n' }); await w.push(2, bodyOf(2));
  await w.answer(2, 'bless');
  // Its own work alone is in main, and main changed it since.
  await w.look();
  w.main({ 'g.txt': 'of main\n' });
  await w.sync();
  await w.answer(3, 'send back', { text: 'And B.' });
  await w.sync();
  await w.build(3, { 'c.txt': 'c\n', 'shared.txt': 'one\ntwo A B\nthree\n' });
  await w.answer(1, 'send back', { text: 'And C.' });
  await w.sync();
  await w.build(1, { 'shared.txt': 'one\ntwo A B C\nthree\n' });
  Object.assign(w.issues[1], { state: 'closed', state_reason: 'not_planned' });
  assert.match((await w.sync()).did.join('\n'), /#1 went out of provisional\/dev, for it was dropped\. With it went #3/);
  assert.deepStrictEqual([w.show(DEV, 'shared.txt'), w.show(DEV, 'g.txt')], ['one\ntwo\nthree', 'of main']);
}));

// #1 changes a line of #2, and #2 waits for #1: neither goes without the other.
const ring = async (w, text = bodyOf(2)) => {
  await w.build(1, { 'a.txt': 'a\n' });
  await w.build(2, { 'shared.txt': 'one\ntwo 2\nthree\n' }, text);
  await w.answer(1, 'send back', { text: 'And the second line.' });
  await w.sync();
  await w.build(1, { 'shared.txt': 'one\ntwo 2 1\nthree\n' });
  await w.answer(1, 'bless'); await w.answer(2, 'bless');
};
const isIn = (w) => assert.deepStrictEqual([w.show('main', 'shared.txt'), w.at(1), w.at(2)], ['one\ntwo 2 1\nthree', 'closed', 'closed']);

test('R5.z: the text of a blessed issue changed, and it waits for one that needs it: the person hears at once that its yes is gone', within([{ n: 1 }, { n: 2, text: DESIGN(AFTER), blockedBy: [1] }], async (w) => {
  await ring(w, AFTER);
  w.issues[2].body = w.issues[2].body.replace(/(## Implementation[\s\S]*?Bottom line:)[^\n]*/, '$1 another end.');
  assert.match(await w.look(), /#2: waits for the person\. Read its output again and bless it: its text has changed since your yes\./);
  assert.match(w.at(2), /se:wait-output/);
  await w.answer(2, 'bless');
  await w.look();
  isIn(w);
}));

test('R5.z: an issue of a ring that the tool has just asked about goes in with no other one', within([{ n: 1 }, { n: 2, text: DESIGN(AFTER), blockedBy: [1] }], async (w) => {
  await ring(w, AFTER);
  // GitHub shows the link no more, so the turn of #2 comes, and a commit came to its branch after the yes.
  w.issues[2].blockedBy = [];
  w.issues[2].labels.push({ name: 'se:urgent' });
  w.write(2, { 'late.txt': 'late\n' });
  const said = await w.look();
  assert.match(said, /#2: waits for the person\. Look at its branch and bless it once more/);
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.at(2).includes('se:wait-output')], [['shared.txt'], true], said);
  assert.match(await w.look(), /#1: its own work does not go alone; it goes into main after #2: bless it too\./);
}));

test('R5.z: a ring in which one link stands on GitHub alone, and in no text, goes in together', within(issues(2), async (w) => {
  await ring(w);
  w.issues[2].blockedBy = [1];
  await w.look();
  isIn(w);
}));

test('R5.z: a squash made the work of another issue part of a branch, and that work went out: no yes to the branch brings it into main', within(issues(2), async (w) => {
  await w.build(1, { 'a.txt': 'a\n' });
  await w.claim(2);
  const m = w.clone('work/ER1.2');
  sh(['merge', '-q', '--no-edit', `origin/${DEV}`], m);
  w.put(m, { 'b.txt': 'b\n' }, 'Build 2');
  sh(['reset', '-q', '--soft', sh(['merge-base', 'origin/main', 'HEAD'], m).trim()], m);
  sh(['commit', '-q', '-m', 'All of 2'], m);
  w.send(m, '-f');
  await w.answer(1, 'send back', { text: 'No.' });
  await w.sync();
  // Its branch takes the shared branch in, which holds the work of #1 and what took it out.
  sh(['fetch', '-q', 'origin'], m); sh(['merge', '-q', '--no-edit', `origin/${DEV}`], m); w.send(m);
  await assert.rejects(w.push(2, bodyOf(2)), /changes what no commit of it says: a\.txt "\+ (the file itself|a)" of #1/);
}));

// #2 is one commit that holds the line of #1 as if it were its own.
const squashed = async (w) => {
  await w.build(1, { 'shared.txt': 'one\ntwo\nthree\nof 1\n' });
  await w.claim(2);
  const m = w.clone('work/ER1.2');
  sh(['merge', '-q', '--no-edit', `origin/${DEV}`], m);
  w.put(m, { 'b.txt': 'b\n' }, 'Build 2');
  sh(['reset', '-q', '--soft', sh(['merge-base', 'origin/main', 'HEAD'], m).trim()], m);
  sh(['commit', '-q', '-m', 'All of 2'], m);
  w.send(m, '-f');
};

test('R5.z: a worker takes the line of another issue back that its squash had copied: that is no word against it, and the hand-in asks for it', within(issues(2), async (w) => {
  await squashed(w);
  // The shared branch comes in, and with it the work of #1 itself.
  w.solve('work/ER1.2', DEV, {}, 'Take the shared branch in');
  w.write(2, { 'shared.txt': 'one\ntwo\nthree\n' });
  await assert.rejects(w.push(2, bodyOf(2)), /changes what no commit of it says: shared\.txt "- of 1" of #1/);
}));

test('R5.z: a line that main took away again after its issue went in goes from the shared branch too: the hand-in asks nobody to bring it back', within(issues(3), async (w) => {
  await squashed(w);
  await w.push(2, bodyOf(2));
  await w.answer(1, 'bless');
  await w.look();
  // #3 and main change one line, which keeps main out of the shared branch.
  await w.build(3, { 'shared.txt': 'one of 3\ntwo\nthree\nof 1\n' });
  w.main({ 'shared.txt': 'one of main\ntwo\nthree\n' });
  await w.answer(2, 'send back', { text: 'Without the last line.' });
  await w.claim(2);
  assert.match(w.show(DEV, 'shared.txt'), /of 1$/);
  w.write(2, { 'shared.txt': `${w.show('work/ER1.2', 'shared.txt').replace(/\nof 1$/, '')}\n` });
  await w.push(2, bodyOf(2));
  await w.answer(2, 'bless');
  await w.look();
  assert.deepStrictEqual([w.show('main', 'shared.txt'), w.files('main'), w.at(2)], ['one of main\ntwo\nthree', ['b.txt', 'shared.txt'], 'closed']);
}));

test('R5.z: a blessed issue that does not fit on the shared branch and waits for another one goes to a worker: its merge would never come', within(issues(2), async (w) => {
  await w.build(2, { 'shared.txt': 'one\ntwo 2\nthree\n' });
  sh(['branch', '-D', DEV], w.git);
  await w.build(1, { 'shared.txt': 'one\ntwo 1\nthree\n' });
  await w.answer(2, 'bless');
  assert.match((await w.sync()).did.join('\n'), /#2: it is handed in and does not fit on provisional\/dev \(shared\.txt\): nothing can be built on it before its merge/);
  w.issues[2].blockedBy = [1];
  assert.match((await w.sync()).did.join('\n'), /#2 goes back to a worker: it is handed in and does not fit/);
}));

test('R5.o, R5.z: a move cut short between "waits" and "sent back" is ended by the next look, and stops no other command', within(issues(2), async (w) => {
  await w.build(1, { 'a.txt': 'a\n' });
  w.issues[1].notes.push({ id: 900, body: require('../src/template/bless.js').record({ tab: 'output', act: 'send-back', by: 'tool', body: w.issues[1].body, text: 'Merge it.' }), user: { login: 'github-actions[bot]' }, author_association: 'NONE', created_at: new Date().toISOString() });
  w.issues[1].labels.push({ name: 'se:sent-back' });
  await w.sync();
  assert.match(await w.look(), /#1: a move to sent-back was cut short; it is ended\./);
  assert.strictEqual(w.at(1).replace('se:provisional ', ''), 'se:sent-back');
}));

test('R5.z: a blessed issue that waits for another one hears at once that the shared branch has work of it that nobody read', within([{ n: 1 }, { n: 2, text: DESIGN(AFTER), blockedBy: [1] }], async (w) => {
  await ring(w, AFTER);
  w.hand(2, { 'more.txt': 'more\n' }, 'Provisional ER1.2 #2');
  assert.match(await w.look(), /#2: waits for the person\. Read it once more and bless it: provisional\/dev has work of it that the yes was not for/);
}));

test('R5.z: a line belongs to the issue that wrote it first: a later squash of another one that holds it takes nothing away', within(issues(2), async (w) => {
  await w.build(1, { 'shared.txt': 'one\ntwo\nthree\nof 1\n' });
  await w.claim(2);
  const m = w.clone('work/ER1.2');
  sh(['merge', '-q', '--no-edit', `origin/${DEV}`], m);
  sh(['reset', '-q', '--soft', sh(['merge-base', 'origin/main', 'HEAD'], m).trim()], m);
  // Two commits of one second would leave open which one came first.
  sh(['commit', '-q', '--date', new Date(Date.now() + 60000).toISOString(), '-m', 'All of 2'], m);
  w.send(m, '-f');
  w.write(2, { 'b.txt': 'b\n' });
  await w.push(2, bodyOf(2));
  await w.answer(1, 'bless');
  await w.look();
  assert.deepStrictEqual([w.show('main', 'shared.txt'), w.at(1)], ['one\ntwo\nthree\nof 1', 'closed']);
}));

test('R5.z: a squash holds the work of another issue whole also where that one took a line away that the squash never had', within(issues(2), async (w) => {
  await w.build(1, { 'shared.txt': 'one\ntwo\nthree\nmore\n' });
  await w.answer(1, 'send back', { text: 'Another word.' });
  await w.claim(1);
  w.write(1, { 'shared.txt': 'one\ntwo\nthree\nmuch\n' });
  await w.push(1, bodyOf(1));
  await w.claim(2);
  const m = w.clone('work/ER1.2');
  sh(['merge', '-q', '--no-edit', `origin/${DEV}`], m);
  w.put(m, { 'b.txt': 'b\n' }, 'Build 2');
  sh(['reset', '-q', '--soft', sh(['merge-base', 'origin/main', 'HEAD'], m).trim()], m);
  sh(['commit', '-q', '-m', 'All of 2'], m);
  w.send(m, '-f');
  await w.answer(1, 'send back', { text: 'No.' });
  await w.sync();
  await assert.rejects(w.push(2, bodyOf(2)), /changes what no commit of it says: .*shared\.txt "\+ much" of #1/);
}));

test('R5.z: the work of an issue that was reworked is still its own: a squash that holds the first version brings nothing in', within(issues(2), async (w) => {
  await w.build(1, { 'shared.txt': 'one\ntwo\nthree\nof 1\n' });
  // One more commit after the hand-in: the person reads it once more, and its work goes out and comes in anew.
  w.write(1, { 'a.txt': 'a\n' });
  await w.answer(1, 'bless');
  await w.look();
  await w.sync();
  const m = w.clone('main');
  fs.writeFileSync(path.join(m, 'shared.txt'), 'one\ntwo\nthree\nof 1\n');
  sh(['add', '-A'], m); sh(['commit', '-q', '--date', new Date(Date.now() + 60000).toISOString(), '-m', 'All of 2'], m);
  const head = sh(['rev-parse', 'HEAD'], m).trim(), at = (ref) => sh(['rev-parse', ref], m).trim();
  assert.deepStrictEqual(uncovered(repository({ tree: m, repo: 'o/r' }), { from: at('origin/main'), tip: head, shared: at(`origin/${DEV}`), issues: [{ number: 2, head }] }).map((x) => [x.line, x.of]), [['+ of 1', 1]]);
}));
