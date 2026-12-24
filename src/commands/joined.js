// `joined <card>` (SPEC R5.af): hands an output in again that waits for the person, after somebody joined the base into its branch to end a
// conflict. The text and the state of the card stay. The new hand-in names the new commit, so the yes that comes is for it, and
// names the files that git did not join by itself. A branch with more than joins goes back through a worker.
const act = require('../node/act.js');
const acts = require('../acts.js');
const answers = require('../answers.js');
const merge = require('../merge.js');
const project = require('../node/project.js');
const { unmarked } = require('../card.js');
const { repository } = require('../node/repository.js');
const { client } = require('../node/github-write.js');
const { CARD } = require('../node/cli-args.js');

const refuse = (cause, expected, remedy) => new Error(`${cause}; expected ${expected}; remedy: ${remedy}`);
const short = (c) => c.slice(0, 7);

module.exports = {
  name: 'joined',
  tool: {
    writes: 'one comment on the card, its new hand-in; no text and no state of the card changes',
    input: { card: CARD, how: { type: 'string', description: 'How you solved the conflict, in one or two sentences, for the person reads it before their yes.' } },
    needs: ['card', 'how'],
    args: (i) => [i.card, `--how=${i.how}`],
  },
  async run(args, git = null) {
    const a = act.parse(args, { how: 'text', repo: 'owner/name', 'dry-run': true, json: true });
    const n = act.numberOf(a._[0]);
    const how = unmarked(String(a.how || '').trim());
    if (how.length < 10) throw refuse('it does not say how the conflict was solved', 'one or two sentences', 'give them with --how');
    act.mayGoOut(how);
    const { request, repo: at } = client({ repo: a.repo });
    const card = { ...acts.cardOf(await request('GET', `issues/${n}`)), comments: await act.comments(request, n) };
    if (card.state !== 'wait-output') throw refuse(`#${n} is ${card.state || 'closed'}`, 'an output that waits for the person', `node flow.html moves ${n} says where it stands; a build goes in with push`);
    const base = project.load().values.runner_base;
    const repo = git || repository({ tree: process.env.FLOW_PROJECT || '.', repo: at.full });
    await repo.fetch();
    const branch = acts.branchOf(card);
    const [tip, had, main] = [repo.tip(branch), merge.handedHead(card.comments), repo.tip(base)];
    if (!tip || !had) throw refuse(!tip ? `there is no branch ${branch}` : `no hand-in of #${n} names its commit`, 'an output with its branch', 'let a worker hand it in');
    if (tip.startsWith(had)) throw refuse(`${branch} is at ${short(had)}, the commit of its hand-in`, `a join with ${base} on GitHub`, 'push the join first');
    const more = repo.beside(tip, had, main);
    if (more.length) throw refuse(`${branch} has more than joins with ${base} since its hand-in: ${more.map(short).join(', ')}`, 'joins alone, for the person has read the rest', 'ask the person to send it back, so that a worker hands it in');
    const files = repo.byHand(had, tip, main).map((f) => f.file);
    const some = files.slice(0, 10).map((f) => `\`${f.replace(/[`<>]/g, '')}\``).join(', ') + (files.length > 10 ? ` and ${files.length - 10} more` : '');
    const text = `Handed in (wait-output). Its branch has the newest \`${base}\` now, and what you read here has not changed. ${files.length ? `Joined by hand: ${some}. ${how}` : 'Git joined it by itself.'}${merge.headMark(tip)}`;
    if (!a['dry-run']) await request('POST', `issues/${n}/comments`, { body: answers.marked(text) });
    console.log(a.json ? JSON.stringify({ number: n, head: tip, byHand: files, dry: !!a['dry-run'] }, null, 2) : `#${n} is handed in at ${short(tip)}${files.length ? `, joined by hand in ${files.join(', ')}` : ''}.`);
    return 0;
  },
};
