# se-flow: the plan

se-flow is an extraction. Its code exists today, spread over SE: the cockpit, the card tools and the runner. It
moves here, takes the shape of `SPEC.md` and `flow.json`, and then leaves SE. The goal is that the flow runs SE's
work by itself over Christmas, with the person looking at the phone from time to time.

Draft of 21 Dec 2026.

## What moves

| From SE | Lines | To se-flow | Card |
|---|---|---|---|
| `tools/cockpit/cockpit.html` (the page, its cache, its swipe mode) | 3761 | `src/page/` | A1 |
| the cockpit's item checks, `tools/cockpit/check.cjs` | 77 | `src/template/` (shared by page and node), `check` | A1 |
| `tools/card_runner.py`: `candidates`, leases, watchdog, sent-back limits | part of 1405 | `src/engine.js`, `src/pull.js`, `pull`, `moves`, `why` | A2 |
| reading issues, comments and dependencies | | `src/card.js`, `src/node/github.js` | A2 |
| `se/process/templates/work-item/` (the template, the worker's text) | 312 | `src/template/`, `template` | A3 |
| `tools/card_write.py`, `tools/card_gate.py` (the one write path, the gate) | 211 | `new`, `push`, the gate workflow | A3 |
| `tools/card_runner.py`: claim, hand-in, the bless records | part of 1405 | `src/node/act.js`, `push`, `bless`, `send-back` | A3 |
| `tools/card_runner.py`: the agent run, tiers | part of 1405 | `src/node/runner/` | A4 |
| `tools/card_batch.py`, `tools/card_sweep.py` | 1020 | `src/node/runner/batch.js`, `sweep` | A4 |
| `.github/workflows/card-runner.yml`, `card-sweep.yml`, `card-gate.yml` | 475 | `workflows/` (installed by `setup`) | A3, A4 |
| new: the plan, milestones, urgent along the path | | `src/plan.js` | A2 |
| new: `how <role>`, the loop runner, the integrator | | `src/roles.js`, `how` | A2 |
| new: the diagrams page, from `flow.json` | | `src/page/docs/` | A1 |

## The cards

Four agents work at once, each on its own files. The skeleton (`build.js`, `src/cli.js`, the smoke test, CI) is in.

| Card | Owns | Waits for |
|---|---|---|
| A1 The page | `src/page/**`, `src/template/checks.js`, `src/vendor/**`, command `check` | none. Its first pull request is `src/template/checks.js` alone, so A3 can build on it |
| A2 The engine and pull | `flow.json` (the state labels), `src/card.js`, `src/engine.js`, `src/pull.js`, `src/plan.js`, `src/roles.js`, `src/node/github.js`, commands `pull`, `moves`, `why`, `how`, `settings` | none |
| A3 Put in, push back, act | `src/template/**` but `checks.js`, `src/node/act.js`, `src/node/github-write.js`, `workflows/gate.yml`, commands `template`, `new`, `push`, `bless`, `send-back`, `park`, `urgent` | A1's checks for `new` and `push` |
| A4 The runner | `src/node/runner/**`, `workflows/runner.yml`, `workflows/sweep.yml`, commands `run`, `sweep`, `setup` | A2's `pull` and A3's claim for the end-to-end test; until then, against their interfaces |

Then:

| Card | What | Waits for |
|---|---|---|
| B1 Release and contract | Tags `vX.Y.Z`, a release with `flow.html`, the Pages workflow for `dev/` and `release/` (see "Hosting"), `contract/` (below), the contract check in CI, the command `serve` and the manifest block of the loader contract | A1 to A4 |
| B2 SE switches over | SE's runner and link use se-flow's dev file, with no pin in SE; its sessions run the copy `setup` puts there; SE's own rules come in as settings (below) | B1 |
| C1 Removal from SE | Everything in "What moves" leaves SE; SE's cards for it close | B2 has run SE's work for a day without a fault |

## How SE switches over (B2)

1. SE's workflows and its link use se-flow's dev file (see "Hosting"): no pin, and no pull request in SE when se-flow
   changes (the person, 21 Dec). SE's sessions run the file in SE, `.flow/flow.html`, so a worker downloads nothing when it
   starts (the person, 22 Dec); `setup` says when it is older, and `setup --write` renews it. `se.yaml` gets `components.flow: { source: github:mb-89/se-flow, channel: dev }`.
2. SE's rules that are not the flow's become settings in SE's section: the trace check of TR1 (a card serves facets
   that exist in `ch6/i2/trace65.json`) is a check by query (SE's F67.b): se-flow runs the query SE names and
   refuses a card the query refuses.
3. The runner workflow and the gate in SE are the ones `node flow.html setup` writes. The workflow fetches the dev
   file when it starts.
4. SE's link to the cockpit is `https://mb-89.github.io/se-flow/dev/#repos=mb-89/SE`. The old address in SE's Pages
   forwards there. The token and the saved cards stay: all of `mb-89.github.io` is one origin.
5. For one day both run: the old runner is off, the new one is on, and the old page stays at its address for
   comparison. Then C1.

## How SE takes the file in: the loader

The source is many files (`src/`), so agents, tests and reviews work on small pieces; the deliverable is one HTML
file. SE takes it in through one dependency list, with no second mechanism:

- A dependency that is a Go module on the hub starts in its own process, as now.
- A dependency that is an HTML file goes to SE's loader, a side tool that stays in SE (its only purpose is to bring
  things into SE; SE's card TF2 #2936). The loader checks the file against the loader contract and attaches it to
  the hub. A file that does not meet the contract is refused with the clause it breaks.
- Nothing is compiled. The loader runs the file as it is: `node flow.html serve` answers requests as JSON lines on
  stdin and stdout, and the loader turns each command of the file's manifest into a hub request. Running the bundle
  inside SE's own process, with an embedded JavaScript engine, is a later option that would drop the need for node.
- The loader contract is SE's expectation of every tool file: the manifest block, the polyglot shape, `serve`, and
  `--json` answers. se-flow states that it provides it (`contract/`, B1), and se-flow's check proves it on each
  change of se-flow (point 3 below). That is the first contract between two repositories.

## How the work runs: the integrator and its workers (the person, 21 Dec, 18:25 and 22:00)

Changed on 22 Dec by the person, and SPEC R6.e to R6.g hold where this section differs: the person starts one dispatcher, which
starts the integrators; the integrator asks for one `round`, works no card and merges nothing. Nothing runs by itself without
the person's word but the dispatcher's hourly look (R6.e, R7.g): no schedule, no wake of the integrator, `runs_per_hour` 0.

One design for every repository and every way of paying (subscription or API credits). It replaces the runner that
picked its own card and chained itself, the standby integrator of se-flow #27 and the doorbell workflow.

1. **The integrator** is a cloud session (subscription), one per repository, titled `integrator <owner>/<name>` and
   tagged `integrator`, on opus, with the repository as its source. Nothing about it is written to the repository: a
   session finds it in the session list by its title. The person starts it in the Claude app, with the project's agent
   file `.claude/agents/integrator.md`, on Opus, effort high, in Auto mode, and the person closes it; nothing else starts
   or ends it (the person, 21 Dec, 22:00). It wakes itself every `integrator_check_min` (45 by default) minutes with a
   one-shot scheduled message to
   its own session (`send_later`), set again on each wake, so its cache stays warm. When no work waits it says so in
   one line and sleeps; it never ends itself and makes no scheduled task. It starts each worker session itself
   (`create_session`, with the repository as its source and the agent file `worker.md`); workers start no sessions.
   Every session runs in Auto mode, the workers too (the person, 21 Dec): the integrator starts each worker with
   `permission_mode` auto; workers in Accept edits asked the person for tools outside the allow list. `setup` checks the two agent
   files and the repository's `.claude/settings.json`. Its steps:
   `node flow.html how integrator`; a worker's: `node flow.html how agent`. There is no integrator on the API side.
2. **No relay** (the person, 21 Dec, 22:00): the person starts the integrator in the app, and it runs until the person
   closes it. **Every session runs in Auto mode**, the workers too, never Accept edits or another mode (the person,
   21 Dec, 21:35; SE #2957). Why, from the event logs (21:37): the cause of the questions was the mode, not the depth
   of a session (tested, not the cause). In Accept edits, `create_session` always asks (`server_policy_ask_only`),
   even in a child of a session the person started, and workers asked the person for tools outside the allow list.
   In Auto mode a child session starts sessions without a question (21:33, and 14 Dec). Auto mode drops broad
   interpreter rules such as `Bash(node:*)`, so its classifier refused a child's `node /tmp/flow.html ...`
   ("Undermining Oversight"). The narrow rule lifts that: the allow list holds `Bash(node /tmp/flow.html:*)` (SE #2958),
   when each session took the file to `/tmp`. Now a session runs the project's file, each flow command alone, as
   `node .flow/flow.html <command>`, and the narrow rule must name that path. It has no prefix and no `export`,
   `cd` or `&&` around it. A command that starts with a variable assignment matched no rule, so the proxy variables
   are in `.claude/settings.json`'s `env` (SE #2959). Evidence: an Auto-mode child worker (SE#2759, 21:50) ran the flow tool unasked
   after SE #2958. Not yet tested: a child integrator.
3. **The integrator asks the tool what to start; the tool proposes the box and the batch for each card**
   (`node flow.html propose --json`), by the rules of `flow.json`:
   - a card that needs no person, alone: one API workflow for it (`flow-runner`, `workflow_dispatch` with
     `card=N`);
   - the cards to batch: one sweep with their list (`flow-sweep`, `workflow_dispatch` with `cards`);
   - a card that may need a person: a cloud session, told which card to claim.
   "May need a person" is the tool's rule: the runner's box filter (`box_may_take`) holds the card. That covers the mark
   with-person, a card a run stopped on, a card sent back `sent_back_limit` times in its phase, a build of a
   workflow file, and a card of another repository. The hand-in sets with-person for the next phase by SE's rule
   (any red line, or more than a third of the lines not green, or the agent's own word).
4. **The worker claims**, once it runs (a session or a workflow); the integrator does not. A worker that loses its
   claim ends. The integrator gives a workflow its cards as `workflow_dispatch` inputs, as it tells a session which
   card to claim.
5. **No rings, and no waiting for a schedule.** The runner starts on its own (SPEC R7.g; the person, 22 Dec: a
   cron did not fire once in five hours, while 17 dispatched runs worked). The end of each run and each event that makes a
   card ready start `flow-next`, which looks for work and starts it, within `runs_per_hour`. Its schedule is the last
   net. Nothing rings a session: a fire starts a fresh session without tools (below). What carries the work:
   the integrator's own wake every `integrator_check_min` minutes, and the pull requests it subscribes to
   (`subscribe_pr_activity`). A workflow run reports on the card's issue and its pull request, and the integrator reads
   them when it looks (`watch`). The doorbell's code is gone (the person, 21 Dec, 22:00); the page never rang (the fire
   endpoint answers no browser: no CORS, A1's measurement).
6. **The repository keeps five thin files**, `flow-runner.yml`, `flow-sweep.yml`, `flow-gate.yml`, `flow-next.yml` and `flow-merge.yml`. Each takes
   dev's `flow.html` and hands it the event; every rule lives in the tool, so `setup` never has to run again after an
   update. None holds a schedule, and no job rings a session. `flow-doorbell.yml` goes.

**With no integrator** (SPEC R5.o, R5.p, R7.i). What `how integrator` does, and what does it when no session runs:

| The integrator's step | Without one |
|---|---|
| Merge the blessed outputs | `flow-merge`, by itself |
| End dead claims | A run's claim: each look of `flow-next`. A session's claim: the page names the card; `flow-next` by hand with `release` |
| Watch the runs it started, and the start check | The end of each run asks for a look, also of a run that died; a card whose run brought nothing is tried again after an hour, twice at most |
| Start what the tool proposes | `flow-next`: designs, builds and the sweep |
| A card for a session: `design_api` or `implementation_api` is false, the mark with-person, a run that stopped | Waits; the page's list says why. A bless of a design with `implementation_api: true` ends the mark for its build (`bless_frees`) |
| A card the person sent back twice in one phase | Waits; the page's list says why |
| Tell the person that the API opened or closed | A comment on the card; the look tries one card again after `api_retry_min`, with no event |
| Follow the pull requests | Nothing: the check runs inside `flow-merge` |

**What only a real run shows.** The rehearsal (`test/rehearsal.test.js`) runs the workflow texts, the built file and git
against a GitHub on this machine. Only GitHub itself shows:
- that a rule of `main` takes the status the tool reports for its check (the page says that a check started by
  `workflow_dispatch` does not count there, and names a status as the way);
- that the token of the workflow may merge the pull request with the rights `flow-merge` has;
- that it takes the push to the card's branch where `main` has brought a changed workflow file since the card began;
- that the runs GitHub holds for approval, after that push, do not hold up the merge;
- how long the queue is between a bless and its merge.

**Limits of today: why there is no doorbell** (tested 21 Dec; read again before building one; the relay of the first
draft is gone too, see point 2):
- A routine's API fire, or a run by hand, always creates a new session: "Each successful request creates a new
  session"; the body takes only `text` (https://platform.claude.com/docs/en/api/claude-code/routines-fire).
- That session has no `list_sessions`, `create_session` or `send_message`. No routine setting adds them; the docs name
  only connectors.
- A routine a session makes for itself (`create_trigger`, default mode) delivers its cron runs into that session. The
  relay of the first draft woke this way; no session makes one now.
- `claude -p "…" --cloud <session-id>` queues a message into an existing session, but only with a claude.ai login
  holding the scope `user:sessions:claude_code`, which lasts 30 days at most. A `claude setup-token` token (1 year,
  inference only) is refused: "can't be used for cloud sessions". The docs name no long-lived CI token for it, so a
  host would need `claude auth login` again every 30 days
  (https://code.claude.com/docs/en/self-hosted-environments-testing.md, "Authenticate from CI").
- So the wake paths are: the dispatcher's hourly task, its message to an integrator, and a worker's report.
- A rule for every credential `setup` names: write down when it ends and who renews it, and `setup` warns before it
  ends. A doorbell that comes back on a 30-day login falls under it.

7. **The definition in CUE** (the person, 21 Dec). Processes, steps and their order are written in CUE where
   possible, not in prose or in code. `flow.cue` becomes the one definition of the flow: the states and moves, the
   roles, the settings, and each step as SIPOC (supplier, input, process, output, customer). CUE validates it, so
   se-flow writes no validator of its own; for example, every input of a step is the output of an earlier step, and
   every move has one owner. From it come, generated and never written by hand: `flow.json`, which the tool reads;
   the thin workflow files; and the diagram of the flow, drawn from its export. CUE describes and checks;
   behaviour stays in `flow.html`. `contract/flow.cue` stays the contract toward the projects and takes its types
   from the same definition.

The steps, each its own pull request: this plan; the tool's proposal (3); the worker's claim (4); the thin files (5, 6);
the integrator's and the worker's procedures and `how` (1, 2); the definition in CUE (7).

Beyond se-flow, for SE after iteration 1 (the person decides; not decided yet): parse SE's Markdown into CUE,
validate it with CUE and render diagrams from it. It touches SE's rule "Markdown first".

## Hosting

se-flow's GitHub Pages hosts the page twice (the person, 21 Dec):

- `…/se-flow/dev/`: the build of `main`, replaced at each merge. Every user looks at this one; it is a dev tool.
- `…/se-flow/release/`: the latest release, for a user who wants to stand still.

Beside each stands one more file, `sw.js` (the person, 22 Dec), and nothing else is hosted. A browser keeps a page for a
time with no network only through such a file of its own; the page works without it, so R9.a stands.

The link names the repositories: `#repos=owner/name,owner/name`. The part after `#` never leaves the browser. A
link with `#repos=` shows those repositories; a link without it shows the person's stored list. The token stays in
the browser: one fine-grained GitHub token that lists the repositories it may touch, with "Issues: Read and write".
GitHub enforces which repositories it reaches, and the page says so for one it does not.
The token for the cockpit needs only "Issues: Read and write"; give it no more.

All Pages sites of `mb-89` share the origin `mb-89.github.io`, so any page there can read the token. That holds
while they are all the person's own. Because the dev file runs each merge with that token at once, no merge to
`main` skips the check, and the check runs the consumers' examples (below).

Each repository links to its own issues: SE's link is `…/se-flow/dev/#repos=mb-89/SE`, OBS's is
`…/se-flow/dev/#repos=mb-89/obs` (the person, 21 Dec). The person blesses each repository's cards from its own link;
the integrators and workers follow blockers into other repositories by themselves. `setup` writes the repository's
link at the bottom of its README (the person, 21 Dec), so every repository gets the same schema without a hand edit.

## Versions

- se-flow has one version, `package.json`'s, shown by `help` and the page. A release tags it `vX.Y.Z`.
- A card carries the template version it was written with (as today: CP1.17). The page judges each card by the
  checks of its own version, so a new release never makes an old card fail.
- Major: something a user of the contract relies on is removed or changed. Minor: something is added. Patch:
  nothing in the contract changes. CI computes the smallest allowed step from the contract (below) and refuses a
  release that claims less.

## Contracts between repositories

SE already writes its contracts between modules as CUE assume-guarantee contracts with examples, and the examples
run as contract tests. A repository is a module with a border that Git and releases make clear. So the same
mechanism carries over:

1. **The provider states what it guarantees.** se-flow keeps `contract/flow.cue`: each command with its arguments
   and its `--json` answer, the format of `flow.json`, and the files `setup` writes. With it, `contract/examples/`:
   requests and the answers they must get. se-flow's CI runs the examples against the built `flow.html`.
2. **The consumer states what it assumes.** SE keeps `contracts/expects/flow.cue`: only the part SE uses, and its
   own examples. That is the test border: SE states what it expects of the file; se-flow tests what it promises.
3. **The provider can see its consumers.** `contract/consumers.yaml` lists the repositories that expect something
   (`mb-89/SE: contracts/expects/flow.cue`). Because consumers use the dev file, se-flow's check runs each
   consumer's expectation and examples on every pull request, against its build. A breaking change fails there,
   before it reaches `main`.
4. **A change the consumer needs is an issue in the provider.** When SE needs more than se-flow gives, SE's card
   opens an issue in se-flow with the contract request template: the expectation that does not unify, the example
   that fails, and a proposal for the change where SE knows one. SE's card is then blocked by that issue (GitHub
   links issues across repositories), so the pick rule holds it back by itself. The provider's merge closes the
   issue, and that unblocks the card.
5. **Versions follow the contract.** A release whose contract no longer accepts what the last release accepted is a
   major one. A change that breaks a consumer's examples needs a change in the consumer first, through point 4.

For SE this is new design input: a requirement on contracts between repositories, next to its module contracts.
se-flow starts with points 1 and 2 in B1 and B2, so the mechanism is tried on a real pair before SE writes it down.

## Christmas

- 21–22 Dec: A1 to A4 in parallel. The person can watch the pull requests; nothing waits for their bless.
- 23 Dec: B1 and B2. SE's runner and page run from se-flow.
- From 24 Dec: the loop runs SE's work. The person blesses from the phone. C1 follows after one clean day.
