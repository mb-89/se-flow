# Gate 2: review of chapter 2

By the reviewer, an agent. First review. Read: `ch2/`, `docs/raid.md`, `docs/open-assumptions.md`, and chapters 1 and 2 of `SPEC.md`.
Each finding stands in full once, under its number OP1 to OP11. OP12 is an open point of gate 1. The other sections give the number only.

## Understand

- Kickoff: the chapter shows the use of a tool where agents go on without a yes. The person looks later and objects where needed.
- Stories: S4 is the evening look, S5 a dislike, S6 a release, S7 an agent that works alone. S1 to S3 are older.
- Context: ten things outside the tool, and what crosses the border.
- Use cases: UC10 to UC13, one for each new story. UC1 to UC9 are older.
- Register: nine risks and six assumptions. A second page lists eight guesses that only the person can confirm.

Not clear from the text alone:

- OP3: where provisional work lives.
- OP8: words that nobody explains.

The text is short. It says little twice.

## Verify

- Every step above has its outputs: yes. All four folders hold their file.
- The stories, context and use cases describe use, not design: yes, nearly. The jobs "gate, merge, runner, sweep" in the context are inside names.
- Each value proposition has a story step: yes for V1 to V4 and V6. V5 only in part, see OP9.
- Each story step is in a use case, in general form: no, see OP7. The preparation compares whole stories, not steps.
- Each use case names its stories, and has a main path, variations and failures: yes for UC10 to UC13, no for UC1 to UC9, see OP10.
- Each assumption is in the RAID register, and each use case names the assumptions it relies on: no, see OP4.

Points of the last review: gate-1 OP19 is open, and it has a row below.

## Validate

The question is: who uses the tool, for what, and how, now that no yes is needed?

- Wrong: OP2, OP3.
- Missing: OP1, OP5, OP6, OP11.
- Not named: OP4.
- Out of scope: nothing.

## Goals and traces

| Goal or value | Met by |
|---|---|
| Show how the tool is used now | Not met. S4 to S7 show it, but S1, UC5 and UC6 still show the old way (OP2) |
| Each value has a step | Met, V5 in part (OP9) |
| Name everything outside | In part: `ch2/context/context.md`, table "Outside" (OP6) |
| One place for each story and use case | Met: S1 to S3 and UC1 to UC9 are not copied |
| Write use, not design | Met: S4 to S7 |
| V1 the work goes on | S4 last steps, S7, UC13. UC6 speaks against it (OP2) |
| V2 each decision is seen in one sentence | S4, UC10. Only for decisions that were listed (OP1) |
| V3 a dislike is enough | S5, UC11 |
| V4 looking takes little time | S4, UC10 |
| V5 easy to begin | S3, in part (OP9) |
| V6 an agent knows its next piece | S7, UC13 |
| Chapter 1 asks: a release names each piece and asks once | S6, UC12 |
| Chapter 1 asks: an answer that the person notices | S5 last steps, UC11 |
| Chapter 1 asks: a second look for hidden decisions | Not met (OP1) |

## Red team

- OP1: an agent leaves a decision out. The person sees a clean list and trusts it. This would kill the project, for the list is all they have.
- OP5: the person does not look for two weeks. Then one yes at the release covers what they never opened.
- OP3: a piece that already stands in the main branch is hard to take out. S6 promises that it is easy.
- OP11: an agent enters a dislike or a release yes in the name of the person.

## Steelman

The best case for the opposite: keep the yes, and make it cheap.

- The flow of S1 exists. One list of what waits, with one sentence each and one tap, may cure the slow reading.
- Then nothing must be taken out later, so A3 is not needed. Its probability of being wrong is 3 of 5.
- A forgotten decision is found before others build on it.
- What speaks against it: work stops when the person is away. S1 lives with that, at two looks a day.

The chapter does not weigh this. Chapter 4 compares ways and can take it up.

## Rating

| Finding | Impact | Difficulty | Repair |
|---|---|---|---|
| OP1 | H | M | A story step and a use case for the second reader, in `ch2/user-stories/` and `ch2/use-cases/` |
| OP2 | H | L | A list "what changes in the old ones" for S1, S2, UC4, UC5 and UC6, in both files |
| OP3 | H | L | One sentence that says where provisional work lives, used in S7, UC10, UC12 and UC13 |
| OP4 | M | L | Rows in `docs/raid.md`, and their numbers in the use cases |
| OP5 | M | M | A variation "not looked at for weeks" in UC10 and UC12, and a new tripwire for R8 |
| OP6 | M | L | Complete the tables of `ch2/context/context.md` |
| OP7 | L | L | Add the missing steps to UC10 and UC13 |
| OP8 | L | L | Explain the words once, at the head of `ch2/user-stories/user-stories.md` |
| OP9 | L | L | Correct the sentence on V5 in `ch2/user-stories/user-stories.md` |
| OP10 | L | M | Name the story and the failures for UC1 to UC9, or link the requirement of each |
| OP11 | M | L | A failure in UC11 and UC12 |

OP1, OP2 and OP3 block.

## Open points

| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |
|---|---|---|---|---|---|---|
| OP1 | The second look for hidden decisions is in no story and no use case | Criticality: high. Chapter 1 asks for it, and it is the fallback of R7 and R9. A5 has probability 4 and impact 5. The preparation says that the person never meets it. But an agent does, and S7 is a story of an agent. The context names a "second reader" that no story uses. Chapter 3 would forget it. | design | A reviewer changes nothing | Add the second reader: what it reads, what it does with a hidden decision, what the person then sees | chapter 3 |
| OP2 | The old stories and use cases still ask for a yes | Criticality: high. `ch2/user-stories/` says that only the five designs of S1 change. But in S1 something waits at each look. UC5 merges a blessed output. UC6 tells the integrator to "keep something waiting for the person". Chapter 3 would get two rules against each other. | design | A reviewer changes nothing | Say for each old story and use case: stays, changes to what, or goes | chapter 3 |
| OP3 | Three places say different things on where provisional work lives | Criticality: high. S7 ends in "the main branch". UC13 joins "the provisional branch". `docs/open-assumptions.md` row 4 puts provisional pieces into the main branch. What the evening list reads and what a release takes out depend on this. | decision | It is the author's choice, and the person may change it | Choose one, and use the same words in S4, S7, UC10, UC12, UC13 and row 4 | chapter 3 |
| OP4 | The work relies on assumptions that the register does not have | Criticality: medium. Rows 3, 4, 5 and 8 of `docs/open-assumptions.md` carry UC10, UC12 and UC13, and are not in `docs/raid.md`. S5 also assumes that an agent runs and finds the words by the next evening. UC11 names only A3. | mechanism | A reviewer changes nothing | Add them as assumptions, and name them in UC10 to UC13 | chapter 3 |
| OP5 | No use case covers a person who does not look for a long time | Criticality: medium. R2 has probability 4. S4 only says that the rest waits. S6 then takes one yes for pieces that were never opened. R8 warns at more than ten pieces, but S4 has 19 new ones in one evening. | design | How long is too long is a choice of the author | Say what the tool does after some days without a look. Show unopened pieces first at a release. Give R8 a number that fits S4 | chapter 3 |
| OP6 | The context is not complete, and differs from the use cases | Criticality: medium. The people who get a release (S6) are missing, and so is the release that flows out. UC10 touches GitHub Pages, UC12 GitHub Actions, UC13 the API of Claude and the settings file. The rows of these name no such story. | design | A reviewer changes nothing | Add the receivers and the release, and correct the column "Story" | chapter 3 |
| OP7 | Some story steps are in no use case | Criticality: low. UC10 lacks how many pieces are new, and that opened ones go out of sight. UC13 lacks the tests and the end of the branch. | design | A reviewer changes nothing | Add them to the main paths | chapter 3 |
| OP8 | Words without an explanation | Criticality: low. "Piece" (the old text says "card"), "theme", "provisional" and "the outside world" are not explained where the stories use them. UC11 has a piece without an issue, but the context says that each piece is an issue. | design | A reviewer changes nothing | A short list of words, and one sentence on pieces without an issue | chapter 3 |
| OP9 | V5 is claimed with more than S3 says | Criticality: low. The stories say "begins with one command". S3 says `setup`, and then "its steps for GitHub and Claude". | design | A reviewer changes nothing | Write what S3 says | chapter 3 |
| OP10 | UC1 to UC9 name no story, no variations and no failures | Criticality: low. The text points to all of chapter 3 of `SPEC.md`, not to a place. This review may not open it, so the claim is not checked. | design | The other chapter is closed to this review | Add the story and the requirement to each row | chapter 3 |
| OP11 | No use case covers an answer that the person did not give | Criticality: medium. R3 has impact 5, and its fallback is that the tool shows who entered each answer. UC11 and UC12 take a dislike and a yes, and say nothing on this. | design | A reviewer changes nothing | Add the failure to UC11 and UC12, with what the person sees | chapter 3 |
| OP12 | gate-1 OP19: nobody tried Kandev | Criticality: medium. Another way may do the same work already. It needs a server, and its agents cost money. The preparation gives no criticality: medium is a guess. | access | This review runs no other tool | Compare it with the other ways, from its documents first | chapter 4 |

OP1, OP2 and OP3 are repaired in chapter 2, before the new gate. Their "chapter 3" says only where the harm shows when they stay.

## Verdict

Verdict: failed, by the reviewer, an agent

The new stories are clear and short, and the repairs are small. These block:

- OP1
- OP2
- OP3

Two rows of "Goals and traces" are not met, for the same reasons.
