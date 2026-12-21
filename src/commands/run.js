// `run`: one run of the runner (SPEC R7, UC7). The workflow calls it in stages (src/node/runner/run.js); by hand,
// `run --dry-run` says which card a run would claim, on which box and at which price, and writes nothing.
// `--fixture <file>` reads the cards from a recording instead of GitHub: card A2's recording of GitHub's answers, or
// a list of cards with pull's recorded entries.
const fs = require('fs');
const path = require('path');
const { parseArgs } = require('util');
const runner = require('../node/runner/run.js');
const settingsOf = require('../node/runner/settings.js');
const { real } = require('../node/runner/deps.js');
const rest = require('../node/runner/rest.js');
const heartbeat = require('../node/runner/heartbeat.js');

const STAGES = ['all', 'pick', 'work', 'hand-in', 'next', 'heartbeat', 'ring'];

function options(args) {
  const { values } = parseArgs({
    args,
    options: {
      stage: { type: 'string', default: 'all' },
      event: { type: 'string', default: 'workflow_dispatch' },
      chained: { type: 'string', default: 'false' },
      card: { type: 'string', default: '' },
      'dry-run': { type: 'boolean', default: false },
      fixture: { type: 'string' },
      repo: { type: 'string', default: process.env.GITHUB_REPOSITORY || '' },
      tree: { type: 'string' },
      work: { type: 'string' },
      'run-url': { type: 'string', default: '' },
      ref: { type: 'string', default: 'main' },
      'run-id': { type: 'string', default: '' },
      failed: { type: 'string', default: 'false' },
      chain: { type: 'string', default: 'true' },
      slot: { type: 'string', default: '0' },
      // The ring's event, for --stage ring (the doorbell workflow): what happened, without text from outside.
      'ring-event': { type: 'string', default: '' },
      number: { type: 'string', default: '' },
      'batch-key': { type: 'string' },
      'agent-settings': { type: 'string', default: 'on' },
      json: { type: 'boolean', default: false },
    },
  });
  if (!STAGES.includes(values.stage)) throw new Error(`the stage is "${values.stage}"; expected one of ${STAGES.join(', ')}; remedy: pass --stage with one of them`);
  if (values.card && !/^\d+$/.test(values.card)) throw new Error(`--card is "${values.card}"; expected an issue number; remedy: pass a number, or leave it out for the next card`);
  return values;
}

function context(v) {
  const deps = real();
  const settings = settingsOf.load(process.env, deps.settings());
  // Whether the batch door can sign in: with a key, or by the identity, as the run does (anthropic.js).
  const batchKey = v['batch-key'] || (require('../node/runner/anthropic.js').signInOf(process.env) ? 'yes' : undefined);
  if (batchKey) settings.batch_key = batchKey;
  const lines = [];
  const ctx = {
    start: runner.startOf(v.event, v.chained === 'true'), dryRun: v['dry-run'], repo: v.repo, settings,
    deps, wanted: v.card ? Number(v.card) : undefined, tree: v.tree, work: path.resolve(v.work || path.join(require('os').tmpdir(), 'flow-runner')),
    runUrl: v['run-url'], ref: v.ref, runId: v['run-id'], failed: v.failed === 'true', chain: v.chain !== 'false', slot: v.slot, flowFile: path.resolve(process.argv[1] || 'flow.html'),
    token: process.env.GH_TOKEN || '', fireToken: process.env.FLOW_INTEGRATOR_FIRE_TOKEN || '', agentSettings: v['agent-settings'], path: [], lines, say: (t) => lines.push(t),
  };
  if (v.fixture) {
    const f = JSON.parse(fs.readFileSync(v.fixture, 'utf8'));
    if (!v['dry-run']) throw new Error('--fixture reads recorded cards, and a run on them may write nothing; expected --dry-run with it; remedy: add --dry-run');
    ctx.repo = ctx.repo || f.repo || 'owner/name';
    // A recording of GitHub's answers (card A2's format) goes through pull itself; a list of cards with pull's
    // recorded entries stands in for pull.
    if (f.responses) ctx.fixture = path.resolve(v.fixture);
    else ctx.cards = f.cards || [];
    if (f.entries) {
      const byNumber = new Map(ctx.cards.map((c) => [c.number, c]));
      const entries = f.entries.map((e) => ({ ...e, card: e.card || byNumber.get(e.number) }));
      ctx.deps = { ...ctx.deps, pull: async () => ({ entries: ctx.wanted ? entries.filter((e) => e.card.number === ctx.wanted) : entries, why: f.why || '' }) };
    }
  }
  // GitHub's door, for the comments, the chain and the sweep's start; a dry run without a token reads no comments.
  if ((ctx.token || !ctx.dryRun) && /^[\w.-]+\/[\w.-]+$/.test(ctx.repo)) ctx.gh = rest.door(ctx.repo, ctx.token);
  return ctx;
}

function print(ctx, v, code) {
  const decisions = (ctx.decisions || []).map((d) => ({ number: d.entry.card.number, title: d.entry.card.title, phase: d.entry.phase, box: d.box, door: d.door, price: d.price, why: d.why }));
  if (v.json) console.log(JSON.stringify({ dryRun: ctx.dryRun, start: ctx.start, path: ctx.path, decisions, claim: ctx.claim || null, lines: ctx.lines }, null, 2));
  else console.log(ctx.lines.join('\n'));
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary && ctx.lines.length) fs.appendFileSync(summary, `**Runner${ctx.dryRun ? ' (dry run)' : ''}:**\n\n${ctx.lines.map((l) => `- ${l}`).join('\n')}\n\n`);
  return code;
}

module.exports = {
  name: 'run',
  async run(args) {
    const v = options(args);
    const ctx = context(v);
    if (v.stage === 'heartbeat') {
      // The token comes on standard input: no process's environment holds it (the workflow's step).
      const token = fs.readFileSync(0, 'utf8').split('\n')[0].trim();
      process.env.GH_TOKEN = token;
      const deps = real();
      return heartbeat.loop({ gh: rest.door(ctx.repo, token), deps, repo: ctx.repo, number: Number(v.card), log: path.join(ctx.work, 'out', 'progress.log'), runUrl: ctx.runUrl }, ctx.settings.heartbeat_s);
    }
    if (!ctx.dryRun && !ctx.gh && ['all', 'pick', 'next'].includes(v.stage)) {
      throw new Error(`the repository is "${ctx.repo}"; expected owner/name for a run that writes; remedy: pass --repo owner/name or set GITHUB_REPOSITORY, or add --dry-run`);
    }
    if (v.stage === 'ring') {
      const n = /^\d+$/.test(v.number) ? Number(v.number) : null;
      await runner.ringDoorbell(ctx, { event: v['ring-event'] || 'by hand', number: n });
      return print(ctx, v, 0);
    }
    if (v.stage === 'next') {
      await runner.steps.next(ctx);
      return print(ctx, v, 0);
    }
    if (v.stage === 'work') return print(ctx, v, await runner.work(ctx));
    if (v.stage === 'hand-in') return print(ctx, v, await runner.handIn(ctx));
    await runner.pick(ctx);
    if (v.stage === 'pick' || !ctx.claim || ctx.dryRun) return print(ctx, v, 0);
    const worked = await runner.work(ctx);
    const handed = await runner.handIn(ctx);
    return print(ctx, v, worked || handed);
  },
};
