# DRAFT: Design of #57, only the tests that a change touches run

This is a draft for the person. Nothing here is blessed. The build on this branch, `provisional/page-57`, is provisional.

## Design

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| D1 | Are all interfaces named? | yes | | Of the runner: `npm test [-- <file or folder>]`, `node run-tests.js --case "<part of a name>"`, `--list`, `--every`, the variable `FLOW_TESTS_BASE`. Of the page: each module names its own in its first lines |
| D2 | Does it change a contract? | yes | | no: `contract/flow.cue` stays as it is. What the browser keeps of the answers stays as it is too: an earlier page reads it, and a later one |
| D3 | Which traps could sink the implementation? | partly | ! | Met: a deleted source, a push to main, a shallow clone, a start of node with no file (it would run every test). Missing: a change of `cockpit.js` goes nearly untested into main (OP1, OP10) |
| D4 | Will the implementation be trivial? | no | | all sources end in one file, and most of the page is one closure |
| D5 | Can the implementation run in an API session? | yes | | nothing |
| D7 | Does the module state only things about itself? | yes | | the runner reads what a test reaches from the test itself; only the name of the page's test file stands in it |

### What it does

A test runs only where you ask for it and the change is proven to reach it. Proof is one of three:

1. The test file changed.
2. It loads the changed file with `require('./x')`, over any number of files.
3. It names the changed file, or its folder: `path.join(__dirname, 'fixtures', 'x.md')`.

The change is what differs from the merge base with main, also what is not committed. Each test that did not run
stands in the log with its reason. Each changed file that no test is proven to reach stands there too.

The page's tests are one file with 362 cases, one in a loop counted once. There each case is tied by itself: by its own text, and by the helpers and
files that it uses. So a change of one case runs that case and not 8 minutes of others.

### Which names a case uses

`names.js` reads the words, the brackets and the scopes. Only what stands at the top of the file is a name of it. A use counts only where no
inner name hides it. So these are no name of the file, and no use of one:

- a parameter, also one with a default, taken apart, or after `...`; a variable of a function, a loop or a catch; a function in a function
- a key, a method, a member of a class, a label, the own name of a function
- a word in a text, a comment or a pattern; the key of what is taken apart

A helper that the change took away counts, and so does a part of every case that it took away. A comment and a space are no change.

**How sure.** On the 297 script files of se-flow, and on 962 files of other packages, `names.js` found the same names and the same uses as the parser inside node. That
was a check by hand and is no test, for node does not offer its parser. A file that `names.js` cannot read is refused with its line.

**What stays rough:**

- Two names in one statement, `const A = 1, B = 2;`, are one part. A change of `A` runs the users of `B` too.
- A function that runs in the browser, `page.evaluate(() => open())`, may mean the `open` of the browser. The runner takes it for the helper `open`.
- A folder with a variable, `path.join(DIR, f)`, still names each file of it that stands in quotes anywhere in the test file.

### The brake

The runner prints its choice first. Where more than a tenth of the page's cases would start, it starts nothing, also no other test. It ends as a failure, and says how
many, why, and the ways on. It counts what node would start by the names, not only what it chose. A case in a loop counts once.

- `--list` shows the whole choice, and says that a run would be refused.
- `--case "<part of a name>"` runs single cases, touched or not. A call of `run()` of `run-tests.js` still goes round the brake: a test needs it, and `CLAUDE.md` forbids it.
- The refusal gives the command that runs the other tests that the change reaches.
- Only `--every` in a release is free of it. The share stands in `run-tests.js`, as `MOST`.

### What cannot be tied

40 of the 118 test files, and nearly all page cases, run the built `flow.html`. All 192 sources are in that file. Nothing in such a
test says which source it uses. Most of the 40 are also tied to the sources that they load themselves; the rest of what they check
is not tied. `smoke.test.js` and `by-hand.test.js` load no source but `flow.json`, so nearly no change runs them.

**A change in `src/page/` runs 3 of the page cases** (T1, T64, T92): the page opens from disk and asks no other host, its words, its size. They do not
show that a button works. The modules below change that, one part after the other.

**A change in `src/node/` or a shared module is the other way round.** It reaches most tests, since each test loads the whole
chain. `rehearsal.test.js` alone loads 49 of the 192 sources. It took 426 of the 852 seconds of all tests but the page's, in GitHub's check of 27 December.

### What the last 20 commits of main would have run

Each against the one before it, with the runner of this branch. The page column counts cases, one in a loop once.

| Commit | Changed files | In src/page | Test files | Page cases | |
| --- | --- | --- | --- | --- | --- |
| 8fb539b | 3 | 2 | 6 of 92 | 10 of 347 | |
| c5176f3 | 2 | 1 | 6 of 92 | 10 of 340 | |
| 907e6a3 | 5 | 2 | 6 of 92 | 333 of 333 | nothing starts |
| c3f2308 | 5 | 0 | 3 of 92 | 0 | |
| 552c821 | 2 | 1 | 6 of 92 | 4 of 329 | |
| 2f36f4d | 1 | 0 | 2 of 92 | 1 of 328 | |
| f1d2e83 | 16 | 1 | 74 of 92 | 31 of 328 | |
| 49c648a | 2 | 1 | 6 of 92 | 4 of 323 | |
| f87227b | 91 | 2 | 83 of 92 | 322 of 322 | nothing starts |
| d60e974 | 4 | 2 | 6 of 91 | 4 of 316 | |
| 5fa99b7 | 8 | 5 | 6 of 91 | 5 of 316 | |
| 46d48f0 | 9 | 0 | 70 of 91 | 6 of 315 | |
| 589f7a5 | 8 | 0 | 63 of 91 | 5 of 315 | |
| 7f72c71 | 6 | 0 | 82 of 91 | 315 of 315 | nothing starts |
| 35a2d96 | 13 | 0 | 56 of 91 | 3 of 315 | |
| e5758d4 | 7 | 0 | 62 of 90 | 5 of 315 | |
| 5fa9591 | 8 | 0 | 47 of 89 | 3 of 315 | |
| a792fce | 37 | 1 | 55 of 89 | 4 of 315 | |
| 204ba9f | 18 | 1 | 79 of 88 | 315 of 315 | nothing starts |
| 5e498ca | 1 | 1 | 7 of 89 | 3 of 315 | |

- 10 of the 20 run 7 test files or fewer. They change the page, a test or a text. One of these stops at the brake.
- 10 of the 20 run 47 files or more, for they change a core module, and 3 of these also stop at the brake (OP4).
- The brake stops 4. They change `flow.json` or the fake GitHub, which every case loads. There the worker chooses by hand (OP11).

### Choices

| ID | Choice | Instead of | Why |
| --- | --- | --- | --- |
| C1 | What a test reaches is read from the test at each run | a list by hand | A list grows old, and nobody sees it |
| C2 | A run of `flow.html` alone is no proof | it reaches every source | That would run the battery at each change |
| C3 | The page's tests are tied by case | by file | By file, one changed helper module runs all of them |
| C4 | The start on Windows and the examples of the contract run in each release | they follow the rule too | They are no test files, and take 31 s and 2 s |
| C5 | Names are read by scope, with a small reader of our own | patterns; the parser inside node; a library | Patterns take parameters for names. Node does not offer its parser. se-flow takes no dependency |
| C6 | Too large a choice is a failure | a warning; run the first tenth | A warning is not read before the start. A part of the choice would look green |

### The modules of the page (OP1)

**The goal.** Each part of the page is a module with a test of its own. The test loads the module, not the built `flow.html`. Then `require()` proves the
reach, as it does for any other source. A change of the Bless code runs the tests of Bless, and no list is needed.

**Where we are.** The page has 37 script files, and 33 have a test that loads them. The four without one:

- `cockpit.js`: 3145 lines, nearly all of them one closure. It holds parts 5 to 12 below.
- `dictate.js`: the dictation. Only page cases show it. It needs the browser as soon as it loads.
- `table.js`: the tables, also needs the browser as soon as it loads.
- `boot.js`: the start.

#### What is built: Bless, Send back, Park and the sending

| Module | What it owns |
| --- | --- |
| `lines.js` | The lines of a review, and what the person said to each |
| `act-bless.js`, `act-send-back.js`, `act-park.js` | What one act is: its name, its words, its key, when it waits and why, what it writes |
| `answer.js` | What the person gave becomes a refusal, a question, or an entry for the outbox. An answer goes out as it was given at the tap, or not at all |
| `entries.js` | What an entry of the outbox is, what it writes, and how the browser keeps the list |
| `outbox.js` | The order of the answers, and one try at a time |
| `claim.js` | Which tab of the browser sends now. Another one takes over at once where that tab is closed, and 90 seconds after its last sign of life where the phone has stopped it |
| `send.js` | One answer goes to GitHub: what a refusal, a fault, a wait and a lost reply mean |
| `results.js` | What became of each answer, for every tab of the browser. The words of a refused one, and its notes on lines, come back in any tab |
| `sending.js` | Puts the five above together, for the page |

`store.js` owns the database of the page. It ends each question that an answer, a poll or the start of the page waits for: after three seconds, the saved copy after fifteen.

What the screen does with all this stays in `cockpit.js`: the folds, the focus, the scroll, the banner, MVP. The waiting for the last spoken words stays there and in
`dictate.js`, for it needs the box on the screen. Only the rule for the words, and for the note of a line, stands in the modules.

No page case was taken out. `test/page/run.cjs` is that of main, and the cases of `provisional/two-tabs`.

#### What is left, and its order

"Move" means: what the case checks can be checked on the module alone. **How sure:** the cases were sorted by their name and their calls, and 8 of them were read whole. Take each number as right to about
a third. The page cases for words that are typed or spoken around a tap, and for two tabs, came later, and are not in these numbers.

| # | Part | Lines in `cockpit.js`, about | Cases that move | What stands in the way |
| --- | --- | --- | --- | --- |
| 5 | Which state a card has, and the order | 145 | 25 | `overrides` and `proof`: many places write them |
| 6 | The text of a card: ticket, sections, versions, review | 410 | 22 | The cleaning of foreign HTML needs a real browser |
| 7 | Asking GitHub: tokens, limits; then the reading and the polls | 130 and 330 | 28 | The reading touches 57 names outside it, and writes 16 of them |
| 8 | The rows of the list | 350 | 11 | Focus and typed text must stay over a new draw |
| 9 | MVP | 200 | 14 | 13 loose variables hold what is on the screen |
| 10 | The facts of the Plan | 180 | 16 | They need the order (5) |
| 11 | Repositories, setup, settings, first use | 340 | 16 | Many small listeners |
| 12 | The saved copy | 175 | 11 | It fills the variables of nearly every other part. So it comes last |

About 138 more cases check parts that are modules by now, and could go with a decision on OP1.

#### How a module gets what it needs

It gets it as an argument, as `makeOutbox({ read, write, now, send, ... })` and `makeSending({ acts, load, store, gh, page, ... })` do. A test gives its own.

| From outside | How it comes in | In the test |
| --- | --- | --- |
| The DOM | An element to draw in, and `el` | A decision needs none. For a drawing: OP8 |
| GitHub | `gh(path, options)` | The fake GitHub that the page cases use, or a function |
| The store | `read` and `write` | An object |
| The clock | `now` | A number |
| The state of the page | A question, like `card(key)`; and a call for "something changed" | A function |

**So a change stays small.** Only what a module loads itself counts as reached. What it gets as an argument does not. So the test of MVP does not run when the inside of Bless
changes. The price: that both fit together is then checked by the whole page alone.

#### How cockpit.js is cut

Its functions share variables that they set or change. Who owns each afterwards:

| Variable | Owner |
| --- | --- |
| the answers to the lines; the outbox, the results | done: `lines.js`; `sending.js` |
| `issues`, `overrides`, `proof` | the cards (5) |
| `opened`, the text that the person reads | the text of a card (6) |
| `pausedUntil`, the tokens, `me` | asking GitHub (7) |
| `ccache`, `notes`, `deps`, `outs`, `far`, `miles`, `traces` | the reading (7) |
| `itemEls` | the rows (8) |
| `swTop` and 12 more of MVP | MVP (9) |

- **An owner alone writes.** The others ask it, or tell it what happened: `cards.answered(key, entry)`, not `overrides.set(...)`.
- **One cut is one owner.** First the new module takes the variable and its functions. `cockpit.js` keeps calling them by their old names. Then the next issue follows. So the page stays as
  it is for the person after each step.
- **At the end** `cockpit.js` makes the modules, gives each what it needs, and starts them. The order of the start stays there.

#### Few things that everybody touches

The rule: a module brings what it defines, and it gets collected. A library is the exception, and matters to its users only when its interface changes.

| What | Today | Afterwards |
| --- | --- | --- |
| The acts | each act is a module; `cockpit.js` lists them in one line | they get collected (OP9) |
| The tabs | `showView`, `openView` and `START_VIEW` name each | each view brings its name, its element and `show` |
| The saved copy | `restore` and "Clear cache" fill or empty the variables of others | each owner brings `save` and `take` |
| What was typed and not sent | the lines bring their own; `keepTyped` reads the rows and MVP | each brings its own |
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
- A break of the rule of Bless, Send back, Park or the sending is seen now, by the test of its module. A button that is not wired is not.

### Open points

| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| OP1 | How a change of the page gets tested before a release: `modules with a test each` \| `the rule as it is` | By the plain rule 3 page cases run. For Bless, Send back, Park and the sending the modules stand here, provisional. Parts 5 to 12 are left | person | It is many issues of work | `modules with a test each`, in the order above | |
| OP2 | What is the release branch: `the branch release, then the tag` \| `the tag only` | main works by the branch since 27 December: a tag with no green battery on it is refused. There has been no release that way yet | person | It changes how you release | `the branch release, then the tag`: you push main to `release`, every test runs, then you tag that commit. The tag runs them again | |
| OP3 | What may start by the green of `check` on main: `as today` \| `only after a release` \| `nothing` | Since 27 December `check` on main runs no test, so its green says nothing about the code. The merge of a blessed result and the page's dev address still start by it. This branch leaves that as it is | person | It decides what goes into main, and to your phone, without a test | `as today` until the merge runs the touched tests itself, as an issue of its own: until then the one who pushes or hands in runs them | |
| OP4 | The core modules still run nearly everything: `leave it` \| `split the rehearsal` | A file that a test loads counts as reached, also when the test uses no line of it | person | It is more work than this issue | `split the rehearsal`, as an issue of its own: half of the time is in that one file | |
| OP8 | How a drawing is tested alone: `Chromium with this module only` \| `a small DOM made for the tests` \| `only the decisions` | node has no DOM, and se-flow takes no dependency. Ten tests here use a small stand-in, `test/page-el.js`. It shows what a module says, asks and does on a tap. It does not show place, size or colour | person | It sets how fast and how true these tests are | `a small DOM made for the tests`, as built: the tests take seconds and need no browser. Where place, size or colour decide, the case stays with the whole page | |
| OP9 | How the parts are collected: `the build collects a folder` \| `a list with one line each` | A list is a file that everybody touches. Today it is a list: `cockpit.js` names the three acts | person | It is your rule for the structure | `the build collects a folder`: a new part is a new file, and no other file changes. The build puts every file of `src/` into flow.html already, so the browser needs no more than a module that the build writes, with the parts by name. The cost is in node: a test that loads the sources has no such module, for it is made by the build, and the page may not read a folder. So the test of one part loads that part, and only what starts all parts loads the collected ones. A file that is put into the folder by mistake is in the page at once. Not tried yet. The case T64 reads every entry of `src/page/` as a file, so it has to change before the build can collect a folder there | |
| OP10 | What guards a cut until the release: `all page cases before the merge of each cut` \| `only the new test` | A cut touches `cockpit.js`, and the rule runs 3 page cases for it. This branch is such a cut, and all page cases have not run on it | person | Only you ask for a full run, about 8 minutes each | `all page cases before the merge of each cut`. It is an exception to your rule, for these issues only | |
| OP11 | Which share of the page's cases may start in one run: `a tenth` \| `a twentieth` \| `a third` | You want no run of all page cases outside a release. The cases take about 1.3 s each, so a tenth is about 45 s. In the last 20 commits no choice lies between 9 % and all: a tenth and a third stop the same 4 commits, a twentieth stops f1d2e83 too | person | It sets how long a worker may wait, and how often one must choose by hand | `a tenth`. It is built so, and it is one value | |

Bottom line: the runner keeps your rule. Bless, Send back, Park and the sending are modules with tests of their own. The rest of the page is hardly tested before a
release, and stays so until its part is cut too.
