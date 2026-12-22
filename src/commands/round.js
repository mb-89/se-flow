// `round` (SPEC R6.g): one round of the integrator (src/node/round.js).
const args = require('../node/cli-args.js');
const github = require('../node/github.js');
const project = require('../node/project.js');
const rest = require('../node/runner/rest.js');
const settingsOf = require('../node/runner/settings.js');
const { ownerHere } = require('../node/act.js');
const { repoOf } = require('../node/github-write.js');
const { real } = require('../node/runner/deps.js');
const signIn = require('../node/runner/sign-in.js');
const { round, storeOf } = require('../node/round.js');

const pairs = (what) => ({ type: 'string', description: `${what}, each as <card>=<session id>, separated by spaces.` });

module.exports = {
  name: 'round',
  tool: {
    writes: 'on a card whose claim it ends, a comment and its labels; and starts of the project\'s workflows: runs of flow-runner and flow-sweep, which spend API credits, at most max_workers at once and within day_budget_usd in 24 hours, and flow-merge, which merges the outputs that have their yes',
    input: { started: pairs('The sessions you started since the last round'), ended: pairs('The sessions of the last answer\'s look that you looked at and that have ended: their claims end'), again: { type: 'string', description: 'Cards of the last answer\'s released whose cause is gone, by their numbers, separated by spaces: they may start again. Say it once: it counts until a worker claims the card.' }, lift: args.LIFT },
    args: (i) => [...['started', 'ended', 'again'].filter((k) => i[k]).map((k) => `--${k}=${i[k]}`), ...(i.lift ? ['--lift'] : [])],
  },
  async run(argv) {
    const o = args.parse(argv, ['repo', 'dir', 'json', 'lift', 'started', 'ended', 'again'], ['json', 'lift']);
    const repo = repoOf(o.repo, process.env, o.dir).full;
    const gh = rest.door(repo, github.token());
    const { root, values } = project.load(o.dir);
    const r = await round({
      repo, gh, deps: real(), store: storeOf(repo), me: ownerHere().replace(/^session:/, '') || '<your session id>', lift: !!o.lift, started: o.started, ended: o.ended, again: o.again,
      ref: ((await gh.api('GET', `repos/${repo}`)) || {}).default_branch || 'main', settings: settingsOf.load(process.env, values), wrote: signIn.read(root),
    });
    if (o.json) { console.log(JSON.stringify(r, null, 2)); return 0; }
    console.log([...r.did, ...r.start.map((x) => `Start a session: ${x.title}, on ${x.model}; ${x.why}`), ...r.look.map((x) => `Look at ${x.session}: ${x.why}`), ...r.released.map((x) => `Given back: #${x.card}: ${x.why}`), ...r.tell.map((t) => `Tell the person: ${t}`), r.waits, r.idle ? `No work waits in ${repo}.` : ''].filter(Boolean).join('\n') || 'Nothing to do for a session.');
    return 0;
  },
};
