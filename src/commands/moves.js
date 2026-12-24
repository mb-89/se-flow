// `moves <card>` (SPEC R8.a): where the card stands, the moves open from there, and who may make each.
const args = require('../node/cli-args.js');
const source = require('../node/cards-source.js');
const project = require('../node/project.js');
const engine = require('../engine.js');
const pull = require('../pull.js');
const { here } = require('../node/local/here.js');
const { said } = require('../node/local/words.js');

// The moves of one card. The card and its blockers answer each guard but one: whether a design may start hangs on how
// many cards wait for the person (SPEC R6.b, R6.d). Where that decides, the whole plan answers.
async function look(one, role, settings) {
  const at = ({ card, plan, linked }) => engine.moves(card, role, { plan, planLinked: linked, settings, role: role || 'agent' });
  const list = at(one);
  const design = list.some((m) => m.act === 'pull' && m.to === 'design');
  if (!design || !pull.needsWhole(pull.held(one.card, { plan: one.plan, settings, role: role || 'agent', queue: 'work' }))) return { src: one, list };
  const src = await one.whole();
  return { src, list: at({ card: src.plan.card(one.card.ref), plan: src.plan, linked: one.linked }) };
}

module.exports = {
  name: 'moves',
  tool: { input: { card: args.CARD }, needs: ['card'], args: (i) => [i.card] },
  look,
  async run(argv) {
    const o = args.parse(argv, ['as', 'repo', 'fixture', 'dir', 'json'], ['json']);
    const n = args.number(o._[0]);
    const { values } = project.load(o.dir);
    const one = await source.cardFor(o, n);
    const { plan, card: c } = one;
    const { src, list } = await look(one, o.as || null, values);
    if (!o.fixture && here(o.dir)) for (const m of list) if (m.git) m.git = said(m.git);
    if (o.json) {
      console.log(JSON.stringify({ number: c.number, title: c.title, state: c.state, marks: c.marks, moves: list, ...source.gaps(src) }, null, 2));
      return 0;
    }
    console.log(`${plan.short(c.ref)} ${c.title}: ${c.kind === 'milestone' ? 'a milestone, which has no state: it is met when all it waits for is done' : c.state == null ? 'in no state (two state labels)' : c.state}`);
    if (!list.length && c.kind !== 'milestone') console.log(c.state == null ? `  A move was cut short; remedy: ${engine.cutText(c)}.` : '  No moves: it is at the end.');
    for (const m of list) {
      console.log(`  ${m.act}: -> ${m.to}, by ${m.by.join(', ')}${m.guard ? `; guard "${m.guard}" ${m.holds ? 'holds' : 'does not hold: ' + m.why}` : ''}${m.git ? `; Git: ${m.git}` : ''}`);
    }
    if (list.some((m) => m.act === 'pull')) console.log(`  What keeps it from being pulled: node flow.html help ${plan.short(c.ref)}`);
    for (const l of source.incomplete(src)) console.log(l);
    return 0;
  },
};
