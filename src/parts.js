// What a project needs for se-flow (SPEC R9.d), held once: `setup` writes and checks it in a checkout
// (src/node/runner/setup.js), and the page checks what it can see on GitHub and says the rest (src/page/repo-setup.js).
// Shared: runs in node and in the browser.
'use strict';
const def = require('./definition.js');

// se-flow's dev file (PLAN.md "Hosting").
const DEV_URL = 'https://mb-89.github.io/se-flow/dev/';

const WORKFLOWS = {
  runner: { file: 'flow-runner.yml', name: 'flow-runner' },
  sweep: { file: 'flow-sweep.yml', name: 'flow-sweep' },
  gate: { file: 'flow-gate.yml', name: 'flow-gate' },
  merge: { file: 'flow-merge.yml', name: 'flow-merge' },
  branches: { file: 'flow-branches.yml', name: 'flow-branches' },
};

// The labels of the flow, from flow.json: each state's labels, each mark's label, and the card, milestone,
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
const LABEL_COLOR = 'ededed';

// The repository secret with the key of the Claude sign-in.
const SECRET = 'ANTHROPIC_API_KEY';
const CREDITS = 'In claude.ai, open Settings, Billing, "API credits", and link the plan to a Console organization.';
const PULLS = 'In the repository, open Settings, Actions, General. Under "Workflow permissions", tick "Allow GitHub Actions to create and approve pull requests". Without it a build is handed in without its pull request.';
const rule = (base) => `A rule of ${base} (Settings, Rules) may ask for a pull request, for the jobs of that workflow as required checks, and for branches that are up to date: the tool meets these three, and needs no place in the list of who may pass the rule by. It cannot meet a required approval, or a check of another workflow: then each blessed issue waits for you, and says so.`;

module.exports = { DEV_URL, WORKFLOWS, labelsOf, LABEL_COLOR, SECRET, CREDITS, PULLS, rule };
