// `chat-yes <card>...` (SPEC R5.ah): the yes that the person gives in the chat with the dispatcher.
//   (nothing more)   gives the question to ask with, and writes nothing
//   --said           enters the yes that the person typed after it
//   --back           takes a yes back on their typed word, before the merge
// What counts is judged in src/chat-yes.js, by the record that Claude Code keeps of this session (src/node/transcript.js), never by what the agent says.
// The question comes from here alone: its mark stands in the record as an answer of this tool, and it holds the text, the commit and the newest comment that
// the question was made from. So a question that was changed, or a yes to an older text, has no mark that fits.
'use strict';
const act = require('../node/act.js');
const acts = require('../acts.js');
const answers = require('../answers.js');
const bless = require('../template/bless.js');
const checks = require('../template/checks.js');
const chat = require('../chat-yes.js');
const merge = require('../merge.js');
const project = require('../node/project.js');
const provisional = require('../provisional.js');
const sha256 = require('../sha256.js');
const transcript = require('../node/transcript.js');
const { outcome } = require('../release-note.js');
const { client } = require('../node/github-write.js');

const refuse = (cause, expected, remedy) => new Error(`${cause}; expected ${expected}; remedy: ${remedy}`);
const PAGE = 'the person answers it on the page';
const THEN = 'Send "question" as your whole message, word for word, with nothing before or after it, and end your turn. Once they typed the yes with its number, call chat_yes again with the same cards and answers, and said. Anything else they say is no yes: answer it, and ask again.';

// The answers that the person wants to the open questions, where they are not the proposals: a line "OP1: text" each, with "#12 " before it where the call names several issues.
function answersOf(text, numbers) {
  const out = Object.fromEntries(numbers.map((n) => [n, {}]));
  for (const l of String(text || '').split('\n').map((x) => x.trim()).filter(Boolean)) {
    const m = /^(?:#(\d+)\s+)?([A-Za-z]+\d+):\s*(\S.*)$/.exec(l), n = m && (m[1] ? Number(m[1]) : numbers.length === 1 && numbers[0]);
    if (!m || !out[n]) throw refuse(`the answer "${l.slice(0, 80)}" names no question of these issues`, numbers.length > 1 ? 'a line like "#12 OP1: the blue one" for each' : 'a line like "OP1: the blue one" for each', 'write it so');
    if (/\p{Cf}/u.test(m[3])) throw refuse(`the answer to ${m[2]} has characters that nobody sees`, 'plain words', 'write it anew');
    out[n][m[2]] = m[3];
  }
  return out;
}

// What the question says of one issue, or why the chat cannot take a yes to it.
function itemOf(card, given) {
  const no = (why, expected = 'one that the question can say in full') => refuse(`${card.ref} ${why}`, expected, PAGE);
  const tab = bless.TAB[card.state];
  if (!card.open || !tab) throw refuse(`${card.ref} is ${card.open ? card.state || 'in no one state' : 'closed'}, and waits for no yes`, 'a design or a result that waits for the person', 'node flow.html waiting names those that do');
  if (provisional.is(card)) throw no('was built ahead of its yes, so the person reads its design, its decisions and its result together');
  if (!checks.isWorkItem(card.body) || checks.isStep(card.body)) throw no('is no work item');
  if (answers.newer(card.comments)) throw no('has a comment that takes the place of its text, and a yes would not cover it');
  const b = checks.bottomLine(checks.workItem(card.body), tab === 'input' ? 'design' : 'implementation');
  // A row that its worker marked for the person is read out; one that is not met, or that waits for somebody else, is no matter of one word.
  const ids = b.questions.map((q) => q.id), marked = (l) => l.important && (l.fact || l.kind === 'field' || !['no', 'partly', ''].includes(l.met || ''));
  const red = b.lines.filter((l) => l.colour === 'r' && !ids.includes(l.id) && !marked(l)).map((l) => l.id);
  if (red.length || b.loose.length) throw no(`has more that is open than its questions: ${red.concat(b.loose.map((l) => `a text under ${l.list}`)).join(', ')}`);
  const does = outcome(card.body);
  if (!does) throw no('has no sentence after "Outcome:"');
  const odd = Object.keys(given).filter((id) => !ids.includes(id));
  if (odd.length) throw refuse(`${card.ref} has no open question ${odd.join(', ')}`, ids.length ? `one of ${ids.join(', ')}` : 'no answer, for it asks nothing', 'leave it out');
  const questions = b.questions.map((q) => ({ id: q.id, text: q.text, answer: given[q.id] || q.proposal }));
  const open = questions.filter((q) => !String(q.answer || '').trim());
  if (open.length) throw refuse(`${card.ref} asks ${open.map((q) => q.id).join(', ')}, and names no proposal`, 'the answer of the person to it', 'ask them, and give their words in answers');
  const asks = merge.waitsFor(card.comments);
  if (asks && merge.waitsLong(card.comments)) throw no('waits with a question of several lines');
  const also = [...(asks ? [`It waits with this word for you: ${asks}`] : []), ...b.lines.filter((l) => marked(l) || (l.kind !== 'point' && l.met === 'partly')).map((l) => `${l.id}: ${String(l.question || '').trim()} ${[l.met, l.evidence || l.answer].filter(Boolean).join(': ')}`), ...b.deviations.map((d) => `It differs from what you blessed: ${d.text}`),
    ...(b.choices.length ? [`Its worker made ${b.choices.length} choice${b.choices.length > 1 ? 's' : ''} of its own, which stand${b.choices.length > 1 ? '' : 's'} on the page`] : [])];
  if ([card.title, does, ...questions.flatMap((q) => [q.text, q.answer]), ...also].some((t) => /~~/.test(t))) throw no('has words that are struck out');
  return { ref: card.ref, title: card.title, tab, outcome: does, questions, also };
}

// What the question of one issue was made from. The question holds its number, so the number is in it too.
const markOf = (card, given, refs, session, question) => sha256(JSON.stringify([session, refs, card.ref, card.state, sha256(card.body), merge.handedHead(card.comments), answers.last(card.comments), given, chat.plainly(question)]));

const when = (at) => { const d = new Date(at); return `${d.getUTCDate()} ${d.toLocaleString('en', { month: 'long', timeZone: 'UTC' })} ${d.getUTCFullYear()}, ${d.toISOString().slice(11, 16)} UTC`; };
const theirs = (what, got) => `${what}, entered by a session: "${got.words}", ${when(got.at)}.`;

async function enter(numbers, a, { request, repo, session, rows, owner, dry }) {
  const read = async (n) => {
    const issue = await request('GET', `issues/${n}`);
    if (issue.pull_request) throw refuse(`#${n} is a pull request`, 'an issue', 'give the number of the issue');
    const comments = await act.comments(request, n);
    return { ...acts.cardOf(issue), ref: `${repo.full.toLowerCase()}#${n}`, comments };
  };
  const cards = [];
  for (const n of numbers) cards.push(await read(n));
  const refs = cards.map((c) => c.ref), given = answersOf(a.answers, numbers);
  if (!a.said && !a.back) {
    const items = cards.map((c) => itemOf(c, given[c.number]));
    act.mayGoOut(...Object.values(given).flatMap(Object.values));
    const make = (number) => { const question = chat.question(items, number); return { question, marks: cards.map((c) => markOf(c, given[c.number], refs, session, question)) }; };
    // The same question asked again keeps its number, as long as nothing has changed.
    const told = JSON.stringify(rows.filter((r) => r.type === 'user'));
    for (let n = chat.LEAST; n <= chat.TOP; n += 1) { const got = make(n); if (got.marks.every((m) => told.includes(m))) return { ...got, then: THEN }; }
    return { ...make(chat.draw(rows, session)), then: THEN };
  }
  const got = a.back ? chat.backIn(rows, session, refs) : chat.yesIn(rows, session);
  const word = { session: owner, at: got.at };
  // The same word a second time writes nothing: it went in before, whole or up to a break.
  const had = (c) => { const r = answers.newest(c.comments); return !!r && !!r.chat && r.chat.session === owner && r.chat.at === got.at && (r.act === 'take-back') === !!a.back; };
  const name = a.back ? 'take back' : 'yes in the chat';
  const plans = cards.map((card) => {
    if (had(card)) return { card, already: true };
    if (a.back) {
      if (!card.open) throw refuse(`${card.ref} is merged or closed`, 'one that is not in yet', 'the person takes it out on the page, with two taps');
      const yes = merge.standingYes(card) || bless.heldYes(card.comments, card.state);
      if (yes && ((yes.chat || {}).at || yes.c.created_at) > got.at) throw refuse(`the yes on ${card.ref} is newer than the words that take it back`, 'words after that yes', 'ask the person whether this yes ends too');
      const opts = { role: 'dispatcher', chat: word, text: theirs('Taken back in the chat', got) };
      acts.steps(card, name, { ...opts, comments: card.comments });
      return { card, opts };
    }
    const mine = given[card.number];
    if (!got.gave(markOf(card, mine, refs, session, got.question))) throw refuse(`the question that the person said yes to is not one that this tool gave for ${card.ref} as it stands now`, 'the same cards and answers as in the question, and an issue that nobody changed or wrote on since', 'ask once more, with a new question of chat_yes');
    const item = itemOf(card, mine);
    const opts = { role: 'dispatcher', chat: word, bodySha: sha256(card.body), newest: answers.last(card.comments), notes: mine, lines: Object.fromEntries(item.questions.map((q) => [q.id, 'bless'])), text: `${theirs('Yes in the chat', got)}\n\nIt answers: "${chat.says(item)}"`, item };
    acts.steps(card, name, { ...opts, comments: card.comments });
    return { card, opts };
  });
  // The title and an edited comment stand in no mark: the question made anew has to be the one that they read.
  const now = plans.every((p) => p.opts && p.opts.item) && chat.plainly(chat.question(plans.map((p) => p.opts.item), got.number));
  if (now && now !== got.question) throw refuse('the question would read otherwise now', 'issues that nobody changed since the question', 'ask once more, with a new question of chat_yes');
  act.mayGoOut(...plans.filter((p) => p.opts).map((p) => p.opts.text));
  const out = [];
  for (const p of plans) {
    try {
      const left = p.already ? acts.leftOf(p.card, name) : null;
      if (left && !dry) await acts.perform(left.steps, request);
      const r = left || await act.run(p.card.number, name, { ...p.opts, dry }, { request, repo });
      out.push({ ref: p.card.ref, to: r.to, already: !!p.already });
    } catch (e) {
      e.message += `${out.length ? `\nWritten before that: ${out.map((x) => x.ref).join(', ')}` : ''}\nThe same call again goes on from there`;
      throw e;
    }
  }
  const DOES = { 'input-blessed': 'the design has your yes, and its build starts with the next round', done: 'the result has your yes, and goes in once its check is green', 'wait-input': 'the design waits for you again', 'wait-output': 'nothing of it goes in, and it waits for you again' };
  return { cards: out, says: out.map((x) => `${x.ref}: ${x.already ? 'done before; ' : ''}${DOES[x.to] || x.to}.`).join('\n'), dry: !!dry };
}

// `env`, `request`, `sleep`: for a test.
async function work(args, { env = process.env, request, repo, sleep = (ms) => new Promise((ok) => setTimeout(ok, ms)) } = {}) {
  const a = act.parse(args, { answers: 'OP1: text', said: true, back: true, repo: 'owner/name', 'dry-run': true, json: true });
  const numbers = [...new Set(a._.flatMap((x) => String(x).split(/[\s,]+/)).filter(Boolean).map(act.numberOf))];
  if (!numbers.length || numbers.length > chat.MOST) throw refuse(`the call names ${numbers.length} issues`, `one to ${chat.MOST}`, 'name the issues that the question is about; for more, the person taps on the page');
  if (a.said && a.back) throw refuse('said and back stand together', 'one of the two', 'say whether they said yes, or took it back');
  const io = request ? { request, repo } : client({ repo: a.repo, env });
  // The main branch alone says whether it is open: no variable, and no copy of an agent.
  if ((await project.there((p) => io.request('GET', p))).chat_yes !== 'on') throw refuse('a yes in the chat does not count in this project', 'the setting chat_yes: on, on its main branch', 'the person taps Bless on the page; only they open the chat for it, and no agent does it for them');
  const go = () => { const { session, rows } = transcript.here(env); return enter(numbers, a, { ...io, session, rows, owner: act.ownerHere(env), dry: a['dry-run'] }); };
  try { return { a, out: await go() }; } catch (e) {
    // The newest row may come a moment late. What was written already is found by the second look.
    if (!(a.said || a.back) || /GitHub/.test(e.message)) throw e;
    await sleep(1000);
    return { a, out: await go() };
  }
}

module.exports = {
  name: 'chat-yes',
  work,
  tool: {
    writes: 'nothing without said or back; else a comment with the words of the person, and the labels of the issue, as their tap on the page does',
    input: {
      cards: { type: 'string', description: 'The numbers of one to five issues, with spaces between them.', sample: '<n>' },
      answers: { type: 'string', description: 'Only where the person wants another answer to an open question than its proposal: a line "OP1: <their answer>" each, with "#<number> " before it where you name several issues. Without it the question says the proposals.' },
      said: { type: 'boolean', description: 'They typed the yes with the number of the question. The tool looks into the record of this session, and refuses where it is not there.' },
      back: { type: 'boolean', description: 'They typed that they take the yes to these issues back.' },
    },
    needs: ['cards'],
    args: (i) => [...i.cards.split(/[\s,]+/).filter(Boolean), ...(i.answers ? [`--answers=${i.answers}`] : []), ...(i.said ? ['--said'] : []), ...(i.back ? ['--back'] : [])],
  },
  async run(args) {
    const { a, out } = await work(args);
    if (a.json) console.log(JSON.stringify(out, null, 2));
    else console.log(out.question ? `${out.question}\n\n(${out.then})` : `${out.dry ? 'Passes; nothing written (--dry-run). It would be so:\n' : ''}${out.says}`);
    return 0;
  },
};
