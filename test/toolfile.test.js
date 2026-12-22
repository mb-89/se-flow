// The file of the sessions (SPEC R9.e): setup puts the tool into the project, and says when it is older.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const toolfile = require('../src/node/toolfile.js');
const setup = require('../src/node/runner/setup.js');
const roles = require('../src/roles.js');
const { FILE } = require('../src/manifest.js');
const settings = require('../src/settings.js').defaults();

const HTML = path.join(__dirname, '..', 'flow.html');
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-tool-')));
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
  assert.match(how.stdout, /as node \.flow\/flow\.html <command>/);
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

test('R9.e: the worker and the integrator run the project\'s file and download none; setup names an agent file that does', async () => {
  for (const role of ['agent', 'integrator']) {
    const text = roles.text(roles.how(role, settings, 'o/r'));
    assert.ok(text.includes(`node ${FILE} <command>`), role);
    assert.doesNotMatch(text, /\/tmp\/flow\.html|curl/, role);
  }
  const root = tmp();
  fs.mkdirSync(path.join(root, '.claude', 'agents'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude', 'agents', 'integrator.md'), `node ${FILE} how integrator`);
  fs.writeFileSync(path.join(root, '.claude', 'agents', 'worker.md'), 'curl -fsSL -o /tmp/flow.html https://mb-89.github.io/se-flow/dev/\nnode /tmp/flow.html how agent');
  const says = (await setup.walk({ root, repo: 'o/r', gh: null })).find((s) => s.id === 'sessions').says;
  assert.ok(says.some((l) => /worker\.md takes the tool from elsewhere .*expected node \.flow\/flow\.html how agent/.test(l)));
  assert.ok(!says.some((l) => /integrator\.md takes the tool/.test(l)));
});
