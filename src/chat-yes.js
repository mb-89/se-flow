// A yes of the person that they gave in the chat (SPEC R5.ah): what counts as one stands here once. The way is the one that SE has for its settings, so
// that the person learns one: the agent sends a question of fixed form as its whole message, and they type "yes" and its number. No sentence is weighed.
// `rows`: the record that Claude Code keeps of a session (src/node/transcript.js), `session`: its id. Pure: it runs in node and in the browser.
//
//   question(items, number)   the one text to ask with. items: [{ ref, title, tab, outcome, questions: [{ id, text, answer }], also: [sentence] }]
//   draw(rows, session)       a number for it, that this chat has not had
//   yesIn(rows, session)      the yes that stands: { number, words, at, question, gave(mark): whether the tool gave this question with that mark }
//   backIn(rows, session, refs)      the word that takes the yes to these issues back: { words, at }
//   signsIn(rows, session)    how many messages have the sign of a typed one, and how many have no sure sign: for src/node/platform.js
// yesIn and backIn answer with a refusal (an Error) where there is none. What has no sure sign that a person typed it never counts.
// It stops a mistake, and no agent that cheats: a session may write into its own record.
'use strict';

const MOST = 5;
const [LEAST, TOP] = [10, 99];
const refuse = (cause, expected, remedy) => new Error(`${cause}; expected ${expected}; remedy: ${remedy}`);
const ASK = 'ask with chat_yes, send its question as your whole message, and end your turn; or the person taps Bless on the page';

const plainly = (t) => String(t).replace(/\s+/g, ' ').trim();
// The text of an issue in the question: nothing in it may hide a part of the question, or end the quotation on the issue.
// A sign that says something becomes one that no page draws: without its "<" a sentence says another thing.
const SIGNS = { '"': '\'', '<': '‹', '>': '›', '&': '+', '~': '-', '[': '(', ']': ')', '|': '/' };
const clean = (t) => plainly(String(t || '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/["<>&~[\]|]/g, (c) => SIGNS[c]).replace(/[`*\\]/g, ''));
const stop = (t) => clean(t).replace(/[.\s]+$/, '');

const DOES = { input: 'Your yes starts its build.', output: 'Your yes puts it into the main branch once its check is green.' };
const PART = { input: 'the design', output: 'the result' };
const ending = (n) => `To do it, type: yes ${n}. A yes does this and nothing else.`;
const ENDS = /To do it, type: yes (\d\d)\. A yes does this and nothing else\.$/;
const ASKED = /To do it, type: yes (\d\d)\./g;

// What the question says of one issue: a line of its own.
const says = (x) => [`Bless ${PART[x.tab]} of ${x.ref} (${stop(x.title)})?`, `What it brings: ${stop(x.outcome)}.`,
  ...x.also.map((t) => `${stop(t)}.`), ...x.questions.map((q) => `${q.id} asks: ${stop(q.text)}${/\?$/.test(stop(q.text)) ? '' : '.'} Your yes answers: ${stop(q.answer)}.`), DOES[x.tab]].join(' ');
function question(items, number) {
  if (!items.length || items.length > MOST) throw refuse(`the question names ${items.length} issues`, `at least one, and at most ${MOST}`, 'ask for the rest with a question of their own, or let the person tap them on the page');
  return [...items.map(says), ending(number)].join('\n\n');
}

// ---------- the record ----------

const textOf = (content) => {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((b) => (b.type === 'text' ? b.text : `(${b.type})`)).join('\n');
};
const kindOf = (x) => (x.origin || {}).kind;
const timed = (x) => !!(x.scheduledTaskId || x.scheduledFireId || x.turnOrigin === 'scheduled');
const untyped = (x) => !!(x.textNotTyped || x.mayNotBeTyped || (x.pastedContents && Object.keys(x.pastedContents).length));
// Who sent a row: 'person' with a sure sign, 'other' (another session, a notice, a timer), or 'unknown'. No page documents these fields: they were seen in the
// records of sessions, so a sign that is missing or new is no sign. `typed`: what the kind of the row shows for words that a person typed.
function sender(e, x, typed) {
  if (timed(e) || timed(x) || (kindOf(x) && kindOf(x) !== 'human')) return 'other';
  return kindOf(x) === 'human' && typed && !untyped(e) && !untyped(x) && Date.parse(e.timestamp) ? 'person' : 'unknown';
}
// The rows of the session itself, in their order: { who: person | other | unknown | agent | tool | queue, text, at }. One message of the agent may stand in
// several rows. Left out: what a subagent did, what the program wrote for itself, and the copy of another session.
// How the result of a tool begins that the person refused with words of their own.
const SPOKE = /^\s*The user (?:doesn.t|does not|did not|didn.t) want\b|^\s*(?:Error: )?.{0,300}\bthe user said:/is;
function talkOf(rows, session) {
  const out = [];
  for (const e of rows) {
    if (!e || e.isSidechain || (e.sessionId && e.sessionId !== session)) continue;
    const { content, id } = e.message || {}, a = e.attachment || {};
    if (e.type === 'assistant' && Array.isArray(content)) {
      const last = out.findLast((m) => m.who !== 'queue');
      const m = last && last.who === 'agent' && id && last.id === id ? last : { who: 'agent', id, text: '', works: false };
      if (m !== last) out.push(m);
      m.text = [m.text, ...content.filter((b) => b.type === 'text').map((b) => b.text)].filter(Boolean).join('\n');
      m.works = m.works || content.some((b) => b.type === 'tool_use');
    } else if (e.type === 'user' && Array.isArray(content) && content.some((b) => b.type === 'tool_result')) out.push({ who: content.some((b) => SPOKE.test(textOf(b.content))) ? 'unknown' : 'tool', text: JSON.stringify(content) });
    else if (e.type === 'user' && !e.isMeta && !e.isCompactSummary) out.push({ who: sender(e, e, e.turnOrigin === 'human' && ['sdk', 'typed'].includes(e.promptSource)), text: textOf(content), at: e.timestamp });
    else if (e.type === 'attachment' && a.type === 'queued_command') out.push({ who: sender(e, a, a.commandMode === 'prompt' && a.humanTurn === true), text: textOf(a.prompt), at: e.timestamp });
    else if (e.type === 'queue-operation') out.push({ who: 'queue', op: e.operation, text: textOf(e.content) });
  }
  return out;
}

// What still waits in the queue and came after the row `from`. A message is out once it was taken out by its text, or stands in the talk. One that is taken
// out with no word of which one it was is known only where nothing else waits.
function waiting(talk, from) {
  let list = [];
  talk.forEach((m, k) => {
    if (m.who === 'queue' && m.op === 'enqueue') list.push({ k, text: m.text });
    else if (m.who === 'queue' && m.op === 'popAll') list = [];
    else if (m.who === 'queue') { const j = m.text ? list.findIndex((x) => x.text === m.text) : list.length === 1 ? 0 : -1; if (j >= 0) list.splice(j, 1); }
    else if (['person', 'other', 'unknown'].includes(m.who)) list = list.filter((x) => !x.text || !m.text.includes(x.text));
  });
  return list.filter((x) => x.k > from);
}
// The last word of the person: whatever they send takes back what they said before, also where nothing says for sure that they typed it.
function lastWord(talk) {
  const i = talk.findLastIndex((m) => m.who === 'person' || m.who === 'unknown');
  if (i < 0) throw refuse('this session has no message that the person typed', 'their own word in the session that enters it', ASK);
  if (talk[i].who === 'unknown') throw refuse('the last message of this session has no sure sign that the person typed it', 'a message that they typed, and no tap, no paste and no word of a program', ASK);
  if (waiting(talk, talk.slice(0, i).findLastIndex((m) => m.who === 'agent')).length) {
    throw refuse('a message still waits in this session, and it may take the yes back', 'none after the yes', 'end your turn, read the message, and call again where it changes nothing');
  }
  return i;
}
const quoted = (t) => `"${clean(t).slice(0, 80)}"`;

const YES = /^(?:yes|ja),? +(\d\d)[.!]?$/i;
function yesIn(rows, session) {
  const talk = talkOf(rows, session), i = lastWord(talk), { text, at } = talk[i];
  const number = Number((YES.exec(text.trim()) || [])[1]);
  if (!number) throw refuse(`the last message of the person, ${quoted(text)}, is no yes with its number`, 'a message that is only "yes" and the number of the question', ASK);
  const from = talk.slice(0, i).findLastIndex((m) => m.who === 'agent');
  if (from < 0) throw refuse('no question stands before the yes', 'the question of chat_yes right before it', ASK);
  if (talk.slice(from + 1, i).some((m) => m.who === 'other' || m.who === 'unknown')) throw refuse('another message came between the question and the yes', 'the yes right after the question', ASK);
  const asked = plainly(talk[from].text), n = ENDS.exec(asked);
  if (!n || talk[from].works || !asked.startsWith('Bless ')) throw refuse('your last message before the yes is not the question of chat_yes', 'the question, alone in your last message, word for word', ASK);
  if (Number(n[1]) !== number) throw refuse(`the person says yes to ${number}, and the question asks for ${n[1]}`, 'the number of the question', ASK);
  const before = talk.slice(0, from).filter((m) => m.who === 'tool');
  return { number, words: clean(text), at, question: asked, gave: (mark) => before.some((m) => m.text.includes(mark)) };
}

function draw(rows, session, random = Math.random) {
  const used = new Set(talkOf(rows, session).flatMap((m) => [...m.text.matchAll(ASKED)].map((x) => Number(x[1]))));
  const all = Array.from({ length: TOP - LEAST + 1 }, (x, k) => LEAST + k), free = all.filter((n) => !used.has(n));
  const from = free.length ? free : all;
  return from[Math.floor(random() * from.length)];
}

// The whole message takes the yes back, and says nothing else: a question, a condition or a second issue that stays is no such word.
const REF = '(?:[\\w./-]*#)?\\d+', LIST = `${REF}(?:(?:,| and|, and| und) ${REF})*`;
const BACK = [`(?:i )?take back (?:my yes to )?${LIST}(?:,? please)?`, `(?:i )?take (?:my yes to )?${LIST} back(?:,? please)?`, `(?:ich )?(?:nimm|nehme|ziehe?) (?:mein ja zu )?${LIST} zurück(?:,? bitte)?`].map((x) => new RegExp(`^${x}[.!]?$`, 'i'));
function backIn(rows, session, refs) {
  const talk = talkOf(rows, session), { text, at } = talk[lastWord(talk)], t = plainly(text);
  // With the name of a project before it, a number is of that project alone.
  const names = (ref) => { const [repo, n] = ref.split('#'); return [...t.toLowerCase().matchAll(/([\w./-]*)#(\d+)\b|(?<![\w.#/-])(\d+)\b/g)].some((m) => (m[3] || m[2]) === n && (!m[1] || m[1] === repo.toLowerCase() || m[1] === repo.toLowerCase().split('/')[1])); };
  if (!BACK.some((x) => x.test(t)) || !refs.every(names)) throw refuse(`the last message of the person, ${quoted(text)}, does not take back the yes to ${refs.join(', ')}`, 'one like "take back #12" that names each issue, with no condition', 'ask them for it, or they tap Take back on the page');
  return { words: clean(text), at };
}

// Whether the record still has the signs by which this knows a typed message: { typed, unsure } of its messages that are no tool's and no program's.
function signsIn(rows, session) {
  const got = talkOf(rows, session).filter((m) => ['person', 'other', 'unknown'].includes(m.who));
  return { typed: got.filter((m) => m.who === 'person').length, unsure: got.filter((m) => m.who === 'unknown').length };
}

module.exports = { signsIn, MOST, LEAST, TOP, question, says, plainly, clean, draw, yesIn, backIn };
