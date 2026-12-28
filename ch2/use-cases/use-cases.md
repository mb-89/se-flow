# Use cases: what is new

PROVISIONAL: an agent wrote this on 28 December 2026. The person has not read it.

The use cases of the first iteration, UC1 to UC9, stand in `SPEC.md`, chapter 2, as a table, and are not copied here. That table has no failures.
Chapter 3 of the same file has them, in the requirements.

- UC10: Look through what was done. From S4.
  Main path: open the list; open a theme; read a piece; go to the next; stop at any time.
  Variations: only one theme; a piece that was opened before; on a computer.
  Failures: the branch cannot be read, then the last list stands with its time; a piece has no sentence, then its name stands there and says so.
  Touches: the person, the repository, GitHub Pages, the browser. Relies on: A1, A2, A4.
- UC11: Say what one does not like. From S5.
  Main path: open the piece; write or speak a few words; send; an agent takes it up; the piece comes back with the answer.
  Variations: about one decision; about the whole piece; a second word on the same piece.
  Failures: no network, then the words stay and the page says so; the piece has no issue, then the first word makes one; other work stands on the
  piece, then the agent names it and says what changes.
  Touches: the person, an agent, the issues, the browser. Relies on: A3.
- UC12: Release with provisional pieces. From S6.
  Main path: ask for the release; read the list of what is provisional; take some out; say yes once.
  Variations: nothing is provisional; the person takes out all of it.
  Failures: a piece cannot be taken out alone, then the tool names what goes with it; the person does not answer, then nothing is released.
  Touches: the person, the repository, GitHub Actions. Relies on: A3.
- UC13: Work a piece without a word of the person. From S7.
  Main path: get the piece; decide each open point; write each down as a decision with the other option; hand it in; it joins the provisional branch.
  Variations: the piece comes back after a dislike; it stands on a piece that is provisional too; it is a step of SE.
  Failures: a decision goes to the outside world, then the piece waits for the person; the work does not fit to the others, then the agent solves it
  and hands it in again.
  Touches: an agent, the issues, the repository, the API of Claude, the settings file, SE. Relies on: A5, A6.
