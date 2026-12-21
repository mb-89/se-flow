// `setup` (SPEC R9.d, UC9): walks the person through putting the runner into a project: the file, the workflows,
// the old workflows, the labels, the Claude sign-in, the pull requests by Actions, a dry run and the switch. It
// checks each step and writes nothing without saying what: without `write` it only says what it would write.
const fs = require('fs');
const path = require('path');
const def = require('../../definition.js');
const workflows = require('./workflows.js');
const project = require('../project.js');
const runnerSettings = require('./settings.js');

// The workflows of SE's runner before se-flow: with them, two runners would work the same cards. Setup names them;
// it never deletes a file of the project.
const OLD_WORKFLOWS = ['card-runner.yml', 'card-gate.yml', 'card-sweep.yml'].concat(workflows.RETIRED);

// The session tools the relay and the integrator call (list the sessions, read one, start one, message one); the
// repository's .claude/settings.json allows them, or each call asks (SE #2951).
const SESSION_TOOLS = ['list_sessions', 'get_session', 'list_events', 'create_session', 'send_message'].map((t) => `mcp__claude-code-remote__${t}`);

// The labels of the flow, from flow.json (card A2): each state's labels, each mark's label, and the card, milestone,
// claim and suspect labels of its github section.
function labelsOf(d = def) {
  const out = new Map();
  const add = (name, description) => { if (name && !out.has(name)) out.set(name, { name, description }); };
  for (const s of d.states || []) for (const l of s.labels || []) add(l, `state: ${s.label || s.id}`);
  for (const [id, m] of Object.entries(d.marks || {})) add(m.label, `mark: ${id}`);
  const g = d.github || {};
  add(g.card, 'a card of the flow');
  add(g.milestone, 'a milestone of the flow');
  add(g.claim, 'claimed by the runner: a lease');
  add(g.suspect, 'the watchdog asks the claim to renew');
  return [...out.values()];
}

// The values the workflows are written with: the defaults and the project's section (no repository variable: those
// count while a job runs).
const valuesOf = (root) => runnerSettings.load({}, project.load(root).values);

// The files setup writes: path in the project -> text.
function files(values = runnerSettings.load({})) {
  const out = {};
  for (const [id, w] of Object.entries(workflows.WORKFLOWS)) out[`.github/workflows/${w.file}`] = workflows[id](values);
  return out;
}

// One step: { id, title, status: 'ok' | 'todo' | 'wrote' | 'unknown', says: [lines] }.
async function walk({ root, repo, gh, write = false }) {
  const steps = [];
  const step = (id, title) => { const s = { id, title, status: 'ok', says: [] }; steps.push(s); return s; };

  const file = step('file', 'The file');
  file.says.push(`Each job of the workflows takes flow.html from se-flow's dev file (${workflows.DEV_URL}) when it starts: the project keeps no copy and no pin.`);
  const values = valuesOf(root);
  for (const id of ['trace', 'agent_setup']) {
    if (values[id] && !fs.existsSync(path.join(root, values[id]))) { file.status = 'todo'; file.says.push(`The setting ${id} names ${values[id]}, which is not in the project; remedy: add the file, or fix the setting.`); }
  }

  const wf = step('workflows', 'The workflows');
  for (const [rel, text] of Object.entries(files(values))) {
    const at = path.join(root, rel);
    const now = fs.existsSync(at) ? fs.readFileSync(at, 'utf8') : null;
    if (now === text) { wf.says.push(`${rel}: as setup writes it.`); continue; }
    const what = now === null ? 'writes' : 'rewrites';
    if (write) {
      fs.mkdirSync(path.dirname(at), { recursive: true });
      fs.writeFileSync(at, text);
      wf.status = 'wrote';
      wf.says.push(`${rel}: written (${what === 'writes' ? 'new' : 'replaced the old text'}). Commit it.`);
    } else {
      wf.status = 'todo';
      wf.says.push(`${rel}: setup --write ${what} it.`);
    }
  }

  const old = step('old-workflows', 'The old workflows');
  const found = OLD_WORKFLOWS.filter((f) => fs.existsSync(path.join(root, '.github/workflows', f)));
  if (!found.length) old.says.push('No workflow of an old runner is in the project.');
  else {
    old.status = 'todo';
    for (const f of found) old.says.push(`.github/workflows/${f}: a workflow of the old runner. It must go, or two runners work the same cards: remove it in the same pull request (git rm .github/workflows/${f}). Setup does not delete it.`);
  }

  const labels = step('labels', 'The labels');
  const wanted = labelsOf();
  if (!wanted.length) labels.says.push('flow.json names no labels yet (card A2 adds them); nothing to make.');
  else if (!gh) { labels.status = 'unknown'; labels.says.push(`Without a token setup cannot read the labels. Remedy: set GH_TOKEN and pass --repo; it makes ${wanted.length} labels.`); }
  else {
    const have = new Set((await gh.labels()).map((l) => l.name));
    const missing = wanted.filter((l) => !have.has(l.name));
    if (!missing.length) labels.says.push(`All ${wanted.length} labels are there.`);
    for (const l of missing) {
      if (write) { await gh.addLabel(l.name, l.color || 'ededed', l.description || ''); labels.status = 'wrote'; labels.says.push(`${l.name}: made.`); }
      else { labels.status = 'todo'; labels.says.push(`${l.name}: missing; setup --write makes it.`); }
    }
  }

  const signIn = step('sign-in', 'The Claude sign-in for the runner');
  let names = null;
  if (gh) {
    try { names = new Set([...(await gh.variables()), ...(await gh.secrets())].map((x) => x.name)); } catch (e) { names = null; }
  }
  const how = [
    'In claude.ai, open Settings, Billing, "API credits", and link the plan to a Console organization.',
    'Either way works; the first one set is used:',
    '- No stored key: in the Console, "Get API key", "CI pipeline", GitHub Actions. Allow the event workflow_dispatch. Add the repository variables ANTHROPIC_FEDERATION_RULE_ID and ANTHROPIC_ORGANIZATION_ID, and ANTHROPIC_SERVICE_ACCOUNT_ID and ANTHROPIC_WORKSPACE_ID where the Console names them.',
    '- A key: the repository secret ANTHROPIC_API_KEY. The batch sweep (half the price) signs in either way.',
    'Without a sign-in every run is a dry run: it names the card it would claim and writes nothing.',
  ];
  if (names === null) { signIn.status = 'unknown'; signIn.says.push('Setup cannot read the repository variables and secrets (a token with admin rights reads them); check them by hand.', ...how); }
  else {
    const identity = names.has('ANTHROPIC_FEDERATION_RULE_ID') && names.has('ANTHROPIC_ORGANIZATION_ID');
    const key = names.has('ANTHROPIC_API_KEY');
    if (identity || key) signIn.says.push(`Signed in with ${[identity && "GitHub's identity token", key && 'the key ANTHROPIC_API_KEY'].filter(Boolean).join(' and ')}.`);
    else { signIn.status = 'todo'; signIn.says.push(...how); }
  }

  // The relay (how relay): one persistent haiku session per repository, with the repository as its source, which its
  // own hourly scheduled task wakes. There is no doorbell for now: a task's API trigger always starts a new session,
  // and that session has no session tools (the integrator's tests, 21 Dec). The relay and the integrator need the
  // session tools allowed in the repository, or every call asks.
  const relay = step('relay', 'The relay');
  relay.says.push(
    `Start the relay: in claude.ai/code, a new cloud session with the repository ${repo || '<owner>/<name>'} as its source (without it the session cannot reach GitHub), the model haiku, told to run node flow.html how relay.`,
    'Ask it to create its own hourly scheduled task, bound to its session (a few minutes past the hour). In auto mode, allow that once in the session when it asks. Setup cannot see the session; check it in claude.ai/code.',
  );
  let allowed = [];
  try { allowed = ((JSON.parse(fs.readFileSync(path.join(root, '.claude', 'settings.json'), 'utf8')).permissions || {}).allow) || []; } catch (e) { allowed = []; }
  const missingTools = SESSION_TOOLS.filter((t) => !allowed.includes(t));
  if (missingTools.length) {
    relay.status = 'todo';
    relay.says.push(`.claude/settings.json in the repository does not allow ${missingTools.join(', ')}; add them to permissions.allow and commit it, or each call of the relay and the integrator asks "Allow once".`);
  } else relay.says.push('.claude/settings.json allows the session tools the relay and the integrator use.');
  const fireUrl = (names && names.has('FLOW_INTEGRATOR_FIRE_URL')) || !!values.integrator_fire_url;
  if (fireUrl) {
    relay.status = 'todo';
    relay.says.push('FLOW_INTEGRATOR_FIRE_URL (integrator_fire_url) is set: unset it. There is no doorbell for now: a fire starts a new session that cannot reach the relay or the integrator.');
  }
  if (relay.status === 'ok') relay.status = 'unknown';

  const prs = step('pull-requests', 'Pull requests by Actions');
  prs.status = 'unknown';
  prs.says.push('In the repository, open Settings, Actions, General. Under "Workflow permissions", tick "Allow GitHub Actions to create and approve pull requests". Without it a build is handed in without its pull request.');

  const dry = step('dry-run', 'A dry run');
  dry.status = 'unknown';
  dry.says.push(`In the Actions tab, choose ${workflows.WORKFLOWS.runner.name} and "Run workflow" with a card and dry_run ticked. Its summary says whether the runner would take the card. Here: node flow.html run --card <n> --dry-run.`);

  // Nothing starts by itself (PLAN.md "How the work runs"): the integrator starts each run, and the ring wakes it.
  const ring = step('integrator', 'The integrator and its doorbell');
  if (names && !names.has('FLOW_INTEGRATOR_FIRE_TOKEN')) { ring.status = 'todo'; ring.says.push('The repository secret FLOW_INTEGRATOR_FIRE_TOKEN is not set: no ring reaches the integrator, and it only looks every integrator_check_min.'); }
  else if (names ? !names.has('FLOW_INTEGRATOR_FIRE_URL') : !values.integrator_fire_url) { ring.status = names ? 'todo' : 'unknown'; ring.says.push('The repository variable FLOW_INTEGRATOR_FIRE_URL is not set (the relay task\'s fire URL; never in flow.yaml): no ring reaches the integrator, and it only looks every integrator_check_min.'); }
  else ring.says.push('The ring reaches the integrator task.');
  ring.says.push('No run starts by itself: the integrator starts each one (node flow.html how integrator).');

  return steps;
}

function text(steps) {
  const mark = { ok: 'done', wrote: 'written', todo: 'to do', unknown: 'check by hand' };
  return steps.map((s, i) => [`${i + 1}. ${s.title}: ${mark[s.status]}`, ...s.says.map((l) => `   ${l}`)].join('\n')).join('\n');
}

module.exports = { walk, text, files, labelsOf, OLD_WORKFLOWS, SESSION_TOOLS };
