// The tests of a design (SPEC R4.e): code blocks of its Design chapter, whose first line says what each is.
//   ```js test/x.test.js   a new file at that path
//   ```diff                a patch, as `git apply` takes it
//   any other              shown, and not run
// Shared: no node built-ins. The run itself is src/node/red.js.
//
//   blocksOf(body)    [{ path, text } or { patch, files }]: the blocks in their order. files: [{ path, fresh, added: [lines] }]
//   testsOf(body)     [{ path, text or added }]: the files of the blocks that are tests by their place or name
//   named(path)       whether the name of a file says that it holds tests
//   CLASSES           what a row of the red run may say of a test: null where that is right, else what is wrong and what to do
//   wrong(rows)       [{ file, says }]: each row that is not red at its own check
//   gaps(body, red)   why a design may not be handed in. red: the rows of the run; null: its answer is missing; undefined: it has
//                     not run yet (the build's hand-in runs it)
'use strict';
const B = require('../body.js');
const { TESTS } = require('../test-files.js');
const { glob } = require('../merge.js');
const checks = require('./checks.js');

const all = TESTS.map(glob);
const byName = TESTS.filter((p) => !p.endsWith('/')).map(glob);
const named = (path) => byName.some((re) => re.test(path));

// The files of a patch. The counts in the head of a hunk say how far it goes: a line in it that looks like a head is none.
function filesOf(patch) {
  const out = [];
  let [old, now, from] = [0, 0, ''];
  for (const line of patch.split('\n')) {
    const at = out[out.length - 1];
    if (old > 0 || now > 0) {
      if (line[0] === '+') { now -= 1; at.added.push(line.slice(1)); } else if (line[0] === '-') old -= 1; else if (line[0] !== '\\') { old -= 1; now -= 1; }
      continue;
    }
    const head = /^(---|\+\+\+) ("?)(.*?)\2(?:\t.*)?$/.exec(line);
    if (head && head[1] === '---') from = head[3];
    else if (head) out.push({ path: (head[3] === '/dev/null' ? from : head[3]).replace(/^[^/]*\//, ''), fresh: from === '/dev/null', added: [] });
    const hunk = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line);
    if (hunk && at) [old, now] = [hunk[1], hunk[2]].map((n) => (n === undefined ? 1 : Number(n)));
  }
  return out;
}

function blocksOf(body) {
  return B.fences((B.chapter(body, 'Design') || { inner: '' }).inner).flatMap(({ info, text }) => {
    const [, language, path] = /^(\S*)\s*(.*)$/.exec(info);
    if (language === 'diff') return [{ patch: text, files: filesOf(text) }];
    return path ? [{ path, text }] : [];
  });
}
const testsOf = (body) => blocksOf(body).flatMap((b) => b.files || [b]).filter((f) => all.some((re) => re.test(f.path)));

const SHELL = 'write the empty shell of what is new into a ```diff block or a new file';
const CLASSES = {
  check: null,
  pass: ['passes before anything is built, so it proves nothing', 'let it check what is new'],
  skip: ['is skipped, so it proves nothing', 'let it run'],
  build: ['does not build', SHELL],
  panic: ['crashes before its own check', SHELL],
  timeout: ['runs out of time', 'let it end by itself, at its own check'],
  missing: ['misses a file', 'bring the file in a block, or let the test make it'],
  program: ['needs a program that is not there or was refused', 'let it run without that program, or install it'],
  none: ['holds no test that runs', 'write a test into it'],
  unknown: ['fails, and nothing says that it fails at its own check', 'let it fail at a check of its own'],
  language: ['is in no language that the red run knows (Go, Node, Python)', 'write it in one of them, or say "No new test" with the reason under ### ' + checks.TEMPLATE.builder],
  exists: ['is there already', 'change it with a ```diff block'],
  patch: ['cannot be patched', 'make the patch against the base, and let git apply --check take it'],
  path: ['is no path inside the project', 'write the path from the root of the project, with /'],
};
const wrong = (rows) => rows.filter((r) => r.class !== 'check').map((r) => {
  const [is, remedy] = CLASSES[Object.hasOwn(CLASSES, r.class) ? r.class : 'unknown'];
  return { file: r.file, says: `${r.test ? `the test "${r.test}" in ` : ''}\`${r.file}\` ${is}${r.line ? ` (${r.line})` : ''}; expected a test that fails at its own check; remedy: ${remedy}` };
});
const NONE_RED = 'no test of the Design fails before anything is built';
const UNANSWERED = 'the red run of the tests of the Design left no answer';

const WITHOUT = /^no new test\b/i;
function gaps(body, red) {
  const design = checks.workItem(body).chapters.Design;
  const tests = testsOf(body).filter((t) => named(t.path));
  if (!tests.length) {
    if (design && (design.points.some((p) => p.shape === 'choices' && WITHOUT.test(p.text)) || design.builder.split('\n').some((l) => WITHOUT.test(l.replace(/^\s*[-*]\s+/, ''))))) return [];
    return ['the Design brings no test; expected its new tests as code blocks under ### Tests, each with its path in its first line, like ```js test/x.test.js; remedy: write them, or a point under ### ' + checks.TEMPLATE.builder + ' that says why there is none: - No new test: <why>'];
  }
  if (red === null) return [`${UNANSWERED}; expected a line for each test; remedy: node flow.html red <file> says what it finds, and the next run hands it in`];
  if (red === undefined) return [];
  const bad = wrong(red).map((w) => w.says);
  return bad.length || red.some((r) => r.class === 'check') ? bad : [`${NONE_RED}; expected at least one that fails at its own check; remedy: let a test check what is new`];
}

module.exports = { blocksOf, testsOf, named, CLASSES, NONE_RED, UNANSWERED, wrong, gaps };
