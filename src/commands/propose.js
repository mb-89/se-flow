// `propose` (PLAN.md "How the work runs", step 3): what the integrator starts now. For each card a worker may pull,
// the box (a session, the batch, or either) and the starts that follow: one session per card that may need a person,
// one sweep with its cards, and for each card of either box a session or a runner workflow. It reads and answers; the worker claims once it runs.
const { called } = require('../named.js');
const args = require('../node/cli-args.js');
const source = require('../node/cards-source.js');
const project = require('../node/project.js');
const runnerSettings = require('../node/runner/settings.js');
const { apart } = require('../pull.js');
const { settled } = require('../node/runner/propose.js');

module.exports = {
  name: 'propose',
  async run(argv) {
    const o = args.parse(argv, ['repo', 'fixture', 'dir', 'json', 'lift'], ['json', 'lift']);
    // Every setting, with a repository variable FLOW_<NAME> over the project's section, as the runner reads them.
    const settings = runnerSettings.load(process.env, project.load(o.dir).values);
    const src = await source.cardsFor(o);
    const { proposal: r, failed } = await settled(src, settings, { lift: !!o.lift });
    Object.assign(r, source.gaps({ ...src, unread: src.unread.concat(failed) }));
    if (src.save) src.save();
    if (o.json) {
      console.log(JSON.stringify(Object.assign({ repo: src.repo }, r), null, 2));
      return 0;
    }
    const lines = r.api.open ? [] : [`The API takes no work now: ${r.api.why} (since ${r.api.since}).${r.start.probe ? ` #${r.start.probe.card} tries it alone.` : ''}`, ''];
    lines.push(...r.cards.map((x) => `${called(x)} (${x.phase}, ${x.model.tier}): ${x.box === 'session' ? 'a session' : x.door === 'batch' ? 'the batch' : x.door === 'probe' ? 'its own run, as the probe' : 'a session or its own run'}; ${x.why}`));
    lines.push('', `Start: ${r.start.sessions.length} session(s), ${r.start.sweep ? `one sweep of ${r.start.sweep.inputs.cards.split(' ').length} card(s)` : 'no sweep'}, and ${r.start.either.length} card(s) in either box, split evenly between sessions and runner workflows.`);
    console.log(r.cards.length ? lines.join('\n') : 'Nothing to start: no card a worker may pull now. node flow.html help <card> says what holds one back.');
    if (r.review.why) console.log(`${r.review.held} design(s) held back: ${r.review.why}.`);
    for (const l of [apart(r.broken, src.plan), ...source.incomplete(src)].filter(Boolean)) console.log(l);
    if (failed.length) console.log(`Not complete: could not read the comments of ${failed.join(', ')}, so a run may have stopped there. Remedy: run it again later.`);
    return 0;
  },
};
