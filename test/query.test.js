// The filter language of the list (SPEC R5.s): the cases that SE and obs-html have too, and the plain words of before.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { compile } = require('../src/page/query.js');
const { items, cases } = require('./language.json');

test('R5.s: one filter language: each case of the table finds the same items, or is refused with what is missing', () => {
  for (const { filter, finds, refused } of cases.slice(1)) {
    if (refused) { assert.throws(() => compile(filter), /^Error: (.+ is missing|cannot read ".*")$/, filter); continue; }
    const { match } = compile(filter);
    assert.deepStrictEqual(items.filter(match).map((x) => x.id), finds, filter);
  }
  assert.throws(() => compile('group:'), /^Error: the value after "group:" is missing$/);
  assert.throws(() => compile('(a'), /^Error: the second bracket is missing$/);
});

test('R5.s: plain words find what they found before: each word somewhere in what the columns show, in any case', () => {
  const texts = ['CP1.5 The tool finds it, and says so 3 of 7', 'TPL2.3 Below TPL2: a page', 'ER1.4 ÄRGER with #12', ''];
  const before = (words) => texts.filter((t) => words.toLowerCase().split(/\s+/).filter(Boolean).every((w) => t.toLowerCase().includes(w)));
  for (const words of ['below tpl2', 'CP', ' tool  FINDS ', 'ärger', '#12', '3 of 7', 'cp1.5', 'nothing-such', '', '-']) {
    const { match } = compile(words);
    assert.deepStrictEqual(texts.filter((text) => match({ text, fields: {} })), before(words), words);
  }
});
