// `moves <card>` (SPEC R8.a): where the card stands, the moves open from there, and who may make each.
const args = require('../node/cli-args.js');
const source = require('../node/cards-source.js');
const project = require('../node/project.js');
const engine = require('../engine.js');

module.exports = {
  name: 'moves',
  async run(argv) {
    const o = args.parse(argv, ['as', 'repo', 'fixture', 'dir', 'json'], ['json']);
    const n = args.number(o._[0]);
    const { values } = project.load(o.dir);
    const src = await source.cardFor(o, n);
    const { plan, card: c, linked } = src;
    const role = o.as || null;
    const list = engine.moves(c, role, { plan, planLinked: linked, settings: values, role: role || 'agent' });
    if (o.json) {
      console.log(JSON.stringify({ number: c.number, title: c.title, state: c.state, marks: c.marks, moves: list, ...source.gaps(src) }, null, 2));
      return 0;
    }
    console.log(`${plan.short(c.ref)} ${c.title}: ${c.state == null ? 'in no state (two state labels)' : c.state}`);
    if (!list.length) console.log('  No moves: it is at the end.');
    for (const m of list) {
      console.log(`  ${m.act}: -> ${m.to}, by ${m.by.join(', ')}${m.guard ? `; guard "${m.guard}" ${m.holds ? 'holds' : 'does not hold: ' + m.why}` : ''}${m.git ? `; Git: ${m.git}` : ''}`);
    }
    for (const l of source.incomplete(src)) console.log(l);
    return 0;
  },
};
