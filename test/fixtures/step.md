---
template: step
id: gate-1
step: gate-1
estimate_min: 15
---
# gate-1 The gate of the chapter

## Versions

| Version | Date | Event | By | What changed |
| --- | --- | --- | --- | --- |
| v1 | 2026-12-22 | Card |  | the report of the reviewer |

## Result

Outcome: gate-1 is passed, and the next chapter may start.

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| S1 | What is the result? | yes |  | the reviewer says passed; the report is in ch1/gate/ |
| S2 | Does the step pass its checks? | yes |  | `se gate-1` ended the gate: the preparation is done, and each open point has its place |

### Choices

| ID | Choice | Instead of | Why |
| --- | --- | --- | --- |
| CH1 | point OP1 of the report goes to chapter 6: who pays the licence | settle it before this gate | no budget names it. |

### Open points

| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| OP1 | F12 Cold start is in the backlog (docs/f12.md) | no customer asks | decision | `it stays` or `into the work` | it stays |  |

Bottom line: the reviewer says passed. A small fix can wait: bless with the line "forward to #12: the fix", and it becomes an open point of issue 12.
