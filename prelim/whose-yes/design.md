---
template: work-item
template_version: 2
kind: change
element: Tool
serves: [R5.o, R5.w]
blocked_by:
where: [src/answers.js, src/merge.js, src/node/runner/merge.js, src/node/covered.js, src/commands/close.js, src/release-note.js, SPEC.md, test/step.test.js, test/rehearsal.test.js]
refs: ["mb-89/SE#2516, its open point OP5"]
corrects:
inherited:
guidance: [work agent]
design_api: true
design_trivial: false
implementation_api: true
implementation_trivial: false
noticed: a step of the process goes in only by your own press of Bless
design_model:
implementation_model:
estimate_min: 60
---
# A step of the process takes only your own yes

## Versions

| Version | Date | Event | By | What changed |
| --- | --- | --- | --- | --- |
| v3 | 2026-12-27 | Design |  | Three ways past it are closed |
| v2 | 2026-12-27 | Design |  | The smallest form, built provisionally |
| v1 | 2026-12-27 | Card |  | SE asked for it |

## Overview

**What it is.** Some issues are steps of the process, such as the end of a chapter. Such a step then counts only by your own press of Bless.

**What changes for you.**

- A yes that an agent writes down for you does not count there. The step waits, and asks for your press.
- The step changes after your press, or its check fails? Then you press once more.
- For every other issue your yes from a chat counts as before.
- A risk stays: an agent on your own computer that uses your GitHub token looks like you.

**What you decide.** It is built and tested. Your yes puts it in. Nothing else to decide.

Outcome: a step of the process is merged only by the person's own yes, and Git says whose yes it was.

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| O1 | Is it one thing? | yes |  | A step knows whose yes it got. |
| O2 | Which checks show it is done? | yes |  | R5.o: a rehearsal with real Git merges a step by a press, and not by the yes of a session. R5.w: the message of the merge says whose yes it was, for a step alone. |
| O3 | Do the run flags follow the criteria? | yes |  | It needs nothing from the person. It adds a line that SE reads, so it is not trivial. |

Bottom line: one question about a yes, asked in one place, for steps alone.

## Design

`giver` in `src/answers.js` says who wrote an answer down: the tool, a session or the person. `notOwn` in `src/merge.js` says for a step why its answers hold no press of the person themselves for its text as it stands, the front matter too. After the press comes at most a yes of the tool that names it, as where the words of a yes are settled. A step that says `bless: no` is not asked. The merge, the look at each issue of a group, and `close` ask `notOwn`, and no yes goes on over a rework of a step. The message of the merge gets the line `SE-Blessed-By: person` right behind `SE-Blessed`, for a step alone. Its evidence is the one at the commit of the hand-in before the press.

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| D1 | Are all interfaces named? | yes |  | The line `SE-Blessed-By`, which SE reads from Git. |
| D2 | Does it change a contract? | no |  | The contract does not name the lines of a merge. |
| D3 | Which traps could sink the implementation? | yes |  | Each trap stands under "For the builder". |
| D4 | Will the implementation be trivial? | no |  | SE reads the new line. |
| D5 | Can the implementation run in an API session? | yes |  | It needs no workflow file and no access. |
| D7 | Does the module state only things about itself? | yes |  | What a step is comes from `src/steps.js`. |

### For the builder

- The commit under a yes: a mark of a commit counted in any comment, so a session could put unseen work under a press. Now it counts in a hand-in, and in a comment of GitHub's bot, each only where nobody changed it: the person's token may change the bot's comments too. The bot names where the branch is when it asks once more. Without the bot's, the person could never bless a branch that moved. A yes that a session writes as the tool is for the commit of the yes that it names. On all comments of SE the old and the new way name the same commit in each of 203 places.
- A session that leaves its mark `by: session` out looked like the person. GitHub names the app that wrote a comment for an account (`performed_via_github_app`). All 250 answers in SE were read on 27 December: 130 have neither mark, 96 have both, and 14 have GitHub's mark alone. The other 10 are the tool's.
- The page writes with a token of the person, which is no app. Somebody who signs in to the page with the token of an app could not bless a step. No such case is known.
- SE's readers found three ways past the first form, and each was true in a test: a session writes a record as the tool that names an earlier press; the tool goes on with a press over a rework; the front matter names another step after the press. All three are closed by one rule: there is a press of the person for this very text, no hand-in came after it, and a yes of the tool after it names it. So a press with words needs no second one.
- A fourth way is closed too: a session can change the person's own comment, and then GitHub names no app. A press that was changed later does not count, and where any other comment was changed since the press, they press again: it may have been a send back. All 130 presses in SE were never changed.
- The gate changes its own comment "Template check", 65 times in SE so far. That one asks for no new press.
- `bless: no` that comes after the press: the step needs no yes then, and goes in. The message says `SE-Blessed-By: person` only where the press fits the whole text of that day.
- What stays open: a session with the person's token can delete a comment, such as a send back. GitHub's timeline may show it: a later idea, not looked at.
- SE asked for the line behind every `SE-Blessed`. It stands for a step alone, so the messages of all other issues stay as they are.
- Not repaired, and no matter of steps: for an ordinary issue the tool takes a record "as the tool" from anybody whose word counts. So a session can let a result in as if the rule had accepted it. It needs an issue of its own.

Bottom line: a step asks whose yes it was, and nothing else changes.
