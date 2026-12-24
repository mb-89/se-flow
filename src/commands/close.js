// `close <card>`: closes a card whose work the base holds already (SPEC R5.o), where the merge cannot prove it by itself. The proof is a
// must: a commit of the base, and the files of it that are the card's work. It gives no yes: the person's yes to the output comes
// first, and their word stays what it is. A yes "with changes" is one too, once nothing of what they wrote is left to do: `changes` says what became of it,
// and the proof quotes both.
const act = require('../node/act.js');
const acts = require('../acts.js');
const answers = require('../answers.js');
const merge = require('../merge.js');
const bless = require('../template/bless.js');
const checks = require('../template/checks.js');
const project = require('../node/project.js');
const { moved } = require('../moved.js');
const { client } = require('../node/github-write.js');
const { CARD } = require('../node/cli-args.js');

const refuse = (cause, expected, remedy) => new Error(`${cause}; expected ${expected}; remedy: ${remedy}`);

// Gives the files that count by a move alone. Refuses where none of the files is the work of the card: in its `where`, or at the place to which such a file was moved since.
async function mustBeIts(request, card, files, base) {
  const where = checks.listOf(checks.workItem(card.body).front.where || []).map(String);
  const its = (places) => files.some((f) => checks.inWhere(f, places));
  if (!where.length || its(where)) return [];
  const now = await moved(request, where, { base, since: card.createdAt });
  if (!its(now)) throw refuse(`none of the files is in the card's where (${where.join(', ')})${now.length ? `, which GitHub sees moved to ${now.slice(0, 5).join(', ')}` : ''}`, 'at least one that is', 'look whether it is the work of another card');
  return files.filter((f) => checks.inWhere(f, now));
}

// The proof that the base holds the work of a card: { commit, files, now }, now the files that count by a move alone; or it refuses.
async function proven(request, card, { commit: named, files: list, base }, again) {
  const files = String(list || '').split(/\s+/).filter(Boolean);
  if (!/^[0-9a-f]{7,40}$/.test(named || '') || !files.length) throw refuse('the proof is missing', 'a commit of the base and the files of it that are the work', `${again} --commit <sha> --files "<path> <path>"`);
  const commit = await request('GET', `commits/${named}`);
  const way = await request('GET', `compare/${commit.sha}...${encodeURIComponent(base)}`);
  if (!['ahead', 'identical'].includes(way.status)) throw refuse(`${named} is no commit of ${base}`, `one that ${base} holds`, 'name the commit that brought the work in');
  const its = (commit.files || []).map((f) => f.filename);
  const not = files.filter((f) => !its.includes(f));
  if (not.length) throw refuse(`${named} does not change ${not.join(', ')}`, `files of ${its.slice(0, 10).join(', ') || 'it, and it changes none'}`, 'name files that it changes');
  const now = await mustBeIts(request, card, files, base);
  return { commit, files, now };
}

module.exports = {
  proven,
  mustBeIts,
  name: 'close',
  tool: {
    writes: 'a comment with the proof, and the closing of the card',
    input: {
      card: CARD,
      commit: { type: 'string', description: 'The commit of the base that brought the work in.', sample: '<commit>' },
      files: { type: 'string', description: 'The files of that commit that are the work of the card, separated by spaces.', sample: '<files>' },
      changes: { type: 'string', description: 'Only where their yes came with changes: what became of each thing that they asked for, or that they asked for none. Something is left to do? Then do not close it.', sample: '<what became of their words>' },
    },
    needs: ['card', 'commit', 'files'],
    args: (i) => [i.card, '--commit', i.commit, '--files', i.files, ...(i.changes ? ['--changes', i.changes] : [])],
  },
  async run(args) {
    const a = act.parse(args, { commit: 'sha', files: 'paths', changes: 'text', repo: 'owner/name', 'dry-run': true, json: true });
    const n = act.numberOf(a._[0]);
    const files = String(a.files || '').split(/\s+/).filter(Boolean);
    const again = `node flow.html close ${n}`;
    const { request } = client({ repo: a.repo });
    const base = project.load().values.runner_base;
    const card = acts.cardOf(await request('GET', `issues/${n}`));
    const yes = answers.newest(await act.comments(request, n));
    if (card.state !== 'done' || !yes || yes.integrator || yes.tab !== 'output' || !['bless', 'bless-with-changes'].includes(yes.act) || !answers.heard(yes, n) || !bless.standsFor(card.body, yes)) throw refuse(`#${n} has no yes that stands for its output`, 'the yes of the person first', 'tell them what the proof is; their yes comes on the page');
    const words = yes.act === 'bless-with-changes' ? merge.wordsOf(yes).slice(0, 300) : '';
    const became = String(a.changes || '').trim();
    if (words && !became) throw refuse(`the person blessed #${n} with these words: "${words}"`, 'what became of them', `node flow.html close ${n} --commit ${a.commit} --files "${files.join(' ')}" --changes "<what was done, or that they ask for no change>"; something is left to do? then leave it open: the merge gives it to a worker`);
    const { commit, now } = await proven(request, card, { ...a, base }, again);
    const by = act.ownerHere() || 'hand';
    const text = `Closed by ${by}: its work is in \`${base}\` already. The proof: commit ${commit.sha.slice(0, 7)} changes ${files.map((f) => `\`${f}\``).join(', ')}.${now.length ? ` GitHub sees ${now.map((f) => `\`${f}\``).join(', ')} as moved from a file that the card names.` : ''} The person's yes to the output stands.${words ? ` It came with the words: "${words}" What became of them: ${became}` : ''}`;
    const out = await act.run(n, 'merge', { text, dry: a['dry-run'] }, { repoName: a.repo });
    return act.report(out, a.json, 'Closed');
  },
};
