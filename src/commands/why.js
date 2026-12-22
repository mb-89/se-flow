// `why <card>` (SPEC R8.a): which filter, guard or key keeps the card from being pulled now. A filter or a guard needs the
// card and its blockers; the place of a card that nothing holds, and the depth, need the whole plan (pull.needsWhole).
const args = require('../node/cli-args.js');
const source = require('../node/cards-source.js');
const project = require('../node/project.js');
const pull = require('../pull.js');

module.exports = {
  name: 'why',
  tool: { input: { card: args.CARD }, needs: ['card'], args: (i) => [i.card] },
  async run(argv) {
    const o = args.parse(argv, ['as', 'queue', 'repo', 'fixture', 'dir', 'json', 'deeper'], ['json', 'deeper']);
    const n = args.number(o._[0]);
    const { values } = project.load(o.dir);
    const one = await source.cardFor(o, n);
    const deeper = o.deeper === true ? 1 : Number(o.deeper || 0);
    const why = ({ plan }) => pull.why(n, { role: o.as || 'agent', queue: o.queue, plan, settings: values, deeper });
    let src = one;
    let r = why(one);
    if (pull.needsWhole(r.held)) {
      src = await one.whole();
      r = why(src);
    }
    if (o.json) console.log(JSON.stringify(Object.assign(r, source.gaps(src)), null, 2));
    else console.log([r.held ? `${one.plan.short(r.ref)} is held back by ${r.held.by} ${r.held.id}: ${r.why}` : r.why, ...source.incomplete(src)].join('\n'));
    return 0;
  },
};
