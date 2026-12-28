# Trial: can chapters 1 to 3 be worked through in SE, on a branch?

PROVISIONAL, 28 December 2026. SE 35419b6d7 (version 7.4.0), se-flow 40989ad, branch `provisional/se-project`.

**Answer: not ready.** Two things stop it: no agent may switch the full process on, and `se push` writes main.
The steps themselves work on a branch.

"Seen" is a command that ran here, or in a copy with a remote of its own. "Tested" is a test of SE that ran here.
"Read" is the code alone.

## What stands in the way, the worst first

1. **The full process cannot be switched on by an agent.** `process.size` is a setting of the person. Read, not tried.
   Smallest repair: the person types it once, or SE's team lifts the lock for provisional work, as they do now.
2. **`se push` on the branch goes into main on the remote, with no question.** Seen in the copy: "pushed ba45ce to main".
   In this repository that also puts the page live. SE sees no flow here: it looks for `.flow/flow.html`, which se-flow does
   not commit. Smallest repair: a setting in `se.yaml` that names the branch which a push writes; `se push` reads it before
   `origin/HEAD`. Until then nobody runs `se push` here.
3. **A gate passes with no person.** An agent writes "Verdict: passed", and gets a warning that it is a proposal. The gate
   is green all the same, and the next chapter is next. Tested and read. Smallest repair: such a gate stays "open" until the
   person's yes is on record.
4. **Where the flow manages a project, SE names no next step, and refuses `se push` on any branch but `work/<id>`.** Seen in
   the copy. So the process of SE and the issues of the flow do not run together on a branch. Smallest repair: `se next` still
   names the step, and the flow makes the issue of it. SE's #2985 has that design.
5. **The list "Passes when" of a chapter is not in SE.** Steps 1.10, 2.4, 3.5 and the gates ask for each item of it. Read.
   Smallest repair: the list of each chapter as data beside its steps.
6. **What is written already must be written again.** 2.1, 2.3 and 3.2 want their items in `ch2/` and `ch3/`. Ours stand in
   `SPEC.md`, which tests read. Two places would hold one truth. Smallest repair: a project may name the file where a step's
   output stands.
7. **Chapters 1 to 3 have no guidance of their own.** SE says what an output must hold, and not how to do the step or when to
   leave it out. Chapters 4 to 7 have that for most steps. Read. Smallest repair: the step model for these three chapters.
8. **The order is a proposal only.** 2.0 and 3.0 have no inputs, so they do not wait for the gate before them. Read. Smallest
   repair: the gate as the input of the next kickoff.

## Smaller ones, all seen

- `se status` said "step build" before any step was done, while `se next` said "need". It takes the first step with changed
  files, and for an old project that is its code.
- The commits of SE carry no lines of the project: `CLAUDE.md` asks for a last line in each commit message.
- The small process does not fit a project with code: its step `red` refuses tests that pass, and here the code is there. It
  also wants `tests/`, and ours are in `test/`. Its first two steps work.
- `se push` looked for jest, ran no test, said so, and pushed. This project runs `node --test`.
- 441 warnings at the start, nearly all "at most 25 words" in texts that were there before.
- SE proposes the full process after each step, in words that only the person can type.

## Who assumes the default branch

| Place | What it assumes | How known |
|---|---|---|
| `se next`, `se status`, the state of the steps | nothing: they read the history of the branch that is checked out | seen |
| A step's commit (`state/checkpoint.go`, OnDefault) | it refuses the default branch; every other branch is good | seen |
| `se push` (`land/dev.go`) | the target is the default branch, always | seen |
| Which branch is the default (`io/vcs/real.go`) | `origin/HEAD` first; Git's `init.defaultBranch` does not win against it | seen |
| Does the flow manage it (`state/mode.go`) | it looks at the branch here, and at the default branch | read |
| What changed since the last push (`checks/ripple.go`) | it compares with the default branch, so all of the iteration counts as new | read |
| `se release` (`release/merge.go`) | it merges the default branch | read |
| The branches that the retro calls left over (`learn/retro.go`) | those that the default branch holds | read |
| The guard of a push (`guards/line/read.go`) | it protects the default branch and the release branch, not a branch of an iteration | read |
| A gate's push (`vc/gatepush.go`) | it takes the branch that is checked out, but nothing calls it | read |
| Flow: where work starts and goes (`runner_base`) | main; one value for the whole repository, so an iteration on a branch and fixes on main cannot both have it | read |
| Flow: the settings and jobs of a run on GitHub | those of the default branch | read |
| Flow: a merge closes the issue by GitHub's words | only on the default branch | read |
| Flow: Statistics in the cockpit | the commits and files of the default branch | read |

There is a way round it with SE as it is. After `git remote set-head origin <branch>`, `se push` from a second branch goes to
that branch, and main stays (seen in the copy). It holds in that one checkout only. A new session that forgets it writes main.

## The steps of chapters 1 to 3

Point 1 stops all of them today. This is how each stands behind it. No step was done with real content in the full process: a
test of SE walks all steps in order with made-up outputs, and it passes here. "Gap 7" goes for each step but the gate ones.

| Step | Verdict |
|---|---|
| 1.0 Kickoff | works |
| 1.1 Vision, 1.2 As-is, 1.3 Delta, 1.4 Prior art | works |
| 1.5 Value propositions, 1.6 Top risks, 1.7 Scope, 1.8 PR-FAQ, 1.9 Pitch | works |
| 1.10 Gate preparation | works with a gap: no list "Passes when" (5) |
| Gate 1 | does not work as a gate: an agent's own verdict opens it (3) |
| 2.0 Kickoff | works with a gap: it does not wait for gate 1 (8) |
| 2.1 User stories | works with a gap: a second place beside `SPEC.md` (6) |
| 2.2 Context | works |
| 2.3 Use cases | works with a gap (6) |
| 2.4 Gate preparation | works with a gap (5) |
| Gate 2 | does not work as a gate (3) |
| 3.0 Kickoff | works with a gap (8) |
| 3.1 Applicability matrix | works; it may be skipped with a reason |
| 3.2 Functional requirements | works with a gap (6); its check wants F1, F2, and ours are R1.a, R1.b |
| 3.3 Quality requirements, 3.4 Assumptions | works; both may be skipped with a reason |
| 3.5 Gate preparation | works with a gap (5) |
| Gate 3 | does not work as a gate (3) |

## What was done here

`se new`, then the steps `need` and `shape` of the small process, each ended by its own command. A missing check was refused, and
the refusal named it. A later change of `docs/need.md` made its step the next one again. `red` was refused. The texts of the two steps are a
trial, not the need of the next iteration.

Not tried: the guards of SE in a live session, a second machine, a gate with the person, a release.

## A second trial goes through when

1. an agent can start the full process on the branch, by a way that SE allows;
2. `se push` there writes that branch, also in a fresh clone;
3. a gate waits for the person's yes.
