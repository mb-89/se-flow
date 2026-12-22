// The roles (SPEC R6, R8.a): `how <role>` gives a role's steps, drawn from flow.json's procedures and transitions
// (R1.d). Each procedure step flow.json names has one function in `steps` (R1.c): it adds the concrete command or
// value to the step's label. Shared: runs in node and in the browser.
const def = require('./definition.js');

const { FILE } = require('./manifest.js');

const flow = 'node flow.html';
// How a session runs the tool: the file of the project (setup --write puts it there), so no start downloads it.
const alone = `Run each flow command alone, from the project's folder, as node ${FILE} <command>`;
const own = 'That file is the project\'s own: download none (se-flow\'s own repository builds it: node build.js, then node flow.html)';

// Each step of each procedure: (settings) -> the detail that goes after the label, or ''.
const steps = {
  put: {
    s: () => '',
    template: () => `${flow} template <kind>`,
    fill: () => `${flow} new <kind> <file>`,
    fits: () => '',
    refuse: () => 'fix every field it names, then fill again',
    kind: () => '',
    milestone: () => `an issue labelled ${def.github.milestone}; its dependencies are what it waits for`,
    linked: () => 'a milestone or a card depends on it',
    backlog: () => `label ${def.states.find((s) => s.id === 'backlog').labels[0]}; only a person plans it out`,
    ready: () => `label ${def.github.card}, no state label`,
  },
  'loop-runner': {
    s: () => '',
    has_integrator: () => `${flow} pull --as agent --json names the repositories in "repos"; list the person's sessions and look for a running one titled integrator <owner>/<name>: found means message it`,
    start_integrator: (v) => `${v.integrators_per_repo} per repository; it runs ${flow} how integrator; it takes cards sent back ${v.sent_back_limit} times`,
    free_slot: (v) => `max_workers is ${v.max_workers}`,
    pull: (v) => `${flow} pull --as agent --repo <repository> --json, for each repository in "repos"; review.why says when the person's queue is above its high mark (review_ceiling is ${v.review_ceiling}): then it gives no new design`,
    got_card: () => '',
    start_worker: () => `give it the card's repository and number, and start it on the model pull names in next.model; it runs ${flow} how agent`,
    wait: () => '',
  },
  agent: {
    started: () => `the agent file .claude/agents/worker.md starts you, in Auto mode; start no session and make no scheduled task. ${alone}, with no prefix and no export, cd or && around it: Auto mode allows only that narrow form, and .claude/settings.json's env gives node the proxy. ${own}`,
    claimed: () => `${flow} claim <n> --repo <owner>/<name>; a worker that loses its claim ends`,
    not_claimed: () => 'send_message to the integrator\'s session',
    sign: () => 'send_message to the integrator\'s session: its start check waits for it',
    work: () => `${flow} template --worker says how you work it, and ${flow} template work-item gives the format; ${flow} moves <n> says where it stands; ${flow} check <file> --state <the push's state> checks your chapters before the push`,
    hand_in: () => `${flow} push <n> <file>; a stop says why on the card and gives your claim up: ${flow} release <n> --why <why>`,
    report: () => 'send_message to the integrator\'s session',
  },
  integrator: {
    started: () => `the agent file .claude/agents/integrator.md starts you, on Opus, effort high, in Auto mode: in Accept edits every create_session asks (server_policy_ask_only). ${alone}, with no prefix. ${own}`,
    title: () => 'nothing about the integrator is written to the repository; a session finds it in the session list by this title',
    twin: (v) => `list the person's sessions: running, same title; integrators_per_repo is ${v.integrators_per_repo}`,
    end_twin: () => 'the older ones stay',
    wake: (v) => `send_later to your own session, ${v.integrator_check_min} min (integrator_check_min); a wake within the prompt cache's hour keeps it cheap`,
    look: (v) => `${flow} run --stage watchdog --repo <owner>/<name> ends the claims of runs that have ended, and names those of sessions: look at each such session, and where it has ended or stopped, ${flow} release <n> --owner <its owner>; ${flow} watch --run <ask> --json for each run you started that has not ended; ${flow} pull --as person --json; ${flow} propose --json; API runs report only on GitHub (the card's issue and its pull request). `
      + `Where propose's review.why says that no more new designs start (review_ceiling is ${v.review_ceiling}), the work is the builds, the merges and the cards sent back. Only when the person asks for more designs: propose --lift, then start <card> --lift, and -f lift=true for the sweep`,
    api: () => 'propose\'s api.open, against the last look',
    tell: () => 'in this session, and in the notice of the page (it reads the same comments); api.why says why',
    act: (v) => `the tool merges by itself (the setting merge is ${v.merge}); a comment that starts with "Waits for you:" names what it could not merge. subscribe_pr_activity for each pull request of a card: that is how GitHub's events reach you; a card sent back ${v.sent_back_limit} times is yours`,
    start: () => `propose's start: each session (start.sessions), the sweep (start.sweep: gh workflow run flow-sweep.yml -f cards='<its cards>'; only while no other sweep waits or runs: they run one after the other, and a waiting one goes on with the answers of the one before it), the probe (start.probe: ${flow} start <card>); each card of start.either goes to the box that has fewer running: count your live worker sessions and the running runner workflows. The look for work (flow-next) starts cards of start.either and the sweep by itself too, after each run and each event, at most runs_per_hour runs in an hour: what it started is claimed or has a run on its way, and is not yours to start. `
      + 'You start each worker session yourself: create_session on the model propose names, with permission_mode auto (every session runs in Auto mode), source_url https://github.com/<owner>/<name> (without it the worker cannot reach GitHub), title worker <owner>/<name>#<n>, and the worker\'s prompt below. Workers start no sessions',
    check: (v) => `start_check_min is ${v.start_check_min}. A runner workflow: ${flow} start <card> --json waits, and answers started or why not (claim-lost, api-closed, sign-in-refused, released). `
      + `A worker session messages you at once with its sign (claimed and its model, or why not); no sign within ${v.start_check_min} min: look at the session, and release a dead one's card (released, not failed)`,
    idle: () => '',
    quiet: () => 'for example: "No work waits in <owner>/<name>; next look at <time>."',
    sleep: () => 'end your turn: the wake, a message or a pull request\'s event starts the next one',
  },
  runner: {
    started: () => 'workflow_dispatch of flow-runner.yml with the inputs card and ask (by-itself: the look for work started it); GitHub runs one run per card at a time',
    may_take: () => `${flow} pull --as runner --card <n>, at the claim, right before the agent starts`,
    claim_lost: () => 'the step Claim fails, with the state claim-lost and why',
    claim: () => 'the claim ends with this run: any later start of the runner sees that it has ended',
    signed_in: () => 'by the identity or the key; the states api-closed and sign-in-refused end the run here',
    acknowledged: (v) => `within start_check_min (${v.start_check_min} min) of the start: the state started`,
    work: (v) => `work_minutes is ${v.work_minutes}; the log of the step Work shows each step of the agent`,
    hand_in: () => `${flow} push <card> <file>; the states done, released, api-closed or stopped; a run that dies here or before asks for the next look too, which ends its claim`,
  },
};

// The prompt the integrator gives each worker session it starts (the project's agent file worker.md starts the
// worker; this names its card). `repo` fills <owner>/<name>.
const PROMPTS = {
  worker: (repo) => `You are the worker agent (.claude/agents/worker.md) for ${repo}#<n>, phase <phase>. The integrator's session is
<integrator's session id>: report to it.`,
};
// Which prompts each role sees: the one for the sessions it starts.
const PROMPTS_OF = { integrator: [['The worker\'s prompt (give it to each worker session you start)', 'worker']] };

// A procedure as numbered steps: each node once, in flow.json's order; a decision names where each answer goes.
function walk(name, values) {
  const p = def.procedures[name];
  const index = new Map(p.nodes.map((n, i) => [n.id, i + 1]));
  return p.nodes.map((n, i) => {
    const step = steps[name] && steps[name][n.id];
    if (!step) throw new Error(`flow.json names the step ${name}.${n.id} and src/roles.js has no function for it; remedy: add it to steps`);
    const detail = step(values);
    const out = p.edges.filter((e) => e[0] === n.id);
    let go = '';
    if (n.kind === 'decision') go = ' ' + out.map((e) => `${e[2]}: go to ${index.get(e[1])}`).join('; ') + '.';
    else if (out.length === 1 && index.get(out[0][1]) !== i + 2) go = ` Then go to ${index.get(out[0][1])}.`;
    else if (!out.length && n.kind !== 'end') go = ' Done.';
    const head = `${n.label}${detail ? ` (${detail})` : ''}`;
    return `${i + 1}. ${head}${n.label.endsWith('?') || /[.?]$/.test(head) ? '' : '.'}${go}`;
  });
}

// The procedures a role follows: the one named like the role, and `put` for the roles that create cards.
function proceduresOf(role) {
  const out = [];
  if (def.procedures[role]) out.push(role);
  const creators = new Set(def.transitions.filter((t) => t.act === 'create').flatMap((t) => t.by));
  if (creators.has(role) && !out.includes('put')) out.push('put');
  return out;
}

// A role's steps: its procedures, the queues it pulls from, the moves it may make, and where flow.json names it.
function how(role, values, repo = '<owner>/<name>') {
  if (!def.roles[role]) {
    throw new Error(`no role "${role}"; expected one of ${Object.keys(def.roles).join(', ')}; remedy: ${flow} how <role>`);
  }
  const fill = (t) => t.split('<owner>/<name>').join(repo);
  const procedures = proceduresOf(role).map((name) => ({ name, steps: walk(name, values).map(fill) }));
  const queues = Object.entries(def.pull).filter(([, q]) => q.by.includes(role))
    .map(([name, q]) => `${flow} pull --as ${role}${name === Object.keys(def.pull).find((n) => def.pull[n].by.includes(role)) ? '' : ' --queue ' + name}: ${q.takes || q.gives || name}`);
  const moves = [];
  const seen = new Set();
  for (const t of def.transitions) {
    if (!t.by.includes(role)) continue;
    const from = [].concat(t.from).join(' or ');
    const line = `${t.act}: ${from} -> ${t.to}${t.guard ? ` when ${t.guard}` : ''}${t.git ? `; Git: ${t.git}` : ''}${t.reserved ? ' (a person\'s act)' : ''}`;
    if (!seen.has(line)) { seen.add(line); moves.push(line); }
  }
  // Where flow.json names the role in a step or a Git note (the integrator has no procedure of its own).
  const word = role === 'agent' ? /\bworker/i : new RegExp('\\b' + role.replace('-', '[- ]'), 'i');
  const named = [];
  for (const [name, p] of Object.entries(def.procedures)) {
    if (name === role) continue;
    for (const n of p.nodes) if (word.test(n.label)) named.push(`${name}: ${n.label}`);
  }
  for (const t of def.transitions) if (t.git && word.test(t.git)) named.push(`${t.act} (${[].concat(t.from).join(', ')} -> ${t.to}): ${t.git}`);
  const marks = Object.entries(def.marks).filter(([, m]) => m.by.includes(role)).map(([id, m]) => `${id} (${m.label}): ${m.means}`);
  const prompts = (PROMPTS_OF[role] || []).map(([title, id]) => ({ title, text: PROMPTS[id](repo) }));
  return { role, means: def.roles[role], procedures, queues, moves, marks, named, prompts };
}

function text(h) {
  const out = [`${h.role}: ${h.means}.`];
  for (const p of h.procedures) out.push('', `Procedure ${p.name}:`, ...p.steps.map((s) => '  ' + s));
  if (h.queues.length) out.push('', 'Pull:', ...h.queues.map((s) => '  ' + s));
  if (h.moves.length) out.push('', 'Moves you may make:', ...h.moves.map((s) => '  ' + s));
  if (h.marks.length) out.push('', 'Marks you may set:', ...h.marks.map((s) => '  ' + s));
  if (h.named.length) out.push('', 'Where the flow names you:', ...h.named.map((s) => '  ' + s));
  for (const p of h.prompts || []) out.push('', `${p.title}:`, '', ...p.text.split('\n').map((l) => '    ' + l));
  out.push('', `Ask more: ${flow} moves <card>, ${flow} why <card>, ${flow} settings.`);
  return out.join('\n');
}

module.exports = { steps, walk, how, text, proceduresOf };
