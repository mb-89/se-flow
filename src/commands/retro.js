// `retro` (SPEC R5.ab): how many designs and builds went in without the person, by the rule or by a second agent, and which of them they changed afterwards.
const act = require('../node/act.js');
const project = require('../node/project.js');
const rest = require('../node/runner/rest.js');
const { need } = require('../node/token.js');
const { repoOf } = require('../node/github-write.js');
const { count } = require('../node/retro.js');

module.exports = {
  name: 'retro',
  tool: { input: { days: { type: 'string', description: 'How many days back; without it 14.' } }, args: (i) => (i.days ? ['--days', i.days] : []) },
  async run(args) {
    const a = act.parse(args, { days: 'number', repo: 'owner/name', json: true });
    const days = Number(a.days || 14);
    if (!(days > 0)) throw new Error(`--days is "${a.days}"; expected a number over 0; remedy: --days 14`);
    const repo = repoOf(a.repo).full;
    const { values } = project.load();
    const r = { repo, by_rule: values.by_rule, judgement: values.judgement, ...(await count(rest.door(repo, need()).api, repo, { days })) };
    if (a.json) { console.log(JSON.stringify(r, null, 2)); return 0; }
    console.log([`The last ${days} days in ${repo}: ${r.designs} design(s) and ${r.builds} build(s) went in by the rule; you changed ${new Set(r.changed.map((c) => `${c.card} ${c.went}`)).size} of them afterwards. A second agent sent ${r.fixes} design(s) back to a worker.`,
      ...r.changed.map((c) => `  #${c.card}, a ${c.went}: ${c.how} on ${c.at.slice(0, 10)}; ${c.kind}`),
      ...(r.read + r.stood + r.words.nothing + r.words.seen + r.words.fix ? [`${r.read} result(s) went in because a second agent read them, and your yes stood over ${r.stood} join(s) with nobody asked. The readers said ${r.words.nothing} time(s) that nothing needs you, ${r.words.seen} time(s) that one point is yours, and ${r.words.fix} time(s) that a worker has to repair it.`, ...r.shown.map((x) => `By chance, #${x.card} in full:\n${x.text.replace(/^/gm, '    ')}`)] : []),
      `The setting judgement is ${r.judgement}: ${r.judgement === 'off' ? 'each result that you may see waits for you' : 'what a second agent finds as you said yes to goes in without you'}.`,
      `The setting by_rule is ${r.by_rule}. off, or paths and groups like "!src/api/ !group:ER1", lets the agents decide less, from the next round on.`].join('\n'));
    return 0;
  },
};
