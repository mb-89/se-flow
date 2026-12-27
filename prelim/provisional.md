# What stands provisionally, 27 December 2026

Each piece is a branch above main a311914. Nothing of it is on main. The way in: take the commit onto main. The way out: do not take it, or revert it.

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

### Small repairs: `provisional/small-repairs`, 5a54ceb
- What you see: an issue that a line names (#12) is a link. The percent bar never says -1 %.
- For agents: the text on how to write for you answers six questions that writers asked today.
- Tests: the page cases R5.j, 99 module tests. The bar was red first.

These three go together without a conflict.

## In work

- #58, only what needs your judgement: `provisional/judgement-58`, off by default.
- #59, a yes in the chat: `provisional/chat-yes-59`, off by default.

## Waiting for an answer

- #57, only the tests that a change touches: `provisional/page-57`, 6e2ea89. It needs OP1 and OP10, and then a join with main.
- #56, branches that are no longer needed: `provisional/branches-56`, 81406a7. Four questions.

## Small things, known and not done

- The plan keeps an empty line when the last open issue goes.
- The note "kept" stands only on the first row of the answers that wait to be sent.
- Bless stays green on an issue whose text says not to press it.
- The rehearsal test takes five minutes.
- The full set of tests has never run on GitHub's release job.
