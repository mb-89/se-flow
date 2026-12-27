# DRAFT: Design of #57, only the tests that a change touches run

This is a draft for the person. Nothing here is blessed. The build on this branch is provisional.

## Design

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| D1 | Are all interfaces named? | yes | | `npm test [-- <file or folder>]`, `node run-tests.js --list`, `node run-tests.js --every`, the variable `FLOW_TESTS_BASE`. Inside: `changeOf`, `releaseOf` and `select` of `touched.js` |
| D2 | Does it change a contract? | yes | | no: `contract/flow.cue` stays as it is |
| D3 | Which traps could sink the implementation? | partly | ! | Met: a deleted source, a push to main, a shallow clone, a start of node with no file (it would run every test). Missing: a change of the page goes nearly untested into main (OP1) |
| D4 | Will the implementation be trivial? | no | | all sources end in one file |
| D5 | Can the implementation run in an API session? | yes | | nothing |
| D7 | Does the module state only things about itself? | yes | | it reads the ties from the tests; only the name of the page's test file stands in it |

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

**A change in `src/page/` leaves this untested outside a release:**

- 3 of the 364 page cases run (T1, T64, T92): the page opens from disk and asks no other host, its words, its size. They
  do not show that a button works.
- 8 of the 30 page files have a test that loads them without a browser: `chart`, `done`, `links`, `order`, `outbox`, `query`,
  `repo-setup` and `trace`. The other 22 have none, also the largest, `cockpit.js` (3297 lines).
- So a broken bless button can go into main with a green check, unless the same change touches a case that taps it. The first run
  that sees it is the release.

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
| C1 | The ties are read from the tests at each run | a list of ties by hand | A list grows old, and nobody sees it |
| C2 | A run of `flow.html` is no proof | it reaches every source | That would run the battery at each change |
| C3 | The page's tests are tied by case | by file | By file, one changed helper module runs all 364 |
| C4 | The start on Windows and the examples of the contract always run | they follow the rule too | They are no test files, and take 31 s and 2 s |

### Open points

| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| OP1 | What runs when the page changes: `the rule as it is` \| `ties by coverage` \| `a small fixed set` | A change of the page goes into main with 3 of 364 page cases. Your rule says so: in doubt it does not run | person | It is your rule, and your risk | `ties by coverage`, as an issue of its own. See below. Until then the rule as it is | |
| OP2 | What is the release branch: `the branch release, then the tag` \| `the tag only` | se-flow has no release branch. With the tag only, the first red test shows after the tag is out | person | It changes how you release | `the branch release, then the tag`: you push main to `release`, every test runs, then you tag that commit. It is built so; the tag runs them again | |
| OP3 | What a green check on main may start: `as today` \| `only after a release` | Rules that merge by a green check, and the page's dev address, read the same check. It now says less | person | It decides what goes into main without you | `as today`, for the dev address is for trying out. Think again if a red release comes from a merge by rule | |
| OP4 | The core modules still run nearly everything: `leave it` \| `split the rehearsal` | A file that a test loads counts as reached, also when the test uses no line of it | person | It is more work than this issue | `split the rehearsal`, as an issue of its own: half of the time is in that one file | |

**OP1, the finest tie that can be proven.** Chromium can say which functions of `flow.html` a case ran. A release runs
every case, so it can write that down: for each case, its functions. Later a change of a function runs the cases that ran it.

- Tried on 5 cases: it works. Each case ran a function of every page file, so a tie by file would run all cases. A tie by function
  does tell them apart: of `cockpit.js`, 224 functions ran in each of the 5 cases, and 140 more in some of them only.
- Its limits: a change of one of the 224 still runs nearly all cases, 8 minutes. A new function has no record yet. A change
  of the look (`look.css`) is no function. The record is as old as the last release.
- Not tried: the size of the record, the cost of writing it, and how many cases a usual change would run.
- `a small fixed set` is cheap: 10 cases, about 13 s, at each change of `src/page/`. It breaks your rule, for nothing proves
  that they are touched.

Bottom line: the rule holds and saves much for small changes, but a change of the page is then hardly tested before a release.
