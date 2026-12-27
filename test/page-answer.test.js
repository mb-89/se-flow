// What the person gave becomes a refusal, a question or an entry for the outbox (SPEC R5.g, R5.l): src/page/answer.js, without a browser.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { makeAnswer } = require('../src/page/answer.js');
const { reviewLines } = require('../src/page/lines.js');
const BLESS = require('../src/page/act-bless.js');
const SEND_BACK = require('../src/page/act-send-back.js');
const { PARK, UNPARK } = require('../src/page/act-park.js');
const { LABEL, PROVISIONAL } = require('../src/page/labels.js');
const { NOT_SAID } = require('../src/provisional.js');
const sha256 = require('../src/sha256.js');

const BODY = fs.readFileSync(path.join(__dirname, 'fixtures', 'work-item.md'), 'utf8'); // its result waits for OP3 and F6
const CHOSEN = BODY.replace('### Deviations', `### Choices\n\n| ID | Choice | Instead of | Why |\n|---|---|---|---|\n| CH1 | count | ${NOT_SAID} | It is shorter. |\n\n### Deviations`);
const K = 'acme/proj#7', AT = '2026-01-01T00:00:01.000Z';
const issueOf = (body, ...labels) => ({ number: 7, title: 'T', body, updated_at: AT, labels: labels.map((name) => ({ name })) });
const RESULT = issueOf(BODY, LABEL['wait-output']), PLAIN = issueOf('A design.', LABEL['wait-input']);

function world({ summary = true } = {}) {
  const labelsOf = (i) => i.labels.map((l) => l.name), asked = [];
  const review = reviewLines({ labelsOf, isProvisional: (i) => labelsOf(i).includes(PROVISIONAL), recordsOf: () => null, repoOf: () => 'acme/proj' });
  const a = makeAnswer({ review, tabOf: (i) => (labelsOf(i).includes(LABEL['wait-output']) ? 'output' : 'input'), hasSummary: (i, tab) => { asked.push(tab); return summary; }, builtOn: (k) => { asked.push(k); return ['#8']; } });
  return { ...a, review, asked, say: (issue, id, act) => review.press(review.linesOf(K, issue), id, act) };
}
const read = (issue) => ({ etag: 'e', issue, repo: 'acme/Proj' });
const entryOf = (issue, more) => ({ k: K, repo: 'acme/Proj', number: 7, act: 'bless', text: '', lines: undefined, notes: undefined, built: [], tab: 'input', sha: sha256(issue.body), given: AT, ...more });

test('R5.g: a send back needs a reason: words, or a line that is sent back; else the page asks, each view with its own words', () => {
  const w = world();
  assert.deepStrictEqual(w.asks(SEND_BACK, K, RESULT, '', true), { question: 'A send back needs a reason: type it, or send back a line, then Send back again.' });
  assert.deepStrictEqual(w.asks(SEND_BACK, K, RESULT, '', false), { question: 'Type the reason for the send back, then press Send back again.' });
  assert.strictEqual(w.asks(SEND_BACK, K, RESULT, 'Too big.', true), null);
  assert.strictEqual(w.asks(BLESS, K, RESULT, '', true), null, 'a yes needs none');
  w.say(RESULT, 'OP3', 'bless');
  assert.ok(w.asks(SEND_BACK, K, RESULT, '', true).question, 'a line with a yes is no reason');
  w.say(RESULT, 'M1', 'send-back');
  assert.strictEqual(w.asks(SEND_BACK, K, RESULT, '', true), null);
  assert.ok(w.asks(SEND_BACK, K, {}, '', true).question, 'a card with no text yet');
});

test('R5.y: a decision that names no other option is sent back with the words of the person alone', () => {
  const w = world(), issue = issueOf(CHOSEN, LABEL['wait-output'], PROVISIONAL);
  w.say(issue, 'CH1', 'send-back');
  const why = { question: 'CH1 names no other option: say what you want in its place, then Send back again.' };
  assert.deepStrictEqual([true, false].map((mvp) => w.asks(SEND_BACK, K, issue, '', mvp)), [why, why]);
  w.review.write(w.review.linesOf(K, issue), 'CH1', 'sum');
  assert.strictEqual(w.asks(SEND_BACK, K, issue, '', true), null);
});

test('R5.ad: a line "forward to" with no issue or no fix is refused before anything is read; a send back takes it as words', () => {
  const w = world();
  assert.match(w.asks(BLESS, K, PLAIN, 'forward to nobody', true).refusal, /names no issue or no fix; expected .*; remedy: /);
  assert.strictEqual(w.asks(BLESS, K, PLAIN, 'forward to #9: A fix.', true), null);
  assert.strictEqual(w.asks(SEND_BACK, K, PLAIN, 'forward to nobody', true), null);
});

test('R5.l: an answer goes out as it was given at the tap, or not at all: with more words, another note or line, or a box opened for a word', () => {
  const w = world(), note = (text) => w.review.write(w.review.linesOf(K, RESULT), 'M1', text);
  const no = (label) => ({ refusal: 'Nothing was sent: you went on with your answer while the issue was read. Press ' + label + ' again when it is done.' });
  const empty = w.at(K, '', false);
  assert.strictEqual(w.wentOn(BLESS, empty, w.at(K, '', false)), null, 'nothing more');
  assert.deepStrictEqual(w.wentOn(BLESS, empty, w.at(K, 'Ren', true)), no('Bless'), 'half a word');
  assert.deepStrictEqual(w.wentOn(BLESS, empty, w.at(K, '', true)), no('Bless'), 'the box is open, its first letter is still to come');
  const typed = w.at(K, 'Rename', true);
  assert.deepStrictEqual(w.wentOn(SEND_BACK, typed, w.at(K, 'Rename it', true)), no('Send back'), 'more words');
  assert.deepStrictEqual(w.wentOn(SEND_BACK, typed, w.at(K, 'Rename ', true)), no('Send back'), 'a blank: a word is to come');
  assert.deepStrictEqual(w.wentOn(SEND_BACK, typed, w.at(K, '', true)), no('Send back'), 'taken back');
  assert.strictEqual(w.wentOn(SEND_BACK, typed, w.at(K, 'Rename', false)), null, 'a box that closes adds nothing');
  note('Half');
  const noted = w.at(K, 'Rename', true);
  assert.deepStrictEqual(w.wentOn(BLESS, typed, noted), no('Bless'), 'a note on a line');
  note('Half a note');
  assert.deepStrictEqual(w.wentOn(BLESS, noted, w.at(K, 'Rename', true)), no('Bless'), 'more of it');
  const all = w.at(K, 'Rename', true);
  assert.strictEqual(w.wentOn(BLESS, all, w.at(K, 'Rename', true)), null);
  w.say(RESULT, 'OP3', 'send-back');
  assert.deepStrictEqual(w.wentOn(BLESS, all, w.at(K, 'Rename', true)), no('Bless'), 'a line');
});

test('R5.g: Bless is refused while a line waits, and names the lines; Send back is not', () => {
  const w = world();
  assert.deepStrictEqual(w.entry(BLESS, K, read(RESULT), ''), { waits: ['OP3', 'F6'], refusal: 'Waits for OP3, F6: bless or send back each line first.' });
  assert.deepStrictEqual(w.entry(SEND_BACK, K, read(RESULT), 'No.'), { entry: entryOf(RESULT, { act: 'send-back', text: 'No.', lines: {}, notes: {}, built: ['#8'], tab: 'output' }) });
});

test('R5.g: a yes becomes an entry for the text that was read, with each line, the notes and the words', () => {
  const w = world();
  for (const id of ['OP3', 'F6']) w.say(RESULT, id, 'bless');
  w.review.write(w.review.linesOf(K, RESULT), 'OP3', 'Call it --fix.');
  const { entry } = w.entry(BLESS, K, read(RESULT), 'Good.');
  assert.deepStrictEqual(entry, entryOf(RESULT, { text: 'Good.', lines: { OP3: 'bless', F6: 'bless', M1: 'bless', OP2: 'bless', DV1: 'bless' }, notes: { OP3: 'Call it --fix.' }, tab: 'output' }));
  assert.deepStrictEqual(Object.keys(entry), ['k', 'repo', 'number', 'act', 'text', 'lines', 'notes', 'built', 'tab', 'sha', 'given'], 'as the outbox has always kept it');
  assert.deepStrictEqual(w.asked, [], 'a work item needs no summary, and a yes names nothing that is built on it');
});

test('R5.g: a text of no template needs its summary for a yes, and none to be sent back', () => {
  assert.deepStrictEqual(world({ summary: false }).entry(BLESS, K, read(PLAIN), ''), { noSummary: true, refusal: 'No summary: this design input has no "For the person" section. Send it back.' });
  assert.deepStrictEqual(world({ summary: false }).entry(SEND_BACK, K, read(PLAIN), 'No.'), { entry: entryOf(PLAIN, { act: 'send-back', text: 'No.' }) });
  const w = world();
  assert.deepStrictEqual(w.entry(BLESS, K, read(PLAIN), ''), { entry: entryOf(PLAIN) });
  assert.deepStrictEqual(w.asked, ['input']);
});

test('R5.m: Park and Unpark become an entry with no words', () => {
  const w = world();
  assert.deepStrictEqual([PARK, UNPARK].map((a) => w.mark(a, K, 'acme/Proj', PLAIN)), ['later', 'unpark'].map((act) => ({ k: K, repo: 'acme/Proj', number: 7, act, tab: 'input', sha: sha256('A design.'), given: AT })));
});
