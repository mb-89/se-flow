# se-flow

se-flow runs the work of a project that keeps its work as GitHub issues. People and agents put work in, pull it,
push it back and review it, all through one tool. The tool is one HTML file, `flow.html`: a page in the browser, and
commands with `node flow.html <command>`. No project holds a copy: its workflows and its sessions take the newest file
from <https://mb-89.github.io/se-flow/dev/>.

Ask the tool, not this page, for any rule: `node flow.html help` lists the commands, `node flow.html how <role>` gives
a role's steps (`person`, `dispatcher`, `integrator`, `agent`, `runner`), and `node flow.html settings` gives
every setting and where its value comes from.

## The life of an issue

**1. Someone writes an issue.** A person or an agent fills the template (`node flow.html template work-item`) and puts
it in with `node flow.html new work-item <file>`. The tool refuses it with every gap at once. The issue has the label
`se:package`, and one more label for its state. `node flow.html moves <card>` says where it stands and what may happen
next. An issue written by hand on GitHub goes through the same checks: the workflow `flow-gate` undoes a write that
fails them.

**2. You talk to one agent, the dispatcher.** Start a session and say what you want. It looks where work is, and starts
one integrator for each repository with work: a session `integrator <owner>/<name>`, which you see in the list. The
integrator starts the workers and the runs, at most `max_workers` of each. Their steps: `node flow.html how dispatcher`
and `node flow.html how integrator`.

**3. A worker works it**, in one of three ways. `node flow.html propose` shows what may start now, and how:
- **a session** (the subscription), for an issue that may need a person;
- **a run of its own** (API credits), the workflow `flow-runner`;
- **the batch** (API credits, half the price), the workflow `flow-sweep`: only designs that are not urgent, for an answer
  can take 24 hours.

A worker hands in with `node flow.html push <card> <file>`, which refuses with every gap at once.
`node flow.html help <card>` says what keeps an issue from being worked now, and `node flow.html release <card>` ends a
claim by hand.

**4. You review.** Designs (`se:wait-input`) and results (`se:wait-output`) wait for you. Open the page, read, and bless,
send back or park, one or two taps each, on the phone too. The same acts work with node: `node flow.html waiting` lists
what waits, then `node flow.html bless <card>`, `send-back <card>` or `park <card>`. Only a person makes these moves; the
comment the page writes is the record.

**5. It goes on.** A blessed design is built on the branch `work/<id>`, with a pull request. After your bless of the
result, the workflow `flow-merge` merges it once the check is green on the merge. A result that changes
nothing you see needs no bless, where the project sets `visible`. An issue sent back goes back to its phase; after `sent_back_limit` times a stronger model takes it.

**What starts by itself.** Nothing. You speak to the dispatcher, and the work runs until there is none for some hours.
Then it waits for you to speak to it again. `merge: "off"` stops the merges, and `day_budget_usd` bounds the cost of the
runs. What waits for you stands in the page. What waits for a session, the integrator tells the dispatcher.

**When a platform changes.** `node flow.html platform` looks at each thing that the tool assumes of Claude Code, the
Claude API and GitHub, and says what to do about a broken one.

**Backlog.** A new issue with no plan link waits in the backlog, and no worker starts it. Only a person moves one in or
out: `node flow.html how person` says how.

## Set up a project

Run each step in the project's checkout. `node flow.html setup` checks every step and says what is left; it writes
nothing until you add `--write`.

1. **Take the tool:** `curl -fsSL -o flow.html https://mb-89.github.io/se-flow/dev/` in a folder outside the project.
2. **Write the files:** `GH_TOKEN=<token> node flow.html setup --write` makes the labels, and writes the workflows and the
   files of the three agents. It says what it wrote. Commit the files. Old workflows, such as `card-runner.yml`, and an
   old copy of the tool go in the same pull request.
3. **Read `.flow/work-model-draft.md`:** what each agent may do by itself. Correct it and put it into `CLAUDE.md`
   yourself; until then it counts for nothing.
4. **Where a value goes:** choices about how the project works go in `se.yaml` under `components.flow`, or in a file
   `flow.yaml` (for example `runner_base` and `runner_check`). Values that belong to an installation, such as URLs, are repository
   variables (`FLOW_<NAME>` for a setting), so a fork does not carry them. Secrets are repository secrets.
5. **The Claude sign-in for the runs:** the repository secret `ANTHROPIC_API_KEY`, or GitHub's identity token with the
   variables `ANTHROPIC_FEDERATION_RULE_ID` and `ANTHROPIC_ORGANIZATION_ID`. `setup` says where to click. Without a
   sign-in, sessions take every issue. Setup cannot read the secrets? Say it: `setup --write --sign-in yes`, or `no`.
6. **Pull requests by Actions:** in the repository's Settings, Actions, General, allow GitHub Actions to create pull
   requests.
7. **Open the page:** <https://mb-89.github.io/se-flow/dev/#repos=owner/name>. On first use it asks for a GitHub token,
   and says which rights it needs. It keeps the token in the browser.

Then run `node flow.html setup` again: every step should say done or check by hand. Start a session in the Claude app
with the repository as its only source, in Auto mode, and say: "I want to work on this project."

## What Auto mode may still refuse

In a cloud session Auto mode checks each call that acts, and the allow rules of `.claude/settings.json` do not count. The
deny rules count everywhere. `how` says what an agent does when a call is refused. No session merges: the workflow
`flow-merge` does.

What no file of the project can take away, and what you do about it:

- **The mode.** A session you start yourself is in the mode you pick. Pick Auto: Claude Code ignores `defaultMode: auto`
  in a project's settings. The sessions that agents start are in Auto mode already.
- **One repository.** A session with several repositories, or one to which you add a second, loads no `.mcp.json`, so it
  has no flow tool. So does a thread of a project on claude.ai. The dispatcher works there from the shell:
  `curl -fsSL --create-dirs -o ~/.cache/se-flow/flow.html https://mb-89.github.io/se-flow/dev/`, then
  `FLOW_PROJECT=<checkout> node ~/.cache/se-flow/flow.html how dispatcher`. Unless SE is installed, nothing tells the
  session so: say "Run these commands and follow them".
- **The first merge.** Until a merge has worked once, look at what `setup` says of its rules: a rule of the branch that the
  job cannot meet makes each result wait for you.

## For the people who build se-flow

`./RUNME.cmd <command>` (on Windows `.\RUNME.cmd <command>`) in a checkout builds `flow.html` from it and runs the
command. It installs Node when it is missing. `npm test` builds the file and runs every test.

- [SPEC.md](SPEC.md): stories, use cases, requirements; [flow.json](flow.json) is the flow definition, a part of it.
- [PLAN.md](PLAN.md): hosting, versions, and contracts between repositories.
- [CLAUDE.md](CLAUDE.md): the rules for agents that work here.
- [contract/](contract/): what flow.html guarantees, its examples and its consumers.
- `flow.html#docs`: the diagrams.
