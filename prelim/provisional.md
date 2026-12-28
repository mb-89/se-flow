# What stands provisionally, 28 December 2026

Each piece is a branch above main 40989ad or a little before it. Nothing of it is on main. The way in: take the commit onto main. The way out: do not take it, or revert it.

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

### Only what needs your judgement (#58): `provisional/judgement-58`, 415a708, off by default
- What you see when it is on: a finished result comes to you only with a question that is yours. A second agent reads each one first. The list says in one folded line on top what went in without you since yesterday.
- A result that is known to be broken goes back to a worker without you.
- Always yours: what you never read, a setting or a lock, a release, provisional work, and what you marked or sent back.
- Choices: doubt and taste come to you, instead of an average of agents. No agent can take a fault away that another one found. A question that you were asked before it is on stays yours.
- Tests: 299 module tests, one page case, and the contract with cue. The whole set did not run.
- A trial with two fresh readers on five results that wait in SE: 2 "one point is yours", 3 "it has a fault", 0 "goes in". Two of the faults were new, and I found them in the code too. About 273,000 tokens for the five. No reader has let a result in yet, so how well "goes in" is judged is not known.
- The way in: `judgement: "on"` in `flow.yaml` on the default branch. The way out: take the line out.

### A yes in the chat (#59): `provisional/chat-yes-59`, db2cc37, off by default
- What you see when it is on: the dispatcher asks "To do it, type: yes 47". You type "yes 47", and the issue has your yes. It is the same way as in SE. "Take back a yes" stands in the menu: one tap before the work is in, two taps after it. When it is off, you see none of this.
- An attacker tried it once. Nobody could enter a yes that you did not type, or move one to another issue. It found smaller holes, and the cheap ones are closed, each with a test. The worst was a "Stop" that waited in the queue and was overlooked: a stop now always wins.
- Limits that stay: an agent that forges its own record, or writes in your name on GitHub, can still enter a yes. An agent can send "this is only a test" before the question. A project whose settings are older than this feature gets no lock from `setup`, where an agent has switched it on in its own copy; the tool still refuses there. A mark "parked" after the question does not stop your yes.
- Tests: 523 module tests, 5 page cases, and the contract with cue. The whole set did not run.
- Not checked: a real chat, a real phone, a real revert of merged work. Claude Code does not document the signs of a typed message; if they change, the tool refuses.
- The way in: `chat_yes: on` in `flow.yaml` on the default branch, and you take two lines out of `deny` in `.claude/settings.json`. The way out: `chat_yes: off`.

### What became of the agents' work: `provisional/retro-counts`, 5556e42
- What you see: the retro names each choice of the agents that you sent back or commented, with your words. It says how designs and builds ended, by model and by way of working, and what the paid runs cost.
- Tried on SE's real issues, by reads alone: 7 choices sent back and 7 commented; 358 hand-ins; 2 of 69 merged builds have a recorded fix.
- Tests: 1181 module tests, all that the change reaches. 10 of them are new. No page case ran: the page does not use it.
- It does not stand on `provisional/together`: it meets #58 in four files. If you take both, an agent joins them.
- The way in: take the commit. The way out: revert it.

### A step of the process takes only your own yes: `provisional/whose-yes`, 9cd974b
- What you see: a yes that an agent wrote down for you does not count for a step of the process, such as the end of a chapter. The step waits and says that you press Bless yourself. For every other issue nothing changes.
- SE needs it for its #2516. Git then says for each step whether you or a session gave the yes.
- After any change of the step, a conflict or a red check, you press once more.
- Limits: an agent on your own computer that uses your GitHub token looks like you. A session can delete a comment of yours, and nothing shows it.
- Tests: 1133 module tests and 31 page cases, after the join with main. The new ones were red first.
- It is not on `provisional/together`.
- The way in: take the commit. The way out: revert it.

### All of it on one branch: `provisional/together`, 86a8f7f
- It holds #47, #48, #56, #57, #58, #59 and the points of the progress map, on main 40989ad. Each also stands alone.
- Tests: 1518 module tests and 25 page cases by name before the last join; 1365 and 32 after it, all that the join reaches. Not run: all page cases together (OP10 of #57).

## On main since the last list

- 906ad7b: the list "Done without you" goes on where the tool took in the main branch; before, all older pieces were missing there. And "I don't like this" is sent once, also when GitHub's reply is lost. The way out: revert that commit.
- 98cbbf6: a piece shows all that its commit says of it, and a closed row has three lines at most. The way out: revert that commit.
- 2ab3a79 and e073cb9: the list "Done without you" in the cockpit. It shows SE's provisional work in one sentence for each piece, and asks no yes. "I don't like this" puts your words on the issue. What you opened goes out of sight. The way out: revert both commits.
- 82a4a44: a GitHub variable now sets each setting. Before, switching off the rule "goes in without you" that way did nothing. The way out: revert that commit.
- 40989ad: a third hole is closed. An agent could hide a mark in the text of an issue. The check of GitHub repeated it in its own comment, and your next press then let in work that you never saw. Nobody had used it in SE. You see nothing new. The way out: revert that commit.
- f0cd592: two holes are closed. An agent could write a comment that looked like the tool's own yes, and its result went in without you. Or it could put work that you never saw under your real press. Nobody had used either in SE. What stays: an agent that writes with your account can still write a yes that looks like your own press, or change or delete a no of yours. The way out: revert that commit.
- 7791d3b: "Take back the yes" in the opened row of an issue. After your yes, the text of a design could not be changed any more, not even by you. One tap opens it again. The way out: revert that commit.

## The next version, worked with SE: `provisional/se-project`

- Chapters 1 to 3 are written: what is wrong today, how the tool is used, and what it must do. Each had a fresh reviewer. All three gates wait for you, and the work goes on.
- What we guessed about you is on one page of that branch: `docs/open-assumptions.md`.
- Nothing of it is on main. The way out: leave the branch.

## Waiting for an answer

- #57, only the tests that a change touches: `provisional/page-57`, 69182bb. It is joined with main and tested. It needs OP1 (go on and cut the rest of the page into parts?) and OP10 (all page tests once, about 8 minutes, before this goes in?). Its other proposals are built, or are work of their own.
- #56, branches that are no longer needed: `provisional/branches-56`, d32bbc0. It is built by its own four proposals: only when somebody asks, by the integrator without you, a squashed branch stays until it is named, and a rule of GitHub protects an old branch.
  - Tests: 198 module tests and one page case, after the join with main. A look at the branches of this repository gives 56 that would go and 76 that stay. Nothing was deleted.
  - Not checked: a real deletion on GitHub. It needs the workflow on main first.
  - When you take it: each project lacks one more workflow file, and the page says so until `setup --write` ran there.

## Small things, known and not done

- A rehearsal that runs on an old build of the tool does not say so.
- The plan keeps an empty line when the last open issue goes.
- The note "kept" stands only on the first row of the answers that wait to be sent.
- Bless stays green on an issue whose text says not to press it.
- The rehearsal test takes five minutes. It can be cut into several files that run side by side. That waits until #58 and #59 are in.
- The full set of tests has never run on GitHub's release job.
