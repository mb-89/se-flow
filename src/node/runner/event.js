// The one entry of the workflows `setup` writes (the person, 21 Dec: an update of se-flow needs no change in the
// repositories). Each workflow file only takes se-flow's dev file and hands its event to `node flow.html run --job
// <name>`; every rule, step and setting lives here. What a workflow file must fix up front (its triggers, inputs,
// permissions, the secrets it passes) lists all the tool wants now; the repository variables come in as one JSON
// value (VARS), so a new setting needs no new line.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const door = require('../door.js');
const { CLAUDE_CODE } = require('./agent.js');

// The repository variables (VARS, the JSON of the workflow's `vars`) into the environment: a variable set in the
// environment already wins. FLOW_<SETTING> and the ANTHROPIC_* identifiers come this way.
function applyVars(env) {
  let vars = {};
  try {
    vars = JSON.parse(env.VARS || '{}') || {};
  } catch (e) {
    throw new Error(`VARS is no JSON (${e.message}); expected the workflow's \${{ toJSON(vars) }}; remedy: run setup again`);
  }
  for (const [k, v] of Object.entries(vars)) if (env[k] === undefined || env[k] === '') env[k] = String(v);
  return Object.keys(vars);
}

// The inputs of a run by hand (workflow_dispatch), from the event's payload; {} for any other event.
function inputsOf(env) {
  if (!env.GITHUB_EVENT_PATH || !fs.existsSync(env.GITHUB_EVENT_PATH)) return {};
  try {
    return JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, 'utf8')).inputs || {};
  } catch (e) {
    return {};
  }
}

const AUDIENCE = 'https://api.anthropic.com';

// Whether the environment holds what a run signs in with, by the rule of signIn: a look that starts runs asks it, and
// takes no identity token for that.
const hasSignIn = (env) => !!((env.ANTHROPIC_FEDERATION_RULE_ID && env.ANTHROPIC_ORGANIZATION_ID) || env.ANTHROPIC_API_KEY);

// Signs the job in to the Claude API (as SE's card-runner.yml did in shell): by GitHub's identity token where the
// federation rule and the organization are set and the job may ask for an identity token; else with the key; else
// none (every run is then a dry run). The API takes each identity token once, so a fresh one goes into the file
// every 15 s while the job lives. With the identity, a key moves to FLOW_BATCH_KEY, so the agent signs in with the
// identity and the batch with the key. Answers 'identity', 'key' or 'none'.
async function signIn(env, { fetchImpl, every = 15000, dir } = {}) {
  const rule = env.ANTHROPIC_FEDERATION_RULE_ID;
  const org = env.ANTHROPIC_ORGANIZATION_ID;
  if (rule && org && env.ACTIONS_ID_TOKEN_REQUEST_URL && env.ACTIONS_ID_TOKEN_REQUEST_TOKEN) {
    const folder = dir || path.join(env.RUNNER_TEMP || os.tmpdir(), 'identity');
    fs.mkdirSync(folder, { recursive: true });
    const file = path.join(folder, 'token');
    const url = `${env.ACTIONS_ID_TOKEN_REQUEST_URL}&audience=${encodeURIComponent(AUDIENCE)}`;
    const auth = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
    const fetchOne = async () => {
      const r = await door.send('GitHub\'s identity token (the permission id-token: write)', url, { headers: { Authorization: `bearer ${auth}` } }, { fetchImpl });
      fs.writeFileSync(file + '.new', JSON.parse(r.text).value);
      fs.renameSync(file + '.new', file);
    };
    await fetchOne();
    // One fetch at a time: two would race for the same file.
    let busy = false;
    const timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      try { await fetchOne(); } catch (e) { /* the next one tries */ }
      busy = false;
    }, every);
    if (timer.unref) timer.unref();
    env.ANTHROPIC_IDENTITY_TOKEN_FILE = file;
    if (env.ANTHROPIC_API_KEY) {
      env.FLOW_BATCH_KEY = env.ANTHROPIC_API_KEY;
      delete env.ANTHROPIC_API_KEY;
    }
    return { way: 'identity', stop: () => clearInterval(timer) };
  }
  if (env.ANTHROPIC_API_KEY) return { way: 'key', stop: () => {} };
  return { way: 'none', stop: () => {} };
}

// Claude Code for the agent, at the version agent.js names. A job installs it over any other version; on a person's
// machine the version that is there stays.
function installAgent(run = spawnSync, env = process.env) {
  const there = run('claude', ['--version'], { encoding: 'utf8' });
  if (there.status === 0 && (env.GITHUB_ACTIONS !== 'true' || String(there.stdout).split(' ')[0] === CLAUDE_CODE.version)) return '';
  const r = run('npm', ['install', '--global', '--no-fund', '--no-audit', `${CLAUDE_CODE.name}@${CLAUDE_CODE.version}`], { encoding: 'utf8', stdio: 'inherit' });
  return r.status === 0 ? '' : `npm could not install Claude Code ${CLAUDE_CODE.version} (${r.error ? r.error.message : `exit ${r.status}`})`;
}

// The heartbeat beside the agent: its own process, the token on standard input, no token in its environment. It goes on
// through the later steps of the job (platform.js, process-outlives-step), and ends when the card is held no more.
async function startHeartbeat({ flowFile, repo, number, work, runUrl, token, env }) {
  const clean = Object.assign({}, env);
  for (const k of ['GH_TOKEN', 'GITHUB_TOKEN']) delete clean[k];
  const log = fs.openSync(path.join(env.RUNNER_TEMP || os.tmpdir(), 'heartbeat.log'), 'a');
  const child = spawn(process.execPath, [flowFile, 'run', '--stage', 'heartbeat', '--repo', repo, '--card', String(number), '--work', work, '--run-url', runUrl], { env: clean, stdio: ['pipe', log, log], detached: true });
  await new Promise((r) => { child.stdin.on('error', r); child.stdin.end(token + '\n', r); });
  child.unref();
}

// A spawn that kills the agent after `minutes` (the work_minutes setting; the workflow's step limit before).
function withDeadline(minutes, base = spawn) {
  return (cmd, args, opts) => {
    const child = base(cmd, args, opts);
    const timer = setTimeout(() => { child.outOfTime = true; try { child.kill('SIGTERM'); } catch (e) { /* gone */ } }, minutes * 60000);
    if (timer.unref) timer.unref();
    child.on('close', () => clearTimeout(timer));
    return child;
  };
}

module.exports = { applyVars, inputsOf, hasSignIn, signIn, installAgent, startHeartbeat, withDeadline, AUDIENCE };
