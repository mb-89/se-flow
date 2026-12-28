# Gate 1

> **This gate did not run as the process defines it.** Do not take it for done. Written on 28 December 2026 by the author, an agent.
>
> | What the process asks | What was done |
> |---|---|
> | The author runs all rounds on the own work before | no: only a check against the list of Passes when |
> | Round 1 has a fresh reader of its own | no: one reader did all rounds in one session |
> | A fresh reader does rounds 2 to 6 over everything | yes, twice. But the second reader was told that the first one had said "failed", and what to check. Later one text changed, and only that was read |
> | The reviewer rates each finding, and the author gives it a place | the reviewer did both |
> | The review checks that each step ran its finders and checks | nobody checked it |
>
> The verdict in this report is an agent's. The person has given none. What is not done stands in `docs/state.md`.

Reviewed by the reviewer, an agent, who had not seen the work before. Read: the whole of `ch1/`, `docs/raid.md` and the report of the first review.
This is a review of the whole chapter, for the first review failed.

## Review of the change

### Change since 65a63b6

Reviewed on 2026-12-28 by the reviewer, an agent. Read: only what changed since the older review, in `ch1/` and `docs/raid.md`. The older review below stands, with the findings here added.

What changed:

- The sign of K8 (`ch1/top-risks/`) and of R8 (`docs/raid.md`): from "more than ten provisional pieces" to "more than 30 provisional pieces that nobody opened".
- `docs/raid.md` has ten new rows, A1 to A10. They are assumptions, and came from the work on chapter 2.

Findings:

- C1: K8 and R8. The sign now counts only unopened pieces. A release asks for each provisional piece, opened or not. So many opened pieces with no word never show the sign. Repair: count the pieces with no answer, or say why opened ones do not count.
- C2: K8 and R8. No reason is given for 30. The sign fires much later, so one yes can cover more unread pieces (F13, OP22). Where F13 says ten, the number is now 30. Repair: give the reason at K8, or go back to ten.
- A1 to A10: no finding. They add to the register and change no risk of this chapter.

The change overturns no decision of the gate.

## Understand

- Kickoff: say what se-flow is for, what iteration 2 adds, and how we see that it works. Take over the old texts. Write down faults of SE.
- Today: agents wait for a yes on each piece, and the yes comes late, for each one costs reading.
- Vision: the work goes on without a yes, marked as provisional. The person steers afterwards, by dislikes. Only what goes outside waits.
- Prior art, Delta, Pitch: tools that start agents or review changes exist. Kandev is closest. se-flow puts the review after the change.
- Values and Scope: six values, each with a measure. A list, a provisional branch, a second agent that reads, a release that asks once.
- Risks and PR-FAQ: eight risks with a sign and an answer, and the hard questions with honest answers.

Not clear from the text alone:

- F1: Which pieces does a release name? `ch1/scope-and-non-goals/`, line 12, says each provisional piece. `ch1/top-risks/`, lines 15 and 24, count only those
  that are new, or that nobody looked at. A piece that the person opened is not new, and is still provisional (`ch1/vision/`, lines 24 and 25).
- F2: Where does provisional work live? `ch1/pr-faq-pressure-test/`, line 14, says on a branch of its own. `ch1/vision/`, line 31, lets it go to the main branch.
- F3: Does a user of se-flow need SE? Goal 4 says nothing but GitHub and an agent (`ch1/vision/`, line 22). The scope, lines 16 and 30, ties the two together.

The texts are short. The gap claim stands in Delta, Prior art and Pitch, and the preparation says why. The work can be judged.

## Verify

Points of the first review, by its names. Each was checked at its place, not in the Handover:

- OP1 hidden decisions: closed. K7, R7, and the second agent in the scope, line 11.
- OP2 faults of SE: closed in part. The list stands in `ch1/gate-prep/finds-in-se.md`. That SE's team got it is only said (F9).
- OP3 gap and scope: closed. Of the three missing things, one is in (scope, line 15) and two are later (lines 29 and 30).
- OP4 the person has not agreed: open, and the Handover says so.
- OP5 the claim on Kandev: closed for Kandev. The claim on the other tools is still too large (F5).
- OP6 the stop at the release: closed as K8. Its answer brings a new question (F13).
- OP7 looked at: closed, `ch1/vision/`, lines 24 and 25. Its use at the release is not clear (F1).
- OP8 the end of provisional: closed, `ch1/vision/`, lines 31 to 33.
- OP9 the root cause: closed, `ch1/as-is/`, lines 27 and 28.
- OP10 what was taken over: closed, `ch1/gate-prep/`, lines 24 and 25.
- OP11 answers to K4 and K6: closed, scope, lines 12 and 30. The same hole is there for K1, K3 and K5 (F6).
- OP12 the promise: closed in part. "Nothing is released without you" still has no limit beside it (F4).
- OP13 the register: closed. Each row has a tripwire and a fallback.
- OP14 rules not found: closed, SF3.
- OP15 goals 3 and 4: closed, `ch1/vision/`, line 29. One case is left (F11).
- OP16 SE explained: closed, `ch1/kickoff/`, line 7.
- OP17 bare names: closed, scope, lines 13 and 14.
- OP18 the study: closed. The article is linked, and the text says that the study itself was not read.

The list of the gate:

- Every step above has its outputs: passed. Ten folders, 1.0 to 1.9, each hold their text.
- The problem is agreed; it may stay unsolved here: open. It is stated well, but the person has not read it. Only the person can close this (OP4).
- Each value proposition has a success measure, without numbers: passed. V1 to V6 each have one. The one of V2 can mislead (F8).
- Each risk is in the RAID register: passed for the risks that the chapter names. K1 to K8 are R1 to R8. One risk is named nowhere (F7).

## Validate

The chapter answers its question: what for, for whom, why now, and what is left out.

- F4: Nothing says how a yes in the chat is known to be the person's. The scope, line 14, lets a yes in the chat count. `ch1/top-risks/`, lines 12 and 13, asks for the
  person's own act for the outside world. `ch1/pr-faq-pressure-test/`, lines 21 and 22, says that an agent can write what the person could, and can lie.
- F5: `ch1/delta/`, lines 7 and 8, says that in each of four tools the work stops for a review. `ch1/prior-art/`, line 30, says that the others wait. Prior art shows this
  only for Kandev. For Copilot and Vibe Kanban, lines 11 to 15, it says nothing of a stop.
- F6: The answers to K1, K3 and K5 are neither in the scope nor named as built: the naming of what is built on a piece, who entered an answer, and the tests
  for the platform with their line on the page (`ch1/top-risks/`, lines 6, 12 and 17).
- F7: The bet is that the person steers by short texts (`ch1/vision/`, line 13). No risk says that the sentence itself is wrong or hides what matters. K7 is only
  about a decision that is not listed.
- F8: V2 counts decisions that the person found late and by themselves (`ch1/value-propositions/`, line 8). A person who never looks finds none, and the measure looks
  best. No text says who counts any of the measures.
- F9: No place shows that SE's team got the list of faults. `ch1/gate-prep/`, line 22, only says so.
- F10: Three items carry V6 and do not serve it: calls to GitHub, tests, a branch that goes (scope, lines 13 and 14). V6 is about the next piece and work done twice. So nothing new serves V6.
- F12: The proof in `ch1/as-is/`, lines 17, 30 and 31, has no link and names no issue. A reader cannot check the count of 22.

Assumptions that the text does not name: the person opens the page without a notice, for a notice comes later (scope, line 32); a person who opened a piece also read it.
Out of scope for this chapter: nothing.

## Goals and traces

| Goal | Met by |
|---|---|
| Kickoff 1: what for, for whom, which goal wins | Met. `ch1/pitch/`, line 7; `ch1/vision/`, lines 27 to 29 |
| Kickoff 2: what iteration 2 adds and leaves out | Met. `ch1/scope-and-non-goals/`, three lists. The hole of F6 is small |
| Kickoff 3: how we see that it works | Met. `ch1/value-propositions/`, six measures, with the weakness of F8 |
| Kickoff 4: take over what is written | Met as far as this chapter shows. `ch1/gate-prep/`, lines 24 and 25. The old texts were not opened |
| Kickoff 5: faults of SE written down and given to its team | Written down: met, `ch1/gate-prep/finds-in-se.md`. Given: said, not shown (F9) |
| V1: the work goes on | Met by the scope, line 10 |
| V2: each decision is seen | Met by the scope, lines 9 and 11 |
| V3: a dislike is enough | Met by the scope, lines 9 and 15 |
| V4: little time to look | Met by the scope, lines 9 and 13 |
| V5: easy to begin | Met by the scope, line 18: nothing new, and it says so |
| V6: an agent knows its next piece | Met only by what the first iteration built. Nothing new serves it (F10) |

## Red team

- F1 at work: the person opens a piece and says nothing. It goes out of sight (K2). A release that names only new pieces does not name it. It goes out unseen.
- F11: Goal 3 can beat goal 1. "A short text beats a long one" (`ch1/vision/`, line 29) does not say what happens when a decision needs the long one.
- F13: One yes covers a list that nobody read. K8 fires at ten unseen pieces, and its answer is one question for all. After that yes nothing is provisional
  (`ch1/vision/`, line 32). The mark is gone and nobody looked.
- F14: "A branch goes when nobody needs it" (scope, line 14) is a deletion. `ch1/vision/`, lines 27 and 28, says that for a deletion the person comes first.
- F15: In a public repository each issue and branch is public at once (`ch1/pr-faq-pressure-test/`, line 15). The vision, line 27, counts a public page as the outside world. So work
  goes outside without the person, against the first goal, or the word means something else.
- F16: The second agent is the only guard against a hidden decision, and nobody knows how much it misses (`ch1/pr-faq-pressure-test/`, lines 19 and 20).

What would kill it: a costly decision that the list hid or told wrongly (F7, F16). Then the person trusts the list no more, and reads everything again.

## Steelman

Do not build iteration 2. The cause is that each design asks for a yes. Stop asking, and most of the queue is gone, with no list, no second agent and no provisional mark.
Use Kandev with a workflow of your own for the rest. The chapter says itself that this may do the same, and that nobody tried it.
One person uses se-flow. The care for the tool then costs them the attention that it should save.
The chapter answers half of this: the list shows what was decided meanwhile (`ch1/pr-faq-pressure-test/`, lines 16 and 17). It promises to use Kandev when a trial shows the same.
But no text says when the trial is (F17). A promise with no date does not bind.

## Rating

No finding has impact H, and none has impact M with difficulty H. So none blocks.

| Finding | Impact | Difficulty | Repair |
|---|---|---|---|
| F1 what a release names | M | L | One wording in the scope, K4, K8 and the register. Fix |
| F14 deletion of a branch | M | L | Say in the vision or the scope which deletions need the person. Fix |
| F15 public at once | M | L | Say in the vision what the outside world is, for a public repository. Fix |
| F5 claim on the other tools | M | L | Say it only of Kandev, or show it for each in Prior art. Fix |
| F6 answers to K1, K3 and K5 | M | L | In the scope: in, later or built. Fix |
| F7 a wrong sentence | M | L | Add a risk to `ch1/top-risks/` and the register. Fix |
| F9 list given to SE | M | L | Name the place where SE's team has it, or say that no place shows it. Fix |
| F2 where provisional work lives | L | L | One clause in the PR-FAQ, line 14. Fix |
| F4 whose yes it is | M | M | Say what makes a yes in the chat the person's own. Open point |
| F8 measure of V2 | M | M | Count also the pieces that were never opened; say who counts. Open point |
| F13 one yes for all | M | M | Say what one yes means for unread pieces. Open point |
| F16 what the second agent misses | M | M | Measure it with planted decisions. Open point |
| F17 trial of Kandev | M | M | Set a time for it. Open point |
| F18 the person has not agreed | M | L | The person reads and decides. Open point |
| F3 is SE needed | L | L | One sentence in the scope. Open point |
| F10 traces to V6 | L | L | Correct the marks, or say that V6 gets nothing new. Open point |
| F11 goal 3 against goal 1 | L | L | One sentence in the vision. Open point |
| F12 proof with no link | L | L | Link the page or name the issues. Open point |

## Open points

OP4 keeps its name from the first review. The new points begin at OP19.

| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |
|---|---|---|---|---|---|---|
| OP4 | F18: The person has not agreed the problem, the ruling between the goals, or the measures. From the Handover of the gate preparation | Criticality: medium. All are proposals of an agent | decision | Only the person can agree | The person reads `ch1/as-is/`, `ch1/vision/` and the measures. The person was not asked where this point goes: the place is the reviewer's choice | backlog |
| OP19 | F17: Nobody tried Kandev, and no time is set. From the Handover of the gate preparation | Criticality: medium. The PR-FAQ makes the whole project depend on it | access | It needs a server and a trial | Try it before more is built | chapter 2 |
| OP20 | F16: How many hidden decisions a second agent misses is not known. From the Handover of the gate preparation | Criticality: medium. It is the only guard for V2 | mechanism | It needs a trial with the built tool | Plant decisions and count what it finds | backlog |
| OP21 | F4: Nothing says how a yes in the chat is known to be the person's | Criticality: medium. An agent can enter it | design | It is a design question | Name an act that an agent cannot do, or say the limit in the announcement | backlog |
| OP22 | F13: One yes at a release ends the mark of pieces that nobody read | Criticality: medium. The mark loses its meaning | design | It is a design question | Keep unread pieces marked after the release | backlog |
| OP23 | F8: The measure of V2 looks best when nobody looks, and nobody is named who counts | Criticality: medium. A failure can look like a success | design | It is a design question | Count unopened pieces too, and name who counts | backlog |
| OP24 | F3: It is not said whether a user of se-flow needs SE | Criticality: low. Goal 4 seems to say no | decision | It is the author's scope | One sentence in the scope | backlog |
| OP25 | F10: Nothing new serves V6, but three items carry its mark | Criticality: low. The trace is wrong | decision | It is the author's scope | Correct the marks | backlog |
| OP26 | F11: No ruling for a decision that needs a long text | Criticality: low. Goal 3 can hide what goal 1 must show | decision | The ruling is the person's | One sentence in the vision | backlog |
| OP27 | F12: The count of 22 waiting issues has no link | Criticality: low. A reader cannot check it | access | The reviewer changes only the gate | Name the issues or the page | backlog |

## Verdict

The three repairs that blocked are done. The direction is sound and the texts say openly what is not known. What is left are places that contradict each other. Each fix is a few sentences.

Fix: F1, `ch1/scope-and-non-goals/` line 12, `ch1/top-risks/` K4 and K8, `docs/raid.md` R4 and R8: say in one way which pieces a release names, also the ones that were opened and got no word. Done: scope, K4 and K8, and R4 and R8 of the register all say "each provisional piece, opened or not".
Fix: F14, `ch1/vision/` lines 27 and 28 or `ch1/scope-and-non-goals/` line 14: say which deletions need the person, and whether a branch is one. Done: `ch1/vision/`, the ruling: a deletion that cannot be taken back. The scope says when a branch goes.
Fix: F15, `ch1/vision/` line 27: say how a public repository fits the outside world. Done: `ch1/vision/`, the ruling: a public repository can be read at once, and that is no release.
Fix: F5, `ch1/delta/` lines 7 and 8 and `ch1/prior-art/` line 30: claim a stop only for the tools where Prior art shows it. Done: `ch1/delta/` and `ch1/prior-art/` name Kandev and Copilot, and say that the others are not known.
Fix: F6, `ch1/scope-and-non-goals/`: say for the answers to K1, K3 and K5 whether they are in, later or built. Done: `ch1/scope-and-non-goals/`: K1 is in, K3 and the tests of K5 are built, its line on the page comes later.
Fix: F7, `ch1/top-risks/` and `docs/raid.md`: add the risk that the sentence for a decision is wrong or hides what matters, with a sign and an answer. Done: K9 in `ch1/top-risks/`, R9 in `docs/raid.md`.
Fix: F9, `ch1/gate-prep/` line 22: name the place where SE's team has the list, or say that nothing shows it. Done: `ch1/gate-prep/`: a message from session to session, and nothing on GitHub shows it.
Fix: F2, `ch1/pr-faq-pressure-test/` line 14: say that provisional work may also be on the main branch, with its mark. Done: `ch1/pr-faq-pressure-test/`, the question "What if I never look?".

Verdict: passed with fixes, by the reviewer, an agent
Fix: C1, `ch1/top-risks/` K8 and `docs/raid.md` R8: count the pieces with no answer, or say why opened pieces do not count. Done: K8 and R8 say "opened or not".
Fix: C2, `ch1/top-risks/` K8: say why the sign is 30, or go back to ten. Done: K8 gives the reason, two evenings, and calls it a guess.
