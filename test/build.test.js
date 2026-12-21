// The build keeps flow.html within its one size limit (SPEC R9.b; the person's decision of 21 Dec 2026: 5 MB).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { build, MAX_BYTES } = require('../build.js');

test('R9.b: the size limit is one constant of build.js, 5 MB, and flow.html is within it', () => {
  assert.strictEqual(MAX_BYTES, 5 * 1024 * 1024);
  assert.ok(fs.statSync(path.join(__dirname, '..', 'flow.html')).size <= MAX_BYTES);
});

test('R9.b: the build refuses a file over the limit, with cause, expectation and remedy, and writes nothing', () => {
  const file = path.join(__dirname, '..', 'flow.html');
  const before = fs.readFileSync(file, 'utf8');
  assert.throws(() => build(1000), /^Error: build: flow\.html would be \d+ bytes; expected at most 1000 \(MAX_BYTES, 5 MB: .*remedy: /);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), before, 'flow.html unchanged');
});
