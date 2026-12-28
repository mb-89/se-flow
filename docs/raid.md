---
format: raid/1
---

# RAID register

| id | type | entry | probability | impact | tripwire | fallback | source | check |
|---|---|---|---|---|---|---|---|---|
| R1 | risk | K1: work goes on for days on a decision that the person does not want | 3 | 4 | a dislike comes after three or more other pieces were built on the piece | new decisions stand on top, each with what is built on it | chat se-flow-trial-2 |  |
| R2 | risk | K2: the list of what was done grows until nobody looks through it | 4 | 3 | the number of new pieces grows for three days in a row | one sentence for each piece, themes, and what was looked at goes out of sight | chat se-flow-trial-2 |  |
| R3 | risk | K3: an agent writes something in the name of the person | 2 | 5 | an answer stands on an issue that the person does not know of | the tool shows who entered each answer | chat se-flow-trial-2 |  |
| R4 | risk | K4: provisional work gets into a release unseen | 2 | 4 | a release holds a piece that has no word of the person | a release names each provisional piece, opened or not, and asks once | chat se-flow-trial-2 |  |
| R5 | risk | K5: a change of GitHub or Claude Code breaks how agents start or hand in | 3 | 3 | a round starts nothing although work is there | the tests for the platform, and a line on the page | chat se-flow-trial-2 |  |
| R6 | risk | K6: SE and se-flow each keep a list of the work, and the two differ | 3 | 3 | a step is done in SE and open on GitHub | one of them writes, the other one reads | chat se-flow-trial-2 |  |
| R7 | risk | K7: a decision is made and never listed, so the person finds it late | 3 | 5 | the person dislikes something that no piece names as a decision | a second agent reads each piece for hidden decisions | chat se-flow-trial-2 |  |
| R8 | risk | K8: the stop moves to the release: after weeks of silence all pieces ask at once | 3 | 3 | a release has more than 30 provisional pieces, opened or not | a release asks once for all, with the list | chat se-flow-trial-2 |  |
| R9 | risk | K9: the sentence for a decision is wrong, or hides what matters | 3 | 4 | the person opens the change and finds something else than the sentence says | a second agent compares the sentence with the change | chat se-flow-trial-2 |  |
| A1 | assumption | The person looks at the list at least every few days | 2 | 4 | the number of new pieces grows for three days in a row |  | chat se-flow-trial-2 |  |
| A2 | assumption | One sentence is enough to judge a decision | 3 | 4 | the person dislikes what the sentence did not say |  | chat se-flow-trial-2 |  |
| A3 | assumption | A piece can be taken out again after others were built on it | 3 | 4 | taking a piece out costs more than a day |  | chat se-flow-trial-2 |  |
| A4 | assumption | GitHub gives the commits of a branch to a page without a server | 1 | 4 | the list says that it cannot read the branch |  | chat se-flow-trial-2 |  |
| A5 | assumption | An agent writes down each decision that it makes | 4 | 5 | a dislike that no piece names as a decision |  | chat se-flow-trial-2 |  |
| A6 | assumption | Claude Code can start sessions from a session | 2 | 4 | a round starts nothing although work is there |  | chat se-flow-trial-2 |  |
| A7 | assumption | A release that asks once for all pieces is enough for the person | 3 | 4 | the person sends a release back because of a piece that they never opened |  | chat se-flow-trial-2 |  |
| A8 | assumption | A piece may stand in the main branch while it is provisional | 2 | 4 | somebody uses the main branch and takes a provisional piece for a finished one |  | chat se-flow-trial-2 |  |
| A9 | assumption | An agent runs within a day and finds the words of the person | 3 | 3 | a dislike with no answer after a day |  | chat se-flow-trial-2 |  |
| A10 | assumption | Ten minutes in an evening are about right | 3 | 2 | the person stops before half of the new pieces |  | chat se-flow-trial-2 |  |
| A11 | assumption | A public branch is not the outside world | 2 | 4 | somebody uses or cites work of a provisional branch |  | chat se-flow-trial-2 |  |
| A12 | assumption | The tool can tell the act of the person from the act of an agent | 3 | 5 | an answer stands on an issue that the person does not know of |  | chat se-flow-trial-2 |  |
| A13 | assumption | A second agent finds most of what the first one left out | 3 | 4 | it misses more than two of ten planted decisions |  | chat se-flow-trial-2 |  |
| A14 | assumption | A second reading of each piece is worth its tokens | 3 | 3 | the second readings of a day cost more than the work they read |  | chat se-flow-trial-2 |  |
| A15 | assumption | What the person opened can be kept where all their devices and the release read it | 2 | 4 | the phone and the computer show different numbers of new pieces |  | chat se-flow-trial-2 |  |
| A16 | assumption | GitHub lets no cloud agent approve a job at a protected environment | 2 | 5 | an approval stands at an environment that the person does not know of |  | chat se-flow-trial-2 |  |
