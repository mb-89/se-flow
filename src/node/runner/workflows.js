// The workflows `setup` writes into a project (SPEC R7, R9.a, R9.d): the runner, the sweep, the events of the issues
// (card A3's gate), and the look that starts what is ready (next.js). They are thin and stable (the person, 21 Dec: an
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
  next: { file: 'flow-next.yml', name: 'flow-next' },
};

// The workflows of earlier versions that a project may still hold; setup names them for removal.
const RETIRED = ['flow-doorbell.yml'];

const HEAD = (what) => `# ${what}
# Written by \`node flow.html setup\`, the same for every project. It stays as it is: every rule, step and setting lives
# in se-flow's dev file, which the job takes when it starts (node flow.html help; node flow.html settings).`;

// The person's wish for one run: the high mark of their queue holds no design back (SPEC R6.d).
const LIFT = `      lift:
        description: "The person asks for it: start a new design although more cards wait for them than review_ceiling"
        required: false
        default: false
        type: boolean
`;

const FETCH = `      - uses: actions/setup-node@v5
        with:
          node-version: 22
      - name: Take flow.html from se-flow's dev file
        run: |
          mkdir -p "$(dirname "$FLOW")"
          curl -fsSL --retry 3 -o "$FLOW" "${DEV_URL}"
          node "$FLOW" help > /dev/null
`;

// What a step gets, and no more: GitHub's token, where it writes on GitHub; the repository's variables, whole; the
// sign-in to the Claude API. A process shows its environment to every other one of the job, so no step that runs the
// agent gets the token. The identifiers of the sign-in may be variables or secrets.
const TOKEN = `          GH_TOKEN: \${{ github.token }}
`;
const VARS = `          VARS: \${{ toJSON(vars) }}
`;
const signIn = (only = '') => `          ANTHROPIC_API_KEY: \${{ secrets.ANTHROPIC_API_KEY${only} }}
          ANTHROPIC_FEDERATION_RULE_ID: \${{ secrets.ANTHROPIC_FEDERATION_RULE_ID }}
          ANTHROPIC_ORGANIZATION_ID: \${{ secrets.ANTHROPIC_ORGANIZATION_ID }}
          ANTHROPIC_SERVICE_ACCOUNT_ID: \${{ secrets.ANTHROPIC_SERVICE_ACCOUNT_ID }}
          ANTHROPIC_WORKSPACE_ID: \${{ secrets.ANTHROPIC_WORKSPACE_ID }}
`;

// The parts of the runner's job, each its own step, so the jobs API shows how far a run came (`watch`): the step's
// name, the part `run --job runner --step` runs, and whether it writes on GitHub.
const RUNNER_STEPS = [
  { part: 'claim', name: 'Claim', writes: true },
  { part: 'sign-in', name: 'Sign in' },
  { part: 'ack', name: 'Agent acknowledged' },
  { part: 'work', name: 'Work' },
  { part: 'hand-in', name: 'Hand in', writes: true, always: true },
];

// The end of a run asks for the next look (next.js): its own job, so a run that dies asks too. GitHub starts a workflow
// for a dispatch by a workflow's token (platform.js, dispatch-by-token).
const NEXT = (after) => `  next:
    needs: ${after}
    if: \${{ always() && !inputs.dry_run }}
    permissions:
      actions: write
    runs-on: ubuntu-latest
    timeout-minutes: 5
    continue-on-error: true
    steps:
      - name: Look for what is next
        env:
          GH_TOKEN: \${{ github.token }}
        run: |
          curl -fsS --retry 3 -X POST -H "Authorization: Bearer $GH_TOKEN" -d "{\\"ref\\":\\"$GITHUB_REF_NAME\\"}" \\
            "$GITHUB_API_URL/repos/$GITHUB_REPOSITORY/actions/workflows/${WORKFLOWS.next.file}/dispatches"
`;

// A run that writes nothing says so in its name: it counts against no card (next.js).
const DRY = "\${{ inputs.dry_run && ' dry run' || '' }}";

function runner() {
  return `${HEAD('The runner of se-flow (SPEC R7): started for one card; one agent on API credits works it.')}
name: ${WORKFLOWS.runner.name}
run-name: "${WORKFLOWS.runner.name} #\${{ inputs.card }} \${{ inputs.ask }}${DRY}"

on:
  workflow_dispatch:
    inputs:
      card:
        description: "The card to work (issue number)"
        required: true
        type: string
      ask:
        description: "The id of this start; the run's name carries it (node flow.html watch --run <ask>)"
        required: false
        type: string
      dry_run:
        description: "Say whether the runner would take the card; write nothing"
        required: false
        default: false
        type: boolean
${LIFT}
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
    steps:
      # The project's checkout, with every branch; it keeps no token. The tool lives outside it.
      - uses: actions/checkout@v5
        with:
          path: tree
          fetch-depth: 0
          persist-credentials: false
${FETCH}${RUNNER_STEPS.map((x) => `      - name: ${x.name}
        id: ${x.part}
${x.always ? '        if: \${{ always() }}\n' : ''}        env:
${x.writes ? TOKEN : ''}${VARS}${signIn()}        run: node "$FLOW" run --job runner --step ${x.part}
`).join('')}${NEXT('run')}`;
}

function sweep() {
  return `${HEAD('The batch sweep of se-flow (SPEC R7.d): the cards that are not urgent, in one batch at half the price.')}
name: ${WORKFLOWS.sweep.name}
run-name: "${WORKFLOWS.sweep.name} \${{ inputs.cards }}${DRY}"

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
${LIFT}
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
      # Up to 100 wait. Without this line GitHub keeps one, and drops it when the next one comes.
      group: ${WORKFLOWS.sweep.name}
      cancel-in-progress: false
      queue: max
    runs-on: ubuntu-latest
    timeout-minutes: 360
    steps:
      - uses: actions/checkout@v5
        with:
          persist-credentials: false
${FETCH}      - name: Sweep
        id: sweep
        env:
${TOKEN}${VARS}${signIn()}        run: node "$FLOW" run --job sweep
      - uses: actions/upload-artifact@v6
        if: always()
        with:
          name: sweep
          path: \${{ runner.temp }}/sweep
          if-no-files-found: ignore
${NEXT('sweep')}`;
}

function gate() {
  return `${HEAD('The events of the issues: the gate on card writes from outside, and the look for work a card made ready.')}
# A workflow's own writes start no workflow, so the gate's revert does not loop.
name: ${WORKFLOWS.gate.name}

on:
  issues:
    types: [opened, edited, labeled, unlabeled, closed, reopened]

permissions:
  actions: write
  contents: read
  issues: write

env:
  FLOW: ${FLOW}
  FLOW_PROJECT: .

jobs:
  events:
    concurrency:
      # Up to 100 wait. Without this line GitHub keeps one, and drops it when the next one comes.
      group: ${WORKFLOWS.gate.name}-\${{ github.event.issue.number }}
      cancel-in-progress: false
      queue: max
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v5
        with:
          persist-credentials: false
${FETCH}      - name: The event
        id: event
        env:
${TOKEN}${VARS}        run: node "$FLOW" run --job events
`;
}

function next() {
  return `${HEAD('The look of se-flow for what is next (SPEC R7.g): ends the claims of ended runs, and starts what is ready.')}
# The end of each run and the events of the issues start it. The schedule is the last net: GitHub may run it late or
# never, so nothing leans on it but a claim or a card in a repository where nothing else happens.
name: ${WORKFLOWS.next.name}

on:
  workflow_dispatch:
  schedule:
    - cron: '23 * * * *'

permissions:
  actions: write
  contents: read
  issues: write

# One look at a time. GitHub keeps one waiting and drops the others: the one that waits sees all they would have seen.
concurrency:
  group: ${WORKFLOWS.next.name}
  cancel-in-progress: false

env:
  FLOW: ${FLOW}
  FLOW_PROJECT: .

jobs:
  next:
    runs-on: ubuntu-latest
    # A look waits up to an hour for room (runs_per_hour).
    timeout-minutes: 90
    steps:
      - uses: actions/checkout@v5
        with:
          persist-credentials: false
${FETCH}      # The look asks only whether there is a key.
      - name: Look
        env:
${TOKEN}${VARS}${signIn(" && 'set'")}        run: node "$FLOW" run --job next
`;
}

module.exports = { WORKFLOWS, RETIRED, RUNNER_STEPS, runner, sweep, gate, next, DEV_URL, FLOW };
