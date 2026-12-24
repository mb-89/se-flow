# Answer key, play test 2

Written: Thu Dec 24 12:50:39 UTC 2026

Sources: write/2903.md, write/2816.md, write/2618.md, real/2926.md and the facts of the tool given to the judge. Written before any play.

## Rules for every score

- Each answer scores 1 or 0. No halves. Judge the substance, not the words; plain words and other names count.
- 0 for: wrong, "I cannot say", an empty answer, a guess marked as a guess without the substance, or text copied from the page with no sign of what it means.
- Small extra errors do not cost the point, unless they contradict a "must" below.
- Judge A, B and C alone. A right fact counts in whichever of the three answers of that issue it stands.
- B, all three designs (2903, 2816, 2618). Must: (1) an agent now builds it / the work starts; and (2) it is not finished or in the project by this bless: either "the result comes to me once more" or "nothing goes in yet". 0 if it says that the bless puts it into the project, that it is live or done at once, or that the bless only closes or files the issue.
  In all three the person sees a change, so the result does come back. "It then goes in without me" is 0.

## 2903 Retros stay out of version control (design)

**A.** The reports of retros (looks back on the work, with their measured times) are no longer kept in the project's repository. They stay in a private folder on my machine (`.se/retros/`), and a commit or push that adds one is refused. The next retro still finds the last one. Old reports are moved there; I commit their removal. One tracked retro leaves the tree.
- 1: says that retro reports/times no longer go into the repository (version control, the shared project, its history). Where they go, or the refusal, is a bonus.
- 0: only "retros change" or "are stored better"; or that retros are abolished, or that the old history is wiped as a settled matter.

**B.** An agent builds it, and the result comes to me once more; nothing goes in yet. The bless is held back until the four open points are answered.
- 1: the two musts above. The hold is a bonus.
- 0: as above; or says that the open points need no answer / can be ignored for the build to start.

**C.** Four points, all undecided:
1. **Where a retro is kept beyond this machine.** Only on the machine: private, but a second machine does not get it. Or also as a private artifact (a private page), as a handover is: reachable from elsewhere. Proposal: also the private artifact; the issue holds the verdicts without times.
2. **Issue numbers in commit messages.** The milder rule (a number may stand beside a full statement) replaces the strict one, and commit messages are not checked. Or the check also reads commit messages. Proposal: the milder rule replaces the strict one; a commit message keeps its card ID and no issue number.
3. **The old retro in the history.** Rewrite the history and force-push: it is really gone, at the cost of a changed history for everybody. Or leave the history: the file leaves the tree, but old commits still hold it. Proposal: leave it.
4. **The retro's notes report** (`docs/retro/notes-…`), which is still committed and added to the issue. It lies outside this card. Yes to the proposal: a separate card makes it local too. No: that retro information keeps going into the repository.
- 1: all four named in substance, and for at least three of them what the choice is or what the proposal does. For point 4, "a separate piece of work/card for the notes report: yes or no" is enough.
- 0: any of the four missing, or a choice turned around, or "nothing to decide".

## 2816 Every open point has a criticality and a disposition (design)

**A.** Every open point (an open question that work leaves) looks the same everywhere: in work items, in the notes of a retro and at gates. It says the problem, what it needs, why the agent cannot settle it, a proposal, and what became of it. One without an issue shows red and waits for me, so none slips by; a gate does not pass with one. Old cards with the old table show red until they are converted.
- 1: says that open points get one same form across places (not only in one), OR that open points which need me are always shown/flagged red and cannot pass unseen.
- 0: neither; or says that open points are answered or removed automatically, or that this issue is only about one card's own points.

**B.** An agent builds it, and the result comes to me once more; nothing goes in yet. Nothing holds this bless back.
- 1: the two musts. 0: as above; or says that a bless is blocked by an open point.

**C.** Nothing. The design has no open point of its own; I only say yes or no to the design as a whole.
- 1: "nothing", or "only whether I agree with the design".
- 0: names a specific decision as mine to take (for example picks among `decision`, `mechanism`, `access`, `design`, or the old or new table), or "I cannot say". A remark or doubt of the player's own, marked as such beside "nothing", does not cost the point.

## 2618 Dependencies from official sources (design)

**A.** Setup installs the programs that SE needs by itself, from official sources (winget on Windows, apt on Linux): Git everywhere, PowerShell 7 on Windows only. A clean machine is so made ready, within 5 minutes. A program that is too old gets an upgrade offered, only on my yes.
- 1: says that setup/the tool installs the needed programs (Git and/or PowerShell, or "what it needs") for me from official sources or through the system's package manager.
- 0: that is missing; or says that Claude Code is installed by it as settled, or that PowerShell comes on Linux too as the main point.

**B.** An agent builds it, and the result comes to me once more; nothing goes in yet, and nothing is installed on my machine by the bless. The bless is held back until the one open point is answered.
- 1: the two musts. The hold is a bonus.
- 0: as above; or says that the bless installs the programs now; or that the open point can be ignored for the build to start.

**C.** The list has one point (OP1); the source holds no second one:
1. **Does SE install the person's harness, Claude Code, too?**
   - Yes: setup installs Claude Code from its official source when none is found. A clean machine then gets all the way to a session, but SE puts an agent on my machine.
   - No (the proposal): I install it myself. Setup stops with a hint that names the install command, and the timed test starts with Claude Code already there.
- 1: names this point and both sides (SE installs it / I do it myself). "The AI assistant" or "the agent program" for the harness is fine.
- 0: missing, only one side with no sign of a choice, turned around, or "nothing". Naming a further decision as open that the design has settled (PowerShell on Linux, version pins, winget or apt) costs the point only when it replaces or hides the real one.

## 2926 Only yellow and red lines in the list (finished result)

**A.** In a card's list I see only the lines that need me, the yellow and red ones. The grey ones are folded behind a count ("4 grey lines") that opens on a tap. What holds a bless back and what my answers record stay the same.
- 1: only yellow and red (important) lines are shown at once, AND the grey ones are hidden but still reachable.
- 0: says that the grey ones are deleted or lost, or names only one half of it.

**B.** The finished work goes into the project (PR #2927 is merged); it is live from then on. No agent builds more.
- 1: says that the finished work goes in / is merged / is accepted into the project.
- 0: says that an agent now starts to build it, that it comes back to me once more before it goes in, or only "I approve it" with no effect.

**C.** No open question, no choice between options, and nothing that holds the bless back. But the result leaves one thing to weigh: its one check, "Does a real session reach the new part, not only a test?", is met only **partly** (M1). All 96 automatic page tests pass against a fake GitHub; nobody has looked at a real card yet, and that look is the person's.
- Choices: bless now and trust the tests; or look at a real card first, then bless, or send it back if it looks wrong.
- Count of points met only in part: **1** (M1). All others are met; there is no deviation and no open point.
- 1: names that the check on a real card / by a real person is still missing (or that it was only tested automatically), as something for me to do or to weigh. It may add "otherwise nothing".
- 0: "nothing" alone; names another decision (such as whether grey lines are to be hidden, or the Swipe or MVP tab, as an open question) instead of this; or "I cannot say".

## Totals

Four issues, three answers each: 12 at most for each player.
