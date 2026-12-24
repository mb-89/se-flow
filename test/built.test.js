// What a build may change (SPEC R4.f): the files of `where`, the tests of its Design as blessed, the contracts that D2 names. A
// deviation that names the file is the one way around each.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { problemsOf, changesOf, withChanges, placesOf } = require('../src/template/built.js');
const B = require('../src/body.js');

const F = '```';
const TESTS = `${F}js test/new.test.js\none  \n\ntwo\n${F}\n\n${F}js src/shell.js\nshell\n${F}\n\n${F}diff\n--- a/test/old.test.js\n+++ b/test/old.test.js\n@@ -1 +1,3 @@\n a\n+b\n+\n+c\n${F}`;
const card = (where, { d2 = 'no', tests = '' } = {}) => ({ repo: 'o/r', state: 'build', body: `---\nid: X1\ntemplate: work-item\nwhere: ${where}\n---\n# X1 One\n\n## Design\n\n| ID | Question | Met | ! | Evidence |\n|---|---|---|---|---|\n| D2 | Does it change a contract? | yes | | ${d2} |\n\n### Tests\n\n${tests}\n\nBottom line: x.\n` });
const built = (...rows) => `## Implementation\n\n| ID | Question | Met | ! | Evidence |\n|---|---|---|---|---|\n| M1 | x | yes | | y |\n\n### Deviations\n\n| ID | Deviation | Why |\n|---|---|---|\n${rows.map((r, i) => `| DV${i + 1} | ${r} | it had to |\n`).join('')}\nBottom line: y.\n`;
const file = (filename, more) => ({ filename, additions: 1, deletions: 0, ...more });

test('R4.f: a build changes only files inside `where`, whatever repository and note an entry names', () => {
  const c = card('["o/r: src/a.js (new)", "./src/b/", "x/y: lib/", test/, "O/R: c d.js"]');
  assert.deepStrictEqual(placesOf(c).map((p) => `${p.repo}:${p.path}`), ['o/r:src/a.js', 'o/r:src/b/', 'x/y:lib/', 'o/r:test/', 'o/r:c d.js']);
  assert.deepStrictEqual(placesOf(card('["src/a.js (new)", "src/b.js (new: small)", "src/c.js (new routes)", "src/d.js"]')).map((p) => !!p.made), [true, true, false, false], 'a new part of a file is no new file');
  const say = (files, body = built()) => problemsOf(c, body, { files });
  assert.deepStrictEqual(say(['src/a.js', 'src/b/c.js', 'test/x', 'c d.js'].map((f) => file(f))), []);
  const got = say([file('src/a.jsx'), file('lib/z.js'), file('test/x', { previous_filename: 'old.js' })]);
  assert.deepStrictEqual(got.map((g) => /^`([^`]*)` changed, and `where` does not name it; expected .*; remedy: .*\| DV<n> \| `\1`: /.exec(g)[1]), ['src/a.jsx', 'lib/z.js', 'old.js'], 'a renamed file counts with both names');
  assert.strictEqual(say([file('lib/z.js'), file('old.js')], built('`lib/z.js` changed too')).length, 1, 'a deviation that names the file');
  assert.strictEqual(say([file('lib/z.js')], built('lib/z.js changed too')).length, 1, 'in backticks');
});

test('R4.f: GitHub names at most 300 files: then a deviation says so', () => {
  const c = card('[src/]');
  const files = [...Array(300)].map((x, i) => file(`src/${i}.js`));
  assert.deepStrictEqual(problemsOf(c, built(), { files: files.slice(1) }), []);
  assert.match(problemsOf(c, built(), { files })[0], /no more than 300; .*\| DV<n> \| more than 300 files: /);
  assert.deepStrictEqual(problemsOf(c, built('more than 300 files: one name in each'), { files }), []);
});

test('R4.f: the tests of the Design stay as they were blessed, but for spaces at line ends; its other blocks may change', () => {
  const c = card('[test/, src/]', { tests: TESTS });
  const good = { 'test/new.test.js': { after: 'one\r\n\ntwo\n' }, 'test/old.test.js': { after: 'a\nmore\nb \nc\n' } };
  const say = (texts, body = built()) => problemsOf(c, body, { texts: { ...good, ...texts } });
  assert.deepStrictEqual(say({}), []);
  assert.match(say({ 'test/new.test.js': { after: 'one\n\nthree\n' } })[0], /^the test `test\/new\.test\.js` of the Design is not as it was blessed; expected .*; remedy: /);
  assert.match(say({ 'test/new.test.js': { after: null } })[0], /`test\/new\.test\.js` of the Design is not in the branch/);
  assert.match(say({ 'test/old.test.js': { after: 'a\nc\n' } })[0], /`test\/old\.test\.js` of the Design lacks 1 line\(s\) of the blessed patch, like "b"/);
  assert.deepStrictEqual(say({ 'test/new.test.js': { after: 'x' } }, built('`test/new.test.js` checks one case more')), []);
});

test('R4.f: a contract changes only where D2 names it: a block goes by its quoted name, else by the word it begins with; comments do not count', () => {
  const cue = 'package msg\n\n// the read\n"vc/read": {\n\tid: string // its id\n\turl: "http://x"\n}\n#Result: {\n\tok: bool\n}\n';
  const say = (after, d2, body = built()) => problemsOf(card('[a/]', { d2 }), body, { files: [file('a/c.cue')], texts: { 'a/c.cue': { before: cue, after } }, contracts: ['a/c.cue', 'a/other.cue'] });
  assert.deepStrictEqual(say(cue.replace('// its id', '// of it').replace('// the read\n', '\n')), []);
  assert.match(say(cue.replace('id: string', 'id: int').replace('ok: bool', 'ok: int').replace('//x', '//y'))[0], /^the contract `a\/c\.cue` changed in `vc\/read`, `#Result`, and D2 of the Design does not name it; expected .*; remedy: /);
  assert.match(say(cue.replace('ok: bool', 'ok: int'), '`vc/read` gets a field')[0], /changed in `#Result`,/);
  assert.deepStrictEqual(say(cue.replace('ok: bool', 'ok: int'), 'the answer `#Result` says more'), []);
  assert.deepStrictEqual(say(cue.replace('ok: bool', 'ok: int'), '', built('`a/c.cue`: `#Result` says more')), []);
  assert.match(say(`${cue}#New: 1\n`)[0], /changed in `#New`,/);
  assert.match(say(null)[0], /changed in `package`, `vc\/read`, `#Result`,/);
});

test('R4.f, R5.af: what the person saw with their yes frees a file outside `where`, and no contract', () => {
  const o = { files: [file('a/c.cue'), file('b/far.go')], texts: { 'a/c.cue': { before: '"vc/read": 1\n', after: '"vc/read": 2\n' } }, contracts: ['a/c.cue'] };
  const say = (seen) => problemsOf(card('[a/]', { d2: '' }), built(), { ...o, seen });
  assert.strictEqual(say([]).length, 2);
  const [one, ...none] = say(['a/c.cue', 'b/far.go']);
  assert.match(one, /^the contract `a\/c\.cue` changed in `vc\/read`/);
  assert.deepStrictEqual(none, []);
});

test('R4.e, R4.f: a test of the Design that was never red on the base needs a deviation; a design with no test has nothing to run', () => {
  const c = card('[test/]', { tests: TESTS });
  const texts = { 'test/new.test.js': { after: 'one\n\ntwo' }, 'test/old.test.js': { after: 'b\nc' } };
  const say = (red, body = built()) => problemsOf(c, body, { texts, red });
  const row = (name) => ({ test: 'x', file: 'test/new.test.js', class: name, line: '' });
  assert.deepStrictEqual(say(undefined), [], 'the setting is off');
  assert.deepStrictEqual(say([row('check')]), []);
  assert.match(say([row('pass')])[0], /^the test "x" in `test\/new\.test\.js` passes before anything is built.*\| DV<n> \| `test\/new\.test\.js`: /);
  assert.match(say([])[0], /^no test of the Design fails before anything is built.*remedy: /);
  assert.match(say(null)[0], /left no answer.*remedy: /);
  for (const red of [[row('pass')], [], null]) assert.deepStrictEqual(say(red, built('`test/new.test.js` holds for the old code too')), []);
  assert.deepStrictEqual(problemsOf(card('[test/]'), built(), { red: null }), []);
});

test('R4.f: a refusal names every failed check at once', () => {
  const got = problemsOf(card('[src/]', { tests: TESTS }), built(), { files: [file('no.js'), file('c.cue')], contracts: ['c.cue'], texts: { 'c.cue': { before: 'a: 1', after: 'a: 2' } }, red: [] });
  assert.deepStrictEqual(got.map((g) => /`no\.js`|`where`|new\.test\.js|old\.test\.js|contract|no test/.exec(g)[0]), ['`no.js`', '`where`', 'new.test.js', 'old.test.js', 'contract', 'no test']);
});

test('R4.f: the result begins with the list of what changed: a line per file, by path, in place of an older list', () => {
  const files = [file('b.js', { additions: 12, deletions: 3 }), file('a b.js', { previous_filename: 'z.js' })];
  assert.strictEqual(changesOf(files), '- `a b.js` (was `z.js`) +1 -0\n- `b.js` +12 -3');
  const one = withChanges(`# X\n\n## Design\n\n### Changes\n\nmine\n\n${built()}`, files);
  assert.ok(one.includes('## Implementation\n\n### Changes\n\n- `a b.js` (was `z.js`) +1 -0\n- `b.js` +12 -3\n\n| ID |'), one);
  assert.ok(one.includes('### Changes\n\nmine'), 'the Design keeps its own');
  assert.strictEqual(withChanges(one, files), one);
  const two = withChanges(one, [file('c.js')]);
  assert.strictEqual(B.chapter(two, 'Implementation').inner.match(/### Changes/g).length, 1);
  assert.ok(two.includes('- `c.js` +1 -0\n\n| ID |') && !two.includes('b.js'), two);
  assert.strictEqual(withChanges(two, []), `# X\n\n## Design\n\n### Changes\n\nmine\n\n${built()}`);
  assert.strictEqual(withChanges('## Design\n', files), '## Design\n');
});
