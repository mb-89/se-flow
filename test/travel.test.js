// How a change travels to the open issues (SPEC R5.ae, SE's F57.i and its test IT18). The checks are the real ones; GitHub is recorded.
'use strict';
const test = require('node:test');
const assert = require('node:assert');

const travel = require('../src/travel.js');
const { changed } = require('../src/commands/changed.js');
const act = require('../src/node/act.js');
const acts = require('../src/acts.js');
const answers = require('../src/answers.js');
const bless = require('../src/template/bless.js');
const B = require('../src/body.js');
const C = require('../src/template/checks.js');
const kept = require('../src/template/kept.js');
const template = require('../src/template/index.js');
const versions = require('../src/template/versions.js');
const { fake, issue, body: FULL, handedIn } = require('./fixtures/acts/github.js');

const L = acts.labelOf;
const LONG = FULL.replace(/^implementation_trivial: true$/m, 'implementation_trivial: false').replace(/^serves: .*$/m, 'serves: [F12.b, Q9]');
const DESIGN = LONG.slice(0, LONG.indexOf('\n## Implementation'));
const OVERVIEW = LONG.slice(0, LONG.indexOf('\n## Design'));
const WHAT = 'the list has at most 10 rows';
const owner = (body) => ({ body, author_association: 'OWNER', user: { login: 'me' }, created_at: '2026-12-21T09:00:00Z' });

// The open issues of a repository, each with its state, its text and its comments. What is written stands there for the next call.
function world(cards, more = {}) {
  const store = {}, notes = {}, said = { ...more };
  for (const [n, c] of Object.entries(cards)) {
    store[n] = issue(Number(n), [L(c.state)], { body: c.body || DESIGN });
    notes[n] = (c.comments || []).map(owner);
    said[`GET issues/${n}`] = () => store[n];
    said[`PATCH issues/${n}`] = (b) => Object.assign(store[n], b);
    said[`GET issues/${n}/comments?per_page=100&page=1`] = () => notes[n];
    said[`POST issues/${n}/comments`] = (b) => { notes[n].push(owner(b.body)); return {}; };
    said[`POST issues/${n}/labels`] = (b) => { store[n].labels.push(...b.labels.map((name) => ({ name }))); return {}; };
    said[`GET issues/${n}/dependencies/blocking?per_page=100&page=1`] = c.blocking || [];
    for (const s of ['wait-input', 'input-blessed', 'wait-output', 'design', 'build', 'sent-back', 'backlog']) {
      said[`DELETE issues/${n}/labels/${encodeURIComponent(L(s))}`] = () => { store[n].labels = store[n].labels.filter((l) => l.name !== L(s)); return {}; };
    }
  }
  said['GET issues?state=open&labels=se%3Apackage&per_page=100&page=1'] = () => Object.values(store);
  const f = fake(said);
  const state = (n) => acts.cardOf(store[n]).state;
  return { ...f, store, notes, state, tell: (o) => changed(f.request, { ids: ['F12'], by: 'session:s1', ...o }) };
}
const points = (body, chapter = 'Design') => C.workItem(body).chapters[chapter].points.filter((p) => p.shape === 'open points');
// The ID and the text of the point in a note.
const noteOf = (c) => (/^\| (OP\d+) \| (Align with .*?) \|/m.exec(c.body) || []).slice(1);
const answer = (body, tab = 'input') => bless.record({ tab, act: 'bless', body });

test('R5.ae: an issue rests on an ID that its front matter, its Overview or its Design names; an ID of its own rows is none', () => {
  const card = (body) => ({ body });
  const uses = (body, ...ids) => travel.uses(card(body), ids);
  assert.deepStrictEqual(uses(DESIGN, 'F12', 'F12.b', 'F12.c', 'F1', 'Q9', 'Q90'), ['F12', 'F12.b', 'Q9']);
  assert.deepStrictEqual(uses(DESIGN, 'O1', 'D1'), [], 'the first cell of a row is the row itself');
  assert.deepStrictEqual(uses(DESIGN.replace('serves: [F12.b, Q9]', 'serves: [F12]\nin: ["DEC-7"]').replace(/^refs: .*$/m, 'refs: ["#3: it moves T4"]'), 'F12.b', 'DEC-7', 'T4', 'DEC-71'), ['F12.b', 'DEC-7', 'T4'], 'the whole holds each part');
  const versions = DESIGN.replace(/^## Overview/m, '## Versions\n\n| Version | What changed |\n|---|---|\n| v1 | Took up F77 |\n\n## Overview');
  assert.deepStrictEqual(uses(versions, 'F77'), []);
  assert.deepStrictEqual(uses(DESIGN.replace(/^Bottom line:/m, 'It follows F77.\n\nBottom line:'), 'F77'), ['F77']);
});

test('R5.ae: a wording change is a row in Versions: no point, and the bless stands', async () => {
  const w = world({ 5: { state: 'input-blessed', comments: [answer(DESIGN)] }, 6: { state: 'wait-input', body: DESIGN.replace('F12.b, ', '') } });
  const [one, ...more] = await w.tell({ wording: 'rows is lines now' });
  assert.deepStrictEqual([one.number, one.uses, one.did, more.length], [5, ['F12'], 'a row in its Versions', 0]);
  const now = w.store[5].body;
  assert.match(now, /\| Align \| session:s1 \| F12: rows is lines now \|/);
  assert.strictEqual(points(now).length, points(DESIGN).length);
  assert.ok(bless.standsFor(now, answers.newest(w.notes[5])), 'the bless still fits');
  assert.strictEqual(w.state(5), 'input-blessed');
  assert.ok(!w.writes().some((c) => c.path.startsWith('issues/6')), 'an issue that does not use it stays as it is');
  assert.strictEqual((await w.tell({ wording: 'rows is lines now' }))[0].did, 'says it already');
  assert.strictEqual(w.store[5].body, now);
});

test('R5.ae: a changed decision is one open point in each issue that waits for the person', async () => {
  const w = world({ 6: { state: 'wait-input' }, 7: { state: 'wait-output', body: LONG } });
  const out = await w.tell({ what: WHAT });
  assert.deepStrictEqual(out.map((x) => [x.number, x.did]), [[6, 'an open point of its Design'], [7, 'an open point of its Implementation']]);
  assert.deepStrictEqual([6, 7].map(w.state), ['wait-input', 'wait-output']);
  for (const [n, ch] of [[6, 'Design'], [7, 'Implementation']]) {
    const all = points(w.store[n].body, ch), p = all[all.length - 1];
    assert.strictEqual(p.text, `Align with F12: ${WHAT}`);
    assert.ok(C.isQuestion(p), 'it asks the person');
    assert.deepStrictEqual(template.gaps(w.store[n].body, w.state(n)), [], `#${n} passes its check`);
  }
  assert.strictEqual(points(w.store[6].body).length, points(DESIGN).length + 1);
  // The same call once more: one point, and no comment.
  const before = JSON.stringify([w.store, w.notes]);
  assert.ok((await w.tell({ what: WHAT })).every((x) => x.did === 'says it already'));
  assert.strictEqual(JSON.stringify([w.store, w.notes]), before);
});

const CHOICES = (...rows) => `### Choices\n\n| ID | Choice | Instead of | Why |\n|---|---|---|---|\n${rows.map((r) => `| ${r} |\n`).join('')}\n`;
// A blessed design that names its OP1 in a choice of its own: that is no answer to a later note.
const NAMED = DESIGN.replace('### Open points\n', `${CHOICES('CH1 | OP1: the help keeps its texts | New texts | They are few.')}### Open points\n`);

test('R5.ae: a blessed design keeps its state, its text and its bless; a comment tells the change once', async () => {
  // The second one is trivial to build: an open point in its text would send it back to its worker.
  const trivial = DESIGN.replace(/\n### Open points\n[^]*?(?=\nBottom line:)/, '\n').replace(/^implementation_trivial: false$/m, 'implementation_trivial: true');
  const w = world({ 5: { state: 'input-blessed', comments: ['Handed in (wait-input).', answer(DESIGN)] }, 6: { state: 'input-blessed', body: trivial, comments: [answer(trivial)] } });
  const out = await w.tell({ what: WHAT });
  assert.deepStrictEqual(out.map((x) => x.did), Array(2).fill('a comment, which the next hand-in keeps or answers'));
  for (const [n, body] of [[5, DESIGN], [6, trivial]]) {
    assert.strictEqual(w.state(n), 'input-blessed');
    assert.strictEqual(w.store[n].body, body);
    assert.ok(bless.standsFor(w.store[n].body, answers.newest(w.notes[n])), 'the bless still fits');
    assert.ok(w.notes[n].pop().body.startsWith(`F12 changed: ${WHAT}.`));
  }
  assert.deepStrictEqual(w.writes().map((c) => `${c.method} ${c.path}`), ['POST issues/5/comments', 'POST issues/6/comments']);

  // Said again, it adds nothing: not while it is blessed, and not once somebody builds it.
  const v = world({ 5: { state: 'input-blessed', comments: [answer(DESIGN)] } });
  await v.tell({ what: WHAT });
  for (const state of ['input-blessed', 'build']) {
    v.store[5].labels = [{ name: 'se:package' }, { name: L(state) }];
    assert.strictEqual((await v.tell({ what: WHAT }))[0].did, 'says it already', state);
  }
  assert.strictEqual(v.notes[5].length, 2);
});

test('R5.ae: the claim of a blessed issue brings the note, and its hand-in is refused without a word to each change', async () => {
  const w = world({ 5: { state: 'input-blessed', body: NAMED, comments: ['Handed in (wait-input).', answer(NAMED)] } }, {
    'GET git/ref/heads/main': { object: { sha: 'm41n' } }, 'GET git/commits/m41n': { sha: 'm41n', tree: { sha: 'tr33' } }, 'POST git/commits': { sha: 'f1rst' },
    'GET branches/work/ER1.4': { name: 'work/ER1.4', commit: { sha: 'abc' } }, 'GET compare/main...work%2FER1.4': { files: [{ filename: 'se/internal/log/a.go', status: 'modified', patch: '' }] },
    'GET pulls?state=open&head=o:work%2FER1.4': [], 'POST pulls': { number: 31 },
  });
  await w.tell({ what: WHAT });
  await w.tell({ ids: ['Q9'], what: 'the file is JSON' });
  const how = { request: w.request, repo: w.repo, env: {} };
  const got = await act.run(5, 'pull', { role: 'agent', by: 'a worker session', give: () => [] }, how);
  assert.strictEqual(got.to, 'build');
  const notes = got.comments.map((c) => noteOf({ body: c.text })).filter((x) => x.length);
  assert.deepStrictEqual(notes.map(([, t]) => t), [`Align with F12: ${WHAT}`, 'Align with Q9: the file is JSON']);
  const [one, two] = notes.map(([id]) => id);
  assert.strictEqual(new Set(['OP1', one, two]).size, 3, 'each has an ID of its own, which the text does not name');

  const rest = handedIn.slice(handedIn.indexOf('\n## Implementation')).replace(/\| #2772 \|$/gm, '| |');
  const built = (...rows) => versions.stamp(NAMED, NAMED + (rows.length ? rest.replace('### Deviations\n', `${CHOICES(...rows)}### Deviations\n`) : rest), { date: '2026-12-24', event: 'Built', by: '', what: 'The work.' });
  const push = (body) => act.run(5, 'push', { role: 'agent', body }, how);
  const says = (id) => `CH2 | ${id}: the design still fits | A new design | The list is short already.`;
  const lacks = async (body, ids) => assert.rejects(push(body), (e) => {
    assert.deepStrictEqual(e.gaps.filter((g) => /Align with/.test(g)).map((g) => /^point (OP\d+)/.exec(g)[1]), ids, e.message);
    return true;
  });
  await lacks(built(), [one, two]);
  await lacks(built(says(one)), [two]);
  assert.strictEqual(w.state(5), 'build');
  const last = built(says(one), says(two).replace('CH2', 'CH3'));
  assert.strictEqual((await push(last)).to, 'wait-output');
  // The person reads both choices with the result, and the design is the one that they blessed.
  const lines = C.bottomLine(C.workItem(w.store[5].body), 'implementation').lines.filter((l) => l.shape === 'choices').map((l) => l.text);
  assert.deepStrictEqual(lines, [one, two].map((id) => `${id}: the design still fits`));
  assert.strictEqual(bless.blessedPart(w.store[5].body, 'input'), bless.blessedPart(NAMED, 'input'));
});

test('R5.ae: an issue that an older version put back to the person stays as it is, and starts after their new bless', async () => {
  const body = DESIGN.replace(/^(\| OP1 .*\n)/m, `$1| OP2 | Align with F12: ${WHAT} | F12 changed after this text was written. | decision | \`it still holds\` or \`send it back\` | Check it. | |\n`);
  assert.notStrictEqual(body, DESIGN);
  const old = `This design waits for you again: F12 changed, and it rests on it.\n\n${WHAT}\n\nIts newest open point asks whether it still holds.`;
  const w = world({ 5: { state: 'wait-input', body, comments: [answer(DESIGN), answers.marked(old)] } });
  assert.strictEqual((await w.tell({ what: WHAT }))[0].did, 'says it already');
  assert.deepStrictEqual(template.gaps(body, 'wait-input'), []);
  const how = { request: w.request, repo: w.repo, env: {} };
  assert.strictEqual((await act.run(5, 'bless', { role: 'person' }, how)).to, 'input-blessed');
  assert.strictEqual((await w.tell({ what: WHAT }))[0].did, 'says it already');
  assert.strictEqual(w.writes().filter((c) => c.path === 'issues/5').length, 0);
});

test('R5.ae: an issue with no design yet takes it into `inherited`', async () => {
  const w = world({ 5: { state: 'backlog', body: OVERVIEW } });
  assert.strictEqual((await w.tell({ what: WHAT }))[0].did, 'an entry of its inherited points');
  assert.deepStrictEqual(B.front(w.store[5].body).fields.inherited, [`F12: ${WHAT}`]);
  assert.strictEqual(w.state(5), 'backlog');
});

test('R5.ae: an issue in work gets a comment, and its next hand-in keeps the point or answers it', async () => {
  const w = world({ 5: { state: 'design', comments: ['Handed in (wait-input).'] }, 6: { state: 'build' }, 7: { state: 'sent-back' } });
  const out = await w.tell({ what: WHAT });
  assert.ok(out.every((x) => x.did === 'a comment, which the next hand-in keeps or answers'), JSON.stringify(out));
  assert.ok([5, 6, 7].every((n) => w.store[n].body === DESIGN), 'the text of a claimed issue is its worker\'s');
  const note = w.notes[5][1].body;
  assert.ok(note.startsWith(`F12 changed: ${WHAT}.`), note);
  const gaps = kept.gaps(acts.cardOf(w.store[5]), DESIGN, { comments: w.notes[5] });
  assert.strictEqual(gaps.length, 1);
  assert.match(gaps[0], /Align with F12/);
  const answered = DESIGN.replace('\n### Open points\n', `\n### Choices\n\n| ID | Choice | Instead of | Why |\n|---|---|---|---|\n| CH9 | ${noteOf(w.notes[5][1])[0]}: F12 fits, the list was short already | A longer list | It has 5 rows. |\n\n### Open points\n`);
  assert.notStrictEqual(answered, DESIGN);
  assert.deepStrictEqual(kept.gaps(acts.cardOf(w.store[5]), answered, { comments: w.notes[5] }), []);
  assert.ok((await w.tell({ what: WHAT })).every((x) => x.did === 'says it already'));
});

test('R5.ae: a note has an ID that nothing names yet: an old row that names OP1 is no answer to it, and one row answers one note', async () => {
  const table = (...rows) => `### Choices\n\n| ID | Choice | Instead of | Why |\n|---|---|---|---|\n${rows.map((x) => `| ${x} |\n`).join('')}\n### Open points\n`;
  const old = 'CH1 | OP1: the help keeps its texts | New texts | They are few.';
  const body = DESIGN.replace('### Open points\n', table(old));
  const stranger = { body: 'OP999999999999999999999999', author_association: 'NONE', user: { login: 'x' } };
  for (const state of ['design', 'input-blessed', 'build', 'sent-back', 'done']) {
    const w = world({ 5: { state, body } });
    w.notes[5].push(stranger);
    await w.tell({ what: WHAT });
    await w.tell({ ids: ['Q9'], what: 'the file is JSON' });
    const ids = w.notes[5].slice(1).map((c) => noteOf(c)[0]);
    assert.deepStrictEqual(ids, ['OP2', 'OP3'], state);
    const lost = (...rows) => kept.gaps(acts.cardOf(w.store[5]), DESIGN.replace('### Open points\n', table(old, ...rows)), { comments: w.notes[5] }).map((g) => /^point (OP\d+)/.exec(g)[1]);
    assert.deepStrictEqual(lost(), ids, state);
    assert.deepStrictEqual(lost('CH2 | OP2: it fits | A new one | It is short.'), ['OP3'], state);
    assert.deepStrictEqual(lost('CH2 | OP2: it fits | A new one | It is short.', 'CH3 | OP3: it fits | A new one | It is JSON.'), [], state);
  }
});

test('R5.ae: a note that stands already with OP1 is known, and is answered as before', async () => {
  const w = world({ 5: { state: 'build' } });
  await w.tell({ what: WHAT });
  w.notes[5][0].body = w.notes[5][0].body.replace(/^\| OP\d+ \|/m, '| OP1 |');
  assert.strictEqual((await w.tell({ what: WHAT }))[0].did, 'says it already');
  assert.strictEqual(w.notes[5].length, 1);
  const body = DESIGN.replace('### Open points\n', '### Choices\n\n| ID | Choice | Instead of | Why |\n|---|---|---|---|\n| CH1 | OP1: it fits | A new one | It is short. |\n\n### Open points\n');
  assert.strictEqual(kept.gaps(acts.cardOf(w.store[5]), DESIGN, { comments: w.notes[5] }).length, 1);
  assert.deepStrictEqual(kept.gaps(acts.cardOf(w.store[5]), body, { comments: w.notes[5] }), []);
});

test('R5.ae: where the point makes the text untrue, the issue goes back to its worker', async () => {
  const body = DESIGN.replace(/\n### Open points\n[^]*?(?=\nBottom line:)/, '\n').replace(/^implementation_trivial: false$/m, 'implementation_trivial: true');
  const base = template.gaps(body, 'wait-input');
  const w = world({ 5: { state: 'wait-input', body } });
  const [one] = await w.tell({ what: WHAT });
  assert.strictEqual(one.did, 'back to its worker, with a comment', base.join('; '));
  assert.strictEqual(w.state(5), 'sent-back');
  assert.strictEqual(w.store[5].body, body);
  assert.match(w.notes[5].map((c) => c.body).join('\n'), /Align with F12[^]*Sent back by the tool/);
});

test('R5.ae: with no option, and with a dry run, nothing is written', async () => {
  const w = world({ 5: { state: 'input-blessed' } });
  assert.deepStrictEqual(await w.tell({}), [{ number: 5, title: w.store[5].title, state: 'input-blessed', uses: ['F12'] }]);
  assert.match((await w.tell({ what: WHAT, dry: true }))[0].did, /^a comment/);
  assert.deepStrictEqual(w.writes(), []);
});

test('R5.ae: a result that goes back names the open issues that wait for it; a design does not', async () => {
  const blocking = [{ number: 12, state: 'open' }, { number: 13, state: 'closed' }, { number: 14, state: 'open' }];
  const w = world({ 5: { state: 'wait-output', body: LONG, blocking }, 6: { state: 'wait-input', blocking } });
  const back = (n) => act.run(n, 'send back', { text: 'The list is too long.', role: 'person' }, { request: w.request, repo: w.repo, env: {} });
  await back(5);
  await back(6);
  assert.strictEqual(answers.newest(w.notes[5]).text, 'The list is too long.\n\nBuilt on it, and waiting: #12, #14.');
  assert.strictEqual(answers.newest(w.notes[6]).text, 'The list is too long.');
  const [say] = acts.steps({ ...acts.cardOf(issue(5, [L('wait-output')], { body: LONG })) }, 'merge fails', { text: 'It did not merge.', waiting: ['#12'] }).steps;
  assert.match(say.body.body, /It did not merge\.\n\nBuilt on it, and waiting: #12\./);
});

test('R5.ae: the note lets its worker decide: a row of Choices, and a question only for what the person said yes to', async () => {
  for (const state of ['design', 'input-blessed', 'build', 'sent-back']) {
    const w = world({ 5: { state } });
    await w.tell({ what: WHAT });
    const note = w.notes[5][0].body;
    // The note as a chapter of the text, so that the check of a hand-in reads its row.
    const row = note.split('\n').find((l) => /^\| OP\d+ \| Align with/.test(l));
    const keeps = (r) => DESIGN.replace(/^(\| OP1 .*\n)/m, (l) => `${l}${r}\n`);
    const p = points(keeps(row)).pop();
    assert.strictEqual(p.needs, 'design', state);
    assert.ok(!C.isQuestion(p), 'it does not ask the person');
    assert.doesNotMatch(note, /only you can say|your yes/);
    assert.match(p.proposal, /decide.*row of Choices.*Only where.*the person said yes to.*`decision`/);
    // Kept as it is, or turned into a question to the person: both pass.
    for (const r of [row, row.replace('| design |', '| decision |').replace(/It is yours[^|]*/, 'Ten rows or all rows ')]) {
      assert.deepStrictEqual(template.gaps(keeps(r), 'wait-input'), [], state);
      assert.deepStrictEqual(kept.gaps(acts.cardOf(w.store[5]), keeps(r), { comments: w.notes[5] }), [], state);
    }
  }
});

test('R5.ae: said again once the result waits, a change that its builder answered adds nothing', async () => {
  const w = world({ 5: { state: 'build', body: LONG } });
  await w.tell({ what: WHAT });
  w.notes[5].push(owner(answers.marked('Handed in (wait-output).')));
  for (const state of ['wait-output', 'wait-input']) {
    w.store[5].labels = [{ name: 'se:package' }, { name: L(state) }];
    const before = JSON.stringify([w.store, w.notes]);
    assert.strictEqual((await w.tell({ what: WHAT }))[0].did, 'says it already', state);
    assert.strictEqual(JSON.stringify([w.store, w.notes]), before);
  }
});
