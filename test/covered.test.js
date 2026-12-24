// The last look before the base (SPEC R5.z, src/node/covered.js), alone: each case makes, by plain git, the change that a fault of the tool once made or
// would make, and the look must name what no yes covers. So it holds also where the part of the tool that should prevent the fault is gone.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { sh } = require('./actions.js');
// The shared branch of the merge, which a case may break (`bend`): it loads first.
const shared = require('../src/node/shared.js');
const real = shared.shared;
let bend = () => {};
shared.shared = (...a) => { const S = real(...a); bend(S); return S; };
const { DEV, bodyOf, deciding, within } = require('./provisional-world.js');
const { yesOf, uncovered } = require('../src/node/covered.js');
const { repository } = require('../src/node/repository.js');
const { fromIssue } = require('../src/card.js');

const two = [{ n: 1 }, { n: 2 }];
const card = (w, n) => fromIssue(w.issues[n], { comments: w.issues[n].notes });
// What is not covered in a change of main to `tip` for the yes to `numbers`, as "file: line (#issue)".
function bare(w, tip, ...numbers) {
  const repo = repository({ tree: w.tree, repo: 'o/r' });
  sh(['fetch', '-q', '--prune', 'origin', '+refs/heads/*:refs/remotes/origin/*'], w.tree);
  const issues = numbers.map((n) => { const y = yesOf(card(w, n)); assert.ok(y.head, y.why); return { number: n, head: y.head }; });
  return uncovered(repo, { from: repo.tip('main'), tip, shared: repo.tip(DEV), issues }).map((x) => `${x.file}: ${x.line} (#${x.of})`);
}
// A commit that nobody pushed: a branch, or main with files of it.
const made = (w, run) => { const m = w.clone('main'); run(m); sh(['push', '-q', 'origin', '+HEAD:refs/heads/made'], m); return w.tip('made'); };
const whole = (w, branch) => made(w, (m) => sh(['merge', '-q', '--no-edit', `origin/${branch}`], m));
const parts = (w, files) => made(w, (m) => w.put(m, files, 'What went in'));

test('R5.z: the last look finds refused work of another issue in the branch of a blessed one', within(two, async (w) => {
  await w.build(1, { 'a.txt': 'refused\n' });
  await w.claim(2);
  await w.answer(1, 'send back', { text: 'No.' });
  await w.sync();
  w.write(2, { 'b.txt': 'b\n  \n' });
  w.write(2, { 'c.txt': 'c\n' });
  await w.push(2, bodyOf(2));
  await w.answer(2, 'bless');
  assert.deepStrictEqual(bare(w, whole(w, 'work/ER1.2'), 2), ['a.txt: + the file itself (#1)', 'a.txt: + refused (#1)']);
  assert.deepStrictEqual(bare(w, parts(w, { 'b.txt': 'b\n  \n', 'c.txt': 'c\n' }), 2), [], 'its own work, blanks at the end of a file and all');
  sh(['branch', '-D', DEV], w.git);
  assert.deepStrictEqual(bare(w, whole(w, 'work/ER1.2'), 2), ['a.txt: + the file itself (#1)', 'a.txt: + refused (#1)'], 'with the shared branch gone, too');
}));

test('R5.z: the last look finds the old version of an issue that was reworked, and every other line that its yes does not hold', within(two, async (w) => {
  await w.build(1, { 'a.txt': 'a\nbad\n' });
  await w.answer(1, 'send back', { text: 'Without bad.' });
  await w.sync();
  await w.claim(1);
  w.write(1, { 'a.txt': 'a\n' });
  await w.push(1, bodyOf(1));
  await w.answer(1, 'bless');
  assert.deepStrictEqual(bare(w, parts(w, { 'a.txt': 'a\n' }), 1), []);
  assert.deepStrictEqual(bare(w, parts(w, { 'a.txt': 'a\nbad\n' }), 1), ['a.txt: + bad (#1)']);
  assert.deepStrictEqual(bare(w, parts(w, { 'a.txt': 'a\n', 'shared.txt': 'one\nthree\n' }), 1), ['shared.txt: - two (#0)'], 'a line that is gone');
  assert.deepStrictEqual(bare(w, parts(w, { 'a.txt': 'a\n', 'shared.txt': null }), 1).slice(0, 1), ['shared.txt: - the file itself (#0)'], 'a file that is gone');
  assert.deepStrictEqual(bare(w, parts(w, { 'a.txt': 'a\n', 'shared.txt': 'two\none\nthree\n' }), 1).length, 1, 'a line that moved');
  assert.deepStrictEqual(bare(w, made(w, (m) => { w.put(m, { 'a.txt': 'a\n' }, 'a'); sh(['update-index', '--chmod=+x', 'shared.txt'], m); sh(['commit', '-q', '-m', 'mode'], m); }), 1), ['shared.txt: - the mode 100644 (#0)', 'shared.txt: + the mode 100755 (#0)']);
  assert.match(bare(w, parts(w, { 'a.txt': 'a\n', 'pic.bin': 'a\0b' }), 1).join(), /pic\.bin: \+ the content/);
}));

test('R5.z: the last look finds one more commit of the same issue, merged by hand after the yes', within([{ n: 1 }], async (w) => {
  await w.build(1, { 'a.txt': 'a\n' });
  await w.answer(1, 'bless');
  w.hand(1, { 'more.txt': 'nobody read it\n' }, 'Provisional ER1.1 #1');
  assert.deepStrictEqual(bare(w, whole(w, DEV), 1), ['more.txt: + the file itself (#1)', 'more.txt: + nobody read it (#1)']);
}));

test('R5.z: the last look finds a commit that came to the branch after the yes, whatever its message says', within([{ n: 1 }], async (w) => {
  await w.build(1, { 'a.txt': 'a\n' });
  await w.answer(1, 'bless');
  const m = w.clone('work/ER1.1');
  w.put(m, { 'late.txt': 'nobody read it\n' }, `Provisional ER1.1 #1\n\nProvisional-Work: ${w.tip('work/ER1.1')}`);
  sh(['push', '-q', 'origin', 'work/ER1.1'], m);
  assert.deepStrictEqual(bare(w, whole(w, 'work/ER1.1'), 1), ['late.txt: + the file itself (#0)', 'late.txt: + nobody read it (#0)']);
}));

test('R5.z: the last look finds a commit of the shared branch that names no issue', within([{ n: 1 }], async (w) => {
  await w.sync();
  w.hand(7, { 'x.txt': 'whose is it\n' }, 'A merge with other words');
  await w.build(1, { 'a.txt': 'a\n' });
  await w.answer(1, 'bless');
  assert.deepStrictEqual(bare(w, whole(w, 'work/ER1.1'), 1), ['x.txt: + the file itself (#0)', 'x.txt: + whose is it (#0)']);
}));

test('R5.z: where the tool itself would take unread work along, nothing goes in, and the tool says whose it is', within(two, async (w) => {
  await w.build(1, { 'a.txt': 'nobody read it\n' });
  await w.build(2, { 'b.txt': 'b\n' });
  await w.answer(2, 'bless');
  bend = (S) => { const { alone } = S; S.alone = (numbers, heads) => alone([1, ...numbers], heads); };
  try {
    assert.match(await w.look(), /#2: alone it is not what you read: a\.txt "\+ the file itself" of #1; a\.txt "\+ nobody read it" of #1; it goes into main after #1: bless it too/);
    assert.deepStrictEqual([w.files('main'), w.at(2)], [['shared.txt'], 'se:output-blessed']);
  } finally { bend = () => {}; }
}));

test('R5.z: what no look before the check could tell stops the merge right before main: nothing goes in, and the issue stays blessed', within(two, async (w) => {
  await w.build(1, { 'a.txt': 'nobody read it\n' });
  // #2 brought the work of #1 in as its own commit, and is not on the shared branch yet.
  const m = w.clone('main');
  sh(['checkout', '-q', '-b', 'work/ER1.2'], m);
  sh(['merge', '-q', '--squash', `origin/${DEV}`], m);
  w.put(m, { 'b.txt': 'b\n' }, 'Bring it in');
  w.send(m);
  w.handed(2);
  await w.answer(2, 'bless');
  assert.match(await w.look(), /#2: nothing goes into main: the change holds what no yes covers: .*a\.txt "\+ nobody read it" of #1.*It stays blessed; remedy: node flow\.html provisional/);
  assert.deepStrictEqual([w.files('main'), w.at(2)], [['shared.txt'], 'se:output-blessed']);
}));

test('R5.y, R5.o: the yes of a session to an output counts only with the words of the person: also for the other issue of a group', within([{ n: 1 }, { n: 2 }], async (w) => {
  await w.build(1, { 'shared.txt': 'one\ntwo 1\nthree\n' });
  await w.build(2, { 'shared.txt': 'one\ntwo 1 2\nthree\n' });
  await w.answer(1, 'send back', { text: 'And 3.' });
  await w.sync();
  await w.build(1, { 'shared.txt': 'one\ntwo 1 2 3\nthree\n' });
  for (const n of [1, 2]) await w.answer(n, 'bless');
  const said = w.issues[2].notes.findLast((c) => /se:answer/.test(c.body)), was = said.body;
  said.body = was.replace('"act":"bless"', '"act":"bless","by":"session"');
  assert.match(yesOf(card(w, 2)).why, /a session wrote the yes, without the words of the person/);
  assert.match(await w.look(), /#1: .*it goes into main after #2: bless it too/);
  assert.deepStrictEqual([w.show('main', 'shared.txt'), w.at(1)], ['one\ntwo\nthree', 'se:output-blessed']);
  said.body = `${was.replace('"act":"bless"', '"act":"bless","by":"session"')}\n\nThe person said "yes, #2 is good".`;
  assert.match(yesOf(card(w, 2)).why, /it waits for a yes to its output/, 'the look has sent it back to the person');
  assert.strictEqual(yesOf({ ...card(w, 2), state: 'done' }).why, undefined);
}));

test('R5.y: the last look takes no yes that the text, the design or a newer answer left behind', within([{ n: 1, asks: true }], async (w) => {
  await w.build(1, { 'a.txt': 'a\n' }, deciding(bodyOf(1, true)));
  const why = () => yesOf(card(w, 1)).why || '';
  assert.match(why(), /no yes to its output/);
  await w.answer(1, 'bless');
  assert.strictEqual(why(), '');
  const { body, notes } = w.issues[1];
  w.issues[1].body = body.replace(/(## Design[\s\S]*?Bottom line:)[^\n]*/, '$1 another design.');
  assert.match(why(), /its design has changed since the yes/);
  w.issues[1].body = body.replace('OP1: `count` | `tally`', 'OP1: `tally` | `count`');
  assert.match(why(), /its text has changed since the yes/);
  w.issues[1].body = body;
  // The rule of the tool accepts no provisional output, and a yes without its design is none.
  const yes = notes[notes.length - 1];
  const said = yes.body;
  yes.body = said.replace(/,"design":"[0-9a-f]+"/, '');
  assert.match(why(), /leaves its design out/);
  yes.body = said;
  w.issues[1].labels = [{ name: 'se:package' }, { name: 'se:wait-output' }, { name: 'se:provisional' }];
  await w.answer(1, 'send back', { text: 'No.' });
  assert.match(why(), /no yes to its output/);
}));
