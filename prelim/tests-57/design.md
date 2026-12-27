# DRAFT: Design of #57, only the tests that a change touches run

This is a draft for the person. Nothing here is blessed. The build on this branch is provisional.

## Design

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| D1 | Are all interfaces named? | yes | | `npm test [-- <file or folder>]`, `node run-tests.js --case "<part of a name>"`, `node run-tests.js --list`, `node run-tests.js --every`, the variable `FLOW_TESTS_BASE`. Inside: `changeOf`, `releaseOf`, `select` and `named` of `touched.js`; `read` and `bound` of `names.js` |
| D2 | Does it change a contract? | yes | | no: `contract/flow.cue` stays as it is |
| D3 | Which traps could sink the implementation? | partly | ! | Met: a deleted source, a push to main, a shallow clone, a start of node with no file (it would run every test). Missing: a change of the page goes nearly untested into main (OP1) |
| D4 | Will the implementation be trivial? | no | | all sources end in one file |
| D5 | Can the implementation run in an API session? | yes | | nothing |
| D7 | Does the module state only things about itself? | yes | | it reads what a test reaches from the test itself; only the name of the page's test file stands in it |

### What it does

A test runs only where you ask for it and the change is proven to reach it. Proof is one of three:

1. The test file changed.
2. It loads the changed file with `require('./x')`, over any number of files.
3. It names the changed file, or its folder: `path.join(__dirname, 'fixtures', 'x.md')`.

The change is what differs from the merge base with main, also what is not committed. Each test that did not run
stands in the log with its reason. Each changed file that no test is proven to reach stands there too.

The page's tests are one file with 364 cases. There each case is tied by itself: by its own text, and by the helpers and files
that it uses. So a change of one case runs that case and not 8 minutes of others.

### Which names a case uses

**What went wrong.** A helper got a parameter with a default, `f = null`. The runner searched the text with patterns. It took `f` for a name of the
file, and `f` stands nearly everywhere. So it chose all 339 cases and started them.

**Now** `names.js` reads the words, the brackets and the scopes. Only what stands at the top of the file is a name of it. A use counts only where no
inner name hides it. With that helper the choice is the 6 cases that use it. (339 and 340 count the same file: the second case of a loop was not seen before.)

Taken wrongly for a name of the file, or for a use of one:

- a parameter with a default, taken apart, or after `...`; a variable of a function, a loop or a catch; a function in a function
- a key, a method, a member of a class, a label, the own name of a function
- a word in a text, a comment or a pattern; the key of what is taken apart

Missed, though it was a real use or a real change:

- the second case in a loop; a helper after `...`; the second statement of a line
- a helper that the change took away; a part of every case that it took away

A comment and a space are no change any more. For whole files, `require` and `path.join` in a comment or a text count no more. On the last 20 commits this
changes no choice of a whole file.

**How sure.** On the 297 script files of se-flow, and on 962 files of other packages, `names.js` finds the same names and the same uses as the parser inside node. That
was a check by hand and is no test, for node does not offer its parser. A file that `names.js` cannot read is refused with its line.

**What stays rough:**

- Two names in one statement, `const A = 1, B = 2;`, are one part. A change of `A` runs the users of `B` too.
- A function that runs in the browser, `page.evaluate(() => open())`, may mean the `open` of the browser. The runner takes it for the helper `open`.
- A folder with a variable, `path.join(DIR, f)`, still names each file of it that stands in quotes anywhere in the test file.

### The brake

The runner prints its choice first. Where more than a tenth of the page's cases would start, it starts nothing, also no other test. It ends as a failure, and says how
many, why, and the ways on. It counts what node would start by the names, not only what it chose. A case in a loop counts once.

- `--list` shows the whole choice, and says that a run would be refused.
- `--case "<part of a name>"` runs single cases, touched or not. Before, workers called `run()` of `run-tests.js` for this. That call still goes round the brake: a test
  needs it, and `CLAUDE.md` forbids it.
- The refusal gives the command that runs the other tests that the change reaches.
- Only `--every` in a release is free of it. The share stands in `run-tests.js`, as `MOST`.

What the last 20 commits of main would have hit (c5176f3 back to ea7735e, each against the one before):

| Page cases chosen | Commits | At a tenth |
| --- | --- | --- |
| 0 to 6 | 13 | run |
| 10 of 340 (3 %) | 1: c5176f3 | runs |
| 31 of 328 (9 %) | 1: f1d2e83, for `answers.js` and `card.js` | runs |
| all, 315 to 333 | 5: 907e6a3, f87227b, 7f72c71, 204ba9f, ea7735e | nothing starts |

Before, 7 of the 20 chose all of them: c5176f3 and f1d2e83 did so by mistake. The other 5 are true by the rule: they change `flow.json`, or the fake GitHub, which every
case loads. There the brake makes the worker choose by hand (OP11).

### What cannot be tied

40 of the 92 test files, and nearly all page cases, run the built `flow.html`. All 182 sources are in that file. Nothing in such a
test says which source it uses. Most of the 40 are also tied to the sources that they load themselves; the rest of what they check
is not tied. `smoke.test.js` and `by-hand.test.js` load no source but `flow.json`, so nearly no change runs them.

**A change in `src/page/` runs 3 of the page cases** (T1, T64, T92): the page opens from disk and asks no other host, its words, its size. They do not
show that a button works. What is to change that is the design of the modules, below.

**A change in `src/node/` or a shared module is the other way round.** It reaches most tests, since each test loads the whole
chain. `rehearsal.test.js` alone takes 426 of the 852 seconds of all other tests, and 49 of the 182 sources reach it.

### The last 20 commits of main

The times are the sums over the tests, from GitHub's check of 552c821 on 27 December. The whole battery has 1326 s of tests:
852 s in the `tests` job and 474 s in the `page` job. The two jobs ran side by side and took 9 minutes. The page column counts cases.

| Commit | Changed files | In src/page | Test files | Page cases | Seconds of tests |
| --- | --- | --- | --- | --- | --- |
| 552c821 | 2 | 1 | 5 of 92 | 7 of 364 | 6 |
| 2f36f4d | 1 | 0 | 1 of 92 | 1 of 364 | 1 |
| f1d2e83 | 16 | 1 | 73 of 92 | 360 of 364 | 1313 |
| 49c648a | 2 | 1 | 5 of 92 | 4 of 364 | 5 |
| f87227b | 91 | 2 | 82 of 92 | 354 of 364 | 1312 |
| d60e974 | 4 | 2 | 5 of 91 | 5 of 364 | 11 |
| 5fa99b7 | 8 | 5 | 5 of 91 | 6 of 364 | 12 |
| 46d48f0 | 9 | 0 | 69 of 91 | 8 of 364 | 847 |
| 589f7a5 | 8 | 0 | 62 of 91 | 7 of 364 | 834 |
| 7f72c71 | 6 | 0 | 81 of 91 | 326 of 364 | 1250 |
| 35a2d96 | 13 | 0 | 55 of 91 | 3 of 364 | 826 |
| e5758d4 | 7 | 0 | 61 of 90 | 7 of 364 | 834 |
| 5fa9591 | 8 | 0 | 46 of 89 | 3 of 364 | 834 |
| a792fce | 37 | 1 | 54 of 89 | 4 of 364 | 837 |
| 204ba9f | 18 | 1 | 78 of 88 | 326 of 364 | 1245 |
| 5e498ca | 1 | 1 | 6 of 89 | 3 of 364 | 3 |
| ea7735e | 18 | 1 | 79 of 89 | 326 of 364 | 1245 |
| dcb9cd3 | 7 | 0 | 49 of 88 | 3 of 364 | 404 |
| d9bdeed | 1 | 0 | 1 of 88 | 1 of 364 | 1 |
| 61ee398 | 0 | 0 | 0 of 88 | 0 of 364 | 0 |

- 8 of 20 need 12 s or less. They change the page, a test or a text, or nothing.
- 11 of 20 need more than 800 s, for they change a core module. There the wait stays at about 7 to 9 minutes.
- Over all 20: 11820 s in place of about 26500 s.

### Choices

| ID | Choice | Instead of | Why |
| --- | --- | --- | --- |
| C1 | What a test reaches is read from the test at each run | a list by hand | A list grows old, and nobody sees it |
| C2 | A run of `flow.html` alone is no proof | it reaches every source | That would run the battery at each change |
| C3 | The page's tests are tied by case | by file | By file, one changed helper module runs all 364 |
| C5 | Names are read by scope, with a small reader of our own | patterns; the parser inside node; a library | Patterns took parameters for names. Node does not offer its parser. se-flow takes no dependency |
| C6 | Too large a choice is a failure | a warning; run the first tenth | A warning is not read before the start. A part of the choice would look green |
| C4 | The start on Windows and the examples of the contract always run | they follow the rule too | They are no test files, and take 31 s and 2 s |

### The modules of the page (OP1): a provisional design, nothing of it is built

**The goal.** Each part of the page is a module with a test of its own. The test loads the module, not the built `flow.html`. Then `require()` proves the
reach, as it does for any other source. A change of the Bless code runs the tests of Bless, and no list and no recording is needed.

**Where we are.** The page has 27 script files. 8 have a test that loads them: `chart`, `done`, `links`, `order`, `outbox`, `query`, `repo-setup`
and `trace`. `cockpit.js` has none, and 3297 lines. All but the first 48 are one closure: 425 functions, values and listeners that see each other.

**Learned from a trial that is taken out again.** For 12 page cases Chromium wrote down which functions they ran. A break of Bless reached 2 of them, of
Send back 3, of the outbox 5, and each break turned at least one red. But most changes of the page reach nearly every case: of the last 22 commits 13 touch
`src/page/`, and 12 of these reached 10 or more of the 12 cases. So such ties cannot take the place of the cut below.

#### The parts, and their order

The cases are counted from their text: 333 texts, which give 369 cases today, for some stand in a loop (364 in the older count above). "Move" means: what the case checks
can be checked on the module alone. **How sure:** I sorted by the name and the calls of each case, and read 8 of them whole. Take each number as right to about a third.

| # | Part | Cut out of | Lines today | Cases that move | What stands in the way |
| --- | --- | --- | --- | --- | --- |
| 1 | Bless, with the lines of a review | `cockpit.js` | 180 | 10 | The rule when Bless waits stands twice, for the list and for MVP |
| 2 | Send back, then Park | `cockpit.js` | in 1 | 2 | Shares its way with Bless. Most of its cases check the comment box too |
| 3 | The outbox and the sending | `cockpit.js`; `outbox.js` stays | 170 | 51 | It tells the page of a result in 5 ways: the banner, the row, MVP, the box "changed somewhere else", a new draw |
| 4 | Parts that are modules already: statistics, list, road, trace, flow page, dictation, taps | nothing | 0 | 75 | Only their tests are missing. `dictate.js` and `table.js` need the browser as soon as they load |
| 5 | Which state a card has, and the order | `cockpit.js` | 145 | 25 | `overrides` and `proof`: seven and eight places write them |
| 6 | The text of a card: ticket, sections, versions, review | `cockpit.js` | 410 | 22 | The cleaning of foreign HTML needs a real browser |
| 7 | Asking GitHub: tokens, limits; then the reading and the polls | `cockpit.js` | 130 and 330 | 28 | The reading touches 57 names outside it, and writes 16 of them |
| 8 | The rows of the list | `cockpit.js` | 350 | 11 | Focus and typed text must stay over a new draw |
| 9 | MVP | `cockpit.js` | 200 | 14 | 13 loose variables hold what is on the screen |
| 10 | The facts of the Plan | `cockpit.js` | 180 | 16 | They need the order (5) |
| 11 | Repositories, setup, settings, first use | `cockpit.js` | 340 | 16 | Many small listeners |
| 12 | The saved copy | `cockpit.js` | 175 | 11 | It fills the variables of nearly every other part. So it comes last |

Together 281 of 369 cases move, 255 of the 333 texts. 78 texts stay for now: 16 of them for good, see below. The other 62 check two parts at once. The issue
that cuts the second of the two parts splits them.

Part 4 needs no cut and gives the most. It can go beside the first three.

#### How a module gets what it needs

It gets it as an argument, as `makeOutbox({ read, write, now, send, ... })`, `statistics({ $, el, gh, ... })` and `roadMap({ el, facts, ... })` do today. A test gives
its own.

| From outside | How it comes in | In the test |
| --- | --- | --- |
| The DOM | An element to draw in, and `el` | A decision needs none. A drawing runs in Chromium with this module alone (OP8) |
| GitHub | `gh(path, options)` | The fake GitHub that the page cases use, or a function |
| The store | `read` and `write` | An object |
| The clock | `now` | A number |
| The state of the page | A question, like `card(key)`; and a call for "something changed" | A function |

**So a change stays small.** Only what a module loads itself counts as reached. What it gets as an argument does not. So the test of MVP does not run when the inside of Bless
changes. The price: that both fit together is then checked by the whole page alone.

#### Bless, checked against the code

All lines are of `src/page/cockpit.js`.

| Today | Lines | Reads from outside | Writes outside | Goes to |
| --- | --- | --- | --- | --- |
| `lineState`, `linesOf` | 1470-1483 | nothing | nothing | `lines.js`, which owns `lineState` |
| `reviewed`, `wiLines` | 1485-1489 | `labelsOf`, `recordsOf`, `repoOfKey` | nothing | `lines.js`. It gets the labels and the records as arguments |
| `isDecision`, `otherOf` | 1491-1492 | `isProvisional` | nothing | `lines.js` |
| `waitText`, `wiBlockers` | 1494-1502 | the four above | nothing | `lines.js` |
| `lineOpts` | 2397-2410 | the same | nothing | `lines.js` |
| `UNSEEN`, and the rule when Bless waits | 2272, in `drawActs` 2273-2319, in `swActs` 2626-2634, in `swAct` 2693-2697 | `opened`, `swNow`, the row's `data-loaded` | the button, its title, a message | `acts/bless.js`: one answer, "it waits, and why". The two places that draw ask it |
| `answer`: what the person gave becomes an answer | 2413-2466 | `reading`, `me` by `writeBlock`, `swNow`, `drawn`, `opened`, `issues`, `ensureRead`, `tabOf`, `extractSummary`, the text field | `opened`, `reading`, a message, the comment box | `acts/answer.js`, shared with Send back: it gives a refusal, a question, or the entry for the outbox |
| `answer`: what the screen does then | 2467-2494 | `itemEls`, `waitingRows`, `swTop`, `builtOn`, `inSight` | the fold, the scroll, the focus, `opened`, MVP by `swGo` | It stays, and goes with the rows (8) and MVP (9) |
| `AFTER`, `waitLabel`, `planOf` | 112-113, 2725-2736 | the labels | nothing | each act its own line of it |
| `move`, `ownProof` | 2737-2742 | `me` | `overrides`, `proof` | It stays until 5 |

What one act is stands in eight places today: `AFTER` (112), `LINE_ACT` (1473), the buttons (2298), `HUMAN` (2393), the arrow keys (2721), `planOf` (2731), `NO_RECORD`
(2744) and the names that the outbox takes (2749). Afterwards `acts/bless.js` says it once: its name, its words, its key, when it waits, what it writes.

Three issues for this part: the lines; then the acts Bless, Send back and Park with what they say of themselves; then `answer`. The trial shows that this code runs where it should: of the 12 cases, T80, T82, T88 and
"no network" ran `answer` and `lineOpts`, and no other did.

#### How cockpit.js is cut

It shares 71 variables that its functions set or change. The most used, and who owns each afterwards:

| Variable | Used by | Written by | Owner afterwards |
| --- | --- | --- | --- |
| `issues` | 43 | 7 | the cards (5) |
| `opened`, the text that the person reads | 19 | 10 | the text of a card (6) |
| `overrides`, `proof` | 12, 11 | 7, 8 | the cards (5) |
| `outbox`, `results` | 13, 4 | 1, 2 | the sending (3) |
| `itemEls` | 12 | 3 | the rows (8) |
| `swTop` and 12 more of MVP | 12 | 1 | MVP (9) |
| `lineState` | 6 | 4 | the lines (1) |
| `pausedUntil`, the tokens, `me` | 8, 9 | 1, 5 | asking GitHub (7) |
| `ccache`, `notes`, `deps`, `outs`, `far`, `miles`, `traces` | 4 to 10 | 1 to 5 | the reading (7) |

- **An owner alone writes.** The others ask it, or tell it what happened: `cards.answered(key, entry)`, not `overrides.set(...)`.
- **One cut is one owner.** First the new module takes the variable and its functions. `cockpit.js` keeps calling them by their old names. Then the next issue follows. So the page stays as
  it is for the person after each step.
- **At the end** `cockpit.js` makes the modules, gives each what it needs, and starts them. The order of the start stays there.

#### Few things that everybody touches

The rule: a module brings what it defines, and it gets collected. A library is the exception, and matters to its users only when its interface changes.

| What | Today | Afterwards |
| --- | --- | --- |
| The acts | eight places | each act brings its own, and it gets collected (OP9) |
| The tabs | `showView`, `openView` and `START_VIEW` name each | each view brings its name, its element and `show` |
| The saved copy | `restore` and "Clear cache" fill or empty the variables of others | each owner brings `save` and `take` |
| What was typed and not sent | `keepTyped` reads the rows, MVP and the lines | each brings its own |
| The layout | about 560 lines of style in `index.html` | each module brings its style beside its script, and the build collects it |

Where it does not hold:

- The order of the cards, `src/engine.js` and the labels are libraries: MVP, the list and the Plan must agree.
- The runner does not know an interface. A change inside a library reaches each test that loads it. Only passing it as an argument avoids that.
- The head that floats, what lies over what, and the order of the start concern all parts at once.
- What collects the parts must not become one more file that everybody touches (OP9).

#### What stays for the whole page

These 16 texts, 20 cases, run on the built file in a real browser. The release runs them, as it runs every test:

T1 (opens from disk, asks no other host); R9.a (alone in an empty folder); T92 (the size); T79 (opens on MVP at every size); T80 (Bless on MVP and in a row write
the same); T36 (a reload draws the saved state); R5.l no network (Bless and Send back survive a restart and go out once); R5.l in a tunnel; R5.n, three
cases (opens with no network); R5.x Answer opens MVP; R5.t whatever moves the page; R5.d the page says issue; "no view needs a sideways scroll"; R5.d each tab can be read in light and dark.

**The look** (`look.css`, `tokens.css`, `index.html`):

- A module test in Chromium can load the look too. Then it can prove for its part: the contrast of the words, the size of the buttons, no sideways scroll. It names the files of the look, so a change
  of the look runs each such test. That is proven, but it is many tests.
- Only the whole page shows that the parts fit beside and over each other.
- That it looks good, no test says. A person looks.

#### What is untested until the last cut

- A change of `cockpit.js`, of the look, or of a page file with no test of its own runs three page cases: T1, T64 and T92. They do not show that a button works. The log names the file, and the
  cases that did not run.
- Each cut changes `cockpit.js`. Its new test shows that the module works. Nothing shows before a release that the page still uses it rightly (OP10).
- A break of the Bless button goes unseen into main until part 1 is done. After it, a break of the rule is seen, and a button that is not wired is not.

### Open points

| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| OP1 | How a change of the page gets tested before a release: `modules with a test each` \| `the rule as it is` | You said no to a fixed set and to kept recordings. By the plain rule 3 page cases run | person | It is many issues of work | `modules with a test each`, in the order above: Bless, Send back and the outbox first | |
| OP2 | What is the release branch: `the branch release, then the tag` \| `the tag only` | se-flow has no release branch. With the tag only, the first red test shows after the tag is out | person | It changes how you release | `the branch release, then the tag`: you push main to `release`, every test runs, then you tag that commit. It is built so; the tag runs them again | |
| OP3 | What may start by the green of `check` on main: `as today` \| `only after a release` \| `nothing` | Since 27 December `check` on main runs no test, so its green says nothing about the code. The merge of a blessed result and the page's dev address still start by it. This branch leaves that as it is | person | It decides what goes into main, and to your phone, without a test | `as today` until the merge runs the touched tests itself, as an issue of its own: until then the one who pushes or hands in runs them | |
| OP4 | The core modules still run nearly everything: `leave it` \| `split the rehearsal` | A file that a test loads counts as reached, also when the test uses no line of it | person | It is more work than this issue | `split the rehearsal`, as an issue of its own: half of the time is in that one file | |
| OP8 | How a drawing is tested alone: `Chromium with this module only` \| `a small DOM made for the tests` \| `only the decisions` | node has no DOM, and se-flow takes no dependency | person | It sets how fast and how true these tests are | `Chromium with this module only`. The test loads the module with `require()` too, so the reach is proven. How long it takes is not measured | |
| OP9 | How the parts are collected: `the build collects a folder` \| `a list with one line each` | A list is a file that everybody touches | person | It is your rule for the structure | `the build collects a folder`: a new part is a new file, and no other file changes. The build puts every file of `src/` into flow.html already, so the browser needs no more than a module that the build writes, with the parts by name. The cost is in node: a test that loads the sources has no such module, for it is made by the build, and the page may not read a folder. So the test of one part loads that part, and only what starts all parts loads the collected ones. A file that is put into the folder by mistake is in the page at once. Not tried yet; Bless alone needs neither | |
| OP10 | What guards a cut until the release: `all page cases before the merge of each cut` \| `only the new test` | A cut touches `cockpit.js`, and the rule runs 3 page cases for it | person | Only you ask for a full run, about 8 minutes each | `all page cases before the merge of each cut`. It is an exception to your rule, for these issues only | |
| OP11 | Which share of the page's cases may start in one run: `a tenth` \| `a twentieth` \| `a third` | You want no run of all page cases outside a release. The cases take about 1.3 s each, so a tenth is about 45 s. In the last 20 commits no choice lies between 9 % and all: a tenth and a third stop the same 5 commits, a twentieth stops f1d2e83 too | person | It sets how long a worker may wait, and how often one must choose by hand | `a tenth`. It is built so, and it is one value | |

Bottom line: the runner keeps your rule. A change of the page is hardly tested before a release, and stays so until its part is a module with its own test. Bless is
the first, in three issues.
