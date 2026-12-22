// The tests leave nothing on the disk (run-tests.js, test/tmp.js): thousands of folders once filled it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { run } = require('../run-tests.js');
const { tmp } = require('./tmp.js');

// One run over one file, as `npm test` makes it. A runner inside a runner says it is one, and would run nothing.
async function over(text, name = 'one.test.js') {
  const base = tmp();
  const file = path.join(tmp(), name);
  fs.writeFileSync(file, text);
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const said = [];
  const log = console.error;
  console.error = (l) => said.push(l);
  try { return { code: await run([file], { base, stdio: 'ignore', env }), left: fs.readdirSync(base), said: said.join('\n') }; } finally { console.error = log; }
}
const OWN = `const { tmp } = require(${JSON.stringify(path.join(__dirname, 'tmp.js'))}); const fs = require('fs'); fs.writeFileSync(tmp() + '/x', 'x');`;

test('R8.a: a test that takes its folder from test/tmp.js leaves nothing, also when it fails', async () => {
  assert.deepStrictEqual(await over(OWN), { code: 0, left: [], said: '' });
  assert.deepStrictEqual(await over(`${OWN} throw new Error('red');`), { code: 1, left: [], said: '' });
});

test('R8.a: a folder that is left behind fails the run, and it goes all the same', async () => {
  const r = await over("require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'flow-mine-'));");
  assert.deepStrictEqual([r.code, r.left], [1, []]);
  assert.match(r.said, /left 1 folder\(s\) behind: flow-mine-\w+; expected none; remedy: /);
});

test('R8.a: what a killed run left goes at the next run; the folder of a run that lives stays', async () => {
  const base = tmp();
  for (const pid of [2 ** 30, process.pid]) fs.mkdirSync(path.join(base, `flow-tests-${pid}-abc`));
  await run(['--test-name-pattern', 'none', path.join(__dirname, 'tmp.js')], { base, stdio: 'ignore' });
  assert.deepStrictEqual(fs.readdirSync(base), [`flow-tests-${process.pid}-abc`]);
});
