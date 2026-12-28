# Gate preparation of chapter 2

PROVISIONAL: an agent wrote this on 28 December 2026. The person has not read it.

## Passes when

- Every step above has its outputs: `ch2/kickoff/`, `ch2/user-stories/`, `ch2/context/`, `ch2/use-cases/`.
- The stories, context and use cases describe use, not design: yes. The context names what the outside is, and nothing of the inside.
- Each value proposition has a story step: V1 and V4 in S4, V2 in S4 and S8, V3 in S5, V6 in S7. V5 stands in S3, in `SPEC.md`.
- Each story step is in a use case: S4 in UC10, S5 in UC11, S6 in UC12, S7 in UC13, S8 in UC14.
- Each use case names its stories, and has a main path, variations and failures: UC10 to UC14, yes.
- Each assumption is in the RAID register, A1 to A10 in `docs/raid.md`, and each use case names those it relies on.

## Points from earlier chapters

- gate-1 OP19: open. Nobody tried Kandev. It needs a server and runs agents that cost money. It goes to chapter 4, where other ways are
  compared.

Points of the first review of this gate, which failed:

- Done: OP1 (S8, UC14), OP2 (both lists "What changes in the older ..."), OP3 (one text in both files), OP4 (A7 to A10), OP5 (S4, UC10, UC12, R8), OP6 (context),
  OP7 (UC10, UC13), OP8 (Words), OP9 (V5), OP11 (S5, UC11, UC12).
- In part: OP10. The failures of UC1 to UC9 stand in the requirements, each with the name of the use case. They are not listed here.
- Open: OP12, which is gate-1 OP19. It goes to chapter 4, from the documents first.

## Pruning

- S4 to S8: each carries a value or a risk that no older story has. S6 carries the risk that the stop moves to the release.
- Context: chapter 3 needs each outside box for an interface.
- UC10 to UC14: one for each story. They are not joined, for each has its own goal.

Nothing was removed. The stories S1 to S3 and the use cases UC1 to UC9 are not copied: they stand in `SPEC.md`, chapters 1 and 2.

## Handover

A fresh reviewer starts with `ch2/kickoff/`, then `ch2/user-stories/` and `ch2/use-cases/`. The chapter 1 and 2 of `SPEC.md` belong to it.

The goals from chapter 1, in short: the person stays in charge and sees each decision; the work goes on without them; reading costs little time;
nothing but GitHub and an agent is needed.

The values from chapter 1, in short. V1: the work goes on while the person is away. V2: each decision is seen in one sentence. V3: a dislike is
enough. V4: looking through takes little time. V5: easy to begin. V6: an agent always knows its next piece.

What chapter 1 asks of this one: a release that names every provisional piece and asks once (K4, K8); an answer to a dislike that the person notices (V3);
a second look for hidden decisions (K7, K9).

Open:

- What only the person can know is on one page: `docs/open-assumptions.md`.
- What two weeks without a look mean, and the number 30 in R8, are guesses.
