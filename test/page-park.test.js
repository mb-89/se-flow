// The acts Park and Unpark of the page (SPEC R5.m): src/page/act-park.js, without a browser.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { PARK, UNPARK } = require('../src/page/act-park.js');
const { LABEL, PACKAGE, PARKED } = require('../src/page/labels.js');
const ACTS = require('../src/acts.js');

test('R5.d: Park and Unpark: their names, and which of the two shows', () => {
  assert.deepStrictEqual([PARK, UNPARK].map((a) => [a.id, a.name, a.entry, a.key, a.record]), [['park', 'Park', 'later', undefined, false], ['unpark', 'Unpark', 'unpark', undefined, false]]);
  assert.deepStrictEqual([PARK, UNPARK].map((a) => [a.shows({ parked: true }), a.shows({ parked: false })]), [[false, true], [true, false]]);
});

test('R5.m: Park and Unpark write the label alone and no comment, and the issue waits on', () => {
  const run = (a, labels) => {
    const p = a.plan({ act: a.entry, tab: 'input' }, LABEL['wait-input']);
    const { steps } = ACTS.steps(ACTS.cardOf({ number: 1, title: 'T', body: 'Text', state: 'open', labels: labels.map((name) => ({ name })) }), p.act, { role: 'person', ...p.opts });
    return { ov: p.ov, steps: steps.map((s) => [s.method, s.path, s.body && s.body.labels]) };
  };
  const waits = [PACKAGE, LABEL['wait-input']];
  assert.deepStrictEqual(run(PARK, waits), { ov: { remove: [], add: [PARKED] }, steps: [['POST', 'issues/1/labels', [PARKED]]] });
  assert.deepStrictEqual(run(UNPARK, waits.concat(PARKED)), { ov: { remove: [PARKED], add: [] }, steps: [['DELETE', `issues/1/labels/${encodeURIComponent(PARKED)}`, undefined]] });
});
