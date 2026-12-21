// The workflows `setup` writes into a project (SPEC R7, R9.a, R9.d): the runner, the sweep and the events of issues and
// pull requests (card A3's gate and the integrator's doorbell). They are thin and stable (the person, 21 Dec: an
// update of se-flow needs no change in the repositories): each takes flow.html from se-flow's dev file and hands its
// event to `node flow.html run --job <name>` (src/node/runner/event.js), where every rule, step and setting lives.
// What a file must fix up front lists all the tool wants now: the triggers, the inputs of a run by hand, the
// permissions and the secrets. The repository variables come in whole, as VARS. No setting changes a file, so these
// texts are the same for every project, and once written they stay. `workflows/*.yml` in this repository are these
// texts, and a test keeps them equal.

// se-flow's dev file (PLAN.md "Hosting"), and where a job keeps it: outside the project's checkout.
const DEV_URL = 'https://mb-89.github.io/se-flow/dev/';
const FLOW = '.flow-tool/flow.html';

const WORKFLOWS = {
  runner: { file: 'flow-runner.yml', name: 'flow-runner' },
  sweep: { file: 'flow-sweep.yml', name: 'flow-sweep' },
  gate: { file: 'flow-gate.yml', name: 'flow-gate' },
};

// The workflows of earlier versions that a project may still hold; setup names them for removal.
const RETIRED = ['flow-doorbell.yml'];

const HEAD = (what) => `# ${what}
# Written by \`node flow.html setup\`, the same for every project. It stays as it is: every rule, step and setting lives
# in se-flow's dev file, which the job takes when it starts (node flow.html help; node flow.html settings).`;

const FETCH = `      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - name: Take flow.html from se-flow's dev file
        run: |
          mkdir -p "$(dirname "$FLOW")"
          curl -fsSL --retry 3 -o "$FLOW" "${DEV_URL}"
          node "$FLOW" help > /dev/null
`;

// The secrets the tool reads, and the repository's variables, whole. The identifiers of the sign-in may be variables
// or secrets.
const SECRETS = `          GH_TOKEN: \${{ github.token }}
          VARS: \${{ toJSON(vars) }}
          ANTHROPIC_API_KEY: \${{ secrets.ANTHROPIC_API_KEY }}
          ANTHROPIC_FEDERATION_RULE_ID: \${{ secrets.ANTHROPIC_FEDERATION_RULE_ID }}
          ANTHROPIC_ORGANIZATION_ID: \${{ secrets.ANTHROPIC_ORGANIZATION_ID }}
          ANTHROPIC_SERVICE_ACCOUNT_ID: \${{ secrets.ANTHROPIC_SERVICE_ACCOUNT_ID }}
          ANTHROPIC_WORKSPACE_ID: \${{ secrets.ANTHROPIC_WORKSPACE_ID }}
          FLOW_INTEGRATOR_FIRE_TOKEN: \${{ secrets.FLOW_INTEGRATOR_FIRE_TOKEN }}
`;

// The parts of the runner's job, each its own step, so the jobs API shows how far a run came (`watch`): the step's
// name, and the part `run --job runner --step` runs.
const RUNNER_STEPS = [
  { part: 'claim', name: 'Claim' },
  { part: 'sign-in', name: 'Sign in' },
  { part: 'ack', name: 'Agent acknowledged' },
  { part: 'work', name: 'Work' },
  { part: 'hand-in', name: 'Hand in', always: true },
];

// The ring job: one ring of the integrator's doorbell at a time. Its concurrency group is the repository's one
// flow-ring: GitHub keeps one ring waiting and drops the older waiting ones; the tool waits ring_cooldown_s after
// each ring, so rings come at most every four minutes.
const RING = (needs) => `
  # The integrator's doorbell: one ring at a time, a quiet time after each.
  ring:
    needs: ${needs}
    if: \${{ always() && needs.${needs}.outputs.ring != '' }}
    concurrency:
      group: flow-ring
      cancel-in-progress: false
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
${FETCH}      - name: Ring
        env:
${SECRETS}          RING: \${{ needs.${needs}.outputs.ring }}
        run: node "$FLOW" run --job ring
`;

function runner() {
  return `${HEAD('The runner of se-flow (SPEC R7): the integrator starts it for one card; one agent on API credits works it.')}
name: ${WORKFLOWS.runner.name}
run-name: "${WORKFLOWS.runner.name} #\${{ inputs.card }} \${{ inputs.ask }}"

on:
  workflow_dispatch:
    inputs:
      card:
        description: "The card to work (issue number)"
        required: true
        type: string
      ask:
        description: "The integrator's id of this start; the run's name carries it (node flow.html watch --run <ask>)"
        required: false
        type: string
      dry_run:
        description: "Say whether the runner would take the card; write nothing"
        required: false
        default: false
        type: boolean

permissions:
  contents: write
  issues: write
  pull-requests: write
  actions: write
  checks: read
  statuses: read
  id-token: write

env:
  FLOW: ${FLOW}
  FLOW_PROJECT: tree

jobs:
  run:
    concurrency:
      group: ${WORKFLOWS.runner.name}-\${{ inputs.card }}
      cancel-in-progress: false
    runs-on: ubuntu-latest
    timeout-minutes: 360
    outputs:
      ring: \${{ steps.hand-in.outputs.ring }}
    steps:
      # The project's checkout, with every branch; it keeps no token. The tool lives outside it.
      - uses: actions/checkout@v4
        with:
          path: tree
          fetch-depth: 0
          persist-credentials: false
${FETCH}${RUNNER_STEPS.map((x) => `      - name: ${x.name}
        id: ${x.part}
${x.always ? '        if: \${{ always() }}\n' : ''}        env:
${SECRETS}        run: node "$FLOW" run --job runner --step ${x.part}
`).join('')}${RING('run')}`;
}

function sweep() {
  return `${HEAD('The batch sweep of se-flow (SPEC R7.d): the cards that are not urgent, in one batch at half the price.')}
name: ${WORKFLOWS.sweep.name}

on:
  workflow_dispatch:
    inputs:
      cards:
        description: "The cards (issue numbers, separated by spaces): node flow.html propose names them"
        required: true
        type: string
      door:
        description: "batch: half the price, within 24 h; standard: full price, at once; list: for a session"
        required: false
        default: batch
        type: choice
        options: [batch, standard, list]
      resume:
        description: "The id of the run whose batch is still out (its artifact holds batch.json); empty: a new sweep"
        required: false
        type: string
      dry_run:
        description: "Write nothing on GitHub: the answers and the report are the artifact"
        required: false
        default: false
        type: boolean

permissions:
  actions: write
  contents: read
  issues: write
  id-token: write

env:
  FLOW: ${FLOW}
  FLOW_PROJECT: .

jobs:
  sweep:
    concurrency:
      group: ${WORKFLOWS.sweep.name}
      cancel-in-progress: false
    runs-on: ubuntu-latest
    timeout-minutes: 360
    outputs:
      ring: \${{ steps.sweep.outputs.ring }}
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
${FETCH}      - name: Sweep
        id: sweep
        env:
${SECRETS}        run: node "$FLOW" run --job sweep
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: sweep
          path: \${{ runner.temp }}/sweep
          if-no-files-found: ignore
${RING('sweep')}`;
}

function gate() {
  return `${HEAD('The events of the issues and pull requests: the gate on card writes from outside, and the integrator\'s doorbell.')}
# A workflow's own writes start no workflow, so the gate's revert does not loop.
name: ${WORKFLOWS.gate.name}

on:
  issues:
    types: [opened, edited, labeled, unlabeled, closed, reopened]
  issue_comment:
    types: [created]
  pull_request:
    types: [opened, reopened, closed, ready_for_review]
  pull_request_review:
    types: [submitted]

permissions:
  contents: read
  issues: write
  pull-requests: read

env:
  FLOW: ${FLOW}
  FLOW_PROJECT: .

jobs:
  events:
    concurrency:
      group: ${WORKFLOWS.gate.name}-\${{ github.event.issue.number || github.event.pull_request.number }}-\${{ github.event_name }}
      cancel-in-progress: false
    runs-on: ubuntu-latest
    timeout-minutes: 10
    outputs:
      ring: \${{ steps.event.outputs.ring }}
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
${FETCH}      - name: The event
        id: event
        env:
${SECRETS}        run: node "$FLOW" run --job events
${RING('events')}`;
}

module.exports = { WORKFLOWS, RETIRED, RUNNER_STEPS, runner, sweep, gate, DEV_URL, FLOW };
