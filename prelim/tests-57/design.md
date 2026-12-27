# DRAFT: Design of #57, only the tests that a change touches run

This is a draft for the person. Nothing here is blessed. The build on this branch is provisional.

## Design

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| D1 | Are all interfaces named? | yes | | `npm test [-- <file or folder>]`, `node run-tests.js --list`, `node run-tests.js --every`, `node run-tests.js --tie <text>`, the variables `FLOW_TESTS_BASE` and `FLOW_TESTS_TIES`. Inside: `select` of `touched.js`, `changesOf` of `reached.js`, `outlines` and `pair` of `outline.js`, `openTies` of `ties.js` |
| D2 | Does it change a contract? | yes | | no: `contract/flow.cue` stays as it is |
| D3 | Which traps could sink the implementation? | partly | ! | Met: a deleted source, a push to main, a shallow clone, a start of node with no file (it would run every test). Missing: a fresh machine has no ties, so a change of the page runs hardly any page case there (OP1) |
| D4 | Will the implementation be trivial? | no | | all sources end in one file |
| D5 | Can the implementation run in an API session? | yes | | nothing |
| D7 | Does the module state only things about itself? | yes | | it reads the ties from the tests; only the name of the page's test file and those of the files of the look stand in it |

### What it does

A test runs only where you ask for it and the change is proven to reach it. Proof is one of four:

1. The test file changed.
2. It loads the changed file with `require('./x')`, over any number of files.
3. It names the changed file, or its folder: `path.join(__dirname, 'fixtures', 'x.md')`.
4. It is a case of the page's tests, and Chromium saw it run a function or a rule of the look that changed. That is a tie, see below.

The change is what differs from the merge base with main, also what is not committed. Each test that did not run
stands in the log with its reason. Each changed file that no test is proven to reach stands there too.

The page's tests are one file with 364 cases. There each case is tied by itself: by its own text, and by the helpers and files
that it uses. So a change of one case runs that case and not 8 minutes of others.

### What cannot be tied

40 of the 92 test files, and nearly all page cases, run the built `flow.html`. All 182 sources are in that file. Nothing in such a
test says which source it uses. Most of the 40 are also tied to the sources that they load themselves; the rest of what they check
is not tied. `smoke.test.js` and `by-hand.test.js` load no source but `flow.json`, so nearly no change runs them.

The page cases are the exception: for them Chromium says it.

### The ties of the page cases (OP1)

You said no to the small fixed set. It is gone: the list `test/page/set.json`, its rule in the spec, and its tests. In its place:

- **What is written down.** Each green run of a page case writes down each function, file and rule of the look that ran in it. That takes about
  0.03 s a case. A red run writes nothing, for it ran only a part.
- **What a change is.** The runner cuts each changed source into its functions, values and rules, and compares them with main. It finds a function
  again by its name and its text, not by its place in `flow.html`. A comment or a line break is no change.

| What changed | What runs | Why that is proven |
| --- | --- | --- |
| A function, or a rule of the look | The cases that ran it | Chromium saw it |
| A new name for a function | The cases that ran the old one | It is the same function by its text |
| A deleted function | The cases that ran it, and those that ran a function which still uses its name | Chromium saw it |
| A function moved to another file | The cases that ran it in the old file | There it is gone |
| A new function | The cases that ran a function which uses its name | Only this way can the page get to it |
| A value like `const MAX = 5`, or a value of the look like `--edge` | The cases that ran a function, or used a rule, that uses its name, also in another file | They read it |
| Code outside any function, `flow.json`, the markup of `index.html` | Every case that loaded the file: nearly all | It runs, or is read, each time the page opens |
| A text for agents in `index.html` | None | No browser runs it |

- **A new or changed case** runs by the first proof, and gets its ties then.
- **A case with no ties yet** does not run by them. The log counts such cases and says why. `node run-tests.js --tie <text>` runs those that you name.
- **A changed function that no case with ties runs** selects nothing. The log names it as untested.

### Tried

12 of the 364 page cases have ties: those of the old set. All numbers here are of these 12. Each break was made in a copy of the project.

| Break | Cases with ties that ran | Of these red |
| --- | --- | --- |
| Bless writes a send back | 2 of 12 | 2 |
| Send back writes a bless | 3 of 12 | 3 |
| The outbox sends nothing | 5 of 12 | 4 |
| `removeRepo`, which none of the 12 runs | 0 of 12, named as untested | |
| `render`, which runs at the opening | 11 of 12 | not run |
| Code outside any function in `src/answers.js`, a shared module | 11 of 12 | not run |
| The rule for all buttons, or the colour `--hover` | 11 of 12 | not run |
| The markup of `index.html`, or `flow.json` | 12 of 12 | not run |

The three breaks also ran T1, T64 and T92, which read the files of the page by name.

**What it costs.** Much of the page runs at every opening. Of 485 functions of `cockpit.js` that ran, 176 ran in 11 or 12 of the cases. Of 547 in the
shared modules, 189 did. A change of one of them runs nearly every page case, which takes about 8 minutes once all have ties. That is the
usual change: of the last 22 commits, 13 touch `src/page/`, and 12 of these reach 10 or more of the 12 cases. Some of the 13 carry the same change.
The look tells the cases apart better: of the 490 rules that were used, 44 were used in 11 or 12 cases, and 282 in one or two. 236 more rules were used in none.

**What stays unproven:**

- That a case ran a function is no proof that it sees it break. The look shows this best: the cases run, and hardly any of them looks at a colour or a place.
- A new rule of the look: nobody has seen it used. None runs, and the log names it.
- A name that stands only in a text, like `var(--edge)` in a script, is not followed. Nor is a function that is reached by a name made at run time.
- What ran before the page loaded itself anew is lost, and so is a page that the page opened. Then a case has too few ties.
- `build.js` and `package.json` also make `flow.html`. They have no ties.
- A case ties what it ran on its last green run. Where a later change leads it through another function, that is seen at its next run only.
- The other 352 page cases have no ties yet. How well they tell a change apart is not measured.
- The parser is the one inside node 22, which node does not promise to keep. Without it the runner refuses, and says so.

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

The table is without the ties. With all ties, most of the 10 commits with a file in `src/page/` would also run nearly all page cases, 474 s.

- 8 of 20 need 12 s or less. They change the page, a test or a text, or nothing.
- 11 of 20 need more than 800 s, for they change a core module. There the wait stays at about 7 to 9 minutes.
- Over all 20: 11820 s in place of about 26500 s.

### Choices

| ID | Choice | Instead of | Why |
| --- | --- | --- | --- |
| C1 | The ties are read from the tests at each run | a list of ties by hand | A list grows old, and nobody sees it |
| C2 | A run of `flow.html` alone is no proof | it reaches every source | That would run the battery at each change |
| C3 | The page's tests are tied by case | by file | By file, one changed helper module runs all 364 |
| C5 | The page's ties are by function | by file | By file each case is tied to 78 files, so each change would run all |
| C4 | The start on Windows and the examples of the contract always run | they follow the rule too | They are no test files, and take 31 s and 2 s |

### Open points

| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| OP1 | How a fresh machine gets the ties: `each machine makes its own` \| `a release carries them` \| `the setup of the cloud machines makes them` | You said no to the fixed set, so a page case runs by its ties. You also said that test recordings are no source and are not kept (q47). A fresh machine has no ties, and then a change of the page runs hardly any page case | person | It is your rule about recordings | `a release carries them`, if a tie is no recording to you. Else `each machine makes its own`. Built now: the ties stay on the machine, in `.git/flow-ties` | |
| OP5 | The first ties need every page case to run once, about 8 minutes: `once now` \| `case by case` | That is a full run of the page tests, which only you ask for. This change also touches the start of each page case, so `npm test` on this branch runs them all | person | Only you ask for a full run | `once now`: the change needs that run anyway | |
| OP6 | A usual change of the page runs nearly all page cases: `leave it` \| `run cases side by side` \| `less work at the opening` | The functions that changed do run in nearly every case | person | It is more work than this issue | `run cases side by side`, as an issue of its own. How much faster that is, is not measured | |
| OP2 | What is the release branch: `the branch release, then the tag` \| `the tag only` | se-flow has no release branch. With the tag only, the first red test shows after the tag is out | person | It changes how you release | `the branch release, then the tag`: you push main to `release`, every test runs, then you tag that commit. It is built so; the tag runs them again | |
| OP3 | What a green check on main may start: `as today` \| `only after a release` | Rules that merge by a green check, and the page's dev address, read the same check. It now says less | person | It decides what goes into main without you | `as today`, for the dev address is for trying out. Think again if a red release comes from a merge by rule | |
| OP4 | The core modules still run nearly everything: `leave it` \| `split the rehearsal` | A file that a test loads counts as reached, also when the test uses no line of it | person | It is more work than this issue | `split the rehearsal`, as an issue of its own: half of the time is in that one file | |

**OP1, the options.**

| Option | Cost | Risk |
| --- | --- | --- |
| `each machine makes its own` | About 8 minutes for each new clone. A cloud machine pays it each time | Nobody waits for it, and the page is then untested there. It keeps q47 to the letter |
| `a release carries them` | One download, by estimate under 1 MB, beside `flow.html`. No extra run: a release runs every case | They are as old as the release. There is no release yet. It is "no source", but it is kept |
| `the setup of the cloud machines makes them` | About 8 minutes at each new setup | It is set outside the repository and helps the cloud machines only. Not checked: whether a setup may take that long |

Two more ways fit less: a file of a GitHub run (GitHub runs no test today, and deletes the file after 90 days at most), and a branch of its own in Git (that keeps them in
the project, against q47).

Bottom line: on a machine that has the ties, a change of the Bless code now runs the cases that ran it, and leaves out the cases that did not. Without them the page
is as untested as by the plain rule, and the log says so.
