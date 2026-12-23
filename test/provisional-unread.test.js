// What nobody read, and what they read (SPEC R5.w): each case is a fault that a review of the last look found. Commits by hand in every place where a
// person, an integrator or a worker can make one; and with the setting off, a merge like any before it.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { sh } = require('./actions.js');
const { DEV, bodyOf, within } = require('./provisional-world.js');
const { uncovered } = require('../src/node/covered.js');
const { repository } = require('../src/node/repository.js');
const { BOT_EMAIL } = require('../src/node/runner/git.js');

const PROVISIONAL = 'se:provisional se:wait-output';
const OFF = { setting: 'off' };
const [ONE, TWO] = [[{ n: 1 }], [{ n: 1 }, { n: 2 }]];
const dev = (w) => sh(['branch', DEV, 'main'], w.git);
// An issue the usual way: the yes to its design, the build, the yes to its output.
const usual = async (w, n, files, more) => { await w.answer(n, 'bless'); await w.claim(n); w.write(n, files, more); await w.push(n, bodyOf(n)); await w.answer(n, 'bless'); };
const rebased = (m, words) => { sh(['pull', '-q', '--rebase', 'origin', 'main'], m); if (words) sh(['commit', '-q', '--amend', '-m', words], m); sh(['push', '-q', '-f', 'origin', 'HEAD'], m); };

// ---------- the setting is off ----------

test('R5.v: off: a look that ended with main merged into the branch keeps the yes: the next one goes on', within(ONE, async (w) => {
  await usual(w, 1, { 'a.txt': 'a\n' });
  w.main({ 'm.txt': 'm\n' });
  w.check = () => 'cancelled';
  await w.look();
  w.check = () => 'success';
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.at(1)], [['a.txt', 'm.txt', 'shared.txt'], 'closed']);
}, OFF));

test('R5.v: off: whoever brings the branch up to date with a merge of main needs no second yes', within(ONE, async (w) => {
  await usual(w, 1, { 'a.txt': 'a\n' });
  w.main({ 'm.txt': 'm\n' });
  const m = w.clone('work/ER1.1');
  sh(['merge', '-q', '--no-edit', 'origin/main'], m); w.send(m);
  await w.look();
  assert.strictEqual(w.at(1), 'closed');
}, OFF));

test('R5.v: off: what somebody merged into the shared branch before asks nobody again', within(TWO, async (w) => {
  dev(w);
  w.hand(1, { 'a.txt': 'first try\n' }, 'Provisional ER1.1 #1');
  await usual(w, 1, { 'a.txt': 'a\n' });
  w.hand(2, { 'b.txt': 'first try\n' }, 'Provisional ER1.2 #2');
  await usual(w, 2, { 'c.txt': 'c\n' }, (m) => sh(['merge', '-q', '--no-edit', 'origin/work/ER1.1'], m));
  await w.look();
  assert.deepStrictEqual([w.show('main', 'a.txt'), w.at(1), w.at(2)], ['a', 'closed', 'closed']);
}, OFF));

for (const [say, how, words] of [['off', OFF, 'Take in the review'], ['off', OFF, 'Provisional #51: the page'], ['on', undefined, 'Take in the remarks'], ['on', undefined, 'Take out #7: it was dropped'], ['on', undefined, 'Provisional #51: the page']]) {
  test(`R5.w: ${say}: a worker's commit is its work whatever its words, like "${words}"`, within(ONE, async (w) => {
    if (say === 'off') await w.answer(1, 'bless');
    await w.claim(1);
    const m = w.clone('work/ER1.1');
    // The worker is a run on GitHub, which writes under the name that the merge there has too.
    w.put(m, { 'a.txt': 'a\n' }, 'The command'); w.put(m, { 'b.txt': 'b\n' }, words); sh(['-c', `user.email=${BOT_EMAIL}`, '-c', 'user.name=x', 'commit', '-q', '--amend', '--reset-author', '--no-edit'], m); w.send(m);
    await w.push(1, bodyOf(1));
    await w.answer(1, 'bless');
    await w.look();
    assert.deepStrictEqual([w.files('main'), w.at(1)], [['a.txt', 'b.txt', 'shared.txt'], 'closed']);
  }, how));
}

test('R5.w: the setting goes off: the command ends what was begun, and touches no other issue', within([{ n: 1 }, { n: 2 }, { n: 3 }], async (w) => {
  await w.build(1, { 'shared.txt': 'one\ntwo A\nthree\n' });
  await w.build(2, { 'shared.txt': 'one\ntwo A B\nthree\n' });
  sh(['branch', 'work/ER1.3', 'main'], w.git); w.write(3, { 'c.txt': 'c\n' }); w.handed(3, false);
  Object.assign(w.issues[1], { state: 'closed', state_reason: 'not_planned' });
  await w.answer(2, 'bless');
  assert.match(await w.look({ provisional: 'off' }), /#2: it stands on #1, which is closed; remedy: node flow\.html provisional/);
  const { did } = await w.sync({ on: false });
  assert.match(did.join('\n'), /#1 went out/);
  assert.ok(!/#3/.test(did.join('\n')));
  assert.deepStrictEqual([w.at(2), w.at(3)], ['se:provisional se:sent-back', 'se:wait-output']);
}));

test('R5.w: with the setting off and no shared branch the command refuses', within(ONE, async (w) => {
  await assert.rejects(w.sync({ on: false }), /the setting provisional is off.*expected.*remedy:/);
}, OFF));

// ---------- work of others that comes by another way ----------

for (const way of ['rebase', 'squash']) {
  test(`R5.w: a ${way} brings no refused work of another issue back; a commit of its own may`, within(TWO, async (w) => {
    await w.sync();
    if (way === 'squash') await w.claim(2);
    await w.build(1, { 'a.txt': 'refused\n' });
    if (way === 'rebase') await w.claim(2);
    const m = w.clone('work/ER1.2');
    w.put(m, { 'b.txt': 'b\n' }, 'Build 2');
    w.main({ 'new.txt': 'n\n' });
    if (way === 'rebase') rebased(m); else { sh(['merge', '-q', '--squash', `origin/${DEV}`], m); sh(['commit', '-q', '-m', 'Bring it in'], m); w.send(m); }
    await w.answer(1, 'send back', { text: 'No.' });
    await w.sync();
    await assert.rejects(w.push(2, bodyOf(2)), /a\.txt "\+ refused" of #1.*expected its own work alone; remedy:/);
    // Whoever needs the same line writes it, and the person reads it as the work of this issue.
    w.put(m, { 'a.txt': null }, 'Without it');
    sh(['commit', '-q', '--allow-empty', '-m', 'Wait'], m);
    fs.writeFileSync(path.join(m, 'a.txt'), 'refused\n'); sh(['add', '-A'], m);
    const later = new Date(Date.now() + 5000).toISOString();
    require('node:child_process').execFileSync('git', ['commit', '-q', '-m', 'Its own'], { cwd: m, env: { ...process.env, GIT_AUTHOR_DATE: later } });
    w.send(m);
    await w.push(2, bodyOf(2));
    assert.strictEqual(w.at(2), PROVISIONAL);
  }));
}

test('R5.w: two that write the same line wait for each other: neither goes in without what was read', within(TWO, async (w) => {
  await w.sync();
  await w.claim(1); await w.claim(2);
  w.write(1, { 'same.txt': 'the same line\n' }); w.write(2, { 'same.txt': 'the same line\n', 'b.txt': 'b\n' });
  await w.push(1, bodyOf(1)); await w.push(2, bodyOf(2));
  await w.answer(2, 'bless');
  assert.match(await w.look(), /#2:.*goes into main after #1: bless it too/);
  assert.deepStrictEqual([w.files('main'), w.at(2)], [['shared.txt'], 'se:output-blessed']);
  await w.answer(1, 'bless');
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.at(1), w.at(2)], [['b.txt', 'same.txt', 'shared.txt'], 'closed', 'closed']);
}));

test('R5.w: a hand-in that holds the unfinished branch of another issue is refused', within(TWO, async (w) => {
  await w.sync();
  await w.claim(1); await w.claim(2);
  w.write(1, { 'a.txt': 'half done\n' });
  w.write(2, { 'b.txt': 'b\n' }, (m) => sh(['merge', '-q', '--no-edit', 'origin/work/ER1.1'], m));
  await assert.rejects(w.push(2, bodyOf(2)), /holds the work of work\/ER1\.1, which nobody handed in.*expected.*remedy:.*Nothing was handed in/);
  assert.ok(!w.files(DEV).includes('a.txt'));
}));

// ---------- merges by hand on the shared branch ----------

test('R5.w: main merged into the shared branch by hand changes no work that the person read', within(ONE, async (w) => {
  await w.build(1, { 'shared.txt': 'one\ncheck the owner\nthree\n', 'b.txt': 'b\n' });
  w.main({ 'shared.txt': 'one\n2\nthree\n' });
  const { did } = await w.sync();
  assert.match(did.join('\n'), /main conflicts with provisional\/dev in shared\.txt.*nothing to do here/);
  assert.ok(!/remedy: merge/.test(did.join('\n')));
  w.solve(DEV, 'main', { 'shared.txt': 'one\n2\nthree\n' }, 'Merge main');
  await w.answer(1, 'bless');
  assert.match(await w.look(), /#1: conflicts with main; back for rework/);
  assert.deepStrictEqual([w.files('main'), w.at(1)], [['shared.txt'], 'se:provisional se:sent-back']);
}));

for (const [say, read, made, extra] of [
  ['leaves a line out', 'a\ncheck the owner\n', 'a\n', {}],
  ['brings a line back that the work does not hold', 'a\n', 'a\nbad\n', {}],
  ['puts a line at another place', 'if (sure) {\n  ask();\n}\nremove();\n', 'if (sure) {\n  ask();\nremove();\n}\n', {}],
]) {
  test(`R5.w: a join by hand that ${say} waits for the person, who reads it so`, within(ONE, async (w) => {
    await w.sync(); await w.claim(1);
    w.write(1, { 'a.txt': read, 'b.txt': 'b\n' });
    w.handed(1);
    await w.answer(1, 'bless');
    w.solve(DEV, 'work/ER1.1', { 'a.txt': made, ...extra }, 'Provisional ER1.1 #1');
    assert.match(await w.look(), /#1: waits for the person/);
    assert.deepStrictEqual([w.files('main'), w.at(1)], [['shared.txt'], PROVISIONAL]);
    await w.sync();
    assert.strictEqual(`${w.show('work/ER1.1', 'a.txt')}\n`, made);
    await w.answer(1, 'bless');
    await w.look();
    assert.deepStrictEqual([`${w.show('main', 'a.txt')}\n`, w.at(1)], [made, 'closed']);
  }));
}

test('R5.w: a refused line of the issue itself, that a later join by hand brings back, needs a yes that saw it', within(ONE, async (w) => {
  await w.build(1, { 'a.txt': 'a\nbad\n' });
  await w.answer(1, 'send back', { text: 'Without bad.' });
  await w.sync();
  const m = w.clone(DEV); sh(['checkout', '-q', '-B', 'work/ER1.1'], m); w.put(m, { 'a.txt': 'a\n' }, 'Again, without bad'); w.send(m, '-f');
  w.handed(1);
  await w.answer(1, 'bless');
  w.solve(DEV, 'work/ER1.1', { 'a.txt': 'a\nbad\n' }, 'Provisional ER1.1 #1');
  await w.look();
  assert.deepStrictEqual(w.files('main'), ['shared.txt']);
  await w.sync();
  assert.strictEqual(w.show('work/ER1.1', 'a.txt'), 'a\nbad');
}));

// ---------- what the last look compares ----------

test('R5.w: the last look sees the mode of a new file, a file that git shows no lines of, and a submodule that says to ignore it', within(ONE, async (w) => {
  const link = (m, c) => sh(['update-index', '--add', '--cacheinfo', `160000,${c.repeat(40)},lib`], m);
  const m = w.clone('main');
  for (const [f, t] of Object.entries({ '.gitattributes': 'lock.txt -diff\n', '.gitmodules': '[submodule "lib"]\n\tpath = lib\n\turl = https://example.com/lib\n\tignore = all\n', 'lock.txt': 'one\ntwo\n' })) fs.writeFileSync(path.join(m, f), t);
  sh(['add', '-A'], m); link(m, 'a'); sh(['commit', '-q', '-m', 'More'], m); w.send(m);
  sh(['pull', '-q'], w.tree);
  const make = (branch, from, change) => { const c = w.clone(from); sh(['checkout', '-q', '-b', branch], c); change(c); sh(['commit', '-q', '-m', branch], c); w.send(c); };
  const file = (c, f, t, mode = 0o644) => { fs.writeFileSync(path.join(c, f), t, { mode }); sh(['add', f], c); };
  make('read', 'main', (c) => { file(c, 'b.txt', 'b\n'); file(c, 'lock.txt', 'ONE\ntwo\n'); });
  make('mode', 'main', (c) => { file(c, 'b.txt', 'b\n', 0o755); file(c, 'lock.txt', 'ONE\ntwo\n'); });
  make('lock', 'main', (c) => { file(c, 'b.txt', 'b\n'); file(c, 'lock.txt', 'ONE\nTWO\n'); });
  make('moved', 'read', (c) => link(c, 'c'));
  const repo = repository({ tree: w.tree, repo: 'o/r' });
  await repo.fetch();
  const bare = (tip) => uncovered(repo, { from: repo.tip('main'), tip: repo.tip(tip), shared: '', issues: [{ number: 1, head: repo.tip('read') }] }).map((x) => `${x.file} ${x.line}`);
  assert.deepStrictEqual(bare('read'), []);
  assert.deepStrictEqual(bare('mode'), ['b.txt + the mode 100755']);
  assert.deepStrictEqual(bare('lock').sort(), ['lock.txt + TWO', 'lock.txt - two']);
  assert.deepStrictEqual(bare('moved').map((x) => x.slice(0, 26)).sort(), ['lib + Subproject commit ccc', 'lib - Subproject commit aaa'].map((x) => x.slice(0, 26)));
}));

test('R5.w: a hand-in says which new lines of main its merge left out', within(ONE, async (w) => {
  await w.claim(1);
  w.main({ 'new.txt': 'blessed before\n' });
  const m = w.clone('work/ER1.1');
  w.put(m, { 'b.txt': 'b\n' }, 'Build');
  sh(['merge', '-q', '-s', 'ours', '-m', 'Merge main', 'origin/main'], m); w.send(m);
  await w.push(1, bodyOf(1));
  assert.match(w.words(1), /took `main` in, and left out what had come there: new\.txt "blessed before"/);
}));

// ---------- the commit that names no issue, and issues that close and open ----------

test('R5.w: a commit given to an issue after its yes is read before it goes in', within(ONE, async (w) => {
  await w.sync();
  w.hand(7, { 'secret.txt': 'nobody read it\n', 'shared.txt': 'one\ntwo by hand\nthree\n' }, 'A repair by hand');
  await w.build(1, { 'shared.txt': 'one\ntwo by hand and 1\nthree\n' });
  await w.answer(1, 'bless');
  assert.match(await w.look(), /names no issue.*that one is read once more/);
  const [loose] = (await w.sync()).loose;
  await w.sync({ name: { commit: loose.commit.slice(0, 7), card: 1 } });
  assert.strictEqual(w.at(1), PROVISIONAL);
  await w.look();
  assert.ok(!w.files('main').includes('secret.txt'));
  await w.answer(1, 'bless');
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.at(1)], [['secret.txt', 'shared.txt'], 'closed']);
}));

test('R5.w: no commit goes to a closed issue, where nobody reads it', within(TWO, async (w) => {
  await w.sync();
  w.hand(7, { 'x.txt': 'x\n' }, 'A repair by hand');
  const [loose] = (await w.sync()).loose;
  w.issues[1].state = 'closed';
  await assert.rejects(w.sync({ name: { commit: loose.commit, card: 1 } }), /#1 is closed.*expected an open issue; remedy:/);
}));

test('R5.w: an issue closed as completed and opened again has its work back', within(ONE, async (w) => {
  await w.build(1, { 'a.txt': 'a\n' });
  Object.assign(w.issues[1], { state: 'closed', state_reason: 'completed' });
  await w.sync();
  Object.assign(w.issues[1], { state: 'open', state_reason: 'reopened' });
  await w.sync();
  await w.answer(1, 'bless');
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.at(1)], [['a.txt', 'shared.txt'], 'closed']);
}));

// ---------- work that no longer fits ----------

test('R5.w: a blessed rework that no longer fits on the shared branch goes in as it was read, and what stands on the old one is built again', within(TWO, async (w) => {
  await w.answer(1, 'bless');
  await w.build(1, { 'shared.txt': 'one\ntwo A\nthree\n' });
  await w.sync();
  await w.build(2, { 'shared.txt': 'one\ntwo A B\nthree\n' });
  await w.answer(1, 'send back', { text: 'AA please.' });
  await w.sync();
  await w.claim(1); w.write(1, { 'shared.txt': 'one\ntwo AA\nthree\n' }); await w.push(1, bodyOf(1));
  await w.answer(1, 'bless'); await w.answer(2, 'bless');
  await w.sync();
  await w.look();
  assert.deepStrictEqual([w.show('main', 'shared.txt'), w.at(1), w.at(2)], ['one\ntwo AA\nthree', 'closed', 'se:provisional se:sent-back']);
}));

test('R5.w: a rework whose branch shows the work of another issue in place of its own lines goes in with that one: nobody read them alone', within(TWO, async (w) => {
  await w.build(1, { 'shared.txt': 'one\ntwo A\nthree\n' });
  await w.build(2, { 'shared.txt': 'one\ntwo A B\nthree\n' });
  await w.answer(1, 'send back', { text: 'And a.txt.' });
  await w.sync();
  await w.build(1, { 'a.txt': 'a\n' });
  await w.answer(1, 'bless');
  assert.match(await w.look(), /#1: alone it is not what you read: shared\.txt "\+ two A" of #\d; it goes into main after #2: bless it too/);
  assert.deepStrictEqual([w.files('main'), w.at(1)], [['shared.txt'], 'se:output-blessed']);
  await w.answer(2, 'bless');
  await w.look();
  assert.deepStrictEqual([w.show('main', 'shared.txt'), w.files('main'), w.at(1), w.at(2)], ['one\ntwo A B\nthree', ['a.txt', 'shared.txt'], 'closed', 'closed']);
}));

test('R5.w: the claim of an issue that waits for work which does not fit there says to take another one', within([{ n: 1 }, { n: 2 }, { n: 3, blockedBy: [2] }], async (w) => {
  await w.build(1, { 'shared.txt': 'one\ntwo by 1\nthree\n' });
  sh(['branch', 'work/ER1.2', 'main'], w.git); w.write(2, { 'shared.txt': 'one\ntwo by 2\nthree\n' }); w.handed(2, false);
  await w.sync();
  await assert.rejects(w.claim(3), /#3 waits for #2, which does not fit on provisional\/dev.*expected.*remedy: take another issue/);
}));

test('R5.w: a hand-in that conflicts with what main has just got leaves that on the shared branch, so the remedy finds it', within(ONE, async (w) => {
  await w.claim(1);
  w.main({ 'shared.txt': 'one\ntwo of main\nthree\n' });
  w.write(1, { 'shared.txt': 'one\ntwo of 1\nthree\n' });
  await assert.rejects(w.push(1, bodyOf(1)), /conflicts with provisional\/dev in shared\.txt.*git merge origin\/provisional\/dev.*Nothing was handed in/);
  assert.strictEqual(w.show(DEV, 'shared.txt'), 'one\ntwo of main\nthree');
  w.solve('work/ER1.1', DEV, { 'shared.txt': 'one\ntwo of main and 1\nthree\n' }, 'Solve it');
  await w.push(1, bodyOf(1));
  assert.strictEqual(w.at(1), PROVISIONAL);
}));

// ---------- the order ----------

test('R5.w: two blessed issues where one waits for the other in its text, and the other changes its lines, go in together', within([{ n: 1 }, { n: 2, text: bodyOf(2).replace('blocked_by: []', 'blocked_by: [1]') }], async (w) => {
  await w.build(1, { 'a.txt': 'a\n' });
  await w.answer(1, 'send back', { text: 'No.' });
  await w.sync();
  sh(['branch', 'work/ER1.2', DEV], w.git); w.write(2, { 'b.txt': 'b\n' }); w.handed(2); await w.sync();
  await w.claim(1); w.write(1, { 'a.txt': 'a\n', 'b.txt': 'b 1\n' }, (m) => sh(['merge', '-q', '--no-edit', `origin/${DEV}`], m)); await w.push(1, bodyOf(1));
  await w.answer(1, 'bless'); await w.answer(2, 'bless');
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.at(1), w.at(2)], [['a.txt', 'b.txt', 'shared.txt'], 'closed', 'closed']);
}));

test('R5.w: one look merges all that is blessed, also where the later one comes first; the words ask for no yes that is there', within([{ n: 1 }, { n: 2 }, { n: 3 }], async (w) => {
  for (const n of [1, 2, 3]) await w.build(n, { 'shared.txt': `one\ntwo ${'ABC'.slice(0, n)}\nthree\n` });
  for (const n of [3, 2, 1]) await w.answer(n, 'bless');
  assert.ok(!/: bless (it|them|#\d)/.test(await w.look()));
  assert.deepStrictEqual([w.show('main', 'shared.txt'), w.at(1), w.at(2), w.at(3)], ['one\ntwo ABC\nthree', 'closed', 'closed', 'closed']);
}));
