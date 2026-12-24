// `setup` (SPEC R9.d, UC9): walks the person through putting the runner into a project: the file, the
// file of the sessions, the workflows, the old workflows, the labels, the Claude sign-in, the three agents, the person's words, the pull requests by Actions and a
// dry run. It
// checks each step and writes nothing without saying what: without `write` it only says what it would write.
const fs = require('fs');
const path = require('path');
const parts = require('../../parts.js');
const signs = require('./sign-in.js');
const workflows = require('./workflows.js');
const project = require('../project.js');
const runnerSettings = require('./settings.js');
const toolfile = require('../toolfile.js');
const pins = require('../pin.js');
const { ways } = require('./ways.js');
const { FILE } = require('../../manifest.js');
const sessions = require('../sessions.js');
const yaml = require('../../yaml.js');
const { filesOf } = require('../../settings.js');

// The workflows of SE's runner before se-flow: with them, two runners would work the same cards. Setup names them;
// it never deletes a file of the project.
const OLD_WORKFLOWS = ['card-runner.yml', 'card-gate.yml', 'card-sweep.yml'].concat(workflows.RETIRED);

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

// The integration branch, `runner_base`. The project says it: setup asks GitHub once for the default branch, and writes the
// setting where that is not the one the tool takes by itself. No run and no session guesses it later.
async function baseStep(s, { root, gh, write }) {
  const { values, source } = project.load(root);
  const base = values.runner_base;
  const said = source.runner_base !== 'default';
  if (!gh || !gh.defaultBranch) { s.says.push(`Work starts from ${base} and goes back into it (${said ? source.runner_base : 'no setting says otherwise'}). Without a token setup cannot ask GitHub whether that is right.`); if (!said) s.status = 'unknown'; return; }
  try {
    const main = said ? base : await gh.defaultBranch();
    if (main && main !== base) {
      const line = `runner_base: ${main}`;
      const done = write && project.add(root, 'runner_base', main);
      s.status = done ? 'wrote' : 'todo';
      s.says.push(`The repository's default branch is ${main}, and no setting names it: ${done ? `${done.file} names it now (${line}). Commit it.` : write ? `write "${line}" into the project's section by hand; setup cannot add it to this file.` : `setup --write writes "${line}".`}`);
    } else if (!(await gh.hasBranch(base))) { s.status = 'todo'; s.says.push(`The setting runner_base names ${base}, and the repository has no such branch: no build can start; remedy: correct it in ${said ? source.runner_base : 'flow.yaml'}, or push the branch.`); } else s.says.push(`Work starts from ${base} and goes back into it.`);
  } catch (e) { s.status = 'unknown'; s.says.push(`GitHub did not answer for the base branch: ${e.message}. Remedy: run setup again later.`); }
}

// One step: { id, title, status: 'ok' | 'todo' | 'wrote' | 'unknown', says: [lines] }.
// `tool`: the flow.html that runs, or null from the sources.
async function walk({ root, repo, gh, write = false, tool = null, signedIn = null, pin = '' }) {
  const steps = [];
  const step = (id, title) => { const s = { id, title, status: 'ok', says: [] }; steps.push(s); return s; };

  const file = step('file', 'The file');
  file.says.push(`Each job of the workflows takes ${FILE} of the default branch when it starts, the same file that the sessions run: a new version comes in as one commit, and the workflows need no update. A pull request that changes it changes no job before it is merged.`);
  await baseStep(step('base', 'The base branch'), { root, gh, write });
  const values = valuesOf(root);
  for (const [id, name] of [['trace', values.trace], ['agent_setup', values.agent_setup], ...filesOf(values.records).map((f) => ['records', f])]) {
    if (name && !fs.existsSync(path.join(root, name))) { file.status = 'todo'; file.says.push(`The setting ${id} names ${name}, which is not in the project; remedy: add the file, or fix the setting.`); }
  }
  const loaded = project.load(root);
  if ((loaded.retired || []).length) { file.status = 'todo'; file.says.push(`${loaded.from} names ${loaded.retired.join(', ')}, which the tool reads no more; remove them.`); }

  const its = step('tool', 'The file of the sessions');
  Object.assign(its, pins.look({ root, running: tool, write, pin, dev: workflows.DEV_URL }) || toolfile.look({ root, running: tool, write, dev: workflows.DEV_URL }));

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

  // What is in the project comes before what GitHub must answer: a used-up rate limit costs no file.
  // The three agents (src/node/sessions.js). Claude Code's pages: a session with several repositories reads none of their
  // settings and servers, and a session on Anthropic's machines gives an allow rule of the repository no effect
  // (`platform`, the rows session-*). So setup promises no start without a question.
  const agents = step('sessions', 'The three agents');
  Object.assign(agents, sessions.look({ root, write }));
  agents.says.push(`Then start the dispatcher in the Claude app: a session with the agent dispatcher, in Auto mode. It starts one integrator for each repository with work, with ${repo || '<owner>/<name>'} as the only source, and the integrator starts the workers. In a cloud session the allow rules do not count (seen on 22 Dec 2026, as Claude Code's page cloud-environments says): Auto mode checks each call by what the tool says of itself, and the agents do not depend on the rules. What Auto mode may refuse them, and what they do then, is in how dispatcher, how integrator and how agent.`);
  Object.assign(step('work-model', 'Who works here, in your words'), sessions.lookAtModel({ root, write }));

  const labels = step('labels', 'The labels');
  const wanted = parts.labelsOf();
  if (!wanted.length) labels.says.push('flow.json names no labels yet (card A2 adds them); nothing to make.');
  else if (!gh) { labels.status = 'unknown'; labels.says.push(`Without a token setup cannot read the labels. Remedy: set GH_TOKEN and pass --repo; it makes ${wanted.length} labels.`); }
  else try {
    const have = new Set((await gh.labels()).map((l) => l.name));
    const missing = wanted.filter((l) => !have.has(l.name));
    if (!missing.length) labels.says.push(`All ${wanted.length} labels are there.`);
    for (const l of missing) {
      if (write) { await gh.addLabel(l.name, l.color || parts.LABEL_COLOR, l.description || ''); labels.status = 'wrote'; labels.says.push(`${l.name}: made.`); }
      else { labels.status = 'todo'; labels.says.push(`${l.name}: missing; setup --write makes it.`); }
    }
  } catch (e) { labels.status = 'todo'; labels.says.push(`GitHub did not answer for the labels: ${e.message}. Remedy: run setup again later; the files above are done.`); }

  const signIn = step('sign-in', 'The Claude sign-in for the runner');
  let names = null;
  if (gh) {
    try { names = new Set([...(await gh.variables()), ...(await gh.secrets())].map((x) => x.name)); } catch (e) { names = null; }
  }
  const how = [
    parts.CREDITS,
    'Either way works; the first one set is used:',
    '- No stored key: in the Console, "Get API key", "CI pipeline", GitHub Actions. Allow the event workflow_dispatch. Add the repository variables ANTHROPIC_FEDERATION_RULE_ID and ANTHROPIC_ORGANIZATION_ID, and ANTHROPIC_SERVICE_ACCOUNT_ID and ANTHROPIC_WORKSPACE_ID where the Console names them.',
    '  The agent\'s job can ask GitHub for the identity of this repository. Another service that trusts it (a cloud, a package registry) must ask for more than the repository\'s name: the workflow or the environment too.',
    `- A key: the repository secret ${parts.SECRET}. The batch sweep (half the price) signs in either way.`,
    'Without a sign-in every run is a dry run: it names the card it would claim and writes nothing.',
  ];
  // What a round reads, for GitHub gives it no names either: with `false` there, it starts no run at all.
  const wrote = signs.read(root);
  let answer = signedIn;
  if (names === null) {
    const has = signedIn === null ? (wrote || {}).sign_in : signedIn;
    if (has) signIn.says.push(`You said that the project has a sign-in (${signs.FILE}).`);
    else {
      signIn.status = has === false ? 'todo' : 'unknown';
      signIn.says.push(has === false ? `You said that the project has no sign-in (${signs.FILE}): each round gives its cards to sessions and starts no run.` : 'Setup cannot read the repository variables and secrets (a token with admin rights reads them). Say it: setup --write --sign-in yes, or --sign-in no. Until then the first round asks with a dry run.', ...how);
    }
  } else {
    const identity = names.has('ANTHROPIC_FEDERATION_RULE_ID') && names.has('ANTHROPIC_ORGANIZATION_ID');
    const key = names.has(parts.SECRET);
    if (identity || key) signIn.says.push(`Signed in with ${[identity && "GitHub's identity token", key && `the key ${parts.SECRET}`].filter(Boolean).join(' and ')}.`);
    else { signIn.status = 'todo'; signIn.says.push(...how); }
    answer = identity || key;
  }
  if (answer !== null && (signedIn !== null || !wrote || wrote.sign_in !== answer)) {
    if (write) signs.write(root, answer);
    signIn.says.push(`${signs.FILE}: ${write ? 'written. Commit it.' : 'setup --write writes this answer, for the rounds to read.'}`);
  }

  const prs = step('pull-requests', 'Pull requests by Actions');
  prs.status = 'unknown';
  prs.says.push(parts.PULLS);

  const merges = step('merge', 'The merge of blessed outputs');
  if (values.merge !== 'on') merges.says.push('The setting merge is off: somebody merges each blessed output by hand.');
  else {
    merges.status = 'unknown';
    merges.says.push(`${workflows.WORKFLOWS.merge.name} merges the pull request of a blessed card once ${values.runner_check || 'runner_check'} is green with the newest ${values.runner_base} in it. ${parts.rule(values.runner_base)}`);
    if (gh) try {
      const how = await ways(gh, repo, values.runner_base);
      if (how.ways.length) merges.says.push(`It merges by ${how.ways[0]}${how.why ? `, for ${how.why}` : ''}.`);
      else { merges.status = 'todo'; merges.says.push(`No way of merging is left to the tool, for ${how.why}: each blessed output waits for you to merge it; remedy: allow squash merging or merge commits (Settings, General, Pull Requests), or take it out of the rule.`); }
    } catch (e) { merges.says.push(`GitHub did not say which ways of merging the repository allows: ${e.message}.`); }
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

module.exports = { walk, text, files, OLD_WORKFLOWS };
