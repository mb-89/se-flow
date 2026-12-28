# The second trial: chapter 1 of se-flow, in SE

PROVISIONAL, 28 December 2026, written before the start.

**The question:** can an agent work chapter 1 with the real content of se-flow, by SE's own commands, on a branch, with nobody there to
say yes?

## It starts when

SE's `provisional/all` holds the gate (#2516), the settings for agents, the lists and the guidance for chapters 1 to 3.
On 11a666ec3 the first is missing, and so are the others. All are built on branches of their own.

## Rules of the trial

- SE is built from `provisional/all` and called by its full path, with a home of its own. The installed SE is never used here: its push goes
  into main.
- The branch is `provisional/se-trial-2`, from se-flow main e073cb9.
- The first push goes to a copy of the remote on this machine. Only when main stays there, the real one follows.
- What SE refuses stays refused. The trial writes it down and stops there.
- No text says that the person agreed. No gate gets a yes from an agent.
- The texts are in `drafts/`. SE's own check of the outputs, run on them alone, finds nothing missing (from `provisional/guidance-1-3`).

## Before the first step

| What | Command | Passed when |
|---|---|---|
| SE knows the project | `se new`, commit | `se next` names a step |
| The full process | `se cfg set process.size full --project --why "..."` | an agent may do it, the answer says so, and `se next` names 1.0 |
| The branch is kept | a commit, then `se push`, first in the copy | the branch is on the remote, and main has not moved |

## The steps

For each step the same four things count as passed: the answer before it said what to write and how; `se <step>` makes one commit with only
its files; `se next` then names the next step; an empty text is refused by name (tried at 1.1 and 1.5 only).

| Step | What the person would see | Passed when, beside that |
|---|---|---|
| 1.0 Kickoff | what this iteration must reach, in five lines | |
| 1.1 Vision | what is different once it exists, and which goal wins | the how of the step says that the vision is the person's; SE does not stop for it |
| 1.2 As-is | how it is today, with the root cause | |
| 1.3 Delta | what is missing, and why now | |
| 1.4 Prior art | what others have, each with its link | |
| 1.5 Value propositions | six values, each with a measure | a value with no measure is refused |
| 1.6 Top risks | six risks, each with its sign and its answer | `se raid add` takes each into `docs/raid.md` |
| 1.7 Scope and non-goals | what comes in this iteration, and what does not | |
| 1.8 PR-FAQ | the news as a user would read it, and seven hard questions | |
| 1.9 Pitch | the whole in one paragraph | |
| 1.10 Gate preparation | which of the four points hold, and what is open | SE names the four points of "Passes when" by itself |
| gate-1 | a review by a fresh agent, and one thing to say yes to or not | the agent's "passed" stays a proposal, and SE says that it waits for the person |
| 2.0 Kickoff | nothing new | it can begin, and SE says that it stands on a gate that is still open |

After it, three things more:

1. A change of 1.5: SE names each later step that has to look again, and not one more.
2. A second clone goes on at the right step.
3. The last push: the branch on the real remote, main as it was.

**The trial passes** when every row passes, or a row fails with a repair that needs no change of the texts. **It fails** when an agent must
guess the next step, when something goes into main, or when a gate opens without the person.

## The eight stoppers of the first trial, against 11a666ec3

"Seen" is a run of an SE built from 11a666ec3, in a copy with a remote of its own.

| # | Stopper | Now | How known |
|---|---|---|---|
| 1 | an agent cannot take the full process | waits for the settings: `provisional/warn-not-wall` | read |
| 2 | `se push` goes into main | **gone**: the branch goes out, main stays, `--into main` asks for more | seen |
| 3 | a gate opens with no person | waits for the gate: `provisional/2516-more`. There only the person's yes passes it, and the work goes on behind it, marked as provisional | read |
| 4 | where the flow manages a project, SE names no step, and refuses the push of any branch but `work/<id>` | **still there, and no branch that I found changes it** | seen |
| 5 | the lists "Passes when" are missing | wait: `provisional/guidance-1-3`, which holds `provisional/passes-when` | read |
| 6 | texts that exist must be written a second time | waits: `provisional/output-place`, one line in the settings | read |
| 7 | chapters 1 to 3 have no guidance | waits: `provisional/guidance-1-3` | read |
| 8 | a chapter does not wait for the gate before it | waits: `provisional/2516-more` has it | read |

Number 4 does not stop this trial: se-flow has no copy of the flow tool, so SE sees no flow here. It stops SE itself, and every project
that has the copy.

A new one, small: in a clone, `se new` names the project after the folder. The trial writes the name itself.

## What the drafts leave open

- The ruling between the goals of 1.1 and the measures of 1.5 are an agent's.
- Chapter 2 and 3 will need number 6: our stories, use cases and requirements stand in `SPEC.md`, all three in one file. The setting
  refuses two steps at one place. So `SPEC.md` has to be split, or a step may name a part of a file.
