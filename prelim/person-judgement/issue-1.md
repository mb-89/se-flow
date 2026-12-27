---
template: work-item
template_version: 2
kind: feature
element: Flow
serves: [R5.o, R5.p, R5.aa, R5.ab]
blocked_by: []
where: [SPEC.md, flow.json, flow.yaml, src/merge.js, src/design-rule.js, src/settings.js, src/acts.js, src/commands/look.js, src/commands/retro.js, src/node/retro.js, src/node/round.js, src/node/runner/merge.js, src/roles.js, src/page/, contract/flow.cue, test/]
refs: ["mb-89/se branch claude/elegant-cerf-hx6mrg: prelim/decisions-2026-12-24.md (q3, q11, q18, q19, q20, r1)", "branch provisional/person-judgement: prelim/person-judgement/what-comes-back.md, the long form with each case by its line"]
corrects:
inherited: []
guidance: [work agent]
design_api: false
design_trivial: false
implementation_api: false
implementation_trivial: false
noticed: "fewer issues wait for you, and a short list says what went in without you"
design_model:
implementation_model:
estimate_min: 180
---
# Only what needs your judgement comes back to you

## Versions

| Version | Date | Event | By | What changed |
| --- | --- | --- | --- | --- |
| v1 | 2026-12-27 | Design |  | Design, read by a second agent |

## Overview

**What changes.** A finished result that is built as you blessed it, and green, goes in without you. A second agent reads it first. You get an issue only where you have something to decide, or where you would notice something that you never read.

**What you would no longer see.**

- Results that match the design you blessed, also when they change a page or a text. In se-flow such a page is then live in your cockpit at once.
- Small choices of a worker, solved conflicts, and red checks.
- If the second agent is wrong, you notice it only in use. You can send it back then.

**What always comes to you.** Changed settings and locks, a release, and what you marked or sent back.

**An example.** #2914 of SE changes the text that each agent reads. Today you look through five changes. Then it comes with one question: it adds to a rule for your agents, and the design did not say so.

**How much.** On 27 December 25 issues waited for you in SE. About 11 would still come, and an agent would read 9 more first. Each result costs one more reading by an agent, by a guess about 100,000 tokens.

**Three questions** stand below, each with a proposal. Nothing is built before your yes. Then it starts switched off, and you switch it on.

Outcome: an issue waits for you only where you have something to decide, or where you would notice what you never read.

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| O1 | Is it one thing? | yes |  | One measure says what waits for the person. |
| O2 | Which checks show it is done? | yes |  | Each line of "Who gets it" is a test (R5.o, R5.aa). What stays the person's comes to them, whatever a reader said (R5.o). A yes that a merge sent back stands by the same measure (R5.p). A word of the author, or for an older commit, counts for nothing (R5.aa). `retro` names each result that went in so, and those that the person changed (R5.ab). With the setting off, each case ends as today (R5.o). |
| O3 | Do the run flags follow the criteria? | yes |  | It changes what waits for the person, so it needs them and no API session. |

Bottom line: you get choices to make, and hardly a result to confirm.

## Design

### Open points

| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| OP1 | Does a result that you can see go in without you, when it is built as you blessed it? | You would see it only afterwards. Taste is: a page that does not look like its picture, a text in your name, a new word that you use each day, a rule for your agents. | decision | `A: yes, each one` or `B: yes, but matters of taste come to you` or `C: no, as today` | B: you keep what only you can judge. |  |
| OP2 | Does a design start without you, when it asks nothing and you would notice it? | You would read it only when it is built. | decision | `A: no, each such design comes to you first` or `B: yes, where a word of yours asks for it, and its result comes to you once` | B: your word was the decision, and you still see the result before it goes in. |  |
| OP3 | Where do you find what went in without you? | A list that nobody opens is no check. The cockpit is your design. | decision | `A: in the report of the dispatcher and in the retro` or `B: also in the cockpit, as one folded line on top of the list` | B: one line, such as "5 went in without you since yesterday". |  |

### What stays the person's

The tool decides these before any reader. No setting opens them.

- **Never read.** They would notice the result, and read neither its design nor the result. It comes once, whoever let the design start: a session without their words, `by_rule`, or OP2.
- **Promised.** A session entered the yes to the design without their words: the result comes, also where nobody would notice it. The words of a yes from before count only where the reader finds them to be about this issue.
- **Settings and locks.** A change of `flow.yaml`, the flow part of `se.yaml`, `.claude/`, `.flow/` or the workflows.
- **A release** (r1). Its `kind` is `release`.
- **Their own hold.** Their mark, their send-back, `by_rule`, an open decision, a step that they bless, provisional work.

A design that nobody would notice, with a result that nobody would notice, goes in by the rule as today (R5.aa). A design that only follows a changed requirement counts as read (q11, q18).

### Who gets it

- **Worker:** a red check, a lost row, a text that is no row, a hand-in that does not fit its branch. After two reworks a stronger worker, then the integrator. The person gets only "drop it, or go another way?".
- **Reader:** a Design that differs from the blessed one, a new row of the worker, a join by hand, and each result that they may see and whose design they blessed.
- **Dispatcher:** what only a click in GitHub can do. It tells the person once for each project.
- **Person:** work that was taken out of the base, and what the reader sends.

The reader is never the author and no worker of the issue. It uses `look`, and says with file or row: what changed, whether a choice of the person hides in it, whether it is another thing than they blessed, and whether it is taste (OP1). It sends them too what the design did not say: more cost, something deleted for good, something that goes out to strangers, a changed requirement or decision. A design that names their decision is compared with its words. In doubt it comes, with that one point as a question.

### How it runs

- `judge()` and `standing()` in `src/merge.js` and `byRule()` in `src/design-rule.js` answer `look` where a reader is needed. The round starts one, and the next look of the merge goes on.
- The word is `nothing`, `fix` or `seen`. It counts for one text and one commit, stands in the name of the tool, and is never written as a yes of the person. `nothing` without the list of what changed is refused.
- A question that a decision, the code or a sound default answers becomes a row of Choices. "Went in without you" names it.
- `retro` counts these words, also a yes that stood over a join. It names each one that the person changed, and shows three by chance in full.
- They send one back: its group waits for them until that issue is done. That holds for designs today, and then for results too.
- The setting `judgement`: `off`, `on`, or paths and groups as in `by_rule`. It counts only from the main branch, and no `FLOW_JUDGEMENT` sets it. `by_rule: off` switches it off too.
- On the day it is switched on, what waits is read like new results, at most `max_workers` at once. It stays in the list until then.
- se-flow needs `visible` first; the long form has a proposal for it.
- `SPEC.md` R5.o, R5.p, R5.aa and the sentences of `by_rule` and `design_look` say the old measure, and change with it.

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| D1 | Are all interfaces named? | yes |  | `judge()`, `standing()`, `byRule()`; `lookRecord()` takes the commit of a result; `look` takes a waiting result; the setting `judgement` in `flow.json`, read by `narrowed()`. |
| D2 | Does it change a contract? | yes |  | `contract/flow.cue`: `look` answers for a result too, and `retro` has the new words. |
| D3 | Which traps could sink the implementation? | yes |  | T1 A circle: one reader for each commit; the second `fix` goes to the integrator. T2 A worker's text may tell the reader what to say: it is material, and what stays the person's is decided before. T3 `judge()` accepts a result today whose design a session let start (line 131, and a test): that ends. T4 The person answers while a reader reads: the merge looks once more before it merges, as today. |
| D4 | Will the implementation be trivial? | no |  | A new setting, a new case for `look`, and who reads whom. |
| D5 | Can the implementation run in an API session? | no |  | The person tries it on real issues before it is switched on. |
| D7 | Does the module state only things about itself? | yes |  | The measure stands in `src/merge.js` for results and in `src/design-rule.js` for designs. |

### Choices

| ID | Choice | Instead of | Why |
| --- | --- | --- | --- |
| CH1 | A setting of its own, `judgement` | A wider `by_rule` | `by_rule` is on in SE: a wider one would change what you see without your word. |
| CH2 | Results first; designs (OP2) after the next retro | Both at once | A wrong measure for designs costs more. |
| CH3 | A result that you sent back comes to you again | The reader checks whether your note is done | Whether it is right now is yours to say. |

Bottom line: an agent reads what only follows your word, and one line of settings turns it back.
