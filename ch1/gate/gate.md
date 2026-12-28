# Gate 1

Reviewed by the reviewer, an agent, who had not seen the work before. Read: `ch1/` and `docs/raid.md`, nothing else.

## Understand

- Kickoff: chapter 1 must say what se-flow is for, what iteration 2 adds, and how we see that it works. It takes over old texts and collects faults of SE.
- Vision: one person leads projects in which agents work. The work goes on without them. They steer afterwards, by dislikes.
- Today and Delta: work waits for many yeses. No tool that was found goes on without a review and keeps decisions in plain words.
- Prior art and Pitch: Kandev is closest. se-flow puts the review after the change.
- Values, PR-FAQ, Scope, Risks: six values with measures, hard questions, four pieces of scope, six risks.

Not clear from the text alone:

- F1: "SE" is used in seven files and explained in none. A reader learns only that it has chapters and older tools (`ch1/delta/`, line 18; `ch1/prior-art/`, line 20).
- F2: "provisional" has a start and no end. No text says what makes a piece final, or when it goes to the main branch.
  `ch1/vision/`, line 26, replaces the rule for the main branch and does not state the new one.
- F3: `ch1/scope-and-non-goals/`, line 11, names pieces such as "tables on a phone" and "the count of calls to GitHub" without what they are for.

The gap claim stands in Delta, Prior art and Pitch. The rest is short. The work can be judged.

## Verify

There is no earlier review, so there are no old points to close.

- Every step above has its outputs: passed. Ten folders, 1.0 to 1.9, each hold their text.
- The problem is agreed; it may stay unsolved here: open. The person has not read it (`ch1/gate-prep/`, line 8). Only the person can close this.
- Each value proposition has a success measure, without numbers: passed. V1 to V6 each have one.
- Each risk is in the RAID register: failed. K1 to K6 are there. The risk that a decision is never listed is in neither place (F4).

## Validate

- F4: The largest risk is missing. The vision says that the bet failed when nothing told the person of a decision (`ch1/vision/`, lines 14 and 15).
  The PR-FAQ says that hidden decisions can be missed, and nobody knows how many (lines 16 and 17). `ch1/top-risks/` has no such risk. K1 is about a decision that is listed.
- F5: The gap claim is larger than its proof. `ch1/delta/`, lines 7 and 8, says that no tool found goes on without a review. `ch1/pitch/`, lines 9 and 10, says that
  Kandev reviews before each change. `ch1/prior-art/`, lines 22 and 23, says that nobody looked whether Kandev goes on without an answer.
- F6: Gap and scope do not match. `ch1/delta/`, lines 10 and 11, names three missing things: a branch for an iteration while repairs go to the main branch; one list of steps and
  issues; an answer that the person notices. The scope has only the provisional branch. It does not say that the other two are in or out, nor the repairs.
- F7: The answers to K4 and K6 (a release that asks; one side writes) are neither in the scope nor named as built (`ch1/top-risks/`, lines 16 and 19).
- F8: The register is thinner than the chapter. R2, R5 and R6 have no tripwire, and no row has a fallback. `ch1/top-risks/` has a sign and an answer for each.
- F9: The study of 655 firms has no link of its own (`ch1/delta/`, line 15). It is known only through an article of a seller of reviews (`ch1/prior-art/`, line 17).

Assumptions that the text does not name: the person does look at the list; a sentence is enough to judge a decision; a piece can be taken back after others stand on it.
Out of scope for this chapter: nothing.

## Goals and traces

| Goal | Met by |
|---|---|
| Kickoff 1: what for, for whom, which goal wins | In part. `ch1/pitch/` and `ch1/vision/`. The ruling covers goals 1 and 2, not 3 and 4 (F10) |
| Kickoff 2: what iteration 2 adds and leaves out | In part. `ch1/scope-and-non-goals/`, with the hole of F6 |
| Kickoff 3: how we see that it works | Met by `ch1/value-propositions/`, the measures |
| Kickoff 4: take over what is written | Cannot be judged. Only `ch1/as-is/`, line 27, cites `SPEC.md`. `PLAN.md` and `README.md` are cited nowhere, and the Handover does not say what was taken (F11) |
| Kickoff 5: faults of SE written down and given to its team | Not met. One fault stands in `ch1/gate-prep/`, line 21. No list, and no sign that SE's team got it (F12) |
| V1: the work goes on | Met by the scope, line 10 |
| V2: each decision is seen | In part. The scope, line 9, has the list. Nothing in the scope finds a decision that is left out (F4) |
| V3: a dislike is enough | Met by the scope, line 9 |
| V4: little time to look | Met by the scope, lines 9 and 11 |
| V5: easy to begin | Met by the scope, line 15: nothing new, and it says so |
| V6: an agent knows its next piece | Met by the scope, line 11, thinly: no item there is about two agents on one piece |

## Red team

- F13: The stop moves to the release. "If you like it, do nothing" (`ch1/pr-faq-pressure-test/`, line 8), but a release asks for each piece that is still new (`ch1/top-risks/`, line 16).
  A person who was silent for weeks then meets all the yeses at once. That is the problem of `ch1/as-is/` again.
- F14: Silence looks the same as not looking. No text says how the tool knows that a piece "was looked at" (`ch1/top-risks/`, line 9). A bad decision can go out of sight unread.
- F15: The root cause stays. `ch1/as-is/`, line 25, says that nothing tells the tool which decisions the person cares about. The scope refuses a grade of risk, and offers nothing else for this.
- F16: "Nothing leaves your project without you" (PR-FAQ, line 9) is too strong. In a public repository each issue and branch is public at once. An agent with the person's sign-in can also release (PR-FAQ, lines 19 and 20).

What would kill it: the person finds one costly decision that no list showed, and trusts the list no more (F4). Or Kandev, or a setting in it, does the same already (F5).

## Steelman

Do not build iteration 2. Use Kandev or GitHub's own view, and spend the time on fewer and smaller questions.
The waiting comes from asking for a yes on every piece. Asking only for the few that matter ends it, with no provisional branch and nothing to take out later.
One person uses se-flow, on two repositories. A list that nobody checks gives a false feeling of control, and that is worse than a queue that one can see.
The chapter does not answer this: it names Kandev and did not try it.

## Rating

| Finding | Impact | Difficulty | Repair |
|---|---|---|---|
| F4 missing risk | H | L | Add it to `ch1/top-risks/` and `docs/raid.md`, with a sign and an answer. Blocks |
| F12 faults of SE | H | L | Write the list of faults, and where SE's team got it; name the place in the Handover. Blocks: a goal is not met |
| F6 gap and scope | H | L | In `ch1/scope-and-non-goals/`, say for each of the three missing things: in, out or later. Blocks |
| F5 gap claim | M | L | Say in Delta and Pitch that it is not known for Kandev, or read its guide and say what it does |
| F13 stop moves to the release | M | M | Name it as a risk, and say what a release asks |
| F14 silence | M | M | Say in the vision what silence means and what counts as looked at |
| F2 end of "provisional" | M | M | State the new rule for the main branch in `ch1/vision/` |
| F15 root cause stays | M | M | Say in `ch1/as-is/` which of the five causes iteration 2 takes up |
| F11 what was taken over | M | L | List in the Handover what came from which text |
| F7 answers to K4 and K6 | M | L | Add them to the scope, or say that they are built |
| F16 too strong a promise | M | L | Soften the PR-FAQ, line 9 |
| F8 thin register | M | L | Copy signs and answers into `docs/raid.md` |
| F10 ruling for goals 3 and 4 | L | L | Add one sentence to `ch1/vision/` |
| F1 SE not explained | L | L | One sentence in `ch1/kickoff/` |
| F3 bare names in the scope | L | L | A few words for each piece |
| F9 no link to the study | L | L | Add the link in `ch1/delta/` |

## Open points

| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |
|---|---|---|---|---|---|---|
| OP1 | F4: Hidden decisions are no risk in the list | Criticality: high. The vision fails by it, and the open question of the PR-FAQ has no number | design | The reviewer changes only the gate | Add the risk to the chapter and the register | backlog |
| OP2 | F12: Faults of SE are not shown | Criticality: high. A goal of the kickoff is not met | access | Where SE's team takes faults is not in the chapter | Write the list and its place | backlog |
| OP3 | F6: Gap and scope do not match | Criticality: high. Two of three missing things are neither in nor out | decision | It is the author's scope | In, out or later for each | backlog |
| OP4 | F17: The person has not agreed the problem, the ruling between the goals, or the measures | Criticality: medium. All are proposals of an agent | decision | Only the person can agree | The person reads `ch1/as-is/`, the ruling and the measures | person |
| OP5 | F5: Nobody tried Kandev | Criticality: medium. The claim of the pitch rests on it | access | It needs a trial on a server | Soften the claim now, try it later | backlog |
| OP6 | F13: The stop moves to the release | Criticality: medium. The yeses pile up again | design | It is a design question | Say what a release asks | backlog |
| OP7 | F14: Silence and not looking are the same | Criticality: medium. A bad decision goes out of sight unread | design | It is a design question | Define "looked at" | backlog |
| OP8 | F2: "Provisional" has no end | Criticality: medium. Nobody can say when a piece is final | decision | The rule comes from the person | State the rule for the main branch | backlog |
| OP9 | F15: The root cause stays | Criticality: medium. Nothing tells which decisions matter | design | It is a design question | Say which causes are taken up | backlog |
| OP10 | F11: What was taken over is not listed | Criticality: medium. A kickoff goal cannot be judged | access | The reviewer reads no text outside the chapter | List it in the Handover | backlog |
| OP11 | F7: Answers to K4 and K6 are not in the scope | Criticality: medium. The risks may stay open | decision | It is the author's scope | Add them, or say that they are built | backlog |
| OP12 | F16: A promise is too strong | Criticality: medium. Issues and branches can be public | decision | The reviewer changes only the gate | Soften the sentence | backlog |
| OP13 | F8: The register is thin | Criticality: medium. Three tripwires and all fallbacks are missing | mechanism | The reviewer changes only the gate | Copy them from the chapter | backlog |
| OP14 | F18: Rules and cards that SE names were not found | Criticality: low. Nobody read them, see the Handover | access | They are not in the chapter | Report it to SE's team with F12 | backlog |
| OP15 | F10: No ruling for goals 3 and 4 | Criticality: low. The kickoff asks for it | decision | The ruling is the person's | One sentence | backlog |
| OP16 | F1: SE is not explained | Criticality: low. A new reader stops there | decision | The reviewer changes only the gate | One sentence | backlog |
| OP17 | F3: Bare names in the scope | Criticality: low. A new reader must guess | decision | The reviewer changes only the gate | A few words each | backlog |
| OP18 | F9: No link to the study | Criticality: low. The number cannot be checked | access | The reviewer changes only the gate | Add the link | backlog |

## Verdict

Three repairs block: F4, F12 and F6. Each is small. The direction of the chapter is sound, and its texts are honest about most of what is not known.

Verdict: failed, by the reviewer, an agent
