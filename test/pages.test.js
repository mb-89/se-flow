// The hosting (PLAN.md "Hosting", SPEC R5.n): what .github/workflows/pages.yml puts on GitHub Pages.
const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..');
const yml = fs.readFileSync(path.join(root, '.github', 'workflows', 'pages.yml'), 'utf8');
// The script of a step, by its name.
const script = (name) => {
  const m = new RegExp(`- name: ${name}\\n        run: \\|\\n((?: {10}.*\\n|\\n)+)`).exec(yml);
  assert.ok(m, 'the step ' + name);
  return m[1].replace(/^ {10}/gm, '');
};

test('R5.n: the site holds the page and its worker, for dev and for the release, and refuses any other file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pages-'));
  fs.mkdirSync(path.join(dir, 'site'));
  fs.copyFileSync(path.join(root, 'site', 'sw.js'), path.join(dir, 'site', 'sw.js'));
  // The build and GitHub stand in: one release, whose check passed.
  const stubs = 'node() { echo page > flow.html; }\ngh() { case "$*" in *releases*) echo v1.0.0;; *commits*) echo abc;; *runs*) echo 1;; *download*) echo page > _site/release/index.html;; esac; }\nREPO=o/r\n';
  const run = (name) => spawnSync('bash', ['-e', '-c', stubs + script(name)], { cwd: dir, encoding: 'utf8' });
  for (const s of ['dev/index.html', 'release/index.html', 'Only these files']) { const r = run(s); assert.strictEqual(r.status, 0, s + ': ' + r.stderr); }
  const files = fs.readdirSync(path.join(dir, '_site'), { recursive: true }).map(String).filter((f) => f.includes('.')).sort();
  assert.deepStrictEqual(files, ['dev/index.html', 'dev/sw.js', 'release/index.html', 'release/sw.js']);
  assert.strictEqual(fs.readFileSync(path.join(dir, '_site', 'dev', 'sw.js'), 'utf8'), fs.readFileSync(path.join(root, 'site', 'sw.js'), 'utf8'));
  fs.writeFileSync(path.join(dir, '_site', 'dev', 'more.js'), '');
  assert.notStrictEqual(run('Only these files').status, 0);
  fs.rmSync(dir, { recursive: true });
});
