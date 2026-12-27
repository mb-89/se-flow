# se-flow: hosting, versions and contracts

What the tool does stands in `SPEC.md`. This file has what stands around it, and why.

## How SE switches over

1. SE's link uses se-flow's dev file (see "Hosting"). SE's sessions and the jobs of its workflows take that file too when they start,
   and SE holds no copy. The copy that SE has goes on to work until `setup --write` has run there; `setup` says that it can go. `se.yaml` gets `components.flow: { source: github:mb-89/se-flow, channel: dev }`.
2. SE's rules that are not the flow's become settings in SE's section: the trace check of TR1 (a card serves facets
   that exist in `ch6/i2/trace65.json`) is a check by query (SE's F67.b): se-flow runs the query SE names and
   refuses a card the query refuses.
3. The runner workflow and the gate in SE are the ones `node flow.html setup` writes. The workflow takes the tool
   from se-flow when it starts.
4. SE's link to the cockpit is `https://mb-89.github.io/se-flow/dev/#repos=mb-89/SE`. The old address in SE's Pages
   forwards there. The token and the saved cards stay: all of `mb-89.github.io` is one origin.
5. For one day both run: the old runner is off, the new one is on, and the old page stays at its address for
   comparison. Then the code that moved here leaves SE, and SE's issues for it close.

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
  `--json` answers. se-flow states that it provides it (`contract/`), and se-flow's check proves it on each
  change of se-flow (point 3 below). That is the first contract between two repositories.

## What only a real run shows

The rehearsal (`test/rehearsal.test.js`) runs the workflow texts, the built file and git
against a GitHub on this machine. Only GitHub itself shows:
- that a rule of `main` takes the status the tool reports for its check (the page says that a check started by
  `workflow_dispatch` does not count there, and names a status as the way);
- that the token of the workflow may merge the pull request with the rights `flow-merge` has;
- that it takes the push to the card's branch where `main` has brought a changed workflow file since the card began;
- that the runs GitHub holds for approval, after that push, do not hold up the merge;
- how long the queue is between a bless and its merge;
- that the token of `flow-branches` may delete a branch, and may make a tag at a commit whose workflow files differ from
  those of `main`;
- how a rule of the repository refuses one branch of a push: for that branch alone, or for the whole push.

## Limits of today: why no workflow rings a session

Tried on 21 Dec 2026:

- A routine's API fire, or a run by hand, always creates a new session: "Each successful request creates a new
  session"; the body takes only `text` (https://platform.claude.com/docs/en/api/claude-code/routines-fire).
- That session has no `list_sessions`, `create_session` or `send_message`. No routine setting adds them; the docs name
  only connectors.
- So there is no bell, a scheduled task that looks every hour: a scheduled agent has no session
  tools. Try it again when the tools change, and not before.
- A message that a session sends to itself for later (`send_later`) comes into that same session. The timer of the integrator works this way.
- `claude -p "…" --cloud <session-id>` queues a message into an existing session, but only with a claude.ai login
  holding the scope `user:sessions:claude_code`, which lasts 30 days at most. A `claude setup-token` token (1 year,
  inference only) is refused: "can't be used for cloud sessions". The docs name no long-lived CI token for it, so a
  host would need `claude auth login` again every 30 days
  (https://code.claude.com/docs/en/self-hosted-environments-testing.md, "Authenticate from CI").
- So the wake paths are: the dispatcher's message to an integrator, a worker's report, and the integrator's own timer.

## Not done yet

- The definition of the flow in CUE: `flow.json`, the workflow files and the drawing of the flow come out of it, and CUE checks it.
- `setup` says when each credential it names ends, and warns before.

## Hosting

se-flow's GitHub Pages hosts the page twice:

- `…/se-flow/dev/`: the build of `main`, replaced at each merge. Every user looks at this one; it is a dev tool.
- `…/se-flow/release/`: the latest release, for a user who wants to stand still.

Beside each stands one more file, `sw.js`, and nothing else is hosted. A browser keeps a page for a
time with no network only through such a file of its own; the page works without it, so R9.a stands.

The link names the repositories: `#repos=owner/name,owner/name`. The part after `#` never leaves the browser. A
link with `#repos=` adds them to the list on the person's device, but not one that the person removed. The token stays in
the browser: one fine-grained GitHub token that lists the repositories it may touch; the page says which rights it needs.
GitHub enforces which repositories it reaches, and the page says so for one it does not.

All Pages sites of `mb-89` share the origin `mb-89.github.io`, so any page there can read the token. That holds
while they are all the person's own. Because the dev file runs each merge with that token at once, no merge to
`main` skips the check, and the check runs the consumers' examples (below).

Each repository links to its own issues: SE's link is `…/se-flow/dev/#repos=mb-89/SE`, OBS's is
`…/se-flow/dev/#repos=mb-89/obs`. The person blesses each repository's cards from its own link;
the integrators and workers follow blockers into other repositories by themselves. `setup` writes the repository's
link at the bottom of its README, so every repository gets the same schema without a hand edit.

## Versions

- se-flow has one version, `package.json`'s, shown by `help` and the page. A release goes to the branch `release` first, where
  every test runs (SPEC R10.b), and then tags it `vX.Y.Z`.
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
