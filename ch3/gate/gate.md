# Gate 3: the review

> **This gate did not run as the process defines it.** Do not take it for done. Written on 28 December 2026 by the author, an agent.
>
> | What the process asks | What was done |
> |---|---|
> | The author runs all rounds on the own work before | no: only paths, values and cells were compared with the requirements |
> | Round 1 has a fresh reader of its own | no: one reader did all rounds in one session |
> | A fresh reader does rounds 2 to 6 over everything | yes, once |
> | The reviewer rates each finding, and the author gives it a place | the reviewer did both |
> | The review checks that each step ran its finders and checks | nobody checked it |
>
> The verdict in this report is an agent's. The person has given none. What is not done stands in `docs/state.md`.

PROVISIONAL: an agent wrote this on 28 December 2026. The person has not read it. The reviewer had not seen the work before.

## Understand

- Kickoff: chapter 3 turns the five new use cases, the values and the risks into requirements that can be checked. It also answers gate 2.
- Functional requirements: 49 sentences, F1 to F49, each with its source, one example and what the code does today. A table changes older requirements.
- Quality requirements: 11 numbers. Tests hold some, and Q8 to Q11 are guesses.
- Matrix: which use case or quality counts in which phase of the life of the tool.
- Assumptions: A1 to A14, each with what happens if it is wrong.
- Gate preparation: three tables that lead from paths, values and cells to requirements.

Not clear from the text alone:

- "Built" has four other forms: "in part", "on a branch", "behind the setting", "not checked yet". No line explains them.
- "Provisional" is narrower here than in chapter 2. The page says so, but both texts stand (gate-2 OP21).
- The numbers F1 to F49 do not follow the order of the page. A reader must search.

The work can be understood.

## Verify

- Every step above has its outputs: yes. All five folders hold their page.
- Each use case's main path, variations and failures have requirements: yes for UC10 to UC14, with two weak places, N7 and N8.
- Each value proposition and goal is delivered by named requirements: yes. V1 to V6 each have at least one that does the work, not only mentions it.
- Each requirement follows the template, with its record fields: yes. All 49 have "shall", From, Check and a state. Eight states are not right, see N1 to N6.
- Each marked matrix cell has a requirement, and each requirement's cell is marked: all but one. UC10 in upkeep has only F48, which does not do it (N3).
- Each assumption is in the RAID register: yes, A1 to A14, each with a tripwire. The one of N7 is missing, for nobody named it.
- Points of gate 2: OP10, OP13 to OP18 and OP23 are answered in the text. OP20, OP21, OP22 and OP24 are open. OP19 is not mentioned (N10).

### The claims "Built"

I read the code and the tests for 17 claims, and ran the function that makes the list. I ran no test suite.

| Requirement | Says | Found |
|---|---|---|
| F1 | built | not whole: N1 |
| F2, F3, F39, F40, F41 | built | right: `src/page/pieces.js`, and the two page tests "R5.ah" |
| F8 | built | right for a call that fails. A call whose reply is lost: N9 |
| F9 | not built, no round reads them | wrong: N5 |
| F16 | built | right: `gaps` in `src/provisional.js` |
| F19 | built on a branch | not whole: N4 |
| F20 | built on a branch | not whole: N4 |
| F21 | built | not whole: N6 |
| F22 | built | right: `src/settings.js` and the test "R9.c" |
| F24 | built | its check is right: the test "R9.d". The steps go on to ask for a sign-in to Claude |
| F28 | in part, the name of the issue stands there | wrong for its own example: N1 |
| F46 | built | not whole: N2 |
| F48 | built | not whole: N3 |

Findings from this:

- N1: The list loses pieces, and nothing says so. It ends at the first commit that has none of the words it knows. The commit "Take in main" is one of them, and
  the tool itself makes it. I gave the function A3, "Take in main", A2: it shows A3 alone. A line "Provisional list starts" prevents it, but no
  requirement asks for that line. The example of F28, "Provisional A1 #1:", gives no row at all. So F1 is built in part, and F28 says the wrong thing.
- N2: F46 names a commit, an issue and a page. The code looks at the title and the text of an issue and at comments (`src/node/door.js`, `src/node/act.js`).
  Nothing looks at a commit or its message. `door.js` says itself that these are taken as they are.
- N3: F48 says "each thing". `src/node/platform.js` has no row for A4, the commits of a branch. A6 has a row that is only tried by hand, so `platform` never ends with an error for it.
  The preparation still names F48 for the upkeep of UC10 "for A4".
- N4: The two branches do something near to F19 and F20, but not what these say. `provisional/branches-56` deletes nothing until somebody calls
  `branches --delete`. No round does it. `provisional/tests-57` chooses tests in the test runner of se-flow. The hand-in names none, and other projects get nothing.
- N5: F9 says that no round reads a dislike. `unanswered` in `src/said.js` takes it as an open comment while the issue waits for the person. The round then starts a session, which answers.
  That answer changes nothing in the work, and a piece whose issue does not wait is not read. So it is built in part.
- N6: F21 says that the system reads issues by REST. The tab Statistics reads them by GraphQL first (`src/page/statistics.js`).

## Validate

The chapter answers its question: what must the system do now that nobody says yes in the middle? It stays in scope.

- N7: What was "opened" stands only in one browser (`piecesSeen` in `src/page/cockpit.js`). F12 needs it for a release, and F26 needs it on each device.
  UC10 on the computer shows as new what was read on the phone. No requirement and no assumption says where this is kept.
- N8: F20 lets a branch go when its work is in the main branch. S7 in chapter 2 says: when it is on the provisional branch. F27 lets a piece wait for weeks, so
  the two give a very different number of branches.
- N9: Q7 says that no answer is sent twice, and that a dislike has no test yet. It is more than a missing test. When the reply of GitHub is lost, the page says "Not sent" and asks
  to tap Send again. A second tap makes a second comment, or a second issue where the piece had none.
- N10: The kickoff promises an answer to OP18 to OP24 of gate 2. Neither the requirements nor the preparation says a word on OP19 of gate 2.

Assumptions that the work makes and does not name: the one of N7, and that each commit on the provisional branch has the right form (N1).

## Goals and traces

| Goal or value | Met by |
|---|---|
| UC10 to UC14 have their requirements | met: `ch3/functional-requirements/`, the five sections |
| V1 to V6 and K1 to K9 have a check | met but for K5: F48 leaves A4 and A6 out (N3) |
| OP10 and OP18 to OP24 are answered | met but for OP19 (N10) |
| Each change of an old requirement is named | met in part: N11 |
| The qualities have a number | met: Q1 to Q11, four of them guesses that say so |
| What we take as true is in the register | met but for N7 |
| Goes on alone (V1) | met: F15, F31, F35, F45 |
| Each decision seen (V2) | met: F2, F12, F18, F27. The code of today breaks it by N1 |
| A dislike is enough (V3) | met: F7, F9, F10 |
| Little time (V4) | met: F1, F39, F40, Q6 |
| Easy to begin (V5) | met: F24 |
| Next piece known (V6) | met: F15, F19 |

- N11: The table of old requirements begins with a row for "R1 to R9, in general". That is the silent change that the kickoff forbids. At least four are not named.
  R2.b starts no design of an agent's own issue before the person knows of it. R3.b gives a step of the first four chapters to nobody without the
  person. R4.d takes a question to the person as a good hand-in. R5.ah always puts the newest on top, against F26.
  F15, F16, F23 and F31 go against the first three. A builder cannot tell which text holds.

## Red team

- N12: F29, F32 and F34 rest on A12, and the author says that today nothing tells the person from an agent. If chapter 4 finds no way, an agent can release in the name of the person.
  That would kill the trust in the tool. The chapter names it openly.
- N13: The second reader is the only guard for hidden decisions. A13 and A14 are both guesses, and Q11 allows 100,000 tokens for each piece. A reader that finds little or costs too much leaves V2 with nothing.
- N14: 23 of the 49 requirements are not built, and no order stands among them. An iteration that builds the easy ones first may never get to F12, F18 and F34.

What would kill the project: a release with a decision that nobody saw, and a list that looked complete.

## Steelman

The best case for the opposite: keep one yes for each piece, and make it quicker. Then no second reader is needed, for the person reads. No release has to
collect what was never seen. A12 matters less, because a false yes shows on one piece and not on a whole version. Twenty taps in an evening
are about as many as "Next" needs. And 23 requirements need not be built.

It does not win. The problem of chapter 1 is that work stops while the person is away, and a quicker yes does not change that. But the case shows how much
hangs on F12, F18 and F34.

## Rating

| Finding | Impact | Difficulty | Repair |
|---|---|---|---|
| N1 | M | L | F1 and F28: "in part", with the cause. Add to F1 that a commit without a known word hides no piece |
| N2 | M | L | F46: "in part: issues and comments; no commit and no page" |
| N3 | M | L | F48: "in part", with A4 and A6. The matrix table of the preparation says the same |
| N4 | M | L | F19 and F20: "in part, on a branch", with what is missing |
| N5 | L | L | F9: "in part", with what the round does today |
| N6 | L | L | F21: name GraphQL for the numbers, or take reading out |
| N7 | M | M | a requirement for where "opened" is kept, and an assumption. Chapter 4 picks the place |
| N8 | M | L | F20: name one branch, and say that it replaces the sentence of S7, or follows it |
| N9 | M | L | Q7: say that a dislike can be sent twice today |
| N10 | L | L | "What gate 2 sent here": one line on OP19 |
| N11 | M | L | the table of old requirements: a row each for R2.b, R3.b, R4.d and R5.ah; the general row goes |
| N12 | M | M | chapter 4 tries A12 first, before it designs F29, F32 and F34 |
| N13 | M | M | ten pieces with a planted decision, before the reader is built for each piece |
| N14 | L | L | an order for what is not built, in the plan of the work |

Nothing blocks. No finding has impact H, and no finding with impact M has difficulty H.

## Open points

| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |
|---|---|---|---|---|---|---|
| OP1 | Where "opened" is kept (N7) | Criticality: medium. A release cannot name the unopened pieces first | design | the reviewer changes nothing | a place that the page and the release both read | chapter 4 |
| OP2 | Person or agent (N12, A12; handover of the gate preparation) | Criticality: medium. An agent could say yes to a release | mechanism | needs a trial with GitHub | an account or a key of its own for agents | chapter 4 |
| OP3 | The second reader is not measured (N13, A13, A14) | Criticality: medium. V2 hangs on it | mechanism | needs a trial | ten pieces with planted decisions | chapter 4 |
| OP4 | The order of what is not built (N14) | Criticality: low. The easy ones may come first | decision | the plan of the work comes later | F12, F18 and F34 early | chapter 4 |
| OP5 | A dislike can be sent twice (N9) | Criticality: medium. Two comments or two issues for one word | mechanism | the reviewer changes no code | the outbox of the answers sends dislikes too | backlog |
| OP6 | The list ends too early (N1) | Criticality: medium. Pieces are missing, and nothing says so | mechanism | the reviewer changes no code | "Take in main" counts as a known word; an unknown commit is named | backlog |
| OP7 | gate-2 OP20: the number of pieces in the register is a guess | Criticality: low. With it: Q8 to Q11, 14 days and 24 hours | access | only use gives the numbers | measure with the first release | backlog |
| OP8 | gate-2 OP21: a passage stands twice in chapter 2, and "Provisional" has two meanings | Criticality: low. A reader may take the wrong one | decision | chapter 2 is not under review | the meaning of chapter 3 goes into chapter 2 | backlog |
| OP9 | gate-2 OP22: some cells of the context are old | Criticality: low. They say that receivers see the list | decision | chapter 2 is not under review | correct them with the next change | backlog |
| OP10 | gate-2 OP24: nobody has read `docs/open-assumptions.md` | Criticality: medium. Nine guesses carry the chapter | access | only one person can know them | work goes on, and the page goes along to the next gate | chapter 4 |
| OP11 | gate-1 OP19: the trial of Kandev | Criticality: low. It may do part of the work | access | belongs to chapter 4 | try it there | chapter 4 |

## Verdict

Verdict: passed with fixes, by the reviewer, an agent

Fix: N1, in `ch3/functional-requirements/`, F1 and F28. Done: F1 and F28 say "in part" and why.
Fix: N2, in `ch3/functional-requirements/`, F46. Done: F46 says "in part".
Fix: N3, in `ch3/functional-requirements/`, F48, and in `ch3/gate-prep/`, the row "Look through" of the matrix table. Done: F48 and the row in the preparation say that A4 is not tried.
Fix: N4, in `ch3/functional-requirements/`, F19 and F20. Done: F19 and F20 say "in part" and what is missing.
Fix: N5, in `ch3/functional-requirements/`, F9. Done: F9 says what the round reads today.
Fix: N6, in `ch3/functional-requirements/`, F21. Done: F21 names GraphQL for the numbers.
Fix: N7, in `ch3/functional-requirements/`, "Look through": a requirement that "opened" holds on each device and for a release; the assumption into `docs/raid.md`. Done: F50, and A15 in `docs/raid.md`.
Fix: N8, in `ch3/functional-requirements/`, F20. Done: F20 names both branches, as S7 does.
Fix: N9, in `ch3/quality-requirements/`, Q7. Done: Q7 says it.
Fix: N10, in `ch3/functional-requirements/`, "What gate 2 sent here". Done: "What gate 2 sent here", OP19.
Fix: N11, in `ch3/functional-requirements/`, "Old requirements that change". Done: four rows with their letters; the general row went.
