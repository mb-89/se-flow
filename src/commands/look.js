// `look <card>` (SPEC R5.aa, R5.ah): the second look at a design, or at a result that tells its story. Without --found
// it gives what to read. Where the text has a story, that is the first screen alone, until --retold says what it means
// to somebody who has read nothing else; then the whole text, and what a person of this project sees. With --found it writes the word of this agent on the card, with its evidence.
const { called } = require('../named.js');
const act = require('../node/act.js');
const acts = require('../acts.js');
const rule = require('../design-rule.js');
const story = require('../template/story.js');
const { TAB } = require('../template/bless.js');
const project = require('../node/project.js');
const { client } = require('../node/github-write.js');
const { CARD } = require('../node/cli-args.js');

const refuse = (cause, expected, remedy) => new Error(`${cause}; expected ${expected}; remedy: ${remedy}`);

const SEEN = 'Would the owner notice it? Look for something of the result that a person of the project would see: a page, a text, a command, an output, a document, a rule, how something behaves for them. Think of what it leads to, not only of the files it names. They would, or you doubt it: seen.';
const FITS = 'Does it still fit? The text can be older than what was decided and built since. Look up each file, command, issue and number that it names, on the base branch: is it there, and is it as the text says? Is an issue that it waits for closed as not planned? Does a comment add or take away work that the text does not have? Then: fix, with the sentence and what overtook it.';
const GAPS = 'Would a builder have to make something up? Look for each number, limit, unit, format, order and error case that they would choose, for two sentences that contradict, and for a promise that the named functions cannot keep. It counts only where the sources that the design names do not answer it, two careful builders could build different things, and somebody would notice. A small thing that is easy to turn round, such as a rare case or the form of a name, is no gap: the builder chooses, and the person reads the choice. Else: fix, with the sentence, what two builders would do, and the value that you would set.';
const RIGHT = 'Would the build be right? A poor name, a wrong idea, a missing case that nobody would see is no matter for the owner: fix, with what would be right. A matter of taste is no fix.';
const RETELL = 'This is all that the person reads before they bless. Read nothing else of the issue yet. Say in one or two sentences what changes for them, and what their yes does. What you cannot say, name.';
const TOLD = 'Did the first screen tell the truth? Compare what you said with the issue: does it change what you said, and nothing more that they would see or do? Does a choice of the agent, among its rows, change what they see or how they work? Then it is a question to them. Does Bless on a question take its advice, by the words of the question alone? Was there a word that you could not follow? Else: fix, with the line and what it would have to say.';
const asks = (body, tab) => { const told = story.has(body) ? [TOLD] : [], all = tab === 'output' ? [...told, FITS] : [...told, ...(rule.claims(body) ? [SEEN, FITS, GAPS, RIGHT] : [FITS, GAPS])]; return `${all.length} question${all.length > 1 ? 's' : ''}, apart.\n${all.map((q, i) => `${i + 1}. ${q}`).join('\n')}\nAt most three points, the heaviest first. Nothing found is a good answer: say so (nothing), and invent none.`; };

module.exports = {
  name: 'look',
  tool: {
    writes: 'with found, one comment on the card: what this second agent found, and its evidence',
    input: {
      card: CARD,
      found: { type: 'string', enum: Object.keys(rule.FOUND), description: 'nothing: nobody would notice it, and it is right. seen, only for a design that says that nobody notices it: a person would notice something of it, or you doubt it. fix: it is wrong or weak, something overtook it, or it has a gap: a worker gets it back with your evidence. Leave it out to get the design and what to look for.' },
      retold: { type: 'string', description: 'What changes for the person and what their yes does, in your own words, from the first screen alone. An issue with a story gives its text only with this.' },
      evidence: { type: 'string', description: 'With found: what you looked at; for seen what they would notice; for fix what is wrong, and what would be right.' },
    },
    needs: ['card'],
    args: (i) => [i.card, ...['found', 'evidence', 'retold'].filter((k) => i[k]).map((k) => `--${k}=${i[k]}`)],
  },
  async run(args) {
    const a = act.parse(args, { found: Object.keys(rule.FOUND).join('|'), evidence: 'text', retold: 'text', repo: 'owner/name', 'dry-run': true, json: true });
    const n = act.numberOf(a._[0]);
    const { request } = client({ repo: a.repo });
    const card = acts.cardOf(await request('GET', `issues/${n}`));
    const tab = TAB[card.state], told = story.has(card.body);
    if (tab !== 'input' && !(tab && told)) throw refuse(`#${n} is ${tab ? 'a result with no story' : card.state || 'closed'}`, 'a design that waits, or a result that waits and tells its story', 'leave it, and go on with the next card');
    const retold = String(a.retold || '').trim();
    if (told && retold.length < 20) {
      if (a.found) throw refuse('you did not say what its first screen means', 'one or two sentences, from the first screen alone', `node flow.html look ${n} gives that screen; say it with --retold, and give it again with --found`);
      const out = { number: n, first: story.firstScreen(card.body, tab === 'input' ? 'design' : card.marks.provisional ? 'both' : 'implementation'), ask: RETELL, then: `look with card ${n} and retold: it gives the rest` };
      console.log(a.json ? JSON.stringify(out, null, 2) : `${called(card)}\n\n${out.ask}\n\n${out.first}\n\nThen: ${out.then}`);
      return 0;
    }
    const { visible } = project.load().values;
    if (!a.found) {
      const { comments } = act.read(card, await act.comments(request, n));
      const out = { number: n, title: card.title, design: card.body, comments, visible, ask: asks(card.body, tab), then: `look with card ${n}, found (${Object.keys(rule.FOUND).join(', ')}) and evidence${told ? ', and the same retold' : ''}` };
      console.log(a.json ? JSON.stringify(out, null, 2) : `${called(card)}\n\n${out.ask}\nWhat a person sees here (the setting visible): ${visible || 'nothing is said'}\n\n${card.body}${comments.map((c) => `\n\n--- ${c.by}, ${c.at}\n${c.text}`).join('')}`);
      return 0;
    }
    if (!rule.FOUND[a.found]) throw refuse(`--found is "${a.found}"`, `one of ${Object.keys(rule.FOUND).join(', ')}`, 'say one of them');
    if (a.found === 'seen' && (tab === 'output' || !rule.claims(card.body))) throw refuse(`#${n} goes to the person anyway, for it does not say that nobody would notice it`, 'nothing or fix', 'leave what they will see to them');
    if (String(a.evidence || '').trim().length < 20) throw refuse('the evidence is missing', 'one or two sentences: what you looked at, and why nobody notices it, or what they would', 'give it with --evidence');
    act.mayGoOut(a.evidence);
    act.mayGoOut(retold);
    const me = act.ownerHere();
    const author = rule.authorOf({ ...card, comments: await act.comments(request, n) });
    if (!me) throw refuse('nobody knows which session this is', 'a session or a run, for the look must come from another agent than the design', 'look from a cloud session');
    if (me === author) throw refuse(`${me} wrote this itself`, 'another agent', 'leave it to the session that the round starts for it');
    const body = rule.lookRecord({ by: me, body: card.body, found: a.found, evidence: a.evidence, retold: told ? retold : '', tab });
    if (!a['dry-run']) await request('POST', `issues/${n}/comments`, { body: require('../answers.js').marked(body) });
    console.log(a.json ? JSON.stringify({ number: n, found: a.found, by: me, dry: !!a['dry-run'] }) : `Written: #${n}, ${a.found} (${me}).`);
    return 0;
  },
};
