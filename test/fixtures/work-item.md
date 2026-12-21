---
id: ER1.4
template: work-item
kind: port
element: Learn
serves: [Q5]
blocked_by: ["#2773"]
where: [se/internal/learn/notes/, se/internal/log/]
refs: ["ER1.0: the error shape and its check"]
guidance: [work agent, Go code, error messages]
design_api: true
design_trivial: true
implementation_api: true
implementation_trivial: false
estimate_min: 60
template_version: 2
---
# ER1.4 Error IDs for notes and the log

## Overview

Outcome: a person who sees an error of notes or the log finds its cause by searching the ID.

| ID | Question | Met | ! | Evidence |
|---|---|---|---|---|
| O1 | Is it one thing? | yes | | "Give each notes and log error its ID." |
| O2 | Which checks show it is done? | yes | | the ER1.0 check finds no error without an ID (Q5) |
| O3 | Do the run flags follow the criteria? | yes | | Both phases run in an API session; the Design is trivial; the Implementation is not, while OP1 is open. |

Bottom line: every error of notes and the log carries an ID, a description and a remedy.

## Design

One table of IDs per package, generated into the ER1.0 manifest field.

| ID | Question | Met | ! | Evidence |
|---|---|---|---|---|
| D1 | Are all interfaces named? | yes | | learn/notes, log/write |
| D2 | Does it change a contract? | no | | No |
| D3 | Which traps could sink the implementation? | yes | | Wrapped errors lose the ID: errors.As in every test |
| D4 | Will the implementation be trivial? | no | ! | OP1 is open. |
| D5 | Can the implementation run in an API session? | yes | | Nothing needed from the person. |
| D7 | Does the module state only things about itself? | yes | | Each module names its own error IDs in its errors file; `se help` collects them. |

### Open points

| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |
|---|---|---|---|---|---|---|
| OP1 | Old error texts in the help stay. | The help shows the old texts without IDs, so a person cannot look an error up by its ID. | decision | Rewrite the help here or leave it to #2772, which plans a new help. | Leave the help as it is here; #2772 rewrites it. | #2772 |

Bottom line: 14 errors get IDs from the patterns learn.notes.* and log.*.

## Implementation

| ID | Question | Met | ! | Evidence |
|---|---|---|---|---|
| M1 | Does a real session reach the new part, not only a test? | partly | | Met: `se note list` shows log.time-bad. Missing: learn.notes.store-missing; learn.notes.store-broken, both need a broken store. |

### Deviations

| ID | Deviation | Why |
|---|---|---|
| DV1 | "Store not readable" split into two errors. | A missing store and a broken store need different remedies. |

### Open points

| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |
|---|---|---|---|---|---|---|
| OP2 | The log's door module has 3 errors the Design did not list. | Those 3 errors still have no ID. | design | D1 names learn/notes and log/write, not the door module. | #2772 adds them to its design. | #2772 |
| OP3 | Offer the remedy as a command? | The remedy is text; the person types the command by hand. | decision | A new command the person types, or text only: a new interface is the person's choice. | Add a `--fix` flag to `se note` in a new card. | |

Bottom line: done: 14 errors carry IDs; one error was split in two.

## Field report

| ID | Question | ! | Answer |
|---|---|---|---|
| F1 | Where did your time go? | | Work 41 min, overhead 12 min, lost 9 min: a merge conflict. |
| F2 | What did you decide without a person, and how sure are you? | | The split of one error (medium). |
| F3 | Was the autonomy right for this package? | | Yes. |
| F4 | What went badly, each with its moment in the log? | | errors.As failed on two wrapped errors, at 14 min. |
| F5 | What took the longest, and why? | | Tracing the wrapped errors. |
| F6 | Which tool did you wish for, and where does it belong? | ! | In SE: a command that lists the wrap sites of an error. |
| F7 | Which rule, prompt or tool made a bad output, and what change stops it? | | None. |
| F8 | Start, stop, keep, more, less. | | Start: test errors.As in every error test. |
| F9 | Anything else? | | None. |

Bottom line: most time went into finding where wrapped errors lost their ID.
