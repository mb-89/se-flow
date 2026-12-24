// `unlink <card> --from <blocker>` (SPEC R3.e): takes away a "blocked by" link that is left over, because the base holds the work of the blocker already. Two agents
// must say so: the first call writes the proof and the reason on the card, and a call from another session takes the link away.
const act = require('../node/act.js');
const acts = require('../acts.js');
const answers = require('../answers.js');
const blockers = require('../blockers.js');
const project = require('../node/project.js');
const R = require('../ref.js');
const { called } = require('../named.js');
const { client } = require('../node/github-write.js');
const { CARD } = require('../node/cli-args.js');
const { proven } = require('./close.js');

const refuse = (cause, expected, remedy) => new Error(`${cause}; expected ${expected}; remedy: ${remedy}`);
const ASKS = ['wait-input', 'wait-output'];

module.exports = {
  name: 'unlink',
  tool: {
    writes: 'one comment on the card with the proof and the reason; the second agent\'s call also takes the link away',
    input: {
      card: CARD,
      from: { type: 'string', description: 'The number of the issue that the card waits for, and need not any more.', sample: '7' },
      commit: { type: 'string', description: 'The commit of the base that brought the work of that issue in.', sample: '<commit>' },
      files: { type: 'string', description: 'The files of that commit that are the work of that issue, separated by spaces.', sample: '<files>' },
      why: { type: 'string', description: 'Why the card can start without it, in one sentence. As the second agent: what you looked at yourself.' },
    },
    needs: ['card', 'from', 'commit', 'files', 'why'],
    args: (i) => [i.card, ...['from', 'commit', 'files', 'why'].map((k) => `--${k}=${i[k]}`)],
  },
  async run(args) {
    const a = act.parse(args, { from: 'issue', commit: 'sha', files: 'paths', why: 'text', repo: 'owner/name', 'dry-run': true, json: true });
    const [n, from] = [act.numberOf(a._[0]), act.numberOf(a.from)];
    const why = String(a.why || '').replace(/\s+/g, ' ').trim();
    if (why.length < 20) throw refuse('the reason is missing', 'one sentence: why the card can start without that issue', 'give it with --why');
    act.mayGoOut(why);
    const me = act.ownerHere();
    if (!me) throw refuse('nobody knows which session this is', 'a session or a run, for two agents must agree', 'call it from a cloud session');
    const { request, repo } = client({ repo: a.repo });
    const card = acts.cardOf(await request('GET', `issues/${n}`));
    if (!card.open) throw refuse(`#${n} is closed`, 'an open issue that waits', 'nothing: a closed issue waits for nobody');
    if (ASKS.includes(card.state)) throw refuse(`#${n} waits for an answer of the person`, 'an issue that they are not reading', 'wait for their answer, then do it');
    const link = (await request('GET', `issues/${n}/dependencies/blocked_by?per_page=100`)).find((i) => i.number === from && (!R.repoOfIssue(i) || R.repoOfIssue(i) === repo.full.toLowerCase()));
    if (!link) throw refuse(`#${n} has no link to #${from}`, 'an issue of this repository under "blocked by"', 'look on the page of the issue which links it has');
    if (link.state !== 'open') throw refuse(`#${from} is closed`, 'a link that holds the card up', 'nothing: a closed issue holds up none');
    const { commit } = await proven(request, acts.cardOf(link), { ...a, base: project.load().values.runner_base }, `node flow.html unlink ${n} --from ${from}`);
    const proof = `Commit ${commit.sha.slice(0, 7)} brought its work in. ${why}`;
    const first = blockers.unlinks(await act.comments(request, n)).filter((x) => x.from === from && !x.done).pop();
    if (first && first.by === me) throw refuse(`${me} has said it already`, 'a second agent, in another session', 'ask the integrator to have another session look');
    const text = first ? `This issue does not wait for ${called(acts.cardOf(link))} any more: two agents found that its work is in the base already. ${proof}`
      : `This issue may not need to wait for ${called(acts.cardOf(link))} any more: its work is in the base already. ${proof} A second agent looks before the link goes.`;
    if (!a['dry-run']) {
      // The link goes first: a comment that says so stands only where it is true.
      if (first) await request('DELETE', `issues/${n}/dependencies/blocked_by/${link.id}`);
      await request('POST', `issues/${n}/comments`, { body: answers.marked(`${text}${blockers.unlinkMark({ from, by: me, ...(first ? { done: true } : {}) })}`) });
    }
    console.log(a.json ? JSON.stringify({ number: n, from, done: !!first, by: me, dry: !!a['dry-run'] }) : first ? `#${n} does not wait for #${from} any more.` : `Written on #${n}. Another session must say the same, then the link to #${from} goes.`);
    return 0;
  },
};
