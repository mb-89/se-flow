// The workflows `setup` writes into a project (SPEC R7, R9.a, R9.d): the runner, the sweep, the events of the issues,
// the merge and the cleanup of branches. They are thin and stable (the person, 21 Dec: an
// update of se-flow needs no change in the repositories): each takes flow.html from se-flow and hands its
// event to `node flow.html run --job <name>` (src/node/runner/event.js), where every rule, step and setting lives.
// What a file must fix up front lists all the tool wants now: the triggers, the inputs of a run by hand, the
// permissions and the secrets. The repository variables come in whole, as VARS. No setting changes a file, so these
// texts are the same for every project, and once written they stay. `workflows/*.yml` in this repository are these
// texts, and a test keeps them equal.

const { FILES, COMMITS } = require('./result.js');
const { IDENTITY } = require('./event.js');

// se-flow's dev file (PLAN.md "Hosting"), and where a job keeps its copy of the tool: outside the project's checkout.
const { DEV_URL, WORKFLOWS } = require('../../parts.js');
const FLOW = '.flow-tool/flow.html';
const { MARK } = require('../pulled.js');

// The workflows of earlier versions that a project may still hold; setup names them for removal.
const RETIRED = ['flow-doorbell.yml', 'flow-next.yml'];

const HEAD = (what) => `# ${what}
# Written by \`node flow.html setup\`, the same for every project. It stays as it is: every rule, step and setting lives
# in the tool of se-flow, which the job takes when it starts (node flow.html help; node flow.html settings).`;

// The person's wish for one run: the high mark of their queue holds no design back (SPEC R6.d).
const LIFT = `      lift:
        description: "The person asks for it: start a new design although more cards wait for them than review_ceiling"
        required: false
        default: false
        type: boolean
`;

// The tool of the job is se-flow's own, the same that the sessions pull (SPEC R9.e): no project holds a copy. Where it cannot be had the job stops, and
// nothing else runs. It stands outside the checkout, which names the default branch, so a pull request changes no job before it is merged.
const FETCH = `      - uses: actions/setup-node@v5
        with:
          node-version: 22
      - name: Take flow.html from se-flow
        run: |
          mkdir -p "$(dirname "$FLOW")"
          curl -fsSL --proto '=https' --retry 3 --max-time 120 -o "$FLOW" ${DEV_URL} && grep -q '${MARK}' "$FLOW" || { echo "::error::${DEV_URL} gave no flow.html; expected the tool of se-flow; remedy: run the job again, and open that address where it stays so"; exit 1; }
          node "$FLOW" help > /dev/null
`;
const REF = '          ref: ${{ github.event.repository.default_branch }}\n';

// What a step gets, and no more: GitHub's token, where it writes on GitHub; the repository's variables, whole; the
// sign-in to the Claude API. A process shows its environment to every other one of the job, so no job that runs the
// agent gets a token that writes. The identifiers of the sign-in may be variables or secrets.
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

// The parts of a run, each its own step, so the jobs API shows how far a run came (`watch`): the step's name, the part
// `run --job runner --step` runs, and its job.
const RUNNER_STEPS = [
  { part: 'claim', name: 'Claim', job: 'claim' },
  { part: 'sign-in', name: 'Sign in', job: 'work' },
  { part: 'ack', name: 'Agent acknowledged', job: 'work' },
  { part: 'work', name: 'Work', job: 'work' },
  { part: 'pack', name: 'Pack', job: 'work', always: true },
  { part: 'hand-in', name: 'Hand in', job: 'hand-in' },
];
const runPart = (part, more = '') => `node "$FLOW" run --job runner --step ${part}${more}`;
const step = (part, env, run = runPart(part)) => {
  const x = RUNNER_STEPS.find((s) => s.part === part);
  return `      - name: ${x.name}
        id: ${part}
${x.always ? '        if: ${{ always() }}\n' : ''}${env ? `        env:\n${env}` : ''}        run: ${run}
`;
};
// GitHub puts what asks for the job's identity into the environment of each step of the agent's job, where the agent could
// read it; so the shell becomes a program without it. The actions after the agent's step get it all the same: the
// identity opens nothing on GitHub, and setup says what else may not trust it by the repository's name alone.
const BARE = `exec env -u ${IDENTITY.join(' -u ')}`;
// A step that signs in gets it on standard input.
const signedStep = (part) => step(part, `${VARS}${signIn()}`, `|
          ${BARE} ${runPart(part, ' --identity-in')} \\
            <<< "${IDENTITY.map((k) => `$${k}`).join(' ')}"`);

// What crosses the jobs of a run (SPEC R7.h): the claim, an output of its job, in the environment as CLAIM; the card's files
// for the agent, and what the agent left, as artifacts. The agent could write any artifact of the run, so the hand-in
// takes nothing but its result from one.
const CARD_IN = 'tree/.flow-runner/in';
const RESULT = 'result';
const LEFT = Object.keys(FILES).concat(COMMITS).map((f) => `            tree/.flow-runner/out/${f}`).join('\n');
// The version of the runner's workflow file, for a flow.html that is older than it: 1 has one job, 2 has three.
const FILE = 2;
const CLAIMED = "needs.claim.outputs.claim != ''";
const CLAIM = `    env:
      CLAIM: \${{ needs.claim.outputs.claim }}
`;
// The project's checkout, with every branch; it keeps no token. The tool lives outside it.
const TREE = `      - uses: actions/checkout@v5
        with:
          path: tree
${REF}          fetch-depth: 0
          persist-credentials: false
`;

// A run that writes nothing says so in its name: it counts against no card (tries.js).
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
# One run per card at a time.
concurrency:
  group: ${WORKFLOWS.runner.name}-\${{ inputs.card }}
  cancel-in-progress: false

# Each job names its own. No job uses the cache of the repository, so the agent cannot leave anything in it.
permissions: {}
cache-mode: none

env:
  FLOW: ${FLOW}
  FLOW_PROJECT: tree

jobs:
  # Writes on GitHub, and runs no agent.
  claim:
    permissions:
      actions: read
      contents: write
      issues: write
    runs-on: ubuntu-latest
    timeout-minutes: 90
    outputs:
      claim: \${{ steps.claim.outputs.claim }}
    steps:
${TREE}${FETCH}${step('claim', `${TOKEN}${VARS}${signIn(" && 'set'")}`, runPart('claim', ` --workflow-file ${FILE}`))}      - uses: actions/upload-artifact@v6
        if: \${{ steps.claim.outputs.claim != '' }}
        with:
          name: card
          path: ${CARD_IN}
          include-hidden-files: true
          if-no-files-found: error

  # Runs the agent. Nothing here may write on GitHub: what the agent changes on this machine ends with it. id-token lets the
  # job ask for its identity, the sign-in to the Claude API with no stored key; it opens nothing on GitHub.
  work:
    needs: claim
    if: \${{ ${CLAIMED} }}
    permissions:
      contents: read
      id-token: write
    runs-on: ubuntu-latest
    timeout-minutes: 360
    # Why a step before the agent's work ended the run: GitHub takes the output of a step when it ends. And whether the
    # result is there, for a hand-in that cannot get it.
    outputs:
      stop: \${{ steps['sign-in'].outputs.stop || steps['ack'].outputs.stop }}
      left: \${{ steps['result'].outputs['artifact-id'] }}
${CLAIM}    steps:
${TREE}${FETCH}      - uses: actions/download-artifact@v7
        with:
          name: card
          path: ${CARD_IN}
${signedStep('sign-in')}${signedStep('ack')}${signedStep('work')}${step('pack', '', `${BARE} ${runPart('pack')}`)}      - uses: actions/upload-artifact@v6
        id: result
        if: \${{ always() }}
        with:
          name: ${RESULT}
          include-hidden-files: true
          path: |
${LEFT}

  # Writes on GitHub, on a machine of its own, and runs no agent. The result comes first: the checkout and the
  # tool are written after it, so no file of it can stand in for them.
  hand-in:
    needs: [claim, work]
    if: \${{ always() && ${CLAIMED} }}
    permissions:
      actions: write
      contents: write
      issues: write
      pull-requests: write
    runs-on: ubuntu-latest
    timeout-minutes: 90
${CLAIM}      RESULT: ${RESULT}
      LEFT: \${{ needs.work.outputs.left }}
      STOP: \${{ needs.work.outputs.stop }}
    steps:
      - uses: actions/download-artifact@v7
        continue-on-error: true
        with:
          name: ${RESULT}
          path: ${RESULT}
${TREE}${FETCH}${step('hand-in', `${TOKEN}${VARS}`)}`;
}

function sweep() {
  return `${HEAD('The batch sweep of se-flow (SPEC R7.d): the cards that are not urgent, in one batch at half the price.')}
name: ${WORKFLOWS.sweep.name}
run-name: "${WORKFLOWS.sweep.name} \${{ inputs.cards }}\${{ inputs.door == 'list' && ' list' || '' }}${DRY}"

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
        description: "The id of the run whose batch is still out (its artifact holds batch.json), or several, the newest first; empty: a new sweep"
        required: false
        type: string
      dry_run:
        description: "Write nothing on GitHub: the answers and the report are the artifact"
        required: false
        default: false
        type: boolean
${LIFT}
permissions:
  actions: read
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
${REF}          persist-credentials: false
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
`;
}

function gate() {
  return `${HEAD('The gate on card writes from outside: it judges a card when it changes, and starts nothing.')}
# A workflow's own writes start no workflow, so the gate's revert does not loop.
name: ${WORKFLOWS.gate.name}

on:
  issues:
    types: [opened, edited, labeled]

permissions:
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
${REF}          persist-credentials: false
${FETCH}      - name: The event
        id: event
        env:
${TOKEN}${VARS}        run: node "$FLOW" run --job events
`;
}

// The one job that writes on the base branch. It has the rights for that and no more, it runs no agent and no code of the
// project, and no job of an agent has a right it has (SPEC R5.o, R7.h).
function merge() {
  return `${HEAD('The merge of se-flow (SPEC R5.o): each blessed output goes into the base, once the check is green on the merge.')}
# The round of the integrator starts it, or a person.
name: ${WORKFLOWS.merge.name}

on:
  workflow_dispatch:

permissions: {}

# One merge at a time. GitHub keeps one look waiting and drops the others: the one that waits sees all they would have seen.
concurrency:
  group: ${WORKFLOWS.merge.name}
  cancel-in-progress: false

env:
  FLOW: ${FLOW}
  FLOW_PROJECT: tree

jobs:
  merge:
    # actions: start the check, and read how it ended. contents: the branch of the card, and the merge. issues: the card.
    # pull-requests: find the one of the card. statuses: say on the commit that its check was green.
    permissions:
      actions: write
      contents: write
      issues: write
      pull-requests: read
      statuses: write
    runs-on: ubuntu-latest
    timeout-minutes: 360
    steps:
${TREE}${FETCH}      - name: Merge
        env:
${TOKEN}${VARS}        run: node "$FLOW" run --job merge
`;
}

// Deletes branches, which a cloud session may not (SPEC R4.b). The names in its input reach the tool in the event's file, and stand in no
// step: a branch may be called like a command of the shell.
function branches() {
  return `${HEAD('The cleanup of branches of se-flow (SPEC R4.b): each one that goes and holds work of its own stays as a tag archive/<branch>.')}
# The command \`node flow.html branches\` starts it, or a person.
name: ${WORKFLOWS.branches.name}

on:
  workflow_dispatch:
    inputs:
      branches:
        description: "The branches, with spaces between them, each alone or as <branch>:<commit>; empty: each one whose work is in the base branch"
        required: false
        type: string
      delete:
        description: "Delete them. Without it the run only says what would go, and why"
        required: false
        default: false
        type: boolean

permissions: {}

jobs:
  branches:
    # contents: the tags and the deletions. issues and pull-requests: which branches are in use.
    permissions:
      contents: write
      issues: read
      pull-requests: read
    concurrency:
      # Up to 100 wait. Without this line GitHub keeps one, and drops it when the next one comes.
      group: ${WORKFLOWS.branches.name}
      cancel-in-progress: false
      queue: max
    runs-on: ubuntu-latest
    timeout-minutes: 60
    env:
      FLOW: ${FLOW}
      FLOW_PROJECT: tree
    steps:
${TREE}${FETCH}      - name: Branches
        env:
${TOKEN}${VARS}        run: node "$FLOW" run --job branches
`;
}

module.exports = { FILE, WORKFLOWS, RETIRED, RUNNER_STEPS, runner, sweep, gate, merge, branches, DEV_URL, FLOW };
