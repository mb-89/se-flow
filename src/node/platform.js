// What SE and se-flow assume about the platforms they run on (SPEC R7.f): Claude Code, the Claude API, GitHub Actions
// and GitHub's API. Nobody promised most of it, so each assumption stands here once, and `node flow.html platform`
// looks at each. No probe starts a session, calls a model or spends GitHub's hourly quota: a probe reads the page
// that documents the assumption, or runs the agent program against an API of its own on this machine.
//
// A row: { id, says, leans, source, probe, byHand, broken }.
//   says    the assumption, one sentence
//   leans   the files that lean on it (`SE: ` before a file of that repository)
//   source  the page that says it; null where no page does
//   probe   (ctx) -> a sentence of what it found; it throws `broken(why)` or `unknown(why)`. No value is copied into a
//           probe: it reads the value from the code that uses it.
//   byHand  how a person tries what no probe can show. A row with byHand is never more than "not probed".
//   broken  what to do when it is broken
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const door = require('./door.js');
const project = require('./project.js');
const agent = require('./runner/agent.js');
const anthropic = require('./runner/anthropic.js');
const batch = require('./runner/batch.js');
const runner = require('./runner/settings.js');
const workflows = require('./runner/workflows.js');
const { verdict, apiClosed } = require('./runner/verdict.js');

const { TIERS } = runner;
const HOLDS = 'holds';
const BROKEN = 'broken';
const OPEN = 'not probed';
const broken = (why) => Object.assign(new Error(why), { state: BROKEN });
const unknown = (why) => Object.assign(new Error(why), { state: OPEN });

const GH = 'https://docs.github.com/en/';
const CC = 'https://code.claude.com/docs/en/';
const API = 'https://platform.claude.com/docs/en/';
const NPM = 'https://registry.npmjs.org/';

// ---------- reading ----------

// One GET of a public address. A page that is gone (404, 410) breaks the row; an address nobody reaches leaves it open.
async function get(ctx, url, hops = 3) {
  if (!ctx.pages.has(url)) {
    ctx.pages.set(url, door.send(url, url, { limitS: 15, headers: { 'User-Agent': 'se-flow' } }, { fetchImpl: ctx.fetchImpl, wait: ctx.wait, say: () => {} }).then((r) => r.text));
  }
  try {
    return await ctx.pages.get(url);
  } catch (e) {
    if (e.location && hops) return get(ctx, new URL(e.location, url).href, hops - 1);
    if (e.status === 404 || e.status === 410) throw broken(`${url} is gone (${e.status})`);
    throw unknown(`${url} gives no answer (${e.message.split(';')[0]})`);
  }
}

// The plain text of a documentation page.
const textOf = (url) => {
  const plain = url.split('#')[0];
  return plain.startsWith(GH) ? `https://docs.github.com/api/article/body?pathname=/en/${plain.slice(GH.length)}` : `${plain}.md`;
};
const page = (ctx, url) => get(ctx, textOf(url));

// A probe that holds while the row's page still says it.
const reads = (re, found) => async (ctx, row) => {
  if (!re.test(await page(ctx, row.source))) throw broken('its page does not say it any more; read the page');
  return found || 'its page says so';
};

// "Name 1.2" of a model's id, as the pages write it.
const nameOf = (id) => {
  const [, family, ...v] = id.split('-');
  return `${family[0].toUpperCase()}${family.slice(1)} ${v.join('.')}`;
};
const numbers = (v) => v.split('.').map(Number);
const older = (a, b) => { const [x, y] = [numbers(a), numbers(b)]; const i = x.findIndex((n, k) => n !== y[k]); return i >= 0 && x[i] < y[i]; };

// ---------- the workflows ----------

// The texts of the workflows: the ones the tool writes, and the ones of the project at hand.
function workflowTexts(ctx) {
  const out = Object.keys(workflows.WORKFLOWS).map((id) => workflows[id]());
  const dir = path.join(project.find(ctx.dir).top, '.github', 'workflows');
  if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (/\.ya?ml$/.test(f)) out.push(fs.readFileSync(path.join(dir, f), 'utf8'));
  return out;
}
const usesOf = (text) => [...text.matchAll(/^\s*(?:- )?uses:\s*['"]?([\w.-]+\/[\w./-]+@[\w.-]+)/gm)].map((m) => m[1]);

async function actionsRuntime(ctx, row) {
  const known = [...(await page(ctx, row.source)).matchAll(/Use `(node\d+)` for/g)].map((m) => m[1]);
  if (!known.length) throw broken('its page names no runtime any more; read the page');
  const old = [];
  const seen = new Set();
  const look = async (uses) => {
    if (seen.has(uses)) return;
    seen.add(uses);
    const [name, ref] = uses.split('@');
    const [owner, repo, ...sub] = name.split('/');
    const yml = await get(ctx, `https://raw.githubusercontent.com/${[owner, repo, ref, ...sub].join('/')}/action.yml`);
    const using = (/^\s*using:\s*['"]?([\w]+)/m.exec(yml) || [])[1] || '';
    if (/^node/.test(using) && !known.includes(using)) old.push(`${uses} runs on ${using}`);
    if (using === 'composite') await Promise.all(usesOf(yml).map(look));
  };
  await Promise.all(workflowTexts(ctx).flatMap(usesOf).map(look));
  if (old.length) throw broken(`${old.sort().join(', ')}; the runners have ${known.join(', ')}`);
  return `${seen.size} actions run on ${known.join(', ')}`;
}

async function jobLimit(ctx, row) {
  const m = /GitHub-hosted runners\s*\|\s*Job execution time\s*\|\s*(\d+) hours/.exec(await page(ctx, row.source));
  if (!m) throw broken('its page names no limit any more; read the page');
  const most = Number(m[1]) * 60;
  const jobs = Math.max(...workflowTexts(ctx).flatMap((t) => [...t.matchAll(/timeout-minutes:\s*(\d+)/g)].map((x) => Number(x[1]))));
  const s = project.effective(ctx.dir).values;
  for (const [what, min] of [['a workflow', jobs], ['the setting work_minutes', s.work_minutes], ['the setting batch_wait_min', s.batch_wait_min]]) if (min > most) throw broken(`${what} asks for ${min} min; GitHub ends a job after ${most}`);
  return `a job may run ${most} min; the longest the workflows ask for is ${jobs}`;
}

async function nodeVersion(ctx) {
  const plan = JSON.parse(await get(ctx, 'https://raw.githubusercontent.com/nodejs/Release/main/schedule.json'));
  const asked = [...new Set(workflowTexts(ctx).flatMap((t) => [...t.matchAll(/node-version:\s*['"]?(\d+)/g)].map((m) => m[1])))];
  for (const v of asked) {
    const end = (plan[`v${v}`] || {}).end;
    if (!end) throw broken(`Node's plan does not name ${v}`);
    if (Date.parse(end) < ctx.now) throw broken(`Node ${v} gets no fixes since ${end}`);
  }
  return `the workflows ask for Node ${asked.join(', ')}, which still gets fixes`;
}

async function githubVersion(ctx, row) {
  const m = new RegExp(`\`${door.GITHUB_VERSION}\`\\s*\\|\\s*([^|\\n]+?)\\s*\\|`).exec(await page(ctx, row.source));
  if (!m) throw broken(`its page does not name the version ${door.GITHUB_VERSION} any more`);
  const end = Date.parse(m[1]);
  // Two months are enough to move, and a version that is over answers 410 to every call.
  if (end && end - ctx.now < 60 * 86400000) throw broken(`the version ${door.GITHUB_VERSION} ends on ${m[1]}`);
  return `the version ${door.GITHUB_VERSION} ends: ${m[1]}`;
}

async function devFile(ctx) {
  const m = /<script type="application\/json" id="flow-manifest">(.*?)<\/script>/.exec(await get(ctx, workflows.DEV_URL));
  if (!m) throw broken('the dev file is no flow.html: it has no manifest');
  const man = JSON.parse(m[1]);
  if (!man.commands.some((c) => c.name === 'run')) throw broken('the dev file has no command run, which every workflow calls');
  return `the dev file is version ${man.version}`;
}

function programs(ctx) {
  const gone = [['git', '--version'], ['npm', '--version'], ['sh', '-c', 'true']].filter(([p, ...a]) => (ctx.runImpl || spawnSync)(p, a).status !== 0).map(([p]) => p);
  if (gone.length) throw broken(`${gone.join(', ')} ${gone.length > 1 ? 'do' : 'does'} not start on this machine`);
  return 'git, npm and sh start';
}

// ---------- the Claude API ----------

async function models(ctx, row) {
  const text = await page(ctx, row.source);
  const bad = [];
  for (const id of new Set(Object.values(TIERS))) {
    const m = new RegExp(`^\\|\\s*${id}\\s*\\|\\s*(\\w+)\\s*\\|[^|]*\\|\\s*([^|]*?)\\s*\\|`, 'm').exec(text);
    if (!m) bad.push(`${id} is not on the page`);
    else if (!/^Active$/.test(m[1])) bad.push(`${id} is ${m[1]} (retirement: ${m[2]})`);
  }
  if (bad.length) throw broken(bad.join('; '));
  return `${Object.values(TIERS).join(', ')} are active`;
}

async function prices(ctx, row) {
  const text = await page(ctx, row.source);
  const model = project.effective(ctx.dir).values.batch_model;
  const line = text.split('\n').find((l) => l.startsWith(`| Claude ${nameOf(model)} |`));
  if (!line) throw broken(`its page has no price of ${model}`);
  const dollars = line.split('|').slice(2).map((c) => Number((/\$([\d.]+)/.exec(c) || [])[1]));
  const theirs = { input: dollars[0], cache_write: dollars[1], cache_read: dollars[3], output: dollars[4] };
  const off = Object.keys(runner.PRICE).filter((k) => theirs[k] !== runner.PRICE[k]).map((k) => `${k} is $${theirs[k]}, the tool counts $${runner.PRICE[k]}`);
  if (off.length) throw broken(`${model}: ${off.join('; ')}`);
  const cut = /Batch API[^\n]*?(\d+) percent discount/.exec(text);
  if (!cut || 1 - Number(cut[1]) / 100 !== runner.BATCH_FACTOR) throw broken(`the batch's discount is ${cut ? `${cut[1]} percent` : 'not on the page'}; the tool counts the factor ${runner.BATCH_FACTOR}`);
  return `the prices of ${model} and the batch's share are the tool's`;
}

async function batchRules(ctx, row) {
  const text = await page(ctx, row.source);
  if (!text.includes(batch.CUSTOM_ID.source)) throw broken(`the ids of a batch no longer match ${batch.CUSTOM_ID.source}`);
  if (!/expire if processing does not complete within 24 hours/.test(text)) throw broken('the page no longer says that a batch ends within 24 hours');
  return 'ids, and an answer within 24 hours, as the tool reads them';
}

async function closedWords(ctx, row) {
  const cap = /"message": "([^"]*regain access[^"]*)"/.exec(await page(ctx, row.source));
  if (!cap) throw broken('its page shows no answer of a used-up spend cap any more');
  const credit = /`(Credit balance is too low)`/.exec(await page(ctx, `${CC}errors`));
  if (!credit) throw broken(`${CC}errors no longer lists the words for used-up credits`);
  for (const m of [cap[1], credit[1]]) if (!apiClosed(m)) throw broken(`the runner does not know "${m}" as an API that takes no work`);
  return 'the runner knows the words for a spend cap and for used-up credits';
}

async function apiVersion(ctx, row) {
  if (!(await page(ctx, row.source)).includes(`\`${anthropic.VERSION}\``)) throw broken(`its page does not name the version ${anthropic.VERSION} any more`);
  // An unsigned call: it costs nothing, and its refusal has the shape the runner reads.
  try {
    await door.send('the Claude API', `${anthropic.API}/models`, { limitS: 15, headers: { 'anthropic-version': anthropic.VERSION } }, { fetchImpl: ctx.fetchImpl, wait: ctx.wait, say: () => {} });
  } catch (e) {
    if (e.status === 401 && /authentication_error/.test(e.message)) return `the API knows ${anthropic.VERSION} and refuses an unsigned call as the runner reads it`;
    throw e.status && e.status !== 403 && e.status < 500 ? broken(`an unsigned call answers ${e.status}: ${e.message.slice(0, 200)}`) : unknown(`the API gives no answer (${e.message.split(';')[0]})`);
  }
  throw broken('an unsigned call is not refused');
}

async function signInCall(ctx, row) {
  // The runner's sign-in call turns thinking off (anthropic.js probe). A model that takes no such call answers 400, and
  // then no run gets past its sign-in.
  const url = `${API}models/${TIERS.haiku.replace(/^claude-/, '')}/migration-guide`;
  const text = await page(ctx, url);
  if (/Thinking can.t be disabled/i.test(text) || !/"type": "disabled"/.test(text)) throw broken(`${TIERS.haiku} takes no call with thinking turned off (${url})`);
  if (!/disabled/.test(await page(ctx, row.source))) throw broken('its page does not say it any more; read the page');
  return `${TIERS.haiku} takes the runner's sign-in call`;
}

// ---------- the agent program ----------

async function agentVersion(ctx, row) {
  const { name, version } = agent.CLAUDE_CODE;
  const pinned = JSON.parse(await get(ctx, `${NPM}${name}/${version}`));
  if (pinned.deprecated) throw broken(`npm calls ${version} deprecated: ${pinned.deprecated}`);
  const wants = [...(await page(ctx, row.source)).matchAll(/Use Claude Code v(\d+\.\d+\.\d+) or later with ([^\n]*?)\.(?:\s|$)/g)];
  for (const [, least, who] of wants) {
    const mine = Object.values(TIERS).filter((id) => who.includes(nameOf(id)));
    if (mine.length && older(version, least)) throw broken(`${mine.join(', ')} asks for ${least} or later; the runner installs ${version}`);
  }
  const newest = JSON.parse(await get(ctx, `${NPM}${name}/latest`)).version;
  return `the runner installs ${version}; the newest is ${newest}`;
}

const RULE = 'The word of this project is flow-platform-probe.';

// The agent program against an API of the probe's own on this machine: no model, no cost, no sign-in of the machine.
// It gets the runner's own arguments (agent.js args) and its own reader. Answers { report, asked, tools }. A refused
// flag, a changed result and a lost CLAUDE.md all show here.
async function agentRun(ctx, status) {
  const key = `agent:${status}`;
  if (!ctx.pages.has(key)) ctx.pages.set(key, tryAgent(ctx, status));
  const got = await ctx.pages.get(key);
  if (/ENOENT/.test(got.report.crash || '')) throw unknown('there is no program claude on this machine');
  return got;
}

async function tryAgent(ctx, status) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-platform-'));
  const [tree, home] = ['tree', 'home'].map((d) => { fs.mkdirSync(path.join(dir, d)); return path.join(dir, d); });
  fs.writeFileSync(path.join(tree, 'CLAUDE.md'), `# Rules\n\n${RULE}\n`);
  let asked = '';
  const server = http.createServer((q, r) => {
    let body = '';
    q.on('data', (d) => { body += d; });
    q.on('end', () => {
      if (/\/v1\/messages/.test(q.url)) asked += body;
      if (status !== 200 || !/\/v1\/messages(\?|$)/.test(q.url)) {
        r.writeHead(404, { 'content-type': 'application/json' });
        r.end(JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: 'no such model' } }));
        return;
      }
      r.writeHead(200, { 'content-type': 'text/event-stream' });
      const say = (type, more) => r.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...more })}\n\n`);
      say('message_start', { message: { id: 'msg_probe', type: 'message', role: 'assistant', model: TIERS.sonnet, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } });
      say('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
      say('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'ready' } });
      say('content_block_stop', { index: 0 });
      say('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 2 } });
      say('message_stop', {});
      r.end();
    });
  });
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  const env = { PATH: process.env.PATH, HOME: home, DISABLE_AUTOUPDATER: '1', ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}`, ANTHROPIC_API_KEY: 'none' };
  let tools = [];
  let timer = null;
  const spawnImpl = (cmd, args, opts) => {
    // The program refuses bypassPermissions to root, and the probe leaves it at that: it asks for the default mode.
    const child = (ctx.spawnImpl || spawn)(cmd, ctx.root ? args.map((a) => (a === 'bypassPermissions' ? 'default' : a)) : args, { ...opts, env });
    timer = setTimeout(() => { child.outOfTime = true; child.kill(); }, 20000);
    let first = '';
    child.stdout.on('data', (d) => {
      first += d;
      if (tools.length || !first.includes('\n')) return;
      for (const l of first.split('\n').slice(0, -1)) try { const m = JSON.parse(l); if (m.subtype === 'init') tools = m.tools || []; } catch (e) { /* no line of the stream */ }
    });
    return child;
  };
  try {
    const report = await agent.work({ prompt: 'Answer with the one word: ready', tree, model: TIERS.sonnet, effort: 'medium', budget: 1, settings: 'on', turns: 1, spawnImpl });
    return { report, asked, tools };
  } finally {
    clearTimeout(timer);
    server.close();
    if (server.closeAllConnections) server.closeAllConnections();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function agentResult(ctx) {
  const { report, tools } = await agentRun(ctx, 200);
  const v = verdict(report, [], 1);
  if (v.how !== 'done') throw broken(v.why);
  const lost = [['cost_usd', 'number'], ['turns', 'number'], ['model', 'string']].filter(([k, t]) => typeof report[k] !== t).map(([k]) => k);
  if (lost.length) throw broken(`its result names no ${lost.join(', ')}`);
  return { why: `it takes the runner's flags, and the runner reads its result; it has ${tools.length} tools (--json names them)`, tools };
}

async function agentRules(ctx) {
  const { report, asked } = await agentRun(ctx, 200);
  if (!asked) throw unknown(`the program asked its API nothing (${report.said || report.crash || 'no reason given'})`);
  if (!asked.includes(RULE)) throw broken('the project\'s CLAUDE.md does not reach the model');
  return 'the project\'s CLAUDE.md reaches the model';
}

async function agentRetired(ctx) {
  const { report } = await agentRun(ctx, 404);
  const v = verdict(report, [], 1);
  if (report.api_error_status !== 404 || v.how !== 'released') throw broken(`the runner reads it as "${v.how}" (${v.why})`);
  return 'the runner reads the 404, and the card is released';
}

async function agentBypass(ctx) {
  if (ctx.root) throw unknown('this machine runs as root, and the program refuses the mode to root');
  const { report } = await agentRun(ctx, 200);
  if (!report.ended) throw broken(`the program does not start in the mode bypassPermissions (${report.said || report.crash || `exit ${report.exit}`})`);
  return 'the program starts in the mode bypassPermissions';
}

// The record of the session that runs this. It gives counts, and no word of the person.
function typedMessage(ctx) {
  let got;
  try { const { session, rows } = require('./transcript.js').here(ctx.env); got = require('../chat-yes.js').signsIn(rows, session); } catch (e) { throw unknown(e.message.split(';')[0]); }
  if (got.typed) return `${got.typed} message(s) of this session have the sign of a typed one${got.unsure ? `, and ${got.unsure} have no sure sign` : ''}`;
  if (got.unsure) throw broken(`none of the ${got.unsure} message(s) of this session that name no other sender has the sign of a typed one`);
  throw unknown('nobody typed in this session');
}

// ---------- the table ----------

const TABLE = [
  // GitHub Actions
  { id: 'actions-runtime', says: 'Each action the workflows use runs on a Node the runners have.', leans: ['src/node/runner/workflows.js', '.github/workflows/check.yml'], source: `${GH}actions/reference/workflows-and-actions/metadata-syntax`, probe: actionsRuntime, broken: 'Raise the named action to a version on a runtime the page lists.' },
  { id: 'job-limit', says: 'A job on a GitHub-hosted runner may run as long as the workflows and the settings ask.', leans: ['src/node/runner/workflows.js', 'src/settings.js'], source: `${GH}actions/reference/limits`, probe: jobLimit, broken: 'Lower timeout-minutes, work_minutes and batch_wait_min below the limit.' },
  { id: 'node-version', says: 'The Node the workflows ask for still gets fixes.', leans: ['src/node/runner/workflows.js'], source: 'https://github.com/nodejs/release#release-schedule', probe: nodeVersion, broken: 'Raise node-version in the workflows, and run the tests on it.' },
  { id: 'dispatch-by-token', says: 'A workflow_dispatch made with a workflow\'s own token starts a run.', leans: ['src/node/runner/merge.js', 'src/node/runner/run.js', 'src/commands/run.js', 'src/node/round.js', 'src/node/runner/workflows.js', '.github/workflows/release.yml'], source: `${GH}actions/concepts/security/github_token`, probe: reads(/`workflow_dispatch` and `repository_dispatch` events always create workflow runs/), broken: 'The check of a card\'s branch and the sweep that goes on do not start: start them by hand.' },
  { id: 'token-pull-request', says: 'The workflows of a pull request that a workflow\'s token opens do not run without a person\'s approval.', leans: ['src/node/runner/run.js', 'src/settings.js'], source: `${GH}actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow`, probe: reads(/approval-required/), broken: 'Read the page: where the check runs by itself now, empty the setting runner_check.' },
  { id: 'token-other-events', says: 'Any other event a workflow\'s token causes starts no workflow, so the gate\'s own writes do not loop.', leans: ['src/node/runner/workflows.js', 'src/node/round.js'], source: `${GH}actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow`, probe: reads(/events triggered by the `GITHUB_TOKEN` will not create a new workflow run/), broken: 'Make the gate leave out the events of the bots in flow.json.' },
  { id: 'concurrency-queue', says: 'A concurrency group with queue: max keeps every waiting run; without it GitHub drops all but the newest, which is what the merge wants.', leans: ['src/node/runner/workflows.js', 'src/node/round.js'], source: `${GH}actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency`, probe: reads(/`max`: Up to 100 jobs or workflow runs can be `pending`/), broken: 'A waiting sweep or event may be lost: read the page and change the groups in workflows.js.' },
  { id: 'run-annotations', says: 'A step may leave ten annotations of a kind, and the runner leaves at most two, the merge at most ten.', leans: ['src/node/runner/run.js', 'src/node/runner/watch.js'], source: `${GH}rest/checks/runs`, probe: reads(/limited to 10 warning annotations and 10 error annotations per step/), broken: 'watch reads the state of a run from them: read the page, and count the signs of a step.' },
  { id: 'dispatch-names-run', says: 'The answer to a workflow_dispatch names the run it started.', leans: ['src/node/runner/rest.js', 'src/node/runner/watch.js'], source: `${GH}rest/actions/workflows`, probe: reads(/`workflow_run_id`/), broken: 'Nothing stops: watch finds the run by its ask. Read the page, and correct rest.js.' },
  { id: 'dispatch-inputs', says: 'The inputs of one workflow_dispatch hold 65,535 characters together, and no input has a limit of its own.', leans: ['src/node/branches.js'], source: `${GH}actions/reference/workflows-and-actions/workflow-syntax`, probe: reads(/maximum payload for `inputs` is 65,535 characters/), broken: 'Set MOST in src/node/branches.js to the number of the page.' },
  { id: 'identity-token', says: 'A job with id-token: write finds the address and the token for its identity in two variables.', leans: ['src/node/runner/event.js', 'src/node/runner/workflows.js'], source: `${GH}actions/reference/security/oidc`, probe: reads(/ACTIONS_ID_TOKEN_REQUEST_URL[\s\S]*ACTIONS_ID_TOKEN_REQUEST_TOKEN|ACTIONS_ID_TOKEN_REQUEST_TOKEN[\s\S]*ACTIONS_ID_TOKEN_REQUEST_URL/), broken: 'No run signs in by the identity: set the secret ANTHROPIC_API_KEY until event.js is corrected.' },
  { id: 'identity-short', says: 'What the Claude API gives for an identity token of GitHub lives for minutes only, so the job of the agent asks for its identity itself, again and again.', leans: ['src/node/runner/event.js', 'src/node/runner/workflows.js'], source: `${API}manage-claude/workload-identity-federation`, probe: reads(/twice the remaining lifetime of the IdP JWT/), broken: 'Read the page: where one exchange can serve a whole run, the job claim can make it, and the job work needs no id-token.' },
  { id: 'job-machine', says: 'Each job of a run gets a machine of its own, so nothing the agent leaves on its machine reaches the hand-in.', leans: ['src/node/runner/workflows.js'], source: `${GH}actions/reference/workflows-and-actions/workflow-syntax`, probe: reads(/each job runs in a fresh instance of a runner image/), broken: 'Start no run: an agent may reach the token of the hand-in. Read the page.' },
  { id: 'job-rights', says: 'A job\'s token has only the permissions its job names.', leans: ['src/node/runner/workflows.js'], source: `${GH}actions/reference/workflows-and-actions/workflow-syntax`, probe: reads(/all of those that are not specified are set to `none`/), broken: 'Start no run: the job of the agent may write on GitHub. Read the page, and name each permission as none.' },
  { id: 'cache-mode', says: 'cache-mode: none keeps a job from the cache of the repository.', leans: ['src/node/runner/workflows.js'], source: `${GH}actions/reference/workflows-and-actions/dependency-caching`, probe: reads(/enforced with scoped cache tokens/), broken: 'An agent may leave a cache that a later workflow of the project takes: read the page.' },
  { id: 'dev-file', says: 'The dev file answers with a flow.html that has the command the workflows call: a first setup takes it from there.', leans: ['src/page/repo-setup.js', 'src/node/runner/setup.js', 'SE: .claude/agents/integrator.md'], source: workflows.DEV_URL, probe: devFile, broken: 'No project can be set up: look at the last run of the workflow pages.' },
  { id: 'programs', says: 'The programs the runner calls are on the machine: git, npm and sh.', leans: ['src/node/runner/git.js', 'src/node/runner/event.js', 'src/node/runner/run.js'], source: `${GH}actions/reference/runners/github-hosted-runners`, probe: programs, broken: 'Install the named program in a step before the runner\'s.' },
  { id: 'check-as-status', says: 'A rule of a branch does not count the check of a run started by workflow_dispatch, and counts a commit status that a workflow\'s token reports.', leans: ['src/node/runner/merge.js'], source: `${GH}pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks`, probe: reads(/they do not satisfy a required status check in a branch ruleset[\s\S]*you can create them with the `GITHUB_TOKEN` when the workflow has the `statuses: write` permission/), broken: 'Where main asks for a check, each blessed output waits for the person to merge it: read the page, and correct merge.js.' },
  // GitHub's API
  { id: 'github-api-version', says: 'GitHub still answers the version of its API that the tool names.', leans: ['src/node/door.js'], source: `${GH}rest/about-the-rest-api/api-versions`, probe: githubVersion, broken: 'Read what the next version changes, then raise GITHUB_VERSION in door.js.' },
  { id: 'quota-of-a-person', says: 'All sessions, tools and tokens of one person share one hourly quota of GitHub calls.', leans: ['src/node/github.js', 'src/node/door.js'], source: `${GH}rest/using-the-rest-api/rate-limits-for-the-rest-api`, probe: reads(/All of these requests count towards your personal rate limit of [\d,]+ requests per hour/), broken: 'Read the page: more sessions at once may be possible.' },
  { id: 'quota-of-a-workflow', says: 'The runs of one repository share another, smaller hourly quota.', leans: ['src/node/door.js', 'src/node/round.js'], source: `${GH}rest/using-the-rest-api/rate-limits-for-the-rest-api`, probe: reads(/rate limit for `GITHUB_TOKEN` is [\d,]+ requests per hour per repository/), broken: 'Read the page, and look at runs_per_hour and the number of runs at once.' },
  { id: 'unchanged-is-free', says: 'A signed-in question for an unchanged answer (304) costs no call of the quota.', leans: ['src/node/github.js', 'src/node/cache.js'], source: `${GH}rest/using-the-rest-api/best-practices-for-using-the-rest-api`, probe: reads(/does not count against your primary rate limit if a `304` response is returned/), broken: 'Each look at the cards costs the quota: look less often (integrator_check_min).' },
  // The Claude API
  { id: 'models', says: 'Each model of the tiers is active.', leans: ['src/model.js', 'src/settings.js'], source: `${API}about-claude/model-deprecations`, probe: models, broken: 'Put the replacement the page names into TIERS in model.js.' },
  { id: 'prices', says: 'The prices the tool counts with are the prices of the batch\'s model.', leans: ['src/node/runner/settings.js', 'src/node/runner/batch.js'], source: `${API}about-claude/pricing`, probe: prices, broken: 'Correct PRICE or BATCH_FACTOR in runner/settings.js: the batch\'s ceiling is wrong until then.' },
  { id: 'batch-rules', says: 'A batch takes the tool\'s ids and answers within 24 hours.', leans: ['src/node/runner/batch.js', 'src/node/runner/sweep.js'], source: `${API}build-with-claude/batch-processing`, probe: batchRules, broken: 'Read the page, and correct batch.js. Until then set batch to off.' },
  { id: 'api-closed-words', says: 'The runner knows the words of an API that takes no work: used-up credits and a spend cap.', leans: ['src/node/runner/verdict.js', 'src/node/door.js'], source: `${API}api/rate-limits`, probe: closedWords, broken: 'A closed API would read as a fault: add the new words to apiClosed in verdict.js.' },
  { id: 'api-version', says: 'The Claude API knows the version the tool names, and refuses an unsigned call with 401.', leans: ['src/node/runner/anthropic.js', 'src/node/runner/verdict.js'], source: `${API}api/versioning`, probe: apiVersion, broken: 'Read the migration page of the new version, then raise VERSION in anthropic.js.' },
  { id: 'sign-in-call', says: 'The cheapest model takes the runner\'s sign-in call, which turns thinking off.', leans: ['src/node/runner/anthropic.js'], source: `${API}build-with-claude/thinking/turn-off`, probe: signInCall, broken: 'No run gets past its sign-in: take thinking out of the call in anthropic.js probe.' },
  { id: 'identity-once', says: 'The Claude API takes each identity token once.', leans: ['src/node/runner/anthropic.js', 'src/node/runner/event.js'], source: `${API}manage-claude/workload-identity-federation`, probe: reads(/identity tokens that carry a `jti` claim are single-use/), broken: 'Read the page: one token for the whole job may do.' },
  // Claude Code in a job
  { id: 'agent-version', says: 'npm has the version of Claude Code the runner installs, and that version knows the models of the tiers.', leans: ['src/node/runner/agent.js', 'src/node/runner/event.js', 'SE: .github/workflows/flow-runner.yml'], source: `${CC}model-config`, probe: agentVersion, broken: 'Raise the version in CLAUDE_CODE in agent.js, once the workflow platform holds with the newest one.' },
  { id: 'agent-result', says: 'Claude Code takes the runner\'s flags and prints a result the runner can read.', leans: ['src/node/runner/agent.js', 'src/node/runner/verdict.js'], source: `${CC}cli-reference`, probe: agentResult, broken: 'Keep the version in agent.js; correct args or reader there before you raise it.' },
  { id: 'agent-bypass', says: 'Claude Code starts with all permissions in a job, where it does not run as root.', leans: ['src/node/runner/agent.js'], source: `${CC}permission-modes`, probe: agentBypass, broken: 'No run starts an agent: read the page for the mode a job may use now.' },
  { id: 'agent-rules', says: 'A run without a person still reads the project\'s CLAUDE.md.', leans: ['src/node/runner/agent.js'], source: `${CC}headless`, probe: agentRules, broken: 'The agent works without the project\'s rules, and perhaps without the identity: the page says that bare mode becomes the default; turn it off in args in agent.js.' },
  { id: 'agent-retired-model', says: 'Claude Code reports a model that is gone with the status 404.', leans: ['src/node/runner/verdict.js'], source: `${CC}agent-sdk/typescript`, probe: agentRetired, broken: 'A retired model would mark cards for the person: correct verdict.js.' },
  { id: 'agent-stays', says: 'DISABLE_AUTOUPDATER keeps Claude Code at the version that was installed.', leans: ['src/node/runner/agent.js'], source: `${CC}env-vars`, probe: reads(/`DISABLE_AUTOUPDATER`[^\n]*disable automatic background updates/), broken: 'The version may change under a run: find the new switch, and set it in agentEnv.' },
  { id: 'agent-identity', says: 'Claude Code signs in by the job\'s identity when the federation variables are set.', leans: ['src/node/runner/event.js', 'src/node/runner/agent.js'], source: `${CC}authentication`, probe: reads(/`ANTHROPIC_FEDERATION_RULE_ID` and `ANTHROPIC_ORGANIZATION_ID`, both set/), broken: 'Set the secret ANTHROPIC_API_KEY until the sign-in is corrected.' },
  // Sessions: no probe can show these without one.
  { id: 'session-allow-rules', says: 'The allow rules of a repository\'s settings may have no effect in a cloud session: it starts without trust in the folder.', leans: ['src/node/sessions.js', 'SE: .claude/settings.json'], source: `${CC}cloud-environments`, probe: reads(/`allow` rules[^\n]*\| No, in an Anthropic-hosted environment/), byHand: 'Start a cloud session in Accept edits with the repository as its one source. Ask it for one call that only .claude/settings.json allows, such as list_sessions. A prompt means that the rule has no effect.', broken: 'Read the page: where the rules count now, setup may promise it again.' },
  { id: 'session-several-repositories', says: 'A session with several repositories reads no permission rule, hook or env of any of them.', leans: ['src/node/sessions.js', 'SE: .claude/settings.json'], source: `${CC}settings`, probe: reads(/session with several repositories starts above the clones and reads only the `enabledPlugins`/), byHand: 'Start a cloud session with two repositories, and ask it for `echo $NODE_USE_ENV_PROXY`. An empty answer means that no env was read. Start integrators and workers with one repository.', broken: 'Read the page: one session for several repositories may keep its rules now.' },
  { id: 'session-auto-mode', says: 'Auto mode drops broad allow rules such as Bash(node:*) and keeps narrow ones.', leans: ['src/node/sessions.js', 'SE: .claude/settings.json'], source: `${CC}permission-modes`, probe: reads(/On entering auto mode, broad allow rules that grant arbitrary code execution are dropped/), byHand: 'In a session in Auto mode, ask for `node -e 1` and for the tool mcp__flow__settings. Look which of them the check of Auto mode reviews.', broken: 'Read the page, and correct the rules in src/node/sessions.js.' },
  { id: 'session-modes', says: 'A cloud session offers Accept edits, Plan and Auto, and never Bypass permissions.', leans: ['src/node/sessions.js', 'SE: .claude/agents/integrator.md'], source: `${CC}permission-modes`, probe: reads(/Cloud sessions\]\([^)]*\)\*\*: Accept edits, Plan, and Auto/), byHand: 'Open the mode menu of a new session on claude.ai/code, and read its entries.', broken: 'Read the page, and correct the mode in setup.js and in src/roles.js.' },
  { id: 'session-starts-session', says: 'Only a session that a person started may start sessions without asking.', leans: ['src/node/sessions.js', 'src/roles.js'], source: null, byHand: 'From a session you started, let it start a second one, and let that one start a third. A prompt in the second one means that it still holds: then the integrator, which the dispatcher starts, asks for each worker. Archive both.', broken: 'Correct who starts whom in how integrator.' },
  { id: 'session-tools', says: 'A cloud session has the tools that start, message and wake sessions, under the names of the allow list.', leans: ['src/node/sessions.js', 'src/roles.js'], source: null, byHand: 'Ask a new cloud session to list its tools whose names begin with mcp__claude-code-remote__, and compare them with the rules setup writes into .claude/settings.json.', broken: 'Correct the names in src/roles.js: the rules follow them.' },
  { id: 'session-long-call', says: 'A cloud session may cut a call of an MCP tool after 60 s, whatever the documented limit (28 hours, or `timeout` in .mcp.json) says.', leans: ['src/node/round.js', 'src/node/sessions.js', 'src/roles.js'], source: `${CC}mcp`, probe: reads(/add a `timeout` of at least 1000 to that server's configuration entry/), byHand: 'Seen on 22 Dec 2026, five times: MCP server "flow" tool "round" timed out after 60s. In a cloud session with a merge on its way, call round with wait: each call answers within a minute.', broken: 'Nothing stops: round answers before 60 s. Read the page, and correct ENTRY in src/node/sessions.js.' },
  { id: 'session-typed-message', says: 'The record of a session shows which message a person typed (origin human, turnOrigin human, promptSource sdk or typed; one that waited: queued_command with humanTurn), and what is from another session, a notice or a timer.', leans: ['src/chat-yes.js', 'src/node/transcript.js', 'src/commands/chat-yes.js'], source: null, probe: typedMessage, broken: 'No yes in the chat counts, and the person taps on the page: look at the rows of a session in which somebody typed, and correct talkOf in src/chat-yes.js.' },
  { id: 'session-new-tools', says: 'A guard that names tools knows every tool the agent has.', leans: ['SE: .claude/settings.json'], source: `${CC}tools-reference`, byHand: 'Run `node flow.html platform --only agent-result --json`, and compare its list `tools` with the table of the guard. Let the guard refuse a name it does not know.', broken: 'Give the new tool an entry in the guard.' },
];

// Runs the probes. Options: only (ids), dir (the project), fetchImpl, wait, spawnImpl, runImpl, now, root.
// Answers one { id, says, leans, source, state, why, hand, byHand, remedy, tools } for each row, in the table's order.
async function run({ only = [], ...opts } = {}) {
  const odd = only.filter((id) => !TABLE.some((r) => r.id === id));
  if (odd.length) throw new Error(`the table has no row "${odd.join(', ')}"; expected one of ${TABLE.map((r) => r.id).join(', ')}; remedy: --only with ids of the table`);
  const ctx = { now: Date.now(), root: process.getuid && process.getuid() === 0, wait: () => new Promise((r) => { setTimeout(r, 1000); }), env: process.env, ...opts, pages: new Map() };
  return Promise.all(TABLE.filter((r) => !only.length || only.includes(r.id)).map(async (r) => {
    const out = { id: r.id, says: r.says, leans: r.leans, source: r.source, state: OPEN, why: '', hand: !!r.byHand };
    try {
      const got = r.probe ? await r.probe(ctx, r) : 'no probe can show it';
      Object.assign(out, typeof got === 'string' ? { why: got } : got, { state: r.byHand ? OPEN : HOLDS });
    } catch (e) {
      // A probe that itself fails proves nothing about the platform.
      Object.assign(out, { state: e.state || OPEN, why: e.state ? e.message : `the probe failed: ${e.message}`, hand: false });
    }
    if (r.byHand) out.byHand = r.byHand;
    if (out.state === BROKEN) out.remedy = r.broken;
    return out;
  }));
}

// The exit code: 1 when a row is broken; with `strict` also when a probe could not run. The rows only a person can try
// never count.
const codeOf = (rows, strict = false) => (rows.some((r) => r.state === BROKEN || (strict && r.state === OPEN && !r.hand)) ? 1 : 0);

module.exports = { TABLE, run, codeOf, STATES: [HOLDS, BROKEN, OPEN] };
