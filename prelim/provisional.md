# What stands provisionally, 27 December 2026

Each piece is a branch above main 5a54ceb or a little before it. Nothing of it is on main. The way in: take the commit onto main. The way out: do not take it, or revert it.

## Ready

### Tables on a phone (#47): `provisional/tables-47`, 65ade81
- What you see: on a phone the folded row of a checklist shows its answer ("no") right after its ID.
- Choices: the answer is drawn beside the ID, instead of moving the cell: a wide page keeps its columns. Only a column named "Met" counts, instead of a guess: other tables keep their order.
- Tests: the page cases R5.f at 390, 412 and 1280 px, one of them new and red first; the module tests that it touches.
- Not checked: a real phone, Safari.

### How often the page asks GitHub (#48): `provisional/calls-48`, 3281da9
- What you see: one line in the settings, with the calls of the last hour and what is left of GitHub's hour.
- Choices: the line shows GitHub's REST hour only, as the design says. The count of before without the two quotas is dropped, instead of moved: it is one hour old at most.
- Tests: one page case R3.g, new; the module tests of the count. The case was written with the code and not seen red.
- Not checked: the numbers of a real token on a real phone.

### The points of the progress map: `provisional/no-test-here`, 17e90df
- What you see: a reached point on the Plan says "no test on GitHub", where GitHub tests nothing. Before, it was green and proved nothing.
- Choices: it says so where the project sets `merge_test` or names no check. It does not show the record of the local test: that record stands with each issue, and a point has many issues.
- Tests: the 7 page cases R5.v (the new part was red first), the tests of the spec.
- Not checked: SE sets no `merge_test` yet, so its points stay green until it does.

## In work

- #58, only what needs your judgement: `provisional/judgement-58`, off by default.
- #59, a yes in the chat: `provisional/chat-yes-59`, off by default.

## Waiting for an answer

- #57, only the tests that a change touches: `provisional/page-57`, 69182bb. It is joined with main and tested. It needs OP1 (go on and cut the rest of the page into parts?) and OP10 (all page tests once, about 8 minutes, before this goes in?). Its other proposals are built, or are work of their own.
- #56, branches that are no longer needed: `provisional/branches-56`, d32bbc0. It is built by its own four proposals: only when somebody asks, by the integrator without you, a squashed branch stays until it is named, and a rule of GitHub protects an old branch.
  - Tests: 198 module tests and one page case, after the join with main. A look at the branches of this repository gives 56 that would go and 76 that stay. Nothing was deleted.
  - Not checked: a real deletion on GitHub. It needs the workflow on main first.
  - When you take it: each project lacks one more workflow file, and the page says so until `setup --write` ran there.

## Small things, known and not done

- The plan keeps an empty line when the last open issue goes.
- The note "kept" stands only on the first row of the answers that wait to be sent.
- Bless stays green on an issue whose text says not to press it.
- The rehearsal test takes five minutes. It can be cut into several files that run side by side. That waits until #58 and #59 are in, for they change the same file.
- The full set of tests has never run on GitHub's release job.
