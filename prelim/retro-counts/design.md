---
template: work-item
template_version: 2
kind: change
element: Tool
serves: [R5.ab]
blocked_by:
where: [src/node/retro.js, src/commands/retro.js, src/template/checks.js, src/node/runner/money.js, flow.json, SPEC.md, "test/retro.test.js (new)"]
refs: ["mb-89/SE#2834, whose free part this is"]
corrects:
inherited:
guidance: [work agent]
design_api: true
design_trivial: false
implementation_api: true
implementation_trivial: false
noticed: the retro says which choices of the agents you changed, and how their work ended
design_model:
implementation_model:
estimate_min: 90
---
# The retro counts what became of the agents' work

## Versions

| Version | Date | Event | By | What changed |
| --- | --- | --- | --- | --- |
| v2 | 2026-12-27 | Design |  | The rules, tried on SE's issues |
| v1 | 2026-12-27 | Card |  | SE asked for these counts |

## Overview

**What it is.** The retro is the report on how the agents' work went. Today it counts only what went in by the rule without you.

**What changes for you.**

- It names each choice of the agents that you sent back or commented, with your words.
- It says how often designs and builds came back, by model and way of working, and what the paid runs cost.
- Not yet: advice on what to change. What a session costs stays unknown.

**What you decide.** The counts are built and tried on the issues of SE. Your yes puts them in. They cost nothing and change no issue. Nothing else to decide.

Outcome: the retro says which decisions of the agents the person changed, and how each hand-in ended.

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| O1 | Is it one thing? | yes |  | The retro counts what became of the agents' work. |
| O2 | Which checks show it is done? | yes |  | R5.ab: each rule of the count has a test on made-up issues, and one test shows that only reads go out. |
| O3 | Do the run flags follow the criteria? | yes |  | It needs nothing from the person. It adds fields to an answer that programs read, so it is not trivial. |

Bottom line: more counts from the same command, by reads alone.

## Design

The command `retro` keeps its answer and gets two parts more. One reading of GitHub serves all three.

**Decisions.** A decision is a line `CH<n>` or `DV<n>` of an issue: a row of its table, or a point under "For the builder".

- sent back: one answer in the window sent this line back, also when a later one says yes.
- commented: none sent it back, and one has a note.
- confirmed: it got its yes in an answer that sent other lines back.
- whole: its design or build was answered, and not this line.
- open: nobody answered.

What the tool and the integrator wrote counts for nothing. What a session entered for the person counts apart.

**Outcomes.** One entry for each hand-in of the window: its phase, kind, model asked for, way, cost, end, and the words that sent it back. Two tables sum them up. What tries cost that handed nothing in stands apart. Of the merged builds it names those that were opened again, and those that a later issue names in `corrects`.

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| D1 | Are all interfaces named? | yes |  | `retro --json` gets `decisions` and `outcomes`; the tool `retro` of the dispatcher answers as text. |
| D2 | Does it change a contract? | no |  | The contract does not name the answer of `retro`. Every field of before stays, with its value. |
| D3 | Which traps could sink the implementation? | yes |  | Each trap stands under "For the builder", with how the design avoids it. |
| D4 | Will the implementation be trivial? | no |  | It adds fields that programs read. |
| D5 | Can the implementation run in an API session? | yes |  | It reads GitHub with the token of the run. |
| D7 | Does the module state only things about itself? | yes |  | The model comes from `tierOf`, the claim from `src/owner.js`, the cost from `money.js`, the answers from `src/answers.js`. |

### For the builder

- With a yes to a whole issue the page writes a yes for each of its lines. So a yes alone does not count as an answer to that line. SE's trial counted those: 47 lines instead of 20. The 7 sent back and 7 commented are the same.
- The model is read from the text of today. A label that raised it counts only from the stop on that brought it.
- A claim counts only for the hand-in that follows it. Else the claim of a run would stand for the session after it.
- A run writes two comments for one hand-in. They are one where no claim and no answer stands between them.
- An id in `corrects` counts when exactly one issue has it, among the issues that changed in the window. An older one with the same id is not seen.
- A design that the integrator passed with no comment of a hand-in is no hand-in here. SE has 148 passes of the integrator, and nearly all are of that kind.
- The dispatcher gets text and no JSON: the list of all hand-ins of SE is 160 KB.
- The older comments of an issue are asked for only where GitHub says that it has more than the window gave.
- The means of two ways are no fair comparison: they had other issues at other times. The answer says so.

Bottom line: two more parts of one answer, each rule with a test.
