// `provisional` (SPEC R5.w): the integrator's one command for the shared branch of provisional work (src/node/provisional.js).
const act = require('../node/act.js');
const project = require('../node/project.js');
const { client } = require('../node/github-write.js');
const { here, sync } = require('../node/provisional.js');
const { CARD } = require('../node/cli-args.js');

module.exports = {
  name: 'provisional',
  tool: {
    writes: 'the shared branch provisional_branch: the base comes in, handed-in work joins, what the person sent back goes out; and on an issue whose work somebody merged there by hand, its text, labels, branch and pull request: its decisions, for the review of the person',
    input: {
      commit: { type: 'string', description: 'A commit of the shared branch that names no issue, from the "loose" of an earlier answer; with card.' },
      card: { ...CARD, description: 'The issue that this commit is the work of.' },
    },
    args: (i) => ['--as', 'agent', ...(i.commit ? ['--commit', i.commit] : []), ...(i.card ? ['--card', i.card] : [])],
  },
  async run(args) {
    const a = act.parse(args, { commit: 'commit', card: 'n', as: 'role', repo: 'owner/name', 'dry-run': true, json: true });
    act.roleOf(a);
    const { runner_base: base, provisional, provisional_branch } = project.effective().values;
    if (provisional === 'off') throw new Error('the setting provisional is off, so nothing is built ahead; expected on, or the paths and groups where it is; remedy: write provisional: on in the project\'s settings');
    if (!a.commit !== !a.card) throw new Error('--commit and --card go together; expected both: a commit that names no issue, and its issue; remedy: node flow.html provisional --commit <commit> --card <n>');
    const { request, repo } = client({ repo: a.repo });
    const r = await sync(here(repo.full, { base, provisional_branch }), { request, repo: repo.full, name: a.commit ? { commit: a.commit, card: Number(a.card) } : null, dry: !!a['dry-run'] });
    if (a.json) { console.log(JSON.stringify(r, null, 2)); return 0; }
    console.log([a['dry-run'] ? 'Nothing written (--dry-run).' : '', ...r.did, r.live.length ? `On ${provisional_branch}, and not in ${base}:` : `Nothing on ${provisional_branch} waits for ${base}.`,
      ...r.live.map((x) => `  #${x.card} ${x.title} (${x.state})${x.first == null ? `: conflicts with ${base}` : x.first.length ? `: bless it together with ${x.first.map((n) => `#${n}`).join(', ')}` : ''}`),
      ...(r.loose.length ? ['It names no issue, so nobody reviews it and nothing on it goes further; say whose it is with --commit <commit> --card <n>:', ...r.loose.map((x) => `  ${x.commit.slice(0, 7)} ${x.subject} (${x.files.join(', ')})`)] : [])].filter(Boolean).join('\n'));
    return 0;
  },
};
