---
template: work-item
template_version: 2
kind: fix
element: Tool
serves: [R5.o]
blocked_by:
where: [src/answers.js, src/merge.js, src/node/runner/merge.js, src/node/covered.js, src/commands/close.js, SPEC.md, test/merge.test.js]
refs: []
corrects:
inherited:
guidance: [work agent]
design_api: true
design_trivial: false
implementation_api: true
implementation_trivial: false
noticed: an agent can no longer let its own result in by writing as the tool
design_model:
implementation_model:
estimate_min: 45
---
# No agent lets a result in by writing as the tool

## Versions

| Version | Date | Event | By | What changed |
| --- | --- | --- | --- | --- |
| v2 | 2026-12-27 | Design |  | The smallest form, built provisionally |
| v1 | 2026-12-27 | Card |  | Found while a step was guarded |

## Overview

**What it is.** The tool may let a small result in without you. Today an agent can write a comment that looks like that, and its result goes in. This closes the hole.

**What changes for you.**

- Such a false comment lets nothing in. The result waits for you, and says why.
- On a usual day you notice nothing. In SE nobody has used the hole.
- A risk stays: an agent that writes with your account can still write a yes that looks like your own press.

**What you decide.** It is built and tested. Your yes puts it in. Nothing else to decide.

Outcome: a yes of the tool to a result counts only where the tool wrote it.

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| O1 | Is it one thing? | yes |  | A yes of the tool needs a proof. |
| O2 | Which checks show it is done? | yes |  | R5.o: a test with each false form and each true one. It was red before. |
| O3 | Do the run flags follow the criteria? | yes |  | It needs nothing from the person. It changes a guard, so it is not trivial. |

Bottom line: one more question before a merge, asked of the tool's own word.

## Design

`groundless` in `src/answers.js` says of a yes to a result whether it only claims to be the tool's. It is good where the bot of GitHub wrote the comment, for the rule and the merge run in a workflow. In a session the tool may only say that an earlier yes stands. Then that yes must be there, older, and good by itself: a press, a session's yes with the words of the person, or one of the bot. The merge, the look at each issue of a group, `close` and `lastYes` ask it.

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| D1 | Are all interfaces named? | yes |  | It makes none. |
| D2 | Does it change a contract? | no |  | The form of a record stays. |
| D3 | Which traps could sink the implementation? | yes |  | Each trap stands under "For the builder". |
| D4 | Will the implementation be trivial? | no |  | It changes a guard for every issue. |
| D5 | Can the implementation run in an API session? | yes |  | It needs no workflow file and no access. |
| D7 | Does the module state only things about itself? | yes |  | The bots come from `flow.json`. |

### For the builder

- The commit under a yes: a mark of a commit counted in any comment, so a session could put unseen work under a press. Now it counts in a hand-in, and in a comment of GitHub's bot, each only where nobody changed it: the person's token may change the bot's comments too. The bot names where the branch is when it asks once more. Without the bot's, the person could never bless a branch that moved. A yes that a session writes as the tool is for the commit of the yes that it names. On all comments of SE the old and the new way name the same commit in each of 203 places.
- What a session writes as the tool and must go on: the round passes designs, and `words` settles a yes with changes. The first is a yes to a design, which this does not ask. The second names the yes that it settles.
- Read on 27 December, 5403 comments of SE: none would have been refused. But SE has no yes of the tool yet, only 10 send backs, all from the bot. So the real records prove little, and the rehearsals with real Git carry it.
- The workflows write with the token of the job, so their comments are the bot's. A project that gives the merge a token of a person would have each result of the rule wait for them. No workflow of the tool does that.
- Not closed: a session can write a false yes of the tool to a DESIGN. The build then starts. Its result still waits for the person where they may see it, and goes in where nobody would notice.
- Not closed: a session that leaves out `by: session` looks like a press. GitHub names the app that wrote it, as the guard of a step uses. In SE 14 of 250 answers are of that kind, all from 21 December, and nothing shows what the person said to them. To refuse such a yes for all issues is a question of its own to the person.

Bottom line: the tool's word counts where the tool wrote it.
