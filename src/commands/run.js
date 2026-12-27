// `run`: one run of the runner (SPEC R7, UC7). Every workflow setup writes calls `run --job <name>` with its event
// (src/node/runner/event.js): runner (with --step: claim, sign-in, ack, work, pack, hand-in), sweep, events, merge and branches.
// By hand,
// `run --card <n>` works that card in one process, and `--dry-run` says whether the runner would take it and writes
// nothing. The stage watchdog is the look at the claims by hand: it ends those whose owner has ended.
// `--fixture <file>` reads the cards from a recording instead of GitHub: the recording of GitHub's answers, or
// a list of cards with pull's recorded entries.
const fs = require('fs');
const path = require('path');
const { parseArgs } = require('util');
const { repoOf } = require('../node/github-write.js');
const runner = require('../node/runner/run.js');
const settingsOf = require('../node/runner/settings.js');
const { real } = require('../node/runner/deps.js');
const rest = require('../node/runner/rest.js');
const event = require('../node/runner/event.js');
const { ASK } = require('../node/runner/tries.js');
const github = require('../node/github.js');
const { ownerHere } = require('../node/act.js');
const { WORKFLOWS, FILE } = require('../node/runner/workflows.js');
const results = require('../node/runner/result.js');
const money = require('../node/runner/money.js');
const { NONE } = require('../node/runner/sign-in.js');

const STAGES = ['all', 'watchdog'];
// The stages of the workflow files before the thin ones (SE's files until it runs setup --write again): they keep
// working with the dev file. pick claims the card a run by hand names, and nothing else; next starts nothing (the round does); ring
// rings nothing (there is no doorbell, PLAN.md "Limits of today"); heartbeat ends at once (the run's log shows the agent's steps).
const OLD_STAGES = ['pick', 'work', 'hand-in', 'next', 'ring', 'heartbeat'];
// The parts of a run, each its own step of the workflow (workflows.js RUNNER_STEPS), and the nodes each walks; pack is no
// node. SIGNED: the parts that call the Claude API, in the agent's job.
const SIGNED = ['sign-in', 'ack', 'work'];
const PARTS = { pack: null, claim: ['started', ['claim_lost', 'claim']], 'sign-in': ['signed_in', ['signed_in']], ack: ['acknowledged', ['acknowledged']], work: ['work', ['work']], 'hand-in': ['hand_in', ['hand_in']] };

function options(args) {
  const { values } = parseArgs({
    args,
    options: {
      stage: { type: 'string', default: 'all' },
      // The workflow's job (the thin workflow files, 21 Dec): runner, sweep, events; the runner's part.
      job: { type: 'string', default: '' },
      step: { type: 'string', default: '' },
      // What asks GitHub for the job's identity comes on standard input, and in no environment (workflows.js).
      'identity-in': { type: 'boolean', default: false },
      // The version of the workflow file (workflows.js). A flow.html older than the option refuses it, before any claim.
      'workflow-file': { type: 'string', default: '1' },
      card: { type: 'string', default: '' },
      'dry-run': { type: 'boolean', default: false },
      lift: { type: 'boolean', default: false },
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
      'ring-event': { type: 'string', default: '' }, // the older doorbell file's; read no more
      number: { type: 'string', default: '' },
      'batch-key': { type: 'string' },
      'agent-settings': { type: 'string', default: 'on' },
      json: { type: 'boolean', default: false },
    },
  });
  if (!STAGES.includes(values.stage) && !OLD_STAGES.includes(values.stage)) throw new Error(`the stage is "${values.stage}"; expected one of ${STAGES.join(', ')}; remedy: pass --stage with one of them`);
  if (Number(values['workflow-file']) > FILE) throw new Error(`the workflow file is of version ${values['workflow-file']}, and this flow.html knows them up to ${FILE}; expected a flow.html as new as the one that wrote the file; remedy: bring se-flow's dev file up to date, or run setup --write with this one`);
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
    dryRun: v['dry-run'], lift: v.lift, repo: v.repo, settings,
    deps, wanted: v.card ? Number(v.card) : undefined, tree: v.tree, work: path.resolve(v.work || path.join(require('os').tmpdir(), 'flow-runner')),
    runUrl: v['run-url'], ref: v.ref, flowFile: path.resolve(process.argv[1] || 'flow.html'),
    token: process.env.GH_TOKEN || '', agentSettings: v['agent-settings'], path: [], lines, say: (t) => lines.push(t), log: (t) => console.error(t),
  };
  if (v.fixture) {
    const f = JSON.parse(fs.readFileSync(v.fixture, 'utf8'));
    if (!v['dry-run']) throw new Error('--fixture reads recorded cards, and a run on them may write nothing; expected --dry-run with it; remedy: add --dry-run');
    ctx.repo = ctx.repo || f.repo || 'owner/name';
    // A recording of GitHub's answers goes through pull itself; a list of cards with pull's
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
  // A line of the agent's words is no command of the job's log.
  else console.log(ctx.lines.join('\n').replace(/^(\s*):(?=:)/gm, '$1: ').replace(/##\[/g, '## ['));
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary && ctx.lines.length) fs.appendFileSync(summary, `**Runner${ctx.dryRun ? ' (dry run)' : ''}:**\n\n${ctx.lines.map((l) => `- ${l}`).join('\n')}\n\n`);
  return code;
}

// A yes/no input of a workflow comes as a boolean or as its text.
const ticked = (x) => x === true || x === 'true';

const JOBS = ['runner', 'sweep', 'events', 'merge', 'branches'];

// One workflow job: its event, its inputs and the repository's variables, and everything it does.
async function job(v) {
  // The workflow flow-next of a project whose files are older: nothing looks for work by itself any more.
  if (v.job === 'next') { console.log('Nothing to start: the round of the integrator starts the work; remedy: remove .github/workflows/flow-next.yml'); return 0; }
  if (!JOBS.includes(v.job)) throw new Error(`the job is "${v.job}"; expected one of ${JOBS.join(', ')}; remedy: run setup again`);
  const env = process.env;
  event.applyVars(env);
  const inputs = event.inputsOf(env);
  v.repo = v.repo || env.GITHUB_REPOSITORY || '';
  v.event = env.GITHUB_EVENT_NAME || 'workflow_dispatch';
  v.ref = env.GITHUB_REF_NAME || v.ref;
  v['run-url'] = env.GITHUB_RUN_ID ? `${env.GITHUB_SERVER_URL || 'https://github.com'}/${v.repo}/actions/runs/${env.GITHUB_RUN_ID}` : v['run-url'];
  if (v.job === 'events') return events(v);
  if (v.job === 'merge') return mergeJob(v);
  if (v.job === 'branches') return branchesJob(v, inputs);
  if (v.job === 'runner' && !SIGNED.includes(v.step)) return runnerPart(v, inputs);
  const signed = await event.signIn(env, v['identity-in'] ? { ask: fs.readFileSync(0, 'utf8').trim().split(' ') } : {});
  try {
    return await (v.job === 'sweep' ? sweepJob(v, inputs, signed) : runnerPart(v, inputs));
  } finally {
    signed.stop();
  }
}

// The sign that the next round reads (sign-in.js): the names of the secrets are an administrator's. A real claim says it by itself.
function signedOrNot(ctx, yes, dry) {
  if (!yes) runner.sign(ctx, 'no-sign-in', NONE);
  else if (dry) runner.sign(ctx, 'signed-in', 'the runs of this project have a Claude sign-in');
}

// One part of a run (its own step of the workflow, so the jobs API shows how far the run came). CLAIM is the claim, in the
// jobs after it; RESULT the folder with what the agent's job left (run.js), LEFT whether it left anything, and STOP why a part
// before the agent's work ended the run. A part that ends the run fails its step, so
// GitHub skips the parts after it; the hand-in runs always.
async function runnerPart(v, inputs) {
  const env = process.env;
  const part = PARTS[v.step];
  if (part === undefined) throw new Error(`the runner's step is "${v.step}"; expected one of ${Object.keys(PARTS).join(', ')}; remedy: run setup again`);
  const card = String(inputs.card || '').trim();
  if (!/^\d+$/.test(card)) throw new Error(`the input card is "${card}"; expected the issue number of the card to work; remedy: start the run with the input card (node flow.html start <card>)`);
  const tree = path.resolve(env.FLOW_PROJECT || 'tree');
  Object.assign(v, {
    card, tree, work: path.join(tree, '.flow-runner'),
    'batch-key': event.hasSignIn(env) ? 'yes' : 'no',
    // A run without a sign-in claims nothing; a later part has a claim to go on with.
    'dry-run': (v.step === 'claim' && !event.hasSignIn(env)) || ticked(inputs.dry_run), lift: ticked(inputs.lift),
  });
  const ctx = context(v);
  if (env.CLAIM && v.step !== 'claim') {
    ctx.given = JSON.parse(env.CLAIM);
    ctx.result = path.resolve(env.RESULT || 'result');
    ctx.left = !!env.LEFT;
    ctx.stop = results.stop(env.STOP);
    // A job started again by itself has the claim of an attempt that ended, and the card may be somebody else's by now.
    if (ctx.given.owner !== ownerHere()) throw new Error(`the claim of #${ctx.given.number} is of ${ctx.given.owner}, and this is ${ownerHere()}; expected the claim of this attempt; remedy: start a new run (node flow.html start ${ctx.given.number})`);
  }
  ctx.path = [];
  ctx.byItself = inputs.ask === ASK;
  if (v.step === 'claim') signedOrNot(ctx, event.hasSignIn(env), ctx.dryRun);
  if (v.step === 'claim') {
    // The checkout holds every branch; the run starts from the integration branch the settings name.
    const base = ctx.settings.runner_base;
    if (base && fs.existsSync(path.join(tree, '.git'))) {
      const r = require('child_process').spawnSync('git', ['-C', tree, 'checkout', '-q', base], { encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`the checkout has no branch ${base} (${(r.stderr || '').trim()}); expected the integration branch runner_base; remedy: fix runner_base in the project's section`);
    }
  } else if (!ctx.given && !fs.existsSync(path.join(ctx.work, 'claim.json'))) {
    ctx.say('No card was claimed: nothing to do.');
    return print(ctx, v, 0);
  }
  if (!part) return print(ctx, v, await runner.pack(ctx));
  if (v.step === 'work') ctx.spawnImpl = event.withDeadline(ctx.settings.work_minutes);
  let end;
  try {
    end = await runner.walk(ctx, part[0], part[1]);
  } catch (e) {
    // The platform's fault: the run ends here, its claim ends with it, and nothing on the card says it failed.
    if (e.fault) runner.sign(ctx, 'released', e.message);
    throw e;
  }
  // The step fails where the run ends: no claim, no sign-in or acknowledgement, an agent or a hand-in that failed.
  const answer = ctx.lastAnswer;
  const failed = end === 'claim_lost' || answer === 'no' || answer === 1;
  return print(ctx, v, failed ? 1 : 0);
}

// The sweep's job: the run to resume comes from its artifact; a batch still out goes on in the sweep that the next round starts.
async function sweepJob(v, inputs, signed) {
  const env = process.env;
  const out = path.join(env.RUNNER_TEMP || require('os').tmpdir(), 'sweep');
  const resume = String(inputs.resume || '').trim();
  if (resume && !/^\d+( \d+)*$/.test(resume)) throw new Error(`the input resume is "${resume}"; expected a run id; remedy: give the id of the sweep whose batch is out, or several with a space between them, the newest first`);
  const sweeps = require('../node/runner/sweep.js');
  if (resume) await sweeps.fetchState(v.repo, resume, out);
  const numbers = String(inputs.cards || '').split(/[\s,]+/).filter(Boolean).map((n) => {
    if (!/^\d+$/.test(n)) throw new Error(`the input cards holds "${n}"; expected issue numbers; remedy: give numbers, separated by spaces`);
    return Number(n);
  });
  const door = String(inputs.door || 'batch');
  const deps = real();
  const token = env.GH_TOKEN || '';
  const gh = token && v.repo ? rest.door(v.repo, token) : null;
  const dryRun = signed.way === 'none' || ticked(inputs.dry_run);
  signedOrNot({}, signed.way !== 'none', true);
  const settings = settingsOf.load(env, deps.settings());
  // A new batch gets at most what the day has left.
  if (!resume && gh) settings.batch_budget_usd = Math.min(settings.batch_budget_usd, Math.max(0, (await money.day(gh.api, v.repo, settings.day_budget_usd, Date.now())).left));
  const r = await sweeps.sweepOn({
    repo: v.repo, deps, settings, out, door, resume: !!resume, numbers, runUrl: v['run-url'], gh, dryRun, lift: ticked(inputs.lift),
  });
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, r.report);
  console.log(r.report);
  return 0;
}

// The merges (flow-merge): each blessed output, one after the other (src/node/runner/merge.js).
async function mergeJob(v) {
  const ctx = context(v);
  ctx.path = [];
  const { request } = require('../node/github-write.js').client({ repo: v.repo });
  const say = (t) => { ctx.say(t); console.error(t); };
  const merge = require('../node/runner/merge.js');
  const tree = path.resolve(process.env.FLOW_PROJECT || '.');
  const tools = require('../node/toolfile.js').differ(tree, ctx.flowFile);
  if (tools) say(tools);
  const { failed, left } = await merge.look({ repo: v.repo, tree, token: ctx.token, gh: ctx.gh, settings: ctx.settings, request, dryRun: ctx.dryRun, say, quiet: say });
  if (process.env.GITHUB_ACTIONS === 'true' && !ctx.dryRun) for (const l of merge.notes(left, tools)) console.log(l);
  return print(ctx, v, failed ? 1 : 0);
}

// The cleanup of branches (flow-branches): it looks again, and deletes only where the run was told to (src/node/branches.js).
async function branchesJob(v, inputs) {
  const ctx = context(v);
  ctx.path = [];
  const branches = require('../node/branches.js');
  const c = { tree: path.resolve(process.env.FLOW_PROJECT || '.'), repo: v.repo, token: ctx.token, settings: ctx.settings, request: require('../node/github-write.js').client({ repo: v.repo }).request };
  const looked = await branches.look(c, [String(inputs.branches || '')]);
  const r = ticked(inputs.delete) ? await branches.remove(c, looked) : looked;
  for (const l of branches.lines(r)) ctx.say(l);
  if (!ticked(inputs.delete)) ctx.say('Nothing is deleted: the run was not told to.');
  // A rule of GitHub that holds a branch nobody named is no failure.
  return print(ctx, v, inputs.branches && r.branches.some((x) => x.refused) ? 1 : 0);
}

// The events of the repository's issues (the gate's workflow): the gate judges the card. It starts nothing.
async function events(v) {
  const ctx = context(v);
  if (v.event === 'issues') await require('./gate.js').run(['--event', process.env.GITHUB_EVENT_PATH, '--repo', v.repo]);
  else ctx.say(`The event ${v.event} asks nothing of the tool.`);
  return print(ctx, v, 0);
}

// A stage of the older workflow files. Their hourly pick only ends the claims whose owner has ended: the round starts the runs.
async function oldStage(ctx, v) {
  if (v.stage === 'next') { ctx.say('Nothing to start: the round of the integrator starts the runs now (node flow.html setup --write writes the new workflows).'); return print(ctx, v, 0); }
  if (v.stage === 'heartbeat') { ctx.say('No heartbeat: the log of the run shows the steps of the agent.'); return print(ctx, v, 0); }
  if (v.stage === 'ring') { ctx.say('Nothing rings: there is no doorbell (node flow.html setup --write writes the new workflows).'); return print(ctx, v, 0); }
  if (v.stage === 'pick') {
    if (!ctx.wanted) {
      if (ctx.gh) await runner.lookAtClaims(ctx.deps, ctx.repo, { dryRun: ctx.dryRun }, ctx.say);
      ctx.say('Nothing to pick: the round of the integrator starts each run for one card now (node flow.html setup --write writes the new workflows).');
      return print(ctx, v, 0);
    }
    ctx.path = [];
    const end = await runner.walk(ctx, 'started', ['claim_lost', 'claim']);
    return print(ctx, v, end === 'claim_lost' && !ctx.dryRun ? 1 : 0);
  }
  if (v.stage === 'work') {
    const failed = runner.agentSetup(ctx);
    if (failed) {
      runner.stopBefore(ctx, 'setup', failed);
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
    if (!v.repo && !v.fixture) try { v.repo = repoOf().full; } catch (e) { /* a run that needs it says so */ }
    const ctx = context(v);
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
