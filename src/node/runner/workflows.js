// The workflows `setup` writes into a project (SPEC R7, R9.a, R9.d): the runner, the sweep, card A3's gate and the
// integrator's doorbell (se-flow #27).
// The file carries them, so no second file travels with it. `workflows/runner.yml`, `workflows/sweep.yml` and
// `workflows/gate.yml` in this repository are these texts for a project without settings, and a test keeps them
// equal. Each job takes flow.html from se-flow's dev file on GitHub Pages when it starts: a project keeps no copy and
// no pin (PLAN.md "Hosting"). The decided values come from settings.js.
const { load } = require('./settings.js');

// se-flow's dev file (PLAN.md "Hosting"), and where a job keeps it: outside the project's checkout.
const DEV_URL = 'https://mb-89.github.io/se-flow/dev/';
const FLOW = '.flow-tool/flow.html';
const FETCH = `      - name: Take flow.html from se-flow's dev file
        run: |
          mkdir -p "$(dirname "$FLOW")"
          curl -fsSL --retry 3 -o "$FLOW" "${DEV_URL}"
          node "$FLOW" help > /dev/null
`;

const WORKFLOWS = {
  runner: { file: 'flow-runner.yml', name: 'flow-runner' },
  sweep: { file: 'flow-sweep.yml', name: 'flow-sweep' },
  gate: { file: 'flow-gate.yml', name: 'flow-gate' },
  doorbell: { file: 'flow-doorbell.yml', name: 'flow-doorbell' },
};

// The sign-in to the Claude API, as SE's card-runner.yml has it. Either way works; the first one set is used:
// GitHub's identity token (no stored key), or the repository secret ANTHROPIC_API_KEY. The batch door signs in the
// same way (src/node/runner/anthropic.js): with the key where there is one, which it gets as FLOW_BATCH_KEY beside
// the identity token so the agent still signs in with the identity token; else by the identity.
// The identity token lives about five minutes and is used once, so a loop in the background writes a fresh one while the job runs.
const SIGN_IN = `      - name: Sign in to the Claude API
        id: signin
        env:
          # The four identifiers are no secrets: read from the variables, and from the secrets where stored there.
          RULE: \${{ vars.ANTHROPIC_FEDERATION_RULE_ID || secrets.ANTHROPIC_FEDERATION_RULE_ID }}
          ORGANIZATION: \${{ vars.ANTHROPIC_ORGANIZATION_ID || secrets.ANTHROPIC_ORGANIZATION_ID }}
          SERVICE_ACCOUNT: \${{ vars.ANTHROPIC_SERVICE_ACCOUNT_ID || secrets.ANTHROPIC_SERVICE_ACCOUNT_ID }}
          WORKSPACE: \${{ vars.ANTHROPIC_WORKSPACE_ID || secrets.ANTHROPIC_WORKSPACE_ID }}
          KEY: \${{ secrets.ANTHROPIC_API_KEY }}
        run: |
          if [ -n "$RULE" ] && [ -n "$ORGANIZATION" ]; then
            mkdir -p "$RUNNER_TEMP/identity"
            token_file="$RUNNER_TEMP/identity/token"
            cat > "$RUNNER_TEMP/identity/fetch.sh" <<'FETCH'
          curl -sSf -H "Authorization: bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" \\
            "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=https://api.anthropic.com" \\
            | node -e 'let s="";process.stdin.on("data",(d)=>{s+=d}).on("end",()=>process.stdout.write(JSON.parse(s).value))' > "$1.new" \\
            && mv "$1.new" "$1"
          FETCH
            sh "$RUNNER_TEMP/identity/fetch.sh" "$token_file"
            # The API takes each identity token once, so every sign-in needs a new one in the file.
            nohup sh -c "while sleep 15; do sh '$RUNNER_TEMP/identity/fetch.sh' '$token_file'; done" \\
              > /dev/null 2>&1 &
            {
              echo "ANTHROPIC_FEDERATION_RULE_ID=$RULE"
              echo "ANTHROPIC_ORGANIZATION_ID=$ORGANIZATION"
              echo "ANTHROPIC_IDENTITY_TOKEN_FILE=$token_file"
              [ -z "$SERVICE_ACCOUNT" ] || echo "ANTHROPIC_SERVICE_ACCOUNT_ID=$SERVICE_ACCOUNT"
              [ -z "$WORKSPACE" ] || echo "ANTHROPIC_WORKSPACE_ID=$WORKSPACE"
            } >> "$GITHUB_ENV"
            echo "way=identity" >> "$GITHUB_OUTPUT"
          elif [ -n "$KEY" ]; then
            echo "ANTHROPIC_API_KEY=$KEY" >> "$GITHUB_ENV"
            echo "way=key" >> "$GITHUB_OUTPUT"
          else
            echo "way=none" >> "$GITHUB_OUTPUT"
          fi
          # The batch door signs in with the key where there is one (beside the identity token under its own name),
          # else by the identity, as the run does.
          if [ -n "$KEY" ]; then echo "FLOW_BATCH_KEY=$KEY" >> "$GITHUB_ENV"; fi
          if [ -n "$KEY" ] || { [ -n "$RULE" ] && [ -n "$ORGANIZATION" ]; }; then echo "key=yes" >> "$GITHUB_OUTPUT"; fi
`;

// The repository variables the runner reads while it runs (FLOW_<SETTING>); an empty one takes the default. The
// job and step limits and the cron line are written into the workflow itself: a variable cannot change them.
const READ = ['box_preference', 'batch', 'price_urgent_behind', 'failed_in_a_row', 'runner_runs', 'runner_budget_usd', 'batch_budget_usd', 'integrator_fire_url',
  'runner_effort', 'runner_base', 'runner_check', 'runner_switch', 'loop_free_workers', 'heartbeat_s', 'batch_rounds', 'batch_poll_s',
  'batch_wait_min', 'batch_model', 'batch_effort', 'trace', 'agent_setup'];

function settingsEnv() {
  const known = load({});
  return READ.filter((id) => id in known).map((id) => `  FLOW_${id.toUpperCase()}: \${{ vars.FLOW_${id.toUpperCase()} }}`).join('\n');
}

function runner(s = load({})) {
  return `# The runner of se-flow (SPEC R7), written by \`node flow.html setup\`. Do not edit it by hand: run setup again.
#
# One agent on API credits works one card per run, with no session. A run that hands a card in, stops on it or
# dies starts the next run at once (the job \`next\`); the hourly start is only a fallback, and a run by hand works
# too. At most one run goes and one waits. After failed_in_a_row failed runs in a row the chain stops until the
# hourly start. The hourly run works a card only while runner_switch is \`on\` (the project's section, or FLOW_RUNNER_SWITCH).
# Without a sign-in to the Claude API every run is a dry run: it says which card it would claim, and writes nothing.
# The settings are in the project's section (se.yaml components.flow, or flow.yaml); a repository variable FLOW_<NAME>
# overrides one. The steps and the settings: \`node flow.html help\`, \`node flow.html settings\`.
name: ${WORKFLOWS.runner.name}

on:
  schedule:
    - cron: "${s.fallback_cron}"
  workflow_dispatch:
    inputs:
      card:
        description: "Take this card only (issue number); empty: the next card"
        required: false
        type: string
      dry_run:
        description: "Say which card it would claim, on which box and price; write nothing"
        required: true
        default: false
        type: boolean
      chained:
        description: "Started by the chain of the runner"
        required: false
        default: false
        type: boolean
      slot:
        description: "The run's slot, 0 to runner_runs - 1: in each slot one run goes and one waits"
        required: false
        default: "0"
        type: string

permissions:
  contents: write
  issues: write
  pull-requests: write # a build ends in a pull request
  actions: write # the chain starts the next run, and the sweep
  id-token: write # GitHub's identity token, for the sign-in without a stored key

env:
  FLOW: ${FLOW}
  # The project's checkout, where the settings and the trace are.
  FLOW_PROJECT: tree
${settingsEnv()}

jobs:
  run:
    # runner_runs runs at once, one per slot (card #12): in a slot a second start waits, and GitHub drops a third.
    concurrency:
      group: ${WORKFLOWS.runner.name}-\${{ inputs.slot || '0' }}
      cancel-in-progress: false
    runs-on: ubuntu-26.04
    timeout-minutes: ${s.job_minutes}
    outputs:
      chain: \${{ steps.handin.outputs.chain }}
    env:
      RUN_URL: \${{ github.server_url }}/\${{ github.repository }}/actions/runs/\${{ github.run_id }}
      WORK: \${{ github.workspace }}/tree/.flow-runner
    steps:
      # The tool lives outside the agent's checkout, so the agent cannot change it. No checkout keeps the token.
      - uses: actions/checkout@v4
        with:
          ref: \${{ vars.FLOW_RUNNER_BASE || '${s.runner_base}' }}
          path: tree
          fetch-depth: 0
          persist-credentials: false
      - uses: actions/setup-node@v4
        with:
          node-version: 22
${FETCH}${SIGN_IN}      - name: Pick a card (watchdog, pull --as runner, box and price, claim)
        id: pick
        env:
          GH_TOKEN: \${{ github.token }}
          WANTED: \${{ inputs.card }}
          DRY: \${{ github.event_name == 'workflow_dispatch' && inputs.dry_run }}
          WAY: \${{ steps.signin.outputs.way }}
          KEY: \${{ steps.signin.outputs.key }}
        run: |
          case "$WANTED" in ""|*[!0-9]*) [ -z "$WANTED" ] || { echo "card must be a number, not '$WANTED'" >&2; exit 2; } ;; esac
          mode=
          if [ "$WAY" = none ] || [ "$DRY" = true ]; then mode=--dry-run; fi
          node "$FLOW" run --stage pick --event "\${{ github.event_name }}" --chained "\${{ inputs.chained }}" \\
            --card "$WANTED" --tree tree --work "$WORK" --run-url "$RUN_URL" --ref "\${{ github.ref_name }}" \\
            --batch-key "\${KEY:-no}" $mode
      - name: Install Claude Code
        if: steps.pick.outputs.card
        run: npm install --global --no-fund --no-audit @anthropic-ai/claude-code
      # The heartbeat renews the card's lease while this job lives. Its token goes in on standard input.
      - name: Keep the claim alive
        if: steps.pick.outputs.card
        env:
          GH_TOKEN: \${{ github.token }}
        run: |
          mkdir -p "$WORK/out"
          printf '%s\\n' "$GH_TOKEN" | env -u GH_TOKEN -u GITHUB_TOKEN nohup node "$FLOW" run --stage heartbeat \\
            --card "\${{ steps.pick.outputs.card }}" --work "$WORK" --run-url "$RUN_URL" \\
            > "$RUNNER_TEMP/heartbeat.log" 2>&1 &
      # The agent's step holds the API sign-in and no GitHub token; it commits and never pushes.
      - name: Work the card
        if: steps.pick.outputs.card
        timeout-minutes: ${s.work_minutes}
        run: |
          if [ -n "\${ANTHROPIC_IDENTITY_TOKEN_FILE:-}" ]; then sh "$RUNNER_TEMP/identity/fetch.sh" "$ANTHROPIC_IDENTITY_TOKEN_FILE"; fi
          node "$FLOW" run --stage work --tree "$GITHUB_WORKSPACE/tree" --work "$WORK" --run-url "$RUN_URL"
      - name: Hand in
        id: handin
        if: always() && steps.pick.outputs.card
        env:
          GH_TOKEN: \${{ github.token }}
          # The integrator's doorbell (se-flow #27): only this step sees the token, never the agent's.
          FLOW_INTEGRATOR_FIRE_TOKEN: \${{ secrets.FLOW_INTEGRATOR_FIRE_TOKEN }}
        run: node "$FLOW" run --stage hand-in --tree tree --work "$WORK" --run-url "$RUN_URL"

  # The chain: the next run of the same slot starts now, also after a job that died, whose own steps never ran. The
  # fallback start also starts the other slots (runner_runs).
  next:
    needs: run
    if: \${{ always() && (needs.run.outputs.chain == 'true' || needs.run.result == 'failure' || github.event_name == 'schedule') }}
    runs-on: ubuntu-26.04
    timeout-minutes: ${s.watchdog_minutes}
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - uses: actions/setup-node@v4
        with:
          node-version: 22
${FETCH}      - name: Start the next run
        env:
          GH_TOKEN: \${{ github.token }}
        run: |
          node "$FLOW" run --stage next --run-id "\${{ github.run_id }}" --ref "\${{ github.ref_name }}" \\
            --failed "\${{ needs.run.result == 'failure' }}" --chain "\${{ needs.run.outputs.chain == 'true' }}" \\
            --slot "\${{ inputs.slot || '0' }}" --event "\${{ github.event_name }}"
`;
}

function sweep(s = load({})) {
  return `# The batch sweep of se-flow (SPEC R7.d), written by \`node flow.html setup\`. Do not edit it by hand: run setup again.
#
# The runner sends the cards that are not urgent here: one request per card, all in one batch at half the price;
# the answer comes within 24 h. The tool checks each answer and sends a refused one again with its problems; a card
# that passes is pushed, one that fails every round goes back to its queue. A batch can outlive the job: the state
# is the artifact "sweep", and the job starts itself again with \`resume\` until the batch has ended.
# The batch door needs the repository secret ANTHROPIC_API_KEY; \`door: list\` writes the requests for a session.
name: ${WORKFLOWS.sweep.name}

on:
  workflow_dispatch:
    inputs:
      cards:
        description: "The cards (issue numbers, separated by spaces)"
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
  actions: write # the artifact of the run to resume, and the start of the next sweep
  contents: read
  issues: write
  id-token: write

env:
  FLOW: ${FLOW}
${settingsEnv()}

jobs:
  sweep:
    concurrency:
      group: ${WORKFLOWS.sweep.name}
      cancel-in-progress: false
    runs-on: ubuntu-26.04
    timeout-minutes: 360
    env:
      RUN_URL: \${{ github.server_url }}/\${{ github.repository }}/actions/runs/\${{ github.run_id }}
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - uses: actions/setup-node@v4
        with:
          node-version: 22
${FETCH}      - name: The state of the run to resume
        if: inputs.resume != ''
        env:
          GH_TOKEN: \${{ github.token }}
          RESUME: \${{ inputs.resume }}
        run: |
          case "$RESUME" in *[!0-9]*) echo "resume must be a run id, not '$RESUME'" >&2; exit 2 ;; esac
          gh run download "$RESUME" --repo "\${{ github.repository }}" --name sweep --dir "$RUNNER_TEMP/sweep"
${SIGN_IN}      - name: Sweep the cards
        id: sweep
        env:
          GH_TOKEN: \${{ github.token }}
          CARDS: \${{ inputs.cards }}
          DOOR: \${{ inputs.door }}
          RESUME: \${{ inputs.resume }}
          DRY: \${{ inputs.dry_run }}
        run: |
          for n in $CARDS; do case "$n" in *[!0-9]*) echo "cards must be numbers, not '$n'" >&2; exit 2 ;; esac; done
          mode=
          [ "$DRY" != true ] || mode=--dry-run
          [ -z "$RESUME" ] || mode="$mode --resume"
          node "$FLOW" sweep --cards "$CARDS" --door "\${DOOR:-batch}" --out "$RUNNER_TEMP/sweep" --run-url "$RUN_URL" $mode
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: sweep
          path: \${{ runner.temp }}/sweep
          if-no-files-found: ignore
      # A batch still out: the next sweep goes on with it.
      - name: Go on with the batch
        if: steps.sweep.outputs.waiting == 'true'
        env:
          GH_TOKEN: \${{ github.token }}
        run: gh workflow run ${WORKFLOWS.sweep.file} --repo "\${{ github.repository }}" --ref "\${{ github.ref_name }}" -f resume="\${{ github.run_id }}" -f door="\${{ inputs.door }}"
`;
}

// Card A3's gate on card writes from outside (workflows/gate.yml), carried here so setup can write it. Its checkout
// holds only the project's settings files and its trace (the setting trace).
function gate(s = load({})) {
  const files = ['se.yaml', 'flow.yaml'].concat(s.trace ? [s.trace] : []);
  return `# The gate on card writes from outside (SPEC R2.a, R4.a): se-flow writes a card only through \`new\`, \`push\` and the
# page, which refuse a card that fails its template. When a person on the web, or a tool se-flow does not guard,
# opens or edits a card, the same checks judge it: a failing new card is closed as not planned, a failing edit goes
# back to the body before it, and one comment names the problems. No API credits: the check runs in node.
# \`node flow.html setup\` installs this file into .github/workflows/. The job takes flow.html from se-flow's dev file.
# A workflow's own writes start no workflow, so the gate's revert does not loop.
name: flow-gate

on:
  issues:
    types: [opened, edited, labeled, unlabeled]

permissions:
  contents: read
  issues: write

jobs:
  gate:
    if: \${{ !github.event.issue.pull_request }}
    concurrency:
      group: flow-gate-\${{ github.event.issue.number }}
      cancel-in-progress: true
    runs-on: ubuntu-latest
    timeout-minutes: 5
    env:
      FLOW: ${FLOW}
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
          sparse-checkout: |
${files.map((f) => `            ${f}`).join('\n')}
          sparse-checkout-cone-mode: false
      - uses: actions/setup-node@v4
        with:
          node-version: 22
${FETCH}      - name: Check the card
        env:
          GH_TOKEN: \${{ github.token }}
        run: node "$FLOW" gate --event "$GITHUB_EVENT_PATH" --repo "\${{ github.repository }}"
`;
}

function doorbell() {
  return `# The integrator's doorbell (se-flow #27): an event of the repository's pull requests rings the integrator task, so
# the integrator hears of a pull request it has not subscribed to yet, without waiting for its next look. The ring
# starts a relay session (node flow.html how relay). Without the secret FLOW_INTEGRATOR_FIRE_TOKEN, or without the
# setting integrator_fire_url, nothing rings. The ring's text holds only the event, the number and the action.
# \`node flow.html setup\` installs this file into .github/workflows/. The job takes flow.html from se-flow's dev file.
name: ${WORKFLOWS.doorbell.name}

on:
  pull_request:
    types: [opened, reopened, closed, ready_for_review]
  pull_request_review:
    types: [submitted]

permissions:
  contents: read

jobs:
  ring:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    env:
      FLOW: ${FLOW}
${settingsEnv()}
    steps:
      - name: Is there a doorbell?
        id: has
        env:
          FLOW_INTEGRATOR_FIRE_TOKEN: \${{ secrets.FLOW_INTEGRATOR_FIRE_TOKEN }}
        run: |
          if [ -z "$FLOW_INTEGRATOR_FIRE_TOKEN" ]; then echo "No secret FLOW_INTEGRATOR_FIRE_TOKEN: no ring; the integrator looks every integrator_check_min."; else echo "yes=true" >> "$GITHUB_OUTPUT"; fi
      - uses: actions/checkout@v4
        if: steps.has.outputs.yes
        with:
          persist-credentials: false
          sparse-checkout: |
            se.yaml
            flow.yaml
          sparse-checkout-cone-mode: false
      - uses: actions/setup-node@v4
        if: steps.has.outputs.yes
        with:
          node-version: 22
      - name: Take flow.html from se-flow's dev file
        if: steps.has.outputs.yes
        run: |
          mkdir -p "$(dirname "$FLOW")"
          curl -fsSL --retry 3 -o "$FLOW" "${DEV_URL}"
          node "$FLOW" help > /dev/null
      - name: Ring
        if: steps.has.outputs.yes
        env:
          FLOW_INTEGRATOR_FIRE_TOKEN: \${{ secrets.FLOW_INTEGRATOR_FIRE_TOKEN }}
          EVENT: \${{ github.event_name }} \${{ github.event.action }}\${{ github.event.pull_request.merged && ' (merged)' || '' }}
          NUMBER: \${{ github.event.pull_request.number }}
        run: node "$FLOW" run --stage ring --repo "\${{ github.repository }}" --ring-event "$EVENT" --number "$NUMBER"
`;
}

module.exports = { WORKFLOWS, runner, sweep, gate, doorbell, SIGN_IN, READ, DEV_URL, FLOW };
