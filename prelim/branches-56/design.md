---
template: work-item
template_version: 2
kind: change
element: Tool
serves: [R4.b, R9.d]
blocked_by: []
where: [src/node/branches.js (new), src/commands/branches.js (new), src/commands/index.js, src/commands/run.js, src/node/runner/workflows.js, src/node/runner/setup.js, src/node/platform.js, src/parts.js, workflows/branches.yml (new), flow.json, contract/flow.cue, SPEC.md, PLAN.md, README.md, test/]
refs: ["mb-89/SE: .github/workflows/branch-cleanup.yml", "mb-89/SE#2911: the cleanup names work that nobody would look for"]
corrects:
inherited:
guidance: [work agent]
design_api: false
design_trivial: false
implementation_api: false
implementation_trivial: false
noticed: an agent can clear old branches in every project, and each can be brought back
design_model:
implementation_model:
estimate_min: 120
---
# DRAFT, nobody has blessed it: The flow deletes branches that are no longer needed, in every project

<!-- A draft of the Design of #56, which is in the backlog. The branch provisional/branches-56 holds a build that fits it. -->

## Versions

| Version | Date | Event | By | What changed |
| --- | --- | --- | --- | --- |
| v1 | 2026-12-27 | Card |  | The person asked for this tool |
| v2 | 2026-12-27 | Design |  | A draft, with a provisional build |

## Overview

Goal: old branches go without you, in every project that uses the flow.

Outcome: in each project of the flow an agent can delete a list of branches, and nothing is lost for good.

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| O1 | Is it one thing? | yes |  | "The flow brings SE's branch cleanup to every project." |
| O2 | Which checks show it is done? | yes |  | In a rehearsal with real Git (R4.b, R9.d): a branch that main holds goes. A named branch with work of its own goes and stands as a tag, and it comes back. The main branch, a branch with an open pull request, one with a claimed issue, and one that moved since the look all stay. The command only shows, until it is told to delete. |
| O3 | Do the run flags follow the criteria? | yes |  | It deletes things on GitHub, so the design is for the person. It is not trivial. |

Bottom line: one cleanup for all projects, in place of four.

## Design

What you will see:

- `node flow.html branches` lists each branch: what would go, what stays, and why. It deletes nothing.
- `branches <names>` does the same for the branches that you name. `--list <file>` reads a long list.
- With `--delete` it starts the workflow `flow-branches`. That looks again, and deletes.
- `branches --back <branch>` brings a branch back from its tag.
- `setup --write` writes the workflow into each project, and names the older cleanups. You remove those.

What goes:

- Without names: each branch whose work the base branch holds. One at the tip of the base stays, and so does one with a commit of the last 24 hours. A session may have just made it.
- With names: also a branch with work of its own. The tag `archive/<branch>` keeps its commits.

What stays, also when you name it:

- the base branch, the default branch, and the shared branch of provisional work;
- both branches of an open pull request: the one with the work, and the one that it goes into;
- the branch `work/<id>` of an open issue, claimed or not, for its work goes on there;
- a branch that moved since the look.

What the tool can know of a session at work: the claim of an issue, an open pull request, and the age of the newest commit. What it cannot know: which session has a branch checked out, and whether that session still lives. So a look at a named branch says where its newest commit is less than a day old. The one who asks must know the rest. A session whose branch went by mistake loses nothing: its next push makes the branch again.

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| D1 | Are all interfaces named? | yes |  | The command `branches` with its arguments, in `flow.json`. The tool `branches` of the integrator. The workflow `flow-branches.yml` with the inputs `branches` and `delete`. The job `run --job branches`. The tags `archive/<branch>`. |
| D2 | Does it change a contract? | yes |  | `contract/flow.cue`: `setupFiles` gets `flow-branches.yml`. It only adds, so it is a minor step. |
| D3 | Which traps could sink the implementation? | yes | ! | Each trap stands under Traps, with how the design avoids it. |
| D4 | Will the implementation be trivial? | no |  | It has a new interface, and it deletes things. |
| D5 | Can the implementation run in an API session? | no |  | It adds a workflow file, and GitHub takes none from a run. |
| D7 | Does the module state only things about itself? | yes |  | It takes the claim from `src/engine.js`, the name of an issue's branch from `src/acts.js`, and the settings from the project. |

### Traps

- **A long list.** GitHub's page "Workflow syntax" says: "The maximum payload for `inputs` is 65,535 characters." That is for all inputs together, and no page names a limit for one. A branch takes about 70 characters with its commit, so about 900 go into one start. The command splits a longer list into several starts, and they run one after the other. `platform` watches the number on the page.
- **Speed.** SE pushes twice for each branch. Here one push makes up to 100 tags, and one push deletes up to 100 branches. Each deletion names the commit that the look read, and Git refuses only the branch that moved.
- **One refusal among many.** GitHub may refuse one branch of a push, or the whole push for one branch or for their number. What was refused goes again in halves, until each refusal stands for one branch. The report names it with GitHub's reason.
- **The tag comes first.** The tags go in a push of their own. The tool then reads them from GitHub. A branch whose tag is not there at its commit stays.
- **The tag exists with another commit.** It never moves. The branch gets the tag `archive/<branch>@<12 signs of its commit>`. `--back` then asks for the commit, and names those it has.
- **Names are text.** Git allows a branch called `$(reboot)`. The workflow puts no input into a step: the tool reads the list from the file of the event. It starts Git without a shell, and gives each name inside a whole ref. The report shows names as code.
- **A lost answer.** After the pushes the tool reads the branches again. The report says what is there, not what a push said.
- **A branch with no tag.** The report has its whole commit, and the base holds that commit. `git push origin <commit>:refs/heads/<branch>` brings it back.

### Choices

| ID | Choice | Instead of | Why |
| --- | --- | --- | --- |
| CH1 | Only the workflow deletes | the command deletes by itself where it may | There is one way for a person, a session and a phone. A cloud session may not delete. |
| CH2 | The branch of each open issue stays | only that of a claimed one | A step that a claim gives up keeps its branch, and the next worker goes on there (R4.b). |
| CH3 | Each start carries the commit of each branch | names alone | What moved between your look and the run stays. |
| CH4 | A run is red only where GitHub refuses a branch that was named | red for each refusal | A branch that a rule holds would else make each run red. |

### Open points

| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| OP1 | When does it run? | SE cleans each day, and obs, obs-html and kern when a pull request closes. R7.g says that no workflow of `setup` has a schedule. | decision | only when somebody asks or also once a day for what the base holds | Only when somebody asks, as it is built. R7.g stays as it is. |  |
| OP2 | Who may delete? | The command is a tool of the integrator, so an agent can delete with no question to you. Each branch can come back. | decision | the integrator by itself or only a person | The integrator by itself. That is what the issue asks for. |  |
| OP3 | What of a branch that went in by a squash? | Its work is in main, but its commits are not. So it stays until somebody names it. Where a project merges only by squash, this is each merged branch. | decision | it stays until named or it goes by itself with a tag | It stays until named. If the lists get long, a later issue looks at the merged pull request. |  |
| OP4 | What of an old branch that must live on? | A branch like `stable` whose work main holds goes, also without a name. | decision | a rule of GitHub protects it or a new setting names what stays | A rule of GitHub protects it: it holds for everybody, and the report names it. |  |

Bottom line: a look that deletes nothing, one push for many branches, and a tag before each branch with work of its own goes.
