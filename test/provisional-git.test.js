// The git of provisional work under stress (SPEC R5.z): each case is a fault that a review found in it, with real git. main never gets
// work that the person has not blessed, however the branches came to be, and nothing that they blessed is lost.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { sh } = require('./actions.js');
const { DEV, bodyOf, within } = require('./provisional-world.js');
const provisional = require('../src/provisional.js');

const two = [{ n: 1 }, { n: 2 }];

test('R5.z: a hand-in brings nothing back that the person refused of another issue', within(two, async (w) => {
  await w.build(1, { 'a.txt': 'a\n' });
  await w.claim(2);
  await w.answer(1, 'send back', { text: 'No.' });
  await w.sync();
  w.write(2, { 'b.txt': 'b\n' });
  await w.push(2, bodyOf(2));
  assert.deepStrictEqual(w.files(DEV), ['b.txt', 'shared.txt']);
  await w.answer(2, 'bless');
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.at(1), w.at(2)], [['b.txt', 'shared.txt'], 'se:provisional se:sent-back', 'closed']);
}));

test('R5.z: nor the old version of an issue that was reworked since', within(two, async (w) => {
  await w.build(1, { 'a.txt': 'a\n', 'bad.txt': 'what the person refuses\n' });
  await w.claim(2);
  await w.answer(1, 'send back', { text: 'Without bad.txt.' });
  await w.sync();
  await w.claim(1);
  w.write(1, { 'bad.txt': null });
  await w.push(1, bodyOf(1));
  w.write(2, { 'b.txt': 'b\n' });
  await w.push(2, bodyOf(2));
  assert.deepStrictEqual(w.files(DEV), ['a.txt', 'b.txt', 'shared.txt']);
  for (const n of [1, 2]) await w.answer(n, 'bless');
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.at(1), w.at(2)], [['a.txt', 'b.txt', 'shared.txt'], 'closed', 'closed']);
}));

test('R5.z: the shared branch is gone: a yes to one issue moves nothing of the other, and the one command brings both back', within(two, async (w) => {
  await w.build(1, { 'a.txt': 'a\n' });
  await w.build(2, { 'b.txt': 'b\n' });
  sh(['branch', '-D', DEV], w.git);
  await w.answer(2, 'bless');
  assert.match(await w.look(), /#2: its own work is not on provisional\/dev; remedy: node flow\.html provisional/);
  assert.deepStrictEqual(w.files('main'), ['shared.txt']);
  assert.match((await w.sync()).did.join('\n'), /provisional\/dev was gone: it goes on from [0-9a-f]{7}.*ER1\.2 \(#2\) joined provisional\/dev/s);
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.at(1), w.at(2)], [['b.txt', 'shared.txt'], 'se:provisional se:wait-output', 'closed']);
}));

test('R5.z: a pull and a push by hand hide no hand-in', within(two, async (w) => {
  await w.sync();
  const mine = w.clone(DEV);
  w.put(mine, { 'hand.txt': 'h\n' }, 'A repair by hand');
  await w.build(1, { 'a.txt': 'a\n' });
  await w.build(2, { 'b.txt': 'b\n' });
  sh(['pull', '-q', '--no-rebase', '--no-edit', 'origin', DEV], mine);
  sh(['push', '-q', 'origin', DEV], mine);
  const r = await w.sync();
  assert.deepStrictEqual(r.live.map((x) => x.card).sort(), [1, 2]);
  assert.deepStrictEqual(r.loose.map((x) => [x.subject, x.files]), [['A repair by hand', ['hand.txt']]]);
  await w.answer(2, 'bless');
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.at(1), w.at(2)], [['b.txt', 'shared.txt'], 'se:provisional se:wait-output', 'closed']);
}));

test('R5.z: a worker that merges main into its branch brings only its own work in', within(two, async (w) => {
  await w.build(1, { 'a.txt': 'a\n' });
  await w.claim(2);
  w.shift += 2000;
  w.main({ 'new.txt': 'new\n' });
  await w.sync();
  w.write(2, { 'b.txt': 'b\n' }, (m) => sh(['merge', '-q', '--no-edit', 'origin/main'], m));
  await w.push(2, bodyOf(2));
  await w.answer(2, 'bless');
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.at(1), w.at(2)], [['b.txt', 'new.txt', 'shared.txt'], 'se:provisional se:wait-output', 'closed']);
}));

test('R5.z: a branch made from the shared branch by hand brings no work along that was taken out since', within([{ n: 1 }, { n: 2, state: 'se:build', text: bodyOf(2) }], async (w) => {
  await w.build(1, { 'a.txt': 'a\n' });
  sh(['branch', 'work/ER1.2', DEV], w.git);
  w.write(2, { 'b.txt': 'b\n' });
  await w.answer(1, 'send back', { text: 'No.' });
  await w.sync();
  w.issues[2].labels = [{ name: 'se:package' }, { name: 'se:wait-output' }];
  w.waits(2);
  await w.answer(2, 'bless');
  assert.match(await w.look(), /#2: its own work is not on provisional\/dev; remedy: node flow\.html provisional/);
  assert.deepStrictEqual(w.files('main'), ['shared.txt']);
  await w.sync();
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.at(2)], [['b.txt', 'shared.txt'], 'closed']);
}));

test('R5.z: what was merged by hand and read in waits for the person: the merge sends none of it back, and none leaves the shared branch', within([1, 2, 3].map((n) => ({ n })), async (w) => {
  await w.sync();
  for (const n of [1, 2, 3]) w.hand(n, { [`f${n}.txt`]: 'x\n' }, `Provisional ER1.${n} #${n}\n\nWhat the person sees: a word.\n\nProvisional decisions:\n- A${n}; instead of B; why: C.\n`);
  await w.sync();
  const calls = w.words(1);
  await w.look();
  assert.deepStrictEqual([1, 2, 3].map(w.at), Array(3).fill('se:provisional se:wait-output'));
  assert.strictEqual(w.words(1), calls, 'and it says nothing on them');
  await w.sync();
  assert.deepStrictEqual(w.files(DEV), ['f1.txt', 'f2.txt', 'f3.txt', 'shared.txt']);
}));

test('R5.z: a send back by the tool takes no work out; one by the person does', within(two, async (w) => {
  await w.build(1, { 'a.txt': 'a\n' }, bodyOf(1).replace(/(## Implementation[\s\S]*?)\| yes \|/, '$1| no |'));
  assert.match(await w.look(), /#1: goes back to a worker/);
  assert.strictEqual(w.at(1), 'se:provisional se:sent-back');
  assert.deepStrictEqual((await w.sync()).did, []);
  assert.deepStrictEqual(w.files(DEV), ['a.txt', 'shared.txt']);
}));

test('R5.z: a yes to work that removes the lines of another issue waits for that issue, so the removal stands in main', within(two, async (w) => {
  await w.build(1, { 'a.txt': 'a\n', 'shared.txt': 'one\ntwo\nBAD LINE\nthree\n' });
  await w.build(2, { 'a.txt': null, 'b.txt': 'b\n', 'shared.txt': 'one\ntwo\nthree\n' });
  assert.deepStrictEqual(provisional.firstOf(w.issues[2].notes), [1]);
  await w.answer(2, 'bless');
  await w.look();
  assert.deepStrictEqual(w.files('main'), ['shared.txt']);
  await w.answer(1, 'bless');
  await w.look();
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.show('main', 'shared.txt'), w.at(1), w.at(2)], [['b.txt', 'shared.txt'], 'one\ntwo\nthree', 'closed', 'closed']);
  await w.sync();
  assert.strictEqual(sh(['diff', '--stat', 'main', DEV], w.git), '');
}));

test('R5.z: a repair in a merge by hand goes to main with its issue', within(two, async (w) => {
  await w.sync();
  w.hand(1, { 'shared.txt': 'one\nTWO\nthree\n' }, 'Provisional ER1.1 #1');
  w.hand(2, { 'b.txt': 'b\n' }, 'Provisional ER1.2 #2', { from: 'main', more: { 'b.txt': 'b\nrepaired in the merge\n' } });
  await w.sync();
  await w.answer(2, 'bless');
  await w.look();
  assert.deepStrictEqual([w.at(2), w.files('main'), w.show('main', 'b.txt'), w.show('main', 'shared.txt')], ['closed', ['b.txt', 'shared.txt'], 'b\nrepaired in the merge', 'one\ntwo\nthree']);
}));

test('R5.z: a no takes the work out, and nothing of main that came in with it', within(two, async (w) => {
  await w.sync();
  w.main({ 'new.txt': 'new\n' });
  w.hand(2, { 'b.txt': 'b\n' }, 'Provisional ER1.2 #2', { from: 'main' });
  await w.sync();
  await w.answer(2, 'send back', { text: 'No.' });
  await w.sync();
  assert.deepStrictEqual(w.files(DEV), ['new.txt', 'shared.txt']);
}));

test('R5.z: a merge by hand that names no issue is shown, and what stands on it stays blessed; the command gives it its issue', within(two, async (w) => {
  await w.sync();
  w.hand(1, { 'a.txt': 'a\n' }, 'ER1.1 (#1): the word, provisional');
  const [commit] = (await w.sync()).loose;
  assert.deepStrictEqual([commit.subject, commit.files], ['ER1.1 (#1): the word, provisional', ['a.txt']]);
  await w.build(2, { 'a.txt': 'a\nb\n' });
  await w.answer(2, 'bless');
  assert.match(await w.look(), /#2: it stands on the commit [0-9a-f]{7} of provisional\/dev \("ER1\.1 \(#1\): the word, provisional"\).*remedy: node flow\.html provisional --commit [0-9a-f]{7} --card <n>/);
  assert.strictEqual(w.at(2), 'se:output-blessed');
  const r = await w.sync({ name: { commit: commit.commit, card: 1 } });
  assert.match(r.did.join('\n'), /ER1\.1 \(#1\) waits for the person, provisional/);
  assert.deepStrictEqual(r.loose, []);
  await w.answer(1, 'bless');
  await w.look();
  await w.look();
  assert.deepStrictEqual([w.at(1), w.at(2), w.show('main', 'a.txt')], ['closed', 'closed', 'a\nb']);
}));

for (const why of ['not_planned', 'duplicate']) {
  test(`R5.z: an issue closed as ${why} leaves the shared branch, and work that changed its lines is built again without it`, within(two, async (w) => {
    await w.build(1, { 'a.txt': 'a\n' });
    await w.build(2, { 'a.txt': 'a\nb\n' });
    await w.answer(2, 'bless');
    Object.assign(w.issues[1], { state: 'closed', state_reason: why });
    assert.match(await w.look(), /#2: it stands on #1, which is closed; remedy: node flow\.html provisional/);
    assert.match((await w.sync()).did.join('\n'), /ER1\.1 \(#1\) went out of provisional\/dev, for it was dropped\..*ER1\.2 \(#2\) goes back to a worker/s);
    assert.deepStrictEqual(w.files(DEV), ['shared.txt']);
    assert.strictEqual(w.at(2), 'se:provisional se:sent-back');
    assert.deepStrictEqual((await w.sync()).did, []);
    await w.claim(2);
    w.write(2, { 'a.txt': 'b\n' }, (m) => { try { sh(['merge', '-q', '--no-edit', `origin/${DEV}`], m); } catch (e) { /* its own version stands */ } });
    await w.push(2, bodyOf(2));
    await w.answer(2, 'bless');
    await w.look();
    assert.deepStrictEqual([w.at(2), w.show('main', 'a.txt')], ['closed', 'b']);
  }));
}
