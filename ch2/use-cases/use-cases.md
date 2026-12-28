# Use cases: what is new

PROVISIONAL: an agent wrote this on 28 December 2026. The person has not read it.

The use cases of the first iteration, UC1 to UC9, stand in `SPEC.md`, chapter 2, as a table, and are not copied here. Their failures stand in the requirements,
chapter 3 of that file, beside the name of the use case.

## What changes in the older use cases

| Use case | Now |
|---|---|
| Put in, plan, pull, runner, ask, set up (UC1 to UC3, UC7 to UC9) | stay |
| Push work (UC4) | the piece joins the provisional branch at once |
| Review (UC5) | becomes UC10 and UC11. A yes is still taken where somebody gives one |
| Run the loop (UC6) | "keep something waiting for the person" goes. In its place: take up each word of the person before new work, and start the second reader of each piece (UC14) |

Provisional work stands on the provisional branch. A project may take a piece into the main branch before a release. It keeps its mark there,
and the list goes on to show it.

## New use cases

- UC10: Look through what was done. From S4.
  Main path: answer what waits, which stands first; see how many pieces are new, the newest on top; open a theme; read a piece; go to the next; stop at any time. What was opened goes out of sight.
  Variations: only one theme; a piece that was opened before; on a computer; nobody looked for two weeks, then the
  oldest unopened pieces stand first.
  Failures: the branch cannot be read, then the last list stands with its time; a piece has no sentence, then its name stands there and says so.
  Touches: the person, the repository, GitHub Pages, the browser. Relies on: A1, A2, A4, A8, A10.
- UC11: Say what one does not like. From S5.
  Main path: open the piece; write or speak a few words; send; an agent takes it up; the piece comes back with the answer.
  Variations: about one decision; about the whole piece; a second word on the same piece.
  Failures: no network, then the words stay and the page says so; the piece has no issue, then the first word makes one; other work stands on the
  piece, then the agent names it and says what changes; a word is not of the person, then its writer shows, and the person can take it back.
  Touches: the person, an agent, the issues, the browser. Relies on: A3, A9, A12.
- UC12: Release with provisional pieces. From S6.
  Main path: ask for the release; read the list of what is provisional, the unopened pieces first; take some out; say yes once.
  Variations: nothing is provisional; the person takes out all of it.
  Failures: a piece cannot be taken out alone, then the tool names what goes with it; the person does not answer, then nothing is released; an agent says yes in
  their name, then the release stops, for it takes the yes only from the person's own act.
  Touches: the person, the repository, GitHub Actions, the receivers. Relies on: A3, A7, A8, A12.
- UC13: Work a piece without a word of the person. From S7.
  Main path: get the piece; decide each open point; write each down as a decision with the other option; run the tests that the change
  touches; hand it in; it joins the provisional branch, and its own branch goes.
  Variations: the piece comes back after a dislike; it stands on a piece that is provisional too; it is a step of SE.
  Failures: a decision goes to the outside world, then the piece waits for the person; the work does not fit to the others, then the agent solves it
  and hands it in again.
  Touches: an agent, the issues, the repository, the API of Claude, the settings file, SE. Relies on: A5, A6, A11.
- UC14: Read a piece for what its text leaves out. From S8.
  Main path: the integrator starts a second agent right after the hand-in; it reads the change; compares it with the sentence and the decisions; adds each decision that is missing.
  Variations: nothing is missing; the piece is a design.
  Failures: the sentence says something else than the change, then the piece goes back to its agent, and stands in the list as
  "being repaired"; the second agent fails or finds no time, then
  the piece says that nobody read it a second time.
  Touches: an agent, the issues, the repository. Relies on: A5, A13.
