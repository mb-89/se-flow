// `watch` and `start` (the start check, PLAN.md "How the work runs", step 4): `start <card>` starts the runner
// workflow for one card with an ask, and watches it; `watch --run <id|ask>` reads a run's state. Each waits up to
// --within minutes (start_check_min) while the run is on its way, and answers its state: queued, starting, started,
// claim-lost, api-closed, sign-in-refused, budget-out, released, stopped or done.
const crypto = require('crypto');
const args = require('../node/cli-args.js');
const github = require('../node/github.js');
const { repoOf } = require('../node/github-write.js');
const project = require('../node/project.js');
const runnerSettings = require('../node/runner/settings.js');
const rest = require('../node/runner/rest.js');
const w = require('../node/runner/watch.js');

function common(o) {
  const repo = repoOf(o.repo, process.env, o.dir).full;
  const settings = runnerSettings.load(process.env, project.load(o.dir).values);
  const within = o.within == null ? settings.start_check_min : Number(o.within);
  if (!(within >= 0)) throw new Error(`--within is "${o.within}"; expected minutes; remedy: --within 3, or leave it out for start_check_min`);
  return { repo, settings, within, gh: rest.door(repo, github.token(process.env)) };
}

function say(o, r) {
  if (o.json) console.log(JSON.stringify(r, null, 2));
  else console.log(`${r.card ? `#${r.card} ` : ''}${r.state}${r.model ? ` on ${r.model}` : ''}${r.why ? `: ${r.why}` : ''}${r.url ? `\n${r.url}` : ''}`);
  return 0;
}

const watch = {
  name: 'watch',
  tool: { input: { run: { type: 'string', description: 'The id of the run, or its ask, as start gave it.', sample: '<run or ask>' } }, needs: ['run'], args: (i) => ['--run', i.run] },
  async run(argv) {
    const o = args.parse(argv, ['run', 'repo', 'dir', 'within', 'json'], ['json']);
    if (!o.run || o.run === true) throw new Error('no run named; expected --run <run id or ask>; remedy: give the id or the ask of the start');
    const c = common(o);
    return say(o, await w.watch(c.gh, String(o.run), { within: c.within }));
  },
};

const start = {
  name: 'start',
  tool: { writes: 'the start of one run of the workflow flow-runner, which spends API credits', input: { card: args.CARD, lift: args.LIFT }, needs: ['card'], args: (i) => [i.card, ...(i.lift ? ['--lift'] : [])] },
  async run(argv) {
    const o = args.parse(argv, ['repo', 'dir', 'within', 'ask', 'ref', 'json', 'dry-run', 'lift'], ['json', 'dry-run', 'lift']);
    const card = args.number(o._[0]);
    if (typeof card !== 'number') throw new Error(`"${o._[0]}" names a card of another repository; expected its number in --repo; remedy: start <n> --repo <owner/name>`);
    const c = common(o);
    const ask = String(o.ask || crypto.randomBytes(4).toString('hex'));
    if (!/^[\w-]{4,40}$/.test(ask)) throw new Error(`--ask is "${ask}"; expected 4 to 40 letters, digits or dashes; remedy: leave it out for a fresh one`);
    const ref = o.ref || ((await c.gh.api('GET', `repos/${c.repo}`)) || {}).default_branch || 'main';
    return say(o, await w.start(c.gh, { card, ask, ref, dryRun: !!o['dry-run'], lift: !!o.lift, within: c.within }));
  },
};

module.exports = { watch, start };
