# se-flow: the specification

se-flow runs the work of a project that keeps its work as GitHub issues. People and agents put work in, pull it,
push it back and review it through one tool. The tool is one HTML file: a page in the browser, and commands with
`node flow.html`. It works alone, and SE takes it in as a module.

The flow definition `flow.json` is part of this specification. Where this text and `flow.json` differ, `flow.json`
holds, and the difference is a bug in this text. `docs/flow.html` draws the definition.

Draft of 21 Dec 2026.

## 1. Stories

**S1 Christmas.** The person goes home for Christmas. On the train they open the page on the phone, bless five designs,
send one back and mark the tool they want first as urgent. For the next days they look at the phone twice a day. Each
time, something waits for them: a design to bless or an output to check. Between their looks, the runner and the
sessions work through the plan, path to the urgent tool first.

**S2 An agent asks.** An agent is told: "run the loop". It knows nothing else. It runs `node flow.html how loop-runner`
and gets its steps. It starts one integrator, then workers. Each worker runs `node flow.html pull --as agent`, gets one
card and the chapters to deliver, and pushes them back with `node flow.html push`. A push that misses a chapter is
refused with every gap at once.

**S3 A project without SE.** A developer has a small library with GitHub issues and no SE. They copy `flow.html` into
the repository, run `node flow.html setup`, and follow its steps for GitHub and Claude. The page shows their
issues as a plan with milestones, and the runner works their cards.

## 2. Use cases

| Id | Use case | Who | Main steps |
|---|---|---|---|
| UC1 | Put work in | person, agent | Get the template; fill it in the page or with `new`; the tool checks it; it lands in the backlog or in a plan |
| UC2 | Plan | person | Link a card into a plan or a milestone; mark urgent; backlog a card; see the border of what is done |
| UC3 | Pull work | agent, runner, person | `pull --as <role>`; get one card and the chapters to deliver; the claim is a lease |
| UC4 | Push work | agent, runner, person | `push`; the tool checks the chapters of the target state; Git: branch, pull request |
| UC5 | Review | person | See what waits, most valuable first; bless, send back or park; the integrator merges a blessed output |
| UC6 | Run the loop | loop runner | Keep one integrator and the workers busy; keep something waiting for the person |
| UC7 | Run the runner | runner workflow | Start on a hand-in, hourly as a fallback, or by hand; never twice; pick box and price |
| UC8 | Ask the tool | everyone | `how <role>`, `moves`, `why`, `settings`, `flow`, `help` |
| UC9 | Set up | person | `setup`: the repository's labels and workflow, the Claude sign-in for the runner, the project's settings |

## 3. Requirements

Each letter names its use cases. Each letter gets at least one test, and the test names the letter.

**R1 One definition.** The tool shall run from one flow definition:
- a. The definition holds the states, the transitions with who may make them and their guards, the marks, the pick
  order, the procedures of each role, the settings and the commands. (UC3, UC4, UC5, UC8)
- b. Every act looks up its transition. A move the definition does not list is refused, and the refusal names the
  moves that are listed. (UC3, UC4, UC5)
- c. Each guard, score term and step is a name in the definition and one function in the code. A test fails when a
  name has no function or a function has no name. (UC8)
- d. The page's diagrams, `help` and `how <role>` are drawn from the definition. Nobody writes them by hand. (UC8)

**R2 Putting work in.** The tool shall check work before it exists:
- a. `template <kind>` gives the template before any writing; `new` and the page form check against it and refuse
  with every missing field at once. (UC1)
- b. A card with no plan link goes to the backlog. Only a person plans it out of the backlog. (UC1, UC2)
- c. A milestone is a card with no content of its own: it is met when everything it depends on is met. An
  iteration is one milestone. (UC2)

**R3 Pulling work.** The tool shall give each caller the next card by one rule:
- a. One command, `pull --as <role>`, for the person, an agent and the runner. (UC3)
- b. A worker gets only a card in a state it may pull from, with no lease on it, no open blocker, within the design
  depth, and, for the runner, not marked with-person. (UC3)
- c. The order has tiers, then a score. Tiers: urgent, then the current milestone, then the next. A card a person
  marks urgent puts every open card it depends on, directly or through others, in the urgent tier with it. (UC2, UC3)
- d. Inside a tier, the score is the cost of delay divided by size: a weighted sum of the card's terms. How long a
  card has waited is not a term. A project sets the weights; the tiers and terms are code. (UC3)
- e. The review queue uses the same algorithm with its own terms. Parked cards come after every unparked one. (UC5)
- f. The claim is a lease. A lease nobody renews ends, and the card goes back to its queue. (UC3)

**R4 Pushing work and Git.** The tool shall take work back only through the template:
- a. `push` checks the chapters of the target state and refuses with every gap. (UC4)
- b. A design needs no branch. Claiming a build makes the branch `work/<id>` from main, with the blessed text as
  its first commit; pushing the build opens the pull request. (UC4)
- c. A card that fails its own checks is sent back for rework by the tool. No worker steps over it. (UC3, UC4)

**R5 Review.** The tool shall keep the person's acts the person's:
- a. Only a person blesses, sends back, parks, marks urgent, plans and backlogs. (UC5, UC2)
- b. Only a card that waits for a person can be parked. (UC5)
- c. After an output's bless, the integrator merges the pull request once CI passes. (UC5)
- d. The page works on a phone: every act is one or two taps, and the page loads from a saved copy without asking
  GitHub again for cards that have not changed. (UC5, UC2)

**R6 The loop runner.** The tool shall tell an agent how to run the loop:
- a. The loop runner keeps one integrator per project, and up to `max_workers` workers, each with a card it pulled.
  (UC6)
- b. While fewer than `review_floor` cards wait for the person, designs may run one step further ahead. (UC6)
- c. No number splits designers from builders: the order decides. (UC6)

**R7 The runner workflow.** The tool shall run cards on GitHub Actions by itself:
- a. A run that hands a card in starts the next run at once. The hourly start is only a fallback. A run by hand
  works too. (UC7)
- b. At most one run goes and one waits. A start while one waits adds nothing. (UC7)
- c. After `failed_in_a_row` failed runs in a row, the runner stops starting itself until the fallback start. (UC7)
- d. A card both boxes may take goes to the box `box_preference` names when it has a free worker. On the API,
  urgent cards go at once at the full price; the others go in one batch at half the price. (UC7)

**R8 Ask the tool.** The tool shall answer every role with node:
- a. `how <role>` gives the role's steps; `moves <card>` the open moves and who may make each; `why <card>` the
  filter or tier that keeps a card from being pulled; `settings` every value and where it comes from. (UC8)
- b. Every answer that refuses names what to do instead. (UC8)

**R9 One file.** The tool shall be one HTML file:
- a. The file is the page, the logic, the help, the settings, the roles and the setup. `node flow.html` runs it; a
  browser shows it. No second file travels with it. (UC9)
- b. A builder makes the file from the sources; nobody edits it by hand. (UC9)
- c. The tool reads its settings from its own section of a project file, or from a whole file of its own. (UC9)
- d. `setup` walks the person through GitHub (labels, the workflow) and the Claude sign-in for the runner, and
  checks each step. (UC9)

## 4. Out of scope for the first version

- Other issue trackers than GitHub.
- Other agents than Claude.
- Taking the tool into SE as a module: that is SE's side (SE's F66).

## 5. The first milestone: runs over Christmas

Order of the cards. Each serves the letters it names.

| Card | What | Serves |
|---|---|---|
| FL1 | The tool file and its builder; `help`, `flow` | R9.a, R9.b, R1.d |
| FL2 | The definition engine: states, transitions, guards, refusals; `moves` | R1.a–c, R4.c, R5.a, R5.b |
| FL3 | Pull with the order: tiers, urgent path, score, review queue; `why` | R3.a–f, R8.a |
| FL4 | Put in and push: templates, checks, the Git steps | R2.a, R4.a, R4.b, R8.b |
| FL5 | The plan: backlog, milestones, the border | R2.b, R2.c |
| FL6 | The page: the cockpit moves into the tool file, phone first | R5.c, R5.d, R1.d |
| FL7 | Roles: `how`, the loop runner, the integrator | R6.a–c, R8.a |
| FL8 | The runner workflow and `setup` | R7.a–d, R9.c, R9.d |

FL1 to FL3 come first: with them, SE's runner and sessions can pull by the new order. The rest follow in any order
the plan allows.
