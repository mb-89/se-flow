---
template: work-item
template_version: 2
kind: page
element: Cockpit
serves: ["R5.e", "R5.d"]
blocked_by: []
where: ["src/statistics.js", "src/page/statistics.js", "src/page/chart.js", "src/page/cockpit.js", "src/page/labels.js", "src/page/index.html", "SPEC.md", "test/statistics.test.js", "test/page/"]
refs: ["The person, 23 Dec: when are we finished, and when do we have to clean up"]
inherited: []
guidance: [work agent, cockpit house style, JavaScript in se-flow]
design_api: false
design_trivial: false
implementation_api: false
implementation_trivial: false
estimate_min: 480
---
# The tab Statistics says when we arrive and when to clean up

## Versions

| Version | Date | Event | By | What changed |
| --- | --- | --- | --- | --- |
| v1 | 2026-12-23 | Card |  | Built before your look |

## Overview

Goal: you open one tab and see when the work of a repository ends, who has to act, and when you have to clean up.

What you will see, from top to bottom:

- **The end.** A day or a range of days, or "No end at this pace". For SE it says so today, and "Without new issues: about 4 Jan".
- **Clean up: check time**, in red, only when it is due.
- **The burn-down**: the open issues, and for each day the new, the finished and the dropped ones.
- **Rows**: what waits for you, what is ready for agents, the backlog, the check time, the lines of code, the size and the tests. The last four open to their details.

The page asks GitHub only when you tap Update; the row Size asks for its list when you open it. The numbers stay on your device. Nothing goes into Git.

Outcome: one tap tells you when a repository arrives and what holds it up.

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| O1 | Is it one thing? | yes |  | A tab says when the plan ends, with what may hold it up. |
| O2 | Which checks show it is done? | yes |  | R5.e: "the tab says when we arrive, whose turn it is and when to clean up", "the headline says when we arrive, and nothing where nobody can know", "Clean up is due over 10 minutes on two days, or over 5 for a week", "Size is what GitHub says the repository takes", "random histories, with clicks in between, count as the texts do". R5.d: "Statistics fits a phone of 320 px with each row open, in light and dark". |
| O3 | Do the run flags follow the criteria? | yes |  | The look is yours and the page tests need a browser, so no API session. Not trivial: the rules for the end and for the sign were open. |

Bottom line: when do we arrive, who has to act, and when do we clean up, on one screen.

## Design

**The end.** The pace is that of the last 14 whole days. Each day to come is like one of these days, each as likely, so the same numbers give the same answer. The range counts new issues.
Finished means closed with your yes. An issue that was closed in any other way was dropped, and changes no pace. With less than a week of days, or fewer than 5 finished issues, the page gives no day.

**The sign.** The check on the main branch costs time with each change. The sign comes when it takes over 10 minutes on two of its days, one after the other, or over 5 for a week. It goes when a day has 5 or less.

**Where the numbers come from.** The issues with their times. The last commit of each day, with the lines that GitHub counts; a folder that another day had is not asked again. The texts of the tests of the newest day. The runs of the check. GitHub's own number for the size.

**When something fails.** The other numbers go on, the old ones of that part stay, and one short line says why.

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| D1 | Are all interfaces named? | yes |  | GitHub's GraphQL for issues, size, commits, folders and texts; its REST for the runs and jobs of Actions, the list of files behind Size, a single big text, and the issues while GraphQL refuses them; the saved numbers of the page, by repository. |
| D2 | Does it change a contract? | no |  | No command, no setting and no file is new. |
| D3 | Which traps could sink the implementation? | yes |  | A token without a right to Actions: that part fails alone, and the token keeps its place. A question that is too big: the page halves it. A click that asks too much: it ends after 400 questions, with 20 more for the check. GitHub may count one line more in each file: the texts that were read tell that. |
| D4 | Will the implementation be trivial? | no |  | The rules and the way to count are new. |
| D5 | Can the implementation run in an API session? | no |  | The page tests need a browser. |
| D6 | Is there a mockup? | yes |  | `prelim/statistics/mock.html` on the branch provisional/statistics-spec; the built page is on provisional/statistics-shots. |
| D7 | Does the module state only things about itself? | yes |  | `src/statistics.js` holds the rules and the counting; the page and the tests read them there. |

### Choices

| ID | Choice | Instead of | Why |
| --- | --- | --- | --- |
| CH1 | Words lead: "No end at this pace". | "About 4 Jan" large. | In SE more comes in than goes out, so a day would promise too much. |
| CH2 | Finished needs your yes. | Each issue closed as completed. | Work that nobody accepted would count. SE's pace would be 29 % higher. |
| CH3 | The check time is the one sign to clean up. | A score of several numbers. | On SE's past it came before the trouble in November. The other numbers that were tried did not. |
| CH4 | The lines and the tests are rows that open. | Full charts below each other. | The first screen is for the plan. |
| CH5 | The number of tests is counted for the day of a click. | For each day of the past. | Only this number needs texts: 0.9 MB for SE today, 2.9 MB for all days. |
| CH6 | The page reads Git by itself. | A file of numbers in Git. | You do not want statistics in version control. |

### Open points

| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |
| --- | --- | --- | --- | --- | --- | --- |

Bottom line: a pace from the last 14 days, one sign, and only numbers on the device.

## Implementation

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| M1 | Does a real session reach the new part, not only a test? | partly | ! | Met: the page in a browser with SE's real history, issues and runs behind a stand-in for GitHub; all numbers equal a count from a clone and from lists of `gh`. Missing: a click on the real GitHub, for GraphQL is closed to agents; your first click is the first try. |

**How it was checked.** For SE on 23 December: open 142, new 18 and finished 13 a day; 123 wait for you, 3 are ready, 31 lie in the backlog; the check takes 32 minutes; 99,323 lines of code, 2,478 tests, 84 MB. The lines equal the clone on all 15 days, and 45 random histories count right.

**What a tap loads for SE**, compressed: the first one 1.4 MB, another one within the hour about 5 KB. The list behind Size is 70 KB, once for a commit.

### Choices

| ID | Choice | Instead of | Why |
| --- | --- | --- | --- |
| CH7 | A test is a line that begins one in the language of its file. | A run of all tests. | A page cannot run them. |
| CH8 | Where GitHub gives no issues at all, the click ends and all old numbers stay. | The other parts are asked still. | A burn-down of old issues would reach to today. |
| CH9 | Folders of the first two levels, and the five largest files. | A tree to open. | Ten lines tell what takes the room. |

### Deviations

| ID | Deviation | Why |
| --- | --- | --- |

### Open points

| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |
| --- | --- | --- | --- | --- | --- | --- |

Bottom line: all numbers are right on SE's real data, and the real GitHub is still to be tried.

## Field report

| ID | Question | ! | Answer |
| --- | --- | --- | --- |
| F1 | Where did your time go? |  | Work: the rules on SE's real history, the counting, the page and its tests. Lost: earlier ways to get the numbers. |
| F2 | What did you decide without a person, and how sure are you? |  | CH1 medium; CH2 high; CH3 medium, two cases are few; CH4 medium; CH5 high; CH6 high, it is your word; CH7 medium; CH8 medium; CH9 medium. |
| F3 | Was the autonomy right for this package? |  | Yes for the counting. The look and the limits of the sign need your eye. |
| F4 | What went badly, each with its moment in the log? |  | The first version read all changes, 52 MB for SE. The second one kept a file in Git, which you did not want. The third one loaded 5.6 MB, and a stand-in hid that it would not have worked on the real GitHub; the review found it. |
| F5 | What took the longest, and why? |  | The way to count without a clone: GitHub gives the lines only through GraphQL. |
| F6 | Which tool did you wish for, and where does it belong? |  | A real answer of GraphQL to test against, in `test/fixtures/`. |
| F7 | Which rule, prompt or tool made a bad output, and what change stops it? |  | A stand-in that was written from the documentation alone. Hold each of its answers against a real one where that is allowed. |
| F8 | Start, stop, keep, more, less. |  | Start: ask how much a click may load before building. Keep: a drawing with real numbers before the build. |
| F9 | Anything else? |  | The range of days could not be tested: SE never had a pace that ends. The first one that you see is a rule, not a proof. |

Bottom line: a drawing on real numbers made the last build quick; the first ones went without.
