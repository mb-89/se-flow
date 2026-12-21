// `run`: one run of the runner (SPEC R7, UC7). Every workflow setup writes calls `run --job <name>` with its event
// (src/node/runner/event.js): runner, after, sweep, events. The stages remain for a run by hand and for tests; by hand,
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
const event = require('../node/runner/event.js');

const STAGES = ['all', 'pick', 'work', 'hand-in', 'next', 'heartbeat', 'ring'];

function options(args) {
  const { values } = parseArgs({
    args,
    options: {
      stage: { type: 'string', default: 'all' },
      // The workflow's job (the thin workflow files, 21 Dec): runner, after, sweep, events.
      job: { type: 'string', default: '' },
      result: { type: 'string', default: '' },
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

const JOBS = ['runner', 'after', 'sweep', 'events'];

// One workflow job: its event, its inputs and the repository's variables, and everything it does.
async function job(v) {
  if (!JOBS.includes(v.job)) throw new Error(`the job is "${v.job}"; expected one of ${JOBS.join(', ')}; remedy: run setup again`);
  const env = process.env;
  event.applyVars(env);
  const inputs = event.inputsOf(env);
  v.repo = v.repo || env.GITHUB_REPOSITORY || '';
  v.event = env.GITHUB_EVENT_NAME || v.event;
  v.ref = env.GITHUB_REF_NAME || v.ref;
  v['run-id'] = env.GITHUB_RUN_ID || v['run-id'];
  v['run-url'] = env.GITHUB_RUN_ID ? `${env.GITHUB_SERVER_URL || 'https://github.com'}/${v.repo}/actions/runs/${env.GITHUB_RUN_ID}` : v['run-url'];
  v.slot = String(inputs.slot || v.slot || '0');
  if (v.job === 'events') return events(v);
  if (v.job === 'after') {
    const ctx = context(Object.assign(v, { stage: 'next', failed: String(v.result === 'failure'), chained: String(inputs.chained === true || inputs.chained === 'true') }));
    await runner.steps.next(ctx);
    return print(ctx, v, 0);
  }
  const signed = await event.signIn(env);
  try {
    if (v.job === 'sweep') return await sweepJob(v, inputs, signed);
    const card = String(inputs.card || '').trim();
    if (card && !/^\d+$/.test(card)) throw new Error(`the input card is "${card}"; expected an issue number; remedy: give a number, or leave it empty for the next card`);
    const tree = path.resolve(env.FLOW_PROJECT || 'tree');
    Object.assign(v, {
      card, chained: String(inputs.chained === true || inputs.chained === 'true'), tree, work: path.join(tree, '.flow-runner'),
      'batch-key': signed.way === 'none' ? 'no' : 'yes',
      'dry-run': signed.way === 'none' || (v.event === 'workflow_dispatch' && (inputs.dry_run === true || inputs.dry_run === 'true')),
    });
    const ctx = context(v);
    // The checkout holds every branch; the run starts from the integration branch the settings name.
    const base = ctx.settings.runner_base;
    if (base && fs.existsSync(path.join(tree, '.git'))) {
      const r = require('child_process').spawnSync('git', ['-C', tree, 'checkout', '-q', base], { encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`the checkout has no branch ${base} (${(r.stderr || '').trim()}); expected the integration branch runner_base; remedy: fix runner_base in the project's section`);
    }
    await runner.pick(ctx);
    if (!ctx.claim || ctx.dryRun) return print(ctx, v, 0);
    let worked = 1;
    let beat = null;
    try {
      const failed = event.installAgent();
      if (failed) ctx.say(`No agent ran: ${failed}.`);
      else {
        beat = event.startHeartbeat({ flowFile: ctx.flowFile, repo: ctx.repo, number: ctx.claim.number, work: ctx.work, runUrl: ctx.runUrl, token: ctx.token, env });
        worked = await runner.work(ctx, event.withDeadline(ctx.settings.work_minutes));
      }
    } finally {
      const handed = await runner.handIn(ctx);
      if (beat) { try { process.kill(-beat.pid); } catch (e) { /* ended by itself */ } }
      worked = worked || handed;
    }
    return print(ctx, v, worked);
  } finally {
    signed.stop();
  }
}

// The sweep's job: the run to resume comes from its artifact; a batch still out goes on in the next sweep.
async function sweepJob(v, inputs, signed) {
  const env = process.env;
  const out = path.join(env.RUNNER_TEMP || require('os').tmpdir(), 'sweep');
  const resume = String(inputs.resume || '').trim();
  if (resume && !/^\d+$/.test(resume)) throw new Error(`the input resume is "${resume}"; expected a run id; remedy: give the id of the sweep whose batch is out`);
  if (resume) {
    const r = require('child_process').spawnSync('gh', ['run', 'download', resume, '--repo', v.repo, '--name', 'sweep', '--dir', out], { encoding: 'utf8', stdio: 'inherit' });
    if (r.status !== 0) throw new Error(`the artifact of run ${resume} could not be read (exit ${r.status}); expected the artifact sweep; remedy: start a new sweep`);
  }
  const numbers = String(inputs.cards || '').split(/[\s,]+/).filter(Boolean).map((n) => {
    if (!/^\d+$/.test(n)) throw new Error(`the input cards holds "${n}"; expected issue numbers; remedy: give numbers, separated by spaces`);
    return Number(n);
  });
  const door = String(inputs.door || 'batch');
  const deps = real();
  const token = env.GH_TOKEN || '';
  const gh = token && v.repo ? rest.door(v.repo, token) : null;
  const r = await require('../node/runner/sweep.js').sweep({
    repo: v.repo, deps, settings: settingsOf.load(env, deps.settings()), out, door, resume: !!resume, numbers, runUrl: v['run-url'], gh,
    dryRun: signed.way === 'none' || inputs.dry_run === true || inputs.dry_run === 'true',
  });
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, r.report);
  console.log(r.report);
  if (r.waiting && gh) await gh.dispatch(require('../node/runner/workflows.js').WORKFLOWS.sweep.file, v.ref || 'main', { resume: String(env.GITHUB_RUN_ID || ''), door });
  return 0;
}

// The events of the repository's issues and pull requests (the gate's workflow): an issue event goes to the gate;
// a pull request's event, a review, and a person's comment on a card ring the integrator's doorbell.
async function events(v) {
  const env = process.env;
  const file = env.GITHUB_EVENT_PATH;
  const ev = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  if (v.event === 'issues') return require('./gate.js').run(['--event', file, '--repo', v.repo]);
  const ctx = context(Object.assign(v, { stage: 'ring' }));
  if (v.event === 'pull_request' || v.event === 'pull_request_review') {
    const pr = ev.pull_request || {};
    await runner.ringDoorbell(ctx, { event: `${v.event} ${ev.action || ''}${pr.merged ? ' (merged)' : ''}`.trim(), number: pr.number });
  } else if (v.event === 'issue_comment') {
    const c = ev.comment || {};
    const card = require('../card.js');
    const def = require('../definition.js');
    const isCard = !!ev.issue && (ev.issue.pull_request || card.labelsOf(ev.issue).includes(def.github.card));
    if (isCard && card.trusted(c) && !def.github.bots.includes((c.user || {}).login)) {
      await runner.ringDoorbell(ctx, { event: `issue_comment ${ev.action || 'created'} by a person`, number: ev.issue.number });
    } else ctx.say('A comment that is not a person\'s on a card or a pull request: no ring.');
  } else ctx.say(`The event ${v.event} asks nothing of the tool now.`);
  return print(ctx, v, 0);
}

module.exports = {
  name: 'run',
  async run(args) {
    const v = options(args);
    if (v.job) return job(v);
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
