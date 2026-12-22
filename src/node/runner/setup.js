// `setup` (SPEC R9.d, UC9): walks the person through putting the runner into a project: the file, the
// file of the sessions, the workflows, the old workflows, the labels, the Claude sign-in, the integrator and its workers, the pull requests by Actions and a
// dry run. It
// checks each step and writes nothing without saying what: without `write` it only says what it would write.
const fs = require('fs');
const path = require('path');
const def = require('../../definition.js');
const workflows = require('./workflows.js');
const project = require('../project.js');
const runnerSettings = require('./settings.js');
const toolfile = require('../toolfile.js');
const { FILE } = require('../../manifest.js');
const yaml = require('../../yaml.js');

// The workflows of SE's runner before se-flow: with them, two runners would work the same cards. Setup names them;
// it never deletes a file of the project.
const OLD_WORKFLOWS = ['card-runner.yml', 'card-gate.yml', 'card-sweep.yml'].concat(workflows.RETIRED);

// What the repository's .claude/settings.json allows, so the integrator and its workers run without asking (SE #2954,
// without create_trigger: no session makes a scheduled task). Held here once; setup checks the project's file against
// it. Every session runs in Auto mode (the person, 21 Dec): the person starts the integrator in the app, and the
// integrator starts each worker with permission_mode auto. Claude Code's pages say that a cloud session may give an allow rule of a
// repository no effect, and that a session with several repositories reads none of its settings (`platform`, the rows
// session-*): so Auto mode carries the integrator, and the list only saves questions where it counts.
const SESSION_ALLOW = [
  ...['list_sessions', 'get_session', 'list_events', 'create_session', 'send_message', 'send_later', 'subscribe_pr_activity', 'unsubscribe_pr_activity'].map((t) => `mcp__claude-code-remote__${t}`),
  'Bash(curl -fsSL -o /tmp/flow.html https://mb-89.github.io/se-flow/dev/)',
  // Auto mode drops broad interpreter rules such as Bash(node:*) and keeps narrow ones (SE #2958): the flow tool's own.
  // A command that starts with a variable assignment matches no rule (SE #2959), so the flow command has no prefix.
  'Bash(node /tmp/flow.html:*)',
  'Bash(node:*)',
  'Bash(npm:*)',
  'Bash(git:*)',
  'Bash(gh api:*)',
  'Bash(sh RUNME.cmd:*)',
];

// The environment .claude/settings.json gives every session: node takes the proxy and its CAs from it, so the flow
// command needs no prefix (SE #2959).
const SESSION_ENV = { NODE_USE_ENV_PROXY: '1', NODE_EXTRA_CA_CERTS: '/root/.ccr/ca-bundle.crt' };

// The agent files that start the integrator and a worker; each only starts its role's `how` (SE #2955).
const AGENTS = { integrator: 'how integrator', worker: 'how agent' };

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
  add(g.claim, 'claimed by the runner');
  add(g.suspect, 'of an earlier version: it asks nothing now');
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

// The values of a key in a workflow, wherever it stands: { line, at, value } each. `at`: its indent, or -1 inside a line.
// `value`: as YAML, or undefined where the reader does not know the form. It takes no whole workflow: scripts stand in
// block strings.
function valuesAt(text, key) {
  const lines = text.split(/\r?\n/);
  return lines.flatMap((l, i) => {
    if (/^\s*#/.test(l) || !new RegExp(`\\b${key}["']?\\s*:`).test(l)) return [];
    if (!new RegExp(`^\\s*(["']?)${key}\\1\\s*:`).test(l)) return [{ line: l, at: -1 }];
    const at = l.search(/\S/);
    const more = lines.slice(i + 1);
    const end = more.findIndex((x) => /^\s*[^\s#]/.test(x) && x.search(/\S/) <= at);
    let value;
    try { value = Object.values(yaml.parse([l, ...more.slice(0, end < 0 ? more.length : end)].map((x) => x.slice(at)).join('\n')))[0]; } catch (e) { /* unknown */ }
    return [{ line: l, at, value }];
  });
}

// The workflow the hand-in starts on the agent's branch (runner_check): it runs the agent's code with its own token. Without
// a permissions line that token has what the repository gives by default, which may be the right to write. So the workflow
// names its rights, and none of them writes (R7.h). A form this look does not know counts as no answer.
function checkStep(root, wf) {
  if (!wf) return { says: ['The setting runner_check is empty: the runner starts no check.'] };
  const rel = `.github/workflows/${wf}`;
  let text;
  try { text = fs.readFileSync(path.join(root, rel), 'utf8'); } catch (e) {
    return { status: 'todo', says: [`${rel} is not in the project, and the setting runner_check names it; remedy: add the workflow, or set runner_check to the one the base branch requires.`] };
  }
  const says = [];
  const rights = valuesAt(text, 'permissions');
  if (!rights.some((x) => x.at === 0)) says.push(`${rel} names no rights at its top, so the code of an agent's branch may run with a token that writes; remedy: add "permissions:" and under it "  contents: read".`);
  const reads = (v) => v === 'read-all' || (v && typeof v === 'object' && Object.values(v).every((x) => ['read', 'none'].includes(x)));
  for (const x of rights.filter((r) => !reads(r.value))) says.push(`${rel} runs the code of an agent's branch, and gives it a right to write, or one setup cannot read: ${x.value ? `permissions: ${JSON.stringify(x.value)}` : x.line.trim()}; remedy: name each right with read or none, and do other work in a workflow of its own, which runs on the base branch only.`);
  const on = (valuesAt(text, 'on').find((x) => x.at === 0) || {}).value;
  if (![].concat(on && typeof on === 'object' && !Array.isArray(on) ? Object.keys(on) : on).includes('workflow_dispatch')) says.push(`${rel} has no workflow_dispatch that setup can read, so the runner may not start it on the branch; remedy: add "workflow_dispatch:" under "on:".`);
  return says.length ? { status: 'todo', says } : { says: [`${rel}: it reads only, and the runner can start it.`] };
}

// One step: { id, title, status: 'ok' | 'todo' | 'wrote' | 'unknown', says: [lines] }.
// `tool`: the flow.html that runs, or null from the sources.
async function walk({ root, repo, gh, write = false, tool = null }) {
  const steps = [];
  const step = (id, title) => { const s = { id, title, status: 'ok', says: [] }; steps.push(s); return s; };

  const file = step('file', 'The file');
  file.says.push(`Each job of the workflows takes flow.html from se-flow's dev file (${workflows.DEV_URL}) when it starts, so they need no update.`);
  const values = valuesOf(root);
  for (const id of ['trace', 'agent_setup']) {
    if (values[id] && !fs.existsSync(path.join(root, values[id]))) { file.status = 'todo'; file.says.push(`The setting ${id} names ${values[id]}, which is not in the project; remedy: add the file, or fix the setting.`); }
  }
  const loaded = project.load(root);
  if ((loaded.retired || []).length) { file.status = 'todo'; file.says.push(`${loaded.from} names ${loaded.retired.join(', ')}, which the tool reads no more; remove them.`); }

  Object.assign(step('tool', 'The file of the sessions'), toolfile.look({ root, running: tool, write, dev: workflows.DEV_URL }));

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

  Object.assign(step('check', 'The check of a pull request'), checkStep(root, values.runner_check));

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
    '  The agent\'s job can ask GitHub for the identity of this repository. Another service that trusts it (a cloud, a package registry) must ask for more than the repository\'s name: the workflow or the environment too.',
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

  // The integrator and its workers (how integrator): the person, or the project's agent, starts the integrator, which
  // starts each worker itself. Two agent files start them, and .claude/settings.json allows what they call.
  const sessions = step('sessions', 'The integrator and its workers');
  for (const [name, how] of Object.entries(AGENTS)) {
    const file = path.join('.claude', 'agents', `${name}.md`);
    let text = '';
    try { text = fs.readFileSync(path.join(root, file), 'utf8'); } catch (e) { text = ''; }
    if (!text) { sessions.status = 'todo'; sessions.says.push(`${file} is missing: copy it from SE (https://github.com/mb-89/SE/blob/main/${file}) and put this repository's name in it.`); } else if (!text.includes(how)) { sessions.status = 'todo'; sessions.says.push(`${file} does not run ${how}; it only starts the role, and se-flow's ${how} is the procedure.`); }
    const loads = text.split('\n').filter((l) => l.includes(workflows.DEV_URL) || l.includes('/tmp/flow.html'));
    if (loads.length) { sessions.status = 'todo'; sessions.says.push(`${file} takes the tool from elsewhere ("${loads[0].trim().slice(0, 120)}"), so each session downloads it; expected node ${FILE} ${how}, the file of the project.`); }
  }
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(path.join(root, '.claude', 'settings.json'), 'utf8')) || {}; } catch (e) { cfg = {}; }
  const allowed = (cfg.permissions || {}).allow || [];
  const missing = SESSION_ALLOW.filter((t) => !allowed.includes(t));
  if (missing.length) {
    sessions.status = 'todo';
    sessions.says.push(`.claude/settings.json does not allow ${missing.join(', ')}; add them to permissions.allow and commit it: where the session reads the file, each other call asks.`);
  }
  const env = cfg.env || {};
  const unset = Object.entries(SESSION_ENV).filter(([k, v]) => env[k] !== v).map(([k, v]) => `${k}=${v}`);
  if (unset.length) {
    sessions.status = 'todo';
    sessions.says.push(`.claude/settings.json's env does not set ${unset.join(', ')}; add them, so node reaches GitHub through the proxy and the flow command needs no prefix.`);
  }
  if (sessions.status === 'ok') sessions.says.push('The agent files and .claude/settings.json are in place.');
  sessions.says.push(`Start the integrator in claude.ai/code: a cloud session with the repository ${repo || '<owner>/<name>'} as its only source (with several, a session reads no repository's settings), the agent integrator, on Opus, effort high, in Auto mode (in Accept edits every create_session asks). It runs until you close it.`);

  const prs = step('pull-requests', 'Pull requests by Actions');
  prs.status = 'unknown';
  prs.says.push('In the repository, open Settings, Actions, General. Under "Workflow permissions", tick "Allow GitHub Actions to create and approve pull requests". Without it a build is handed in without its pull request.');

  const merges = step('merge', 'The merge of blessed outputs');
  if (values.merge !== 'on') merges.says.push('The setting merge is off: somebody merges each blessed output by hand.');
  else {
    merges.status = 'unknown';
    merges.says.push(`${workflows.WORKFLOWS.merge.name} merges the pull request of a blessed card once ${values.runner_check || 'runner_check'} is green with the newest ${values.runner_base} in it. A rule of ${values.runner_base} (Settings, Rules) may ask for a pull request, for the jobs of that workflow as required checks, and for branches that are up to date: the tool meets these three, and needs no place in the list of who may pass the rule by. It cannot meet a required approval, or a check of another workflow: then each blessed card waits for you, and says so.`);
    if (!values.visible) merges.says.push('The setting visible is empty, so every output waits for your yes. Name in it the paths a person sees, and the tool accepts an output with green checks that changes none of them.');
    if (!values.after_merge) merges.says.push('A push by the tool starts no workflow. Where one runs on each push to the base (Pages, a deploy), give it workflow_dispatch and name it in the setting after_merge.');
  }

  const dry = step('dry-run', 'A dry run');
  dry.status = 'unknown';
  dry.says.push(`In the Actions tab, choose ${workflows.WORKFLOWS.runner.name} and "Run workflow" with a card and dry_run ticked. Its summary says whether the runner would take the card. Here: node flow.html run --card <n> --dry-run.`);

  return steps;
}

function text(steps) {
  const mark = { ok: 'done', wrote: 'written', todo: 'to do', unknown: 'check by hand' };
  return steps.map((s, i) => [`${i + 1}. ${s.title}: ${mark[s.status]}`, ...s.says.map((l) => `   ${l}`)].join('\n')).join('\n');
}

module.exports = { walk, text, files, labelsOf, OLD_WORKFLOWS, SESSION_ALLOW, SESSION_ENV, AGENTS };
