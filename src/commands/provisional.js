// `provisional` (SPEC R5.z): the integrator's one command for the shared branch of provisional work (src/node/provisional.js).
const act = require('../node/act.js');
const project = require('../node/project.js');
const { client } = require('../node/github-write.js');
const { here, sync } = require('../node/provisional.js');

module.exports = {
  name: 'provisional',
  tool: {
    writes: 'the shared branch provisional_branch: the base comes in, handed-in work joins, what the person sent back goes out; and on an issue whose work somebody merged there by hand, its text, labels, branch and pull request: its decisions, for the review of the person',
    input: {}, args: () => ['--as', 'agent'],
  },
  async run(args) {
    const a = act.parse(args, { as: 'role', repo: 'owner/name', 'dry-run': true, json: true });
    act.roleOf(a);
    const { runner_base: base, provisional, provisional_branch } = project.effective().values;
    if (provisional === 'off') throw new Error('the setting provisional is off, so nothing is built ahead; expected on, or the paths and groups where it is; remedy: write provisional: on in the project\'s settings');
    const { request, repo } = client({ repo: a.repo });
    const r = await sync(here(repo.full, { base, provisional_branch }), { request, repo: repo.full, dry: !!a['dry-run'] });
    if (a.json) { console.log(JSON.stringify(r, null, 2)); return 0; }
    console.log([a['dry-run'] ? 'Nothing written (--dry-run).' : '', ...r.did, r.live.length ? `On ${provisional_branch}, and not in ${base}:` : `Nothing on ${provisional_branch} waits for ${base}.`,
      ...r.live.map((x) => `  #${x.card} ${x.title} (${x.state})${x.first == null ? `: conflicts with ${base}` : x.first.length ? `: bless it together with ${x.first.map((n) => `#${n}`).join(', ')}` : ''}`)].filter(Boolean).join('\n'));
    return 0;
  },
};
