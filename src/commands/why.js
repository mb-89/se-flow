// `why <card>` (SPEC R8.a): which filter, guard or key keeps the card from being pulled now.
const args = require('../node/cli-args.js');
const source = require('../node/cards-source.js');
const project = require('../node/project.js');
const pull = require('../pull.js');

module.exports = {
  name: 'why',
  async run(argv) {
    const o = args.parse(argv, ['as', 'queue', 'repo', 'fixture', 'dir', 'json', 'deeper'], ['json', 'deeper']);
    const n = args.number(o._[0]);
    const { values } = project.load(o.dir);
    const { plan, repo, api } = await source.cardsFor(o);
    const c = plan.card(n);
    if ((o.as || 'agent') === 'runner' && c && !c.comments && c.commentCount) await require('../node/github.js').comments(repo, api, c);
    const deeper = o.deeper === true ? 1 : Number(o.deeper || 0);
    const r = pull.why(n, { role: o.as || 'agent', queue: o.queue, plan, settings: values, deeper });
    if (o.json) console.log(JSON.stringify(r, null, 2));
    else console.log(r.held ? `${plan.short(r.ref)} is held back by ${r.held.by} ${r.held.id}: ${r.why}` : r.why);
    return 0;
  },
};
