// `chat-yes` on a GitHub that answers from memory (SPEC R5.ah, R5.a, R5.o, R8.d): the question, the yes, the take back, and what each writes. The chat is made up.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const acts = require('../src/acts.js');
const answers = require('../src/answers.js');
const bless = require('../src/template/bless.js');
const card = require('../src/card.js');
const checks = require('../src/template/checks.js');
const engine = require('../src/engine.js');
const merge = require('../src/merge.js');
const { work } = require('../src/commands/chat-yes.js');
const { trailers } = require('../src/release-note.js');
const { tmp } = require('./tmp.js');
const { session, SESSION } = require('./chat-record.js');
const { issue, handedIn } = require('./fixtures/acts/github.js');

const L = acts.labelOf;
const HEAD = 'a'.repeat(40);
const POINTS = '### Open points\n\n| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |\n| --- | --- | --- | --- | --- | --- | --- |\n| OP1 | Which colour has the lamp? | It hangs in the hall. | decision | `white` or `red` | White, as the others. |  |\n';
const asking = (body) => { const i = body.indexOf('\nBottom line:', body.indexOf('\n## Design')); return `${body.slice(0, i)}\n${POINTS}${body.slice(i)}`; };

// A project: its issues, the chat of its dispatcher, and the tool in it.
function world(issues, { setting = 'chat_yes: on\n' } = {}) {
  const dir = tmp(), s = session(), all = new Map(), writes = [];
  let id = 100, broken = null;
  for (const [n, label, more = {}, notes = []] of issues) all.set(n, { ...issue(n, [label], more), notes: notes.map((c) => ({ id: (id += 1), user: { login: 'person' }, author_association: 'OWNER', created_at: '2026-12-27T10:00:00Z', ...c })) });
  const request = async (method, p, b) => {
    if (method !== 'GET') { if (broken && broken(method, p, b)) throw new Error('GitHub gives no answer'); writes.push({ method, path: p, body: b }); }
    if (p.startsWith('contents/')) { if (p !== 'contents/flow.yaml' || setting === null) throw Object.assign(new Error('404'), { status: 404 }); return { content: Buffer.from(setting).toString('base64') }; }
    const m = /^issues\/(\d+)(?:\/(\w+)(?:\/(.+))?)?/.exec(p), i = all.get(Number(m[1]));
    if (!m[2]) return JSON.parse(JSON.stringify(i));
    if (m[2].startsWith('comments')) { if (method === 'GET') return JSON.parse(JSON.stringify(i.notes)); const c = { id: (id += 1), user: { login: 'person' }, author_association: 'OWNER', created_at: '2026-12-27T15:00:00Z', body: b.body }; i.notes.push(c); return c; }
    if (m[2] === 'labels') { if (method === 'POST') i.labels.push(...b.labels.map((name) => ({ name }))); else i.labels = i.labels.filter((l) => l.name !== decodeURIComponent(m[3])); return {}; }
    return [];
  };
  const env = { CLAUDE_CONFIG_DIR: dir, CLAUDE_CODE_SESSION_ID: SESSION, CLAUDE_CODE_CHILD_SESSION: '1', FLOW_CHAT_YES: 'on' };
  fs.mkdirSync(path.join(dir, 'projects', 'p'), { recursive: true });
  const call = async (...args) => {
    fs.writeFileSync(path.join(dir, 'projects', 'p', `${SESSION}.jsonl`), s.rows.map((r) => JSON.stringify(r)).join('\n'));
    const { out } = await work(args.map(String), { env, request, repo: { owner: 'o', name: 'r', full: 'o/r' }, sleep: async () => {} });
    s.tool(JSON.stringify(out));
    return out;
  };
  return { s, call, writes, all, env, breakAt: (f) => { broken = f; }, card: (n) => card.fromIssue(all.get(n), { repo: 'o/r', comments: all.get(n).notes }), state: (n) => card.fromIssue(all.get(n), {}).state,
    // The whole way: the tool gives the question, the agent sends it, the person types the yes.
    async ask(...args) { const q = await call(...args); s.agent(q.question); return q; },
    async yes(...args) { const q = await this.ask(...args); s.person(q.question.match(/type: (yes \d\d)/)[1]); return call(...args, '--said'); } };
}
const rejects = async (w, args, why, name) => { const n = w.writes.length; await assert.rejects(w.call(...args), (e) => why.test(e.message) && /; expected .*; remedy: /s.test(e.message), name); assert.strictEqual(w.writes.length, n, `${name || why}: nothing is written`); };
// The recorded card has two rows marked for the person: the question reads them out.
const design = (n = 59, more = {}) => [n, L('wait-input'), more];
const handed = { body: `Handed in (wait-output).\n\n<!-- flow:tool -->${merge.headMark(HEAD)}`, created_at: '2026-12-27T11:00:00Z' };
const yesTo = (tab, body) => ({ body: bless.record({ tab, act: 'bless', body }) });
const result = (n = 60) => [n, L('wait-output'), { body: handedIn }, [yesTo('input', handedIn), handed]];

test('R8.d, R5.ah: switched off, the tool refuses each call and writes nothing; no variable and no other word than on opens it', async () => {
  for (const setting of [null, '', 'chat_yes: off\n', 'chat_yes: yes\n', 'chat_yes: true\n', 'chat_yes: 1\n', 'chat_yes: ON\n']) for (const more of [[], ['--said'], ['--back']]) await rejects(world([design()], { setting }), [59, ...more], /does not count in this project/, `${setting} ${more}`);
});

test('R5.ah, R5.a, R5.o: a yes in the chat moves the design as a tap does, and the issue says who said what, where and when', async () => {
  const w = world([design(59, { body: asking(issue(1, []).body) })]);
  const q = await w.ask(59);
  assert.ok(/^Bless the design of o\/r#59 /.test(q.question) && q.question.includes('D4: Will the implementation be trivial? no: OP1 is open.') && q.question.includes('OP1 asks: Which colour has the lamp? Your yes answers: White, as the others.') && q.then && !w.writes.length, q.question);
  const number = q.question.match(/yes (\d\d)/)[1];
  w.s.person(`yes ${number}`);
  const out = await w.call(59, '--said');
  assert.deepStrictEqual(out.cards, [{ ref: 'o/r#59', to: 'input-blessed', already: false }]);
  assert.strictEqual(w.state(59), 'input-blessed');
  const r = answers.newest(w.all.get(59).notes), said = w.all.get(59).notes.pop().body;
  assert.ok(r.by === 'session' && r.act === 'bless' && r.tab === 'input' && r.chat.session === `session:${SESSION}` && r.chat.at && r.lines.OP1 === 'bless');
  assert.match(said, new RegExp(`\\*\\*Blessed in the chat\\*\\*[\\s\\S]*Yes in the chat, entered by a session: "yes ${number}", 27 December 2026, 14:00 UTC\\.\\n\\nIt answers: "Bless the design of o/r#59 `));
  assert.ok(answers.heardDesign(r, 59) && bless.standsFor(w.all.get(59).body, r), 'the build and the merge take it');
});

test('R5.ah: the person\'s own answer stands in the question and in the record', async () => {
  const w = world([design(59, { body: asking(issue(1, []).body) })]);
  await rejects(w, [59, '--answers=OP7: red'], /no open question OP7/);
  await rejects(w, [59, '--answers=red'], /names no question/);
  const out = await w.yes(59, '--answers=OP1: red, for the hall');
  const r = answers.newest(w.all.get(59).notes);
  assert.ok(out.cards[0].to === 'input-blessed' && r.act === 'bless-with-changes' && r.notes.OP1 === 'red, for the hall' && r.text.includes('Your yes answers: red, for the hall.'));
  const x = world([design(59, { body: asking(issue(1, []).body) })]);
  const q = await x.ask(59);
  x.s.person(q.question.match(/yes \d\d/)[0]);
  await rejects(x, [59, '--said', '--answers=OP1: red'], /not one that this tool gave/, 'other answers than those in the question');
});

test('R5.ah, R5.w: a yes to a result lets the merge in, and Git says that it came from the chat', async () => {
  const w = world([result()]);
  await w.yes(60);
  assert.strictEqual(w.state(60), 'done');
  const yes = merge.lastYes(w.card(60)).yes;
  assert.ok(answers.heard(yes, 60) && merge.blessedHead(w.all.get(60).notes) === HEAD);
  const t = trailers({ body: handedIn, id: 'X', yes, issue: 'o/r#60' });
  assert.match(t, new RegExp(`^SE-Blessed: person 2026-12-27T15:00:00Z\\nSE-Blessed-In: chat session:${SESSION} 2026-12-27T`, 'm'));
  assert.doesNotMatch(trailers({ body: handedIn, id: 'X', yes: { ...yes, chat: undefined }, issue: 'o/r#60' }), /SE-Blessed-In/);
});

test('R5.ah: a yes to a text, a commit or a talk that is not as it was then is refused', async () => {
  const change = { text: (i) => { i.body += '\nMore.'; }, comment: (i) => i.notes.push({ id: 999, user: { login: 'person' }, author_association: 'OWNER', created_at: '2026-12-27T14:30:00Z', body: 'Wait.' }) };
  for (const [name, f] of Object.entries(change)) {
    const w = world([result()]);
    const q = await w.ask(60);
    f(w.all.get(60));
    w.s.person(q.question.match(/yes \d\d/)[0]);
    await rejects(w, [60, '--said'], /not one that this tool gave .* as it stands now/, name);
    assert.ok((await w.yes(60)).cards[0].to === 'done', `${name}: the next question counts`);
  }
});

test('R5.ah: a yes that is used once is used up, and the same call again writes nothing', async () => {
  const w = world([result()]);
  await w.yes(60);
  const n = w.writes.length;
  assert.deepStrictEqual((await w.call(60, '--said')).cards, [{ ref: 'o/r#60', to: 'done', already: true }]);
  assert.strictEqual(w.writes.length, n);
  w.s.person('take back #60');
  await w.call(60, '--back');
  assert.strictEqual(w.state(60), 'wait-output');
  await rejects(w, [60, '--said'], /is no yes/, 'the old yes, after the take back');
  assert.strictEqual((await w.yes(60)).cards[0].to, 'done', 'a new yes');
});

test('R5.ah: one question may name five issues, and one that cannot be asked stops all of them', async () => {
  const w = world([1, 2, 3, 4, 5, 6].map((n) => design(n)).concat([[7, L('build')]]));
  await rejects(w, [1, 2, 3, 4, 5, 6], /names 6 issues/);
  await rejects(w, [1, 7], /waits for no yes/);
  const q = await w.ask(1, 2);
  w.s.person(q.question.match(/yes \d\d/)[0]);
  for (const other of [[1], [1, 3], [1, 2, 3], [2, 1]]) await rejects(w, [...other, '--said'], /not one that this tool gave/, `${other}`);
  assert.deepStrictEqual((await w.call(1, 2, '--said')).cards.map((c) => c.to), ['input-blessed', 'input-blessed']);
});

test('R5.ah: a write that breaks off names what is written, and the same call goes on from there', async () => {
  const w = world([1, 2].map((n) => design(n)));
  const q = await w.ask(1, 2);
  w.s.person(q.question.match(/yes \d\d/)[0]);
  w.breakAt((m, p) => p === `issues/2/labels/${encodeURIComponent(L('wait-input'))}`);
  await assert.rejects(w.call(1, 2, '--said'), /Written before that: o\/r#1\n/);
  w.breakAt(null);
  assert.deepStrictEqual((await w.call(1, 2, '--said')).cards.map((c) => [c.to, c.already]), [['input-blessed', true], ['input-blessed', true]]);
  assert.ok([1, 2].every((n) => w.state(n) === 'input-blessed' && answers.records(w.all.get(n).notes).length === 1), 'one record each');
});

test('R5.ah: the same question keeps its number until something changes', async () => {
  const w = world([design()]);
  const q = await w.call(59);
  assert.strictEqual((await w.call(59)).question, q.question);
  w.all.get(59).body += '\nMore.';
  assert.notStrictEqual((await w.call(59)).question, q.question);
});

test('R5.ah: what the question cannot say in full goes to the page: provisional work, a red line, a comment in place of the text, a question with no proposal', async () => {
  const red = handedIn.replace(/^(\| M1 \|[^|]*\|) partly /m, '$1 no ');
  assert.notStrictEqual(red, handedIn);
  const cases = { 'built ahead': [60, L('wait-output'), { body: handedIn, labels: [...issue(60, [L('wait-output')]).labels, { name: L('provisional') }] }, [handed]], 'more that is open': [60, L('wait-output'), { body: red }, [yesTo('input', red), handed]],
    'takes the place of its text': [60, L('wait-input'), {}, [{ body: 'This text replaces the design above.' }]], 'names no proposal': [60, L('wait-input'), { body: asking(issue(1, []).body).replace('White, as the others.', '') }], 'is no work item': [60, L('wait-input'), { body: 'x' }] };
  for (const [why, i] of Object.entries(cases)) await rejects(world([i]), [60], new RegExp(why), why);
});

test('R5.ah: a session in which nobody typed enters nothing, whatever it says', async () => {
  const w = world([design()]);
  const q = await w.ask(59), yes = q.question.match(/yes \d\d/)[0];
  for (const more of [{ origin: { kind: 'peer' } }, { origin: undefined }, { textNotTyped: true }]) { w.s.person(yes, more); await rejects(w, [59, '--said'], /is no yes|no sure sign|no message/, JSON.stringify(more)); }
  delete w.env.CLAUDE_CODE_SESSION_ID;
  await rejects(w, [59, '--said'], /no session of Claude Code/);
});

test('R5.ah, R5.a: a yes is taken back in each state before the merge, one of the chat and one of a tap', async () => {
  const chat = async (w, n) => { w.s.person(`take back #${n}`); const out = await w.call(n, '--back'); return [out.cards[0].to, w.card(n)]; };
  const claimed = { body: 'Claimed by a worker session (build).\n\n<!-- flow:claim {"owner":"session:w"} -->' };
  const body = issue(1, []).body, tap = yesTo('input', body);
  // Not begun.
  let w = world([[59, L('input-blessed'), {}, [tap]]]), [to, c] = await chat(w, 59);
  assert.ok(to === 'wait-input' && c.state === 'wait-input' && !merge.standingYes(c));
  assert.match(c.comments[c.comments.length - 1].body, /\*\*Yes taken back in the chat\*\* \(design input\)\n\nTaken back in the chat, entered by a session: "take back #59"/);
  // In the build: the claim ends, and the worker hands nothing in.
  w = world([[59, L('build'), {}, [tap, claimed]]]); [to, c] = await chat(w, 59);
  assert.ok(to === 'wait-input' && !engine.held(c));
  assert.throws(() => acts.steps(c, 'push', { role: 'agent', owner: 'session:w', body: handedIn, comments: c.comments }), /took their yes to the design back.*git push/);
  // The result waits: nothing goes in, and the next yes is for both.
  w = world([result()]); [to, c] = await chat(w, 60);
  assert.ok(to === 'wait-output' && c.marks.provisional);
  assert.match(merge.judge(c, { files: [], visible: 'x' }).why, /took their yes back/, 'no worker gets it, though a row is only partly met');
  assert.ok(answers.parse({ body: acts.steps(c, 'bless', { role: 'person' }).steps[0].body.body }).design, 'the next yes covers the design');
  // The result has its yes: the newest answer is no yes any more, and no rule lets it in by itself.
  w = world([[60, L('done'), { body: handedIn }, [yesTo('input', handedIn), handed, yesTo('output', handedIn)]]]); [to, c] = await chat(w, 60);
  assert.ok(to === 'wait-output' && !c.marks.provisional && merge.lastYes(c) === null);
  assert.match(merge.judge(c, { files: [{ file: 'src/a.js', text: '', whole: '' }], visible: '!src/' }).why, /took their yes back/);
  // Twice, and where none stands.
  assert.ok((await w.call(60, '--back')).cards[0].already);
  w.s.person('Take back #60 please');
  assert.strictEqual((await w.call(60, '--back')).cards[0].to, 'wait-output', 'the design\'s yes stands still, so that goes next');
  await rejects(world([design()]), [59, '--back'], /no message/);
  w = world([design()]); w.s.person('take back #59');
  await rejects(w, [59, '--back'], /no move "take back"|no yes of the person/);
});

test('R5.ah: a take back opens a design that the rule let start, too, and a merged issue is taken out on the page alone', async () => {
  const body = issue(1, []).body;
  const w = world([[59, L('input-blessed'), {}, [{ body: bless.record({ tab: 'input', act: 'bless', by: 'tool', body }) }]], [60, L('done'), { state: 'closed', body: handedIn }, [yesTo('output', handedIn)]]]);
  w.s.person('take back #59'); assert.strictEqual((await w.call(59, '--back')).cards[0].to, 'wait-input', 'the design is open again, whoever let it start');
  w.s.person('take back #60'); await rejects(w, [60, '--back'], /merged or closed/);
});

test('R5.a: the lines of a yes that was taken back are answered no more, and a send back after it stands', () => {
  const by = (o) => ({ user: { login: 'p' }, author_association: 'OWNER', body: bless.record({ tab: 'input', body: 'x', ...o }) });
  const yes = by({ act: 'bless', lines: { O1: 'bless' } }), back = by({ act: 'take-back' }), no = by({ act: 'send-back', lines: { O1: 'send-back' } });
  assert.deepStrictEqual(checks.lineAnswers([yes, back]), {});
  assert.strictEqual(checks.lineAnswers([yes, back, no]).O1.act, 'send-back');
  assert.strictEqual(checks.lineAnswers([no, yes, back]).O1.act, 'send-back');
});

test('R5.ah, R6.e: how tells the dispatcher of the yes in the chat only where the setting is on', () => {
  const roles = require('../src/roles.js'), { defaults } = require('../src/settings.js');
  const off = roles.how('dispatcher', defaults()), on = roles.how('dispatcher', { ...defaults(), chat_yes: 'on' });
  assert.ok(!off.moves.length && !roles.text(off).includes('chat_yes'));
  assert.ok(on.moves.some((m) => m.startsWith('yes in the chat')) && on.moves.some((m) => m.startsWith('take back')) && roles.text(on).includes('mcp__flow__chat_yes'));
  for (const role of ['agent', 'integrator']) assert.ok(!roles.text(roles.how(role, { ...defaults(), chat_yes: 'on' })).includes('chat_yes'), role);
});

test('R5.ah, R5.a: merged work goes out by an urgent issue with the yes of the second tap; what was built on it goes too, or is repaired', async () => {
  const merged = (more = {}) => card.fromIssue({ ...issue(60, [L('done')], { body: handedIn, state: 'closed' }), ...more }, { repo: 'o/r', comments: [{ id: 1, user: { login: 'person' }, author_association: 'OWNER', ...yesTo('output', handedIn) }] });
  const go = (c, o) => acts.steps(c, 'take out', { role: 'person', comments: c.comments, ...o });
  for (const [o, says] of [[{}, null], [{ on: ['#61', '#62'], with: true }, /the work of #60, #61, #62 is out/], [{ on: ['#61'], with: false }, /What was built on it stays, and is repaired where it breaks: #61/]]) {
    const calls = [];
    await acts.perform(go(merged(), o).steps, async (method, path, body) => { calls.push({ method, path, body }); return { number: 71 }; });
    const made = calls[0].body, c = card.fromIssue({ ...issue(71, []), title: made.title, body: made.body, labels: made.labels.map((name) => ({ name })) }, {});
    assert.ok(c.state === 'wait-input' && c.marks.urgent && made.title.startsWith('Take out #60: '), 'until the yes stands it waits');
    assert.ok(!says || says.test(made.body), made.body);
    assert.deepStrictEqual(checks.problems({ ...issue(71, ['se:input-blessed']), body: made.body }, null), []);
    assert.ok(calls[1].path === 'issues/71/comments' && bless.standsFor(made.body, answers.parse(calls[1].body)));
    assert.deepStrictEqual(calls.slice(2).map((x) => [x.method, x.path]), [['POST', 'issues/71/labels'], ['DELETE', `issues/71/labels/${encodeURIComponent(L('wait-input'))}`]]);
  }
  assert.throws(() => go(merged({ state: 'open' })), /not merged yet/);
  assert.throws(() => go({ ...merged(), comments: [] }), /without a yes of the person/);
  assert.throws(() => acts.steps(merged(), 'take out', { role: 'dispatcher', comments: merged().comments }), /a move of person, not of dispatcher/);
});

test('R7.f, R5.ah: platform says whether the record of a session still shows a typed message, with counts and none of its words', async () => {
  const platform = require('../src/node/platform.js');
  const look = async (f) => { const w = world([design()]); f(w.s); fs.writeFileSync(path.join(w.env.CLAUDE_CONFIG_DIR, 'projects', 'p', `${SESSION}.jsonl`), w.s.rows.map((r) => JSON.stringify(r)).join('\n')); return (await platform.run({ only: ['session-typed-message'], env: w.env }))[0]; };
  const good = await look((s) => s.person('my secret'));
  assert.ok(good.state === 'holds' && !JSON.stringify(good).includes('secret'), good.why);
  assert.strictEqual((await look((s) => s.person('x', { origin: undefined }))).state, 'broken');
  assert.strictEqual((await look((s) => s.person('x', { origin: { kind: 'peer' } }))).state, 'not probed');
  assert.strictEqual((await platform.run({ only: ['session-typed-message'], env: {} }))[0].state, 'not probed');
});

// ---------- what an attacker found ----------

test('R5.ah: a question of a worker that has more than one line goes to the page: its proposal must not stay unsaid', async () => {
  const asks = (text) => ({ body: `${merge.WAITS}${text}\n\nBless it, and the build goes on as proposed here.\n\n<!-- flow:tool -->` });
  await rejects(world([[59, L('wait-input'), {}, [asks('May I store the old notes elsewhere?\nI propose: delete all notes, for good.')]]]), [59], /question of several lines/);
  assert.match((await world([[59, L('wait-input'), {}, [asks('May I store the old notes elsewhere?')]]]).call(59)).question, /May I store the old notes elsewhere/);
});

test('R5.ah: a move that broke off before its first label goes on with the same call, and with a tap', async () => {
  const body = issue(1, []).body;
  for (const [from, more, to] of [['input-blessed', [yesTo('input', body)], 'wait-input'], ['build', [yesTo('input', body)], 'wait-input'], ['done', [yesTo('input', handedIn), handed, yesTo('output', handedIn)], 'wait-output']]) {
    const w = world([[59, L(from), from === 'done' ? { body: handedIn } : {}, more]]);
    w.s.person('take back #59');
    w.breakAt((m, p) => p.includes('/labels'));
    await assert.rejects(w.call(59, '--back'), /The same call again goes on from there/);
    assert.strictEqual(w.state(59), from);
    w.breakAt(null);
    const tap = acts.steps(w.card(59), 'take back', { role: 'person', comments: w.card(59).comments });
    assert.ok(tap.to === to && tap.steps.length && tap.steps.every((s) => !s.path.endsWith('/comments')), 'the tap writes the labels alone');
    const n = w.all.get(59).notes.length;
    assert.ok((await w.call(59, '--back')).cards[0].to === to && w.state(59) === to && w.all.get(59).notes.length === n, from);
  }
  const w = world([design()]), q = await w.ask(59);
  w.s.person(q.question.match(/yes \d\d/)[0]);
  w.breakAt((m, p) => p.includes('/labels'));
  await assert.rejects(w.call(59, '--said'));
  w.breakAt(null);
  assert.ok((await w.call(59, '--said')).cards[0].to === 'input-blessed' && w.state(59) === 'input-blessed');
});

test('R5.ah: an old take back ends no newer yes, and a result that was sent back loses its yes for good', async () => {
  const w = world([result()]);
  await w.yes(60);
  w.s.person('take back #60'); await w.call(60, '--back');
  w.all.get(60).notes.push({ id: 900, user: { login: 'person' }, author_association: 'OWNER', created_at: '2026-12-27T18:00:00Z', ...yesTo('output', handedIn) });
  w.all.get(60).labels = [{ name: 'se:package' }, { name: L('done') }];
  await rejects(w, [60, '--back'], /newer than the words/);
  const red = { ...yesTo('output', handedIn), body: bless.record({ tab: 'output', act: 'send-back', body: handedIn, by: 'tool', text: 'The check is red.' }) };
  const x = world([[60, L('sent-back'), { body: handedIn }, [yesTo('input', handedIn), handed, yesTo('output', handedIn), red]]]);
  assert.ok(merge.lastYes(x.card(60)));
  x.s.person('take back #60');
  assert.strictEqual((await x.call(60, '--back')).cards[0].to, 'wait-input');
  assert.strictEqual(merge.lastYes(x.card(60)), null, 'a check that is green later lets nothing in');
});

test('R5.ah: a new title, an edited question of the tool, and a word between the check and the write each stop the yes', async () => {
  const typed = async (w, n) => { const q = await w.ask(n); w.s.person(q.question.match(/yes \d\d/)[0]); };
  let w = world([design()]);
  await typed(w, 59); w.all.get(59).title = 'Delete the whole archive';
  await rejects(w, [59, '--said'], /would read otherwise now/);
  w = world([[59, L('wait-input'), {}, [{ body: `${merge.WAITS}It costs 5 euros.\n\n<!-- flow:tool -->` }]]]);
  await typed(w, 59); w.all.get(59).notes[0].body = w.all.get(59).notes[0].body.replace('5 euros', '5000 euros');
  await rejects(w, [59, '--said'], /would read otherwise now/);
  const c = world([design()]).card(59);
  assert.throws(() => acts.steps(c, 'yes in the chat', { role: 'dispatcher', chat: { session: 's', at: 't' }, newest: 7, comments: [{ id: 8, body: 'Stop', user: { login: 'person' }, author_association: 'OWNER' }] }), /somebody wrote on #59/);
});

test('R5.ah: an answer with signs of a comment in it leaves a record that can be read, and hidden characters are refused', async () => {
  const w = world([design(59, { body: asking(issue(1, []).body) })]);
  await rejects(w, [59, '--answers=OP1: red\u202e'], /nobody sees/);
  await w.yes(59, '--answers=OP1: use {a} --' + '> b');
  const r = answers.newest(w.all.get(59).notes);
  assert.ok(!r.bad && r.notes.OP1 === 'use {a} --' + '> b');
});

test('R5.o, R5.ah: a change of the settings or of the locks is always seen, whatever the project says', () => {
  for (const file of ['flow.yaml', 'se.yaml', '.claude/settings.json', '.mcp.json']) assert.strictEqual(merge.visible([{ file, text: '+x', whole: 'x' }], '!**').length, 1, file);
});
