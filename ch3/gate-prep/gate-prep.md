# Gate preparation of chapter 3

PROVISIONAL: an agent wrote this on 28 December 2026. The person has not read it.

## Passes when

- Every step above has its outputs: `ch3/kickoff/`, `ch3/applicability-matrix/`, `ch3/functional-requirements/`, `ch3/quality-requirements/`,
  `ch3/assumptions-into-raid/`.
- Each use case's main path, variations and failures have requirements: the first table below, for UC10 to UC14. The older ones have theirs in `SPEC.md`, R1 to R9.
- Each value proposition and goal is delivered by named requirements: the second table below.
- Each requirement follows the template: a name, "The system shall", From and Check with an example. Each also says whether it is built.
- Each marked matrix cell has a requirement, and the other way round: the third table below.
- Each assumption is in the RAID register: A1 to A15 in `docs/raid.md`.

### Paths of the use cases

| Use case | Main path | Variations | Failures |
|---|---|---|---|
| Look through (UC10) | F25, F1, F49, F39, F2, F40, F3 | one theme F39; opened before F3, F4; on a computer Q3; two weeks F26 | F5, F28 |
| Dislike (UC11) | F7, F9, F10 | one decision or the whole piece F7; a second word F7, F9 | F8, F41, F11, F29, F32, F30, F31 |
| Release (UC12) | F12, F14, F13 | nothing provisional F42; all of it out F43 | F14, F33, F35, F34 |
| Alone (UC13) | F15, F16, F19, F44, F20 | back after a dislike F9; on a provisional piece F6, F11; a step of SE F23 | F17, F45 |
| Second reader (UC14) | F47, F18, F36 | nothing missing F18; a design F18 | F37, F38 |

### Values and risks

| Value or risk | Requirements |
|---|---|
| Goes on alone (V1) | F13, F15, F25, F31, F35, F42, F44, F45 |
| Each decision seen (V2) | F2, F6, F12, F16, F18, F27, F33, F36, F38, F47, F50, Q10 |
| A dislike is enough (V3) | F7, F9, F10, F41, Q9 |
| Little time (V4) | F1, F3, F28, F37, F39, F40, F49, Q6, Q8 |
| Easy to begin (V5) | F24 |
| Next piece known (V6) | F15, F19, F20 |
| Built on for days (K1) | F6, F11 |
| The list grows (K2) | F26 |
| In the name of the person (K3) | F17, F29, F32, F34, F46 |
| Unseen into a release (K4) | F12, F33 |
| A platform changes (K5) | F48 |
| Two lists (K6) | F23 |
| Never listed (K7) | F18, Q10 |
| All at once (K8) | F13 |
| The sentence is wrong (K9) | F18, F37 |

### Cells of the matrix

| Row | Requirements |
|---|---|
| The older use cases | R1 to R9 in `SPEC.md`: UC9 in R9, UC7 in R7, the others in R2 to R6 and R8 |
| Look through: use, misuse, upkeep | F1 to F6, F25 to F28, F39, F40, F49; F50; misuse F29; upkeep F48, which does not try A4 yet |
| Dislike: use, misuse | F7 to F11, F30, F31, F41; misuse F29, F32 |
| Release: delivery, use, misuse | F50, F12 to F14, F33, F42, F43; use F35; misuse F34 |
| Alone: build, use, misuse | F15, F16, F19, F44, F45; use F20; misuse F17, F46 |
| Second reader: build, use, misuse | F18, F47; use F36, F38; misuse F37 |
| Performance: first start, use | Q1, Q5 |
| Compatibility: delivery to upkeep | F21, F22, F24; upkeep F48 |
| Use by people: first start, use | Q2, Q3, Q4, Q6, Q8 |
| Reliability: use, upkeep | F5, F8, Q7, Q9, Q10; upkeep F48 |
| Security: build to misuse | F46, F34, F29; first start F24, with R5.r in `SPEC.md` |
| Upkeep: build, delivery, upkeep | R1 and R9 in `SPEC.md`; cost Q11 |

## Points from earlier chapters

- gate-2 OP10: done. The older use cases get no story now, and the requirements say why.
- gate-2 OP13: done. What waits stands first: S4 and UC10 in chapter 2, and F25.
- gate-2 OP14: done. A11 to A13 are in `docs/raid.md`, and F17, F18, F29 and F34 rest on them.
- gate-2 OP15: done. The newest stands on top, and after two weeks the oldest: UC10, F49 and F26.
- gate-2 OP16: done. The integrator starts the reader right after the hand-in: UC14, F47 and F37.
- gate-2 OP17: done. "Words" in chapter 2 says when the piece waits, and F17 holds it.
- gate-2 OP18: done. The head of `SPEC.md` points to `ch2/` and `ch3/functional-requirements/`.
- gate-2 OP19: dropped here. It is gate-1 OP19, and goes to chapter 4.
- gate-2 OP20: open. F26 warns by age. The number in the register, R8, is still a guess, until the first release.
- gate-2 OP21: open. Both words are explained in `ch3/functional-requirements/`. One passage still stands twice in chapter 2, and says the same.
- gate-2 OP22: open. The receivers do not see the list. Some cells of the context wait for the next change of chapter 2.
- gate-2 OP23: done. F30, F31 and F33.
- gate-2 OP24: open. The person has not read `docs/open-assumptions.md`.

## Pruning

- F1 to F50: each stands in one of the tables above. Without it a path, a value or a risk has nothing.
- Q1 to Q7 stay, for tests hold them and a change could break them. Q8 to Q11 stay as guesses: without them nobody measures whether the new way works.
- A1 to A15: each has a sign in the register.

Nothing was removed. The requirements R1 to R9 are not copied: they stand in `SPEC.md`.

## Handover

A fresh reviewer starts with `ch3/kickoff/`, then `ch3/functional-requirements/`. The use cases stand in `ch2/use-cases/`. `SPEC.md`, chapter 3, belongs to it.

The goals from chapter 1, in short: the person stays in charge and sees each decision; the work goes on without them; reading costs little time;
nothing but GitHub and an agent is needed.

The values from chapter 1, in short. V1: the work goes on while the person is away. V2: each decision is seen in one sentence. V3: a dislike is
enough. V4: looking through takes little time. V5: easy to begin. V6: an agent always knows its next piece.

Open:

- Person or agent (A12): both write with one GitHub account. F29 and F34 need a way to tell them apart. Chapter 4 looks for it first.
- "Built" in the requirements is what the author read in the code and the tests. The review checked 17 of these claims and corrected eight. The tests of the whole tool were not run for this chapter.
- The numbers of Q8 to Q11, 14 days in F26 and 24 hours in F30 are guesses.
- What only the person can know is on one page: `docs/open-assumptions.md`.
- gate-1 OP19, the trial of Kandev, waits for chapter 4.
