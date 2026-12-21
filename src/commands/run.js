// `run`: one run of the runner (SPEC R7, UC7). Every workflow setup writes calls `run --job <name>` with its event
// (src/node/runner/event.js): runner (with --step: claim, sign-in, ack, work, hand-in), sweep, events, ring. By hand,
// `run --card <n>` works that card in one process, and `--dry-run` says whether the runner would take it and writes
// nothing. The stages: heartbeat (the job's renewal of its claim), ring (by hand), watchdog (the integrator's look
// ends the leases nobody renewed).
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

const STAGES = ['all', 'heartbeat', 'ring', 'watchdog'];
// The stages of the workflow files before the thin ones (SE's files until it runs setup --write again): they keep
// working with the dev file. pick claims the card a run by hand names, and nothing else; next starts nothing.
const OLD_STAGES = ['pick', 'work', 'hand-in', 'next'];
// The parts of the runner's job, each its own step of the workflow, and the nodes each walks.
const PARTS = { claim: ['started', ['claim_lost', 'claim']], 'sign-in': ['signed_in', ['signed_in']], ack: ['acknowledged', ['acknowledged']], work: ['work', ['work']], 'hand-in': ['hand_in', ['hand_in']] };

function options(args) {
  const { values } = parseArgs({
    args,
    options: {
      stage: { type: 'string', default: 'all' },
      // The workflow's job (the thin workflow files, 21 Dec): runner, sweep, events, ring; the runner's part.
      job: { type: 'string', default: '' },
      step: { type: 'string', default: '' },
      card: { type: 'string', default: '' },
      'dry-run': { type: 'boolean', default: false },
      fixture: { type: 'string' },
      repo: { type: 'string', default: process.env.GITHUB_REPOSITORY || '' },
      tree: { type: 'string' },
      work: { type: 'string' },
      'run-url': { type: 'string', default: '' },
      ref: { type: 'string', default: 'main' },
      // Passed by the older workflow files; read no more.
      event: { type: 'string', default: '' },
      chained: { type: 'string', default: '' },
      'run-id': { type: 'string', default: '' },
      failed: { type: 'string', default: '' },
      chain: { type: 'string', default: '' },
      slot: { type: 'string', default: '' },
      // The ring's event, for --stage ring (the doorbell workflow): what happened, without text from outside.
      'ring-event': { type: 'string', default: '' },
      number: { type: 'string', default: '' },
      'batch-key': { type: 'string' },
      'agent-settings': { type: 'string', default: 'on' },
      json: { type: 'boolean', default: false },
    },
  });
  if (!STAGES.includes(values.stage) && !OLD_STAGES.includes(values.stage)) throw new Error(`the stage is "${values.stage}"; expected one of ${STAGES.join(', ')}; remedy: pass --stage with one of them`);
  if (values.card && !/^\d+$/.test(values.card)) throw new Error(`--card is "${values.card}"; expected an issue number; remedy: pass the number of the card to work`);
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
    dryRun: v['dry-run'], repo: v.repo, settings,
    deps, wanted: v.card ? Number(v.card) : undefined, tree: v.tree, work: path.resolve(v.work || path.join(require('os').tmpdir(), 'flow-runner')),
    runUrl: v['run-url'], ref: v.ref, flowFile: path.resolve(process.argv[1] || 'flow.html'),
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
  // GitHub's door, for the comments and the check's start; a dry run without a token reads no comments.
  if ((ctx.token || !ctx.dryRun) && /^[\w.-]+\/[\w.-]+$/.test(ctx.repo)) ctx.gh = rest.door(ctx.repo, ctx.token);
  return ctx;
}

function print(ctx, v, code) {
  if (v.json) console.log(JSON.stringify({ dryRun: ctx.dryRun, path: ctx.path, state: ctx.state || null, claim: ctx.claim || null, lines: ctx.lines }, null, 2));
  else console.log(ctx.lines.join('\n'));
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary && ctx.lines.length) fs.appendFileSync(summary, `**Runner${ctx.dryRun ? ' (dry run)' : ''}:**\n\n${ctx.lines.map((l) => `- ${l}`).join('\n')}\n\n`);
  return code;
}

const JOBS = ['runner', 'sweep', 'events', 'ring'];

// One workflow job: its event, its inputs and the repository's variables, and everything it does.
async function job(v) {
  if (!JOBS.includes(v.job)) throw new Error(`the job is "${v.job}"; expected one of ${JOBS.join(', ')}; remedy: run setup again`);
  const env = process.env;
  event.applyVars(env);
  const inputs = event.inputsOf(env);
  v.repo = v.repo || env.GITHUB_REPOSITORY || '';
  v.event = env.GITHUB_EVENT_NAME || 'workflow_dispatch';
  v.ref = env.GITHUB_REF_NAME || v.ref;
  v['run-url'] = env.GITHUB_RUN_ID ? `${env.GITHUB_SERVER_URL || 'https://github.com'}/${v.repo}/actions/runs/${env.GITHUB_RUN_ID}` : v['run-url'];
  if (v.job === 'events') return events(v);
  if (v.job === 'ring') return ringJob(v);
  const signed = await event.signIn(env);
  try {
    if (v.job === 'sweep') return await sweepJob(v, inputs, signed);
    return await runnerPart(v, inputs, signed);
  } finally {
    signed.stop();
  }
}

// One part of the runner's job (its own step of the workflow, so the jobs API shows how far the run came). The parts
// share the work folder: the claim, the agent's inputs and its outputs. A part that ends the run fails its step, so
// GitHub skips the parts after it; the hand-in runs always.
async function runnerPart(v, inputs, signed) {
  const env = process.env;
  const part = PARTS[v.step];
  if (!part) throw new Error(`the runner's step is "${v.step}"; expected one of ${Object.keys(PARTS).join(', ')}; remedy: run setup again`);
  const card = String(inputs.card || '').trim();
  if (!/^\d+$/.test(card)) throw new Error(`the input card is "${card}"; expected the issue number of the card to work; remedy: start the run with the input card (node flow.html start <card>)`);
  const tree = path.resolve(env.FLOW_PROJECT || 'tree');
  Object.assign(v, {
    card, tree, work: path.join(tree, '.flow-runner'),
    'batch-key': signed.way === 'none' ? 'no' : 'yes',
    'dry-run': signed.way === 'none' || inputs.dry_run === true || inputs.dry_run === 'true',
  });
  const ctx = context(v);
  ctx.path = [];
  if (v.step === 'claim') {
    // The checkout holds every branch; the run starts from the integration branch the settings name.
    const base = ctx.settings.runner_base;
    if (base && fs.existsSync(path.join(tree, '.git'))) {
      const r = require('child_process').spawnSync('git', ['-C', tree, 'checkout', '-q', base], { encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`the checkout has no branch ${base} (${(r.stderr || '').trim()}); expected the integration branch runner_base; remedy: fix runner_base in the project's section`);
    }
  } else if (!fs.existsSync(path.join(ctx.work, 'claim.json'))) {
    ctx.say('No card was claimed: nothing to do.');
    return print(ctx, v, 0);
  }
  let beat = null;
  if (v.step === 'work') {
    beat = event.startHeartbeat({ flowFile: ctx.flowFile, repo: ctx.repo, number: Number(card), work: ctx.work, runUrl: ctx.runUrl, token: ctx.token, env });
    ctx.spawnImpl = event.withDeadline(ctx.settings.work_minutes);
  }
  let end;
  try {
    end = await runner.walk(ctx, part[0], part[1]);
  } finally {
    if (beat) { try { process.kill(-beat.pid); } catch (e) { /* ended by itself */ } }
  }
  // The step fails where the run ends: no claim, no sign-in or acknowledgement, an agent or a hand-in that failed.
  const answer = ctx.lastAnswer;
  const failed = end === 'claim_lost' || answer === 'no' || answer === 1;
  return print(ctx, v, failed ? 1 : 0);
}

// The ring job: one ring at a time (the workflow's concurrency group flow-ring keeps one waiting and drops the rest),
// then ring_cooldown_s of quiet before the next. RING is the ring the job before wrote: the tool's own words.
async function ringJob(v) {
  const env = process.env;
  let what = null;
  try { what = JSON.parse(env.RING || 'null'); } catch (e) { what = null; }
  const ctx = context(Object.assign(v, { stage: 'ring' }));
  if (!what || typeof what !== 'object') { ctx.say('Nothing to ring.'); return print(ctx, v, 0); }
  const pick = (k) => (what[k] == null ? undefined : String(what[k]).slice(0, 500));
  const r = await runner.ringDoorbell(ctx, { event: pick('event') || 'ring', number: /^\d+$/.test(String(what.number)) ? Number(what.number) : null, outcome: pick('outcome'), kind: pick('kind'), why: pick('why') });
  print(ctx, v, 0);
  // The quiet time follows a ring only.
  if (r.rang) await new Promise((done) => setTimeout(done, Number(ctx.settings.ring_cooldown_s) * 1000));
  return 0;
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
  // The sweep's end rings the integrator (the ring job), with the kind when the API took no work.
  if (!r.waiting && r.rows.length && env.GITHUB_OUTPUT && settingsOf.load(env, deps.settings()).integrator_fire_url) {
    const done = r.rows.filter((x) => x.result === 'pushed').length;
    fs.appendFileSync(env.GITHUB_OUTPUT, `ring=${JSON.stringify({ event: 'sweep', outcome: `${done} of ${r.rows.length} cards handed in`, kind: r.kind || '', why: r.why || '' })}\n`);
  }
  if (r.waiting && gh) await gh.dispatch(require('../node/runner/workflows.js').WORKFLOWS.sweep.file, v.ref || 'main', { resume: String(env.GITHUB_RUN_ID || ''), door });
  return 0;
}

// A ring for the job's ring job (the output ring: one ring at a time, ring_cooldown_s apart); by hand, at once.
async function ringLater(ctx, what) {
  if (!process.env.GITHUB_OUTPUT || !ctx.settings.integrator_fire_url) return runner.ringDoorbell(ctx, what);
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `ring=${JSON.stringify(what)}\n`);
  ctx.say(`The ring goes to the ring job: ${what.event}.`);
  return null;
}

// Whether an issue event made work pullable, so the integrator should look now: a card blessed or sent back, out of
// the backlog or unparked, a new card, or a closed one (it may block others). '' for any other event.
function pullable(ev) {
  const def = require('../definition.js');
  const labels = require('../card.js').labelsOf(ev.issue || {});
  if (!labels.includes(def.github.card)) return '';
  const name = (ev.label || {}).name;
  const stateOf = (id) => (def.states.find((x) => x.id === id) || {}).labels || [];
  if (ev.action === 'labeled' && [...stateOf('input-blessed'), ...stateOf('sent-back')].includes(name)) return `${name} added`;
  if (ev.action === 'labeled' && name === def.github.card) return 'a new card';
  if (ev.action === 'unlabeled' && [def.marks.parked.label, ...stateOf('backlog')].includes(name)) return `${name} removed`;
  if (ev.action === 'opened') return 'a new card';
  if (ev.action === 'closed') return 'a card closed; it may block others';
  return '';
}

// The events of the repository's issues and pull requests (the gate's workflow): an issue event goes to the gate,
// and rings the integrator's doorbell when it made work pullable; a pull request's event, a review, and a person's comment on a card ring the integrator's doorbell.
async function events(v) {
  const env = process.env;
  const file = env.GITHUB_EVENT_PATH;
  const ev = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  if (v.event === 'issues') {
    const code = await require('./gate.js').run(['--event', file, '--repo', v.repo]);
    const why = pullable(ev);
    if (code === 0 && why) {
      const ctx = context(Object.assign(v, { stage: 'ring' }));
      await ringLater(ctx, { event: `issues ${ev.action}: ${why}`, number: (ev.issue || {}).number });
      print(ctx, v, 0);
    }
    return code;
  }
  const ctx = context(Object.assign(v, { stage: 'ring' }));
  if (v.event === 'pull_request' || v.event === 'pull_request_review') {
    const pr = ev.pull_request || {};
    await ringLater(ctx, { event: `${v.event} ${ev.action || ''}${pr.merged ? ' (merged)' : ''}`.trim(), number: pr.number });
  } else if (v.event === 'issue_comment') {
    const c = ev.comment || {};
    const card = require('../card.js');
    const def = require('../definition.js');
    const isCard = !!ev.issue && (ev.issue.pull_request || card.labelsOf(ev.issue).includes(def.github.card));
    if (isCard && card.trusted(c) && !def.github.bots.includes((c.user || {}).login)) {
      await ringLater(ctx, { event: `issue_comment ${ev.action || 'created'} by a person`, number: ev.issue.number });
    } else ctx.say('A comment that is not a person\'s on a card or a pull request: no ring.');
  } else ctx.say(`The event ${v.event} asks nothing of the tool now.`);
  return print(ctx, v, 0);
}

// A stage of the older workflow files. Their hourly pick finds nothing to do now: the integrator starts each run.
async function oldStage(ctx, v) {
  if (v.stage === 'next') { ctx.say('Nothing to start: the integrator starts each run now (node flow.html setup --write writes the new workflows).'); return print(ctx, v, 0); }
  if (v.stage === 'pick') {
    if (!ctx.wanted) { ctx.say('Nothing to pick: the integrator starts each run for one card now (node flow.html setup --write writes the new workflows).'); return print(ctx, v, 0); }
    ctx.path = [];
    const end = await runner.walk(ctx, 'started', ['claim_lost', 'claim']);
    return print(ctx, v, end === 'claim_lost' && !ctx.dryRun ? 1 : 0);
  }
  if (v.stage === 'work') {
    const failed = runner.agentSetup(ctx);
    if (failed) {
      fs.mkdirSync(path.join(ctx.work, 'out'), { recursive: true });
      fs.writeFileSync(path.join(ctx.work, 'out', 'result.json'), JSON.stringify({ ended: false, setup: failed }));
      ctx.say(`No agent ran: ${failed}.`);
      return print(ctx, v, 1);
    }
    return print(ctx, v, await runner.work(ctx));
  }
  return print(ctx, v, await runner.handIn(ctx));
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
    if (v.stage === 'ring') {
      const n = /^\d+$/.test(v.number) ? Number(v.number) : null;
      await runner.ringDoorbell(ctx, { event: v['ring-event'] || 'by hand', number: n });
      return print(ctx, v, 0);
    }
    // The agent's stage of the older files holds no GitHub token.
    if (OLD_STAGES.includes(v.stage) && v.stage !== 'pick') return oldStage(ctx, v);
    if (!ctx.dryRun && !ctx.gh) {
      throw new Error(`the repository is "${ctx.repo}"; expected owner/name for a run that writes; remedy: pass --repo owner/name or set GITHUB_REPOSITORY, or add --dry-run`);
    }
    if (v.stage === 'pick') return oldStage(ctx, v);
    if (v.stage === 'watchdog') {
      const lines = (await ctx.deps.watchdog(ctx.repo, { dryRun: ctx.dryRun })) || [];
      ctx.say(`Watchdog: ${lines.length ? lines.join('; ') : 'no claimed card'}.`);
      return print(ctx, v, 0);
    }
    if (!ctx.wanted) throw new Error('a run works one card, and none is named; expected --card <n>; remedy: pass --card with the issue number (node flow.html propose names the cards to start)');
    return print(ctx, v, await runner.run(ctx));
  },
};
