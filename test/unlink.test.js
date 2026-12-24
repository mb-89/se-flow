// A link that is left over (SPEC R3.e): two agents, a proof, and no card that the person is reading.
'use strict';
const test = require('node:test');
const assert = require('node:assert');

const acts = require('../src/acts.js');
const act = require('../src/node/act.js');
const blockers = require('../src/blockers.js');
const write = require('../src/node/github-write.js');
const { issue, body } = require('./fixtures/acts/github.js');

const L = acts.labelOf;
const SHA = 'a'.repeat(40);
const BY = { author_association: 'OWNER', user: { login: 'person' } };

// The issue 12 waits for 7, whose work is in main: `calls` has what was written.
async function unlink(over = {}, says = [{ me: 'session:one' }], args = []) {
  const world = { state: 'input-blessed', links: [{ ...issue(7, [L('wait-output')], { body: body.replace(/^where: .*$/m, 'where: [a.txt]') }), id: 9007 }], files: [{ filename: 'a.txt' }], status: 'ahead', notes: [], calls: [], ...over };
  const was = [write.client, act.ownerHere, console.log];
  write.client = () => ({ repo: { full: 'o/r' }, request: async (method, path, b) => {
    if (method !== 'GET') { world.calls.push(`${method} ${path}`); if (method === 'POST') world.notes.push({ ...BY, id: world.notes.length + 1, created_at: '2026-12-24T10:00:00Z', body: b.body }); return {}; }
    if (/blocked_by/.test(path)) return world.links;
    if (/comments/.test(path)) return world.notes;
    if (/^commits/.test(path)) return { sha: SHA, files: world.files };
    if (/^compare/.test(path)) return { status: world.status };
    return issue(12, [L(world.state)]);
  } });
  console.log = () => {};
  delete require.cache[require.resolve('../src/commands/unlink.js')];
  try {
    for (const s of says) {
      act.ownerHere = () => s.me;
      await require('../src/commands/unlink.js').run(['12', '--from', '7', '--commit', SHA.slice(0, 7), '--files', 'a.txt', '--why', s.why || 'It needs only a.txt of it, and main has that file.', ...args]);
    }
  } finally { [write.client, act.ownerHere, console.log] = was; }
  return world;
}

test('R3.e: a link that is left over goes when two sessions say so, each with the proof; the first one alone takes nothing away', async () => {
  const one = await unlink();
  assert.deepStrictEqual(one.calls, ['POST issues/12/comments']);
  assert.match(one.notes[0].body, /may not need to wait for .*#7.* any more: its work is in the base already\. Commit aaaaaaa brought its work in\. It needs only a\.txt of it, and main has that file\. A second agent looks before the link goes\./);
  const two = await unlink({}, [{ me: 'session:one' }, { me: 'session:two' }]);
  assert.deepStrictEqual(two.calls, ['POST issues/12/comments', 'DELETE issues/12/dependencies/blocked_by/9007', 'POST issues/12/comments']);
  assert.match(two.notes[1].body, /does not wait for .*#7.* any more: two agents found/);
  // The text of the card names the blocker still: nobody is told to link it again.
  const card = { body: '---\nblocked_by: ["#7"]\n---\n# X', repo: 'o/r', comments: two.notes };
  assert.deepStrictEqual((await blockers.unlinked(card, [], async () => true)).open, []);
  assert.deepStrictEqual((await blockers.unlinked({ ...card, comments: one.notes }, [], async () => true)).open, ['#7']);
});

test('R3.e: no link goes by one session alone, without a proof, from an issue that the person is reading, or where it holds up nothing', async () => {
  const again = [{ me: 'session:one' }, { me: 'session:one' }];
  for (const [over, says, why] of [
    [{}, again, /has said it already.*second agent/],
    [{}, [{ me: '' }], /nobody knows which session/],
    [{}, [{ me: 'session:one', why: 'Go.' }], /the reason is missing/],
    [{ state: 'wait-input' }, undefined, /waits for an answer of the person/],
    [{ state: 'wait-output' }, undefined, /waits for an answer of the person/],
    [{ status: 'diverged' }, undefined, /is no commit of main/],
    [{ files: [{ filename: 'b.txt' }] }, undefined, /does not change a\.txt/],
    [{ links: [] }, undefined, /has no link to #7/],
    [{ links: [issue(7, [L('done')], { state: 'closed' })] }, undefined, /#7 is closed/],
  ]) {
    let world;
    await assert.rejects(async () => { world = { calls: [], notes: [], ...over }; await unlink(world, says); }, why);
    assert.ok(!world.calls.some((c) => /DELETE/.test(c)));
  }
  assert.deepStrictEqual((await unlink({}, undefined, ['--dry-run'])).calls, []);
});
