// The files that a new issue names in `where` (SPEC R2.a): one that is not there is refused before the issue exists.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { project } = require('./project.js');
const { body } = require('./fixtures/acts/github.js');

const at = (where) => body.replace(/^where: .*$/m, `where: [${where}]`).replace(/^(blocked_by|inherited): .*$/gm, '$1:');
function started(where) {
  const p = project({ files: { 'src/list.js': 'x\n', 'docs/a b.md': 'x\n', 'card.md': at(where) } });
  const r = p.sh('git add src docs && git -c user.name=t -c user.email=t@example.com commit -q -m x && git update-ref refs/remotes/origin/main HEAD');
  assert.strictEqual(r.status, 0, r.stderr);
  return p;
}

test('R2.a: new and check refuse a file in where that the project does not have, with the name that comes close, and write nothing', () => {
  const p = started('"lib/list.js", "src/other.js", "src/"');
  for (const cmd of [['new', 'work-item', 'card.md'], ['check', 'card.md', '--state', 'backlog']]) {
    const r = p.flow(cmd);
    assert.notStrictEqual(r.status, 0);
    const said = r.stdout + r.stderr;
    assert.match(said, /where names `lib\/list\.js`, and main has no such file or folder.*is it `src\/list\.js`\?/, cmd[0]);
    assert.match(said, /where names `src\/other\.js`.*remedy: correct the name, or write "src\/other\.js \(new\)"/);
    assert.doesNotMatch(said, /names `src`/);
  }
  assert.deepStrictEqual(p.writes(), []);
});

test('R2.a: a file that is there, one that the work makes, a pattern and another repository are no fault; nor is anything where the base is not there', () => {
  const good = '"src/list.js", "docs/a b.md", "src", "src/x.js (new)", "src/**", "mb-89/other: lib/y.go"';
  assert.doesNotMatch(started(good).flow(['check', 'card.md', '--state', 'backlog']).stdout, /front matter where/);
  assert.doesNotMatch(project({ files: { 'card.md': at('"lib/none.js"') } }).flow(['check', 'card.md', '--state', 'backlog']).stdout, /front matter where/);
});
