// The decision records of a project (SPEC R4.i): which apply to a design, and what a hand-in says of them.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const R = require('../src/template/records.js');
const C = require('../src/template/checks.js');
const template = require('../src/template/index.js');
const settings = require('../src/settings.js');
const project = require('../src/node/project.js');
const acts = require('../src/acts.js');
const kept = require('../src/template/kept.js');
const sweep = require('../src/node/runner/sweep.js');
const { tmp } = require('./tmp.js');

const FILE = fs.readFileSync(path.join(__dirname, 'fixtures', 'records.md'), 'utf8');
const BODY = require('./told.js')(fs.readFileSync(path.join(__dirname, 'fixtures', 'work-item.md'), 'utf8'));
const all = R.recordsOf(FILE);
// Two records apply to every design here: DEC-U1 says so, and DEC-U7 says nothing.
const names = (front) => R.recordsFor({ element: 'Nothing', kind: 'fix', where: [], ...front }, all).map((x) => x.record.id).filter((id) => !['DEC-U1', 'DEC-U7'].includes(id));

const HEAD = '| ID | Record | Kept or replaced | Why |\n|---|---|---|---|\n';
const withRows = (rows) => BODY.replace('### Open points', `### Records\n\n${HEAD}${rows.map((r) => `| ${r.join(' | ')} |`).join('\n')}\n\n### Open points`);
const given = (t, text = FILE) => { template.useRecords(() => ({ files: ['records.md'], records: R.recordsOf(text) })); t.after(() => template.useRecords(() => null)); };
const card = (state, body = BODY) => ({ number: 7, title: 'LN1.4 A card', state, body, labels: [], marks: {}, repo: 'o/r', kind: 'card', open: true });
const ofRecords = (gaps) => gaps.filter((g) => /record|RC\d/i.test(g));

test('R4.i: a record is a heading of its own, with what it applies to; a replaced one holds no more', () => {
  assert.deepStrictEqual(all.map((r) => [r.id, r.holds]), [['DEC-1a', true], ['DEC-U1', true], ['DEC-U2', false], ['DEC-U3', true], ['DEC-U4', true], ['DEC-U5', true], ['DEC-U6', true], ['DEC-U7', true]]);
  assert.deepStrictEqual(all[1].applies, ['DEC-U9', 'HUB1.4', 'IT1 (the index)', 'every element package'], 'a bullet over two lines');
  assert.match(all[0].text, /^### DEC-1a [\s\S]*One language for every shape\.$/);
});

test('R4.i: one case for each way in which a record names a design, and one that names nothing', () => {
  assert.deepStrictEqual(R.recordsFor({ element: 'Nothing', where: [] }, all).map((x) => [x.record.id, x.words]), [['DEC-U1', 'every element package'], ['DEC-U7', 'it does not say what it applies to']]);
  // 1: the ID, the group, the group with .x; an issue of another number, or a record with that ID, is another thing.
  assert.match(R.recordsFor({ id: 'HUB1.4', where: [] }, all)[0].words, /^HUB1\.4$/);
  for (const [id, want] of [['HUB3.7', ['DEC-U3']], ['HUB30.7', []], ['HUB1.40', []]]) assert.deepStrictEqual(names({ id }), want, id);
  assert.match(R.recordsFor({ id: 'IT1.9', where: [] }, all)[0].words, /^IT1/);
  // 2: a range, of groups or of issues.
  for (const [id, want] of [['PG5.1', ['DEC-U3']], ['PG6.2', ['DEC-U3']], ['PG7.9', ['DEC-U3']], ['PG8.1', []], ['PS2.7', ['DEC-U3']], ['PS2.10', []], ['PS3.7', []]]) assert.deepStrictEqual(names({ id }), want, id);
  // 3: only the letters of the group.
  assert.deepStrictEqual(names({ id: 'LN2.9' }), ['DEC-U3'], 'DEC-LN2.9 and XLN2 are no issue LN2.9');
  // 4: the element, as whole words.
  assert.deepStrictEqual([names({ element: 'process' }), names({ element: 'Process steps' }), names({ element: 'Proc' })], [['DEC-1a'], ['DEC-1a'], []]);
  // 5: every issue of a kind.
  assert.deepStrictEqual(names({ kind: 'page' }), ['DEC-U5']);
  // 6: a path in backticks, against `where` without its repository and its note.
  for (const [where, want] of [[['plan/packages.yaml'], true], [['o/r: tools/cut.py (new)'], true], [['docs/shapes/'], true], [['docs/shapes/two.cue'], false], [['uncut.py'], false], [['plan/'], true]]) assert.deepStrictEqual(names({ where }), want ? ['DEC-U4'] : [], String(where));
});

test('R4.i: the hand-in of a design is refused for each record that applies and is not named, with its ID and the words that matched', (t) => {
  given(t);
  const why = ofRecords(acts.handInGaps(card('design'), BODY, 'wait-input'));
  assert.ok(why.includes('record DEC-U1 applies to this design ("every element package"): name it under ### Records, as kept or replaced'), why.join('\n'));
  const applies = R.recordsFor({ id: acts.idOf(card('design')), ...C.workItem(BODY).front }, all).map((x) => x.record.id);
  assert.strictEqual(why.length, applies.length);
  const good = withRows([['RC1', applies.filter((x) => x !== 'DEC-U1').concat('DEC-U5').join(', '), 'kept', 'The design changes none of them.'], ['RC2', 'DEC-U1', 'replaced', 'One program starts faster.']]);
  assert.deepStrictEqual(acts.handInGaps(card('design'), good, 'wait-input'), [], 'a record that does not apply may be named');
  assert.deepStrictEqual(ofRecords(acts.handInGaps(card('build'), BODY, 'wait-output')), [], 'a build is asked for its replaced records only');
});

test('R4.i: a record that nobody wrote or that no longer holds, a third word, an empty why and two replaced in one row are refused', (t) => {
  given(t);
  const why = (row) => ofRecords(acts.handInGaps(card('design'), withRows([row]), 'wait-input')).filter((g) => /RC1/.test(g)).join('\n');
  assert.match(why(['RC1', 'DEC-U99', 'kept', 'x']), /^RC1 names DEC-U99, and records\.md has no such record; remedy: /);
  assert.match(why(['RC1', 'DEC-U2', 'kept', 'x']), /^RC1 names DEC-U2, which no longer holds \("### DEC-U2 .*replaced by DEC-U1\)"\); remedy: /);
  assert.match(why(['RC1', 'DEC-U1', 'changed', 'x']), /"changed" is not one of kept, replaced/);
  assert.match(why(['RC1', 'DEC-U1', 'kept', '']), /RC1 has no why/);
  assert.match(why(['RC1', 'DEC-U1, DEC-U3', 'replaced', 'x']), /a replaced record has a row of its own/);
  assert.match(why(['RC1', 'the one about CUE', 'kept', 'x']), /RC1 names no record/);
});

test('R4.i: a build that replaces a record and does not change the file of the records is refused, before it writes', async (t) => {
  given(t);
  const body = withRows([['RC1', 'DEC-U1', 'replaced', 'One program starts faster.']]);
  const run = async (text) => {
    const calls = [];
    const plan = acts.steps(card('build', body), 'push', { role: 'agent', body, comments: [] });
    const request = async (method, p) => {
      calls.push(`${method} ${p}`);
      if (p.startsWith('contents/')) { if (text === null) throw Object.assign(new Error('Not Found'), { status: 404 }); return { encoding: 'base64', content: Buffer.from(text).toString('base64').replace(/(.{60})/g, '$1\n') }; }
      if (p.startsWith('branches/')) return { commit: { sha: 'a'.repeat(40) } };
      return p.startsWith('pulls') && method === 'GET' ? [] : {};
    };
    const e = await acts.perform(plan.steps, request, { repo: { owner: 'o', name: 'r' } }).then(() => null, (x) => x);
    return { why: e && e.message, calls };
  };
  const id = acts.idOf(card('build', body));
  const no = await run(FILE);
  assert.match(no.why, /DEC-U1 is replaced by this design, and records\.md on the branch work\/\S+ does not say so.*remedy: /);
  assert.ok(no.calls.every((c) => c.startsWith('GET ')), 'nothing is written');
  assert.ok(no.calls.includes(`GET contents/records.md?ref=${encodeURIComponent(`work/${id}`)}`));
  assert.strictEqual((await run(FILE.replace('One program per module', 'One program per module (replaced by DEC-U8)'))).why, null);
  assert.strictEqual((await run(FILE.replace('is a program of its own.', 'is a program of its own, für ever, until #7.'))).why, null, 'it names the issue');
  assert.match((await run(FILE.replace('is a program of its own.', 'until #70.'))).why, /does not say so/);
  assert.match((await run(null)).why, /DEC-U1 is replaced/);
  assert.match((await run('')).why, /DEC-U1 is replaced/);
});

test('R4.i: with no setting nothing changes: no list in the template, no refusal and no read; a design that waits is never judged by it', (t) => {
  assert.doesNotMatch(template.skeleton('work-item'), /### Records/);
  assert.deepStrictEqual(ofRecords(acts.handInGaps(card('design'), BODY, 'wait-input')), []);
  const body = withRows([['RC1', 'DEC-U1', 'replaced', 'One program starts faster.']]);
  assert.ok(!acts.steps(card('build', body), 'push', { role: 'agent', body, comments: [] }).steps.some((s) => s.path.startsWith('contents/')));
  given(t);
  assert.match(template.skeleton('work-item'), /### Records\n\n\| ID \| Record \| Kept or replaced \| Why \|/);
  assert.deepStrictEqual(template.gaps(BODY, 'wait-input'), [], 'the check that sends a card back does not ask');
});

test('R4.i: a row of the list may go when its record applies no more, and it is no question to the person', () => {
  const was = withRows([['RC1', 'DEC-U1', 'kept', 'As it is.']]);
  assert.deepStrictEqual(kept.gaps(card('design', was), BODY), []);
  assert.strictEqual(kept.record([was]).includes('DEC-U1'), false);
  const { lines, questions } = C.bottomLine(C.workItem(was), 'design');
  assert.deepStrictEqual([lines.filter((l) => l.shape === 'records').map((l) => l.colour), questions.filter((l) => l.shape === 'records')], [['n'], []]);
});

test('R4.i: a design with the list has a red line for each record that it leaves out, and Bless waits for it; one with no list has none', () => {
  const given = { files: ['records.md'], records: all };
  const at = (body) => C.bottomLine(C.workItem(body), 'design', R.missing(card('wait-input', body), body, given)).lines.filter((l) => l.shape === 'records');
  const body = withRows([['RC1', 'DEC-U1', 'replaced', 'One program starts faster.']]);
  assert.deepStrictEqual(at(body).map((l) => [l.id, l.colour]), [['DEC-U7', 'r'], ['RC1', 'y']]);
  assert.deepStrictEqual(C.blockers(at(body), {}), ['DEC-U7']);
  assert.deepStrictEqual(C.blockers(at(body), { 'DEC-U7': 'bless' }), []);
  assert.deepStrictEqual(at(BODY), []);
  assert.deepStrictEqual(R.missing(card('wait-input', body), body, null), []);
});

test('R4.i: the setting names the files; one that cannot be read is refused with its remedy', (t) => {
  const dir = tmp();
  const put = (f, s) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s); };
  put('flow.yaml', 'name: x\n'.replace('name: x', 'merge: "on"'));
  assert.strictEqual(project.records(dir), null);
  put('flow.yaml', 'records: docs/a.md docs/b.md\n');
  put('docs/a.md', FILE);
  assert.throws(() => project.records(dir), /the records docs\/b\.md \(the setting records, flow\.yaml\) cannot be read: .*remedy: /);
  put('docs/b.md', '### DEC-Z1 One more\n\n- **Applies to:** every card.\n');
  const got = project.records(dir);
  assert.deepStrictEqual([got.files, got.records.length, got.records[8].id], [['docs/a.md', 'docs/b.md'], 9, 'DEC-Z1']);
  assert.throws(() => settings.fromFiles({ 'flow.yaml': 'records: docs/a.md ../b.md\n' }), /expected .*inside the project/);

  // `check` as an agent in a run calls it, with no GitHub.
  put('card.md', BODY);
  const flow = require('./built.js');
  const run = (...a) => spawnSync(process.execPath, [flow, 'check', path.join(dir, 'card.md'), '--state', 'wait-input', ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, FLOW_PROJECT: dir } });
  assert.match(run('--was', path.join(dir, 'card.md')).stdout, /record DEC-Z1 applies to this design/);
  assert.doesNotMatch(run().stdout, /record DEC-/, 'a card that waits already');
  const one = run('--was', path.join(dir, 'card.md'), '--records', path.join(dir, 'docs/b.md')).stdout;
  assert.match(one, /record DEC-Z1/);
  assert.doesNotMatch(one, /record DEC-U1/);
});

test('R4.i: a design from the batch gets the text of the records that apply, and a build none', (t) => {
  given(t);
  const text = (phase) => sweep.cardText(card(phase), [], phase, ['Design']);
  assert.match(text('design'), /# The records that apply to this design[\s\S]*\| ID \| Record \| Kept or replaced \| Why \|[\s\S]*### DEC-U1 One program per module/);
  assert.doesNotMatch(text('design'), /### DEC-U6/);
  assert.doesNotMatch(text('build'), /DEC-U1/);
});
