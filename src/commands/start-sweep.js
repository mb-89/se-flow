// `start-sweep <cards>` (SPEC R7.d): starts the workflow of the batch for the cards `propose` names (start.sweep). The
// sweeps run one after the other: while one waits or runs, no second one starts, for it may go on with the batch before it.
const args = require('../node/cli-args.js');
const github = require('../node/github.js');
const { repoOf } = require('../node/github-write.js');
const rest = require('../node/runner/rest.js');
const { WORKFLOWS } = require('../node/runner/workflows.js');

module.exports = {
  name: 'start-sweep',
  tool: {
    writes: 'the start of one run of the workflow flow-sweep, which spends API credits',
    input: { cards: { type: 'string', description: 'The issue numbers, separated by spaces: propose names them in start.sweep.', sample: '<cards>' }, lift: args.LIFT },
    needs: ['cards'],
    args: (i) => [i.cards, ...(i.lift ? ['--lift'] : [])],
  },
  async run(argv) {
    const o = args.parse(argv, ['repo', 'json', 'lift', 'dry-run'], ['json', 'lift', 'dry-run']);
    const cards = o._.join(' ').split(/[\s,]+/).filter(Boolean);
    const bad = cards.find((n) => !/^\d+$/.test(n));
    if (bad || !cards.length) throw new Error(`${bad ? `"${bad}" is no card number` : 'no card is named'}; expected issue numbers; remedy: start-sweep "12 14", as propose names them in start.sweep`);
    const repo = repoOf(o.repo).full;
    const gh = rest.door(repo, github.token());
    const going = (await gh.runs(WORKFLOWS.sweep.file, 20)).find((r) => r.status !== 'completed');
    if (going) throw new Error(`the sweep ${going.id} is ${going.status}; expected no other sweep; remedy: start this one once that has ended (node flow.html watch --run ${going.id})`);
    const inputs = { cards: cards.join(' '), ...(o.lift ? { lift: 'true' } : {}) };
    const out = { repo, workflow: WORKFLOWS.sweep.file, inputs, run: null, dry: !!o['dry-run'] };
    if (!out.dry) {
      const got = await gh.dispatch(out.workflow, ((await gh.api('GET', `repos/${repo}`)) || {}).default_branch || 'main', inputs);
      out.run = (got && (got.workflow_run_id || got.id)) || null;
    }
    console.log(o.json ? JSON.stringify(out, null, 2) : `${out.dry ? 'Would start' : 'Started'} one sweep of ${cards.length} card(s)${out.run ? `: run ${out.run}` : ''}.`);
    return 0;
  },
};
