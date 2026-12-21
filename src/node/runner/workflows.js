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

function runner() {
  return `${HEAD('The runner of se-flow (SPEC R7): one agent on API credits works one card per run.')}
name: ${WORKFLOWS.runner.name}

on:
  schedule:
    - cron: "17 * * * *"
  workflow_dispatch:
    inputs:
      card:
        description: "Take this card only (issue number); empty: the next card"
        required: false
        type: string
      dry_run:
        description: "Say which card it would claim, on which box and price; write nothing"
        required: false
        default: false
        type: boolean
      chained:
        description: "Started by the chain of the runner"
        required: false
        default: false
        type: boolean
      slot:
        description: "The run's slot (runner_runs): in each slot one run goes and one waits"
        required: false
        default: "0"
        type: string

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
      group: ${WORKFLOWS.runner.name}-\${{ inputs.slot || '0' }}
      cancel-in-progress: false
    runs-on: ubuntu-latest
    timeout-minutes: 360
    outputs:
      chain: \${{ steps.run.outputs.chain }}
    steps:
      # The project's checkout, with every branch; it keeps no token. The tool lives outside it.
      - uses: actions/checkout@v4
        with:
          path: tree
          fetch-depth: 0
          persist-credentials: false
${FETCH}      - name: Run
        id: run
        env:
${SECRETS}        run: node "$FLOW" run --job runner

  # After the run, also after a job that died: the chain, and the other slots.
  after:
    needs: run
    if: \${{ always() }}
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
${FETCH}      - name: After the run
        env:
${SECRETS}          RESULT: \${{ needs.run.result }}
          CHAIN: \${{ needs.run.outputs.chain }}
        run: node "$FLOW" run --job after --result "$RESULT" --chain "\${CHAIN:-false}"
`;
}

function sweep() {
  return `${HEAD('The batch sweep of se-flow (SPEC R7.d): the cards that are not urgent, in one batch at half the price.')}
name: ${WORKFLOWS.sweep.name}

on:
  workflow_dispatch:
    inputs:
      cards:
        description: "The cards (issue numbers, separated by spaces); empty: every card the runner would send to the batch"
        required: false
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
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
${FETCH}      - name: Sweep
        env:
${SECRETS}        run: node "$FLOW" run --job sweep
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: sweep
          path: \${{ runner.temp }}/sweep
          if-no-files-found: ignore
`;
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
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
${FETCH}      - name: The event
        env:
${SECRETS}        run: node "$FLOW" run --job events
`;
}

module.exports = { WORKFLOWS, RETIRED, runner, sweep, gate, DEV_URL, FLOW };
