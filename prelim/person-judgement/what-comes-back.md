---
template: work-item
template_version: 2
kind: feature
element: Flow
serves: [R5.o, R5.p, R5.aa, R5.ab, R3.e]
blocked_by: []
where: [SPEC.md, flow.json, flow.yaml, src/merge.js, src/design-rule.js, src/settings.js, src/acts.js, src/commands/look.js, src/commands/retro.js, src/node/retro.js, src/node/round.js, src/node/runner/merge.js, src/roles.js, src/page/, test/]
refs: ["mb-89/se branch claude/elegant-cerf-hx6mrg: prelim/decisions-2026-12-24.md (q3, q18, q19, q20, q46, r1)", "mb-89/se branch claude/elegant-cerf-hx6mrg: prelim/lesson-2026-12-27.md", "prelim/person-judgement/count.cjs", "prelim/person-judgement/yes-in-the-chat.md"]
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
| v1 | 2026-12-27 | Card |  | Draft: the measure is judgement |
| v2 | 2026-12-27 | Design |  | Repairs of the second reader |

## Overview

Your words of 27 December: "And about what comes back to Me: depends. Only if it needs my judgement", and "make sure what's in the cockpit is useful for me to look at". Your decision q20 of 24 December: a result with a change that the yes did not cover goes in without a second yes.

Today the tool asks another question: may you **see** what changed? If yes, or in doubt, it waits for you. So you read results that are built just as you blessed them.

The new question is: does it need your **judgement**? It does in three cases:

1. It leaves a real choice of yours open.
2. It changes what you said yes to.
3. You would notice it, and you have read neither its design nor its result.

Some things stay yours always: a setting, a lock, a release (see "What stays yours, whatever a reader says"). By q20 alone, case 2 would go in without you. Your word of 27 December is newer and narrower, so this design holds to it.

All else goes to an agent. Nothing red goes in, ever.

Outcome: an issue waits for you only where you have something to decide, or where you would notice what you never read.

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| O1 | Is it one thing? | yes |  | One measure says what waits for the person. |
| O2 | Which checks show it is done? | yes |  | Each case of the lists below is a test of its own, by its number (R5.o, R5.aa). A red result never waits for the person (R5.o). A word of the author, or for an older commit, counts for nothing (R5.aa). `retro` names each result that went in so, and those that the person changed (R5.ab). With the setting off, each case ends as today (R5.o). |
| O3 | Do the run flags follow the criteria? | yes |  | It changes what waits for the person, so it needs them and no API session. |

Bottom line: you get choices to make, and hardly a result to confirm.

## Design

**What you will see.** Fewer issues wait. Each one that waits has a choice for you, in one sentence. A short list says what went in without you, with one sentence each.

**How much is there today?** Counted on 27 December with `count.cjs`, after the clean-up of that day (about 125 waited in SE that morning).

- Issues that wait for you: SE 25; se-flow 2.
- Would still come: SE 11 (7 designs with 9 questions, 4 results); se-flow 2, with 3 questions.
- Would not come: SE 1; se-flow 0.
- An agent must read it first: SE 9; se-flow 0.
- Parked: you wake them yourself: SE 4; se-flow 0.

- Some of those questions may be answered already: then fewer come. Some that an agent reads first may come too.
- SE, designs that ask you to choose: #3030 #2985 #2717 #2712 #2627 #2618 #2541. #2564 goes to a worker first, and asks you something too.
- SE, results whose design a session blessed without your word: #2918 #2914 #2904 #2543. They come to you once, see "A yes that you never gave".
- SE, an agent reads first: six designs that ask nothing (#3029 #2906 #2834 #2634 #2622 #2559), and three with the mark "with a person" and no question (#2903 #2610 #2560). By the trial below, #2622 comes to you.
- SE, parked: #2512 #2503 #2490 #2475.
- se-flow: #47 and #48.

**What you would then no longer see.** This is the price. You would no longer see a result before it goes in when it is built as you blessed it, also where it changes a page, a command or a text. You would not see that a worker solved a conflict, chose a limit or a name, or wrote a message in other words. You would not hear of a check that is red, nor how often. After a "no" of the second agent, nobody asks you. If that agent is wrong, you notice it only in use. In se-flow a page that goes in is live in the cockpit at once: after each merge the page of `dev/` is built anew, and that is the one you open. You could still find each of these: in the list "Went in without you", on the closed issue (what changed, who read it, why it needed no judgement), in the retro, in the release issue, which has your yes and names each change that one can see, and in Git.

### What stays yours, whatever a reader says

The tool decides these before any reader, and no setting opens them:

- **What you have never read.** A result that you would notice comes to you once, where you read neither its design nor the result. It does not matter who let the design start: a session without your words, the rule (`by_rule`), or a word of yours by OP2. The tool promises just that on each issue that the rule starts: "Its build waits for you if it changes anything you see" (`src/node/round.js`, `byTheRule`).
- **What a session promised you.** Where a session entered the yes without your words, the result comes to you also where nobody would notice it.
- **A setting or a lock.** `flow.yaml`, the flow part of `se.yaml`, `.claude/`, `.flow/` and the workflows. Else an agent's result could switch `judgement` on, take a line out of `deny`, or raise the money that a run may spend.
- **A release** (r1): it goes out by an issue with your yes. Its `kind` says `release`.

One thing stays as it is: a design that you would not notice, with a result that you would not notice, goes in by the rule. You decided that on 22 December (R5.aa).

A design that only follows a changed requirement (q11, q18) counts as read: you read the one before.

The reader sends you these too, where the design that you blessed does not say them: it costs more money, it deletes something for good, it goes out to strangers, or it changes a requirement or a decision of yours.

### What happens to what waits today

On the day you switch it on, the results that wait then are read like new ones, at most `max_workers` at once. Each stays in your list until its reader has answered. You may answer first: your answer counts.

### Who gets what

The tool decides what it can prove. A second agent reads the rest. "Reader" below means that agent: never the author, never a worker of that issue.

**A. A result comes back after your yes** (`standing()` in `src/merge.js`, lines 278 to 302). These are all cases in which it asks you today, each with its line and who gets it instead:

- 282, the tool cannot say what changed. **Reader.** An agent can read the two states and say it. That is work, no choice.
- 284, the Design is not the one you blessed. **Reader.** A design follows a changed requirement (q11, q18), and that is no question. What you would not want of it is shown to you (q11). A changed goal, or another answer than yours, comes to you.
- 288, the worker decided something new. **Reader.** An open point that needs your decision is yours. A small choice of a worker needs no second yes (q20). It comes only where it changes what you said yes to.
- 290, a row is gone from the text. **Worker.** A lost row is a fault of the hand-in.
- 292, a check is not green any more. **Worker.** Red needs no judgement.
- 293, a text stands there that is no row. **Worker.** It is a fault of form.
- 297, the join changed a file by hand that you may see. **Reader.** Your yes covers a solved conflict (q19). It comes only where the result is another one now.
- 299, the setting `by_rule` keeps the file for you. **You.** You set that brake yourself.

**B. A result that comes for the first time** (`judge()` in `src/merge.js`), by the line where it waits today:

- 95, the mark "with a person". **You, where you set it.** The mark of the tool counts for nothing here.
- 96, the tool asked you something. **By what it asked, as in D.**
- 98, 126, it has no form, or names no commit. **Worker.**
- 108, it was built before you blessed its design. **You.** You have said yes to nothing of it.
- 109, a check is still red after one rework. **A stronger worker, then the integrator.**
- 109, a worker wrote "In the way". **Integrator.** You, only where your hand is needed (D).
- 112, you sent it back before. **You.** It answers your word.
- 113, it is a step whose result you bless. **You, as the step says.**
- 116, nobody let its design start. **It is judged as a design (C).**
- 120, a session said yes to its design, with no word of yours about this issue. **You.** You may have seen neither the design nor the result. See "A yes that you never gave".
- 117, its design changed since the yes. **Reader, as line 284.**
- 119, an open point asks you. **You.** A text that is no row goes to a worker.
- 121, the setting `by_rule`. **You.**
- 125, the project does not say what you see. **Reader.** All of it counts as seen.
- 127, it changes nothing. **Integrator, with the proof.**
- 130, you may see what it changes. **Reader, where you blessed the design.** This is the large one. Built as blessed and green: it goes in. **You, where the rule or a session let the design start**, and for each setting and lock.

**C. A design** (`byRule()` in `src/design-rule.js`, lines 111 to 141):

- It asks you to choose: you. First the reader takes out each question that a decision, the code or a sound default answers. The worker writes the answer as a row of Choices, and the list "Went in without you" names each question that was closed so.
- It asks nothing, and a word of yours asks for it: it starts, and its result comes to you once. Such a word is your issue, a decision, or a requirement that says just this. The reader quotes it.
- It asks nothing, and you would notice something that no word of yours asks for: you, with that point.
- It serves nothing, is red, or has a gap: worker.
- You marked it, or you sent it or one of its group back: you.

**D. What the merge asks later** (`waits()` in `src/node/runner/merge.js`):

- 320, its work was taken out of the base: you. Build it again or close it is a real choice.
- 370, twice reworked and still red or in conflict: a stronger worker, then the integrator. To you only the question "drop it, or go another way?".
- 326, 327, 346, 360, the hand-in does not fit its branch, or has no pull request: worker, then reader.
- 294, 297 to 300, a yes that does not count: it is judged as one with no yes.
- 358, 363, 377, GitHub or a setting does not let the tool merge: only your hand can do it. That is no judgement, so it is no issue in your list. The dispatcher tells you once for the project, not once for each issue.

### A yes that you never gave

On 23 December you asked whether agents could start issues that are not controversial without you. A session then entered a yes on some designs. Its comment says that you have not read the design, and promises: "The owner sees the result before it is taken."

- So "blessed" does not always mean that you saw it. #2914 and #2543 of SE are two of these.
- The promise holds. Such a result comes to you, whatever a reader says. Only you can take the promise back.
- The record says `by: session`. A yes with your own words about this very issue counts as yours. The tool cannot tell that alone: today any two words in quotation marks and the number are enough for it (`heard`, `src/answers.js`, line 68). So the reader compares the words, and in doubt the result comes to you.
- Today the tool breaks the promise where nobody sees the change: `judge()` accepts such a result by the rule (`src/merge.js`, line 120, and a test in `test/merge.test.js`). That must change too.
- Nothing fell through that hole so far. The integrator looked at the 27 issues of SE that were closed since 23 December. In 9 a session entered the yes to the design, each with your words, and each of these results has a yes with your words too. In se-flow the rule lets nothing through.

### The measure tried on three issues of SE

The integrator gave me these in short; I have not read them whole.

- **#2543, completion in the editor.** Four small choices, four small departures, and a crash repaired. Nothing to judge. It comes to you once all the same, for the promise.
- **#2914, the text that each agent reads.** Another heading and other words: nothing to judge. But DV3 adds to a rule that all your agents follow. Your design did not say it, so it comes to you, with this one point and not with all five.
- **#2622, a project names its SE version.** It asks nothing, and names your decision DEC-4e. At first look it could start. But I read DEC-4e in SE (`ch5/i2/records.md`): a project "keeps an answers file". The design takes the answers from the documents, not from a stored file (CH1). The issue names DEC-4e and leaves the answers file out. Its Overview says that such a file "is not needed", and never that this replaces a part of your decision. So it comes to you with that one question. The rest follows DEC-4e, but for a draft that is made where an answer is missing.

What follows for the reader: a design that names your decision does not always keep it. The reader opens the decision, quotes your word, and names each thing that you would notice and that the word does not cover. One such thing is enough, and the issue comes to you with that point alone.

### Who says "it needs judgement"

The reader does, with the tool `look`, which reads designs today. It learns to read results. It answers four things, each with its place:

1. What changed since the yes, or against the design? Each point with its file or row.
2. Does an open choice of the person hide in it?
3. Is it another thing than they said yes to?
4. Does it touch their taste (below)?

In doubt the answer is yes. The answer is one of today's three words: `nothing`, `fix` (a worker), `seen` (the person, with the question in one sentence).

**What stops an easy "no":**

- The tool decides before the reader where it can. No reader can wave through a red check, an open decision, your mark, your send-back, your brake, or what stays yours.
- The word counts for one text and one commit. Each later change ends it.
- It stands on the issue in the name of the tool, with the reader's session. It is never written as your yes.
- A `nothing` without the list of what changed is refused.
- `retro` counts these words, and names each one that you changed afterwards. It also draws three by chance and shows them in full, so that you see good ones and bad ones. Today it counts only what went in by `by_rule`, and it leaves out each yes that "stands" after a join (`src/node/retro.js`, line 32). These belong in the count now.
- You send back or reopen one of them: its whole group waits for you again, until that issue is done. The tool keeps no state of its own, so it cannot know when a retro was. Today this holds for designs alone (`theirs`, `src/node/round.js`), and it must hold for results too.

### Where taste counts as judgement

Taste is yours. It counts, so it comes to you, where one of these holds:

- A page looks different, and the design showed no picture, or the result does not look like it.
- A text speaks in your name or to strangers: README, stories, principles, the title of a release.
- A worker changed words or a page that you wrote or corrected yourself. Your edit was a decision.
- A rule changes that your agents follow, or what they may do. The design did not say it.
- A name is new that you will use each day: a command, a button, a tab. The design did not have it.

It does not count where the result looks like the blessed picture, a message says the same in other words, or a text only follows the code. The reader adds a picture of the page, before and after, in each case.

### The setting

- `by_rule` is on already: by default, and in SE's `flow.yaml`. It lets through only what nobody sees.
- In se-flow it lets nothing through. The setting `visible` is empty there, and then all waits for you. It would have to be: `README.md SPEC.md site/ .github/ .claude/ flow.yaml RUNME.cmd !PLAN.md !contract/ !src/ src/page/`. By that, about half of the last changes on main are seen (28 of 52 on 27 December, by the files alone). Its gap: the sentences that the tool writes on an issue stand in `src/`, and count as not seen.
- What is missing is the new measure. It is one new setting, `judgement`: `off` (as today), `on`, or paths and groups as in `by_rule`. It starts as `off`. `by_rule: off` switches both off. It counts only as it stands on the main branch: no variable `FLOW_JUDGEMENT` and no copy of an agent sets it.
- To switch it on, you say yes to one line in `flow.yaml` of the project. It works from the next round on. Take the line out, and all is as before.

### Where the spec says something else than your decision

- `SPEC.md` R5.o, "After the yes": "else the tool asks again and names what changed". q20 says no second yes.
- R5.o, "Its yes to a design lets the build start without a quote", and `judge()`, which then lets the result in: without your words the result now comes to you.
- R5.o there: "Provisional work always asks again". It stays so in this design, for you have not blessed its design.
- R5.o, "Not green" and "After the yes": a red result goes "to the person" after a rework. Red never comes to you now.
- R5.o, "Without a yes": only what nobody sees goes in. R5.aa: "the person decides" each other design.
- R5.p: which output needs a second yes.
- `flow.json`, the settings `by_rule` and `design_look`: their sentences say the old measure.

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| D1 | Are all interfaces named? | yes |  | `standing()` and `judge()` in `src/merge.js` answer `look` where a reader is needed. `byRule()` in `src/design-rule.js` too. `lookRecord()` takes the commit of a result. `look` takes an issue that waits as a result. The setting `judgement` in `flow.json`, read by `narrowed()`. |
| D2 | Does it change a contract? | yes |  | `contract/flow.cue`: `look` answers for a result too, and `retro` has the words that needed no judgement. |
| D3 | Which traps could sink the implementation? | yes |  | T1 The merge runs no agent: it says "needs a reader", the round starts one, and the next look of the merge goes on. T2 A circle: a reader is asked once for each commit; the second `fix` goes to the integrator. T3 A worker's text may tell the reader what to say: the reader treats it as material, and the tool's own cases stand first. T4 A reader writes with your token, so only the record keeps its word apart from yours. T5 A result goes in while you read it: the merge looks once more for an answer of yours before it merges, as today. T6 Cost: a look at a design costs about 100,000 tokens by the setting `design_look`; nobody has measured one at a result, and each result that you would have read costs one. T7 A yes that stands is left out of `retro` today: without a change the new words are counted nowhere. |
| D4 | Will the implementation be trivial? | no |  | A new setting, a new case for `look`, and who reads whom. |
| D5 | Can the implementation run in an API session? | no |  | The person tries it on real issues before it is switched on. |
| D7 | Does the module state only things about itself? | yes |  | The measure stands in `src/merge.js` and `src/design-rule.js`, each for its half. |

### Choices

| ID | Choice | Instead of | Why |
| --- | --- | --- | --- |
| CH1 | A setting of its own, `judgement` | A wider `by_rule` | `by_rule` is on in SE: a wider one would change what you see without your word. |
| CH2 | The tool `look` reads results too | A new tool | It has the rule already that no author reads their own work, and its record. |
| CH3 | A result of an issue that you sent back stays yours | The reader checks whether your note is done | Whether it is right now is your taste. Few issues are concerned. |
| CH5 | Results first; designs after the next retro | Both at once | A wrong measure for designs costs more. Until then each design that you would notice has your yes. |
| CH4 | What only your hand can do is told by the dispatcher | An issue in your list | It asks for a click in GitHub, and for no judgement. |

### Open points

| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| OP1 | Does a result that you can see go in without you, when it is built as you blessed it? | You would see it only afterwards. | decision | `A: yes, each one` or `B: yes, but for the cases of taste` or `C: no, as today` | B: you keep what only you can judge. |  |
| OP2 | Does a design start without you, when it asks nothing and you would notice it? | You would read it only when it is built. | decision | `A: no, each such design comes to you first` or `B: yes, where a word of yours asks for it, and its result comes to you once` | B: your word was the decision, and you still see the result before it goes in. |  |
| OP3 | Where do you find what went in without you? | A list that nobody opens is no check. The cockpit is your design. | decision | `A: in the report of the dispatcher and in the retro` or `B: also in the cockpit, as one folded line on top of the list` | B: one line, such as "5 went in without you since yesterday". |  |

Bottom line: the tool sends you choices, an agent reads the rest, and one line of settings turns it back.
