// The one reader of a body's structure (src/body.js), and what stands on it: a bless covers all of what the person
// blesses (SPEC R5.a), the claim of a build commits the whole of it (R4.b), and a Versions row lands in the card's table.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const B = require('../src/body.js');
const sha256 = require('../src/sha256.js');
const acts = require('../src/acts.js');
const bless = require('../src/template/bless.js');
const answers = require('../src/answers.js');
const checks = require('../src/template/checks.js');
const versions = require('../src/template/versions.js');

const BODY = fs.readFileSync(path.join(__dirname, 'fixtures', 'work-item.md'), 'utf8');
// A card whose Design holds a draft of a template: headings and a Versions table in a fence, and the rows after it.
const DRAFT = ['````markdown', '---', 'template: retro', '---', '# <id>', '', '## Overview', '', '## Implementation', '', '```sh', 'run it', '```', '',
  '## Versions', '', '| Version | Date | Event | What changed |', '|---|---|---|---|', '| v9 | <date> | Draft | The draft says one thing. |', '````'].join('\n');
const FENCED = BODY.replace('## Design\n', () => `## Design\n\n${DRAFT}\n`);
const names = (body) => B.chapters(body).map((c) => c.name);
const recordOf = (body) => answers.parse({ body: bless.record({ tab: 'input', act: 'bless', body }) });

test('R5.a: a heading in a code fence, an HTML comment or the front matter is no heading', () => {
  const inside = (open, close) => names(`## A\n${open}\n## no\n${close}\n## B\n`);
  for (const [open, close] of [['```', '```'], ['~~~ md', '~~~'], ['````', '```\n## no\n````'], ['```', '~~~\n## no\n```'], ['  ```js', '````  '],
    ['<!-- a draft', 'to here --\x3e'], ['<pre>', '</pre>'], ['<details>', '</details>\n'], ['<div class="x">text', '']]) {
    assert.deepStrictEqual(inside(open, close), ['A', 'B'], open);
  }
  // After an empty line, Markdown goes on inside a block tag.
  assert.deepStrictEqual(names('## A\n<details>\n\n## B\n\n</details>\n\n## C\u2028\n'), ['A', 'B', 'C']);
  // In a list item or a quote the fence ends with the item, so a heading at the margin is one.
  assert.deepStrictEqual(names('## A\n- ```\n  ## no\n  ```\n## B\n> ```\n> ## no\n## C\n1. x\n\n    ```\n## D\n'), ['A', 'B', 'C', 'D']);
  assert.deepStrictEqual(names('---\n## no: 1\n---\n## A\n```\n## no, the fence is never closed\n'), ['A']);
  assert.deepStrictEqual(names('## A\n<!-- one line --\x3e\n## B ##\n``` a `span` is no fence\n##  C\n#### D\n    ## code\n##no\n'), ['A', 'B', 'C']);
});

test('R5.a: a bless covers a draft in a fence and all that follows it: a change there breaks the bless', () => {
  const part = bless.blessedPart(FENCED, 'input');
  assert.ok(part.includes(DRAFT) && part.includes('| D7 |'), 'the whole Design');
  assert.ok(!part.includes('| M1 |'), 'and no more');
  const rec = recordOf(FENCED);
  assert.ok(bless.standsFor(FENCED, rec));
  assert.ok(!bless.standsFor(FENCED.replace('says one thing', 'says another'), rec), 'a change in the fence');
  assert.ok(!bless.standsFor(FENCED.replace('learn/notes, log/write', 'learn/notes'), rec), 'a change after the fence');
  assert.ok(bless.standsFor(FENCED.replace('Work 41 min', 'Work 42 min'), rec), 'a change of the output');
});

test('R5.a: a bless of the body as it stands stays valid, however its part was cut', () => {
  const rec = { act: 'bless', tab: 'input', body_sha256: sha256(FENCED), part_sha256: sha256('a part cut at the first heading in the fence') };
  assert.ok(bless.standsFor(FENCED, rec));
  assert.ok(!bless.standsFor(FENCED.replace('says one thing', 'says another'), rec));
});

test('R5.a: each chapter the checks read is covered, however its heading is written', () => {
  for (const head of ['##  Design', '## design', '## Design ##']) {
    const body = BODY.replace('## Design', head);
    assert.ok(checks.workItem(body).chapters.Design, head);
    assert.ok(bless.blessedPart(body, 'input').includes('| D7 |'), head);
  }
});

test('R4.b: the first commit of the build is the whole blessed design', () => {
  const card = { number: 7, title: 'ER1.4 x', state: 'input-blessed', labels: [], body: FENCED };
  const comments = [{ body: bless.record({ tab: 'input', act: 'bless', body: FENCED }), author_association: 'OWNER', user: { login: 'p' } }];
  const first = acts.steps(card, 'pull', { role: 'agent', comments }).steps.find((s) => s.save === 'first');
  assert.ok(first.body.message.includes(DRAFT));
  assert.ok(first.body.message.includes('| D7 |'));
});

test('R5.a: the footer is found in time that grows with the body, not with its square', () => {
  const started = Date.now();
  assert.strictEqual(B.withoutFooter('a' + '\n'.repeat(60000) + 'x').length, 60002);
  assert.ok(Date.now() - started < 1000);
});

test('R4.a: a Versions row lands in the table of the card, not in a draft in a fence', () => {
  const after = versions.stamp('', FENCED, { date: '2026-12-21', event: 'Design', model: 'opus', what: 'The design.' });
  assert.ok(after.includes(DRAFT), 'the draft is as it was');
  assert.deepStrictEqual(versions.check('', after), []);
});

test('R4.a: only src/body.js reads the structure of a body by a pattern', () => {
  const src = path.join(__dirname, '..', 'src');
  const files = fs.readdirSync(src, { recursive: true }).filter((f) => f.endsWith('.js') && f !== 'body.js' && !f.startsWith('vendor'));
  const own = files.filter((f) => /\^(##|#[ \\]|---|\\s\*\\\||\\s\*\(?`{3})/.test(fs.readFileSync(path.join(src, f), 'utf8')));
  assert.deepStrictEqual(own, [], 'remedy: use front, lines, chapters or cells of src/body.js');
});

test('R4.d: a table row is one with outer pipes or without, as GitHub reads it', () => {
  const rows = (body) => B.lines(body).filter((l) => l.row).map((l) => l.text);
  assert.deepStrictEqual(rows('A | B\n---|---\nx | y\n| z | w |\nq | r\nno pipe\ns | t\n'), ['A | B', '---|---', 'x | y', '| z | w |', 'q | r']);
  assert.deepStrictEqual(rows('| A | B |\n|---|---|\nx | y\n\nx | y\n'), ['| A | B |', '|---|---|', 'x | y']);
  assert.deepStrictEqual(rows('a | b\ntext\n\nA \\| B\n---|---\n\nA | B\n---\n```\nA | B\n---|---\n```\n'), [], 'no head with its row of dashes');
  const bare = 'Version | Date | Event | Model | What changed\n---|---|---|---|---\nv1 | d | New | m | x\n';
  assert.strictEqual(versions.parse('## Versions\n\n' + bare).rows.length, 1, 'the Versions table too');
});
