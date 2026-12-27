// The act Bless of the page (SPEC R5.g, R5.m, R5.y): src/page/act-bless.js, without a browser.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const BLESS = require('../src/page/act-bless.js');
const { LABEL, PACKAGE, PARKED, PROVISIONAL } = require('../src/page/labels.js');
const ACTS = require('../src/acts.js');

// The labels of a card once GitHub has done the steps of the write, and once the page has moved it.
const written = (labels, steps) => steps.reduce((l, s) => (s.path.endsWith('/labels') ? l.concat(s.body.labels) : s.method === 'DELETE' ? l.filter((x) => !s.path.endsWith(`/labels/${encodeURIComponent(x)}`)) : l), labels).sort();
const moved = (labels, { remove, add }) => labels.filter((l) => !remove.includes(l)).concat(add).sort();
const says = (tab, state, ...more) => {
  const labels = [PACKAGE, LABEL[state], ...more];
  const p = BLESS.plan({ act: BLESS.entry, tab, text: 'Shorter.', lines: undefined, notes: undefined, built: [] }, LABEL[state]);
  const { steps } = ACTS.steps(ACTS.cardOf({ number: 1, title: 'T', body: 'Text', state: 'open', labels: labels.map((name) => ({ name })) }), p.act, { role: 'person', ...p.opts });
  return { page: moved(labels, p.ov), github: written(labels, steps), comment: steps[0].body.body };
};

test('R5.d: Bless: its name, its words, its key', () => {
  assert.deepStrictEqual([BLESS.id, BLESS.name, BLESS.own, BLESS.key, BLESS.entry, BLESS.record], ['bless', 'Bless', 'Keep', 'ArrowRight', 'bless', true]);
  assert.deepStrictEqual(BLESS.said, { bless: 'Blessed', 'bless-with-changes': 'Blessed with changes' });
  assert.deepStrictEqual([{}, { parked: true }, { noSummary: true }].map(BLESS.shows), [true, true, false], 'a text with no summary has nothing to bless');
});

test('R5.g, R5.m: Bless waits for the text of the issue, then for its lines, and says which', () => {
  const asked = [];
  const review = (ids) => ({ waits: (k, issue) => { asked.push([k, issue.body]); return ids; }, waitText: (k, issue, x) => 'Waits for ' + x.join(', ') });
  const issue = { body: 'Text' };
  assert.strictEqual(BLESS.waits(review(['OP1']), 'r#1', null, true), 'Its text is not here yet: bless it once you see it.');
  assert.strictEqual(BLESS.waits(review(['OP1']), 'r#1', issue, true), BLESS.UNSEEN, 'the text comes first');
  assert.strictEqual(BLESS.waits(review(['OP1', 'D4']), 'r#1', issue, false), 'Waits for OP1, D4');
  assert.strictEqual(BLESS.waits(review([]), 'r#1', issue, false), '');
  assert.strictEqual(BLESS.waits(review(['OP1']), 'r#1', null, false), '', 'a folded row shows no text, by design');
  assert.deepStrictEqual(asked, Array(3).fill(['r#1', 'Text']));
});

test('R5.g: a blessed design goes to its build, a blessed result is done, and the page moves the card as GitHub will', () => {
  const design = says('input', 'wait-input', PARKED);
  assert.deepStrictEqual(design.page, [LABEL['input-blessed'], PACKAGE].sort());
  assert.deepStrictEqual(design.github, design.page);
  assert.match(design.comment, /"tab":"input","act":"bless-with-changes"[^]*Shorter\./);
  const result = says('output', 'wait-output', PARKED, PROVISIONAL);
  assert.deepStrictEqual(result.page, [LABEL.done, PACKAGE].sort(), 'and it is provisional no more');
  assert.deepStrictEqual(result.github, result.page);
});
