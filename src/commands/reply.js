// `reply <card>` (SPEC R5.af): an agent answers a plain comment of the person on a card that waits for them, or the notes that they wrote with their yes to an output. The person reads it at the top of
// the card, and answers there as before. It changes nothing: not the text of the card, and not its state.
const { called } = require('../named.js');
const act = require('../node/act.js');
const acts = require('../acts.js');
const answers = require('../answers.js');
const said = require('../said.js');
const { unmarked } = require('../card.js');
const { client } = require('../node/github-write.js');
const { CARD } = require('../node/cli-args.js');

const refuse = (cause, expected, remedy) => new Error(`${cause}; expected ${expected}; remedy: ${remedy}`);
const MOST = 1500;

module.exports = {
  name: 'reply',
  tool: {
    writes: 'one comment on the card, which the person reads at its top; no text and no state of the card changes',
    input: { card: CARD, text: { type: 'string', description: 'The answer to what the person wrote, a comment or notes on lines: the answer first, in one sentence, then at most five more. It names each noted line, with the number of its new issue or with the answer. Leave it out to get their words and the card.' } },
    needs: ['card'],
    args: (i) => [i.card, ...(i.text ? [`--text=${i.text}`] : [])],
  },
  async run(args) {
    const a = act.parse(args, { text: 'text', repo: 'owner/name', 'dry-run': true, json: true });
    const n = act.numberOf(a._[0]);
    const { request } = client({ repo: a.repo });
    const card = { ...acts.cardOf(await request('GET', `issues/${n}`)), comments: await act.comments(request, n) };
    const asks = said.unanswered(card);
    const disliked = said.disliked(card);
    const notes = said.noted(card).map(({ id, note }) => ({ line: id, note }));
    if (!asks && !notes.length && !disliked.length) throw refuse(`no word of the person waits for an answer on #${n}`, 'a card with a comment of theirs, with notes on an output that they blessed, or with words under "Done without you", that nobody has answered', 'leave it, and go on with the next card');
    if (a.text === undefined) {
      const out = { number: n, title: card.title, state: card.state, ...(disliked.length ? { disliked } : asks ? { comment: asks.body } : {}), ...(notes.length ? { notes } : {}), card: card.body, then: `reply with card ${n} and text` };
      console.log(a.json ? JSON.stringify(out, null, 2) : `${called(card)}: ${card.state}\n\nThe person wrote:\n${[!disliked.length && asks && asks.body, ...disliked.map((x) => `They do not like ${x.about ? `the decision "${x.about}"` : 'what was done without them'}: ${x.words}`), ...notes.map((x) => `On ${x.line}, with their yes: ${x.note}`)].filter(Boolean).join('\n')}\n\nThe card:\n${card.body}`);
      return 0;
    }
    const text = unmarked(String(a.text).trim());
    if (text.length < 10 || text.length > MOST) throw refuse(`the answer has ${text.length} letters`, `10 to ${MOST}, for the person reads it on a phone`, 'say the answer in one sentence, then what it rests on');
    const left = notes.filter((x) => !new RegExp(`\\b${x.line}\\b`).test(text)).map((x) => x.line);
    if (left.length) throw refuse(`the answer says nothing of ${left.join(', ')}`, 'each line that they wrote a note on, with the number of its new issue or with the answer', 'name each line');
    act.mayGoOut(text);
    if (!a['dry-run']) await request('POST', `issues/${n}/comments`, { body: answers.marked(`${said.ANSWER}${text}`) });
    console.log(a.json ? JSON.stringify({ number: n, dry: !!a['dry-run'] }) : `Written on #${n}.`);
    return 0;
  },
};
