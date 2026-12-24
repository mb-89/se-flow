// `words <card>`: what became of the words that the person wrote with their yes to a result (SPEC R5.o). A yes "with changes" may ask for work on this
// result, for a new issue, for a talk, or for nothing, and no program knows which: the integrator says it, and the comment quotes both. It gives no yes:
// the person's stands, for the same text and the same commit. It also takes back a send-back that an older version of the tool wrote for such words.
const act = require('../node/act.js');
const acts = require('../acts.js');
const answers = require('../answers.js');
const merge = require('../merge.js');
const { unmarked } = require('../card.js');
const { client } = require('../node/github-write.js');
const { CARD } = require('../node/cli-args.js');

const refuse = (cause, expected, remedy) => new Error(`${cause}; expected ${expected}; remedy: ${remedy}`);

module.exports = {
  name: 'words',
  tool: {
    writes: 'a comment that quotes the words and what became of them; with work, the issue goes back to a worker',
    input: {
      card: CARD,
      became: { type: 'string', description: 'What became of each thing that they wrote: the new issue that takes it, the talk where it comes up, or that it asks for nothing. With work: what the worker does.', sample: '<what became of their words>' },
      work: { type: 'boolean', description: 'Their words ask for work on this result: it goes back to a worker, and the person reads it once more.' },
    },
    needs: ['card', 'became'],
    args: (i) => [i.card, '--became', i.became, ...(i.work ? ['--work'] : [])],
  },
  async run(args) {
    const a = act.parse(args, { became: 'text', work: true, repo: 'owner/name', 'dry-run': true, json: true });
    const n = act.numberOf(a._[0]);
    const became = unmarked(String(a.became || '')).replace(/\s+/g, ' ').trim();
    if (!became) throw refuse('nothing says what became of the words', 'a sentence for each thing that the person wrote', `node flow.html words ${n} --became "<text>"`);
    const { request } = client({ repo: a.repo });
    const card = { ...acts.cardOf(await request('GET', `issues/${n}`)), comments: await act.comments(request, n) };
    const words = merge.openWords(card);
    if (!words) throw refuse(`no words of the person wait on #${n}`, 'a yes with changes to its result, with the same text and nothing of a person since', `node flow.html moves ${n} says where it stands`);
    const over = card.state === 'done';
    const { yes } = merge.lastYes(card, over);
    if (card.state !== 'done' && a.work) {
      if (!a['dry-run']) await request('POST', `issues/${n}/comments`, { body: answers.marked(`${merge.ASKS}${became}\n\nThey wrote: "${words}"`) });
      return act.report({ number: n, to: null, dry: !!a['dry-run'], steps: [`POST issues/${n}/comments`] }, a.json, 'Said to the next worker');
    }
    if (card.state !== 'done') {
      const at = await request('GET', `git/ref/heads/${acts.branchOf(card)}`);
      if (!at.object.sha.startsWith(merge.blessedHead(card.comments) || '-')) throw refuse(`the branch of #${n} has changed since the yes`, 'the commit that they blessed', `a worker gets it: node flow.html words ${n} --became "<what is to do>" --work`);
    }
    const quoted = `The person blessed it with the words: "${words}"`;
    const out = a.work
      ? await act.run(n, 'merge fails', { text: `${quoted}\n\nWhat is to do: ${became}`, dry: a['dry-run'] }, { repoName: a.repo })
      : await act.run(n, 'yes stands', { text: `Your yes stands. It came with the words: "${words}"\n\nWhat became of them: ${became}`, stands: yes.c.id, over, dry: a['dry-run'] }, { repoName: a.repo });
    return act.report(out, a.json, a.work ? 'Sent back' : 'Settled');
  },
};
