// `sweep`: the batch sweep (SPEC R7.d): the cards that are not urgent, in one batch at half the price
// (src/node/runner/sweep.js). The workflow flow-sweep.yml runs it; the integrator starts it with the cards
// `propose` names.
const fs = require('fs');
const path = require('path');
const { parseArgs } = require('util');
const settingsOf = require('../node/runner/settings.js');
const { real } = require('../node/runner/deps.js');
const rest = require('../node/runner/rest.js');
const { repoOf } = require('../node/github-write.js');
const { tokenOf } = require('../node/token.js');
const { sweep } = require('../node/runner/sweep.js');

module.exports = {
  name: 'sweep',
  async run(args) {
    const { values: v } = parseArgs({
      args,
      options: {
        cards: { type: 'string', default: '' },
        door: { type: 'string', default: 'batch' },
        out: { type: 'string', default: 'sweep' },
        repo: { type: 'string', default: process.env.GITHUB_REPOSITORY || '' },
        'run-url': { type: 'string', default: '' },
        resume: { type: 'boolean', default: false },
        'dry-run': { type: 'boolean', default: false },
        lift: { type: 'boolean', default: false },
        json: { type: 'boolean', default: false },
      },
    });
    if (!['batch', 'standard', 'list'].includes(v.door)) throw new Error(`--door is "${v.door}"; expected batch, standard or list; remedy: pass one of them`);
    const numbers = v.cards.split(/[\s,]+/).filter(Boolean).map((n) => {
      if (!/^\d+$/.test(n)) throw new Error(`--cards holds "${n}"; expected issue numbers; remedy: pass numbers, separated by spaces`);
      return Number(n);
    });
    if (!v.repo) v.repo = repoOf().full;
    const token = tokenOf(process.env);
    const deps = real();
    const r = await sweep({
      repo: v.repo, deps, settings: settingsOf.load(process.env, deps.settings()), out: path.resolve(v.out), door: v.door, dryRun: v['dry-run'],
      resume: v.resume, lift: v.lift, numbers, runUrl: v['run-url'], gh: token && v.repo ? rest.door(v.repo, token) : null,
    });
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `waiting=${r.waiting}\n`);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, r.report);
    console.log(v.json ? JSON.stringify({ rows: r.rows, waiting: r.waiting }, null, 2) : r.report);
    return 0;
  },
};
