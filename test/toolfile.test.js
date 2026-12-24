// The tool file (SPEC R9.d, R9.e): what it says of itself, and the copy that a project of before still holds.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const toolfile = require('../src/node/toolfile.js');
const roles = require('../src/roles.js');
const { FILE } = require('../src/manifest.js');
const settings = require('../src/settings.js').defaults();
const { tmp } = require('./tmp.js');

const HTML = require('./built.js');
const page = (version, built, more = '') => `${built == null ? '' : `<meta name="flow-built" content="${built}">\n`}<script type="application/json" id="flow-manifest">{"version":"${version}"}</script>${more}`;
// A project, and beside it the file that runs; `there` is the project's file.
function project(running, there) {
  const root = tmp();
  const file = path.join(tmp(), 'flow.html');
  fs.writeFileSync(file, running);
  if (there != null) { fs.mkdirSync(path.join(root, '.flow')); fs.writeFileSync(path.join(root, FILE), there); }
  return { root, file, now: () => fs.readFileSync(path.join(root, FILE), 'utf8') };
}
const D1 = '2026-12-20T10:00:00Z', D2 = '2026-12-21T10:00:00Z';

test('R9.e: setup puts no tool into a project; a copy of before goes on to work, and setup says that it can go', () => {
  const root = tmp();
  spawnSync('git', ['init', '-q', root]);
  const run = (...a) => {
    const r = spawnSync(process.execPath, [HTML, 'setup', '--root', root, '--repo', 'o/r', '--json', ...a], { encoding: 'utf8', env: { ...process.env, GH_TOKEN: '', GITHUB_TOKEN: '' } });
    assert.strictEqual(r.status, 0, r.stderr);
    return Object.fromEntries(JSON.parse(r.stdout).steps.map((s) => [s.id, s]));
  };
  assert.strictEqual(run('--write').tool.status, 'ok');
  assert.ok(!fs.existsSync(path.join(root, FILE)));
  // A project as SE is today: its server runs the file, and so do its sessions until setup has written here.
  fs.copyFileSync(HTML, path.join(root, FILE));
  const mcp = path.join(root, '.mcp.json'), before = { command: 'node', args: [`\${CLAUDE_PROJECT_DIR:-.}/${FILE}`, 'mcp'] };
  fs.writeFileSync(mcp, JSON.stringify({ mcpServers: { flow: before } }));
  assert.match(spawnSync(process.execPath, [FILE, 'how', 'agent'], { cwd: root, encoding: 'utf8' }).stdout, /mcp__flow__claim: node \.flow\/flow\.html claim <n>/);
  const { tool, sessions } = run();
  assert.strictEqual(tool.status, 'todo');
  assert.match(tool.says.join(' '), /\.flow\/flow\.html can go: once .*Remedy: git rm \.flow\/flow\.html.*Until then all goes on with it/);
  assert.match(sessions.says[0], /setup --write has the server flow pull the tool from se-flow/);
  run('--write');
  const now = JSON.parse(fs.readFileSync(mcp, 'utf8')).mcpServers.flow;
  assert.deepStrictEqual([now.args[0], now.args[2], now.timeout], ['-e', 'mcp', 600000]);
  assert.ok(fs.existsSync(path.join(root, FILE)), 'setup removes nothing');
  assert.strictEqual(run().sessions.status, 'ok', 'one run settles it');
});

test('R6.e: the tool that runs is old where the base holds another one, or none any more; any other file, and no answer, say nothing', async () => {
  const p = project(page('0.1.0', D1), page('0.1.0', D1));
  const at = path.join(p.root, FILE);
  // A process of its own for each question, as it keeps what it loaded.
  const ask = (file, list) => {
    const code = `const t = require(${JSON.stringify(path.join(__dirname, '../src/node/toolfile.js'))}); const asked = [];
      t.running(${JSON.stringify(p.root)}, ${JSON.stringify(file)}); require('fs').appendFileSync(${JSON.stringify(at)}, ' ');
      const api = async (m, x) => { asked.push(x); const l = ${list}; if (!l) throw new Error('down'); return l; };
      t.isOld({ api }, 'o/r', 'a/b', ${JSON.stringify(p.root)}).then((old) => console.log(JSON.stringify([old, asked])));`;
    const kept = p.now();
    const r = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8' });
    fs.writeFileSync(at, kept);
    return JSON.parse(r.stdout || JSON.stringify(r.stderr));
  };
  spawnSync('git', ['init', '-q', p.root]);
  const sha = spawnSync('git', ['-C', p.root, 'hash-object', FILE], { encoding: 'utf8' }).stdout.trim();
  const path1 = 'repos/o/r/contents/.flow?ref=a%2Fb';
  assert.deepStrictEqual(ask(at, `[{ name: 'flow.html', sha: '${sha}' }]`), [false, [path1]], 'the checkout moved on, and the process did not');
  assert.deepStrictEqual(ask(at, "[{ name: 'flow.html', sha: 'x' }]"), [true, [path1]]);
  assert.deepStrictEqual(ask(at, '[]'), [true, [path1]], 'the project holds none any more');
  assert.deepStrictEqual(ask(at, "(() => { throw Object.assign(new Error('Not Found'), { status: 404 }); })()"), [true, [path1]]);
  assert.deepStrictEqual(ask(at, 'null'), [false, [path1]]);
  assert.deepStrictEqual(ask(p.file, "[{ name: 'flow.html', sha: 'x' }]"), [false, []], 'it is not the file of the project');
});

test('R9.d: a build names itself, so two builds of one version are told apart, in help, the manifest and the sentence of a job', () => {
  const { build } = toolfile.about(fs.readFileSync(HTML, 'utf8'));
  assert.match(build, /^[0-9a-f]{10}$/);
  const run = (cmd) => spawnSync(process.execPath, [HTML, cmd], { encoding: 'utf8' }).stdout;
  assert.ok(run('help').startsWith(`se-flow 0.1.0, build ${build}:`), run('help').slice(0, 80));
  assert.strictEqual(JSON.parse(run('manifest')).build, build);
  const other = fs.readFileSync(HTML, 'utf8').replace(`"build":"${build}"`, '"build":"0123456789"');
  const p = project(fs.readFileSync(HTML, 'utf8'), other);
  assert.ok(toolfile.differ(p.root, p.file).includes(`(build ${build}) than the sessions, which run ${FILE} of the project (build 0123456789)`));
});

test('R9.d: a job says that it runs another tool than the sessions of the project', () => {
  const says = (jobs, sessions) => { const p = project(jobs, sessions); return toolfile.differ(p.root, p.file); };
  assert.strictEqual(says(page('0.1.0', D1), page('0.1.0', D1)), '');
  assert.strictEqual(says(page('0.1.0', D1), null), '', 'a project without the file');
  assert.match(says(page('0.1.0', D2), page('0.1.0', D1)), /run a newer flow\.html \(version 0\.1\.0, with no build named\) than the sessions.*remedy: .*setup --write, commit what it writes, and git rm \.flow\/flow\.html/);
  assert.match(says(page('0.1.0', D1), page('0.1.0', D2)), /run an older/);
  assert.match(says(page('0.1.0', D1), page('0.1.0', D1, 'x')), /run another/);
});

test('R9.e: the worker and the integrator call the server and download nothing', () => {
  for (const role of ['agent', 'integrator']) {
    const text = roles.text(roles.how(role, settings, 'o/r'));
    assert.match(text, /The flow is the MCP server flow of the project's \.mcp\.json: call its tools .* and download no file/, role);
    assert.doesNotMatch(text, /\/tmp\/flow\.html|curl/, role);
  }
});
