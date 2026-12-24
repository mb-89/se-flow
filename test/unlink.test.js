// A link that is left over (SPEC R3.e): two agents, a proof, and no card that the person is reading.
'use strict';
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert');

const acts = require('../src/acts.js');
const act = require('../src/node/act.js');
const blockers = require('../src/blockers.js');
const { repository } = require('../src/node/repository.js');
const write = require('../src/node/github-write.js');
const { tmp } = require('./tmp.js');
const { issue, body } = require('./fixtures/acts/github.js');

const L = acts.labelOf;
const BY = { author_association: 'OWNER', user: { login: 'person' } };

const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8' }).trim();
// main, with a commit that changed a.txt, one that changed b.txt, and one that takes a third back: { tree, a, b, back }.
function main() {
  const dir = tmp(), hub = path.join(dir, 'hub.git'), tree = path.join(dir, 'tree');
  git(dir, 'init', '-q', '--bare', '-b', 'main', hub); git(dir, 'clone', '-q', hub, tree); git(tree, 'checkout', '-q', '-B', 'main');
  const put = (file, text) => { fs.writeFileSync(path.join(tree, file), text); git(tree, 'add', '-A'); git(tree, 'commit', '-qm', `Change ${file}`); return git(tree, 'rev-parse', 'HEAD'); };
  put('a.txt', 'one\n'); put('c.txt', 'one\n');
  const made = { tree, a: put('a.txt', 'two\n'), b: put('b.txt', 'one\n'), c: put('c.txt', 'two\n') };
  git(tree, 'revert', '--no-edit', made.c); git(tree, 'push', '-q', 'origin', 'main');
  // The work of 7 stands on its branch alone, and somebody else changed the same file in main.
  git(tree, 'checkout', '-q', '-b', 'work/ER1.5', made.a); put('d.txt', 'of 7\n'); git(tree, 'push', '-q', 'origin', 'work/ER1.5');
  git(tree, 'checkout', '-q', 'main'); made.d = put('d.txt', 'of another\n'); git(tree, 'push', '-q', 'origin', 'main');
  return made;
}
let made;
const blocker = (state, where, over = {}) => ({ ...issue(7, [L(state)], { body: body.replace(/^where: .*$/m, `where: [${where}]`), ...over }), id: 9007 });

// The issue 12 waits for 7, whose work is in main: `calls` has what was written.
async function unlink(over = {}, says = [{ me: 'session:one' }], { commit = 'a', args = [] } = {}) {
  made = made || main();
  const world = Object.assign(over, { state: 'input-blessed', links: [blocker('wait-output', 'a.txt')], notes: [], calls: [], ...over });
  const was = [write.client, act.ownerHere, console.log];
  write.client = () => ({ repo: { full: 'o/r' }, request: async (method, at, b) => {
    if (method !== 'GET') { world.calls.push(`${method} ${at}`); if (method === 'POST') world.notes.push({ ...BY, id: world.notes.length + 1, created_at: '2026-12-24T10:00:00Z', body: b.body }); return {}; }
    return /blocked_by/.test(at) ? world.links : /comments/.test(at) ? world.notes : issue(12, [L(world.state)]);
  } });
  console.log = () => {};
  delete require.cache[require.resolve('../src/commands/unlink.js')];
  try {
    for (const s of says) {
      act.ownerHere = () => s.me;
      await require('../src/commands/unlink.js').run(['12', '--from', '7', '--commit', made[commit].slice(0, 9), '--why', s.why || 'It needs only a.txt of it, and main has that file.', ...args], repository({ tree: made.tree, repo: 'o/r' }));
    }
  } finally { [write.client, act.ownerHere, console.log] = was; }
  return world;
}

test('R3.e: a link that is left over goes when two sessions say so, each with the proof; the first one alone takes nothing away', async () => {
  const one = await unlink();
  assert.deepStrictEqual(one.calls, ['POST issues/12/comments']);
  assert.match(one.notes[0].body, /may not need to wait for .*#7.* any more: its work is in the base already\. Commit [0-9a-f]{7} \("Change a\.txt"\) changed `?a\.txt`?\. It needs only a\.txt of it, and main has that file\. A second agent looks before the link goes\./);
  const two = await unlink({}, [{ me: 'session:one' }, { me: 'session:two' }]);
  assert.deepStrictEqual(two.calls, ['POST issues/12/comments', 'DELETE issues/12/dependencies/blocked_by/9007', 'POST issues/12/comments']);
  assert.match(two.notes[1].body, /does not wait for .*#7.* any more: two agents found/);
  // The text of the card names the blocker still: nobody is told to link it again.
  const card = { body: '---\nblocked_by: ["#7"]\n---\n# X', repo: 'o/r', comments: two.notes };
  assert.deepStrictEqual((await blockers.unlinked(card, [], async () => true)).open, []);
  // Somebody sets the link again: that needs two agents again.
  const three = await unlink({ notes: two.notes }, [{ me: 'session:three' }]);
  assert.deepStrictEqual(three.calls, ['POST issues/12/comments']);
  assert.deepStrictEqual((await blockers.unlinked({ ...card, comments: one.notes }, [], async () => true)).open, ['#7']);
});

test('R3.e: no link goes by one session alone, without a proof, from an issue that the person is reading, or where it holds up nothing', async () => {
  const again = [{ me: 'session:one' }, { me: 'session:one' }];
  const taken = { links: [blocker('wait-output', 'c.txt')] };
  for (const [over, says, why, commit] of [
    [{}, again, /has said it already.*second agent/],
    [{}, [{ me: '' }], /nobody knows which session/],
    [{}, [{ me: 'session:one', why: 'Go.' }], /the reason is missing/],
    [{ state: 'wait-input' }, undefined, /waits for an answer of the person/],
    [{ state: 'wait-output' }, undefined, /waits for an answer of the person/],
    [{}, undefined, /does not prove that main holds the work of #7/, 'b'],
    [taken, undefined, /was taken out again/, 'c'],
    [{ links: [blocker('wait-output', 'a.txt', { created_at: '2099-01-01T00:00:00Z' })] }, undefined, /does not prove/],
    [{ links: [blocker('wait-output', 'd.txt', { title: 'ER1.5 Another', body: body.replace(/^where: .*$/m, 'where: [d.txt]').replace(/ER1\.4/g, 'ER1.5') })] }, undefined, /the branch of #7 has work that main lacks/, 'd'],
    [{ links: [blocker('wait-output', '')] }, undefined, /names no files in its where/],
    [{ links: [blocker('ready', 'a.txt')] }, undefined, /#7 has no result yet/],
    [{ links: [] }, undefined, /has no link to #7/],
    [{ links: [issue(7, [L('done')], { state: 'closed' })] }, undefined, /#7 is closed/],
  ]) {
    await assert.rejects(unlink(over, says, { commit }), why);
    assert.ok(!over.calls.some((c) => /DELETE/.test(c)));
  }
  assert.deepStrictEqual((await unlink({}, undefined, { args: ['--dry-run'] })).calls, []);
});
