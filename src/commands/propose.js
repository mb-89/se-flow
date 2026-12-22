// `propose` (PLAN.md "How the work runs", step 3): what the integrator starts now. For each card a worker may pull,
// the box (a session, the batch, or either) and the starts that follow: one session per card that may need a person,
// one sweep with its cards, and for each card of either box a session or a runner workflow. It reads and answers; the worker claims once it runs.
const args = require('../node/cli-args.js');
const source = require('../node/cards-source.js');
const project = require('../node/project.js');
const github = require('../node/github.js');
const runnerSettings = require('../node/runner/settings.js');
const { propose } = require('../node/runner/propose.js');

module.exports = {
  name: 'propose',
  async run(argv) {
    const o = args.parse(argv, ['repo', 'fixture', 'dir', 'json', 'lift'], ['json', 'lift']);
    // Every setting, with a repository variable FLOW_<NAME> over the project's section, as the runner reads them.
    const values = project.load(o.dir).values;
    const settings = Object.assign({}, values, runnerSettings.load(process.env, values));
    const src = await source.cardsFor(o);
    const lift = !!o.lift;
    let r = propose({ plan: src.plan, settings, lift });
    // A run may have stopped on a card the API would take: its comments say so. Read them for those cards only.
    // A card whose comments cannot be read (a recording without them) stays as proposed, and the answer names it.
    const failed = new Set();
    for (let round = 0; round < 3; round += 1) {
      const unread = r.cards.filter((x) => x.box !== 'session' && !failed.has(x.ref)).map((x) => src.plan.card(x.ref)).filter((c) => c && !c.comments && c.commentCount);
      if (!unread.length || !src.api) break;
      for (const c of unread) {
        try { await github.comments(src.repo, src.api, c); } catch (e) { failed.add(c.ref); }
      }
      r = propose({ plan: src.plan, settings, lift });
    }
    if (failed.size) r.unread = [...failed];
    if (src.save) src.save();
    if (o.json) {
      console.log(JSON.stringify(Object.assign({ repo: src.repo }, r), null, 2));
      return 0;
    }
    const lines = r.api.open ? [] : [`The API takes no work now: ${r.api.why} (since ${r.api.since}).${r.start.probe ? ` #${r.start.probe.card} tries it alone.` : ''}`, ''];
    lines.push(...r.cards.map((x) => `#${x.number} ${x.title} (${x.phase}, ${x.model.tier}): ${x.box === 'session' ? 'a session' : x.door === 'batch' ? 'the batch' : x.door === 'probe' ? 'its own run, as the probe' : 'a session or its own run'}; ${x.why}`));
    lines.push('', `Start: ${r.start.sessions.length} session(s), ${r.start.sweep ? `one sweep of ${r.start.sweep.inputs.cards.split(' ').length} card(s)` : 'no sweep'}, and ${r.start.either.length} card(s) in either box, split evenly between sessions and runner workflows.`);
    console.log(r.cards.length ? lines.join('\n') : 'Nothing to start: no card a worker may pull now. node flow.html why <card> says what holds one back.');
    if (r.review.why) console.log(`${r.review.held} design(s) held back: ${r.review.why}.`);
    return 0;
  },
};
