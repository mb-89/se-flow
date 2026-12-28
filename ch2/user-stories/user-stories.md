# User stories: what is new

PROVISIONAL: an agent wrote this on 28 December 2026. The person has not read it.

## Words

- Piece: the work of one issue, or a repair without an issue. The older text says card.
- Theme: a group of pieces with a plain name, such as "Pushes and releases".
- Provisional: done by agents, and the person has said nothing of it yet. Provisional work stands on the provisional branch. A project may take a piece into the main branch before a release. It keeps its mark there,
  and the list goes on to show it.
- The outside world: a release, a page that others use, or a deletion that cannot be taken back. Where the main branch makes a page that only
  the person uses, a provisional piece may show there, with its mark. Where others use that page, the piece waits for the person.

## What changes in the older stories

The stories of the first iteration, S1 to S3, stand in `SPEC.md`, chapter 1, and are not copied here.

- The first (S1): something waits for a yes at each look. Now nothing waits but what goes to the outside world. The two looks a day become the look of S4.
- The second (S2) stays. A question that only the person can answer becomes a decision of the agent, as in S7.
- The third (S3) stays.

## New stories

- S4: The evening look. The person who leads the project wants to know in ten minutes what was done, so that nothing surprises them later.
  They open the page on the phone. What waits for them stands first: one piece goes to the outside world, and they answer it there with a yes or
  a no. Below, it says that 19 pieces are new, the newest on top. They open the theme that they care about. Each piece says in one sentence what
  it is (V4). They open one and read what was decided for them, and what else was possible (V2). They tap "Next" until they are tired. After two weeks
  without a look the oldest unopened pieces stand first, and one line says how many there are. What they
  opened goes out of sight. The rest waits for the next evening, and the work goes on meanwhile (V1).
  It fails when the branch cannot be read: the page shows the last list and says from when it is. Assumes: A1, A2, A4, A10.
- S5: A dislike. The person wants one thing changed, so that it does not spread.
  In a piece they tap "I don't like this" and speak eight words into the phone (V3). The page says that they were sent. An agent finds the words, looks
  what was built on the piece, changes it, and answers. The next evening the piece is new again, with the answer in it.
  When there is no network, the page says that nothing was sent, and the words stay. Each word shows who wrote it, so the
  person sees one that is not theirs. Assumes: A3, A9, A12.
- S6: The release. The person wants to give a version to others, and to know what is in it that they never saw.
  They ask for a release. The tool names each provisional piece in it, the unopened ones first, and asks once for all. The
  person takes two pieces out and says yes to the rest. When a piece cannot go alone, the tool names what goes with it. Assumes: A3, A7, A8, A12.
- S7: The agent alone. An agent wants its next piece, so that it need not ask.
  It asks the tool and gets one piece, with what to write and how to hand it in (V6). Before it hands in, it runs the tests that its change
  touches, and no others. When all work of its own branch is on the
  provisional branch, its own branch goes. A question that only the person can answer becomes
  a decision: the agent takes its best proposal, names the other option, and goes on (V1). A decision that goes to the outside world waits
  for the person. Assumes: A5, A6, A11.

- S8: The second reader. An agent hands in a piece. A second agent, who did not write it, wants the person to miss nothing.
  It reads the change and the sentence of the piece. It finds that a file is now deleted after a week, and no decision says so. It writes the
  missing decision into the piece, with the other option (V2). This happens right after the hand-in, before the
  person sees the piece as new. In the evening they see that decision like every other. When the sentence says
  something else than the change does, the piece goes back to its agent. It stays in the list with the note that it is being repaired.
  Assumes: A5, A13.

V5 stands in S3 of `SPEC.md`: a project without SE begins with one command, `setup`, and follows its steps for GitHub and Claude.
