# A remark of yours can become a rule that later agents read

A draft. Nobody has asked for it to be built, and no issue is filed.

**What it is.** When you send something back, one more tap keeps your remark as a rule. Agents read these rules before they work.

**What changes for you.**

- Beside your words stands "Remember this". Without the tap nothing is kept.
- You see all kept remarks in one file on GitHub, and delete a line there.
- An agent can still overlook a rule: it is read, and nothing forces it.

**What you decide.** Your yes starts the build, first in SE and then here. The result comes to you once more. Nothing else to decide.

## Would I do it?

The first half yes, for it is a repair. The second half only after that, and only if you miss the tap.

## What is there already

| Place | What it does | What it lacks |
| --- | --- | --- |
| SE: `se correct "<words>"` | keeps a correction in `.se/corrections.yaml`, once, with an id. SE's text for agents tells them to read that file before they change anything | `.gitignore` of SE's own repository leaves the file out of Git. A cloud session starts from a fresh copy, so it has none of them |
| SE: `se note` and the retro | collects remarks until the next retro, which proposes changes | it is a proposal, and no rule for the next worker |
| SE: `RULES.md`, `PRINCIPLES.md` | the standing rules | somebody has to write each one in |
| se-flow: the setting `records` | a hand-in is refused where a decision that applies is not named | made for decisions with a scope, too heavy for a remark |

So a new place is wrong. The place exists, and forgets.

I read this from SE's code and its `.gitignore`. I did not run `se correct` in a cloud session. Other projects that use SE have a `.gitignore` of their own.

## The smallest form

1. In SE: the file goes into Git. One line in `.gitignore`, and one test that a second copy of the repository has the correction. This is worth it alone.
2. In se-flow, later: the send back gets the tick. Its record says `remember`, and the worker that repairs the issue runs `se correct` with your words, and commits the file with its work. So the page needs no right to write files: today its token only reads them.

No agent decides alone what is worth a rule. SE's own rule says: "A slip that happened once is accepted, not ruled against." CodeRabbit makes some of its learnings by itself; that would fill the file with your passing moods.

## What it costs in code

Step 1: one line and one test, in SE. Step 2: about 40 lines in the page and the record, two sentences in the worker's text, and four tests. A project without SE gets nothing from step 2, unless it has a file of its own for it. Estimates, not tried.

## What can go wrong

- Your words stand in the repository for good, also after you delete the line. SE and se-flow are public. Your remarks on GitHub are public already, but one from a chat is not: the tick stays on the page alone.
- Thirty rules are read by nobody. SE's overhaul proposes which guidance to switch off. These rules have to be among what it looks at.
- Two remarks can contradict each other. The newer one does not win by itself.
