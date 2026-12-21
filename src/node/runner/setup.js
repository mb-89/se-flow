// `setup` (SPEC R9.d, UC9): walks the person through putting the runner into a project: the file, the workflows,
// the labels, the Claude sign-in, the pull requests by Actions, a dry run and the switch. It checks each step and
// writes nothing without saying what: without `write` it only says what it would write.
const fs = require('fs');
const path = require('path');
const def = require('../../definition.js');
const workflows = require('./workflows.js');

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

// The files setup writes: path in the project -> text.
function files(flow) {
  const out = {};
  for (const [id, w] of Object.entries(workflows.WORKFLOWS)) out[`.github/workflows/${w.file}`] = workflows[id](flow);
  return out;
}

// One step: { id, title, status: 'ok' | 'todo' | 'wrote' | 'unknown', says: [lines] }.
async function walk({ root, flow, repo, gh, write = false }) {
  const steps = [];
  const step = (id, title) => { const s = { id, title, status: 'ok', says: [] }; steps.push(s); return s; };

  const file = step('file', 'The file');
  if (fs.existsSync(path.join(root, flow))) file.says.push(`${flow} is in the project; the workflows run it from there, so the project keeps its pinned version.`);
  else { file.status = 'todo'; file.says.push(`${flow} is not in the project at ${root}. Copy flow.html there and commit it, or pass --path.`); }

  const wf = step('workflows', 'The workflows');
  for (const [rel, text] of Object.entries(files(flow))) {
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
    '- No stored key: in the Console, "Get API key", "CI pipeline", GitHub Actions. Allow the events schedule and workflow_dispatch. Add the repository variables ANTHROPIC_FEDERATION_RULE_ID and ANTHROPIC_ORGANIZATION_ID, and ANTHROPIC_SERVICE_ACCOUNT_ID and ANTHROPIC_WORKSPACE_ID where the Console names them.',
    '- A key: the repository secret ANTHROPIC_API_KEY. The batch sweep (half the price) needs it.',
    'Without a sign-in every run is a dry run: it names the card it would claim and writes nothing.',
  ];
  if (names === null) { signIn.status = 'unknown'; signIn.says.push('Setup cannot read the repository variables and secrets (a token with admin rights reads them); check them by hand.', ...how); }
  else {
    const identity = names.has('ANTHROPIC_FEDERATION_RULE_ID') && names.has('ANTHROPIC_ORGANIZATION_ID');
    const key = names.has('ANTHROPIC_API_KEY');
    if (identity || key) signIn.says.push(`Signed in with ${[identity && "GitHub's identity token", key && 'the key ANTHROPIC_API_KEY'].filter(Boolean).join(' and ')}.${key ? '' : ' The batch sweep needs the key; without it, every card goes at the full price.'}`);
    else { signIn.status = 'todo'; signIn.says.push(...how); }
  }

  const prs = step('pull-requests', 'Pull requests by Actions');
  prs.status = 'unknown';
  prs.says.push('In the repository, open Settings, Actions, General. Under "Workflow permissions", tick "Allow GitHub Actions to create and approve pull requests". Without it a build is handed in without its pull request.');

  const dry = step('dry-run', 'A dry run');
  dry.status = 'unknown';
  dry.says.push(`In the Actions tab, choose ${workflows.WORKFLOWS.runner.name} and "Run workflow" with dry_run ticked. Its summary names the card it would claim, the box and the price. Here: node ${flow} run --dry-run.`);

  const sw = step('switch', 'The switch');
  if (names && names.has('FLOW_RUNNER_SWITCH')) sw.says.push('FLOW_RUNNER_SWITCH is set; the hourly start works a card while it is on.');
  else { sw.status = names ? 'todo' : 'unknown'; sw.says.push('To start the cycle, add the repository variable FLOW_RUNNER_SWITCH with the value on. Each run that hands a card in starts the next one. Any other value stops the hourly start.'); }

  return steps;
}

function text(steps) {
  const mark = { ok: 'done', wrote: 'written', todo: 'to do', unknown: 'check by hand' };
  return steps.map((s, i) => [`${i + 1}. ${s.title}: ${mark[s.status]}`, ...s.says.map((l) => `   ${l}`)].join('\n')).join('\n');
}

module.exports = { walk, text, files, labelsOf };
