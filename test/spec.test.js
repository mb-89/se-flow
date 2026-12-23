// The letters of SPEC.md (R1.c: a name maps to one thing). Two branches that each add a rule take the same letter easily.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const letters = [];
let section = '';
for (const l of fs.readFileSync(path.join(root, 'SPEC.md'), 'utf8').split('\n')) {
  section = (/^\*\*(R\d+) /.exec(l) || [])[1] || (/^#/.test(l) ? '' : section);
  const m = /^- ([a-z]{1,2})\. /.exec(l);
  if (section && m) letters.push(`${section}.${m[1]}`);
}
const filesIn = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => (e.name === 'fixtures' || e.name === 'vendor' ? [] : e.isDirectory() ? filesIn(`${dir}/${e.name}`) : /\.(c?js|html)$/.test(e.name) ? [`${dir}/${e.name}`] : []));

test('R1.c: no letter of SPEC.md stands for two rules', () => {
  assert.ok(letters.length > 50, 'the letters are read');
  assert.deepStrictEqual(letters.filter((x, i) => letters.indexOf(x) !== i), []);
});

test('R1.c: each rule that the code or a test names stands in SPEC.md', () => {
  const none = ['src', 'test'].flatMap(filesIn).flatMap((f) => [...new Set(fs.readFileSync(path.join(root, f), 'utf8').match(/(?:SPEC |')R\d+\.[a-z]{1,2}\b/g) || [])]
    .map((x) => x.replace(/^(SPEC |')/, '')).filter((x) => !letters.includes(x)).map((x) => `${f}: ${x}`));
  assert.deepStrictEqual(none, []);
});
