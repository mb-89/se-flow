# Functional requirements: what is new

PROVISIONAL: an agent wrote this on 28 December 2026. The person has not read it.

The requirements of the first iteration, R1 to R9, stand in `SPEC.md`, chapter 3, each with its tests. They are not copied. This page has what
the second iteration adds, and which old ones it changes.

"Built" says what the code does today, on 28 December 2026. It is no yes.

## Words

- Decision: a choice between two ways or more where the person could have wanted the other one. How a function is named inside the code is none. When in
  doubt it is one.
- Provisional: agents did it, and the person has not said yes. A dislike does not end it: the changed piece is provisional again.
  This is narrower than the word in chapter 2, and it holds.

## Look through (UC10)

- F1: The system shall show each piece of the provisional branch as one row with one sentence.
  From: UC10, V2, V4. Check: a branch with the commit "Provisional A1 #1: the list has a filter" gives one row, "The list has a filter". In part: a commit "Take in main", which the tool itself makes, ends the list today, and
  the pieces below it are missing.
- F2: The system shall show for each decision of a piece what was chosen, the other option and the reason.
  From: UC10, V2. Check: a commit with "the word is count; instead of tally; why: shorter" shows these three texts. Built (R5.ah).
- F3: When the person closes a piece that they opened, the system shall take it out of the list of new pieces.
  From: UC10, V4. Check: 3 new pieces, one opened and closed, gives "2 new" and "Looked at (1)". Built (R5.ah).
- F4: When a later commit changes a piece, the system shall show it as new again.
  From: UC10, V2. Check: a second commit "Provisional A1 #1" brings a looked-at piece back to the top. Built (R5.ah).
- F5: If the branch cannot be read, then the system shall show the last list and the time it is from.
  From: UC10, A4. Check: GitHub answers 500 for the branch: the list of before stands with "from 14:05". Not built.
- F6: The system shall name on a piece the pieces that are built on it.
  From: UC10, V2, K1. Check: A2 changes a line of A1: the row of A1 says "A2 stands on it". Not built.
- F25: The system shall show what waits for an answer of the person above the list of new pieces.
  From: UC10, V1. Check: one piece for the outside world and 19 new ones: the one stands first. Not built: today the new pieces stand above what waits.
- F26: If the oldest unopened piece is older than 14 days, then the system shall show the oldest first and say how many are unopened.
  From: UC10, V2, K2. Check: pieces of 1, 8 and 15 days, none opened: the one of 15 days is on top, with "3 not opened". Not built.
- F27: While a piece in the main branch is provisional, the system shall show it in the list with its mark.
  From: UC10, V2, A8. Check: A1 is merged into main with no yes: the list still has it, with "provisional". Not built: the list reads the provisional branch.
- F28: If a piece has no sentence, then the system shall show its name and "no sentence".
  From: UC10, V4. Check: the commit "Provisional A1 #1:" with no text gives the row "A1, no sentence". In part: a commit with no text after the colon gives no row at all today. One with a longer text
  and no sentence shows the name of its issue.
- F50: The system shall keep which pieces the person opened in one place that each of their devices and the release read.
  From: UC10, UC12, V2, A15. Check: a piece opened on the phone stands under "Looked at" on the computer, and the release counts it as opened. Not built: each
  browser keeps its own list.
- F39: The system shall fold the pieces into the themes that the branch names, the newest theme on top.
  From: UC10, V4. Check: 30 pieces of "Safety", 29 of "Speed" and one of none give three rows. Built (R5.ah).
- F49: While no unopened piece is older than 14 days, the system shall show the newest piece first.
  From: UC10, V2, V4. Check: pieces of 1 and 2 days: the one of 1 day is on top. Built (R5.ah).
- F40: When the person taps "Next", the system shall close the piece and open the next new one.
  From: UC10, V4. Check: "Next" in #60 opens #59, and #60 stands under "Looked at". Built (R5.ah).

## Dislike (UC11)

- F7: When the person sends a dislike, the system shall write it on the issue of the piece as their own comment, with the decision and the commit.
  From: UC11, V3. Check: "Too loud" on the decision "a sound" gives one comment with both texts, and no label moves. Built (R5.ah).
- F8: If the comment cannot be sent, then the system shall keep the words and say that they were not sent.
  From: UC11. Check: with no network the text field still holds "Too loud". Built (R5.ah).
- F9: When a dislike stands on an issue, the system shall give it to the next round as work, before new work.
  From: UC11, V3. Check: a dislike on #6 and two ready issues: the round names #6 first. In part: a round reads the dislike while the issue waits for an answer, and not when it is worked on or closed.
- F10: When an agent has answered a dislike, the system shall show the piece as new again, with the answer.
  From: UC11, V3. Check: an answer on #6 with no new commit brings the piece to the top. Not built.
- F11: The system shall name to the agent which pieces stand on the one that is disliked.
  From: UC11, K1. Check: a dislike of A1, on which A2 stands, gives the agent both. Not built.
- F29: The system shall show for each word on a piece whether the person or an agent wrote it.
  From: UC11, K3, A12. Check: a comment of an agent stands under "An agent", one of the person under "You". In part: an agent that writes with the account of
  the person can write what the page writes, and then stands under "You".
- F30: When a dislike has no answer after 24 hours, the system shall say so on the piece.
  From: UC11, A9. Check: a dislike of yesterday 18:00 shows "no answer yet" today at 18:01. Not built.
- F31: If the words of the person can be read in two ways, then the system shall have the agent take one and write it down as a decision.
  From: UC11, V1. Check: "too big" on a table: the answer names "fewer rows; instead of smaller letters", and nothing waits. Not built.
- F32: When the person takes back a word that is not theirs, the system shall give it to no agent.
  From: UC11, K3. Check: the word is taken back before the next round: the round does not name it. Not built.
- F41: If a disliked piece has no issue, then the system shall make one with the first word of the person.
  From: UC11, V3. Check: a dislike of a repair without a number gives one new issue with the word in it. Built (R5.ah).

## Release (UC12)

- F12: When a release is asked for, the system shall name each provisional piece in it, the unopened ones first.
  From: UC12, V2, K4. Check: 3 provisional pieces of 5, one opened: the release names 3, and the opened one is the last. Not built.
- F13: The system shall ask the person once for all pieces of a release.
  From: UC12, V1, K8. Check: 12 provisional pieces give one question. Not built.
- F14: When the person takes a piece out of a release, the system shall name what goes with it.
  From: UC12, A3. Check: A1 goes out and A2 stands on it: the answer names A2. Built for the shared branch (R5.z), not for a release.
- F33: When a piece is taken out of a release, the system shall leave it on the provisional branch and name it again at the next release.
  From: UC12, V2, K4. Check: A1 is taken out: the list has it with "taken out of 0.6", and the next release names it. Not built.
- F34: If a yes to a release does not come from an act of the person, then the system shall stop the release.
  From: UC12, K3, A12. Check: an agent calls the release with "yes" in its own words: it is refused, with the cause. Not built.
- F35: If the person does not answer, then the system shall release nothing.
  From: UC12, V1. Check: the question is a week old: no release is there, and the work goes on. Not checked yet.
- F42: If no piece of a release is provisional, then the system shall ask nothing about pieces.
  From: UC12, V1. Check: a release where each piece has a yes shows an empty list and no question on it. Not built.
- F43: When the person takes out all pieces, the system shall release nothing and say so.
  From: UC12. Check: 3 of 3 pieces go out: no tag is made. Not built.

## Alone (UC13)

- F15: While the project works provisionally, the system shall give an agent its next piece with no yes of the person.
  From: UC13, V1, V6. Check: 3 designs wait and nobody answers: the next round starts a build. Built behind the setting `provisional` (R5.y).
- F16: When an agent hands in, the system shall refuse a piece whose open points have no decision.
  From: UC13, V2. Check: OP1 with no row that begins with "OP1:" is refused with its name. Built (R5.y).
- F17: If a decision goes to the outside world, then the system shall hold the piece for the person.
  From: UC13, K3. Check: a piece that publishes a page waits, and one that changes a text does not. Not built.
- F19: When an agent hands in, the system shall name the tests that its change touches.
  From: UC13, V6. Check: a change of `src/ref.js` names `test/ref.test.js` or the tests that load it, and not all. In part, on a branch (#57): the hand-in itself names no tests.
- F20: When all work of a branch of one piece is on the provisional branch or in the main branch, the system shall delete that branch.
  From: UC13, V6. Check: `work/A1` is joined to the provisional branch: the next round has it gone, and `work/A2` is there. In part, on a branch (#56): it goes on a command only, and when the main branch has the work.
- F44: When an agent hands in, the system shall join the piece to the provisional branch as one commit that lists its decisions.
  From: UC13, V1, V2. Check: a hand-in of A1 gives one commit "Provisional A1 #1" with a line for each decision. Built behind the setting (R5.z).
- F45: If the work does not fit to the provisional branch, then the system shall give it back to an agent, and not to the person.
  From: UC13, V1. Check: A1 and A2 change one line in two ways: the second goes to an agent with both. In part: today the conflict with the main branch
  does so, after the yes (R5.o).
- F46: The system shall write no token and no secret into a commit, an issue or a page.
  From: UC13, K3. Check: a hand-in with a text such as "ghp_..." is refused, and the refusal does not repeat it. In part: issues and comments are read for it (R4.a). Commits and pages are not.

## Second reader (UC14)

- F18: The system shall have each piece read by a second agent for decisions that its text does not name.
  From: UC14, V2, K7, K9. Check: a planted decision with no row comes back as a find. In part: `design_look` reads designs only.
- F47: When a piece is handed in, the system shall start its second reader before the page shows the piece as new.
  From: UC14, V2. Check: a hand-in with no reading yet stands in the list as "being read". Not built.
- F36: When the second reader finds a decision that is not named, the system shall add it to the piece with the other option.
  From: UC14, V2. Check: a file goes after a week and no row says so: the piece gets the row "a week; instead of keeping it". Not built.
- F37: If the sentence says something else than the change does, then the system shall give the piece back to its agent and show "being repaired".
  From: UC14, V4, K9. Check: the sentence says "texts" and the change deletes a button: the row says "being repaired". Not built.
- F38: If no second agent has read a piece, then the system shall say so on it.
  From: UC14, V2, A13. Check: the reader stopped half way: the piece says "nobody read this a second time". Not built.

## One line for each outside box

- F21: The system shall read and write issues, branches and jobs by the REST API of GitHub, version 2022-11-28. Only the numbers of the Statistics come by GraphQL.
  From: UC10, UC11, UC12, UC13. Check: each call has that version in its head, for example `GET /repos/o/r/issues`. Built (`src/node/door.js`).
- F22: The system shall read its settings from `flow.yaml` or from `components.flow` of `se.yaml`.
  From: UC13. Check: `max_workers: 4` in `flow.yaml` is shown by `settings` with its source. Built (R9.c).
- F23: Where a project uses SE, the system shall take the state of a step from the commits of SE, and keep no state of its own.
  From: UC13, K6. Check: a commit with `SE-Step: 2.1` and nothing on GitHub shows step 2.1 as done. Not built.
- F48: The system shall try each thing that it takes as true of GitHub and Claude Code with one command.
  From: UC13, K5, A6. Check: `platform` ends with an error when one probe fails, and names what leans on it. In part (R7.f): nothing tries A4, and A6 is tried by hand only.
- F24: The system shall need no more to begin than a GitHub repository and one command.
  From: UC13, V5. Check: `setup --write` in an empty repository ends with a list of what is there. Built (R9.d).

## Old requirements that change

| Old | Says | Then |
|---|---|---|
| R2.b | no round starts the design of an issue that an agent wrote before the person knows of it | it starts, provisionally; F2 shows it |
| R3.b | a step of the first four chapters is given to nobody, for the person is at each step | an agent works it, on a provisional gate; the gate still takes only the yes of the person |
| R4.d | a question to the person is a good hand-in | it is a decision with its other option (F16); a question is right only for the outside world (F17) |
| R5.ah | the newest piece always stands on top | F26: after 14 days with no look the oldest |
| R4.g, R5.o | nothing goes into the main branch without a yes, but by the rule | a piece may go in provisional, with its mark, where the project says so |
| R5.y | a provisional piece waits for one Bless | it waits for nothing; a release asks |
| R5.z | into the main branch go only lines with a yes to exactly that state | also provisional lines, where the project says so; F27 keeps them in sight |
| R5.ah | an answer stands below the words | F10: and it brings the piece back |

`SPEC.md` keeps its text until these requirements are built. At its head a pointer names this page.

## What gate 2 sent here

- OP10: the older use cases get no story now. The iteration changes two of them, and this page says how.
- OP18: the pointer in `SPEC.md` is there.
- OP19: it was left out on purpose. It is OP19 of gate 1, the trial of Kandev, and chapter 4 has it.
- OP20: the warning goes by age, F26, not by the number of pieces. The number in the register is still a guess. It is measured with the first
  release, and changes then.
- OP21: "Decision" and "Provisional" are explained above. The passage that stands twice says the same in both places. It goes from one of them
  with the next change of chapter 2.
- OP22: the receivers do not see the list. After the yes to the release nothing in it is provisional. The cells in the context change with the
  next change of chapter 2.
- OP23: F30 and F31 say what comes with no answer or with unclear words, F33 where a piece goes that was taken out.
- OP24: nothing came back from the person on `docs/open-assumptions.md` until now. All nine rows stay open.
