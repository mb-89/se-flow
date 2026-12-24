// A project that names the tool and does not hold it (SPEC R9.h). No test asks the network: `curl` is a script that gives a file, or fails.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const HTML = require('./built.js');
const { tmp } = require('./tmp.js');
const { FILE, RECORD, TAKE } = require('../src/manifest.js');
const { DEV_URL } = require('../src/parts.js');
const workflows = require('../src/node/runner/workflows.js');
const pins = require('../src/node/pin.js');
const signIn = require('../src/node/runner/sign-in.js');

const AT = 'https://example.com/v1/flow.html';
const sha = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');
// A project in Git, and what `curl` gives: `net.gives`, a file; null: the address cannot be reached. `net.asked` counts.
function project() {
  const root = tmp(), bin = tmp(), net = { gives: HTML, asked: () => (fs.existsSync(path.join(bin, 'log')) ? fs.readFileSync(path.join(bin, 'log'), 'utf8').trim().split('\n').length : 0) };
  fs.writeFileSync(path.join(bin, 'curl'), `#!/bin/sh\necho "$*" >> "${bin}/log"\n[ -n "$GIVES" ] || { echo "curl: (6) Could not resolve host" >&2; exit 6; }\nwhile [ $# -gt 0 ]; do [ "$1" = -o ] && out=$2; shift; done\nif [ -n "$out" ]; then cp "$GIVES" "$out"; else cat "$GIVES"; fi\n`, { mode: 0o755 });
  spawnSync('git', ['init', '-q', root]);
  const env = () => ({ ...process.env, PATH: `${bin}:${process.env.PATH}`, GIVES: net.gives || '', GH_TOKEN: '', GITHUB_TOKEN: '' });
  const run = (args, more = {}) => spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', env: { ...env(), ...more } });
  const setup = (...a) => { const r = run([HTML, 'setup', '--json', '--repo', 'o/r', ...a]); return r.status === 0 ? Object.fromEntries(JSON.parse(r.stdout).steps.map((s) => [s.id, s])) : r.stderr; };
  const has = (f) => fs.existsSync(path.join(root, f));
  const mcp = () => JSON.parse(fs.readFileSync(path.join(root, '.mcp.json'), 'utf8')).mcpServers.flow.args[0];
  return { root, net, env, run, setup, has, mcp, file: path.join(root, FILE), git: (...a) => spawnSync('git', ['-C', root, ...a], { encoding: 'utf8' }).stdout.trim() };
}
const pinned = () => { const p = project(); p.setup('--write', '--pin', AT); return p; };
const other = () => { const f = path.join(tmp(), 'other.html'); fs.writeFileSync(f, 'console.log("an unknown file ran");'); return f; };
const unknown = (r) => assert.ok(!/an unknown file ran/.test(r.stdout + r.stderr), 'no unknown file runs');

const unix = { skip: process.platform === 'win32' && 'the curl of these tests is a shell script' };

test('R9.h: setup --pin names the tool, and Git gets no copy of it and no file over 200 kB', unix, () => {
  const p = project();
  assert.match(p.setup('--pin', AT).tool.says[0], /setup --write writes \.flow\/setup\.json, \.flow\/take\.cjs, \.flow\/\.gitignore/);
  assert.ok(!p.has(RECORD), 'without --write it writes nothing');
  const s = p.setup('--write', '--pin', AT, '--sign-in', 'no');
  assert.strictEqual(s.tool.status, 'wrote');
  assert.deepStrictEqual(pins.pinOf(p.root), { url: AT, sha256: sha(HTML) });
  assert.strictEqual(signIn.read(p.root).sign_in, false, 'the record keeps both answers');
  p.git('add', '-A');
  const files = p.git('ls-files').split('\n');
  assert.ok(files.includes(TAKE) && files.includes(RECORD) && !files.includes(FILE), files.join());
  for (const f of files) assert.ok(fs.statSync(path.join(p.root, f)).size < 200000, f);
  assert.ok(p.mcp().endsWith(TAKE), p.mcp());
  assert.strictEqual(p.setup().tool.status, 'ok');
  assert.strictEqual(p.setup().sessions.status, 'ok');
});

test('R9.h: a session gets the tool once, keeps it, and runs it as the file of the project', unix, () => {
  const p = pinned();
  fs.rmSync(p.file);
  const was = p.net.asked();
  assert.match(p.run([TAKE, 'help']).stdout, /^se-flow \d/);
  assert.strictEqual(sha(p.file), sha(HTML));
  p.net.gives = null;
  const how = p.run([TAKE, 'how', 'agent']);
  assert.match(how.stdout, /node \.flow\/flow\.html claim <n>/, 'the copy runs with no network, under its own name');
  assert.strictEqual(p.net.asked() - was, 1);
  const hello = spawnSync(process.execPath, [TAKE, 'mcp'], { cwd: p.root, encoding: 'utf8', env: p.env(), input: `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })}\n` });
  assert.deepStrictEqual(JSON.parse(hello.stdout).result, {});
  assert.strictEqual(p.run([TAKE, 'no-such-command']).status, p.run([HTML, 'no-such-command']).status, 'and its end is the end of the tool');
});

test('R9.h: a download that fails, another file at the address, a copy that somebody changed and a record without a hash: a refusal, and nothing unknown runs', unix, () => {
  const p = pinned();
  const refused = (re) => { const r = p.run([TAKE, 'help']); assert.strictEqual(r.status, 1); assert.match(r.stderr, re); assert.match(r.stderr, /^flow: .*; expected .*; remedy: /); unknown(r); };
  fs.rmSync(p.file);
  p.net.gives = null;
  refused(/did not come \(curl: \(6\) Could not resolve host\), and no file runs/);
  p.net.gives = other();
  refused(/gives a file with the SHA-256 [0-9a-f]{64}, and it does not run/);
  assert.deepStrictEqual(fs.readdirSync(path.join(p.root, '.flow')).filter((f) => f.startsWith('flow.html')), [], 'and none stays');
  fs.copyFileSync(p.net.gives, p.file);
  refused(/it does not run/);
  p.net.gives = HTML;
  assert.match(p.run([TAKE, 'help']).stdout, /^se-flow \d/, 'a changed copy is replaced');
  for (const tool of [undefined, { url: AT }, { url: 'http://example.com/x', sha256: sha(HTML) }, { url: '-o /tmp/x https://x', sha256: sha(HTML) }]) { pins.note(p.root, { tool }); refused(/names no tool/); }
});

test('R9.h: the pin moves, and an old copy never runs under the new one', unix, () => {
  const p = pinned(), next = path.join(tmp(), 'flow.html');
  fs.writeFileSync(next, fs.readFileSync(HTML, 'utf8').replace(/("version":")[^"]*/, '$1' + '9.9.9'));
  pins.note(p.root, { tool: { url: AT, sha256: sha(next) } });
  assert.match(p.setup().tool.says.join(' '), /names another file than the one that runs.*setup --write --pin/);
  p.net.gives = null;
  assert.strictEqual(p.run([TAKE, 'help']).status, 1);
  p.net.gives = next;
  assert.strictEqual(p.run([TAKE, 'help']).status, 0);
  assert.strictEqual(sha(p.file), sha(next));
});

test('R9.h: setup refuses an address that gives another file, says that the dev file moves, and names a copy that Git still holds', unix, () => {
  const p = project();
  p.setup('--write');
  p.git('add', '-A');
  assert.match(p.setup('--write', '--pin', DEV_URL).tool.says.join(' '), /changes with each change of se-flow.*Git still holds \.flow\/flow\.html\. Remedy: git rm --cached/);
  assert.ok(p.mcp().endsWith(TAKE), 'the server starts the other way');
  p.net.gives = other();
  assert.match(p.setup('--write', '--pin', AT), /gives another file than the one that runs.*expected.*remedy: take the file from that address/);
  p.net.gives = null;
  assert.match(p.setup('--write', '--pin', AT), /did not come.*expected.*remedy: /);
  assert.match(p.setup('--pin', 'http://example.com/x'), /starts with https:\/\/, or off; remedy: /);
  assert.strictEqual(pins.pinOf(p.root).url, DEV_URL, 'a refusal changes nothing');
  assert.strictEqual(p.setup('--write', '--pin', 'off').tool.status, 'ok');
  assert.deepStrictEqual([pins.pinOf(p.root), p.has(TAKE), p.has(FILE), p.mcp().endsWith(FILE)], [null, false, true, true], 'and back');
});

test('R9.h: the one text of the workflows takes either form, and a job stops where the file is not the one named', unix, () => {
  const p = pinned();
  fs.rmSync(p.file);
  for (const text of ['gate', 'merge', 'runner', 'sweep'].map((id) => workflows[id]())) {
    const lines = text.split('\n'), i = lines.findIndex((l) => l.includes("Take the project's flow.html"));
    const script = lines.slice(i + 2, lines.findIndex((l, k) => k > i && l.includes('help > /dev/null')) + 1).map((l) => l.trim()).join('\n');
    const job = (root) => { const flow = path.join(tmp(), 'tool', 'flow.html'); const r = spawnSync('bash', ['-e', '-c', script], { encoding: 'utf8', env: { ...p.env(), FLOW_PROJECT: root, FLOW: flow } }); return { ...r, there: fs.existsSync(flow) }; };
    p.net.gives = HTML;
    assert.strictEqual(job(p.root).status, 0);
    assert.ok(!p.has(FILE), 'the checkout stays as it was');
    p.net.gives = other();
    const no = job(p.root);
    assert.deepStrictEqual([no.status, no.there], [1, false]);
    unknown(no);
    const holds = tmp();
    fs.mkdirSync(path.join(holds, '.flow')); fs.copyFileSync(HTML, path.join(holds, FILE));
    assert.strictEqual(job(holds).status, 0, 'a project that holds the file, as before');
  }
});

test('R6.e, R9.h: the tool of a session is old once the base names another one; the record may change in other ways', unix, () => {
  const p = pinned();
  const ask = (tool) => {
    const there = Buffer.from(JSON.stringify({ sign_in: true, tool })).toString('base64');
    const code = `const t = require(${JSON.stringify(path.join(__dirname, '../src/node/toolfile.js'))}); t.running(${JSON.stringify(p.root)}, ${JSON.stringify(p.file)});
      t.isOld({ api: async (m, x) => (/setup\\.json/.test(x) ? { content: '${there}' } : [{ name: 'setup.json', sha: 'x' }, { name: 'take.cjs', sha: 'y' }]) }, 'o/r', 'main', ${JSON.stringify(p.root)}).then((x) => console.log(x));`;
    return spawnSync(process.execPath, ['-e', code], { encoding: 'utf8' }).stdout.trim();
  };
  assert.deepStrictEqual([ask({ url: AT, sha256: sha(HTML) }), ask({ url: AT, sha256: 'f'.repeat(64) }), ask(undefined)], ['false', 'true', 'false']);
});
