# Provisional work of SE, and the cockpit

PROVISIONAL, 28 December 2026. Two ways. The first is in use. The second is for the day on which the person wants to say yes again.

## 1. In use: the person looks, and says only what they do not like

The page reads `provisional/all` of the project by itself. No label, no setting, no hand-in, nothing on main.

What SE's integrator does for each piece:

1. Join it as one merge commit on `provisional/all`, with these words:

   ```
   Provisional CP1.14 #2917: a warning while a measurement is missing

   What the person sees: a warning in the status bar, with the tool that it needs.

   Provisional decisions:
   - <what was chosen>; instead of <the other way>; why: <reason>; if no: <what then happens>
   ```

   A piece with no issue: `Provisional GUARD1: ...`. The words after the colon are the row that the person reads: one short
   sentence, no IDs in it.
2. A piece that goes out again: a commit `Take out CP1.14 #2917: <why>`.
3. Write the line `Provisional list starts after <commit>` into a commit, so that the list knows where it ends. Without it the
   list ends at the first commit that is none of these.
4. Look for the person's words, and take each up as work. No round does that for them yet:

   ```
   gh api "repos/mb-89/SE/issues/comments?sort=created&direction=desc&per_page=100" \
     --jq '.[] | select(.body | startswith("About the provisional work")) | .html_url'
   ```

   A word on a piece with no issue makes a new issue: "About GUARD1: ...". Answer on the same issue, and the page shows the answer.

## 2. For later: one Bless takes design, decisions and result

`node flow.html provisional` reads commits of `provisional_branch` into their issues. The rehearsal ran it with 3 and with 31 pieces.
Not run on the real GitHub.

**Needed first, in this order:**

1. The new copy of the tool on SE's main (#3029).
2. `provisional: "on"` in main's `flow.yaml`, **in the same commit or later**. With the old copy each job stops at that name.
3. A branch for the tool: `provisional/dev` holds trial work of 24 December, so the setting `provisional_branch` must name another.

**DANGER with the old copy.** The jobs on GitHub run the copy of main. The old merge puts the whole branch of an issue into
main, and with it each piece below it that nobody read. `merge: "off"` in main's `flow.yaml` stops that, and the old copy knows this
setting. With the new copy, only the piece with the yes went in.

**Each piece, by case:**

| Case | What happens | What to do |
|---|---|---|
| Its design waits | the issue waits as a result, with its decisions as Keep and Change | nothing |
| It was sent back | it comes in only when its commit is newer than the send back; an older one goes out of the branch | join it after |
| An old build stands on `work/<id>` | refused: "the branch holds other work" | the piece must hold that branch (a merge of it) |
| `se:with-person` or `se:parked` | refused | only the person takes the mark off; on 28 December 2610, 2618, 2620, 2644, 2864, 2903 and 2917 had the first one |
| One commit for several issues | it counts for the first one alone | one commit for each issue |
| A package that others stand on | a piece that shares lines with it waits for it. One that needs it without sharing a line goes in alone | name the package in `blocked_by` of each piece |
| The package names no issue | what stands on it waits, and nobody is asked | `provisional --commit <commit> --card <n>` |
| The text has no Implementation | the tool writes one, with M1 as "partly" | write the result into the issue first |

**The guard of SE.** It reads the commands of a session: `git push`, `git merge` and `gh pr merge` into main. The merge of the flow
runs in a job on GitHub and merges the pull request there, so the guard does not see it. Main has no rule on GitHub either. That
job has no right to change files in `.github/workflows/`, as far as GitHub's documentation goes: such a piece needs a person or
a session. This was read, not tried.

**What 30 of them look like on a phone.** Each row is 110 pixels high, so 30 rows are about four screens. The title is cut after
three words, and no row says what needs a look. 23 of the 30 texts have no opening in plain words. The list of way 1 is shorter to read.
