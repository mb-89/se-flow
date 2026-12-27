---
template: work-item
template_version: 2
kind: feature
element: Flow
serves: [R5.a, R5.o, R5.w, R8.d, R9.f]
blocked_by: []
where: [SPEC.md, flow.json, src/answers.js, src/template/bless.js, src/acts.js, src/engine.js, src/settings.js, src/commands/index.js, src/commands/chat-yes.js (new), src/commands/waiting.js, src/node/transcript.js, src/node/platform.js, src/node/project.js, src/node/sessions.js, src/release-note.js, src/roles.js, src/page/, contract/flow.cue, test/]
refs: ["mb-89/se branch claude/elegant-cerf-hx6mrg: prelim/decisions-2026-12-24.md (q1, q21, r1)", "mb-89/se branch claude/elegant-cerf-hx6mrg: prelim/lesson-2026-12-27.md", "branch provisional/person-judgement: prelim/person-judgement/yes-in-the-chat.md, the long form"]
corrects:
inherited: []
guidance: [work agent]
design_api: false
design_trivial: false
implementation_api: false
implementation_trivial: false
noticed: "a yes that you say in the chat stands on the issue with your words, and you can take it back"
design_model:
implementation_model:
estimate_min: 180
---
# A yes that you gave in the chat counts

## Versions

| Version | Date | Event | By | What changed |
| --- | --- | --- | --- | --- |
| v1 | 2026-12-27 | Design |  | Design, read by a second agent |

## Overview

**What changes.** You say yes to an issue in the chat with the dispatcher, and it counts like a tap on Bless. The issue shows your words, the time, and that a session entered them. You decided this on 24 December (q1), but the tool has no way to do it yet.

**What it opens.** One agent, the dispatcher, may write your yes on an issue. A yes to a design starts a build. A yes to a result puts it in, once its check is green. If the dispatcher mishears you, that can happen wrongly. The tool looks your words up in the record of the chat, so a mistake is mostly stopped. An agent that wants to cheat is not.

**Taking it back.** One tap, or a word in the chat, as long as the work is not in. After that two taps on the page: the first shows what else was built on it. A new button does this for your own taps too.

**An example.** On 27 December you said yes to a clean-up. An agent made 110 moves on issues from that, past the tool. The new way refuses such a yes, for it names no issue. "Yes to #47" counts.

**Three questions** stand below, each with a proposal. Nothing is built before your yes. Then it starts switched off. You open it with two lines in the settings.

Outcome: what you say yes to in the chat stands on the issue as your yes, and you can take it back.

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| O1 | Is it one thing? | yes |  | One act writes a yes of the chat on an issue. |
| O2 | Which checks show it is done? | yes |  | Each line of "What does not count" is refused, with nothing written (R5.a). A yes that counts moves the issue as a tap does (R5.o). Switched off, the tool refuses (R8.d). `setup` writes the lock, and does not put it back once the person opened it (R9.f). The page takes a yes back in each state, and asks once more after the merge (R5.a). Git says that the yes came from the chat (R5.w). |
| O3 | Do the run flags follow the criteria? | yes |  | It opens a lock of the person, so it needs them and no API session. |

Bottom line: your word in the chat is enough, and an agent that misheard you is stopped or seen.

## Design

### Open points

| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| OP1 | Is a short "yes" enough? | You seldom say a number. A short yes may answer something else. | decision | `A: only a sentence with the number` or `B: also a short yes, right after a question that names the number and asks only that` | B: the issue then shows the question and your answer. |  |
| OP2 | May one yes cover several issues? | One wrong "all of them" moves many, as on 27 December. | decision | `A: one issue for each yes` or `B: up to five, each named in the question` | B: for more there is the list on the page. |  |
| OP3 | Does the chat take a no too? | You may say "no, do it this way" in the chat. SE's settings deny agents send-back today. | decision | `A: only yes and take back` or `B: also send back, with your words` | A: begin small, and see in the retro what you miss. |  |

### What counts

All of it must hold:

- The person typed or spoke it in the session that enters it.
- It names the issue, or answers a question right before that named it and asked just that (OP1). Where the session leads more than one project, the project is named too: #47 is another issue in each.
- It came after the text and the result were as they are now.
- The agent had read out the issue's sentence after "Outcome:", word for word, and each open question.
- Each open question has an answer. "Yes, as proposed" answers all that were read out.

### What does not count

- "Go on", "looks good", "do it all", or a yes to a wish, a plan, a mockup or a way of working.
- A yes with an "if", a "but" or a "not".
- A text that they pasted, and words that another agent, a program or a timer put into the session.
- A yes that another agent passes on, or an earlier yes that was handled the same way.

A refusal says why, and where to tap instead. In doubt the agent asks once, with the number.

### How it works

1. `chat-yes` takes the numbers, the words, the question before them, an answer to each open question, and the mark of the text. `waiting` with a card gives that mark, of the text and of the commit. An old mark is refused.
2. It reads the record that Claude Code keeps of this session (`src/node/transcript.js`). Only a message counts that the record shows as typed by a person. It judges the whole message, not the part that the agent quotes. It looks there too for what was read out.
3. It writes the comment: the sentence of the yes, the question, session and time. `by` is `session`, and `chat: { session, at }` is new. The labels move as after a tap, and all later checks stay.
4. The page and Git say that the yes came from the chat. Today a session's yes reads as "Your action: Blessed".

It is in the list of the dispatcher. That list only guides; another session is refused by step 2, for nobody typed there.

### Taking it back

- **Not begun:** the design waits again.
- **In the build:** the claim ends, and a hand-in of that worker is refused. The branch stays.
- **Result waits or is blessed:** nothing goes in, for the merge looks at the last answer right before it merges. After a yes to the design was taken back, the next yes is for both.
- **Merged or released:** on the page alone. The first tap shows what goes out and what was built on it. The second writes an urgent issue that takes it out, and is the yes to that. Where others were built on it, the person chooses: these go out too, or a worker repairs it. A version that is out stays out.

### The lock

- `chat_yes: on` in `flow.yaml`, read from the main branch. No `FLOW_CHAT_YES` and no copy of an agent sets it.
- `setup` writes `mcp__flow__chat_yes` and the shell command under `deny` in `.claude/settings.json`. The person takes them out. `setup` puts back each missing line today (`src/node/sessions.js`, line 143): not these while the setting is on.
- Bless, send-back, park and urgent stay denied.
- It is a rule and no wall. Every session writes with the person's account, and could change the record of its own chat. Only an account of their own for the agents would be a wall: another issue.

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| D1 | Are all interfaces named? | yes |  | The tool `chat-yes` with card, words, asked, lines, mark and back; the key `chat` in the record of `src/template/bless.js`; the setting `chat_yes`; two moves in `flow.json`: `yes in the chat` by the dispatcher, `take back` by the person, and by the dispatcher before the merge. |
| D2 | Does it change a contract? | yes |  | `contract/flow.cue`: `waiting` has the mark of the text, and `chat-yes` has an answer of its own. |
| D3 | Which traps could sink the implementation? | yes |  | T1 The form of the record may change: a row with a probe in `src/node/platform.js`, and without it the tool refuses. T2 Known: a message of another session has `textNotTyped: true` and an `origin`. To look up first: a typed one, a spoken one, a pasted part, a tap on a button whose words an agent wrote, and a timer of the agent's own. No sure sign: refused. T3 The issue may be public and the chat is not: only the sentence of the yes goes out, after the privacy check. T4 A second yes to the same text writes nothing. T5 A session's yes from before has no `chat`: the build goes on, the page marks it, and its result comes to the person. T6 SE reads `SE-Blessed` from Git: that line keeps its form, and one line more names the chat. |
| D4 | Will the implementation be trivial? | no |  | It opens a lock, and has a new act and a new setting. |
| D5 | Can the implementation run in an API session? | no |  | It needs a session in which a person types. |
| D7 | Does the module state only things about itself? | yes |  | What counts stands once, in `src/answers.js`. The tool, the page and the merge ask it. |

### Choices

| ID | Choice | Instead of | Why |
| --- | --- | --- | --- |
| CH1 | A tool of its own | The command `bless` for agents | The four locked commands stay locked. |
| CH2 | Only the dispatcher enters a yes | Each session that you talk to | You talk to the dispatcher, and one place is easy to look at. |
| CH3 | A yes works at once | Ten minutes to think it over | You can take it back, also after the merge. |

Bottom line: one new tool, off until you open it, writes your yes with your words.
