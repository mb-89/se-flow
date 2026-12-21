// `pull --as <role>` (SPEC R3.a): the next card for the role and the chapters to deliver, or why there is none.
// It reads and answers; the claim is the writer's (card A3). `--all` gives the whole queue in order.
const args = require('../node/cli-args.js');
const source = require('../node/cards-source.js');
const project = require('../node/project.js');
const pull = require('../pull.js');

const KNOWN = ['as', 'queue', 'repo', 'fixture', 'dir', 'json', 'all', 'deeper'];

// The chapters a card delivers: those its push from the claimed state needs (design -> wait-input, build ->
// wait-output), by the template of its kind (card A3). A review delivers nothing.
function chapters(c, to) {
  const t = require('../template/index.js');
  const push = require('../engine.js').transitions.find((x) => x.act === 'push' && x.from === to);
  if (!push) return null;
  try {
    return t.due(t.kindOf(c.body) || 'work-item', push.to);
  } catch (e) {
    return null;
  }
}

function brief(c) {
  return { number: c.number, title: c.title, state: c.state, labels: c.labels, marks: c.marks, milestone: c.milestone, blockedBy: c.blockedBy, size: c.size };
}

function entry(x) {
  return Object.assign({ card: brief(x.card), move: x.move, chapters: chapters(x.card, x.move.to) }, { tiers: x.tiers, terms: x.terms, size: x.size, score: x.score });
}

module.exports = {
  name: 'pull',
  async run(argv) {
    const o = args.parse(argv, KNOWN, ['json', 'all', 'deeper']);
    if (!o.as) throw new Error('no role named; expected --as <role>; remedy: pull --as agent');
    const { values } = project.load(o.dir);
    const { plan, repo } = await source.cardsFor(o);
    const deeper = o.deeper === true ? 1 : Number(o.deeper || 0);
    const r = pull.pull({ role: o.as, queue: o.queue, plan, settings: values, deeper });
    const held = {};
    for (const h of r.held) held[h.held.id] = (held[h.held.id] || 0) + 1;
    const answer = {
      repo, role: r.role, queue: r.queue,
      next: r.next ? entry(r.next) : null,
      waiting: r.order.length,
      held,
      milestones: { current: plan.current, next: plan.next },
    };
    if (o.all) answer.order = r.order.map(entry);
    if (o.json) {
      console.log(JSON.stringify(answer, null, 2));
      return 0;
    }
    const line = (x, i) => `${String(i + 1).padStart(3)}. #${x.card.number} ${x.card.title}: ${x.move.act === 'review' ? 'review ' + x.card.state : `${x.move.from} -> ${x.move.to}`}`
      + ` (tiers ${Object.entries(x.tiers).map(([k, v]) => k + ' ' + v).join(', ')}; score ${x.score})`;
    if (!r.next) {
      const why = Object.entries(held).map(([k, n]) => `${n} held by ${k}`).join(', ');
      console.log(`No card for the ${r.role} in ${r.queue} among ${r.held.length} open issues${why ? ` (${why})` : ''}. Remedy: node flow.html why <card> names what holds one back.`);
      return 0;
    }
    const list = o.all ? r.order : [r.next];
    console.log(list.map(line).join('\n'));
    const ch = chapters(r.next.card, r.next.move.to);
    if (ch) console.log(`Deliver: ${ch.join(', ')}`);
    return 0;
  },
};
