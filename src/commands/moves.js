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
    const { plan } = await source.cardsFor(o);
    const c = plan.card(n);
    if (!c) throw new Error(`${typeof n === "number" ? "#" + n : n} is no open card or milestone of the repository; expected an open issue labelled as a card; remedy: check the number and --repo`);
    const role = o.as || null;
    const list = engine.moves(c, role, { plan, settings: values, role: role || 'agent' });
    if (o.json) {
      console.log(JSON.stringify({ number: n, title: c.title, state: c.state, marks: c.marks, moves: list }, null, 2));
      return 0;
    }
    console.log(`${plan.short(c.ref)} ${c.title}: ${c.state == null ? 'in no state (two state labels)' : c.state}`);
    if (!list.length) console.log('  No moves: it is at the end.');
    for (const m of list) {
      console.log(`  ${m.act}: -> ${m.to}, by ${m.by.join(', ')}${m.guard ? `; guard "${m.guard}" ${m.holds ? 'holds' : 'does not hold: ' + m.why}` : ''}${m.git ? `; Git: ${m.git}` : ''}`);
    }
    return 0;
  },
};
