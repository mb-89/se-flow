// The act Send back of the page (SPEC R5.g): src/page/act-send-back.js, without a browser.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const SEND_BACK = require('../src/page/act-send-back.js');
const { LABEL, PACKAGE, PARKED, PROVISIONAL } = require('../src/page/labels.js');
const ACTS = require('../src/acts.js');

test('R5.d: Send back: its name, its words, its key', () => {
  assert.deepStrictEqual([SEND_BACK.id, SEND_BACK.name, SEND_BACK.own, SEND_BACK.key, SEND_BACK.entry, SEND_BACK.record], ['send-back', 'Send back', 'Change', 'ArrowLeft', 'send-back', true]);
  assert.deepStrictEqual(SEND_BACK.said, { 'send-back': 'Sent back' });
  assert.deepStrictEqual([{}, { parked: true }, { noSummary: true }].map(SEND_BACK.shows), [true, true, true]);
});

test('R5.g: a design and a result that are sent back wait for a worker, are parked no more, and the record has the reason and what is built on it', () => {
  for (const [tab, state] of [['input', 'wait-input'], ['output', 'wait-output']]) {
    const p = SEND_BACK.plan({ act: 'send-back', tab, text: 'Too big.', lines: { OP1: 'send-back' }, notes: { OP1: 'no' }, built: ['#2'] }, LABEL[state]);
    assert.deepStrictEqual(p, { act: 'send back', opts: { text: 'Too big.', lines: { OP1: 'send-back' }, notes: { OP1: 'no' }, built: ['#2'] }, ov: { remove: [LABEL[state], PARKED], add: [LABEL['sent-back']] } });
    const labels = [PACKAGE, LABEL[state], PARKED];
    const { to, steps } = ACTS.steps(ACTS.cardOf({ number: 1, title: 'T', body: 'Text', state: 'open', labels: labels.map((name) => ({ name })) }), p.act, { role: 'person', ...p.opts });
    assert.strictEqual(LABEL[to], p.ov.add[0]);
    assert.match(steps[0].body.body, /"act":"send-back"[^]*built on it, so look at them too: #2[^]*Too big\./);
  }
});
