// `retro` (SPEC R5.ab): how many designs and builds went in by the rule, and which of them the person changed afterwards; which choices of the agents they
// changed; and how the hand-ins ended, by model and by way. It only reads, and asks no model.
const act = require('../node/act.js');
const project = require('../node/project.js');
const rest = require('../node/runner/rest.js');
const { need } = require('../node/token.js');
const { repoOf } = require('../node/github-write.js');
const { retro } = require('../node/retro.js');

const FEW = 5; // a row with fewer says nothing about the next one
const usd = (x) => `$${x.toFixed(2)}`;
const WHAT = { input: 'design', output: 'build' };
const quoted = (w) => (w ? `; "${w}"` : '');

function decisionLines(d) {
  const of = (list, by, what) => list.filter((x) => x.by === by && (!what || x.tab === what)).length, s = d.by_session;
  return [`Decisions of the agents: you answered ${d.answered} of ${d.lines} line(s) one by one. You sent ${d.sent_back} back and commented ${d.commented} more.${s.answered ? ` Sessions entered ${s.answered} more for you: ${s.sent_back} sent back, ${s.commented} commented.` : ''} ${d.whole} went with an answer to the whole issue, and ${d.open} have no answer.`,
    ...d.rows.map((r) => `  #${r.card}, ${r.id} of the ${WHAT[r.tab]}: ${r.how} on ${r.at.slice(0, 10)}${r.by === 'session' ? ', entered by a session' : ''}${r.gone ? ', no longer in the text' : ''}${quoted(r.words)}`),
    `You sent ${of(d.issues, 'person')} whole designs and builds back, and sessions entered ${of(d.issues, 'session')} more for you.`];
}
const costWords = (r) => (r.priced ? `mean cost ${usd(r.mean_cost)}${r.priced < r.n ? ` of the ${r.priced} that name one` : ''}` : r.way === 'session' ? 'cost not known on GitHub' : 'no cost named');
// The rows of a table, and in one line those that say too little.
function rowsOf(list, key, tail = () => '') {
  const name = (r) => `${r.phase}, ${r[key]}, ${r.kind}: ${r.n}`, few = list.filter((r) => r.n < FEW);
  return [...list.filter((r) => r.n >= FEW).map((r) => `  ${name(r)}; ${Object.entries(r.ends).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k}`).join(', ')}${tail(r)}`),
    ...(few.length ? [`  Too few to compare: ${few.map((r) => name(r) + tail(r)).join(' | ')}`] : [])];
}
function outcomeLines(o) {
  return [`Hand-ins: ${o.handins.length}. By the model that was asked for (a session may have used another one):`,
    ...rowsOf(o.by_model, 'asked_for'),
    'By the way of the work. The ways had other issues at other times, so their costs are no fair comparison:',
    ...rowsOf(o.by_way, 'way', (r) => `; ${costWords(r)}`),
    `Tries of runs that handed nothing in cost ${usd(o.lost_cost)} more.`,
    `${new Set(o.fixed.map((f) => f.card)).size} of ${o.merged} merged builds have a recorded fix; ${o.with_corrects} of ${o.issues} issues say that they correct one.`,
    ...o.fixed.map((f) => `  #${f.card}: ${f.how === 'corrects' ? `corrected by #${f.by}` : 'opened again'}`)];
}

const words = (r) => [`The last ${r.days} days in ${r.repo}: ${r.designs} design(s) and ${r.builds} build(s) went in by the rule; you changed ${new Set(r.changed.map((c) => `${c.card} ${c.went}`)).size} of them afterwards. A second agent sent ${r.fixes} design(s) back to a worker.`,
  ...r.changed.map((c) => `  #${c.card}, a ${c.went}: ${c.how} on ${c.at.slice(0, 10)}; ${c.kind}`),
  `The setting by_rule is ${r.by_rule}. off, or paths and groups like "!src/api/ !group:ER1", lets the agents decide less, from the next round on.`,
  '', ...decisionLines(r.decisions), '', ...outcomeLines(r.outcomes)].join('\n');

module.exports = {
  words,
  name: 'retro',
  // As text: the list of all hand-ins is for a program, and too long for an agent.
  tool: { text: true, input: { days: { type: 'string', description: 'How many days back; without it 14.' } }, args: (i) => (i.days ? ['--days', i.days] : []) },
  async run(args) {
    const a = act.parse(args, { days: 'number', repo: 'owner/name', json: true });
    const days = Number(a.days || 14);
    if (!(days > 0)) throw new Error(`--days is "${a.days}"; expected a number over 0; remedy: --days 14`);
    const repo = repoOf(a.repo).full;
    const r = { repo, by_rule: project.load().values.by_rule, ...(await retro(rest.door(repo, need()).api, repo, { days })) };
    if (a.json) { console.log(JSON.stringify(r, null, 2)); return 0; }
    console.log(words(r));
    return 0;
  },
};
