# The second reader on the two designs

27 December 2026. I wrote neither design. I read both against the person's decisions, their words of that day, the code and `SPEC.md`.
**Both can go to the person now, as `issue-1.md` and `issue-2.md`.** As they stood, the first one could not: findings 1 and 2.

Not checked: the issues of SE, which I cannot read. So the count for SE, the trials on #2543, #2914 and #2622, and the look at the 27
closed issues stand on the word of the integrator. For se-flow `count.cjs` gives what the draft says: two issues, three questions. The words
of DEC-4e are in SE's `records.md` as the draft quotes them.

## What comes back (`what-comes-back.md`)

| No | Weight | Place | Finding | Instead | Done |
| --- | --- | --- | --- | --- | --- |
| 1 | stops it | B, line 130; OP2 | A design that the rule let start, with a result that the person would notice, went to the reader "as blessed". Nobody had blessed it. Today it waits for them, and the tool promises that on each such issue ("Its build waits for you if it changes anything you see", `src/node/round.js`). With OP2 = B the same: they saw nothing before and nothing after. | A rule of its own: what they would notice and never read comes to them once, whoever let the design start. No setting opens it. | repaired |
| 2 | stops it | B, line 130; "What stops an easy no" | Only `.flow/` and the workflows were kept for the person (`GUARDED` in `src/merge.js`). A result could change `flow.yaml` or `.claude/settings.json` and go in by a reader's word: switch on `judgement` or `chat_yes`, take a line out of `deny`, raise `runner_budget_usd`. | Settings and locks always come to the person. | repaired |
| 3 | repair | Overview | A release could go in as "built as blessed". r1 says: by an issue with one yes. | A release always comes. | repaired |
| 4 | repair | the three questions of the reader | More cost, something deleted for good, something sent to strangers, a changed requirement: no line named them. A worker could change `SPEC.md` to fit what it built. | The reader sends each of them, where the blessed design does not say it. | repaired |
| 5 | repair | "A yes that you never gave" | "A yes with your own words counts as yours", but the tool takes any two words in quotation marks and the number (`heard`, `src/answers.js`, line 68). A quoted title passes. | The reader compares the words; in doubt it comes. | repaired |
| 6 | repair | A, line 284 | It named q18 for "a design follows a changed requirement". That is q11, and q11 also says that an unwanted consequence is shown. That half was missing. | Both are named, and the consequence is shown. | repaired |
| 7 | repair | "What you would no longer see" | In se-flow a merge builds the page of `dev/` at once, and the person opens that one. "Goes in" means "is live on your phone". | Said in the price. | repaired |
| 8 | repair | "until the next retro" | The tool keeps no state, so it cannot know when a retro was. The hold of a group ends today when the issue is done, and it holds for designs alone (`theirs`, `src/node/round.js`). | Until that issue is done, for results too. | repaired |
| 9 | repair | "The setting" | A variable `FLOW_<NAME>` overrides a setting (`src/node/runner/settings.js`), so more than "one line that you say yes to" could switch it on. | Only the main branch counts. | repaired |
| 10 | repair | nowhere | What happens on the day it is switched on to what waits. The cost stood only in a trap, T6. | Said: read like new ones, at most `max_workers` at once; the cost stands in the Overview of the issue. | repaired |
| 11 | small | Overview | q20 says more than the design does: by q20 a change that the yes did not cover goes in. The design sends some of these back. The word of 27 December carries that, but the draft did not say so. | One sentence. | repaired |
| 12 | small | "26 of the last 52" | I get 28 of 52, by the files alone. The number moves with main. | "About half." | repaired |
| 13 | small | A | `standing()` is lines 278 to 302. The other lines fit. | | repaired |
| 14 | small | OP4 | The order "results first" is the careful one, and takes nothing from the person. It need not be a question. | A choice, CH5 (CH2 in the issue), which the person can still change. | moved |

### Which of the two holds, the rule or OP2?

The rule holds. If OP2 is "yes", such a design **starts** without the person, and its **result comes to them once**. So OP2 saves them the
wait before the build, not the look at the end. The text of OP2 says that now. It is no open point: the rule only adds a look.

**One place where I did not take the rule word for word.** The dispatcher wrote "always". A design that nobody would notice, with a
result that nobody would notice, was read by no person either. The person decided on 22 December that such work goes in (`SPEC.md` R5.aa,
the head of `src/design-rule.js`). "Always" would bring all of that back. So the rule is: what they would notice, and what a session promised
them. For a promise it holds also where nobody would notice the result.

### Five cases, played through the draft as it was

1. **A worker raises the money for runs** in `flow.yaml`, for its runs stopped too early. Line 130, reader: "it is what the design is
   about", `nothing`. It is in. *They would be angry.* Finding 2. Now it comes.
2. **A design says `noticed: nothing`**, starts by the rule, and its result changes a sentence of the page. Today: waits. Draft: reader,
   "built as blessed", in and live. *They would be angry*, for the issue promised the opposite. Finding 1. Now it comes.
3. **A page as in the blessed picture.** Reader compares, `nothing`, in and live. The person finds it in the list. That is what OP1 asks.
4. **#2914, the text for the agents.** Four points need nothing, the fifth adds to a rule. It comes with that question. Right.
5. **A worker meets a requirement that does not fit** and changes the requirement. The checks are green, for they follow the new text.
   Draft: nothing named it. *They would be angry.* Finding 4. Now it comes.

## A yes in the chat (`yes-in-the-chat.md`)

| No | Weight | Place | Finding | Instead | Done |
| --- | --- | --- | --- | --- | --- |
| 15 | repair, heavy | Overview; step 3 | "No agent can make one up unseen" is not true. The record of a session is a file in the home folder of the same user, and the session can write it. I looked at mine. | The look stops a mistake and a text that claims a yes. It does not stop an agent that cheats. Said to the person in the Overview. | repaired |
| 16 | repair, heavy | "What counts" | A dispatcher may lead more than one project. #47 is another issue in SE than in se-flow, and nothing named the project. | The project is named too, where there is more than one. | repaired |
| 17 | repair, heavy | step 3 | The tool looked for the words that the agent quotes. "I never said yes to #47" holds "yes to #47". A pasted text holds words that are not the person's. An agent can write to itself by a timer. | The tool judges the whole message. Pasted and timed words do not count. No sure sign that a person typed it: refused. | repaired |
| 18 | repair, heavy | "Taking it back" | After a merge one tap wrote an urgent issue that takes work out, also work that others stand on. One wrong touch on a phone would do that, and so would an agent that misheard. | Before the merge one tap or a word. After it two taps, on the page alone; the first shows what stands on it. | repaired |
| 19 | repair | "What does not count" against step 1 | "That agent's session enters it" and "only the dispatcher has it" cannot both hold. | Only the dispatcher; said as a choice (CH5, CH2 in the issue), for q1 says "the agent". | repaired |
| 20 | repair | step 1 | "Only the dispatcher has it": the list of tools for each role guides an agent and locks nothing. | What stops another session is that nobody typed there. | repaired |
| 21 | repair | "What you would have to switch on" | `setup` puts back each missing line of `deny` (`src/node/sessions.js`, line 143). The person would open the lock, and the next setup would shut it. | Not while the setting is on. | repaired |
| 22 | repair | the same | The settings come from the folder of the session, and a variable overrides them. "Never from an agent's own copy" is new work, not how it is. | Said so, and no variable counts. | repaired |
| 23 | repair | "What counts" | "The agent had told you what the issue does": nothing could check it. | The agent reads out the sentence after "Outcome:" and each question; the tool looks for them in the record. | repaired |
| 24 | small | "The worker stops" | No tool stops a session at once. | Its hand-in is refused. | repaired |
| 25 | small | T2 | Confirmed in a second session: `textNotTyped: true`, `promptSource: system`, an `origin`. How a typed message looks, nobody has seen yet. | The builder looks first. | repaired |
| 26 | small | `src/page/cockpit.js`, line 1382 | It is lines 1384 and 1393. | | repaired |

**Can the record be trusted?** Against a mistake and against a text that says "they said yes": yes. Against a session that means to
cheat: no. It could write the comment on GitHub itself as well, so the record opens no new hole.

## Left alone

- The order of who gets a red result (a stronger worker, then the integrator), the five cases of taste, and "three by chance" in the retro.
- A setting of its own beside `by_rule`, and a tool of its own beside `bless`.
- The proposals of all open points, but for OP2, whose option B now has the look at the end.

## The two issues

- Each asks three questions, OP1 to OP3. They stand first in the Design, so that they follow the Overview.
- The issues are the shorter form. The drafts stay as the long form, with each case by its line.
- `node flow.html check <file> --state wait-input` passes for both. The function that a hand-in asks (`refusals` in `src/acts.js`) finds
  nothing either, for a card made up for that. No test was run: no code has changed.
