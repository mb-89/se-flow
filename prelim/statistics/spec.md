# The tab Statistics, designed anew

Build on `origin/provisional/statistics-git`. Its head is now `92a2ea1`, one commit after `4be4cc9`; read against that one.
The drawing: `/tmp/claude-0/s/380879927047/scratchpad/dash/mock.html`, with SE's real numbers of 23 Dec, 17:52 UTC.

"The battery" of the owner is SE's own word for the run of all checks. So "how long the battery runs" is the row **Check time**.

## 1. What stands on the tab, top to bottom

| Part | Words, as SE shows them today | Opens |
|---|---|---|
| Repositories, update line | as now | - |
| Headline | **No end at this pace**, under it: Without new issues: about 4 Jan | - |
| The sign, only when due | **Clean up: check time** | the row Check time |
| Three numbers | **142** Open, **18** New a day, **13** Finished a day | - |
| Burn-down | Burn-down 23 Dec; Open 142, New 4, Finished 12, Dropped 9 | finger reads a day |
| Row 1 | Waiting for you **123** | the tab List |
| Row 2 | Ready for agents **3** | the tab List |
| Row 3 | Backlog **31** | GitHub's list of them |
| Row 4 | Check time **32 min**, small line; the number is red when the sign stands | chart, slowest jobs, red runs |
| Row 5 | Lines of code **99,323**, small line | chart, biggest file |
| Row 6 | Tests **2,478** | chart, from the second day on |

No other text. Rows keep this order always. The burn-down ends at 736 px on a screen 360 px wide with the sign, and at 698 px without it; a headline of two lines takes 13 px more. A phone's browser bars may cover the strip; the headline, the sign and the numbers always stand on the first screen.
"Clean up" is the one sign, and it stands on the first screen, for it answers "when must we clean up". There is no "Good" and no "Watch": when nothing is due, nothing is said.

## 2. The words that count

- **Plan**: issues with the flow's label (`PACKAGE`), without the backlog label and without the milestone label. All numbers of the burn-down are of the plan.
- **Finished**: closed, with a label of the state `done` in `flow.json` (`se:output-blessed`, `se:accepted`), and not closed as "not planned" or "duplicate". So it has the yes.
- **Dropped**: closed in any other way. A card that was found to be built already is one too.
- **Open** at a day: created by the end of it, not closed by the end of it.
- **The first day**: the day of the oldest issue of the plan. Its issues are the stock we start with: it has no bars and is in no pace.
- **Days are of UTC**, as now. **The last day** is the day of the last click, not today.
- Labels are of now, not of then. A card that goes to the backlog leaves the past of the chart too; one that comes back stands at the day it was made.
  So New does not show what goes straight to the backlog: on 23 Dec 20 cards were made, 16 of them for the backlog. The row Backlog shows that pile.

The labels come from `flow.json` through `src/page/labels.js` and `src/definition.js`. No label stands in the code.

## 3. Burn-down

**Drawn.** The chart of today with one line, Open (accent colour), and a strip of bars under it on the same days.
- New goes up (grey, `--muted`). Finished goes down (green, `--ok`), and below it Dropped (an empty frame).
- One scale for up and down. A bar with 1 is at least 2 px. The strip has 0 and its largest number up and down on the left.
- The last 42 days at most (6.6 px a day at 360 px). A younger plan starts at its first day.
- Title: "Burn-down", and the day read. Under it four columns, always four, so nothing jumps under the finger: Open, New, Finished, Dropped. The first day has "–" for the last three.
- No line into the future, no fan. On SE's history a drawn future was worse than "as many as today" (wrong by 46 to 73 issues against 30 over 50 past days).

**Per day** (`burnDown` in `src/statistics.js`): `{ day, open, new, work, finished, dropped }`. `new` is each issue created that day. `work` is the same without those that were dropped since; only the pace uses it. Check: `open = open of the day before + new - finished - dropped`, always.

**The pace.** Take the last 14 whole days: before the day of the click and after the first day. Let `n` be how many there are.
- Finished a day `F` = sum of `finished` / n. New a day `N` = sum of `work` / n.
- A dropped issue was never work, so it is neither new nor finished here. One clean-up day (105 dropped on 22 Dec) then changes nothing.
  The newest issues had less time to be dropped, so `N` is a little high, never low.
- Shown as a whole number from 10 on, below with one decimal ("2.5", "0.4", "0").

**The headline.** The first line that fits holds:

| Case | Headline | Small line | New and Finished a day |
|---|---|---|---|
| No issue in the plan, ever | none, and no burn-down; the rows stand | | |
| 0 open | Nothing open | | shown if n >= 7 |
| n < 7 | Too early to tell | | not shown |
| nothing finished in the n days | Nothing finished in 14 days (the real n) | | shown |
| fewer than 5 finished in the n days | Too few finished to tell | | shown |
| F - N is under 10% of F | No end at this pace | Without new issues: about `middle` | shown |
| `late` is there, and later than `early` | `early` to `late`, like "30 Dec to 20 Jan" | | shown |
| `late` is `early` | that day, like "30 Dec" | | shown |
| `late` is not there | Not before `early` | | shown |

- If `middle` is not there (more than 366 days), the small line falls away. If `early` is not there, the headline "Not before" is "No end within a year".
- The numbers are older than 7 days: headline and small line are grey (`--muted`). Nothing else changes.
- A repository with 3 issues: "Too early to tell" in the first week, then "Nothing finished" or "Too few finished to tell". It never gets a date from two or three lucky days.

**`early`, `middle` and `late`.** Each coming day is like one of the n past days, each as likely. This can be worked out exactly, with no dice, so the same data always gives the same day.
- `early`: only `-finished` of each day counts. The first day by which the chance of 0 open is 15% or more. It is the best case: no new issue comes.
- `middle`: the same, with 50%. For the small line: a day with a chance of 15% must not stand there alone, for it reads as the day. `142 / 13` on the screen gives the same day by hand.
- `late`: `work - finished` of each day counts. The first day by which the chance is 85% or more. Later than 180 days counts as not there.
- The date is the day of the click plus that number of days.

```js
// ends(open, steps): the chance that nothing is open after 1, 2, ... days. steps: the change of each past day.
function ends(open, steps) {
  const most = open * 4 + 200, by = [];          // a pile over `most` never ends
  let now = new Float64Array(most + 1), done = 0;
  now[open] = 1;
  for (let d = 0; d < 366 && done < 0.999; d += 1) {
    const next = new Float64Array(most + 1);
    for (let s = 1; s <= most; s += 1) if (now[s]) for (const x of steps) {
      if (s + x <= 0) done += now[s] / steps.length; else if (s + x <= most) next[s + x] += now[s] / steps.length;
    }
    now = next; by.push(done);
  }
  return by;
}
const dayAt = (by, share) => { const i = by.findIndex((p) => p >= share - 1e-9); return i < 0 ? null : i + 1; };
```

It takes under 0.2 s for 3,000 open issues here. Work it out once for each draw, not in the page's polls.

Cases for the test, all worked out with this code (`early`, `middle`, `late` in days):

| Open | New each day | Finished each day | early | middle | late |
|---|---|---|---|---|---|
| 20 | 1, 14 times | 3, 14 times | 7 | 7 | 10 |
| 20 | 0 0 0 1 0 0 2 0 0 1 0 0 0 0 | 0 5 0 3 0 0 4 0 1 0 2 0 3 0 | 11 | 16 | 28 |
| 100 | 8, 14 times | 9, 14 times | 12 | 12 | 100 |
| 142 (SE, 15 to 22 Dec) | 0 0 111 4 0 9 20 1 | 0 0 70 20 0 1 1 10 | 6 | 12 | none |

**How sure.** The early end held in 91 to 100% of SE's past days that could be judged, with 14 or 28 days to go by; today there are only 8.
That test is easy to pass, for new issues came. The harder one: did as many issues get finished as were open? With 8 days to go by, `early` held on 28 of 36 past days, and `middle` was off by 0 days in the middle and by 3 days or less in half of the cases; with 14 days, 31 of 38, and 3 days too.
SE's pace leans on one day: 70 of the 102 were finished on 17 Dec. Without that day New is 4.9, Finished 4.6 and `middle` 24 Jan. "No end at this pace" stands either way; the 4 Jan does not. From 1 Jan on that day is out of the 14.
The range from `early` to `late` could not be tested: on all 45 past days with enough data (all issues of SE since 13 Oct, any closing as completed counted) the rule said "No end at this pace", and it was right for 36 of them (half the pile was not gone within 14 days). So the first range that the page shows is a guess with a rule, not a proven one.

**Asked.** The question for the issues that exists, with one field more on a first click: `labels(first:50){nodes{name}}`. About 1.2 KB more. Later clicks ask it already. An issue without the flow's label, or with the backlog or the milestone label, is taken out of what is kept.
**Kept.** For each issue `[created, closed or null, finished]`, as now; `issueOf` gets the labels too.
**No answer.** As now: REST stands behind GraphQL. If both fail, all old numbers stay and the update line says "Not updated: ...".

## 4. Waiting for you, Ready for agents, Backlog

- **Waiting for you** (the words of the list's own queue): open issues of the plan in a state that `flow.json` marks `person` (wait-input, wait-output), parked ones too. SE: 123 of 142. This is the number that says why the pile does not shrink. 70 of the 123 are designs with an open blocker: the person can answer them, but no agent can start them then. The list shows fewer where a card has a problem or was not read yet.
- **Ready for agents**: open issues of the plan with no state, input-blessed or sent-back, with no open blocker and without the with-person label. SE: 3. Near 0, more agents do not help.
- **Backlog**: open issues with the backlog label. SE: 31. No pace counts them, so the row says that the plan is not all.
- **Asked**: nothing. The cockpit holds the open issues. It hands `turn(repo)` into `statistics({...})`, which gives `{ waits, ready, backlog }`, or null while that repository was not read yet. It uses `stateOf`, `labelsOf` and `issue_dependencies_summary.blocked_by`, not `classify`: that one needs comments which this tab does not read.
- **Kept**: the three numbers, taken at the end of a click. So all numbers on the tab are of one moment. Blockers may be up to 30 minutes older, as the cockpit reads them.
- **Tapped**: the tab List opens (`showView('queues')`). Backlog is a link to GitHub's list, `/issues?q=is:issue is:open label:{card} label:{backlog}`: the tab Plan shows one iteration, and none of SE's 31 has one, so it would show none of them. No sign to fold, a "›".
- **No answer**: `turn` gives null: the last three numbers stay; with none kept, the three rows are not there.

## 5. Check time, and the sign "Clean up"

**Number on top**: the median of the green runs on the main branch on the newest day that has one, in whole minutes; under 1 minute "1 min". SE: 32 min.
**Drawn**: a small line, 84 x 28 px, from 0, the last 42 days, a dot at the end. Under 5 days with a number: no line.

**The run times.**
- A run counts when it is a push to the main branch, is completed, and ended `success` (green), or `failure` or `timed_out` (red). All others count for nothing.
- Its minutes: `updated_at - run_started_at`. Over 6 hours: it counts for nothing. Its day: `created_at`.
- The median of an even number is the middle of the two.

**The rule, one function** `cleanUp(days)` in `src/statistics.js`, days oldest first with `{ day, minutes }`; days without a green run are left out:
- over 10 minutes on two of these days, one right after the other in the list: due. One slow day alone, or one run that waited for a machine, is not.
- over 5 minutes on each day with a green run, and the first of these days is 7 days or more before the newest: due.
- 5 minutes or less: not due, and the count starts again.
- Once due, it stays due until a day has 5 or less.

Run over SE's real pushes to main since 12 Nov, it is due 23 to 25 Nov and since 23 Dec, and on no other day (`/tmp/claude-0/s/380879927047/scratchpad/dash/review/rule2.js`). In November trouble with the checks followed.
What the sign means now: on 22 Dec the check got a new job, `real`, on two systems; the old tests still took 3 min. So the jump of that day, 3 to 21 min, is more checking, not decay. From the 22nd to the 23rd the same jobs grew from 3 to 11 min and from 16 to 33. That is what must come down. The rule cannot tell the two apart, and the opened row shows only the newest jobs. It missed 18 Dec and the overhaul of 21 Dec; no measure that was tried saw those. Two cases are few.
se-flow has 5.5 min today and gets no sign: it is over 5 only since the 23rd.
The rule sees one kind of debt, the time that each change costs. It says nothing of the code itself. It goes blind if the check on main starts to leave tests out.

**The sign**: a red triangle with "!" and the words "Clean up: check time", in `--bad`, under the headline, above the three numbers. Without a burn-down it stands above the rows. A tap opens the row Check time and brings it into view; it starts nothing else. The number in the row is `--bad` as long as the sign stands.

**Opened**: the chart of the minutes over the days (`chart.js`; series "Minutes"). Then a list: the jobs of the newest green run, slowest first, at most 5, none under 1 minute, name and minutes, a link to the job. Last line: "Red runs" and "4 of the last 10" (the newest 10 runs that count, or fewer).

**Asked**, by REST with `any: true`. Without it a refusal (403) would make the page forget the token of the repository. All paths under `/repos/{owner}/{name}/actions/`:

| When | Question | Cost on SE, compressed |
|---|---|---|
| no workflow known | `runs?branch={main}&event=push&status=completed&per_page=30`: the workflow whose green runs have the longest median | 9 KB |
| no runs kept | `workflows/{id}/runs?branch={main}&event=push&status=completed&per_page=100` | 63 KB |
| later | the same with `&created=>={last click - 6 h}`, coded for a URL, and its next pages | 1.6 KB for 1 run |
| the newest green run is another one | `runs/{id}/jobs?per_page=100` | 1.4 KB |

- The name of the main branch: one more field, `name`, in `defaultBranchRef` of the question for the commits. It is kept.
- The workflow stays the known one. It is looked for again after a 404, or when its newest run is older than 14 days.
- If the token may not read Actions, try the page itself: SE is public, so it may work. A private repository needs "Actions: Read-only"; the help gets that where it names the permissions of the token.

**Kept**: `check: { branch, workflow, runs: [[id, created, minutes, red]], jobs: { run, list: [[name, minutes, url]] } }`. Runs are joined by id; those over 42 days old go. All else is worked out at the draw.
**No answer**: the old row stays, and the update line says "Check time not updated: ...". No workflow or no run that counts: no row. Only red runs: "–", no sign, and it opens to "Red runs".

## 6. Lines of code, Tests

The numbers, the questions and the count stay as they are. They become rows; the owner's charts open in place, unchanged and over all their days.
- **Lines of code**: code without tests, newest day. Small line as in 5. Opened: the chart with Code and Tests, then "Biggest file: contracts.cue" and its lines, a link to the file. This row never has a sign. (SE 2%; se-flow's `cockpit.js` has 2,911 lines, 15% of its code.)
- **Tests**: the newest number. From the second counted day on it opens to its chart; before, it has nothing behind it and no "›". The small line starts at 5 days.
- **Biggest file**: the sum of a folder gets a fourth value, `[lines, path]` of its largest code file; a folder takes the largest of its own files and its folders. No question more. It is kept with the sums.
- **No answer**: as now: the old numbers end at their day, and the update line says "Lines and tests not updated: ...". Nothing counted yet: the row says "–" and does not open.

## 7. The rows, the click, the device

- A row is a `details` with `name="stat"`, so one is open at a time. At least 48 px high, the whole row is the target. A chart is drawn when its row opens. A tap asks GitHub nothing. After an update the open row stays open.
- `chart()` in `src/page/chart.js` gets one option, `bars: [{ key, name, up }]`. With it each day has a slot, its point stands in the middle, and the strip of 100 px is there. The other charts do not change. The mock holds working code for it.
- Styles: those of the mock under "New". The rest is the page's own. Fits from 320 px on, light and dark.
- For a screen reader, the chart's label has the first and the last day and the four numbers; the triangle is hidden from it, for the words stand beside it.
- **Order of a click**: issues; commits, folders, texts; runs and jobs; `turn`. Each of the three may fail alone, and the others are still asked and kept. The update line names what failed and the first cause: "Lines, tests and check time not updated: the token may not read Actions." Each part names its own permission.
- `SHAPE` goes from 5 to 6. So the next click reads all once more.
- **Weight**, compressed. First click on SE: 1.4 MB as before, plus about 75 KB, so 1.48 MB: under 1.5, but close. The 1.4 MB is the earlier count from a clone; of it the texts of the tests are 0.96 MB (counted again). Second click within the hour: 3 calls, 2 to 4 KB. Next day: the new folders and changed tests, and about 10 KB for the rest. If a real first click is over 1.5 MB, ask 50 runs in place of 100: 30 KB less.

## 8. Where each number is checked

Issues and runs are not in Git. For those the check is a list read once by `gh api`, never the page's own answer.

| Number | How to check it | SE, 23 Dec |
|---|---|---|
| Open, New, Finished, Dropped by day | `gh api --paginate "repos/mb-89/SE/issues?state=all&labels=se:package&per_page=100"`, count by section 2 | table below |
| New and Finished a day, headline | from that table by hand; `ends` with the cases in 3 | 18.1, 12.75, 6, 12, none |
| Waiting, Ready, Backlog | the same list, open ones | 123, 3, 31 |
| Check time by day | `gh api "repos/mb-89/SE/actions/workflows/415916431/runs?branch=main&event=push&status=completed&per_page=100"` | 18 Dec 3.9; 20th 2.8; 21st 3.4; 22nd 21.2; 23rd 31.8 |
| Clean up | the medians since 12 Nov: `/tmp/claude-0/s/380879927047/scratchpad/dash/review/rule2.js` | due 23 to 25 Nov, and from 23 Dec |
| Red, jobs | the same runs; `runs/51366474033/jobs` | 4 of 10; 33, 21, 11 min |
| Lines, tests, biggest file | clone: the last commit of a day of `git log --first-parent`, then `git ls-tree -r` and `git cat-file blob`, counted with `kindOf`, `linesOf`, `testsOf` | 99,323; 94,990; 2,478; 1,979 |

At SE's commit `7a3a7b1f`. `/tmp/claude-0/s/380879927047/scratchpad/dash/design/data.js` works out all of them outside the page, and `/tmp/claude-0/s/380879927047/scratchpad/dash/design/data.json` has them.

| Dec | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 |
|---|---|---|---|---|---|---|---|---|---|---|
| Open | 170 | 170 | 170 | 227 | 216 | 216 | 233 | 273 | 159 | 142 |
| New | (230) | 0 | 0 | 128 | 9 | 0 | 18 | 41 | 1 | 4 |
| of it not dropped | (166) | 0 | 0 | 111 | 4 | 0 | 9 | 20 | 1 | 4 |
| Finished | (59) | 0 | 0 | 70 | 20 | 0 | 1 | 1 | 10 | 12 |
| Dropped | (1) | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 105 | 9 |

**Tests to write** (`test/statistics.test.js`, names begin with `R5.e:`): the three kinds of a closed issue; the sum check on each day; the first day without bars; the table of headlines, one case for each line; the four cases of `ends`; a clean-up day that moves no pace; `cleanUp` with SE's medians, with one day over 10 alone, with 5 to 10 min for 6 and for 7 days, and with a gap; the biggest file through a folder that was not asked again.
**In the page** (`test/page/run.cjs`): the tests that read three charts change; the fake GitHub learns the three questions for Actions; a 403 there leaves the token and the other numbers; a click within the hour asks only issues, commits and runs; a tap on a row asks nothing; nothing goes to the side at 320 and 360 px with each row open.

## 9. Left out, and why

| Left out | Why |
|---|---|
| Line or fan into the future | worse than no line on SE's past |
| Burn-up, percent done | the bars tell the same; always looks like progress |
| Time from start to done, age of open work | all cards began on 14 Dec; says little yet |
| Length of the longest wait | 2 more questions; a mass bless sets it back |
| Who had the turn, by day | needs all label events; the two rows tell today |
| Red runs as a trigger | they come with the trouble, not before; so only in the opened row. SE's 4 of 10 are much, and nobody sees them there without a tap |
| Rework, share of fixes, growth, tests per line | show the clean-up itself, or the wording, or nothing |
| Faults | no label marks them today: "0" would be false comfort. Worth a card |
| Files changed most | 78 at once in SE: points nowhere |
| Copies, long functions, debt ratio | need a clone or a tool; the limits are only habits |
| A battery picture, one score, "Good" | an invented 100%; silence says it better |

## 10. Decided here, open to a no

- The burn-down leads with words, not with a date, because SE has no end now. If no: "4 Jan without new issues" large, "No end with new issues" small.
- "Finished" needs the person's yes. If no: each closing as completed counts, and SE's pace grows by 29% (132 in place of 102 in the 8 days).
- Lines of code and tests are rows that open. If no: full charts again under the rows.
- The limits: 14 days, 7 days, 5 finished, 10%, 42 days, and 7 days over 5 minutes are my judgment. 10 minutes is a common habit, 5 minutes the owner's own target for a small change.

## 11. The new text of R5.e in SPEC.md, from "Statistics (23 Dec" to "by the days of the clicks."

> Statistics shows one repository over its days, and asks GitHub only when the person clicks Update. First the burn-down: the open issues of the plan, and for each day the new, the finished and the dropped ones; over it the day we arrive, as a range that counts new issues, or that there is no end at this pace. Finished has the person's yes; a dropped issue is in no pace. Then what waits for the person, what agents can start, what lies in the backlog, how long the check on the main branch takes, the lines of code and the number of tests. Code is what people of the project write to run, so documents, pages, generated and foreign files are left out; it is read at the last commit of each day, and the tests are counted for the day of a click. One sign, "Clean up", stands under the headline when that check takes too long: over 10 minutes on two days, or over 5 for a week, until a day has 5 or less. All numbers stay on the device, never in Git. A click loads only what these need.

The sentences after it, on how GitHub counts lines, stay.

**Not in this build**: the same `cleanUp` behind the command `retro`, in place of SE's "every third retro", which never counted on main. That is a card of its own, after this one.
