// The contract (card B1; PLAN.md "Contracts between repositories", "How SE takes the file in", "Versions"):
// the examples against the build, serve, the manifest block, the consumers' check and the release's step.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const contract = require('../contract/run.js');
const consumers = require('../contract/consumers.js');
const step = require('../contract/step.js');
const def = require('../flow.json');
const { tmp } = require('./tmp.js');

const root = path.join(__dirname, '..');
const file = require('./built.js');
const cue = contract.cueBinary();
// CI sets FLOW_CUE=required: there a missing cue binary is a failure, not a skip.
const cueMode = process.env.FLOW_CUE === 'required' ? 'required' : 'auto';

test('R8.a: every example of the contract gets its answer from the build, and fits flow.cue', async () => {
  const r = await contract.run({ file, cue: cueMode });
  assert.ok(r.results.length >= 12);
  for (const x of r.results) assert.deepStrictEqual(x.problems, [], `${x.file}: ${x.title}`);
  assert.deepStrictEqual(r.loader, []);
});

test('R8.a: an example the build does not meet fails, and names where', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, '01-wrong.json'), JSON.stringify({ title: 'a wrong promise', request: { cmd: 'how', args: ['agent'] }, ok: true, answer: { role: 'person', procedures: [] } }));
  const r = await contract.run({ file, examples: dir, cue: 'off' });
  const [role, procedures] = r.results[0].problems;
  assert.strictEqual(role, 'answer.role: want "person", got "agent"');
  assert.match(procedures, /^answer\.procedures: want a list of 0, got \[/);
  assert.ok(contract.failed(r));
});

test('R8.a: the compare holds fields by their value, lists by their length', () => {
  assert.deepStrictEqual(contract.differ({ a: { b: 1 } }, { a: { b: 1, c: 2 }, d: 3 }), []);
  assert.deepStrictEqual(contract.differ({ a: [1] }, { a: [1, 2] }), ['answer.a: want a list of 1, got [1,2]']);
  assert.deepStrictEqual(contract.differ({ a: null }, {}), ['answer.a: missing']);
});

test('R9.a: the page holds the manifest block, the same as the answer of manifest', () => {
  const s = fs.readFileSync(file, 'utf8');
  const m = /<script type="application\/json" id="flow-manifest">([\s\S]*?)<\/script>/.exec(s);
  assert.ok(m, 'the block is in the page');
  const r = spawnSync(process.execPath, [file, 'manifest'], { encoding: 'utf8' });
  assert.deepStrictEqual(JSON.parse(m[1]), JSON.parse(r.stdout));
  const man = JSON.parse(r.stdout);
  assert.strictEqual(man.version, require('../package.json').version);
  assert.deepStrictEqual(man.commands.map((c) => c.name), def.commands.map((c) => c.cmd.split(' ')[0]));
  assert.deepStrictEqual(contract.loaderClauses(file, man), []);
});

test('R8.a: serve answers JSON lines in order; output never reaches the channel; a bad line does not stop it', () => {
  const lines = ['{"id":"a","cmd":"how","args":["agent"]}', '{"id":2,"cmd":"help"}', 'nope', '{"id":4,"cmd":"serve"}', '{"id":5,"cmd":"check","args":["x"],"stdin":"y"}', '{"id":6,"cmd":"check","args":["-"]}', '{"id":7,"cmd":"settings"}'];
  const r = spawnSync(process.execPath, [file, 'serve'], { input: lines.join('\n') + '\n', encoding: 'utf8', cwd: os.tmpdir() });
  assert.strictEqual(r.status, 0, r.stderr);
  const a = r.stdout.trim().split('\n').map((l) => JSON.parse(l));
  assert.deepStrictEqual(a.map((x) => [x.id, x.ok, x.exit]), [['a', true, 0], [2, true, 0], [null, false, 2], [4, false, 2], [5, false, 2], [6, false, 2], [7, true, 0]]);
  assert.strictEqual(a[0].answer.role, 'agent');
  assert.match(a[1].text, /se-flow .*: node flow.html <command>/);
  for (const x of a.filter((y) => !y.ok)) assert.match(x.error, /remedy: /);
  assert.ok(Array.isArray(a[6].answer.settings));
});

test('R9.a: every command flow.json marks json answers JSON through serve', () => {
  const skip = new Set(['red', 'platform', 'help', 'propose', 'close', 'look', 'retro', 'start', 'watch', 'claim', 'release', 'new', 'changed', 'push', 'bless', 'send-back', 'park', 'urgent', 'run', 'sweep', 'setup', 'check', 'template', 'moves', 'comments', 'why', 'pull', 'waiting', 'streams', 'end-dead-claims', 'round', 'statistics', 'provisional', 'how']);
  const plain = def.commands.filter((c) => c.json).map((c) => c.cmd.split(' ')[0]).filter((n) => !skip.has(n));
  const lines = plain.map((n, i) => JSON.stringify({ id: i, cmd: n }));
  const r = spawnSync(process.execPath, [file, 'serve'], { input: lines.join('\n') + '\n', encoding: 'utf8', cwd: os.tmpdir() });
  const a = r.stdout.trim().split('\n').map((l) => JSON.parse(l));
  for (const x of a) assert.ok(x.ok && x.answer && typeof x.answer === 'object', `${plain[x.id]} answers JSON`);
  assert.deepStrictEqual(plain.sort(), ['calls', 'flow', 'manifest', 'settings']);
});

test('R9.a: setupFiles of the contract are the files setup writes', { skip: !cue && 'no cue binary' }, () => {
  const r = spawnSync(cue, ['export', '-e', 'setupFiles', path.join(root, 'contract', 'flow.cue')], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  const { WORKFLOWS } = require('../src/node/runner/workflows.js');
  assert.deepStrictEqual(JSON.parse(r.stdout), [require('../src/manifest.js').FILE, ...Object.values(WORKFLOWS).map((w) => `.github/workflows/${w.file}`), ...require('../src/node/sessions.js').files()]);
});

// A fetch over a map of URLs: { url: text } answers 200, the rest 404.
const fake = (files) => async (url) => ({ status: url in files ? 200 : 404, text: async () => files[url] || 'Not Found' });
const RAW = 'https://raw.githubusercontent.com/mb-89/SE/main/contracts/expects/flow.cue';
const LIST = 'https://api.github.com/repos/mb-89/SE/contents/contracts/expects/examples?ref=main';

test('R8.a: a consumer with no expectation yet passes, and the check says so', async () => {
  const r = await consumers.check({ fetch: fake({}), token: '', file, cue: 'off' });
  assert.deepStrictEqual(r, [{ repo: 'mb-89/SE', status: 'none', says: ['mb-89/SE: consumer has no expectation yet (contracts/expects/flow.cue on main); nothing to check'] }]);
});

test('R8.a: a consumer\'s expectation must unify with the contract, and its examples pass', { skip: !cue && 'no cue binary' }, async () => {
  const fits = 'package flow\n#Pull: next: #Entry | null\n#Manifest: loader: 1\n';
  const ex = { name: '01-how.json', path: 'contracts/expects/examples/01-how.json', type: 'file' };
  const files = {
    [RAW]: fits,
    [LIST]: JSON.stringify([ex]),
    ['https://raw.githubusercontent.com/mb-89/SE/main/' + ex.path]: JSON.stringify({ title: 'how', request: { cmd: 'how', args: ['agent'] }, ok: true, answer: { role: 'agent' } }),
  };
  const ok = await consumers.check({ fetch: fake(files), token: '', file });
  assert.strictEqual(ok[0].status, 'ok', ok[0].says.join('\n'));
  assert.match(ok[0].says.join('\n'), /unifies with contract\/flow.cue[\s\S]*1 of 1 examples pass/);
  const broken = await consumers.check({ fetch: fake(Object.assign({}, files, { [RAW]: 'package flow\n#Manifest: loader: 2\n' })), token: '', file });
  assert.strictEqual(broken[0].status, 'fail');
  assert.match(broken[0].says.join('\n'), /does not unify with contract\/flow.cue/);
});

test('R8.b: a release whose step is smaller than the contract asks is refused', () => {
  assert.deepStrictEqual([step.stepOf('v0.1.0', 'v0.1.1'), step.stepOf('v0.1.0', 'v0.2.0'), step.stepOf('v0.1.0', 'v1.0.0'), step.stepOf('v0.2.0', 'v0.1.9')], ['patch', 'minor', 'major', null]);
  const cmds = [{ name: 'pull', json: true }, { name: 'how', json: true }];
  assert.deepStrictEqual(step.required({ before: cmds, after: cmds, failed: [], changed: false }), { step: 'patch', why: [] });
  assert.strictEqual(step.required({ before: cmds, after: cmds, failed: [], changed: true }).step, 'minor');
  assert.strictEqual(step.required({ before: cmds, after: cmds.concat([{ name: 'serve', json: false }]), failed: [], changed: false }).step, 'minor');
  assert.deepStrictEqual(step.required({ before: cmds, after: [cmds[0]], failed: [], changed: false }), { step: 'major', why: ['the command how is gone'] });
  assert.strictEqual(step.required({ before: cmds, after: [cmds[0], { name: 'how', json: false }], failed: [], changed: false }).step, 'major');
  assert.strictEqual(step.required({ before: cmds, after: cmds, failed: ['03-pull.json fails'], changed: false }).step, 'major');
  assert.throws(() => step.parse('1.2'), /no version; expected vX.Y.Z; remedy:/);
});

test('R8.b: a tag that is not package.json\'s version is refused', async () => {
  await assert.rejects(step.check({ tag: 'v9.9.9', file }), /the tag v9.9.9 is not package.json's version .*remedy: set the version in package.json first/);
});
