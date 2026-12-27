// The checks as the page asks them (SPEC R3.h, R5.a): by the label of a state, where the commands ask by its ID.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/template/checks.js');
const { LABEL, OLD_NAMES } = require('../src/page/labels.js');
const P = require('../src/page/page-checks.js');

const said = (tab, act) => ({ body: `<!-- se:answer ${JSON.stringify({ v: 1, tab, act })} --` + '>\n**Said**', author_association: 'OWNER', user: { login: 'person' } });

test('R5.a: an answer fits the label of its state, and no other one', () => {
  assert.strictEqual(P.judge([said('input', 'bless')], LABEL['input-blessed']).ok, true);
  assert.strictEqual(P.judge([said('output', 'bless')], LABEL.done).ok, true);
  const wrong = P.judge([said('output', 'bless')], LABEL['input-blessed']);
  assert.strictEqual(wrong.ok, false);
  assert.match(wrong.why, /does not fit the newest answer/);
  assert.strictEqual(P.judge([said('input', 'bless')], LABEL['sent-back']).ok, false, 'a yes sends nothing back');
  assert.match(P.judge([], LABEL['input-blessed']).why, /no answer comment/);
});

test('R5.a: an older name of a label is judged as its state', () => {
  const [old, now] = Object.entries(OLD_NAMES)[0];
  assert.deepStrictEqual([old, now].map((l) => P.judge([said('output', 'bless')], l).ok), [true, true]);
  assert.strictEqual(P.judge([said('input', 'bless')], old).ok, false);
  assert.deepStrictEqual(P.canon([old, now, 'bug']), [now, 'bug'], 'one label, once');
});

test('R3.h: the page asks the checks of the commands, and knows each state by its label', () => {
  for (const name of ['problems', 'workItem', 'estimateOf']) assert.strictEqual(P[name], C[name], name);
  assert.deepStrictEqual(P.STATES, C.STATE_IDS.filter((id) => LABEL[id]).map((id) => LABEL[id]));
  assert.deepStrictEqual(P.ANSWERED[LABEL['sent-back']], C.ANSWERED['sent-back']);
});
