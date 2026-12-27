# se-flow

se-flow runs the work of a project that keeps its work as GitHub issues. People and agents put work in, pull it,
push it back and review it, all through one tool. The tool is one HTML file, `flow.html`: a page in the browser, and
commands with `node flow.html <command>`. The workflows of a project take the newest file from
<https://mb-89.github.io/se-flow/dev/> each time they run, and its sessions when they start. No project holds a copy.

Ask the tool, not this page, for any rule: `node flow.html help` lists the commands, `node flow.html how <role>` gives
a role's steps (`person`, `dispatcher`, `integrator`, `agent`, `runner`), and `node flow.html settings` gives
every setting and where its value comes from.

## The life of a card

**1. Someone writes a card.** A person or an agent fills the template (`node flow.html template work-item`) and puts
it in with `node flow.html new work-item <file>`. The tool checks it first and refuses it with every gap at once. A
card is a GitHub issue with the label `se:package`; its state is one label (`se:design`, `se:wait-input`, ...), and
`node flow.html moves <card>` says where it stands and what may happen next. A card written by hand on GitHub goes
through the same checks: the workflow `flow-gate` undoes a write that fails them.

**2. The dispatcher and the integrators.** The person starts one agent, the dispatcher, and talks to it
(`how dispatcher`). It works no card, but a step of the process with you, and stays free. For each repository with work it starts one integrator: a cloud
session titled `integrator <owner>/<name>`, which the person sees in the list. When you speak to it, it looks where work is, wakes the
integrator there, and replaces one that is dead. The integrator
starts the workers, keeps the hard cases moving (`how integrator`). Woken by
the dispatcher or by the report of a worker, it asks for one `round`: the tool ends dead claims, starts the merge, picks the work, decides for each card between a run
and a session, starts the runs, at most `max_workers` sessions and as many runs at once, and answers with the few things that only a session can do: which worker to start, which session to look
at, what to tell the person. It works no card, and neither it nor the dispatcher uses a shell. The person can start an
integrator by hand too. It ends each turn with a timer of `idle_look_min`: then it looks for work and at its workers. After `idle_looks` looks with no work and no worker it closes itself.
*Today's limits:* a GitHub Actions run cannot message a session, so a run reports on the card's issue and its pull
request, and the next round reads them. Why: PLAN.md, "Limits of today".

**3. A worker in one of three boxes.** Agents call the commands as tools
(`mcp__flow__round`), people type them. `node flow.html propose` shows what may start now, and the tool
proposes a box for each card:
- **a session** (the subscription): a cloud session that claims the card, for a card that may need a person;
- **its own run** (API credits): the workflow `flow-runner`, one card per run (`node flow.html run`);
- **the batch** (API credits, half the price): the workflow `flow-sweep` sends several cards in one batch
  (`node flow.html sweep`).

A worker pulls with `node flow.html pull --as agent`, which names the card, the chapters to deliver and the model, and
hands in with `node flow.html push <card> <file>`. The push checks the chapters and refuses with every gap; each
update adds a row to the card's `## Versions` table that says who made it and what changed. No text on a card names a model. A claim names the run or the session
that holds it and ends with it; `node flow.html release <card>` ends one by hand.
No run starts by itself: a round of the integrator starts it, or a person (`node flow.html start <card>`).
*Today's limits:* a batch answers within 24 hours, and only designs that are not urgent go there (`batch`,
`price_urgent_behind` in `settings`).
While more cards wait for the person than `review_ceiling`, no new design starts: the answer says so, and builds,
corrections and urgent cards go on. `propose --lift` leaves that mark out once, when the person asks for it.

**4. The person reviews.** Designs and outputs wait for the person (`se:wait-input`, `se:wait-output`). The person
opens the page, reads, and blesses, sends back with a reason, or parks, one or two taps each, on the phone too. The
same acts work with node (`node flow.html waiting` lists what waits): `node flow.html bless <card>`, `send-back <card> --text <reason>`, `park <card>`. Only a
person makes these moves; the comment the page writes is the record.

**5. The loop.** A blessed design goes back to step 3 as a build, on the branch `work/<id>`; a pushed build opens a
pull request, and after the person blesses the output the workflow `flow-merge` merges it once the check is green on the
merge. A card sent back goes
back to its phase; after `sent_back_limit` send-backs a worker session on the next stronger model takes it. `node flow.html help <card>`
says what keeps a card from being pulled now.

**What starts by itself.** Nothing, until you tell the dispatcher to look, or that you want to work on the project. Then an integrator
runs, and picks up what you answer in the page: at the next report of a worker, or at its timer. It closes itself after some hours with no work.
From then on nothing looks until you speak to the dispatcher again. You want it another way? Tell either of the two.
On an event only one thing runs: when a card changes, the workflow `flow-gate` judges it and undoes a write that breaks its
template. It starts nothing. Switch it off in the Actions tab. A merge comes with a round: it takes the outputs that have
your yes, those that need none (only where the project sets `visible`), and gives one with a check that is not green back
once; `merge: "off"` in the project's section stops all three. The runs cost at most about `day_budget_usd` in any 24 hours.
What waits for you stands in the page; what waits for a session, the integrator tells the dispatcher.

**When a platform changes.** The tool leans on Claude Code, the Claude API and GitHub in ways nobody promised.
`node flow.html platform` looks at each such assumption in a few seconds: holds, broken or not probed, with the page that
says it and what to do. It starts no session and calls no model. A workflow of this repository runs it by hand and when its files change, with the version
of Claude Code the runner installs and with the newest one.

**Backlog.** Work that does not fit now goes to the backlog, and only where somebody says so: a new card says it in its text (`blocked_by: [backlog]`), and one that is there a person puts there. On the issue on GitHub, write the
reason as a comment, set the label `se:backlog`, and take `se:wait-input` away where it stands. No worker starts it then. It
comes back when you link it as a dependency of a milestone and take the label away. An agent that thinks an issue does not fit
says so to the person, and sets no label.

## Set up a project

Run each step in the project's checkout. `node flow.html setup` checks every step and says what is left; it writes
nothing until you add `--write`.

1. **Take the tool:** `curl -fsSL -o flow.html https://mb-89.github.io/se-flow/dev/` in a folder outside the project, and run its
   `setup` in the project.
2. **The workflows and the labels:** `GH_TOKEN=<token> node flow.html setup --write`. It writes
   `.github/workflows/flow-runner.yml`, `flow-sweep.yml`, `flow-gate.yml`, `flow-merge.yml` and `flow-branches.yml` and the files of the sessions,
   and makes the labels. Commit these files. The tool itself stays out of the project: each session pulls it into `~/.cache/se-flow/flow.html` when it starts, and each job takes
   it when it begins, so a new version comes in by itself. Does the project hold `.flow/flow.html` from before? `setup` says that it can go. If it names old workflows (`card-runner.yml`, ...), remove them in the same pull request.
3. **Where a value goes:** choices about how the project works go in the project's section, `se.yaml` under
   `components.flow` or a file `flow.yaml` (for example `runner_base: main`). Values that belong to an installation,
   such as URLs and identifiers, are repository variables (`FLOW_<NAME>` for a setting), so a fork or a clone does not
   carry them; secrets are repository secrets. `node flow.html settings` lists every setting and where its value
   comes from.
4. **The sign-in for the API box:** either a key (the repository secret `ANTHROPIC_API_KEY`) or GitHub's identity
   token (the repository variables `ANTHROPIC_FEDERATION_RULE_ID` and `ANTHROPIC_ORGANIZATION_ID`). `setup` says where
   to click for each. Without a sign-in every run is a dry run and takes no card, and the rounds give every card to a session.
   `setup --write --sign-in yes` (or `no`) writes your answer into `.flow/setup.json` where setup cannot read the secrets;
   without an answer the first round asks once with a dry run.
5. **The three agents.** `setup --write` writes what they need, and merges it into what the project has. Commit it:
   - `.mcp.json`: the flow tool as an MCP server (`node flow.html mcp`);
   - `.claude/agents/dispatcher.md`, `integrator.md` and `worker.md`: each only starts its role. An agent file that setup did
     not write stays, and setup names it;
   - `.claude/settings.json`: an allow rule for each tool, one by one, and a deny rule for `bless`, `send-back`, `park` and
     `urgent`, which are the person's;
   - `.flow/work-model-draft.md`: a draft of what each agent may do by itself. It is your statement: read it, correct it, and
     put it into `CLAUDE.md` yourself. Until then it counts for nothing.

   Then start a session in the Claude app with the repository as its only source, in Auto mode, and say what you want: "I want to work on this project." It
   becomes the dispatcher by itself, looks, and starts the integrator where there is work, without a question.
6. **Pull requests by Actions:** in the repository's Settings, Actions, General, allow GitHub Actions to create pull
   requests.
7. **Open the page:** <https://mb-89.github.io/se-flow/dev/#repos=owner/name>. On first use it asks for a fine-grained
   GitHub token with "Issues: Read and write" on the repository, and for a private one also "Contents" and "Actions: Read-only". It keeps the token in the browser.

Then run `node flow.html setup` again: every step should say done or check by hand.

## What Auto mode may still refuse

In a cloud session the allow rules of `.claude/settings.json` do not count. Claude Code's page cloud-environments says so, and a
trial on 22 Dec 2026 showed it: each call of a tool that acts went to the check of Auto mode. So the agents do not depend on
the rules; they help where a session runs on a machine whose folder you trust. The deny rules count everywhere. What each
agent does when a call is refused is in its `how`: it stops, names the lock to you, and asks.

| Call | Who | What Claude Code's pages say |
|---|---|---|
| Start a session (create_session) | dispatcher, integrator | The check decides. A session that another session started may have to ask each time |
| Archive a worker that is done, or itself (archive_session) | integrator | The check decides, each time: setup writes no allow rule for it |
| Take away its own timer (delete_trigger) | integrator | The same |
| Send a message, set a timer (send_message, send_later) | all three; the integrator | The check decides |
| The flow's own tools (`mcp__flow__...`) | all three | The check decides, by what the tool says it does. The server gives each role only its own tools |
| Push a work branch (`git push`) | worker | Allowed by default for the repository you work in; the check still looks at what goes out |
| Open a pull request | worker | The tool `push` opens it |
| Merge a pull request | nobody's session | The workflow `flow-merge` does it on GitHub |
| Delete a branch | nobody's session | `branches` shows what may go; with `--delete` the workflow `flow-branches` does it on GitHub |

What no file of the project can take away, and what you do about it:

- **The mode.** A session you start yourself is in the mode you pick. Pick Auto: Claude Code ignores `defaultMode: auto` in a project's settings. The sessions that agents start are in
  Auto mode already.
- **One repository.** A session with several repositories, or one to which you add a second, loads no `.mcp.json`, so it has no flow tool. So does a thread of a project on claude.ai. The dispatcher works there
  from the shell: `curl -fsSL --create-dirs -o ~/.cache/se-flow/flow.html https://mb-89.github.io/se-flow/dev/`, then `FLOW_PROJECT=<checkout> node ~/.cache/se-flow/flow.html how dispatcher`. Nothing tells a plain session so, unless SE is installed: say "Run these commands and follow them".
- **The first merge.** Until a merge has worked once, look at what `setup` says of its rules: a rule of the branch that the job cannot meet makes each output wait for you.

## For the people who build se-flow

`./RUNME.cmd <command>` (on Windows `.\RUNME.cmd <command>`) in a checkout builds `flow.html` from it and runs the
command. It installs Node when it is missing.

- [SPEC.md](SPEC.md): stories, use cases, requirements.
- [flow.json](flow.json): the flow definition. It is part of the spec, and the tool runs from it.
- [PLAN.md](PLAN.md): the order of the work, hosting, versions, and contracts between repositories.
- `flow.html#docs`: the diagrams, drawn by the page from the definition.
- [CLAUDE.md](CLAUDE.md): the rules for agents that work here.
- [contract/](contract/): what flow.html guarantees (`flow.cue`), its examples and its consumers.

Build and test: `npm test` builds `flow.html` and runs the tests that your change reaches. `npm test -- --case "part of its name"` runs single cases of the page's tests. Every test runs in a release.
