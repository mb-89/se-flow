// `look <card>` (SPEC R5.s): the second look at a design that says a person would notice nothing. Without --found it gives what to read:
// the design, and what a person of this project sees. With --found it writes the word of this agent on the card, with its evidence.
const act = require('../node/act.js');
const acts = require('../acts.js');
const rule = require('../design-rule.js');
const project = require('../node/project.js');
const { client } = require('../node/github-write.js');
const { CARD } = require('../node/cli-args.js');

const refuse = (cause, expected, remedy) => new Error(`${cause}; expected ${expected}; remedy: ${remedy}`);

module.exports = {
  name: 'look',
  tool: {
    writes: 'with found, one comment on the card: what this second agent found, and its evidence',
    input: {
      card: CARD,
      found: { type: 'string', enum: ['nothing', 'something'], description: 'What a person of the project would notice of it. Leave it out to get the design and what to look for.' },
      evidence: { type: 'string', description: 'With found: what you looked at, and why nobody notices it, or what they would notice.' },
    },
    needs: ['card'],
    args: (i) => [i.card, ...['found', 'evidence'].filter((k) => i[k]).map((k) => `--${k}=${i[k]}`)],
  },
  async run(args) {
    const a = act.parse(args, { found: 'nothing|something', evidence: 'text', repo: 'owner/name', 'dry-run': true, json: true });
    const n = act.numberOf(a._[0]);
    const { request } = client({ repo: a.repo });
    const card = acts.cardOf(await request('GET', `issues/${n}`));
    if (card.state !== 'wait-input') throw refuse(`#${n} is ${card.state || 'closed'}`, 'a design that waits', 'leave it, and go on with the next card');
    const { visible } = project.load().values;
    if (!a.found) {
      const out = { number: n, title: card.title, design: card.body, visible, ask: 'Look for something in this design that a person of the project would notice: a page, a text, a command, an output, a document, a rule, how something behaves for them. Think of what it leads to, not only of the files it names. In doubt it is something.', then: `look with card ${n}, found nothing or something, and evidence` };
      console.log(a.json ? JSON.stringify(out, null, 2) : `#${n} ${card.title}\n\n${out.ask}\nWhat a person sees here (the setting visible): ${visible || 'nothing is said'}\n\n${card.body}`);
      return 0;
    }
    if (!['nothing', 'something'].includes(a.found)) throw refuse(`--found is "${a.found}"`, 'nothing or something', 'say one of them');
    if (String(a.evidence || '').trim().length < 20) throw refuse('the evidence is missing', 'one or two sentences: what you looked at, and why nobody notices it, or what they would', 'give it with --evidence');
    const me = act.ownerHere();
    const author = rule.authorOf({ ...card, comments: await act.comments(request, n) });
    if (!me) throw refuse('nobody knows which session this is', 'a session or a run, for the look must come from another agent than the design', 'look from a cloud session');
    if (me === author) throw refuse(`${me} wrote this design itself`, 'another agent', 'leave it to the session that the round starts for it');
    const body = rule.lookRecord({ by: me, body: card.body, nothing: a.found === 'nothing', evidence: a.evidence });
    if (!a['dry-run']) await request('POST', `issues/${n}/comments`, { body: require('../answers.js').marked(body) });
    console.log(a.json ? JSON.stringify({ number: n, found: a.found, by: me, dry: !!a['dry-run'] }) : `Written: #${n}, ${a.found} (${me}).`);
    return 0;
  },
};
