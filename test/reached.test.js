// What a change does to the ties of the page's cases (SPEC R10.d; outline.js, reached.js, ties.js), over small made-up sources.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { outlines, pair, sha } = require('../outline.js');
const { changesOf, LOOK } = require('../reached.js');
const { openTies } = require('../ties.js');
const { tmp } = require('./tmp.js');

const F = 'src/page/p.js', Q = 'src/q.js';
const P = `const Q = require('./../q.js');
const { word } = require('../q.js');
const MAX = 5;
function start() {
  const size = 1;
  on('click', () => { save(1); });
  on('key', () => { size; });
  function save(n) { return n + MAX; }
  const show = () => word();
  return Q.other;
}
module.exports = { start };
`;
const S = `const deep = () => 1;
function word() { return deep(); }
const other = 2;
module.exports = { word, other, more: 3 };
`;
const LOOKS = { 'src/page/tokens.css': ':root {\n  --edge: red;\n  --free: blue;\n}\n', 'src/page/look.css': '.a { color: var(--edge); }\n@media (max-width: 9px) { .a { top: 0; } }\n.c:hover { top: 1px; }\n', 'src/page/index.html': '<!doctype html><!-- a note -->\n<style>\n.d { top: 2px; }\n</style>\n<script type="text/llms.txt" id="for-agents">x</script>\n<body><!--LOOK--></body>\n' };
const BASE = { [F]: P, [Q]: S, 'flow.json': '{ "a": 1 }\n', ...LOOKS };
const look = (all) => [all['src/page/tokens.css'], all['src/page/look.css'], '\n.d { top: 2px; }\n'].join('\n');

// A case that ran the units with these names, in the texts `all`.
const ran = (name, files, all = BASE) => ({
  name,
  files: Object.fromEntries(Object.entries(files).map(([f, names]) => {
    const text = f === LOOK ? look(all) : all[f], as = f === LOOK ? 'x.css' : f, units = outlines({ [as]: text })[as];
    return [f, { text: sha(text.trim()), units, ran: names.map((n) => { const k = units.findIndex((u) => u.name === n); assert.ok(k >= 0, `${n} of ${units.map((u) => u.name)}`); return k; }) }];
  })),
});
const CASES = [
  ran('opens', { [F]: ['', 'start'], [Q]: [''], 'src/page/index.html': [''], 'flow.json': [''], [LOOK]: ['.a'] }),
  ran('clicks', { [F]: ['', 'start', 'on("click")', 'save'], [Q]: [''], [LOOK]: ['.a', '@media (max-width: 9px) .a'] }),
  ran('shows', { [F]: ['', 'start', 'show'], [Q]: ['', 'word', 'deep'], [LOOK]: ['.c:hover'] }),
];
// The change of these files -> `file: unit (what)` -> the cases that it reaches.
function reach(change, cases = CASES, base = BASE) {
  const now = { ...base, ...change }, get = (all) => (f) => (all[f] == null ? null : all[f]);
  const got = changesOf({ files: Object.keys(change), before: get(base), now: get(now), sources: Object.keys(now).filter((f) => f.endsWith('.js') && now[f] != null), cases });
  return Object.fromEntries(got.map((c) => [`${c.name} (${c.what})`, [...c.cases].sort().join()]));
}
const inP = (from, to) => { assert.ok(P.includes(from), from); return { [F]: P.replace(from, to) }; };

test('R10.d: a changed function reaches the cases that ran it, and not those that ran the function around it', () => {
  assert.deepStrictEqual(reach(inP('n + MAX', 'n - MAX')), { 'start > save (changed)': 'clicks' });
  assert.deepStrictEqual(reach(inP('save(1)', 'save(2)')), { 'start > on("click") (changed)': 'clicks' });
  assert.deepStrictEqual(reach(inP('{ size; }', '{ size + 1; }')), { 'start > on("key") (changed)': '' }, 'nobody ran it');
  assert.deepStrictEqual(reach(inP("on('key'", "off('key'")), { 'start (changed)': 'clicks,opens,shows', 'start > off("key") (renamed)': '' }, 'the code around it');
});

test('R10.d: a comment and a line break are no change', () => {
  assert.deepStrictEqual(reach(inP('return n + MAX;', '// a word\n    return n +\n MAX;')), {});
  assert.deepStrictEqual(reach({ 'src/page/look.css': `/* a word */\n${LOOKS['src/page/look.css'].replace('.a {', '.a\n{')}` }), {});
  assert.deepStrictEqual(reach({ 'src/page/index.html': LOOKS['src/page/index.html'].replace('a note', 'another') }), {});
});

test('R10.d: a new function in front of the others, or a function in another place, moves no tie', () => {
  assert.deepStrictEqual(reach(inP('  function save(n) { return n + MAX; }\n', '  function first() { return 0; }\n  function save(n) { return n - MAX; }\n')), { 'start > first (new)': '', 'start > save (changed)': 'clicks' });
  const moved = P.replace('  function save(n) { return n + MAX; }\n', '').replace('  const size', '  function save(n) { return n + MAX; }\n  const size');
  assert.deepStrictEqual(reach({ [F]: moved }), {});
});

test('R10.d: a new function reaches the cases that run what uses its name; without any it is named', () => {
  assert.deepStrictEqual(reach(inP('return n + MAX; }', 'return twice(n); }\n  function twice(x) { return x * 2; }')), { 'start > save (changed)': 'clicks', 'start > twice (new)': 'clicks' });
  assert.deepStrictEqual(reach(inP('  const size', '  const lone = () => 1;\n  const size')), { 'start > lone (new)': '' });
  assert.deepStrictEqual(reach(inP('  const size', '  const n = 1;\n  const size')), { 'start > n (new)': '' }, 'a parameter with that name is another one');
});

test('R10.d: a renamed function and a gone one reach the cases that ran the old one', () => {
  assert.deepStrictEqual(reach({ [F]: P.replace(/save/g, 'store') }), { 'start > on("click") (changed)': 'clicks', 'start > store (renamed)': 'clicks' });
  assert.strictEqual(reach(inP('  function save(n) { return n + MAX; }\n', ''))['start > save (gone)'], 'clicks', 'what calls it still did not change');
  const both = reach({ [Q]: S.replace('const deep = () => 1;\n', "const { deep } = require('./r.js');\n"), 'src/r.js': 'const deep = () => 1;\nmodule.exports = { deep };\n' });
  assert.deepStrictEqual(both, { 'deep (changed)': 'shows', 'deep (new)': 'shows', 'the code outside its functions (changed)': '' }, 'moved to another file');
  assert.strictEqual(reach({ [Q]: null })['word (gone)'], 'shows', 'the file is gone');
});

test('R10.d: a changed value reaches the cases that ran a function which uses it, also in another file; code outside any function reaches all that load the file', () => {
  assert.deepStrictEqual(reach(inP('MAX = 5', 'MAX = 6')), { 'MAX (changed)': 'clicks' });
  assert.deepStrictEqual(reach({ [Q]: S.replace('other = 2', 'other = 3') }), { 'other (changed)': 'clicks,opens,shows' }, 'Q.other in start');
  assert.deepStrictEqual(reach({ [Q]: S.replace('more: 3', 'more: 4') }), {}, 'nobody uses it');
  assert.deepStrictEqual(reach({ [Q]: S.replace('word, other', 'word: deep, other') }), { 'word (changed)': 'shows' }, 'by its name in the other file');
  assert.deepStrictEqual(reach({ [Q]: `run();\n${S}` }), { 'the code outside its functions (changed)': 'clicks,opens,shows' });
  assert.deepStrictEqual(reach({ 'flow.json': '{ "a": 2 }\n' }), { 'the file (changed)': 'opens' });
});

test('R10.d: a rule of the look reaches the cases that used it, and a value of it those that used a rule with it; the markup reaches all', () => {
  const css = (from, to) => ({ 'src/page/look.css': LOOKS['src/page/look.css'].replace(from, to) });
  assert.deepStrictEqual(reach(css('top: 1px', 'top: 2px')), { '.c:hover (changed)': 'shows' });
  assert.deepStrictEqual(reach(css('top: 0', 'top: 2px')), { '@media (max-width: 9px) .a (changed)': 'clicks' });
  assert.deepStrictEqual(reach(css('.c:hover', '.b { top: 0 }\n.c:hover')), { '.b (new)': '' }, 'nobody has seen a new rule');
  assert.deepStrictEqual(reach({ 'src/page/tokens.css': LOOKS['src/page/tokens.css'].replace('red', 'green').replace('blue', 'grey') }), { '--edge (changed)': 'clicks,opens', '--free (changed)': '' });
  assert.deepStrictEqual(reach({ 'src/page/index.html': LOOKS['src/page/index.html'].replace('<body>', '<body class="x">') }), { 'the markup of the page (changed)': 'opens' });
  assert.deepStrictEqual(reach({ 'src/page/index.html': LOOKS['src/page/index.html'].replace('>x<', '>y<') }), { 'for-agents (changed)': '' }, 'no browser runs it');
});

test('R10.d: ties of an older or a newer text still find their functions', () => {
  const older = { ...BASE, [F]: P.replace("  on('click'", "  const gone = () => 0;\n  on('click'").replace('n + MAX', 'n * MAX') };
  assert.deepStrictEqual(reach(inP('n + MAX', 'n - MAX'), [ran('old', { [F]: ['save'] }, older)]), { 'start > save (changed)': 'old' });
  const now = { ...BASE, [F]: P.replace('  const size', '  const fresh = () => 1;\n  const size') };
  assert.deepStrictEqual(reach({ [F]: now[F].replace('=> 1;', '=> 2;') }, [ran('new', { [F]: ['fresh'] }, now)]), { 'start > fresh (new)': 'new' }, 'a function that main does not have yet');
});

test('R10.d: two functions with one name are told apart by their text, then by their order', () => {
  const cut = (t) => outlines({ 'x.js': t })['x.js'];
  const a = cut("on('a', () => 1); on('a', () => 2); on('a', () => 3);"), b = cut("on('a', () => 1); on('a', () => 4); on('a', () => 2); on('a', () => 3);");
  assert.deepStrictEqual([...pair(a, b)], [[0, 0], [1, 1], [2, 3], [3, 4]]);
  const c = cut("on('a', () => [() => 1]); on('a', () => [() => 2]);"), d = cut("on('a', () => [() => 3]); on('a', () => [() => 1]); on('a', () => [() => 2]);");
  assert.deepStrictEqual([...pair(c, d)], [[0, 0], [1, 3], [2, 4], [3, 5], [4, 6]], 'by what is in them');
});

test('R10.d: the ties of a case stand in the place of its old ones, outside the files of Git; a lost outline leaves the case without', () => {
  const dir = tmp(), was = process.env.FLOW_TESTS_TIES;
  process.env.FLOW_TESTS_TIES = dir;
  try {
    const ties = openTies(__dirname);
    assert.deepStrictEqual(ties.read(), []);
    for (const c of CASES) ties.keep(c.name, c.files);
    ties.keep('shows', { [Q]: { ...CASES[2].files[Q], ran: new Set([2, 1]) } });
    const got = ties.read();
    assert.deepStrictEqual(got.map((c) => c.name).sort(), ['clicks', 'opens', 'shows']);
    assert.deepStrictEqual([Object.keys(got.find((c) => c.name === 'shows').files), got.find((c) => c.name === 'shows').files[Q].ran], [[Q], [1, 2]]);
    assert.deepStrictEqual(reach(inP('n + MAX', 'n - MAX'), got), { 'start > save (changed)': 'clicks' }, 'what is read says the same');
    const outlinesDir = path.join(ties.dir, 'outlines');
    for (const f of fs.readdirSync(outlinesDir)) if (f.startsWith(sha(F))) fs.rmSync(path.join(outlinesDir, f));
    assert.deepStrictEqual(ties.read().map((c) => c.name), ['shows']);
  } finally { if (was == null) delete process.env.FLOW_TESTS_TIES; else process.env.FLOW_TESTS_TIES = was; }
});

test('R10.d: a source that is no code is refused, with cause, expectation and remedy', () => {
  assert.throws(() => outlines({ 'x.js': 'const = 1;' }), /x\.js: .*; expected .*; remedy: /);
});
