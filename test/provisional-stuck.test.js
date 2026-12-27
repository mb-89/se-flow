// No yes waits for good (SPEC R5.z): what the person blessed goes into main, or back to a worker, or to them with a question; here in the cases
// in which the tool once said the same refusal in each look. Found by the stories of provisional-random.test.js with more issues and steps.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { sh } = require('./actions.js');
const { DEV, DESIGN, bodyOf, within } = require('./provisional-world.js');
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
  // Joined again in the same second, the work of #1 would be the same commit as before, so nothing would be gone.
  await new Promise((ok) => { setTimeout(ok, 1005 - (Date.now() % 1000)); });
  assert.match((await w.sync()).did.join('\n'), /ER1\.2 \(#2\) joined provisional\/dev/);
  // It was built with the work of #1 beside it, and that branch is gone: the two go in together.
  assert.match(await w.look(), /#2: .*it goes into main after #1: bless it too/);
  await w.answer(1, 'bless');
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.at(1), w.at(2)], [['a.txt', 'b.txt', 'shared.txt'], 'closed', 'closed']);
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
  assert.match((await w.sync()).did.join('\n'), /ER1\.1 \(#1\) went out of provisional\/dev, for it was dropped\. With it went ER1\.2 \(#2\), for it changed the same lines\.\nER1\.2 \(#2\) goes back to a worker/);
  assert.deepStrictEqual([w.show(DEV, 'shared.txt'), w.show(DEV, 'c.txt')], ['one\ntwo\nthree', 'c']);
  await w.claim(2);
  w.solve('work/ER1.2', DEV, { 'shared.txt': 'one\ntwo B\nthree\n' }, 'Take in the shared branch');
  await w.push(2, bodyOf(2));
  await w.answer(2, 'bless');
  await w.look();
  assert.deepStrictEqual([w.show('main', 'shared.txt'), w.at(2)], ['one\ntwo B\nthree', 'closed']);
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

test('R5.z: another issue takes the same line away, and is closed: the yes to this one does not wait for good', within(issues(2), async (w) => {
  await both(w);
  Object.assign(w.issues[1], { state: 'closed', state_reason: 'completed' });
  await w.sync();
  await w.answer(2, 'bless');
  await w.look();
  assert.deepStrictEqual([w.show('main', 'shared.txt'), w.files('main'), w.at(2)], ['two\nthree', ['b.txt', 'shared.txt'], 'closed']);
}));

test('R5.z: a line of main that somebody took away, and that a worker kept where the two conflict, goes back in with the yes to it', within(issues(2), async (w) => {
  w.main({ 'g.txt': 'of main\n' });
  await w.sync();
  await w.claim(1); await w.claim(2);
  w.write(1, { 'g.txt': 'of main\nof 1\n' });
  w.write(2, { 'g.txt': 'of 2\n' }); await w.push(2, bodyOf(2));
  await w.answer(2, 'bless');
  await w.look();
  assert.strictEqual(w.show('main', 'g.txt'), 'of 2');
  w.solve('work/ER1.1', 'main', { 'g.txt': 'of main\nof 1\nof 2\n' }, 'Take main in, and keep the line');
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
  assert.match((await w.sync()).did.join('\n'), /main conflicts with provisional\/dev in shared\.txt[^]*ER1\.1 \(#1\) went out of provisional\/dev/);
  assert.deepStrictEqual([w.files('main'), w.files(DEV)], [['c.txt', 'shared.txt'], ['c.txt', 'shared.txt']]);
  await w.sync();
  await w.build(4, { 'x.txt': 'x\n' });
  await w.answer(4, 'bless');
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.show('main', 'shared.txt')], [['c.txt', 'shared.txt', 'x.txt'], 'one\ntwo of main\nthree']);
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
  assert.match((await w.sync()).did.join('\n'), /ER1\.1 \(#1\) went out of provisional\/dev, for it was dropped\. With it went ER1\.3 \(#3\)/);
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

test('R5.z: a squash holds the work of another issue, which went out: it stands in the change of this one, and the hand-in names it', within(issues(2), async (w) => {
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
  await w.push(2, bodyOf(2));
  assert.match(w.words(2), /It has the work of #1 in it, which went out of `provisional\/dev` after a no\. With the yes it goes into `main`\./);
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
  assert.match((await w.sync()).did.join('\n'), /ER1\.2 \(#2\): it is handed in and does not fit on provisional\/dev \(shared\.txt\): nothing can be built on it before its merge/);
  w.issues[2].blockedBy = [1];
  assert.match((await w.sync()).did.join('\n'), /ER1\.2 \(#2\) goes back to a worker: it is handed in and does not fit/);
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


test('R5.z: main gets another version of an issue than the shared branch has: that one goes out, and nothing conflicts', within(issues(2), async (w) => {
  await w.build(1, { 'shared.txt': 'one\ntwo A\nthree\n' });
  w.write(1, { 'shared.txt': 'one\ntwo AA\nthree\n' });
  w.solve('main', 'work/ER1.1', {}, 'Merge it by hand');
  assert.match((await w.sync()).did.join('\n'), /main came into provisional\/dev/);
  assert.strictEqual(w.show(DEV, 'shared.txt'), 'one\ntwo AA\nthree');
}));

test('R5.z, R5.o: a provisional output that the person blessed with changes goes in with that one yes, once the integrator has settled the words', within(issues(1), async (w) => {
  await w.build(1, { 'a.txt': 'a\n' });
  await w.answer(1, 'bless', { text: 'Let us talk about it.' });
  assert.match(await w.look(), /#1: blessed with changes: it goes on when the integrator says/);
  await require('../src/node/act.js').run(1, 'yes stands', { text: 'Your yes stands.', stands: w.issues[1].notes.findLast((c) => /bless-with-changes/.test(c.body)).id }, { request: w.request, repo: { owner: 'o', name: 'r', full: 'o/r' }, env: {} });
  await w.look();
  assert.strictEqual(w.at(1), 'closed', w.words(1));
  assert.doesNotMatch(w.words(1), /Waits for you/);
  assert.match(sh(['log', '-1', '--format=%B', 'main'], w.git), /blessed by the person/);
}));

test('R5.o, R5.z: the own work of an issue is one new commit at each look, so the test counts by its files and its base; and only for these', within(issues(2), async (w) => {
  const tested = require('../src/commands/tested.js');
  const COMMAND = `test -f b.txt && ! test -f a.txt && echo '{"ran":1,"passed":1,"failed":0,"not_run":0}' > "$FLOW_RESULT"`;
  await w.build(1, { 'a.txt': 'a\n' });
  await w.build(2, { 'b.txt': 'b\n' });
  w.main({ 'flow.yaml': `batch: "off"\nmerge: "on"\nprovisional: "on"\nrunner_check: check.yml\nmerge_test: ${JSON.stringify(COMMAND)}\nvisible: "README.md"\n` });
  await w.answer(2, 'bless');
  const look = () => w.look({ merge_test: COMMAND });
  const api = (method, p, b) => w.request(method, p.replace(/^repos\/o\/r\/?/, ''), b);
  const gh = { api, issue: (n) => api('GET', `issues/${n}`), comments: (n) => api('GET', `issues/${n}/comments`) };
  const run = async () => { const log = console.log; console.log = () => {}; try { return await tested.run(['2'], { request: w.request, gh, repo: 'o/r', dir: w.tree, env: {} }); } finally { console.log = log; } };
  const was = w.tip('work/ER1.2');
  assert.match(await look(), /#2: waits for its test: nobody has run/);
  assert.strictEqual(w.tip('work/ER1.2'), was, 'its branch keeps its history while nobody has tested it');
  assert.strictEqual(await run(), 0, 'the test sees its own work alone, on the newest main');
  w.main({ 'c.txt': 'c\n' });
  assert.match(await look(), /#2: waits for its test: .*its newest test was with main at/);
  assert.strictEqual(await run(), 0);
  const said = await look();
  assert.ok(w.files('main').includes('b.txt') && !w.files('main').includes('a.txt'), said);
}));
