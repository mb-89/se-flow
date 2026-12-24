// A check never pays for leaving something out (SPEC R4.d, R5.j): a question to the person passes, a choice is a row,
// and a hand-in keeps the points of the one the check refused. The checks are the real ones; GitHub is recorded.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { tmp } = require('./tmp.js');

const acts = require('../src/acts.js');
const act = require('../src/node/act.js');
const C = require('../src/template/checks.js');
const kept = require('../src/template/kept.js');
const engine = require('../src/node/runner/batch.js');
const sweeper = require('../src/node/runner/sweep.js');
const { make } = require('../src/node/runner/deps.js');
const settings = require('../src/node/runner/settings.js').load({});
const { fake, issue, body: FULL } = require('./fixtures/acts/github.js');

const L = acts.labelOf;
const OPS = '### Open points\n\n| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |\n|---|---|---|---|---|---|---|\n';
const CHS = '### Choices\n\n| ID | Choice | Instead of | Why |\n|---|---|---|---|\n';
const ASK = '| OP1 | Rename the check? | | decision | Rename it now or keep the old name: each caller sees it. | Rename it now. Yes: each caller gets the new name. No: the old one stays. | |\n';
const ASK2 = '| OP2 | Where do old logs go? | | decision | Delete them or keep them for a week. | Keep them. | |\n';
const NO_OPTIONS = '| OP1 | Rename the check? | It is a contract. | decision | PS3.1 left this decision to the person. | Rename it. | |\n';

// The sample card up to its Design, with `lists` in place of its open points; `top` is the card before the Design.
const cut = FULL.slice(0, FULL.indexOf('\n## Implementation'));
const design = (lists) => cut.slice(0, cut.indexOf('### Open points')) + lists + '\nBottom line: one table of IDs.\n';
const top = FULL.slice(0, FULL.indexOf('## Design'));
const V = '\n## Versions\n\n| Version | Date | Event | Model | What changed |\n|---|---|---|---|---|\n| v1 | 2026-12-21 | Design | opus | Design |\n';
const problems = (body, st = 'wait-input') => C.problems({ open: true, state: st, labels: [], body }, null);
const owner = (body) => ({ body, author_association: 'OWNER', user: { login: 'me' } });

test('R4.d: a question with its options passes, wherever its row names them; one with no options is refused and kept', () => {
  assert.deepStrictEqual(problems(design(OPS + ASK)), []);
  for (const [point, why, proposal] of [['Rename it or not?', '', 'Rename it.'], ['The name', 'Between `auto` and an opt-in.', 'auto'], ['The name', 'The person asked.', 'Keep it instead of a rename.']]) {
    assert.deepStrictEqual(problems(design(`${OPS}| OP1 | ${point} | | decision | ${why} | ${proposal} | |\n`)), []);
  }
  const p = problems(design(OPS + NO_OPTIONS));
  assert.strictEqual(p.length, 1, p.join('\n'));
  assert.match(p[0], /OP1.*keep the question, and name the options/);
  assert.doesNotMatch(p[0], /you make/, 'the refusal does not offer to decide it alone');
  const trivial = problems(design(OPS + ASK).replace('implementation_trivial: false', 'implementation_trivial: true').replace('| no | ! | OP1 is open. |', '| yes | | Nothing. |'));
  assert.match(trivial.join('\n'), /open points.*remedy: write false, and keep the rows/);
});

test('R4.d: a choice in place of a question is a row: what was chosen, the other option, and why', () => {
  assert.deepStrictEqual(problems(design(CHS + '| CH1 | Keep the old name. | Rename it now. | No caller asks for it. |\n')), []);
  const p = problems(design(CHS + '| CH1 | Keep the old name. | | |\n'));
  assert.ok(p.some((x) => /choice CH1 names no other option/.test(x)) && p.some((x) => /choice CH1 has no why/.test(x)), p.join('\n'));
});

test('R5.j: a gap of the blessed design that the worker closed alone stands above the other yellow lines, and the texts of the workers and of the second look ask for it', () => {
  const body = FULL.replace(/(\n## Implementation[\s\S]*?)\nBottom line:/, `$1\n${CHS}| CH1 | Keep the name. Criticality: high. | Rename it. | Cheap. |\n| CH2 | Chosen by me: the range is 0 to 100. | 0 to 10. | The Design gives none. |\n\nBottom line:`);
  const yellow = C.bottomLine(C.workItem(body), 'implementation').lines.filter((l) => l.colour === 'y').map((l) => l.id);
  assert.deepStrictEqual([yellow[0], yellow.includes('CH1')], ['CH2', true], yellow.join());
  const guide = require('../src/template/worker.js');
  assert.match(guide, /Leave the builder nothing to make up\./);
  assert.match(guide, /begins with `Chosen by me:` and says what else it could be/);
});

test('R5.j: the Bottom line puts the questions to the person first and shows each choice; Bless does not wait for a choice', () => {
  const b = C.bottomLine(C.workItem(design(CHS + '| CH1 | Keep it. | Rename it. | Cheap. |\n\n' + OPS + ASK)), 'design');
  assert.deepStrictEqual(b.lines.map((l) => l.id + ':' + l.colour), ['OP1:r', 'D4:r', 'CH1:y']);
  assert.deepStrictEqual([b.questions.map((q) => q.id), b.choices.map((c) => c.id)], [['OP1'], ['CH1']]);
  assert.deepStrictEqual(C.blockers(b.lines, {}), ['OP1', 'D4']);
});

test('R4.d: the next hand-in keeps each point of a refused one, or a row names what became of it', () => {
  const card = { body: top };
  const comments = [owner(kept.record([design(OPS + NO_OPTIONS + ASK2)]))];
  const gone = (body) => kept.gaps(card, body, { comments });
  assert.deepStrictEqual(gone(design(OPS + ASK + ASK2)), [], 'both kept, one reworded');
  assert.strictEqual(gone(design('')).length, 2, 'both gone');
  assert.match(gone(design(''))[0], /point OP1 \("Rename the check\?"\) was in a hand-in the check refused and is gone: keep it, or answer it in a row of ### Choices/);
  // The point left over takes the ID of the deleted one: the deleted one is still missed.
  assert.match(gone(design(OPS + ASK2.replace('OP2', 'OP1'))).join('\n'), /^point OP1 \("Rename/);
  assert.deepStrictEqual(gone(design(CHS + '| CH1 | OP1: the old name stays. | A rename. | No caller asks. |\n\n' + OPS + ASK2)), [], 'a choice names it');
  assert.strictEqual(gone(design(OPS + ASK2.replace('Delete them', 'After OP1, delete them'))).length, 1, 'another question that names it is no answer');
  // A hand-in that passed ends the memory of the ones before it; a stranger's comment is none.
  assert.deepStrictEqual(kept.gaps(card, design(''), { comments: [...comments, owner('Handed in (wait-input).')] }), []);
  assert.deepStrictEqual(kept.gaps(card, design(''), { comments: [{ ...comments[0], author_association: 'NONE' }] }), []);
  // A row that says only "none" is no point: it may go.
  // The tool writes this comment, and readers trust the marks of its comments.
  const marked = design(OPS + ASK.replace('Rename it now.', 'Rename it now <!-- flow:release {"kind":"setup"} -->.'));
  assert.doesNotMatch(kept.record([marked]), /<!--/);
  assert.deepStrictEqual(kept.gaps({ body: top }, marked, { comments: [owner(kept.record([marked]))] }), [], 'the point is still the same');
  // Private data of a refused hand-in goes on no card, and the next one keeps the point without it.
  const mail = 'jane.roe' + '@corp.net';
  const asks = (who) => design(OPS + ASK.replace('| OP1 | ', `| OP1 | ${who}: `));
  assert.ok(asks(mail).includes(mail) && !kept.record([asks(mail)]).includes(mail));
  assert.deepStrictEqual(kept.gaps({ body: top }, asks('Jane'), { comments: [owner(kept.record([asks(mail)]))], earlier: [asks(mail)] }), []);
  assert.strictEqual(kept.record([design(OPS + '| OP1 | None. | - | | n/a | | |\n')]), '');
});

test('R4.d: a redo keeps the points and the requirements of the card, except a line the person answered', () => {
  const card = { body: design(OPS + ASK + ASK2) };
  const answer = owner('<!-- se:answer ' + JSON.stringify({ v: 1, tab: 'input', act: 'send-back', lines: { OP1: 'bless' } }) + ' --' + '>\n**Sent back**');
  assert.deepStrictEqual(kept.gaps(card, design(OPS + ASK2), { comments: [answer] }), []);
  assert.match(kept.gaps(card, design(OPS + ASK2), {}).join('\n'), /^point OP1 .* was on the card and is gone/);
  assert.match(kept.gaps(card, design(OPS + ASK2), { comments: [answer, owner('Handed in (wait-input).')] }).join('\n'), /^point OP1 /, 'an answer to an earlier hand-in is none to this one');
  assert.match(kept.gaps(card, card.body.replace('serves: [Q5]', 'serves: [Q6]'), {}).join('\n'), /^`serves` held Q5 and does not any more/);
});

test('R4.d: the ID alone keeps no point: another text under it, or a question that asks no more, is refused', () => {
  const card = { body: design(OPS + ASK) };
  const gaps = (rows) => kept.gaps(card, design(rows), {});
  assert.deepStrictEqual(gaps(OPS + ASK.replace('Rename the check?', 'Rename the check now, or keep the name?')), [], 'the text goes on');
  assert.match(gaps(OPS + '| OP1 | Name the flag `--fix` or `--repair`? | | decision | One or the other. | `--fix` | |\n').join('\n'), /^point OP1 \("Rename the check\?"\) was on the card and says something else now: keep it, or answer it/);
  assert.match(gaps(OPS + ASK.replace('| | decision |', '| It is a contract. | mechanism |')).join('\n'), /^point OP1 .* and asks the person no more: /);
  assert.deepStrictEqual(gaps(CHS + '| CH1 | OP1: the old name stays. | A rename. | No caller asks. |\n\n' + OPS + ASK.replace('Rename the check?', 'Name the flag?')), [], 'a choice says what became of it');
  // The same for the points of a refused hand-in.
  assert.strictEqual(kept.gaps({ body: top }, design(OPS + ASK2.replace('OP2', 'OP1')), { earlier: [design(OPS + ASK)] }).length, 1);
});

test('R4.d: a hand-in fills no disposition: an issue there would hide the question', () => {
  const taken = ASK.replace('| |\n', '| #7 |\n');
  assert.match(kept.gaps({ number: 7, body: top }, design(OPS + taken), {}).join('\n'), /^open point OP1: disposition "#7" is not the worker's to write: the integrator or the person fills it; remedy: leave it empty/);
  assert.match(kept.gaps({ body: design(OPS + ASK) }, design(OPS + taken), {}).join('\n'), /disposition "#7"/);
  assert.deepStrictEqual(kept.gaps({ body: design(OPS + taken) }, design(OPS + taken), {}), [], 'one that the card has stays');
});

test('R4.d: a question the reader cannot see is refused, however it is written; a table without outer pipes is read', () => {
  const rows = (OPS + ASK).split('\n\n')[1].trimEnd();
  const bare = rows.split('\n').map((l) => l.replace(/^\|\s?/, '').replace(/\s?\|$/, '')).join('\n');
  const under = (t) => design('### Open points\n\n' + t + '\n');
  const seen = (b) => C.bottomLine(C.workItem(b), 'design').questions.map((q) => q.id + ' ' + q.text);
  assert.deepStrictEqual(seen(under(bare)), ['OP1 Rename the check?']);
  assert.deepStrictEqual(kept.gaps({ body: top }, under(bare), {}), []);
  // A row without its first pipe goes on in the table over it.
  assert.deepStrictEqual(seen(under(rows + '\n' + ASK2.slice(2).trimEnd())).length, 2);
  for (const [name, t] of Object.entries({ list: '- OP1: Rename it, or keep it?', quote: rows.replace(/^/gm, '> '), fence: '```\n' + rows + '\n```', details: '<details>\n<summary>One question</summary>\n' + rows + '\n</details>', text: 'None of them fits: rename it?' })) {
    assert.match(kept.gaps({ body: top }, under(t), {}).join('\n'), /^text under ### Open points in Design is no row of its table, so the person does not see it as a point: ".*; remedy: write each point as a row/, name);
    assert.deepStrictEqual(kept.gaps({ body: under(t) }, under(t), {}), [], name + ': what the card had is not this hand-in\'s');
  }
  for (const t of ['None.', '- **None**: the design names no question.', '<details>\n\n' + rows + '\n\n</details>']) assert.deepStrictEqual(kept.gaps({ body: top }, under(t), {}), [], t);
});

test('R4.d: a refused push leaves its points on the card, once, and the push after it cannot drop them', async () => {
  const comments = [];
  const gh = fake({ 'GET issues/7': issue(7, [L('design')], { body: top }), 'GET issues/7/comments?per_page=100&page=1': () => comments, 'POST issues/7/comments': (b) => { comments.push(owner(b.body)); return {}; } });
  const push = (body, more) => act.run(7, 'push', { role: 'agent', body: body + V, ...more }, { request: gh.request, repo: gh.repo });
  await assert.rejects(push(design(OPS + NO_OPTIONS), { dry: true }), /name the options/);
  assert.deepStrictEqual(gh.writes(), [], 'a dry run writes nothing');
  await assert.rejects(push(design(OPS + NO_OPTIONS)), /name the options/);
  await assert.rejects(push(design(OPS + NO_OPTIONS)), /name the options/);
  assert.strictEqual(comments.length, 1);
  assert.match(comments[0].body, /^The check refused a hand-in with the points below[^\n]*\n\n## Design\n\n### Open points\n\n\| ID \| Point \|/);
  await assert.rejects(push(design('')), /point OP1 .* is gone/);
  assert.strictEqual(comments.length, 1);
  assert.strictEqual((await push(design(OPS + ASK))).to, 'wait-input');
  // A push refused only for its Versions row leaves its points too.
  comments.length = 0;
  await assert.rejects(act.run(7, 'push', { role: 'agent', body: design(OPS + ASK) }, { request: gh.request, repo: gh.repo }), /no "## Versions" table/);
  assert.match(comments[0].body, /\| OP1 \|/);
});

test('R4.d: the sweep asks for a point a later round dropped, and the card it puts back keeps the points of every round', async () => {
  const card = acts.cardOf(issue(7, [L('ready')], { body: top }));
  const answers = [design(OPS + NO_OPTIONS), design(''), design('')].map((b) => `<card>\n${b}\n</card>\n<report>Done.</report>`);
  const asked = [];
  const released = [];
  const out = tmp();
  const door = { name: 'batch', submit: async (rs) => { asked.push(rs[0]); return { ids: rs.map((r) => r.id) }; }, wait: async () => true };
  door.results = async (b) => b.ids.map((id) => ({ id: engine.customId(id, asked.length), text: answers[asked.length - 1], cost: 0 }));
  const real = engine.standardDoor;
  engine.standardDoor = () => door;
  try {
    const deps = Object.assign(make({ request: async () => [] }), {
      readCards: async () => [card], pull: async () => ({ entries: [{ card, phase: 'design', chapters: ['Design'] }] }), watchdog: async () => [],
      claim: async () => {}, release: async (repo, n, o) => { released.push(o.note); },
    });
    const o = { repo: 'o/r', deps, settings, out, door: 'standard', clientImpl: {}, gh: null };
    const r = await sweeper.sweep({ ...o, numbers: [7] });
    assert.deepStrictEqual(r.rows.map((x) => x.result), ['not done']);
    // The run died in round 2, and the batch it left gives no answer: the points of round 1 are in the state only.
    const id = engine.itemId('c7', card.body);
    engine.saveState(path.join(out, 'batch.json'), { cards: { 7: { phase: 'design', chapters: ['Design'] } }, batches: [{ door: 'batch', round: 2, id: 'b2', items: { [id]: { tail: [{ role: 'assistant', content: answers[0] }, { role: 'user', content: 'Fix it.' }], cost: 0, rounds: 1 } } }] });
    door.results = async () => [{ id: engine.customId(id, 2), text: '', cost: 0, error: 'invalid: no' }];
    assert.deepStrictEqual((await sweeper.sweep({ ...o, resume: true })).rows.map((x) => x.result), ['not done']);
  } finally { engine.standardDoor = real; }
  assert.match(asked[0].system, /A question that is the person's is a good hand-in[\s\S]*\| D7 \| Does the module/, 'the batch gets the worker\'s text and the template');
  assert.match(asked[1].messages.at(-1).content, /OP1.*name the options/);
  assert.match(asked[2].messages.at(-1).content, /point OP1 .* is gone/);
  // The last answer has no point; the record holds the one of the first round, in the resumed sweep too.
  assert.strictEqual(released.length, 2);
  for (const note of released) assert.strictEqual(kept.gaps(card, design(''), { comments: [owner(note)] }).length, 1, note);
});

test('R5.j: pull --as person names the questions first, then the choices', async () => {
  const pull = require('../src/commands/pull.js');
  const file = path.join(tmp(), 'cards.json');
  const recorded = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'se-shaped.json'), 'utf8'));
  // A card that waits for the person asks a question and names a choice.
  for (const a of Object.values(recorded.responses)) for (const i of Array.isArray(a) ? a : []) if (i.number === 206) i.body = design(CHS + '| CH1 | Keep it. | Rename it. | Cheap. |\n\n' + OPS + ASK + ASK2.replace('| |\n', '| #9 |\n') + '\n- And who tells the callers?\n');
  fs.writeFileSync(file, JSON.stringify(recorded));
  const said = [];
  const log = console.log;
  console.log = (t) => said.push(t);
  try {
    await pull.run(['--as', 'person', '--fixture', file, '--all']);
    await pull.run(['--as', 'person', '--fixture', file, '--all', '--json']);
  } finally { console.log = log; }
  assert.match(said[0], /\(#206\): [^\n]*\n +OP1 asks: Rename the check\? Options: Rename it now or keep the old name[^\n]*Proposal: Rename it now\. Yes: [^\n]*\n +CH1 was chosen: Keep it\. Instead of: Rename it\. Why: Cheap\.\n +OP2 is with #9: Where do old logs go\?\n +Outside the table of Open points: - And who tells the callers\?/);
  const next = JSON.parse(said[1]).order.find((x) => x.card.number === 206);
  assert.deepStrictEqual([next.questions.map((q) => q.id), next.choices.map((c) => c.instead)], [['OP1'], ['Rename it.']]);
  assert.strictEqual(next.also.length, 2);
});

test('R4.d: check --was names what the hand-in dropped, so a worker without GitHub sees it before the push', async () => {
  const dir = tmp();
  const file = (name, text) => { fs.writeFileSync(path.join(dir, name), text); return path.join(dir, name); };
  const args = ['--state', 'wait-input', '--was', file('was.md', top), '--comments', file('comments.json', JSON.stringify([owner(kept.record([design(OPS + ASK)]))]))];
  const said = [];
  const log = console.log;
  console.log = (t) => said.push(t);
  try {
    const check = require('../src/commands/check.js');
    assert.strictEqual(await check.run([file('kept.md', design(OPS + ASK)), ...args]), 0, said.join('\n'));
    assert.strictEqual(await check.run([file('gone.md', design('')), ...args]), 1);
  } finally { console.log = log; }
  assert.match(said.join('\n'), /^point OP1 .* is gone/);
});

test('R4.d, R5.ad: a hand-in that drops a forwarded fix, or a design that does not answer an inherited one, is refused', () => {
  const inherits = (list) => (b) => b.replace(/^---\n/, `---\ninherited: ${list}\n`);
  const both = inherits('["#31: a search field", "#31: a wider column", "OP3 of the old plan"]');
  const card = { ...acts.cardOf(issue(12, [L('design')], { body: both(top) })) };
  const at = (lists, front = both) => kept.gaps(card, front(design(lists)));
  const row = (n, t) => `| CH${n} | ${t} | Leave it. | The person asked. |\n`;
  // Carried along is no answer.
  assert.match(at('').join('\n'), /answers 0 of the 2 fix\(es\) that #31 forwarded.*names #31/);
  assert.match(at(CHS + row(1, '#31: the list gets the field.')).join('\n'), /answers 1 of the 2/);
  assert.deepStrictEqual(at(CHS + row(1, '#31: the list gets the field.') + row(2, '#31: the column is wider.')), []);
  // Taken out needs a word of its own.
  const gone = at(CHS + row(1, 'x'), inherits('[]'));
  assert.strictEqual(gone.filter((g) => /`inherited` held/.test(g)).length, 3, gone.join('\n'));
  // The open point of a design that a worker holds at that moment.
  const held = acts.cardOf(issue(12, [L('design')], { body: design(OPS + '| OP1 | a search field | Found at the bless of #31. | design | #31 is done; the fix belongs to this design. | Take the fix into this design. | |\n') }));
  assert.match(kept.gaps(held, design('')).join('\n'), /point OP1 \("a search field"\) was on the card and is gone/);
});

test('R4.j, R4.d: an open point may be said in other words where its problem and why the agent did not decide it stay; it stays a question', () => {
  const row = (q, problem = 'It is a contract.', needs = 'decision') => design(`${OPS}| OP1 | ${q} | ${problem} | ${needs} | Rename it now or keep it. | Rename it. | |\n`);
  const before = { state: 'design', body: row('Change the check in `nodes.go`?') };
  const of = (body) => kept.gaps(before, body);
  assert.deepStrictEqual(of(row('Does the check get a new name?')), []);
  assert.match(of(row('Does the check get a new name?', 'Something else.')).join(), /point OP1 .* says something else now/);
  assert.match(of(row('Does the check get a new name?', 'It is a contract.', 'design')).join(), /point OP1/);
});
