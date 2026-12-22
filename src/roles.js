// The roles (SPEC R6, R8.a): `how <role>` gives a role's steps, drawn from flow.json's procedures and transitions
// (R1.d). Each procedure step flow.json names has one function in `steps` (R1.c): it adds the concrete command or
// value to the step's label: a tool's name for a session, a command for the others. Shared: runs in node and in the browser.
const def = require('./definition.js');

const { FILE, toolName: tool } = require('./manifest.js');

const flow = 'node flow.html';
// How a session runs the flow (SPEC R8.d): its commands are tools, which the file of the project serves (setup --write puts
// both there), so no start downloads anything and no shell stands between.
const own = `The flow is the MCP server flow of the project's .mcp.json: call its tools (${tool('')}*), and download no file. Your session has none of them? Say so, once; then each is the command that stands below`;
const session = (name) => `mcp__claude-code-remote__${name}`;

// Each step of each procedure: (settings, the role that asks) -> the detail that goes after the label, or ''.
const steps = {
  put: {
    s: () => '',
    template: (v, role) => (STOPS[role] ? tool('template') : `${flow} template <kind>`),
    fill: (v, role) => (STOPS[role] ? tool('new') : `${flow} new <kind> <file>`),
    fits: () => '',
    refuse: () => 'fix every field it names, then fill again',
    kind: () => '',
    milestone: () => `an issue labelled ${def.github.milestone}; its dependencies are what it waits for`,
    linked: () => 'a milestone or a card depends on it',
    backlog: () => `label ${def.states.find((s) => s.id === 'backlog').labels[0]}; only a person plans it out`,
    ready: () => `label ${def.github.card}, no state label`,
  },
  dispatcher: {
    started: () => `the agent file .claude/agents/dispatcher.md starts you, in Auto mode. ${own}`,
    talk: () => `${tool('new')} puts a card in, ${tool('waiting')} lists what waits for the person; their answers are theirs, in the page`,
    repos: () => `"repos" in the answer of ${tool('pull')}; claim nothing of it`,
    alive: (v) => `integrators_per_repo is ${v.integrators_per_repo}; ${session('list_sessions')}, then ${session('get_session')} for each of that title. Dead is: archived, failed, or without an event (updated_at) for ${2 * v.integrator_check_min} min, two of its wakes. An idle one between two wakes lives`,
    start_integrator: () => `${session('create_session')} with title integrator <owner>/<name>, source_url https://github.com/<owner>/<name> and no other source (with several, a session reads no project's settings), model opus, effort high, permission_mode auto, and the prompt below. For a dead one, first ${session('send_message')} to it: a new integrator replaces it, and it starts nothing more`,
    tell: () => 'for example: "Started the integrator of <owner>/<name>; the old one has been silent for two hours, you can close it."',
    wake: (v) => `${session('send_later')}, ${v.integrator_check_min} min; only where none is set yet`,
    sleep: () => 'never wait in a turn for an integrator or a worker',
  },
  agent: {
    started: () => `the agent file .claude/agents/worker.md starts you, in Auto mode; start no session and make no scheduled task. ${own}`,
    claimed: () => `${tool('claim')}; a worker that loses its claim ends`,
    not_claimed: () => `${session('send_message')} to the integrator's session`,
    sign: () => `${session('send_message')} to the integrator's session: its start check waits for it`,
    work: () => `${tool('template')} with kind worker says how you work it, and with kind work-item gives the format; ${tool('moves')} says where it stands; ${tool('check')} with the state the push goes to checks your chapters before the push`,
    hand_in: () => `${tool('push')} with the file of the whole text: it checks it, and opens a build's pull request; a stop says why on the card and gives your claim up: ${tool('release')} with why`,
    report: () => `${session('send_message')} to the integrator's session`,
  },
  integrator: {
    started: () => `the agent file .claude/agents/integrator.md starts you, on Opus, effort high, in Auto mode. ${own}`,
    title: () => 'nothing about the integrator is written to the repository; a session finds it in the session list by this title',
    twin: (v) => `${session('list_sessions')}: living, same title; integrators_per_repo is ${v.integrators_per_repo}. Your prompt names the dead one you replace, if there is one`,
    end_twin: () => 'the older ones stay; tell the dispatcher',
    wake: (v) => `${session('send_later')} to your own session, ${v.integrator_check_min} min (integrator_check_min); a wake within the prompt cache's hour keeps it cheap`,
    look: (v) => `${tool('end_dead_claims')} ends the claims of runs that have ended, and names those of sessions: look at each such session (${session('get_session')}), and where it has ended or stopped, ${tool('release')} with its owner; ${tool('watch')} for each run you started that has not ended; ${tool('waiting')}; ${tool('propose')}; API runs report only on GitHub (the card's issue and its pull request). `
      + `Where propose's review.why says that no more new designs start (review_ceiling is ${v.review_ceiling}), the work is the builds, the merges and the cards sent back. Only when the person asks for more designs: propose with lift, then start and start_sweep with lift`,
    api: () => 'propose\'s api.open, against the last look',
    tell: () => 'in this session, and in the notice of the page (it reads the same comments); api.why says why',
    act: (v) => `${session('subscribe_pr_activity')} for each pull request of a card: that is how GitHub's events reach you; a card sent back ${v.sent_back_limit} times is yours: ${tool('claim')} it, then work it by ${tool('how')} with role agent, up to ${tool('push')}`,
    start: () => `propose's start: each session (start.sessions), the sweep (start.sweep: ${tool('start_sweep')} with its cards), the probe (start.probe: ${tool('start')}); each card of start.either goes to the box that has fewer running: count your live worker sessions and the running runner workflows. The look for work (flow-next) starts cards of start.either and the sweep by itself too, after each run and each event, at most runs_per_hour runs in an hour: what it started is claimed or has a run on its way, and is not yours to start. `
      + `You start each worker session yourself, at most max_workers at once: ${session('create_session')} on the model propose names, with permission_mode auto (every session runs in Auto mode), source_url https://github.com/<owner>/<name> (without it the worker cannot reach GitHub), title worker <owner>/<name>#<n>, and the worker's prompt below. Workers start no sessions`,
    check: (v) => `start_check_min is ${v.start_check_min}. A runner workflow: ${tool('start')} waits, and answers started or why not (claim-lost, api-closed, sign-in-refused, released). `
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

// The prompts of the sessions that sessions start: facts, and who to report to. The agent file starts the role; the prompt
// names its card or its repository. `repo` fills <owner>/<name>.
const PROMPTS = {
  integrator: (repo) => `You are the integrator agent (.claude/agents/integrator.md) for ${repo}. The dispatcher's session is
<dispatcher's session id>: report to it. You replace: <the dead integrator's session id, or none>.`,
  worker: (repo) => `You are the worker agent (.claude/agents/worker.md) for ${repo}#<n>, phase <phase>. The integrator's session is
<integrator's session id>: report to it.`,
};
// Which prompts each role sees: the one for the sessions it starts.
const PROMPTS_OF = {
  dispatcher: [['The integrator\'s prompt (give it to each integrator session you start)', 'integrator']],
  integrator: [['The worker\'s prompt (give it to each worker session you start)', 'worker']],
};

// What Auto mode may refuse a role, although it is its work, and what the role does then (SPEC R6.f). README.md says which
// of them an allow rule covers.
const REFUSED = 'A call may be refused, by a rule or by the check of Auto mode. Then say in one plain sentence what was refused and what stays undone, once, and go on with the rest. Do not try the same act another way, and do not ask another session to do it.';
const STOPS = {
  dispatcher: [
    ['starting the integrator (create_session)', 'tell the person: they can start it themselves in the Claude app, with the repository and the agent integrator'],
    ['a message to an integrator (send_message)', 'tell the person what it should know; the integrator sees the cards at its next look anyway'],
    ['your next look (send_later)', 'tell the person that you look only when they or a session write to you'],
  ],
  integrator: [
    ['starting a worker (create_session)', 'tell the dispatcher which cards wait for a session; the cards of the API box still start'],
    ['starting a run or a sweep (start, start_sweep)', 'leave them: the look for work (flow-next) starts them by itself, where the API box is set up'],
    ['a merge', 'tell the dispatcher which pull request is blessed and green; the person merges it on GitHub'],
    ['your next wake (send_later)', 'tell the dispatcher that you wake only on messages and on the events of your pull requests'],
    ['a message (send_message)', 'say it in your own session; what matters for a card stands on the card'],
  ],
  agent: [
    ['the push of your branch (git push)', 'release the card with that reason: the work that is not on GitHub is lost with your session'],
    ['the hand-in, which opens the pull request (push)', 'leave the text in your last message, and release the card with that reason'],
    ['a message to the integrator (send_message)', 'go on: the claim and the hand-in on the card say the same'],
  ],
};

// A procedure as numbered steps: each node once, in flow.json's order; a decision names where each answer goes.
function walk(name, values, role) {
  const p = def.procedures[name];
  const index = new Map(p.nodes.map((n, i) => [n.id, i + 1]));
  return p.nodes.map((n, i) => {
    const step = steps[name] && steps[name][n.id];
    if (!step) throw new Error(`flow.json names the step ${name}.${n.id} and src/roles.js has no function for it; remedy: add it to steps`);
    const detail = step(values, role);
    const out = p.edges.filter((e) => e[0] === n.id);
    let go = '';
    if (n.kind === 'decision') go = ' ' + out.map((e) => `${e[2]}: go to ${index.get(e[1])}`).join('; ') + '.';
    else if (out.length === 1 && index.get(out[0][1]) !== i + 2) go = ` Then go to ${index.get(out[0][1])}.`;
    else if (!out.length && n.kind !== 'end') go = ' Done.';
    const head = `${n.label}${detail ? ` (${detail})` : ''}`;
    return `${i + 1}. ${head}${n.label.endsWith('?') || /[.?]$/.test(head) ? '' : '.'}${go}`;
  });
}

// Older names of roles, still answered.
const OLD = { 'loop-runner': 'dispatcher' };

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
  // The older name of a role gives the role's steps.
  if (OLD[role]) return Object.assign(how(OLD[role], values, repo), { role, means: def.roles[role] });
  if (!def.roles[role]) {
    throw new Error(`no role "${role}"; expected one of ${Object.keys(def.roles).join(', ')}; remedy: ${flow} how <role>`);
  }
  const fill = (t) => t.split('<owner>/<name>').join(repo);
  const procedures = proceduresOf(role).map((name) => ({ name, steps: walk(name, values, role).map(fill) }));
  const queues = Object.entries(def.pull).filter(([, q]) => q.by.includes(role))
    .map(([name, q]) => `${STOPS[role] ? tool('pull') : `${flow} pull --as ${role}`}${name === Object.keys(def.pull).find((n) => def.pull[n].by.includes(role)) ? '' : ' --queue ' + name}: ${q.takes || q.gives || name}`);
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
  const refused = (STOPS[role] || []).map(([what, then]) => `${what}: ${then}`);
  return { role, means: def.roles[role], procedures, queues, moves, marks, named, prompts, refused };
}

function text(h) {
  const out = [`${h.role}: ${h.means}.`];
  for (const p of h.procedures) out.push('', `Procedure ${p.name}:`, ...p.steps.map((s) => '  ' + s));
  if (h.queues.length) out.push('', 'Pull:', ...h.queues.map((s) => '  ' + s));
  if (h.moves.length) out.push('', 'Moves you may make:', ...h.moves.map((s) => '  ' + s));
  if (h.marks.length) out.push('', 'Marks you may set:', ...h.marks.map((s) => '  ' + s));
  if (h.named.length) out.push('', 'Where the flow names you:', ...h.named.map((s) => '  ' + s));
  for (const p of h.prompts || []) out.push('', `${p.title}:`, '', ...p.text.split('\n').map((l) => '    ' + l));
  if (h.refused.length) out.push('', REFUSED, ...h.refused.map((s) => '  ' + s));
  if ((h.commands || []).length) out.push('', 'The tools of these steps, as the commands people type:', ...h.commands.map((s) => '  ' + s));
  else if (!STOPS[h.role]) out.push('', `Ask more: ${flow} moves <card>, ${flow} why <card>, ${flow} settings.`);
  return out.join('\n');
}

module.exports = { steps, walk, how, text, proceduresOf, STOPS };
