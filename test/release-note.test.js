// The trailer that a release is written from (SPEC R5.ac). That Git reads it from a merge is shown in rehearsal.test.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const { outcome, trailers } = require('../src/release-note.js');
const { body: BODY } = require('./fixtures/acts/github.js');

const card = (text) => `---\nid: A1\n---\n# A1 One\n\n## Overview\n\nOutcome: ${text}\n\n| ID | Question |\n|---|---|\n`;

test('R5.ac: the note is the first sentence of the Outcome, whole and in one line', () => {
  for (const [text, want] of [
    ['The page shows a clock.', 'The page shows a clock'],
    ['The page shows a clock. It ticks. It rings.', 'The page shows a clock'],
    ['The page shows\na clock that ticks\nonce a second. More.', 'The page shows a clock that ticks once a second'],
    ['It reads v1.2 files, e.g. A.txt, in se.yaml. More.', 'It reads v1.2 files, e.g. A.txt, in se.yaml'],
    ['A help without a stop at its end', 'A help without a stop at its end'],
    ['Is it there? Yes.', 'Is it there?'],
  ]) assert.strictEqual(outcome(card(text)), want);
  const long = `The page ${'very '.repeat(80)}slowly ends`;
  assert.strictEqual(outcome(card(`${long}.`)), long, 'nothing is cut');
  assert.strictEqual(outcome('---\nid: A\n---\n## Overview\n\nNo word.\n'), '');
  assert.match(outcome(BODY), /^a person who sees an error .* searching the ID$/);
});

test('R5.ac: Git reads the note beside the other trailers; a change nobody notices has none', () => {
  const git = (message) => spawnSync('git', ['interpret-trailers', '--parse'], { input: message, encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean);
  const o = { body: card('The page shows a clock.'), id: 'A1', authors: ['Ann <a@x>', 'Ann <a@x>', 'Bob <b@x>'] };
  assert.deepStrictEqual(git(`Merge work/A1: A1 One\n\nThe output of the card 1.\n\n${trailers({ ...o, seen: true })}`), ['Release-Note: The page shows a clock (A1)', 'Co-authored-by: Ann <a@x>', 'Co-authored-by: Bob <b@x>']);
  assert.strictEqual(trailers({ ...o, seen: true, authors: [] }), 'Release-Note: The page shows a clock (A1)');
  assert.deepStrictEqual([trailers({ ...o, seen: false, authors: [] }), trailers({ ...o, body: '', seen: true, authors: [] })], ['', '']);
});
