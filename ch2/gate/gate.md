# Gate 2: second review of chapter 2

> **This gate did not run as the process defines it.** Do not take it for done. Written on 28 December 2026 by the author, an agent.
>
> | What the process asks | What was done |
> |---|---|
> | The author runs all rounds on the own work before | no: only a check against the list of Passes when |
> | Round 1 has a fresh reader of its own | no: one reader did all rounds in one session |
> | A fresh reader does rounds 2 to 6 over everything | yes, twice. But the second reader was told that the first one had said "failed", and what to check. Chapter 3 of `SPEC.md` was closed to them |
> | The reviewer rates each finding, and the author gives it a place | the reviewer did both |
> | The review checks that each step ran its finders and checks | nobody checked it |
>
> The verdict in this report is an agent's. The person has given none. What is not done stands in `docs/state.md`.

By the reviewer, an agent. Read: `ch2/`, `docs/raid.md`, `docs/open-assumptions.md`, and chapters 1 and 2 of `SPEC.md`.
Each finding stands in full once, in the table "Open points". The other sections give its number only.
OP1 to OP12 are the points of the first review. New findings begin at OP13. OP19 is left out, for gate 1 has a point of that name.

## Understand

- Kickoff: the chapter shows how a tool is used where agents go on without a yes.
- Stories: S4 is the evening look, S5 a dislike, S6 a release. S7 is an agent that works alone, S8 a second agent that reads its piece.
- Older stories: S1 loses its waiting. S2 and S3 stay.
- Context: eleven things outside the tool, and twelve flows across the border.
- Use cases: UC10 to UC14, one for each new story. A table says what changes in UC1 to UC9.
- Register: nine risks and ten assumptions. A second page lists nine guesses that only the person can confirm.

Not clear from the text alone:

- OP16: when the second reader reads.
- OP21: what counts as a decision, and when a piece stops being provisional.

The text is short. One passage stands twice, see OP21.

## Verify

The points of the first review:

- OP1 closed: S8 and UC14. OP16 is what remains to say.
- OP2 closed: both files list what changes. OP13 and OP18 follow from it.
- OP3 closed: both files and row 4 of `docs/open-assumptions.md` now agree.
- OP4 closed in part: A7 to A10 are new. Row 3 of the open assumptions is still not in the register, see OP14.
- OP5 closed in part: S4, UC10 and UC12 have it. The new number in R8 does not fit S4, see OP20.
- OP6 closed for the receivers and the release. Some cells still differ, see OP22.
- OP7, OP8, OP9 and OP11 closed, each at the place that the preparation names.
- OP10 and OP12 open, as the preparation says. Both have a row.

The list of the step:

- Every step above has its outputs: yes, one file in each of the four folders.
- The stories, context and use cases describe use, not design: yes.
- Each value proposition has a story step: yes. V1 in S4 and S7, V2 in S4 and S8, V3 in S5, V4 in S4, V5 in S3, V6 in S7.
- Each story step is in a use case, in general form: yes for the main steps of S4 to S8. The person's side of one step is missing, see OP13.
- Each use case names its stories, and has a main path, variations and failures: yes for UC10 to UC14, in part for UC1 to UC9, see OP10.
- Each assumption is in the RAID register, and each use case names the assumptions it relies on: in part, see OP14.

## Validate

The question: who uses the tool, for what, and how, now that no yes is needed? The chapter answers it.

- Missing: OP13, OP15, OP16, OP23.
- Wrong: OP20, OP22.
- Assumed and not named: OP14, OP17.
- Out of scope: nothing.

## Goals and traces

| Goal or value | Met by |
|---|---|
| Show how the tool is used now | Met: S4 to S8, and both lists "What changes in the older ...". One side is thin (OP13) |
| Each value has a step | Met: the marks V1 to V6 in S3 to S8 |
| Name everything outside | Met: `ch2/context/context.md`, table "Outside". Its story column has gaps (OP22) |
| One place for each story and use case | Met: the older ones are named and not copied |
| Write use, not design | Met: S4 to S8, UC10 to UC14 |
| V1 the work goes on | Met: S7, UC13 main path |
| V2 each decision is seen in one sentence | Met: S4, S8, UC10, UC14 |
| V3 a dislike is enough | Met: S5, UC11 |
| V4 looking takes little time | Met: S4, UC10. The order is open (OP15) |
| V5 easy to begin | Met: S3 in `SPEC.md`, UC9 |
| V6 an agent knows its next piece | Met: S7 first step, UC13 |
| Chapter 1 asks: a release names each piece and asks once | Met: S6, UC12 |
| Chapter 1 asks: an answer that the person notices | Met: S5, the piece is new again; UC11 |
| Chapter 1 asks: a second look for hidden decisions | Met: S8, UC14 |

## Red team

- OP14: the second reader shares the blind spots of the first agent. Both miss a decision, and the list looks clean. This would kill the project.
- OP13: a deletion waits for a yes that the person never sees. The one stop that is left then fails.
- OP15: the person stops after ten minutes, and the piece that mattered came later in the list.
- OP17: a provisional piece goes into the main branch and is public at once.
- OP20: a warning that comes at nearly every release is soon ignored.

## Steelman

The best case for the opposite: keep the yes, and make it cheap.

- The flow of S1 exists. One sentence and one tap for each design may cure the slow reading.
- Nothing must be taken out later. A3 has probability 3 and impact 4 and would not be needed.
- A second reader could stand before the yes just as well.
- Against it: work stops when the person is away, and V1 is lost.

The chapter does not weigh this. Chapter 4 compares ways and can take it up.

## Rating

| Finding | Impact | Difficulty | Repair |
|---|---|---|---|
| OP10 | L | M | Story and requirement for each of UC1 to UC9 |
| OP12 | M | M | Compare from the documents, in chapter 4 |
| OP13 | M | L | A step in S4, and a variation in UC10 |
| OP14 | M | L | Three rows in `docs/raid.md`, and their numbers in UC11 to UC14 |
| OP15 | M | L | One sentence in S4 and in the main path of UC10 |
| OP16 | M | L | One sentence in UC14, and one in the row of UC6 |
| OP17 | M | L | One sentence under "Words", at "The outside world" |
| OP18 | M | L | A pointer in `SPEC.md`, chapters 1 and 2 |
| OP20 | L | L | Another number in R8 |
| OP21 | L | L | Two entries under "Words", and one copy fewer |
| OP22 | L | L | Correct cells in `ch2/context/context.md` and "Touches" |
| OP23 | L | L | Two failures or variations in UC11 and UC12 |
| OP24 | M | L | The person reads the page |

Nothing blocks: no impact is H, and no impact M has difficulty H.

## Open points

| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |
|---|---|---|---|---|---|---|
| OP10 | UC1 to UC9 name no story and no variations | Criticality: low. The text now says that their failures stand in the requirements. This review may not open them, so that is not checked. | design | The other chapter is closed to this review | Add the story and the requirement to each row | chapter 3 |
| OP12 | gate-1 OP19: nobody tried Kandev | Criticality: medium. Another way may do the same work already. It needs a server, and its agents cost money. | access | This review runs no other tool | Compare it with the other ways, from its documents first | chapter 4 |
| OP13 | No use case shows the person what waits for them | Criticality: medium. In S7 and UC13 a decision for the outside world waits for the person. UC5 showed what waits, but UC10 and UC11 replace it and do not. UC12 covers only the release, not a public page or a deletion. | design | A reviewer changes nothing | Say in S4 and UC10 that what waits stands first, and that the person says yes or no there | chapter 3 |
| OP14 | Three assumptions are not in the register | Criticality: medium. First, row 3 of `docs/open-assumptions.md`: a public branch is not the outside world (UC13). Second, the tool can tell the person's own act from an agent's (UC11, UC12). Third, a second agent finds what the first left out (UC14). A5 is only about the first agent. | mechanism | A reviewer changes nothing | Add A11 to A13 with a tripwire each, and name them in these use cases | chapter 3 |
| OP15 | The usual order of the pieces is not said | Criticality: medium. The person stops when they are tired, so the order decides what they see. UC5 had "most valuable first". S4 and UC10 give an order only after two weeks. The fallback of R1 puts new decisions on top, with what is built on them. No use case has that. | decision | It is the author's choice | Take the fallback of R1 into S4 and UC10 | chapter 3 |
| OP16 | When the second reader reads, and who starts it, is not said | Criticality: medium. UC4 and UC13 put a piece on the provisional branch at once. UC14 can send it back later. Does it then leave the branch, and does the person see it before? The new row of UC6 gives nobody the task to start the reader. | design | A reviewer changes nothing | Say in UC14 when it happens and where a returned piece stands. Say in UC6 who starts it | chapter 3 |
| OP17 | The main branch may itself reach the outside world | Criticality: medium. A project may take a provisional piece into the main branch. Where a public page is made from that branch, the piece is public without a yes. "Words" says that a public page needs one. | decision | It is the author's choice | Say that in such a project the piece waits for the person, or stays on the provisional branch | chapter 3 |
| OP18 | `SPEC.md` still tells the old way, without a pointer | Criticality: medium. S1, UC5 and UC6 stand there unchanged. Only `ch2/` says what changed. Who reads the specification alone follows the old rule. | design | A reviewer changes nothing | Put a pointer to `ch2/` there, or change the text when chapter 3 writes the requirements | chapter 3 |
| OP20 | The number in R8 does not fit S4 | Criticality: low. R8 warns at more than 30 pieces, for weeks of silence. With 19 new pieces in an evening, as in S4, that is two days. The preparation names this number and the two weeks as open guesses. | decision | Nobody has measured it | Warn at the age or the number of unopened pieces, and measure both first | chapter 3 |
| OP21 | Two words are not explained, and one text stands twice | Criticality: low. "Decision" has no meaning given, so A5 and UC14 cannot be checked. "Provisional" ends when the person says something, so a dislike would end it. The passage on the provisional branch stands in both the stories and the use cases. | design | A reviewer changes nothing | Explain both words under "Words", and keep the passage only there | chapter 3 |
| OP22 | The context and "Touches" still differ from the stories | Criticality: low. The person talks to the dispatcher in S2 and answers in S7, but their row names neither. The runner works in S3, but the row of the API does not name it. UC11 changes a piece and does not touch the repository. The list of provisional pieces flows to the receivers, but UC12 shows it only to the person. | design | A reviewer changes nothing | Correct these cells, and decide whether the receivers see the list | chapter 3 |
| OP23 | UC11 and UC12 leave two ends open | Criticality: low. UC11 does not say what happens when no answer comes, or when the words are not clear. That is the tripwire of A9. UC12 does not say where a piece goes that was taken out. | design | A reviewer changes nothing | Add both to the failures and the variations | chapter 3 |
| OP24 | The nine guesses of `docs/open-assumptions.md`, named as open in the gate preparation | Criticality: medium. The person has not read them. When row 1 is wrong, chapter 1 begins again. | decision | Only the person knows | The author shows the page with this gate, and chapter 3 checks what came back | chapter 3 |

## Verdict

Verdict: passed with fixes, by the reviewer, an agent

Fix: OP13, in S4 of `ch2/user-stories/user-stories.md` and in UC10 of `ch2/use-cases/use-cases.md`: what waits stands first, and the person answers it there. Done: S4 and UC10: what waits stands first and is answered there.
Fix: OP14, in `docs/raid.md`: add the three assumptions, and name them in UC11 to UC14. Done: A11, A12 and A13 in `docs/raid.md`, named in UC11 to UC14.
Fix: OP15, in S4 and UC10: say the usual order of the pieces. Done: S4 and UC10: the newest on top.
Fix: OP16, in UC14 and the row of UC6: say when the second reader reads, who starts it, and where a returned piece stands. Done: S8, UC14 and the row of UC6.
Fix: OP17, in "Words" of `ch2/user-stories/user-stories.md`: say what holds where the main branch makes a public page. Done: "Words", the outside world, and row 4 of `docs/open-assumptions.md`.
