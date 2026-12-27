---
template: work-item
template_version: 2
kind: feature
element: Flow
serves: [R5.a, R5.o, R5.w, R8.d, R9.f]
blocked_by: []
where: [SPEC.md, flow.json, src/answers.js, src/template/bless.js, src/acts.js, src/engine.js, src/settings.js, src/commands/index.js, src/commands/chat-yes.js (new), src/commands/waiting.js, src/node/transcript.js, src/node/platform.js, src/node/sessions.js, src/release-note.js, src/roles.js, src/page/, contract/flow.cue, test/]
refs: ["mb-89/se branch claude/elegant-cerf-hx6mrg: prelim/decisions-2026-12-24.md (q1, q21, r1)", "mb-89/se branch claude/elegant-cerf-hx6mrg: prelim/lesson-2026-12-27.md", "mb-89/SE: .claude/settings.json", "prelim/person-judgement/what-comes-back.md"]
corrects:
inherited: []
guidance: [work agent]
design_api: false
design_trivial: false
implementation_api: false
implementation_trivial: false
noticed: "a yes that you say in the chat stands on the issue with your words, and one tap takes it back"
design_model:
implementation_model:
estimate_min: 180
---
# A yes that you gave in the chat counts

## Versions

| Version | Date | Event | By | What changed |
| --- | --- | --- | --- | --- |
| v1 | 2026-12-27 | Card |  | Draft: a proper act for it |

## Overview

Your decision q1 of 24 December: a yes in the chat counts for designs and results. The agent writes it on the issue. By q21 it is enough for a release too.

There is no act for it. On 27 December an agent wrote 110 moves past the tool, on a yes of yours to a clean-up. The tool had refused, and SE's settings deny it to agents. So the yes needs a door of its own, with a lock that only you open.

- The issue shows your words, the session and the time.
- It shows that a session entered them.
- You take it back with one tap.

Outcome: what you say yes to in the chat stands on the issue as your yes, and you can take it back.

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| O1 | Is it one thing? | yes |  | One act writes a yes of the chat on an issue. |
| O2 | Which checks show it is done? | yes |  | Each case of "does not count" below is refused, with nothing written (R5.a). A yes that counts moves the issue as a tap does (R5.o). With the setting off the tool refuses and writes nothing (R8.d). `setup` writes the lock for it (R9.f). The page names the session, the words and the time, and takes it back in each state of the list below (R5.a). Git says that the yes came from the chat (R5.w). |
| O3 | Do the run flags follow the criteria? | yes |  | It opens a lock of the person, so it needs them and no API session. |

Bottom line: your word in the chat is enough, and no agent can make one up unseen.

## Design

**What you will see.** You say to the dispatcher: "yes to #47". It answers: "#47 has your yes. It is built now." On the issue stands: *Yes in the chat, entered by a session. "yes to #47", 27 December, 14:55.* Beside it is a button: Take back.

### What counts as your yes

All of this must hold:

- You typed it yourself, in the session that enters it.
- It names the issue by its number. Or it answers a question that named it, right before, and asked just that (OP1).
- It says yes to this design or this result.
- You said it after the text and the result were as they are now.
- The agent had told you what the issue does, from that same text.
- Each open question of the issue has its answer from you. "Yes, as proposed" answers all that the agent read out.

### What does not count

- "Go on", "looks good", "do it all": it names no issue.
- "Start without me what is not controversial." That is a way of working, and no yes to an issue. On 23 December a session entered yeses on such a word. Those results still come to you.
- A yes to a wish. "Yes, clean up the list" is no yes to an issue in the list.
- A yes that another agent passes on. That agent's session has your words, so that one enters it, or you say it again.
- A yes before the text changed, or before a new hand-in.
- A yes with an "if" or a "but". The agent asks what you mean.
- A yes to a plan, to a mockup, or to another issue of the same kind.
- An earlier yes that was handled the same way.

In doubt the agent asks you once, with the number. A refused yes says why, and where you can tap instead.

### How it works

1. The new tool is `chat-yes`. Only the dispatcher has it, for you talk to it. It takes the numbers, your words, the question they answer, your answer to each open question, and the mark of the text that you heard.
2. `waiting` with an issue gives its text today. It gives a mark of that text too, and of the commit of a result. A mark that does not fit any more is refused: "The text changed after your yes."
3. The tool does not trust the agent for your words. It looks them up in the record that Claude Code keeps of this session. Only a message that a person typed counts. A message of another session or of a program is marked there as such.
4. It writes the comment: your words in quotation marks, the question before them, session, time. `by` is `session`, as today. New is `chat`, with the session and the time.
5. The labels move as after your tap. All later checks stay: the merge still wants a green check.

### Taking it back

One tap on the issue, or a word in the chat: "take back #47". A no is the safe side, so it needs no more than the number.

- **A design, and nobody has begun.** It waits for you again.
- **A design, and a worker builds it.** The claim ends and the worker stops. Its branch stays, for you may say yes later. The issue waits for you with its design.
- **A design, and its result waits already.** Nothing goes in. The issue says that you took the first yes back, and your next yes is for both.
- **A result, not merged yet.** It waits for you again. The merge looks for your last word right before it merges, so a merge on its way stops.
- **A result that is merged.** It cannot be undone by a label, and the tool says so. It writes an issue that takes the work out again, marked as urgent for the agents. Your word is the yes to that. It names each issue that was built on it, and asks you once whether these go out too.
- **A result that is released.** The same, and the next version is without it. A version that is out stays out.

A yes that you tapped yourself gets the same button. Today no yes can be taken back: `flow.json` has no move of a person away from "blessed" or "done".

### What you would have to switch on

The tool comes switched off. Two places, and only you change them:

1. In the project's `flow.yaml`: `chat_yes: on`. The tool reads it from the main branch, never from an agent's own copy.
2. In `.claude/settings.json`: `setup` writes a new line under `deny`, `mcp__flow__chat_yes`. You take that line out.

You can do both on GitHub, or an agent prepares the two lines and you tap Bless on that issue. That first yes cannot come from the chat.

SE denies agents four commands today: bless, send-back, park and urgent. These four lines stay. The new tool does not call them, and says so when somebody asks for one of them.

**What that opens.** One agent, the dispatcher, may write your yes on an issue. A yes to a design starts a build. A yes to a result puts it into the main branch, once its check is green. A dispatcher that misunderstands you can do that wrongly. You see it on the issue, and can take it back.

**What stays shut.** Send back, park, urgent and the backlog. No integrator, worker or run gets the tool.

**What no setting can do.** Every session writes on GitHub with your account. So a session that goes round the tool can still write a comment that looks the same. The lock is a rule and no wall. Only an account of their own for the agents would be a wall. That is another issue.

### What is there already, and what is new

There already:

- `src/answers.js`: a record with `by: session`. A yes to a result counts only with a quote of two words and the number of the issue (`heard`, line 68).
- `src/template/bless.js`, line 67: a record without such words is refused.
- `src/node/runner/merge.js`: the message of the merge says "on the word of the person in a chat", with the words.
- `src/node/transcript.js`: reads the record of a session, for the times of a build.

New:

- The act itself. Today no command writes such a yes. An agent has to write the comment by hand, past the tool.
- The look into the record of the session, the mark of the text, the setting, the line in `deny`, taking back, and the sign on the page.

### Where the code or the spec says something else than your decision

- `SPEC.md` R5.o: "Its yes to a design lets the build start without a quote." The new act asks for your words there too.
- The page shows a session's yes as "Your action: Blessed" (`src/page/cockpit.js`, line 1382). The comment starts with "Blessed" as yours does (`src/template/bless.js`, line 42). Nothing says that a session entered it.
- `SPEC.md` R5.w: "Only a yes of a person writes these lines" into Git. The code writes them for a session's yes too (`src/release-note.js`, line 30). By q1 that is right. A line more says that it came from the chat.
- `src/roles.js`: "their answers are theirs, in the page".
- `src/node/sessions.js`, line 76, the draft of your work model: "Only I bless ... No agent does it for me or answers in my place." Where you put that into a `CLAUDE.md`, only you change it.

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| D1 | Are all interfaces named? | yes |  | The tool `chat-yes` with card, words, asked, lines, mark and back. The key `chat: { session, at }` in the record of `src/template/bless.js`. The setting `chat_yes` in `flow.json`. Two moves in `flow.json`: `yes in the chat` by the dispatcher, `take back` by the person and by the dispatcher on their word. |
| D2 | Does it change a contract? | yes |  | `contract/flow.cue`: the answer of `waiting` has the mark of the text, and `chat-yes` has an answer of its own. |
| D3 | Which traps could sink the implementation? | yes |  | T1 The record of a session is a file of Claude Code, and its form may change: it goes into the table of `src/node/platform.js` with a probe, and without it the tool refuses. T2 Seen in one session: a message of another session has `textNotTyped` and an `origin` there. How a typed or a spoken message looks, the builder checks first. T3 The repository is public, and the chat is not: only the sentence of the yes is quoted, and the privacy check reads it before. T4 The tool of a dispatcher that starts above its checkouts is a command in the shell: `setup` writes the lock for the command too. T5 A yes comes twice: the second one writes nothing. T6 On the page, Bless waits until each red line has its answer. The tool holds to the same rule, and writes your answer on each line; an open question without one is refused. T7 An old record of a session without `chat` still lets a build go on, and the page marks it. Where it holds no word of the person about this issue, the result comes to them. T8 SE reads `SE-Blessed` from Git: the line keeps its form. |
| D4 | Will the implementation be trivial? | no |  | It opens a lock, and has a new act and a new setting. |
| D5 | Can the implementation run in an API session? | no |  | It needs a session in which a person types. |
| D7 | Does the module state only things about itself? | yes |  | The rule of what counts stands once, in `src/answers.js`. The tool, the page and the merge ask it. |

### Choices

| ID | Choice | Instead of | Why |
| --- | --- | --- | --- |
| CH1 | A tool of its own | The command `bless` for agents | The four locked commands stay locked. What you open is small and has a name. |
| CH2 | The tool looks your words up | The agent quotes them, and is believed | A quote that an agent types is the agent's word. |
| CH3 | `setup` writes a lock for the new tool | A new tool that is free from the start | The old lines name commands, so they would not stop a new tool. That would be a way round your lock. |
| CH4 | A yes works at once | Ten minutes to think it over | The check before a merge takes time already, and Take back stops it until then. |

### Open points

| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| OP1 | Is a short "yes" enough? | You seldom say a number. A short yes may answer something else. | decision | `A: only a sentence with the number` or `B: also a short yes, right after a question that names the number and asks only that` | B: the issue then shows the question and your answer. |  |
| OP2 | May one yes cover several issues? | One wrong "all of them" moves many, as on 27 December. | decision | `A: one issue for each yes` or `B: up to five, each named in the question` | B: for more there is the list on the page. |  |
| OP3 | Does the chat take a no too? | You may say "no, do it this way" in the chat. Your decision q1 speaks of a yes. SE denies agents send-back. | decision | `A: only yes and take back` or `B: also send back, with your words` | A: begin small, and see in the retro what you miss. |  |

Bottom line: one new tool, off until you open it, writes your yes with your words, and one tap takes it back.
