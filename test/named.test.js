// How a text for a person names an issue (src/named.js): the id that they know, then the number.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { called, byId } = require('../src/named.js');

test('R6.g: a text for a person names an issue by its id first, with the number behind it', () => {
  const cards = [{ number: 12, title: 'PG2.1 The list' }, { number: 13, title: 'No id here', body: '' }];
  assert.strictEqual(called(cards[0]), 'PG2.1 The list (#12)');
  assert.strictEqual(called({ number: 9, title: '' }), '#9');
  assert.strictEqual(byId('#12, #12 wait for #13, #12.', cards), 'PG2.1 (#12), PG2.1 (#12) wait for #13, PG2.1 (#12).');
  // What names it already, another repository, a longer number and an address stay as they are.
  for (const text of ['PG2.1 (#12) waits', 'PG2.1 #12 waits', 'o/r#12', '#123', 'https://x.y/z#12']) assert.strictEqual(byId(text, cards), text);
});
