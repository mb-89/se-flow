// The yes of the person to provisional work under stress (SPEC R5.y, R5.z): each case is a fault that a review found in it. The merge takes exactly
// what they said yes to: the work, the decisions and the design. What they or a worker wrote on an issue stays there.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { sh } = require('./actions.js');
const { DEV, DESIGN, bodyOf, deciding, within } = require('./provisional-world.js');
const { here } = require('../src/node/provisional.js');
const { tmp } = require('./tmp.js');

const PROVISIONAL = 'se:provisional se:wait-output';
const decision = (n, text) => `Provisional ER1.${n} #${n}\n\nProvisional decisions:\n- ${text}\n`;

test('R5.z: a merge by hand of one more commit after the yes waits for a second one, with its decision on the issue', within([{ n: 1 }], async (w) => {
  await w.build(1, { 'a.txt': 'a\n' });
  await w.answer(1, 'bless');
  w.hand(1, { 'more.txt': 'nobody read it\n' }, decision(1, 'More of it; instead of less; why: it fits.'));
  assert.match(await w.look(), /#1: waits for the person.*work of it that the yes was not for/);
  assert.deepStrictEqual([w.files('main'), w.at(1)], [['shared.txt'], PROVISIONAL]);
  assert.match((await w.sync()).did.join('\n'), /ER1\.1 \(#1\) waits for the person, provisional, with 1 decision from 2 commits/);
  assert.match(w.issues[1].body, /\| CH1 \| More of it \| less \| it fits \|/);
  await w.answer(1, 'bless');
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.at(1)], [['a.txt', 'more.txt', 'shared.txt'], 'closed']);
}));

test('R5.y: a red merge ends the yes to the decisions too: the rework waits for the person, and no rule accepts it', within([{ n: 1, asks: true }], async (w) => {
  await w.build(1, { 'f.js': 'module.exports = 1;\n' }, deciding(bodyOf(1, true)));
  await w.answer(1, 'bless');
  w.check = () => 'failure';
  await w.look();
  assert.strictEqual(w.at(1), 'se:provisional se:sent-back');
  w.check = () => 'success';
  await w.claim(1);
  w.write(1, { 'f.js': 'module.exports = 2;\n' });
  await w.push(1, deciding(bodyOf(1, true)).replace('OP1: `count` | `tally`', 'OP1: `tally` | `count`'));
  await w.look();
  assert.deepStrictEqual([w.at(1), sh(['ls-tree', '--name-only', 'main', 'f.js'], w.git)], [PROVISIONAL, '']);
}));

test('R5.z: the shared branch is never the base: the command and the hand-in refuse the setting, and the merge lets nothing through but the commit that was read', within([{ n: 1 }, { n: 2 }], async (w) => {
  assert.throws(() => here('o/r', { base: 'main', provisional_branch: 'main' }), /provisional_branch and runner_base are both main.*remedy:/);
  await w.build(1, { 'a.txt': 'a\n' });
  await w.answer(1, 'bless');
  // Another issue stands on it: only the shared branch knows its own work.
  await w.build(2, { 'a.txt': 'a\n2\n' });
  await w.answer(2, 'bless');
  assert.match(await w.look({ provisional_branch: 'main' }), /#2: its (own work|branch holds the work)/);
  assert.deepStrictEqual([w.files('main'), w.show('main', 'a.txt'), w.at(2)], [['a.txt', 'shared.txt'], 'a', 'se:output-blessed']);
  // Another name for the branch goes on from what the branches hold.
  await w.look({ provisional_branch: 'renamed/dev' });
  assert.deepStrictEqual([w.show('main', 'a.txt'), w.at(1), w.at(2)], ['a\n2', 'closed', 'closed']);
}));

test('R5.z: a line in a commit message carries no unread commit past the yes', within([{ n: 1 }], async (w) => {
  await w.build(1, { 'a.txt': 'a\n' });
  await w.answer(1, 'bless');
  const m = w.clone('work/ER1.1');
  w.put(m, { 'late.txt': 'nobody read it\n' }, `More\n\nProvisional-Work: ${w.tip('work/ER1.1')}`);
  sh(['push', '-q', 'origin', 'work/ER1.1'], m);
  await w.look();
  assert.ok(!w.files('main').includes('late.txt'));
}));

test('R5.y: a design that changed after the yes is read once more, and the second yes covers it again', within([{ n: 1 }], async (w) => {
  await w.build(1, { 'a.txt': 'a\n' });
  await w.answer(1, 'bless');
  w.issues[1].body = w.issues[1].body.replace(/(## Design[\s\S]*?Bottom line:)[^\n]*/, '$1 an entirely different design.');
  assert.match(await w.look(), /#1: waits for the person.*its design has changed since the yes/);
  assert.deepStrictEqual([w.files('main'), w.at(1)], [['shared.txt'], PROVISIONAL]);
  await w.answer(1, 'bless');
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.at(1)], [['a.txt', 'shared.txt'], 'closed']);
}));

test('R5.y: whoever takes the mark provisional off by hand gets no merge without a yes to the design', within([{ n: 1, asks: true }], async (w) => {
  await w.build(1, { 'a.txt': 'a\n' }, deciding(bodyOf(1, true)));
  w.issues[1].labels = w.issues[1].labels.filter((l) => l.name !== 'se:provisional');
  await w.answer(1, 'bless');
  assert.match(await w.look(), /#1: waits for the person\. Bless it with its design/);
  assert.deepStrictEqual([w.files('main'), w.at(1)], [['shared.txt'], PROVISIONAL]);
}));

test('R5.z: work merged by hand in several commits shows the decisions of all of them', within([{ n: 1 }], async (w) => {
  await w.sync();
  w.hand(1, { 'a.txt': 'a\n' }, decision(1, 'The word is `count`; instead of `tally`; why: it is shorter.'));
  w.hand(1, { 'b.txt': 'b\n' }, decision(1, 'The table stays; instead of a list; why: one form.'));
  assert.match((await w.sync()).did.join('\n'), /ER1\.1 \(#1\) waits for the person, provisional, with 2 decisions from 2 commits/);
  assert.match(w.issues[1].body, /\| CH1 \| The word is `count` \| `tally` \|[^\n]*\n\| CH2 \| The table stays \| a list \|/);
  await w.answer(1, 'bless');
  await w.look();
  assert.deepStrictEqual([w.files('main'), w.at(1)], [['a.txt', 'b.txt', 'shared.txt'], 'closed']);
}));

test('R5.z: a rework by hand that decides an open point in another way takes the place of the row that was sent back', within([{ n: 1, asks: true }], async (w) => {
  await w.build(1, { 'a.txt': 'count\n' }, deciding(bodyOf(1, true)));
  await w.answer(1, 'send back', { lines: { CH1: 'send-back' }, notes: { CH1: 'Take the other option: `tally`' } });
  await w.sync();
  w.issues[1].notes[w.issues[1].notes.length - 1].created_at = new Date(Date.now() - 5000).toISOString();
  w.hand(1, { 'a.txt': 'tally\n' }, decision(1, 'OP1: `tally`; instead of `count`; why: the person said so.'));
  await w.sync();
  assert.strictEqual(w.at(1), PROVISIONAL);
  const rows = w.issues[1].body.match(/^\| CH\d+ .*$/gm);
  assert.deepStrictEqual(rows, ['| CH2 | OP1: `tally` | `count` | the person said so |']);
}));

test('R5.z: what the person or a worker wrote on an issue stays, also in the moment the command reads a commit in', within([1, 2, 3].map((n) => ({ n })), async (w) => {
  const full = bodyOf(1).replace(/(## Implementation[\s\S]*?)(\n### |\nBottom line:)/, '$1\nMARKER1 the run is green.\n$2');
  w.issues[1].body = full;
  w.issues[2].body = `${DESIGN(bodyOf(2))}\n## Implementation\n\nMARKER2 of the owner: keep the old format.\n\n## Remarks\n\nMARKER3 of the owner.\n`;
  await w.sync();
  for (const n of [1, 2, 3]) w.hand(n, { [`f${n}.txt`]: 'x\n' }, decision(n, `A${n}; instead of B; why: C.`));
  // The owner edits #3 after the command read it, and before it writes.
  let edited = false;
  const { request } = w;
  const slow = async (method, p, b) => {
    if (!edited && method === 'PATCH' && /issues\/1$/.test(p)) { edited = true; w.issues[3].body = w.issues[3].body.replace('Bottom line:', 'Bottom line: MARKER4'); }
    return request(method, p, b);
  };
  const did = (await w.sync({ request: slow })).did.join('\n');
  assert.ok(edited, did);
  assert.match(did, /ER1\.2 \(#2\): its work is on provisional\/dev, and its issue does not show it: /);
  assert.match(did, /ER1\.3 \(#3\): its work is on provisional\/dev, and its issue does not show it: somebody changed it in the same moment/);
  for (const [n, re] of [[1, /MARKER1[\s\S]*\| A1 \| B \|/], [2, /MARKER2[\s\S]*MARKER3/], [3, /MARKER4/]]) assert.match(w.issues[n].body, re);
  assert.deepStrictEqual([1, 2, 3].map(w.at), [PROVISIONAL, 'se:wait-input', 'se:wait-input']);
}));

test('R5.z: an issue that the person dropped, parked or kept for a session stays where they put it', within([1, 2, 3].map((n) => ({ n })), async (w) => {
  await w.sync();
  for (const n of [1, 2, 3]) w.hand(n, { [`f${n}.txt`]: 'x\n' }, `Provisional ER1.${n} #${n}`);
  await w.answer(1, 'backlog', { text: 'I do not want this now.' });
  w.issues[2].labels.push({ name: 'se:parked' });
  w.issues[3].labels.push({ name: 'se:with-person' });
  const was = [1, 2, 3].map(w.at);
  const did = (await w.sync()).did.join('\n');
  assert.match(did, /ER1\.1 \(#1\) went out of provisional\/dev, for it was dropped/);
  assert.match(did, /ER1\.2 \(#2\): its work is on provisional\/dev, and its issue does not show it: it has the mark parked/);
  assert.match(did, /ER1\.3 \(#3\): .*it has the mark with-person/);
  assert.deepStrictEqual([1, 2, 3].map(w.at), was);
  assert.deepStrictEqual(w.files(DEV), ['f2.txt', 'f3.txt', 'shared.txt']);
}));

test('R5.z: the command works in a checkout that holds the newest commits alone', within([{ n: 1 }, { n: 2 }], async (w) => {
  for (const n of [1, 2]) await w.build(n, { [`f${n}.txt`]: 'x\n' });
  sh(['branch', '-D', DEV], w.git);
  for (let i = 0; i < 3; i += 1) w.main({ 'new.txt': `${i}\n` });
  const tree = tmp();
  sh(['clone', '-q', '--depth', '1', '--no-single-branch', `file://${w.git}`, tree]);
  assert.deepStrictEqual((await w.sync({ tree })).live.map((x) => x.card), [1, 2]);
}));

test('R5.z: the command reads every issue that waits, however many there are', within(Array.from({ length: 130 }, (x, i) => ({ n: i + 1, state: 'se:wait-output', text: bodyOf(i + 1) })), async (w) => {
  for (const n of [1, 101, 130]) { sh(['branch', `work/ER1.${n}`, 'main'], w.git); w.write(n, { [`f${n}.txt`]: 'x\n' }); }
  assert.deepStrictEqual((await w.sync()).live.map((x) => x.card), [1, 101, 130]);
}));

// Six times the square of the issues was the fault: 40 issues took 9,600 programs, and 130 took seven minutes.
const N = Number(process.env.FLOW_MANY || 40);
test('R5.z: the command asks git and GitHub a few times for each issue, and not for each pair of them', within(Array.from({ length: N }, (x, i) => ({ n: i + 1, state: 'se:wait-output', text: bodyOf(i + 1) })), async (w) => {
  const m = w.clone('main');
  for (let n = 1; n <= N; n += 1) { sh(['checkout', '-q', '-b', `work/ER1.${n}`, 'origin/main'], m); w.put(m, { [`f${n}.txt`]: 'x\n' }, `Build ${n}`); }
  sh(['push', '-q', 'origin', '--all'], m);
  for (const [most, did] of [[25, N], [12, 0]]) {
    const before = w.calls.length;
    const { all, runs, done } = w.counted();
    const r = await w.sync();
    done();
    assert.deepStrictEqual([r.did.length, r.live.length], [did, N]);
    assert.ok(runs() <= most * N, `${runs()} git programs for ${N} issues: ${JSON.stringify(all.reduce((o, x) => ({ ...o, [x]: (o[x] || 0) + 1 }), {}))}`);
    assert.ok(w.calls.length - before <= 10, `${w.calls.length - before} requests`);
  }
}));
