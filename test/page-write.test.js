// The page's writes (SPEC R5.g): src/page/write.js, with a GitHub that answers when the test lets it.
const test = require('node:test');
const assert = require('node:assert');
const { makeWriter } = require('../src/page/write.js');
const { issue } = require('./fixtures/acts/github.js');

test('R5.g: a poll that retries while an answer is written leaves out no label step', async () => {
  const calls = [];
  const gh = async (path, o) => { calls.push(o.method + ' ' + path); await new Promise((r) => setTimeout(r, 5)); return { data: {} }; };
  const w = makeWriter(gh);
  const writing = w.write({ rp: '/repos/o/r', issue: issue(7, ['se:wait-input', 'se:parked']), act: 'bless', opts: {} });
  await new Promise((r) => setTimeout(r, 7));
  await Promise.all([writing, w.retry(), w.retry()]);
  assert.deepStrictEqual(calls, ['POST /repos/o/r/issues/7/comments', 'POST /repos/o/r/issues/7/labels',
    'DELETE /repos/o/r/issues/7/labels/se%3Await-input', 'DELETE /repos/o/r/issues/7/labels/se%3Aparked']);
});
