// The tool of a session comes from se-flow (SPEC R9.e). No test asks the network: `curl` is a script that gives a file, or fails.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const HTML = require('./built.js');
const { tmp } = require('./tmp.js');
const pull = require('../src/node/pulled.js');
const toolfile = require('../src/node/toolfile.js');
const workflows = require('../src/node/runner/workflows.js');
const { DEV_URL } = require('../src/parts.js');

const unix = { skip: process.platform === 'win32' && 'the curl of these tests is a shell script' };
const ERROR = '<html>No such page</html>console.log("an unknown file ran")';
// A project that setup has written, and a machine beside it: `net.gives` is the file at the address, or null.
function project() {
  const root = tmp(), home = tmp(), bin = tmp(), net = { gives: HTML };
  fs.writeFileSync(path.join(bin, 'curl'), '#!/bin/sh\n[ "$GIVES" = dies ] && { while [ $# -gt 0 ]; do [ "$1" = -o ] && echo half > "$2"; shift; done; kill -9 $$; }\n[ "$GIVES" = silent ] && exit 28\necho "$*" >> "$HOME/asked"\n[ -n "$GIVES" ] || { echo "curl: (6) Could not resolve host" >&2; exit 6; }\nwhile [ $# -gt 0 ]; do [ "$1" = -o ] && cp "$GIVES" "$2"; shift; done\nexit 0\n', { mode: 0o755 });
  spawnSync('git', ['init', '-q', root]);
  spawnSync('git', ['-C', root, 'remote', 'add', 'origin', 'https://github.com/o/r.git']);
  fs.writeFileSync(path.join(root, 'flow.yaml'), 'max_workers: 7\n');
  const env = (more) => ({ PATH: `${bin}:${process.env.PATH}`, HOME: home, TMPDIR: process.env.TMPDIR || '/tmp', GIVES: net.gives || '', FLOW_CACHE: 'off', CLAUDE_CODE_SESSION_ID: 'a', ...more });
  spawnSync(process.execPath, [HTML, 'setup', '--write', '--repo', 'o/r'], { cwd: root, env: env(), encoding: 'utf8' });
  const { command, args } = JSON.parse(fs.readFileSync(path.join(root, '.mcp.json'), 'utf8')).mcpServers.flow;
  // As Claude Code starts the server, and asks it.
  const start = (calls = []) => {
    const all = [{ method: 'initialize', params: { protocolVersion: '2025-06-18' } }, ...calls.map(([name, more]) => ({ method: 'tools/call', params: { name, arguments: more } }))].map((m, id) => JSON.stringify({ jsonrpc: '2.0', id, ...m }));
    const r = spawnSync(command, args, { cwd: root, env: env({ CLAUDE_PROJECT_DIR: root }), encoding: 'utf8', input: `${all.join('\n')}\n` });
    return { ...r, answers: r.stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((m) => m.id !== undefined) };
  };
  return { root, home, net, env, start, at: path.join(home, '.cache', 'se-flow', 'flow.html'), asked: () => fs.readFileSync(path.join(home, 'asked'), 'utf8').trim().split('\n') };
}

test('R9.e: a session pulls the tool once into its machine, outside the project, and works with it; the next session pulls it anew', unix, () => {
  const p = project();
  const r = p.start([['how', { role: 'agent' }], ['settings', {}]]);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stderr, '');
  assert.doesNotMatch(r.answers[0].result.instructions, /could not be pulled/);
  assert.ok(fs.readFileSync(p.at).equals(fs.readFileSync(HTML)));
  assert.ok(r.answers[1].result.content[0].text.includes(`node ${p.at} claim <n>`), 'a printed command runs as it is printed');
  assert.match(r.answers[2].result.content[0].text, /max_workers[^\n]*7/, 'with the settings of the project');
  assert.strictEqual(p.asked().length, 1);
  assert.match(p.asked()[0], new RegExp(`--proto =https --max-time 20 .*${DEV_URL}$`));
  p.start();
  assert.strictEqual(p.asked().length, 2);
  const files = spawnSync('git', ['-C', p.root, 'status', '--porcelain', '-uall'], { encoding: 'utf8' }).stdout;
  assert.ok(!/flow\.html/.test(files), files);
});

test('R9.e: with no network, or another page at the address, the session runs the copy that it has and says how old it is', unix, () => {
  const p = project();
  p.start();
  fs.utimesSync(p.at, new Date('2026-12-20T10:00:00Z'), new Date('2026-12-20T10:00:00Z'));
  const page = path.join(tmp(), 'page');
  fs.writeFileSync(page, ERROR);
  for (const [gives, why] of [[null, 'curl: (6) Could not resolve host'], [page, 'it gave no flow.html'], ['dies', 'curl ended with SIGKILL'], ['silent', 'curl ended with 28']]) {
    p.net.gives = gives;
    const r = p.start([['how', { role: 'agent' }]]);
    const says = `The tool could not be pulled from ${DEV_URL} (${why}), so this session runs the copy of 2026-12-20 10:00 UTC.`;
    assert.ok(r.answers[0].result.instructions.endsWith(says), r.answers[0].result.instructions.slice(-300));
    assert.ok(r.stderr.includes(says));
    assert.strictEqual(r.answers[1].result.isError, false);
  }
  assert.deepStrictEqual(fs.readdirSync(path.dirname(p.at)), ['flow.html'], 'no part stays');
  assert.ok(fs.readFileSync(p.at).equals(fs.readFileSync(HTML)), 'and the copy is whole');
});

test('R9.e: without a copy the session refuses, and a page that is no tool never runs', unix, () => {
  const p = project();
  const page = path.join(tmp(), 'page');
  fs.writeFileSync(page, ERROR);
  for (const gives of [null, page, 'dies', 'silent']) {
    p.net.gives = gives;
    const r = p.start();
    assert.deepStrictEqual([r.status, r.stdout], [1, '']);
    assert.match(r.stderr, /^flow: .* could not be read into .*flow\.html \(.*\), and this machine has no copy of the tool; expected .*; remedy: let this machine reach that address/);
    assert.ok(!fs.existsSync(p.at));
  }
  // A machine on which it can write nothing.
  p.net.gives = HTML;
  fs.rmSync(path.join(p.home, '.cache'), { recursive: true });
  fs.writeFileSync(path.join(p.home, '.cache'), '');
  assert.match(p.start().stderr, /^flow: .*(ENOTDIR|EEXIST).*remedy: [^\n]*\n$/);
});

test('R9.e: each job takes the tool from se-flow, and stops where it gets none', unix, () => {
  const p = project();
  const page = path.join(tmp(), 'page');
  fs.writeFileSync(page, ERROR);
  for (const id of ['gate', 'merge', 'runner', 'sweep']) {
    const lines = workflows[id]().split('\n'), i = lines.findIndex((l) => l.includes('name: Take flow.html from se-flow'));
    const script = lines.slice(i + 2, i + 5).map((l) => l.trim()).join('\n');
    const job = (gives) => { p.net.gives = gives; return spawnSync('bash', ['-e', '-c', script], { encoding: 'utf8', env: p.env({ FLOW: path.join(tmp(), 'tool', 'flow.html') }) }); };
    assert.strictEqual(job(HTML).status, 0, id);
    for (const gives of [null, page]) {
      const r = job(gives);
      assert.strictEqual(r.status, 1, id);
      assert.match(r.stdout, /^::error::.* gave no flow\.html; expected .*; remedy: /);
      assert.ok(!/an unknown file ran/.test(r.stdout + r.stderr));
    }
  }
});

test('R6.e: a session hears of a newer tool of se-flow; the same one, an older one and no answer say nothing', async () => {
  const page = (build, built) => `<meta name="flow-built" content="${built}">\n<script type="application/json" id="flow-manifest">{"version":"0.1.0","build":"${build}"}</script>`;
  const mine = toolfile.about(page('a', '2026-12-24T10:00:00Z')), asked = [];
  const answer = (status, text = '', etag = '') => async (url, { headers }) => { asked.push(headers['if-none-match'] || ''); if (!status) throw new Error('down'); return { status, ok: status === 200, headers: { get: () => etag }, text: async () => text }; };
  const ask = (...a) => pull.newer(mine, toolfile, answer(...a));
  assert.strictEqual(await ask(200, page('a', '2026-12-24T10:00:00Z'), '1'), false);
  assert.strictEqual(await ask(304), false);
  assert.strictEqual(await ask(0), false);
  assert.strictEqual(await ask(200, page('b', '2026-12-23T10:00:00Z'), '2'), false);
  assert.strictEqual(await ask(200, 'no tool', '3'), false);
  assert.strictEqual(await ask(200, page('c', '2026-12-24T11:00:00Z'), '4'), true);
  assert.strictEqual(await ask(304), true, 'it stays so');
  assert.deepStrictEqual(asked, ['', '1', '1', '1', '2', '3', '4']);
});

test('R8.d, R9.e: from a folder above the checkouts a printed command names its project', unix, () => {
  const p = project(), above = tmp(), at = path.join(above, 'flow.html');
  fs.copyFileSync(HTML, at);
  const how = (cwd) => spawnSync(process.execPath, [at, 'how', 'dispatcher'], { cwd, encoding: 'utf8', env: p.env({ FLOW_PROJECT: p.root }) }).stdout;
  assert.ok(how(above).includes(`FLOW_PROJECT=${p.root} node flow.html waiting`), how(above).slice(0, 600));
  assert.ok(!how(p.root).includes('FLOW_PROJECT='), 'inside it needs none');
});

test('R9.a: the texts of the workflows in this repository, for others to read and for its own runs, are those that setup writes', () => {
  const root = path.join(__dirname, '..');
  for (const id of ['gate', 'merge', 'runner', 'sweep']) for (const f of [`workflows/${id}.yml`, `.github/workflows/flow-${id}.yml`]) assert.strictEqual(fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n'), workflows[id](), f);
});
