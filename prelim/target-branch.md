# An issue can go to another branch than main

PROVISIONAL, a design text of 28 December 2026. Nothing is built, and no issue is filed.

**What it is.** An issue may name the branch that its work goes into. So an iteration is built on a branch of its own, while
fixes still go to main.

**What changes for you.**

- The row of such an issue says "goes to iteration/2". All other rows look as they do now, and go to main.
- Your yes to it brings the work onto that branch only. The live page does not change.
- At the end one issue brings the whole branch to main. You say yes to it once.

**What you decide.** Whether one yes at the end is right, or one for each chapter (OP1).

## Do we need it now?

**No, not for the second trial.** SE's own steps need no issue of the flow, only a push that writes the branch. This design is needed
when issues are built for the iteration while main gets fixes: about chapter 7.

## Why it does not work today

`runner_base` is one value for the repository: 54 places in 21 files name it. The claim, the hand-in and the merge all take it
from the settings, and the jobs on GitHub read these on the default branch. Commands have `--base`, but the merge does not
know what they were given. It then looks for a pull request into main, and finds none.

## The smallest form

One line in the front matter of an issue: `into: iteration/2`. Without it, the value of the repository counts as before.

1. **One function gives the target of an issue:** its `into`, else `runner_base`. Every place that works on one issue asks it:
   the claim, the hand-in, the test, the merge, the close. Places that speak of the whole repository keep `runner_base`.
2. **`new` checks the name.** The branch must be there. It is not a `work/` branch and not `provisional_branch`.
3. **The yes names the target.** For an ordinary issue the front matter is frozen after the yes to the design. A step has no design,
   and its yes covers the result alone. So the record of a yes to a result gets the target too. If the target changes after
   the yes, the issue asks again. Otherwise an agent could turn a yes for the iteration into one for main.
4. **An issue waits only for work on its own target.** An issue for main that waits for one of the iteration is refused: the work
   it needs is not on main. The other way is allowed once the fix is on the branch.
5. **The integrator brings main into the iteration** after each fix, with git as today. A conflict is solved there, never on main.
6. **The end is an ordinary issue** for main, whose branch is made from the iteration. No new command.

## What stays out

- No target on a milestone. A move in the plan would then change where blessed work goes.
- No automatic guess from the branch that is checked out. An agent in the wrong folder would choose for you.
- No provisional building for these issues. The iteration's branch is that place already: nothing on it is live.
- No setting for a list of iterations.

## Another way, and why not

- **The pull request says it.** It is there already, but anybody may change its target after your yes.
- **`runner_base` with another value on the iteration's branch.** The claims there would work with no change. The merge on GitHub
  reads the settings of main and would still look for main.
- **A second repository for the iteration.** No code, but its issues, its plan and its settings would stand apart.

## Risks

- The last merge: the tool checks that each line has a yes of its own issue. For a whole iteration that check has never run. A
  rehearsal with two iteration issues, one fix on main and the last merge must be green before anything else is built.
- GitHub closes an issue by a word in a commit only on the default branch. The tool closes blessed issues itself, so this
  should not matter. The rehearsal shows it.
- The clean-up of branches (#56) must keep each branch that an open issue names.
- SE needs the same name for its push. Two settings could differ. SE should take the target of the issue where there is one.

## Open

- OP1: at the end one yes for the whole iteration, or one per chapter? Proposal: one per chapter in the iteration (the gates of
  SE give that), and one short yes at the end.
- OP2: when to build it? Proposal: after chapter 6 of the iteration, with the rehearsal first.
