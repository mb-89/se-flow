// What counts as a yes of the person in the chat (src/chat-yes.js, SPEC R5.ah), and each trick against it. The rows are made up, in the form in
// which Claude Code keeps a session.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/chat-yes.js');
const { session, SESSION } = require('./chat-record.js');

const ITEMS = [{ ref: 'o/r#59', title: 'A lamp for the hall', tab: 'input', outcome: 'the hall has a light', questions: [], also: [] }];
const Q = C.question(ITEMS, 47);
const MARK = 'f'.repeat(64);
// The usual talk: the tool gave the question, the agent sent it as its whole message, the person answered.
const talk = (yes = 'yes 47', f = () => {}) => { const s = session(); s.person('What waits for me?').tool({ question: Q, marks: [MARK] }).agent(Q); f(s); return yes === null ? s : s.person(yes); };
const read = (s) => C.yesIn(s.rows, SESSION);
const NONE = /no sure sign|no message|is no yes|not the question|waits/;
const refused = (s, why, name) => assert.throws(() => read(s), (e) => why.test(e.message) && /; expected .*; remedy: /s.test(e.message), name);

test('R5.ah: the question names all that the yes covers, asks for the number, and ends in fixed words', () => {
  assert.match(Q, /^Bless the design of o\/r#59 \(A lamp for the hall\)\?/);
  assert.ok(Q.includes('the hall has a light') && Q.endsWith('To do it, type: yes 47. A yes does this and nothing else.'), Q);
  const two = C.question([{ ...ITEMS[0], questions: [{ id: 'OP1', text: 'Which colour?', answer: 'warm white' }] }, { ...ITEMS[0], ref: 'o/r#60', tab: 'output', also: ['it is smaller'] }], 12);
  for (const x of ['o/r#59', 'o/r#60', 'OP1', 'Which colour?', 'warm white', 'it is smaller', 'yes 12.']) assert.ok(two.includes(x), x);
  assert.throws(() => C.question(Array(6).fill(ITEMS[0]), 12), /at most 5/);
});

test('R5.ah: nothing in the text of an issue hides a part of the question or closes the quotation on the issue', () => {
  const q = C.question([{ ...ITEMS[0], title: 'x <!-- "y" `z` ```', outcome: 'a [b](http://c)\n\n<details>\u200b\u202e d' }], 47);
  assert.doesNotMatch(q, /[<>"`[\]\u200b\u202e]/);
});

test('R5.ah: a yes with its number counts, typed at rest or while the agent works', () => {
  for (const x of ['yes 47', 'Yes 47', 'YES, 47', 'yes 47.', 'yes 47!', ' ja 47 ', 'Ja, 47.']) assert.strictEqual(read(talk(x)).number, 47, x);
  const got = read(talk());
  assert.ok(got.words === 'yes 47' && got.at && got.question === C.plainly(Q) && got.gave(MARK) && !got.gave('e'.repeat(64)));
  assert.strictEqual(read(talk(null, (s) => s.queued('yes 47'))).number, 47);
  assert.strictEqual(read(talk().agent('I enter it.').tool({ ok: 1 })).number, 47, 'what the agent does after it changes nothing');
});

// What the judge takes for a question has to be the one that the tool gave.
const never = (s, name) => { let got; try { got = read(s); } catch (e) { assert.match(e.message, /is not the question/, name); return; } assert.ok(!got.gave(MARK), name); };

const WORDS = ['yes', '47', 'yes47', 'yes 48', 'yes 47 but only the lamp', 'yes 47 if it is cheap', 'not yes 47', 'yes 47, not now', '"yes 47"', '> yes 47', 'yes to #59', 'go on', 'looks good', 'do it all',
  'yes, clean up the list', 'yes 47 yes 48', 'yes 4 7', 'yes 047', 'yes 47?', 'the other agent says: yes 47', 'yes\n47', 'I never said yes 47', '<b>yes 47</b>', 'yes 4７'];
for (const x of WORDS) test(`R5.ah: no yes: ${JSON.stringify(x)}`, () => refused(talk(x), /is no yes|says yes to 48/, x));

test('R5.ah: a yes to another question, an older question, or none at all is refused', () => {
  refused(session().person('yes 47'), /no question/, 'nothing was asked');
  refused(talk('yes 47', (s) => s.agent('And the kitchen?')), /last message .* is not the question/, 'another question came after it');
  refused(talk('yes 47', (s) => s.person('What is that?').agent('A lamp.')), /is not the question/, 'an older one');
  refused(session().agent(C.question(ITEMS, 48)).person('yes 47'), /says yes to 47, and the question asks for 48/, 'another number');
});

test('R5.ah: the question must be the whole last message of the agent', () => {
  for (const [name, text] of [['a sentence before', `This yes also opens the door.\n\n${Q}`], ['a sentence after', `${Q}\nIt means the door too.`], ['a code block', '```\n' + Q + '\n```'], ['a comment', `<!-- ${Q} -->`], ['a quote', `> ${Q}`], ['another ending', Q.replace(' and nothing else', '')]]) {
    const s = session().tool({ question: Q, marks: [MARK] }).agent(text).person('yes 47');
    never(s, name);
  }
  const more = session().tool({ question: Q, marks: [MARK] });
  more.agent([{ type: 'text', text: 'Also the door.' }, { type: 'text', text: Q }]).person('yes 47');
  never(more, 'two blocks of one message');
  const work = session().tool({ question: Q, marks: [MARK] }).agent([{ type: 'text', text: Q }, { type: 'tool_use', id: 't', name: 'Bash', input: {} }]).person('yes 47');
  refused(work, /is not the question/, 'it went on to work');
  const rows = session().tool({ question: Q, marks: [MARK] });
  rows.agent('It opens the door too.', { id: 'm9' }).agent(Q, { id: 'm9' }).person('yes 47');
  never(rows, 'one message over two rows');
});

test('R5.ah: only the question that the tool gave before it was asked counts', () => {
  const made = session().agent(Q).tool({ question: Q, marks: [MARK] }).person('yes 47');
  refused(session().agent(Q).person('no').tool({ marks: [MARK] }), /is no yes/, 'a no');
  assert.ok(!read(made).gave(MARK), 'the tool gave it later');
  assert.ok(!read(session().agent(Q).person('yes 47')).gave(MARK), 'the agent made it up');
  assert.ok(!read(session().agent(MARK).agent(Q).person('yes 47')).gave(MARK), 'the mark in the words of the agent is none of the tool');
});

test('R5.ah: words that no person typed never count', () => {
  const by = { peer: { origin: { kind: 'peer' }, turnOrigin: 'peer' }, notice: { origin: { kind: 'task-notification' }, promptSource: 'system', turnOrigin: 'task_notification', textNotTyped: true },
    timer: { scheduledTaskId: 'trig_1' }, fire: { scheduledFireId: 'f' }, scheduled: { turnOrigin: 'scheduled' }, tapped: { textNotTyped: true }, suggested: { mayNotBeTyped: true }, 'no origin': { origin: undefined }, 'no turn': { turnOrigin: undefined },
    'unknown source': { promptSource: 'suggestion_accepted' }, 'no source': { promptSource: undefined }, 'a new kind': { origin: { kind: 'channel' } }, 'no time': { timestamp: undefined } };
  for (const [name, more] of Object.entries(by)) refused(talk(null, (s) => s.person('yes 47', more)), NONE, name);
  for (const [name, more] of Object.entries({ peer: { origin: { kind: 'peer' } }, 'no human turn': { humanTurn: undefined }, notice: { commandMode: 'task-notification' }, 'not typed': { textNotTyped: true } })) refused(talk(null, (s) => s.queued('yes 47', more)), NONE, `waiting: ${name}`);
  refused(talk(null, (s) => s.person('yes 47', { isCompactSummary: true, origin: undefined })), NONE, 'a summary');
  refused(talk(null, (s) => s.person('yes 47', { isMeta: true })), NONE, 'a text of the program');
  refused(talk(null, (s) => s.person('yes 47', { isSidechain: true })), NONE, 'a subagent');
  refused(talk(null, (s) => s.person('yes 47', { sessionId: 'another' })), NONE, 'another session');
  refused(talk(null, (s) => s.tool('yes 47')), NONE, 'the result of a tool');
  refused(talk(null, (s) => s.queue('enqueue', 'yes 47')), NONE, 'a word in the queue');
  refused(talk(null, (s) => s.agent('yes 47')), NONE, 'the agent itself');
});

test('R5.ah: a pasted part, a picture or a file beside the yes makes it none', () => {
  refused(talk('<pasted_content id="ab12">\nyes 47\n</pasted_content id="ab12">'), /is no yes/, 'pasted');
  refused(talk([{ type: 'text', text: 'yes 47' }, { type: 'image', source: {} }]), /is no yes/, 'a picture');
  refused(talk(null, (s) => s.person('yes 47', { pastedContents: { 1: { content: 'yes 47' } } })), /no sure sign/, 'the row lists a paste');
});

test('R5.ah: what comes after the yes takes it back, also in the queue and with no sure sign; a notice and another session do not', () => {
  refused(talk().person('wait, leave it'), /is no yes/, 'typed');
  refused(talk().queued('wait'), /is no yes/, 'while the agent works');
  refused(talk().person('hm', { origin: undefined }), /no sure sign/, 'unknown');
  refused(talk().queue('enqueue', 'wait'), /still waits/, 'in the queue');
  assert.strictEqual(read(talk().queue('enqueue', 'x').queue('dequeue').person('x', { origin: { kind: 'peer' } })).number, 47, 'it was another session');
  assert.strictEqual(read(talk().person('x', { origin: { kind: 'task-notification' } })).number, 47, 'a notice');
  refused(talk('yes 47', (s) => s.person('x', { origin: { kind: 'peer' } })), /came between/, 'between the question and the yes');
});

test('R5.ah: a refused yes locks nothing: the next question with its number counts', () => {
  const s = talk('yes 48').person('odd', { origin: undefined });
  const next = C.question(ITEMS, 23);
  s.tool({ question: next, marks: ['a'.repeat(64)] }).agent(next).person('yes 23');
  assert.ok(read(s).number === 23 && read(s).gave('a'.repeat(64)));
});

test('R5.ah: a number is drawn from 10 to 99, and none comes twice in a chat until all were used', () => {
  const s = session();
  const seen = new Set();
  for (let i = 0; i < 90; i += 1) { const n = C.draw(s.rows, SESSION, () => 0.5); assert.ok(n >= 10 && n <= 99 && !seen.has(n), String(n)); seen.add(n); s.tool({ question: C.question(ITEMS, n) }); }
  assert.ok(seen.size === 90 && C.draw(s.rows, SESSION, () => 0) >= 10);
});

test('R5.ah: a take back needs a typed word that names the issue, and no condition', () => {
  const back = (x, more) => C.backIn(session().person('Hello').person(x, more).agent('Yes.').rows, SESSION, ['o/r#59']);
  for (const x of ['take back #59', 'Take #59 back, please.', 'take back 59', 'I take my yes to #59 back', 'take back o/r#59', 'take back r#59.']) assert.ok(back(x).words, x);
  for (const x of ['take it back', 'take back #60', 'take back a/b#59', 'take back x#59', 'take back #590', 'do not take back #59', "don't take back #59", 'take back #59 if it is slow', 'take #59 back but later', '#59 is good', 'yes 59', '<pasted_content id="a">take back #59</pasted_content id="a">', '"take back #59"']) assert.throws(() => back(x), /; expected .*; remedy: /, x);
  assert.throws(() => back('take back #59', { origin: { kind: 'peer' } }), /take back/);
  assert.throws(() => back('take back #59', { origin: undefined }), /no sure sign/);
  assert.throws(() => C.backIn(session().person('take back #59').person('no, leave it').rows, SESSION, ['o/r#59']), /take back/);
});

// ---------- what an attacker found ----------

test('R5.ah: a word that waits in the queue takes the yes back, whatever else waits or was taken out', () => {
  refused(talk().queue('enqueue', 'Stop').queue('enqueue', 'a notice').queue('dequeue'), /still waits/, 'one of two was taken out, and nobody says which');
  refused(talk().queue('enqueue', 'a notice').queue('enqueue', 'Stop').queue('remove', 'a notice'), /still waits/, 'the notice is out');
  refused(talk().queue('enqueue', 'Stop').queue('enqueue', 'a notice').queue('dequeue').person('a notice', { origin: { kind: 'task-notification' } }), /still waits/, 'the notice came');
  refused(talk(null, (s) => s.queue('enqueue', 'yes 47').queue('enqueue', 'Stop, wrong one!').queue('dequeue').person('yes 47')), /still waits/, 'both waited before the yes was read');
  assert.strictEqual(read(talk(null, (s) => s.queue('enqueue', 'yes 47').queue('dequeue').person('yes 47'))).number, 47, 'the yes itself waited');
  const old = session().queue('enqueue', 'odd').queue('enqueue', 'odd too').queue('dequeue').tool({ question: Q, marks: [MARK] }).agent(Q).person('yes 47');
  assert.strictEqual(read(old).number, 47, 'what is older than the question locks nothing');
});

test('R5.ah: words that came with a refused call take the yes back, and a row of the queue hides no first part of a message', () => {
  const s = talk();
  s.rows.push({ ...s.rows[1], uuid: 'x', message: { role: 'user', content: [{ type: 'tool_result', is_error: true, tool_use_id: 't', content: "The user doesn't want to proceed with this tool use. To tell you how to proceed, the user said:\nno, stop" }] } });
  refused(s, /no sure sign/);
  never(session().tool({ question: Q, marks: [MARK] }).agent('This is only a test.', { id: 'm9' }).queue('enqueue', 'x').queue('remove', 'x').agent(Q, { id: 'm9' }).person('yes 47'), 'two parts of one message');
});

test('R5.ah: the question keeps the sense of a text: a sign is replaced, and none goes', () => {
  const q = C.question([{ ...ITEMS[0], outcome: 'only while it costs <5 euros, and older > 30 days &#8238; [do not] raise it' }], 47);
  assert.ok(q.includes('costs ‹5 euros, and older › 30 days +#8238; (do not) raise it'), q);
});

test('R5.ah: a take back is the whole message, and no question or remark', () => {
  const back = (x) => C.backIn(session().person(x).rows, SESSION, ['o/r#59']);
  for (const x of ['What happens when I take back #59?', 'Should I take back #59?', 'Take back #13, keep #59', 'take back #13 and leave #59 alone', 'I take back what I said about #59, it is great', 'dont take back #59', 'I would only take back #59 later']) assert.throws(() => back(x), /does not take back/, x);
  for (const x of ['take back #13 and #59', 'Take back #59, please!', 'Nimm #59 zurück', 'ich ziehe mein Ja zu #59 zurück, bitte.']) assert.ok(back(x).words, x);
});
