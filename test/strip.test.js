// The build strips comments and layout from the bundle, and nothing else (SPEC R9.b; SE's 500 KB for the page).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { strip } = require('../strip.js');

const run = (code) => new Function('module', code + '\n;module.result = typeof result === "undefined" ? undefined : result;');
const value = (code) => { const m = {}; run(code)(m); return m.result; };

test('R9.b: strip drops comments, indentation and empty lines', () => {
  const s = strip('// head\n\'use strict\';\n\n  /* block */ const a = 1; // tail\n  /*\n   * many\n   */\n  const b = 2;\n');
  assert.strictEqual(s, "'use strict';\nconst a = 1;\nconst b = 2;\n");
});

test('R9.b: strings, template literals and regular expressions stay as they are', () => {
  const src = [
    "const a = 'http://x // not a comment';",
    'const b = "/* not one */";',
    'const c = `line one',
    '    // kept, indented',
    '  ${ "x" + `inner // ${1 + 1}` } /* kept */`;',
    'const d = /\\/\\/[/*]x/g.test("//*x");',
    'const e = 10 / 2 / 5;',
    'const f = [4].map((x) => x / 2)[0];',
    'function g() { return /a\\/b/.source; }',
    'const result = [a, b, c, d, e, f, g()];',
  ].join('\n');
  assert.deepStrictEqual(value(strip(src)), value(src));
  assert.ok(strip(src).includes('    // kept, indented'), 'a template keeps its lines');
});

test('R9.b: line breaks between statements stay, so automatic semicolons fall where they fell', () => {
  const src = 'let x = 1\n  // c\nlet y = x\n++x\nconst result = [x, y]\n';
  assert.deepStrictEqual(value(strip(src)), value(src));
});

test('R9.b: every source module still parses once stripped, and stripping twice changes nothing', () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []));
  for (const f of walk(path.join(__dirname, '..', 'src'))) {
    const once = strip(fs.readFileSync(f, 'utf8'));
    assert.doesNotThrow(() => new Function('module', 'exports', 'require', once), f);
    assert.strictEqual(strip(once), once, f);
  }
});

test('R9.b: flow.html stays under 500 KB', () => {
  assert.ok(fs.statSync(path.join(__dirname, '..', 'flow.html')).size < 500 * 1024);
});
