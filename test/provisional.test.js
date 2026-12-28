// Provisional work (SPEC R5.y, R5.z), rehearsed with real git: sessions claim and hand in, the integrator runs its one command, the person
// answers, and the job of flow-merge, with the workflow text that setup writes, moves each issue's own work to main.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { sh } = require('./actions.js');
const { tmp } = require('./tmp.js');
const { DEV, bodyOf, deciding, start } = require('./provisional-world.js');
const acts = require('../src/acts.js');
const template = require('../src/template/index.js');
const provisional = require('../src/provisional.js');
const { fromIssue } = require('../src/card.js');
const { mk, world: plans } = require('./helpers.js');
const pull = require('../src/pull.js');
const { issue } = require('./fixtures/acts/github.js');

test('R5.y, R5.z: a design that waits is built on the shared branch, its worker decides the open points, others build on it, and main gets each issue\'s own work after its bless', async () => {
  const w = await start([{ n: 1, asks: true }, { n: 2, blockedBy: [1] }, { n: 3 }]);
  try {
    const got = await w.claim(1);
    assert.match(got.provisional, /^Provisional: the person has not said yes to its design\. Its branch starts from `provisional\/dev`/);
    assert.strictEqual(w.at(1), 'se:build se:provisional');
    assert.doesNotMatch(w.words(1), /[Bb]lessed/);
    assert.match(sh(['log', '-1', '--format=%s', 'work/ER1.1'], w.git), /the provisional design/);
    await assert.rejects(w.claim(2), /open blockers #1/, 'its blocker is not handed in');
    w.write(1, { 'a.txt': 'a\n' });
    await assert.rejects(w.push(1, bodyOf(1, true)), /open point OP1 of the design .*decide it yourself.*### Choices/s);
    assert.deepStrictEqual(w.log(DEV), ['base'], 'a refused hand-in joins nothing');
    await w.push(1, deciding(bodyOf(1, true)));
    assert.strictEqual(w.at(1), 'se:provisional se:wait-output');
    assert.strictEqual(w.log(DEV)[0], 'Provisional ER1.1 #1');
    assert.match(sh(['log', '-1', '--format=%b', DEV], w.git), /Provisional decisions:\n- OP1: `count`; instead of `tally`; why: It is the shorter word/);

    const two = await w.claim(2);
    assert.match(two.provisional, /it stands on ER1\.1 \(#1\), handed in and not merged yet/);
    assert.ok(w.files('work/ER1.2').includes('a.txt'), 'the work it stands on is there');
    w.write(2, { 'a.txt': 'a\nb\n' });
    await w.push(2, bodyOf(2));
    assert.match(w.words(2), /cannot go into main alone\. Bless it together with ER1\.1 \(#1\), which must go in first/);
    assert.deepStrictEqual(provisional.firstOf(w.issues[2].notes), [1]);
    await w.build(3, { 'c.txt': 'c\n' });
    assert.deepStrictEqual(provisional.firstOf(w.issues[3].notes), []);
    assert.deepStrictEqual(w.files('main'), ['shared.txt'], 'nothing provisional is in main');

    // No rule accepts it, and no bless of the output alone.
    await w.merge();
    assert.deepStrictEqual([1, 2, 3].map(w.at), Array(3).fill('se:provisional se:wait-output'));
    // One yes for the design, the decisions and the result.
    await w.answer(3, 'bless');
    assert.strictEqual(w.at(3), 'se:output-blessed');
    assert.match(w.words(3), /\*\*Blessed\*\* \(design, its decisions and the output\)/);
    await w.merge();
    assert.strictEqual(w.at(3), 'closed');
    assert.deepStrictEqual(w.files('main'), ['c.txt', 'shared.txt'], 'its own work alone, though its branch held that of #1 and #2');
    // The second of a group waits for the first.
    await w.answer(2, 'bless');
    assert.match(await w.merge(), /#2: waits until what it depends on is merged/);
    await w.answer(1, 'bless');
    await w.merge();
    assert.deepStrictEqual([1, 2].map(w.at), ['closed', 'closed'], w.words(2));
    assert.strictEqual(w.show('main', 'a.txt'), 'a\nb');
    // The shared branch takes main in, and nothing is left on it.
    const r = await w.sync();
    assert.deepStrictEqual(r.live, []);
    assert.strictEqual(sh(['diff', '--stat', 'main', DEV], w.git), '');
  } finally { await w.close(); }
});

test('R5.z: a no takes the work out of the shared branch and names what stands on it; the rework gets its work back, and nothing is built twice', async () => {
  const w = await start([{ n: 1, asks: true }, { n: 2, blockedBy: [1] }]);
  try {
    await w.build(1, { 'a.txt': 'a\n', 'shared.txt': 'ONE\ntwo\nthree\n' }, deciding(bodyOf(1, true)));
    await w.build(2, { 'b.txt': 'b\n', 'shared.txt': 'ONE\ntwo\nTHREE\n' });
    await w.answer(1, 'send back', { lines: { CH1: 'send-back' }, notes: { CH1: 'Take the other option: `tally`' }, built: ['#2'] });
    assert.match(w.words(1), /built on it, so look at them too: #2/);
    assert.strictEqual(w.at(1), 'se:provisional se:sent-back');
    const out = await w.sync();
    assert.match(out.did.join('\n'), /ER1\.1 \(#1\) went out of provisional\/dev, for it was sent back\. Look at what stands on it: ER1\.2 \(#2\)\./);
    assert.deepStrictEqual(w.files(DEV), ['b.txt', 'shared.txt']);
    assert.strictEqual(w.show(DEV, 'shared.txt'), 'one\ntwo\nTHREE');
    assert.deepStrictEqual((await w.sync()).did, [], 'a second run changes nothing');

    await w.claim(1);
    assert.deepStrictEqual(w.files('work/ER1.1'), ['a.txt', 'b.txt', 'shared.txt'], 'the work is back, on the newest shared branch');
    w.write(1, { 'a.txt': 'tally\n' });
    await w.push(1, deciding(bodyOf(1, true)).replace('OP1: `count` | `tally`', 'OP1: `tally` | `count`'));
    assert.strictEqual(w.show(DEV, 'shared.txt'), 'ONE\ntwo\nTHREE');
    for (const n of [1, 2]) await w.answer(n, 'bless');
    await w.merge();
    assert.deepStrictEqual([1, 2].map(w.at), ['closed', 'closed'], w.words(1) + w.words(2));
    assert.strictEqual(w.show('main', 'a.txt'), 'tally');
    assert.strictEqual(w.show('main', 'shared.txt'), 'ONE\ntwo\nTHREE');
  } finally { await w.close(); }
});

test('R4.f, R5.z: a provisional build is held to its design before its work joins; what others did on the shared branch is no change of its own', async () => {
  const w = await start([{ n: 1 }, { n: 2 }]);
  try {
    await w.build(1, { 'a.txt': 'a\n' });
    const at = w.log(DEV).length;
    await w.claim(2);
    w.write(2, { 'b.txt': 'b\n', 'other.txt': 'x\n' });
    await assert.rejects(w.push(2, bodyOf(2)), (e) => /`other\.txt` changed, and `where` does not name it/.test(e.message) && !/a\.txt` changed/.test(e.message));
    assert.strictEqual(w.log(DEV).length, at, 'a refused hand-in joins nothing');
    assert.strictEqual(w.at(2), 'se:build se:provisional');
    w.write(2, {}, (mine) => sh(['rm', '-q', 'other.txt'], mine));
    await w.push(2, bodyOf(2));
    assert.match(w.issues[2].body, /### Changes\n\n- `b\.txt` \+1 -0\n/, 'its own changes alone');
    assert.strictEqual(w.log(DEV)[0], 'Provisional ER1.2 #2');
  } finally { await w.close(); }
});

test('R5.o, R5.z: a blessed work that conflicts with main and is reworked asks for a second yes, and main gets the rework, not the work of before', async () => {
  const w = await start([{ n: 1 }]);
  try {
    await w.build(1, { 'shared.txt': 'ONE\ntwo\nthree\n' });
    const mine = tmp();
    sh(['clone', '-q', `file://${w.git}`, mine]);
    fs.writeFileSync(path.join(mine, 'shared.txt'), 'uno\ntwo\nthree\n');
    sh(['commit', '-q', '-am', 'By hand'], mine); sh(['push', '-q', 'origin', 'main'], mine);
    await w.answer(1, 'bless');
    await w.merge();
    assert.strictEqual(w.at(1), 'se:provisional se:sent-back', w.words(1));
    await w.claim(1);
    w.write(1, { 'shared.txt': 'ONE uno\ntwo\nthree\n' }, (at) => { try { sh(['merge', '-q', 'origin/main'], at); } catch (e) { /* the files that follow solve it */ } });
    await w.push(1, bodyOf(1));
    await w.merge();
    assert.strictEqual(w.at(1), 'se:provisional se:wait-output', 'the first yes stands for nothing any more');
    assert.strictEqual(w.show('main', 'shared.txt'), 'uno\ntwo\nthree');
    await w.answer(1, 'bless');
    await w.merge();
    await w.sync();
    await w.merge();
    assert.strictEqual(w.show('main', 'shared.txt'), 'ONE uno\ntwo\nthree', `${w.at(1)}\n${w.words(1)}`);
    assert.strictEqual(w.at(1), 'closed');
  } finally { await w.close(); }
});

for (const [how, handIn] of [['by its hand-in', (w) => w.push(1, bodyOf(1))], ['past the hand-in, as a tool of before did it', (w) => { w.waits(1); w.issues[1].labels = [{ name: 'se:package' }, { name: 'se:wait-output' }]; }]]) test(`R5.o, R5.z: no yes stands after a join that brought the provisional work of another issue along, ${how}, and main never gets that work`, async () => {
  const w = await start([{ n: 1, state: 'se:build', text: bodyOf(1) }, { n: 2 }]);
  try {
    // The first one has a blessed design, and its branch is beside the shared one.
    const m = w.clone('main');
    sh(['checkout', '-q', '-b', 'work/ER1.1'], m);
    w.put(m, { 'shared.txt': 'ONE\ntwo\nthree\n' }, 'Build 1');
    sh(['push', '-q', 'origin', 'work/ER1.1'], m);
    w.waits(1);
    w.issues[1].labels = [{ name: 'se:package' }, { name: 'se:wait-output' }];
    // Code that nobody sees: what is in it would not stop a yes by itself.
    await w.build(2, { 'f.js': 'x\n' });
    w.main({ 'shared.txt': 'one\nTWO\nthree\n' });
    await w.answer(1, 'bless');
    await w.merge();
    assert.strictEqual(w.at(1), 'se:sent-back', w.words(1));
    assert.match(w.words(1), /The yes of the person stands where the join changes nothing that they see/);
    // Its rework takes the shared branch in, and with it the second one, which nobody blessed.
    await w.claim(1);
    w.write(1, { 'shared.txt': 'ONE\nTWO\nthree\n' }, (at) => { sh(['merge', '-q', '--no-edit', `origin/${DEV}`], at); try { sh(['merge', '-q', 'origin/main'], at); } catch (e) { /* the files that follow solve it */ } });
    await handIn(w);
    await w.merge();
    assert.strictEqual(w.at(1), 'se:wait-output', w.words(1));
    assert.match(w.words(1), /Waits for you: Bless it again: /);
    await w.answer(1, 'bless');
    const log = await w.merge();
    assert.doesNotMatch(sh(['ls-tree', '-r', '--name-only', 'main'], w.git), /f\.js/, log);
    assert.strictEqual(w.show('main', 'shared.txt'), w.at(1) === 'closed' ? 'ONE\nTWO\nthree' : 'one\nTWO\nthree');
    assert.ok(w.at(1) === 'closed' || /#2/.test(log), `it went in alone, or the log says whose work is in the way: ${log}`);
    assert.strictEqual(w.at(2), 'se:provisional se:wait-output');
  } finally { await w.close(); }
});

test('R5.z: work that a later issue changed stays when it is sent back, and its rework goes on top', async () => {
  const w = await start([{ n: 1 }, { n: 2, blockedBy: [1] }]);
  try {
    await w.build(1, { 'a.txt': 'a\n' });
    await w.build(2, { 'a.txt': 'ab\n' });
    await w.answer(1, 'send back', { text: 'Shorter.' });
    assert.match((await w.sync()).did.join('\n'), /ER1\.1 \(#1\) was sent back and stays on provisional\/dev: ER1\.2 \(#2\) changed the same lines \(a\.txt\)/);
    await w.claim(1);
    assert.strictEqual(w.show('work/ER1.1', 'a.txt'), 'ab');
    w.write(1, { 'a.txt': 'ab!\n' });
    await w.push(1, bodyOf(1));
    await w.answer(1, 'bless');
    const log = await w.merge();
    assert.match(log, /#1: .*it goes into main after #2: bless it too/s);
    assert.deepStrictEqual(provisional.firstOf(w.issues[1].notes), [2]);
  } finally { await w.close(); }
});

test('R5.z: work whose check is red without the others waits for them as one group, and is not checked again until they are in', async () => {
  const w = await start([{ n: 1 }, { n: 2 }]);
  try {
    await w.build(1, { 'a.txt': 'a\n' });
    await w.build(2, { 'b.txt': 'b\n' });
    w.check = (ref, sha) => { const all = w.files(sha); return all.includes('b.txt') && !all.includes('a.txt') ? 'failure' : 'success'; };
    await w.answer(2, 'bless');
    assert.match(await w.merge(), /#2: its check is red with main alone .*it goes into main after #1: bless it too/);
    const checks = w.checks.length;
    await w.merge();
    assert.strictEqual(w.checks.length, checks);
    assert.strictEqual(w.words(2).match(/Bless it together with ER1\.1 \(#1\)/g).length, 1);
    await w.answer(1, 'bless');
    await w.merge();
    await w.merge();
    assert.deepStrictEqual([1, 2].map(w.at), ['closed', 'closed']);
    assert.deepStrictEqual(w.files('main'), ['a.txt', 'b.txt', 'shared.txt']);
  } finally { await w.close(); }
});

test('R5.z: work that somebody merged there by hand goes to its issue: its decisions, for one review; then its own work goes to main', async () => {
  const w = await start([{ n: 1, state: 'se:backlog' }, { n: 2 }]);
  try {
    await w.sync();
    const mine = tmp();
    sh(['clone', '-q', '-b', DEV, `file://${w.git}`, mine]);
    const by = (n, file, message) => {
      sh(['checkout', '-q', '-b', `provisional/${n}`, DEV], mine);
      fs.writeFileSync(path.join(mine, file), `${n}\n`);
      sh(['add', '-A'], mine); sh(['commit', '-q', '-m', `Work ${n}`], mine);
      sh(['checkout', '-q', DEV], mine); sh(['merge', '-q', '--no-ff', '-m', message, `provisional/${n}`], mine);
    };
    by(2, 'b.txt', 'Provisional ER1.2 #2');
    by(1, 'a.txt', 'Provisional ER1.1 #1\n\nWhat the owner sees: nothing.\n\nProvisional decisions:\n- The word is `count`; instead of `tally`; why: it is shorter; if no: one line changes.\n- The table stays. Instead of: a list | or text.\n  Why: "one form". With a no: it goes.\n');
    sh(['push', '-q', 'origin', DEV], mine);
    const r = await w.sync();
    assert.match(r.did.join('\n'), /ER1\.1 \(#1\) waits for the person, provisional, with 2 decisions from 1 commit/);
    assert.strictEqual(w.at(1), 'se:provisional se:wait-output');
    const text = w.issues[1].body;
    assert.deepStrictEqual(template.gaps(text, 'wait-output', { trace: null }), []);
    assert.match(text, /\| CH1 \| The word is `count` \| `tally` \| it is shorter\. If no: one line changes \|\n\| CH2 \| The table stays \| a list \\\| or text \| "one form"\. If no: it goes \|/);
    assert.deepStrictEqual((await w.sync()).did, []);
    await w.answer(1, 'bless');
    await w.merge();
    assert.strictEqual(w.at(1), 'closed', w.words(1));
    assert.deepStrictEqual(w.files('main'), ['a.txt', 'shared.txt']);
  } finally { await w.close(); }
});

test('R5.z: a handed-in build with a blessed design joins too, so that others go on; main moves in the meantime', async () => {
  const w = await start([{ n: 1, state: 'se:wait-output', text: bodyOf(1) }, { n: 2, blockedBy: [1] }]);
  try {
    sh(['branch', 'work/ER1.1', 'main'], w.git);
    w.write(1, { 'a.txt': 'a\n' });
    await assert.rejects(w.claim(2), /#2 waits for #1, handed in and not on provisional\/dev.*node flow\.html provisional/);
    assert.match((await w.sync()).did.join('\n'), /ER1\.1 \(#1\) joined provisional\/dev/);
    await w.claim(2);
    assert.deepStrictEqual(w.files('work/ER1.2'), ['a.txt', 'shared.txt']);
    const mine = tmp();
    sh(['clone', '-q', `file://${w.git}`, mine]);
    fs.writeFileSync(path.join(mine, 'new.txt'), 'new\n');
    sh(['add', '-A'], mine); sh(['commit', '-q', '-m', 'By hand'], mine); sh(['push', '-q', 'origin', 'main'], mine);
    assert.match((await w.sync()).did.join('\n'), /main came into provisional\/dev/);
    assert.ok(w.files(DEV).includes('new.txt'));
  } finally { await w.close(); }
});

test('R5.y: a branch that holds the provisional work of another issue does not go into main', async () => {
  const w = await start([{ n: 1 }, { n: 2, state: 'se:wait-output', text: bodyOf(2) }]);
  try {
    await w.build(1, { 'a.txt': 'a\n' });
    sh(['branch', 'work/ER1.2', DEV], w.git);
    w.write(2, { 'b.txt': 'b\n' });
    w.waits(2);
    await w.answer(2, 'bless');
    assert.match(await w.merge(), /#2: its own work is not on provisional\/dev/);
    assert.deepStrictEqual(w.files('main'), ['shared.txt']);
    // The one command gives it its place, and then its own work goes alone.
    await w.sync();
    await w.merge();
    assert.strictEqual(w.at(2), 'closed', w.words(2));
    assert.deepStrictEqual(w.files('main'), ['b.txt', 'shared.txt']);
  } finally { await w.close(); }
});

test('R5.y: a decision is read however its writer set the stops, and its message reads back as it was', () => {
  const said = provisional.read('Title\n\nWhat the person sees: a word;\na line.\n\nProvisional decisions:\n- A stays. Instead of: B, which goes.\n  Why: "one form", and C. With a no: D.\n- The names pag-007; instead of the names form/... of the design. The register is newer. If no: nothing.\n- E; instead of F. If no: G.\n\nCo-Authored-By: X\n');
  assert.deepStrictEqual(said, { sees: 'a word; a line', decisions: [
    { choice: 'A stays', instead: 'B, which goes', why: '"one form", and C. If no: D' },
    { choice: 'The names pag-007', instead: 'the names form/... of the design', why: 'The register is newer. If no: nothing' },
    { choice: 'E', instead: 'F', why: 'If no: G' },
  ] });
  const text = deciding(bodyOf(1, true));
  assert.deepStrictEqual(provisional.read(provisional.message({ number: 1 }, 'ER1.1', text)).decisions, [{ choice: 'OP1: `count`', instead: '`tally`', why: 'It is the shorter word' }]);
  assert.deepStrictEqual(provisional.read('Title\n\nNo word of it.').decisions, []);
});

test('R5.y: nothing but the bless of the person takes provisional work on: no rule, no close, and an end of the claim puts the design back', async () => {
  const yes = { id: 1, body: require('../src/template/bless.js').record({ tab: 'output', act: 'bless', body: bodyOf(1) }), author_association: 'OWNER', user: { login: 'person' }, created_at: '2026-12-22T10:00:00Z' };
  const card = (state, notes = []) => fromIssue(issue(1, [state, 'se:provisional'], { body: bodyOf(1) }), { comments: notes });
  assert.throws(() => acts.steps(card('se:wait-output'), 'pass', { role: 'tool', text: 'x' }), /is provisional; expected the yes of the person/);
  assert.throws(() => acts.steps(card('se:output-blessed', [yes]), 'merge', { role: 'tool', text: 'x', comments: [yes] }), /is provisional/, 'a yes that was not for its design');
  const back = acts.steps(card('se:build'), 'lease ends', { role: 'tool', comments: [], note: 'It ended.' });
  assert.strictEqual(back.to, 'wait-input');
  // A step has no design that could wait: it is ready again.
  const step = fromIssue(issue(1, ['se:build', 'se:provisional'], { body: '---\ntemplate: step\nstep: 5.1\nestimate_min: 5\n---\n# 5.1 x\n' }));
  assert.strictEqual(acts.steps(step, 'lease ends', { role: 'tool', comments: [], note: 'It ended.' }).to, 'ready');
  assert.ok(back.steps.some((s) => s.method === 'DELETE' && /provisional/.test(s.path)));
});

test('R3.b, R5.y: the setting lets a session build a design that waits, never a run of the API box, and never a design for a human or a parked one', () => {
  const on = { provisional: 'on' };
  const cards = [mk(1, ['se:wait-input']), mk(2, ['se:wait-input', 'se:with-person']), mk(3, ['se:wait-input', 'se:parked']), mk(4, ['se:wait-output']), mk(5, ['se:wait-input'], { blockedBy: [4] }), mk(6, ['se:wait-input'], { blockedBy: [1] })];
  const of = (role, section) => pull.order(Object.assign({ role }, plans(cards, section))).order.map((x) => x.card.number).sort();
  assert.deepStrictEqual(of('agent', on), [1, 5]);
  assert.deepStrictEqual(of('runner', on), []);
  assert.deepStrictEqual(of('agent', {}), []);
  // The high mark stops new designs, and no provisional build.
  const more = Array.from({ length: 12 }, (_, i) => mk(10 + i, ['se:wait-output']));
  const o = pull.order(Object.assign({ role: 'agent' }, plans([mk(1, ['se:wait-input']), mk(9, []), ...more], on)));
  assert.deepStrictEqual(o.order.map((x) => x.card.number), [1]);
});

test('R5.ah: the commit with which the tool takes in the base ends no list', () => {
  const line = ['Provisional A2 #2: the second', 'Take in main', 'Provisional A1 #1: the first', 'Take in main by hand', 'Provisional A0 #9: before'].map((message, i) => ({ sha: String(i).repeat(40), message }));
  assert.deepStrictEqual(provisional.pieces(line).pieces.map((p) => p.id), ['A2', 'A1']);
});

test('R5.ah: "Take out <ID>: why" takes away the piece of that ID, with an issue or without; it ends no list, and the shared branch reads no issue in it', () => {
  const ids = (...said) => provisional.pieces(said.map((message, i) => ({ sha: String.fromCharCode(97 + i).repeat(40), message })).reverse()).pieces.map((p) => p.id);
  assert.deepStrictEqual(ids('Before', 'Provisional GUIDE1: a guide', 'Provisional A1 #1: the first', 'Take out GUIDE1: the person did not want it', 'Provisional A2 #2'), ['A2', 'A1']);
  assert.deepStrictEqual(ids('Before', 'Provisional A1 #1', 'Provisional A2 #2', 'Take out A1: why'), ['A2']);
  assert.deepStrictEqual(ids('Before', 'Provisional GUIDE1', 'Provisional GUIDE10', 'Provisional VC2.9', 'Take out GUIDE1: why', 'Take out VC2.9: why'), ['GUIDE10'], 'that ID and no other');
  assert.deepStrictEqual(ids('Before', 'Provisional GUIDE1', 'Take out GUIDE1: why', 'Provisional GUIDE1: anew'), ['GUIDE1'], 'it may come again');
  assert.deepStrictEqual(ids('Before', 'Provisional GUIDE1', 'Take out 3 old rows', 'Provisional A2 #2'), ['A2'], 'other words are none, and end the list as before');
  for (const word of [provisional.WORDS.OUT, provisional.WORDS.IN, provisional.WORDS.JOINED]) assert.ok(!word.test('Take out GUIDE1: why'));
});

test('R5.ah: what stands on the shared branch is one piece for each issue or ID, with the decisions of all its commits; what went out is none', () => {
  const at = (n) => String.fromCharCode(97 + n).repeat(40), say = (id, choice, sees = 'a list') => `Provisional ${id}\n\nWhat the person sees: ${sees}.\n\nProvisional decisions:\n- ${choice}; instead of B; why: C.\n`;
  const line = (...said) => said.map((message, i) => ({ sha: at(i), message })).reverse(), names = (r) => r.pieces.map((p) => p.number || p.id);
  const got = provisional.pieces(line('Work of before', say('A1 #1: the word is short', 'one'), say('A2 #2', 'two'), say('A1 #1', 'more', 'a table'), say('A3 #3', 'three'), 'Take out A3 #3: it was sent back', 'Provisional #4', 'Provisional GUARD1: a warning', 'Take in main'));
  assert.deepStrictEqual(got.pieces.map((p) => [p.number, p.id, p.sha[0], p.what, p.sees, p.decisions.map((d) => d.choice)]), [[0, 'GUARD1', 'h', 'a warning', '', []], [4, '', 'g', '', '', []], [1, 'A1', 'd', 'the word is short', 'a table', ['one', 'more']], [2, 'A2', 'c', '', 'a list', ['two']]]);
  assert.strictEqual(got.more, true, 'a line that says where it begins may stand below');
  assert.strictEqual(provisional.pieces(line('x', 'Provisional A1 #1\n\nProvisional list starts here', 'A repair')).more, false);
  assert.strictEqual(provisional.pieces(line(say('A1 #1', 'one'), say('A1 #1', 'one'))).pieces[0].decisions.length, 1, 'a decision stands once');
  // What the person sees may be more than one paragraph: all up to the decisions, and no trailer.
  const long = provisional.pieces(line('x', 'Provisional A1 #1\n\nWhat the person sees: Git judges it,\nwhere it happens.\n\nIt brings two repairs:\na text stays.\n\nProvisional decisions:\n- one; instead of B; why: C.\n\nCo-Authored-By: X <x@y>', 'Provisional A2 #2\n\nWhat the person sees: a list.\n\nIt is new.\n\nTheme Lists: A2\nCo-Authored-By: X <x@y>\nClaude-Session: https://x')).pieces;
  assert.deepStrictEqual(long.map((p) => [p.sees, p.more, p.decisions.length]), [['a list', ['It is new.'], 0], ['Git judges it, where it happens', ['It brings two repairs: a text stays.'], 1]]);
  // Where the list ends: at the first commit without a word for it, or where the newest line says so.
  const old = 'Provisional A9 #9';
  assert.deepStrictEqual([names(provisional.pieces(line(old, 'A repair', 'Provisional A1 #1', 'A page about it'))), names(provisional.pieces(line(old, 'Provisional A1 #1\n\nProvisional list starts here', 'A repair', 'Provisional A2 #2'))),
    names(provisional.pieces(line(old, 'Provisional A1 #1', 'A repair', 'Provisional A2 #2', `A page\n\nProvisional list starts after ${at(0).slice(0, 9)}`)))], [[1], [2, 1], [2, 1]]);
  assert.deepStrictEqual(['Provisional A1 #1', 'Nothing of it'].map((x) => provisional.pieces(line(x)).more), [true, true], 'the line goes on below');
  const themes = provisional.pieces(line('x', 'Provisional A1 #1\n\nTheme Old: A1', 'Provisional A2 #2', 'Provisional #3', 'A page\n\nTheme Safe things: A1, #3.\nTheme Rest: A9')).pieces;
  assert.deepStrictEqual(themes.map((p) => [p.number, p.theme]), [[3, 'Safe things'], [2, ''], [1, 'Safe things']], 'the newest word on a piece holds');
  assert.deepStrictEqual(names(provisional.pieces(line('x', 'Provisional: the words of a page', 'Provisional list of all'))), [], 'words alone are no piece');
});
