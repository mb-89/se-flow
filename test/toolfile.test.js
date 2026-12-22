// The file of the sessions (SPEC R9.e): setup puts the tool into the project, and says when it is older.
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

const HTML = path.join(__dirname, '..', 'flow.html');
const page = (version, built, more = '') => `${built == null ? '' : `<meta name="flow-built" content="${built}">\n`}<script type="application/json" id="flow-manifest">{"version":"${version}"}</script>${more}`;
// A project, and beside it the file that runs; `there` is the project's file.
function project(running, there) {
  const root = tmp();
  const file = path.join(tmp(), 'flow.html');
  fs.writeFileSync(file, running);
  if (there != null) { fs.mkdirSync(path.join(root, '.flow')); fs.writeFileSync(path.join(root, FILE), there); }
  const look = (write) => toolfile.look({ root, running: file, write, dev: 'https://dev/' });
  return { root, file, look, now: () => fs.readFileSync(path.join(root, FILE), 'utf8') };
}
const D1 = '2026-12-20T10:00:00Z', D2 = '2026-12-21T10:00:00Z';

test('R9.e: setup --write puts the file that runs into the project, with its version; the check then says it is the same', () => {
  const root = tmp();
  spawnSync('git', ['init', '-q', root]);
  const run = (...a) => {
    const r = spawnSync(process.execPath, [HTML, 'setup', '--root', root, '--repo', 'o/r', '--json', ...a], { encoding: 'utf8', env: { ...process.env, GH_TOKEN: '', GITHUB_TOKEN: '' } });
    assert.strictEqual(r.status, 0, r.stderr);
    return JSON.parse(r.stdout).steps.find((s) => s.id === 'tool');
  };
  const first = run();
  assert.deepStrictEqual([first.status, fs.existsSync(path.join(root, FILE))], ['todo', false]);
  assert.match(first.says[0], /\.flow\/flow\.html is missing; setup --write puts this one there/);
  const wrote = run('--write');
  assert.strictEqual(wrote.status, 'wrote');
  assert.match(wrote.says[0], /written, version \d+\.\d+\.\d+.*Commit it/);
  assert.ok(fs.readFileSync(path.join(root, FILE)).equals(fs.readFileSync(HTML)), 'byte for byte');
  assert.strictEqual(run().status, 'ok');
  // The project's file is the whole tool.
  const how = spawnSync(process.execPath, [FILE, 'how', 'agent'], { cwd: root, encoding: 'utf8' });
  assert.match(how.stdout, /mcp__flow__claim: node \.flow\/flow\.html claim <n>/);
  const own = spawnSync(process.execPath, [FILE, 'setup', '--repo', 'o/r', '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, GH_TOKEN: '', GITHUB_TOKEN: '' } });
  assert.match(JSON.parse(own.stdout).steps.find((s) => s.id === 'tool').says.join(' '), /It is the one that runs, so setup cannot say whether there is a newer one/);
});

test('R9.e: setup says when the project\'s file is older: by its version, then by the commit it was built from', () => {
  for (const [there, running] of [[page('0.1.0', D2), page('0.2.0', D1)], [page('0.9.0', D1), page('0.10.0', D1)], [page('0.1.0', D1), page('0.1.0', D2)], [page('0.1.0', null), page('0.1.0', D1)]]) {
    const p = project(running, there);
    const s = p.look(false);
    assert.strictEqual(s.status, 'todo');
    assert.match(s.says[0], /is version .*: older than the one that runs/);
    assert.strictEqual(p.now(), there, 'the check writes nothing');
    assert.strictEqual(p.look(true).status, 'wrote');
    assert.strictEqual(p.now(), running);
  }
});

test('R9.e: setup --write never puts an older file over a newer one, and replaces what it cannot order or read', () => {
  const p = project(page('0.1.0', D1), page('0.1.0', D2));
  const s = p.look(true);
  assert.strictEqual(s.status, 'todo');
  assert.match(s.says[0], /newer than the one that runs .* so setup leaves it. Remedy: run setup with node \.flow\/flow\.html setup/);
  assert.strictEqual(p.now(), page('0.1.0', D2));
  const other = project(page('0.1.0', D1), page('0.1.0', D1, 'x'));
  assert.match(other.look(false).says[0], /is another build of version 0\.1\.0/);
  assert.strictEqual(other.look(true).status, 'wrote');
  const no = project(page('0.1.0', D1), 'not it');
  assert.match(no.look(false).says[0], /is no flow\.html/);
  assert.strictEqual(toolfile.look({ root: p.root, running: null, dev: '' }).status, 'unknown', 'from the sources there is no file to copy');
});

test('R6.e: the tool that runs is old where the base holds another one; any other file, and no answer, say nothing', async () => {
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
  assert.deepStrictEqual(ask(at, '[]'), [false, [path1]]);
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
  assert.strictEqual(says(page('0.1.0', D1), null), '', 'setup names a project without the file');
  assert.match(says(page('0.1.0', D2), page('0.1.0', D1)), /run a newer flow\.html \(version 0\.1\.0, with no build named\) than the sessions.*remedy: .*setup --write, and commit the workflows/);
  assert.match(says(page('0.1.0', D1), page('0.1.0', D2)), /run an older/);
  assert.match(says(page('0.1.0', D1), page('0.1.0', D1, 'x')), /run another/);
});

test('R9.e: a .gitignore that leaves the file out is named, for then no session gets it', () => {
  const p = project(page('0.1.0', D1), page('0.1.0', D1));
  spawnSync('git', ['init', '-q', p.root]);
  assert.strictEqual(p.look(false).status, 'ok');
  fs.writeFileSync(path.join(p.root, '.gitignore'), 'flow.html\n');
  const s = p.look(false);
  assert.strictEqual(s.status, 'todo');
  assert.match(s.says.join(' '), /remedy: add the line !\.flow\/flow\.html to \.gitignore/i);
  fs.appendFileSync(path.join(p.root, '.gitignore'), `!${FILE}\n`);
  assert.strictEqual(p.look(false).status, 'ok', 'the remedy works');
});

test('R9.e: the worker and the integrator run the project\'s file and download none', () => {
  for (const role of ['agent', 'integrator']) {
    const text = roles.text(roles.how(role, settings, 'o/r'));
    assert.match(text, /The flow is the MCP server flow of the project's \.mcp\.json: call its tools .* and download no file/, role);
    assert.doesNotMatch(text, /\/tmp\/flow\.html|curl/, role);
  }
});
