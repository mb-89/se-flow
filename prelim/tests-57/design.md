# DRAFT: Design of #57, only the tests that a change touches run

This is a draft for the person. Nothing here is blessed. The build on this branch is provisional.

## Design

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| D1 | Are all interfaces named? | yes | | `npm test [-- <file or folder>]`, `node run-tests.js --list`, `node run-tests.js --every`, the variable `FLOW_TESTS_BASE`. Inside: `changeOf`, `releaseOf` and `select` of `touched.js` |
| D2 | Does it change a contract? | yes | | no: `contract/flow.cue` stays as it is |
| D3 | Which traps could sink the implementation? | partly | ! | Met: a deleted source, a push to main, a shallow clone, a start of node with no file (it would run every test). Missing: a change of the page goes into main with a small set of its cases only (OP1) |
| D4 | Will the implementation be trivial? | no | | all sources end in one file |
| D5 | Can the implementation run in an API session? | yes | | nothing |
| D7 | Does the module state only things about itself? | yes | | it reads the ties from the tests; only the names of the page's test file, of its folder and of the small set stand in it |

### What it does

A test runs only where you ask for it and the change is proven to reach it. Proof is one of three:

1. The test file changed.
2. It loads the changed file with `require('./x')`, over any number of files.
3. It names the changed file, or its folder: `path.join(__dirname, 'fixtures', 'x.md')`.

The change is what differs from the merge base with main, also what is not committed. Each test that did not run
stands in the log with its reason. Each changed file that no test is proven to reach stands there too.

The page's tests are one file with 364 cases. There each case is tied by itself: by its own text, and by the helpers and files
that it uses. So a change of one case runs that case and not 8 minutes of others.

### What cannot be tied

40 of the 92 test files, and nearly all page cases, run the built `flow.html`. All 182 sources are in that file. Nothing in such a
test says which source it uses. Most of the 40 are also tied to the sources that they load themselves; the rest of what they check
is not tied. `smoke.test.js` and `by-hand.test.js` load no source but `flow.json`, so nearly no change runs them.

**By the rule alone, a change in `src/page/` runs 3 of the 364 page cases** (T1, T64, T92): the page opens from disk and asks no other
host, its words, its size. They do not show that a button works. 8 of the 30 page files have a test that loads them without a browser:
`chart`, `done`, `links`, `order`, `outbox`, `query`, `repo-setup` and `trace`. So a small set of cases runs too.

### The small set of the page (provisional, OP1)

At each change of `src/page/`, its look too, 12 cases more run. With the 3 above this took 19 to 21 s here, and 24 s with three runs at once.
On GitHub it is not measured. The set is one list, `test/page/set.json`: the name of each case, and the page files that it runs. Change it
there.

| Case | Shows | Page files it runs |
| --- | --- | --- |
| T80 | Bless on MVP and in a row of the list | cockpit, links, outbox, trace |
| T82 | Send back: asks for the reason, then writes it | cockpit, outbox |
| R5.l, no network | Bless and Send back are kept over a restart, and go out once when the network is back | cockpit, outbox |
| R5.d, each tab | MVP, List, Plan and Statistics open, and each word can be read in light and dark | chart, cockpit, filter-fields, links, list, options-menu, plan-done, road, statistics, stream-map, trace |
| R5.e, Statistics | The burn-down and the other numbers, also after a restart | chart, cockpit, statistics |
| R5.x, the Plan | A tap on a line shows its issues, and a poll moves them | cockpit, done, links, plan-done, road |
| T25 | An open issue shows its text | cockpit, table |
| R5.s, Filter table | The filter of the list | cockpit, list, options-menu, query |
| R5.t, a second tap | A tap answers no issue that the finger did not aim at | aim, cockpit |
| R5.r, the plus | A new repository is set up | cockpit, repo-list, repo-setup |
| T88 | Dictation writes into the field | cockpit, dictate |
| R1.d, the drawn flow | The flow page opens and is drawn | docs, draw |

**What is proven.** Chromium says which functions ran. Each run of a case of the set checks its line of the list, and the case fails where a
file named there did not run. A file counts only when a function of it ran that does not run by the mere opening of the page: loading,
reading the issues, and the first draw of MVP and of the list. The check needs no run of its own. It opens the page once more, about 2 s.

**What the proof does not say:**

- That a function ran is no proof that the case sees it break. Two breaks were tried: an outbox that sends nothing turned 4 of the 12 cases red,
  and a grey that is too light turned one red.
- It counts for the file, not for the changed line. `cockpit.js` runs in 11 of the 12 cases; how much of it stays unrun is not measured.
- `done.js` counts by one function only.
- A list that names too few files stays green. The log then calls a file untested that is not.
- Where the page loads itself anew, what ran before is lost. Then a case runs more than the check sees, never less.

**What the set does not cover:**

- `boot.js`, `labels.js`, `order.js`, `page-checks.js`, `replies.js` and `store.js`: no case runs a function of them beyond the opening. Many of
  their functions do run at the opening, so a crash there would show. Of `replies.js` nothing runs.
- `look.css`, `tokens.css` and `index.html`: they have no functions, so nothing is proven of them. The set runs, and sees a word that cannot be
  read. It does not see a button in the wrong place, one that is too small, or a page that scrolls to the side.
- What the other 349 page cases check. Among them: Park, Bless of single lines, two tabs at once, faults and limits of GitHub, tokens and rights,
  other screen sizes, and the borders of the map.
- The page also runs shared modules outside `src/page/`. A change there does not run the set.

The log names each changed page file that no case of the set runs as untested.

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

The table is without the small set. It adds up to 12 cases and about 20 s to each of the 10 commits with a file in `src/page/`.

- 8 of 20 need 12 s or less. They change the page, a test or a text, or nothing.
- 11 of 20 need more than 800 s, for they change a core module. There the wait stays at about 7 to 9 minutes.
- Over all 20: 11820 s in place of about 26500 s.

### Choices

| ID | Choice | Instead of | Why |
| --- | --- | --- | --- |
| C1 | The ties are read from the tests at each run | a list of ties by hand | A list grows old, and nobody sees it |
| C2 | A run of `flow.html` is no proof | it reaches every source | That would run the battery at each change |
| C3 | The page's tests are tied by case | by file | By file, one changed helper module runs all 364 |
| C4 | The start on Windows and the examples of the contract always run | they follow the rule too | They are no test files, and take 31 s and 2 s |

### Open points

| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| OP1 | What runs when the page changes: `a small fixed set` \| `the rule as it is` \| `ties by a recording of all cases` | By your rule alone a change of the page goes into main with 3 of 364 page cases. The set runs 12 more, and that is an exception to your rule | person | It is your rule, and your risk | `a small fixed set`. It is built as the provisional choice, until you decide. The recording can follow as an issue of its own, see below | |
| OP2 | What is the release branch: `the branch release, then the tag` \| `the tag only` | se-flow has no release branch. With the tag only, the first red test shows after the tag is out | person | It changes how you release | `the branch release, then the tag`: you push main to `release`, every test runs, then you tag that commit. It is built so; the tag runs them again | |
| OP3 | What a green check on main may start: `as today` \| `only after a release` | Rules that merge by a green check, and the page's dev address, read the same check. It now says less | person | It decides what goes into main without you | `as today`, for the dev address is for trying out. Think again if a red release comes from a merge by rule | |
| OP4 | The core modules still run nearly everything: `leave it` \| `split the rehearsal` | A file that a test loads counts as reached, also when the test uses no line of it | person | It is more work than this issue | `split the rehearsal`, as an issue of its own: half of the time is in that one file | |

**OP1, the three options.**

- `a small fixed set`: built, see above. Each case is proven to run the page files that the list names. So for a change of such a file the set keeps
  your rule by file, for the cases that name it. The other cases of the set run without that proof: there it breaks your rule. The same
  holds for all 12 when the change is in the look or in a file that no case names.
- `the rule as it is`: take the set out. A change of the page then runs 3 page cases.
- `ties by a recording of all cases`: a new design. Nothing of it is built.

**The recording, the finest tie that can be proven.** Chromium can say which functions of `flow.html` a case ran. A release runs
every case, so it can write that down: for each case, its functions. Later a change of a function runs the cases that ran it.

- Tried on 5 cases: it works. Each case ran a function of every page file, so a tie by file would run all cases. A tie by function
  does tell them apart: of `cockpit.js`, 224 functions ran in each of the 5 cases, and 140 more in some of them only.
- Its limits: a change of one of the 224 still runs nearly all cases, 8 minutes. A new function has no record yet. A change
  of the look (`look.css`) is no function. The record is as old as the last release.
- Not tried: the size of the record, the cost of writing it, and how many cases a usual change would run.

Bottom line: the rule holds and saves much for small changes. A change of the page also runs 12 fixed cases, and the rest of the page is tested in a release only.
