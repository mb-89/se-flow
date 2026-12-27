// The lines of a review and what the person said to each (SPEC R5.g, PS2.10): src/page/lines.js, without a browser.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { reviewLines } = require('../src/page/lines.js');
const { LABEL, PROVISIONAL } = require('../src/page/labels.js');
const { NOT_SAID } = require('../src/provisional.js');

// A result with a question that waits (OP3), a field that is important (F6), a partly met row (M1), a point an issue took (OP2), a deviation (DV1).
const BODY = fs.readFileSync(path.join(__dirname, 'fixtures', 'work-item.md'), 'utf8');
// Built ahead: the worker chose, and asks nothing.
const CHOSEN = (instead) => BODY.replace('| ! | In SE:', '| | In SE:').replace(/^\| OP3 .*\n/m, '')
  .replace('### Deviations', `### Choices\n\n| ID | Choice | Instead of | Why |\n|---|---|---|---|\n| CH1 | count | ${instead} | It is shorter. |\n\n### Deviations`);
const issueOf = (body, ...labels) => ({ number: 1, body, labels: labels.map((name) => ({ name })) });
const RESULT = issueOf(BODY, LABEL['wait-output']);
const provisional = (body) => issueOf(body, LABEL['wait-output'], PROVISIONAL);
const K = 'acme/proj#1';

function world() {
  const labelsOf = (i) => i.labels.map((l) => l.name);
  return reviewLines({ labelsOf, isProvisional: (i) => labelsOf(i).includes(PROVISIONAL), recordsOf: () => null, repoOf: () => 'acme/proj' });
}
const say = (w, issue, id, act) => w.press(w.linesOf(K, issue), id, act);

test('R5.g: Bless waits for each red line until it has a yes, and for each that the person sent back', () => {
  const w = world();
  assert.deepStrictEqual(w.waits(K, RESULT), ['OP3', 'F6']);
  assert.strictEqual(w.waitText(K, RESULT, w.waits(K, RESULT)), 'Waits for OP3, F6: bless or send back each line first.');
  say(w, RESULT, 'OP3', 'bless');
  say(w, RESULT, 'M1', 'send-back');
  assert.deepStrictEqual(w.waits(K, RESULT), ['F6', 'M1'], 'M1 is yellow, and waits only as it was sent back');
  assert.strictEqual(w.waitText(K, RESULT, ['F6', 'M1']), 'Waits for F6: bless or send back each line first. You send back M1: press Send back for the whole issue, or bless it.');
  say(w, RESULT, 'F6', 'bless');
  say(w, RESULT, 'M1', 'send-back');
  assert.deepStrictEqual(w.waits(K, RESULT), [], 'a second press takes the answer back');
  assert.deepStrictEqual(w.waits(K, issueOf('# Plain text', LABEL['wait-input'])), [], 'a text of no template has no lines');
});

test('R5.g: a yes to the issue names each line, with the words of the person; a send back names only what was sent back or blessed', () => {
  const w = world();
  assert.deepStrictEqual(w.lineOpts(K, RESULT, 'bless'), { waits: ['OP3', 'F6'] }, 'no record while a line waits');
  for (const id of ['OP3', 'F6']) say(w, RESULT, id, 'bless');
  w.write(w.linesOf(K, RESULT), 'OP3', '  Call it --fix.  ');
  assert.deepStrictEqual(w.lineOpts(K, RESULT, 'bless'), { waits: [], lines: { OP3: 'bless', F6: 'bless', M1: 'bless', OP2: 'bless', DV1: 'bless' }, notes: { OP3: 'Call it --fix.' } });
  say(w, RESULT, 'F6', 'send-back');
  assert.deepStrictEqual(w.lineOpts(K, RESULT, 'send-back'), { waits: [], lines: { OP3: 'bless', F6: 'send-back' }, notes: { OP3: 'Call it --fix.' } });
  assert.deepStrictEqual(w.lineOpts(K, issueOf('# Plain text'), 'bless'), { waits: [] });
});

test('R5.g: an answer is for the text of its line: with another text it is gone, and the others stay', () => {
  const w = world();
  for (const id of ['OP3', 'F6']) say(w, RESULT, id, 'bless');
  w.write(w.linesOf(K, RESULT), 'OP3', 'yes');
  const changed = issueOf(BODY.replace('Offer the remedy as a command?', 'Offer two commands?'), LABEL['wait-output']);
  assert.deepStrictEqual(w.waits(K, changed), ['OP3']);
  assert.deepStrictEqual([w.linesOf(K, changed).ans, w.linesOf(K, changed).notes], [{ F6: 'bless' }, {}]);
});

test('R5.y: a decision of a provisional result is kept or changed; one that names no other option is changed by the words of the person alone', () => {
  const w = world(), named = provisional(CHOSEN('tally')), mute = provisional(CHOSEN(NOT_SAID));
  const lineOf = (issue) => w.reviewed('acme/proj', issue).lines.find((l) => l.id === 'CH1');
  assert.deepStrictEqual([named, mute].map((i) => [w.isDecision(lineOf(i), i), w.otherOf(lineOf(i))]), [[true, 'tally'], [true, '']]);
  assert.strictEqual(w.isDecision(lineOf(named), issueOf(CHOSEN('tally'), LABEL['wait-output'])), false, 'without the mark it is a line as each other');
  say(w, named, 'CH1', 'send-back');
  const waits = w.waits(K, named);
  assert.deepStrictEqual(waits.includes('CH1'), true);
  assert.strictEqual(w.waitText(K, named, ['CH1']), 'You change CH1: press Send back for the whole issue, or keep it.');
  assert.strictEqual(w.lineOpts(K, named, 'send-back').notes.CH1, 'Take the other option: tally');
  w.write(w.linesOf(K, named), 'CH1', 'sum');
  assert.strictEqual(w.lineOpts(K, named, 'send-back').notes.CH1, 'sum', 'the words of the person come first');
  const other = world();
  say(other, mute, 'CH1', 'send-back');
  assert.deepStrictEqual(other.lineOpts(K, mute, 'send-back').notes, {});
});

test('R5.g: a comment box that closes empty leaves no note, and one with words keeps them', () => {
  const w = world(), st = w.linesOf(K, RESULT);
  w.box(st, 'M1', true);
  assert.deepStrictEqual(st.notes, { M1: '' });
  w.box(st, 'M1', false);
  assert.deepStrictEqual(st.notes, {});
  w.write(st, 'M1', 'why');
  w.box(st, 'M1', true);
  w.box(st, 'M1', false);
  assert.deepStrictEqual(st.notes, { M1: 'why' });
  w.fold(st, 'M1', true);
  assert.deepStrictEqual([...st.open], ['M1']);
  w.fold(st, 'M1', false);
  assert.deepStrictEqual([...st.open], []);
});

test('R5.l: words that come late go to the end of the note of their line, and to no line that says something else by now', () => {
  const w = world();
  assert.deepStrictEqual([w.says(K, 'M1'), w.add(K, 'M1', null, 'late')], [null, null], 'an issue that nobody read');
  w.linesOf(K, RESULT);
  const was = w.says(K, 'M1');
  assert.strictEqual(typeof was, 'string');
  assert.strictEqual(w.add(K, 'M1', was, 'one'), 'one');
  assert.strictEqual(w.add(K, 'M1', was, 'and two'), 'one and two');
  assert.deepStrictEqual(w.linesOf(K, RESULT).notes, { M1: 'one and two' });
  w.linesOf(K, issueOf(BODY.replace('both need a broken store.', 'none is left.'), LABEL['wait-output']));
  assert.strictEqual(w.add(K, 'M1', was, 'late'), null, 'the line has changed');
  assert.deepStrictEqual(w.kept(), [], 'and the note for its old text is gone');
});

test('R5.l: an issue whose lines the page reads meanwhile has no more answers than before, so its answer still goes out', () => {
  const w = world(), before = w.said(K);
  w.linesOf(K, RESULT);
  assert.strictEqual(w.said(K), before);
  say(w, RESULT, 'M1', 'bless');
  assert.notStrictEqual(w.said(K), before);
});

test('R5.l: the answers to the lines survive a restart with the text they are for, and are gone once they are written', () => {
  const w = world();
  w.linesOf('acme/proj#2', RESULT);
  assert.deepStrictEqual([w.kept(), w.given(K)], [[], false], 'a card that was only read keeps nothing');
  say(w, RESULT, 'OP3', 'bless');
  w.write(w.linesOf(K, RESULT), 'M1', 'why');
  const disk = JSON.parse(JSON.stringify(w.kept()));
  assert.deepStrictEqual(disk.map(([k, l]) => [k, l.ans, l.notes, Object.keys(l)]), [[K, { OP3: 'bless' }, { M1: 'why' }, ['ans', 'notes', 'says']]]);
  const again = world();
  again.take([[K.toUpperCase(), disk[0][1]]]);
  assert.strictEqual(again.given(K), true);
  assert.deepStrictEqual(again.waits(K, RESULT), ['F6']);
  again.forget(K);
  assert.deepStrictEqual([again.kept(), again.given(K), again.waits(K, RESULT)], [[], false, ['OP3', 'F6']]);
});
