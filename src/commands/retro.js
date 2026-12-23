// `retro` (SPEC R5.ab): how many designs and builds went in by the rule, and which of them the person changed afterwards.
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
    const r = { repo, by_rule: project.load().values.by_rule, ...(await count(rest.door(repo, need()).api, repo, { days })) };
    if (a.json) { console.log(JSON.stringify(r, null, 2)); return 0; }
    console.log([`The last ${days} days in ${repo}: ${r.designs} design(s) and ${r.builds} build(s) went in by the rule; you changed ${new Set(r.changed.map((c) => `${c.card} ${c.went}`)).size} of them afterwards. A second agent sent ${r.fixes} design(s) back to a worker.`,
      ...r.changed.map((c) => `  #${c.card}, a ${c.went}: ${c.how} on ${c.at.slice(0, 10)}; ${c.kind}`),
      `The setting by_rule is ${r.by_rule}. off, or paths and groups like "!src/api/ !group:ER1", lets the agents decide less, from the next round on.`].join('\n'));
    return 0;
  },
};
