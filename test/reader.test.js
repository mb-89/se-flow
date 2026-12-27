// The text for the person (SPEC R4.a, R4.d): how it opens, what stands apart for the builder, and what the check says of it to the agent.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const acts = require('../src/acts.js');
const C = require('../src/template/checks.js');
const kept = require('../src/template/kept.js');
const reader = require('../src/template/reader.js');
const template = require('../src/template/index.js');
const worker = require('../src/template/worker.js');
const settings = require('../src/settings.js');
const { opening, builder } = require('../src/template/work-item.js');
const { issue, body: FULL } = require('./fixtures/acts/github.js');

const cut = FULL.slice(0, FULL.indexOf('\n## Implementation'));
const CHS = '### Choices\n\n| ID | Choice | Instead of | Why |\n|---|---|---|---|\n';
const OPS = '### Open points\n\n| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |\n|---|---|---|---|---|---|---|\n';
const GOOD = opening.map((x) => `**${x}** The log gets a number for each error.`).join('\n\n');
const design = (lists, open = GOOD) => (cut.slice(0, cut.indexOf('### Open points')).replace(/### Choices[^]*$/, '') + lists + '\nBottom line: one table of IDs.\n').replace('## Overview\n', `## Overview\n\n${open}\n`);

test('R4.a: a text that opens for the person has no warning, and one without the opening is told so', () => {
  assert.deepStrictEqual(reader.warnings(design('')), []);
  assert.match(reader.warnings(design('', ''))[0], /^the opening of Overview lacks "\*\*What it is\.\*\*"/);
  assert.match(reader.warnings(design('', `${GOOD}\n\n${'Ten short words stand here so that the count goes up. '.repeat(12)}`))[0], /^the person reads 1\d\d words of it.*one screen of a phone holds 120; remedy: cut it/);
  assert.strictEqual(reader.openOf(`## Overview\n\n<!-- a mark --\x3e\n${GOOD}\n\nOutcome: x\n`, 'Overview'), GOOD, 'a hidden mark is no word of it');
  assert.deepStrictEqual(reader.warnings('# A note\n\nNo work item.\n'), []);
});

test('R4.a: a commit, a path and a long sentence are named in the opening, a question and a choice, and nowhere else', () => {
  const long = `${'word '.repeat(26).trim()}.`;
  const row = (t) => `${CHS}| CH1 | ${t} | The old way | It is quicker. |\n`;
  assert.match(reader.warnings(design('', `${GOOD} It is 8430be4f.`))[0], /^the opening of Overview names a commit \(8430be4f\).*remedy: .*### For the builder$/);
  assert.match(reader.warnings(design(row('Merge 8430be4f')))[0], /^choice CH1 names a commit/);
  for (const p of ['src/log/id.go', '`provisional/answers-24`', '.git/hooks/']) assert.match(reader.warnings(design(row(`Write ${p} anew`)))[0], /^choice CH1 names a path or a branch/, p);
  assert.match(reader.warnings(design(row(long)))[0], /^choice CH1 has 1 sentence\(s\) of more than 25 words/);
  assert.match(reader.warnings(design(`${OPS}| OP1 | Refuse it? | It stands in 652dd11f1. | decision | \`yes\` or \`no\` | yes | |\n`))[0], /^question OP1 names a commit/);
  for (const t of ['Yes and/or no', '1234567 lines', 'a defaced page', 'See https://example.org/a/b.html']) assert.deepStrictEqual(reader.warnings(design(row(t))), [], t);
  assert.deepStrictEqual(reader.warnings(design(`### ${builder}\n\n- Merge 8430be4f into src/log/id.go. ${long}\n`)), []);
});

test('R4.a: a result whose opening only points to the Overview is told so; one that says it itself is not', () => {
  const result = (decide) => `${design('')}\n## Implementation\n\n${GOOD.replace(/(\*\*What you decide\.\*\*).*$/, `$1 ${decide}`)}\n`;
  for (const t of ['Only the yes above.', 'As in the Overview.', 'Only what the opening of the issue says.']) assert.match(reader.warnings(result(t)).join('\n'), /^the opening of Implementation sends the person to another place/, t);
  assert.deepStrictEqual(reader.warnings(result('Your yes puts it in. Nothing else to decide.')), []);
});

test('R4.a: the warnings refuse nothing: the checks of a hand-in do not have them, and the setting voice switches them off', () => {
  const card = { ...acts.cardOf(issue(12, [acts.labelOf('design')], { body: design('') })) };
  const bad = design(`${CHS}| CH1 | Merge 8430be4f | The tip | It is fixed. |\n`);
  assert.ok(reader.warnings(bad).length);
  assert.deepStrictEqual(acts.handInGaps(card, bad, 'wait-input').filter((g) => /commit|person/.test(g)), []);
  assert.strictEqual(settings.resolve(null, 'test').values.voice, 'on');
  assert.throws(() => settings.resolve({ voice: 'loud' }, 'test'), /voice.*remedy/s);
});

test('R4.d: a choice, and a point that the card had, may go to the list for the builder by its ID; a question of a refused hand-in may not, and none goes without a word', () => {
  const was = design(`${CHS}| CH2 | One merge | Several | They rest on each other. |\n\n${OPS}| OP1 | Rename it? | | decision | \`yes\` or \`no\` | yes | |\n`);
  const card = { ...acts.cardOf(issue(12, [acts.labelOf('design')], { body: was })) };
  const now = (list, ops = '| OP1 | Rename it? | | decision | `yes` or `no` | yes | |\n') => kept.gaps(card, design(`### ${builder}\n\n${list}\n\n${OPS}${ops}`));
  assert.deepStrictEqual(now('- CH2: one merge, instead of several: they rest on each other.'), []);
  assert.match(now('- One merge.')[0], /^point CH2 .* is gone: .*### For the builder instead: - CH2: /);
  assert.deepStrictEqual(now('- CH2: one merge.\n- OP1: yes, for nobody sees the name.', ''), []);
  assert.match(now('- CH2: one merge.', '')[0], /^point OP1 .* was on the card and is gone/);
  const refused = design(`${OPS}| OP2 | Drop it? | | decision | nobody knows | drop | |\n`);
  const after = design(`### ${builder}\n\n- CH2: one merge.\n- OP1: yes.\n- OP2: dropped.\n`);
  assert.match(kept.gaps(card, after, { earlier: [refused] })[0], /^point OP2 .* in a hand-in the check refused and is gone(?!.*For the builder)/);
});

test('R4.a, R5.aa: the worker, the format and the second reader have the one text on it', () => {
  assert.ok(worker.includes(reader.TEXT));
  const form = template.skeleton('work-item');
  for (const x of opening) { assert.ok(reader.TEXT.includes(`**${x}**`), x); assert.ok(form.includes(`**${x}** <`), x); }
  const body = design(`### ${builder}\n\n- Merge 8430be4f.\n\n${CHS}| CH1 | A yes in the terminal | A yes in the chat | An agent could give it. |\n`);
  const reads = reader.openingOf(body);
  assert.ok(reads.startsWith(`**${opening[0]}**`) && reads.includes('choice CH1: A yes in the terminal | A yes in the chat'));
  assert.doesNotMatch(reads, /8430be4f|Outcome|O1/);
  assert.strictEqual(C.workItem(body).chapters.Design.points.length, 1);
});

test('R5.d: the shares of the bar never go below nothing, however they round', () => {
  const line = (id, met) => `| ${id} | Q | ${met} | | x |`;
  for (const [yes, partly] of [[1, 7], [3, 5], [7, 1], [1, 199]]) {
    const rows = [...Array(yes).fill('yes'), ...Array(partly).fill('partly')].map((m, i) => line(`O${i + 1}`, m)).join('\n');
    const { shares } = C.bottomLine(C.workItem(`---\ntemplate: work-item\n---\n# A\n\n## Overview\n\n| ID | Question | Met | ! | Evidence |\n|---|---|---|---|---|\n${rows}\n`), 'design');
    assert.ok(shares.r >= 0 && shares.g + shares.y + shares.r === 100, JSON.stringify(shares));
  }
});
