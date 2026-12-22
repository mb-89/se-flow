# se-flow: the specification

se-flow runs the work of a project that keeps its work as GitHub issues. People and agents put work in, pull it,
push it back and review it through one tool. The tool is one HTML file: a page in the browser, and commands with
`node flow.html`. It works alone, and SE takes it in as a module.

The flow definition `flow.json` is part of this specification. Where this text and `flow.json` differ, `flow.json`
holds, and the difference is a bug in this text. The page's docs view (`flow.html#docs`) draws the definition.

Draft of 21 Dec 2026.

## 1. Stories

**S1 Christmas.** The person goes home for Christmas. On the train they open the page on the phone, bless five designs,
send one back and mark the tool they want first as urgent. For the next days they look at the phone twice a day. Each
time, something waits for them: a design to bless or an output to check. Between their looks, the runner and the
sessions work through the plan, path to the urgent tool first.

**S2 An agent asks.** An agent is told: "run the loop". It knows nothing else. It runs `node flow.html how loop-runner`
and gets its steps. It starts one integrator, then workers. Each worker runs `node flow.html pull --as agent`, gets one
card and the chapters to deliver, and pushes them back with `node flow.html push`. A push that misses a chapter is
refused with every gap at once. A question that only the person can answer is no gap.

**S3 A project without SE.** A developer has a small library with GitHub issues and no SE. They copy `flow.html` into
the repository, run `node flow.html setup`, and follow its steps for GitHub and Claude. The page shows their
issues as a plan with milestones, and the runner works their cards.

## 2. Use cases

| Id | Use case | Who | Main steps |
|---|---|---|---|
| UC1 | Put work in | person, agent | Get the template; fill it in the page or with `new`; the tool checks it; it lands in the backlog or in a plan |
| UC2 | Plan | person | Link a card into a plan or a milestone; mark urgent; backlog a card; see the border of what is done |
| UC3 | Pull work | agent, runner, person | `pull --as <role>`; get one card and the chapters to deliver; the claim names its owner |
| UC4 | Push work | agent, runner, person | `push`; the tool checks the chapters of the target state; Git: branch, pull request |
| UC5 | Review | person | See what waits, one card or one group at a time, most valuable first; bless, send back, park or drop; the tool merges a blessed output |
| UC6 | Run the loop | loop runner | Keep one integrator and the workers busy; keep something waiting for the person |
| UC7 | Run the runner | runner workflow | Take the one card the integrator starts it for; claim it, sign in, acknowledge, work, hand in; show each state as it ends |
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
- b. A card with no plan link goes to the backlog. Only a person plans it out of the backlog. The page
  offers that on the card's row in the plan. (UC1, UC2)
- c. A milestone is a card with no content of its own: it is met when everything it depends on is met. An
  iteration is one milestone. (UC2)

**R3 Pulling work.** The tool shall give each caller the next card by one rule:
- a. One command, `pull --as <role>`, for the person, an agent and the runner. (UC3)
- b. A worker gets only a card in a state it may pull from, with no claim on it, no open blocker, within the design
  depth, within the marks of the person's queue (R6), and, for the runner, not marked with-person and not marked as
  work that cannot run in an API session (`design_api`, `implementation_api`). A bless of a design that says
  `implementation_api: true` ends the mark with-person for its build (`bless_frees`). (UC3)
- c. The order has tiers, then a score. Tiers: urgent, then the current milestone, then the next. A card a person
  marks urgent puts every open card it depends on, directly or through others, in the urgent tier with it. (UC2, UC3)
- d. Inside a tier, the score is the cost of delay divided by size: a weighted sum of the card's terms. How long a
  card has waited is not a term. A project sets the weights; the tiers and terms are code. (UC3)
- e. The review queue uses the same algorithm with its own terms. Parked cards come after every unparked one. (UC5)
- f. A claim names its owner: the run of a workflow, or the session. It ends with its owner, never by a clock, and the
  card goes back where it was claimed from. GitHub says whether a run has ended: every start of the runner and of the
  sweep asks, and one look is enough. A batch outlives its run, so a sweep's claims stay while another sweep waits or
  runs. The tool cannot know whether a session lives: it ends no session's claim by itself. The look names the claim
  and its session; the integrator looks at the session and ends the claim with `release`, and a worker that stops
  releases its own. A pull and a push leave no mark of an earlier claim on the card. (UC3, UC6, UC7)

**R4 Pushing work and Git.** The tool shall take work back only through the template:
- a. `push` checks the chapters of the target state and refuses with every gap. (UC4)
- b. A design needs no branch. Claiming a build makes the branch `work/<id>` from main, with the blessed text as
  its first commit; pushing the build opens the pull request. (UC4)
- c. A card that fails its own checks is sent back for rework by the tool. No worker steps over it. (UC3, UC4)
- d. No check passes by leaving something out. A question to the person, with its options, is a good hand-in: only a
  question with no options is refused. A choice the worker made in place of a question is a row of its own (`Choices`),
  with the other option. A refused hand-in leaves its points (questions, choices, deviations) on the card. The next one
  keeps each point, or a row of Choices or Deviations names what became of it; else it is refused, and the refusal
  names each point that is gone. The same holds for the points of the card before the hand-in, except those the person
  answered, and for the requirements in `serves`. (UC4, UC5)

**R5 Review.** The tool shall keep the person's acts the person's:
- a. Only a person blesses, sends back, parks, drops, marks urgent, plans and backlogs. What the tool passes or sends back
  by itself (k) is a record of the tool, and says so. (UC5, UC2)
- b. Only a card that waits for a person can be parked. (UC5)
- c. After an output's bless, the tool merges its branch, once the check passes on the merge (k). (UC5)
- d. The page works on a phone: every act is one or two taps, and the page loads from a saved copy without asking
  GitHub again for cards that have not changed. (UC5, UC2)
- e. The page shows all waiting cards of one group on one screen (`#view=groups`). A card's group is `group` of its
  front matter, else its id before the first dot. The group that most open cards wait on comes first. Cards alone in
  their group share a screen: by the letters of the group, then by their element, then the rest. A parked card is in
  no group. (UC5)
- f. Each card there shows a brief: its outcome in at most two sentences, the plan or the result, each line that a
  bless waits for with its options and what a yes does, each choice the worker made, and the cards that wait on it. A
  card with no such line says so, and names one
  sentence to check first, with the row it comes from. The full text is one click away. (UC5)
- g. For each card the person blesses, blesses with a note, sends back with a note, sets it aside for later (the park
  mark) or drops it. A drop moves a design that waits into the backlog. One act blesses a group: exactly the cards its
  button names. A card the person took out, or with a question not answered, stays. Each bless, send back and drop
  is one record per card, with the hash of the text that was on the screen. A card whose text or state has changed
  since then gets nothing written. (UC5)
- h. All of it works on a phone and with the keyboard. A line says how many cards wait, how many the person answered
  today in this browser, and how long the rest takes at the person's pace. With no pace yet, it says how long the rest
  takes to read. (UC5)
- i. The page asks GitHub only for what changed since its last read, and keeps one record per card. A new dependency
  link changes no card: the page finds it with the whole list, at most every five minutes, while a view shows what is
  blocked. The view by group reads comments and links only for the cards on the screen. (UC5, UC2)
- j. A review shows the questions to the person first, then what else needs an answer, with each choice the worker made:
  in the Bottom line of the page, and in `pull --as person`. A design that names neither says so. (UC5)
- k. The page speaks to a person who comes back to it. A group shows a plain title before its code. A card that comes
  back shows what the person said last, its newest version, and the replies. A line that the tool writes for itself, and
  the footer of a session, are no reply. When GitHub refuses the token, one short dialog asks for a new one, and the
  page goes on with what it holds. (UC5)
- l. An answer waits five seconds before it leaves the device, and an undo in that time leaves no trace: for a wrong tap.
  After that the answer stands. With no network, or with a refused token, the answers stay on the device, also over a
  restart of the page, and go out when it is back. So does what the person has typed. Right before it writes, the page
  reads the card. If its state or its text is no longer the one the answer was given on, the page writes nothing, throws
  the answer away, says so with a button that loads the page again, and shows the words so that the person can copy them.
  It never puts a label back on a card that has moved on. Where a label could not be written, the page tries it again
  under the same rule. A reply of GitHub that gets lost may leave the same record twice: the newest one counts. A card the
  person has answered is not listed; it comes back into the queue by itself when it needs them again. (UC5)
- m. The person works layer by layer. The page opens on the front: the waiting cards with no open blocker, those that
  open most other cards first. Both come from the "blocked by" links that GitHub keeps, never from the text of a card. A
  line at the top says how many cards the front has, how many of them open others, and how many come later. After an
  answer the next card stands there at once. A card behind the front comes after it in every view, and says for which
  card it waits. In a group it stands last, and is in the group's bless only when the person puts it there. When a card
  that blocks others closes, the page reads the links again within a minute. (UC5)
- n. Where the host serves `site/sw.js` beside the page, the page opens with no network once it was open before. The
  network goes first, so the page is the newest one whenever the network answers. After five seconds with no answer the
  last page seen opens; a newer one that then comes takes its place, and what was typed stays. Without that file the
  page works as before (R9.a). (UC5)
- o. The tool merges without an integrator (`flow-merge`; the setting `merge`). An output needs the yes of the person. One
  rule accepts it without: the person blessed its design, it went to plan (no deviation, no choice, no open point, no line
  that is not green), and nothing a person sees has changed. The worker does not say so: the tool reads the difference of
  the build. The setting `visible` names the paths a person sees; a text in the code that changed is seen too, and in
  doubt a file is seen. The record says "Accepted by the rule: nothing visible changed" and names the files. A card with
  the mark with-person, one the person sent back before, and each card of a project with no `visible` wait for the person.
  The tool merges only the commit that the hand-in before the yes names, by its pull request. One merge at a time: it
  merges the newest base into the branch, runs `runner_check` on exactly that commit, reports each green job as a status of
  the commit, and lets GitHub merge that commit alone. Where the base has moved, it starts again. So the rules of the base
  hold for the tool too, and it needs no right to pass them by. Then the card closes, and what waited on it may be built. A
  blessed output that is not merged frees no build. A conflict or a red check sends the card back for rework, twice at
  most; then it waits for the person with one sentence. A yes with changes sends it back for the changes, and the new
  output waits for a yes. The same sentence comes with each merge the tool may not make: a branch that changed after the
  hand-in, a text that changed after the yes, a rule of the base it cannot meet. The job that merges runs no agent and no
  code of the project. (UC4, UC5, UC7)
- p. What stands still without the person or a session is a list of its own on the page (`Stands still without you`): one
  sentence for each card, with what sets it going again. The first tab says in one line how many they are, and the line
  opens the list. (UC5)
- q. The repositories are one list on the device, at the top of the page. Closed, it shows how many there are and one light:
  green when all are green, else a yellow and a red one with their numbers. Open, each has a row: its light, one sentence
  why, what repairs it, and Remove. Red: the page cannot read or write it, or GitHub does not answer. Yellow: it works,
  and something is missing or stands still. No light is a colour alone. Remove keeps the token, so adding the repository
  again needs none. The link's `#repos=` adds to the list, and never one that the person removed. (UC5, UC9)
- r. The plus asks for a repository and then names, in order, what the flow needs there: the repository, a token, the
  files, the labels, what its workflows may do, the Claude sign-in, a rule for its base. Each step has its direct link and a
  sign: done, to do, or not visible to the page. GitHub's page for a new token opens filled in, with "Issues: Read and
  write" and, for a private repository, "Contents: Read-only". A token that reaches the repository already is named. The
  page makes the labels itself, and gives the text for the agent that does the files. No secret is typed here but the
  GitHub token. What is missing turns the light yellow; the page looks once a day. (UC9)

**R6 The loop runner.** The tool shall tell an agent how to run the loop:
- a. The loop runner keeps one integrator per project, and up to `max_workers` workers, each with a card it pulled.
  (UC6)
- b. While fewer than `review_floor` cards wait for the person, a design may run one step further ahead. (UC3, UC6)
- c. No number splits designers from builders: the order decides. (UC6)
- d. The person is the only bottleneck. While more than `review_ceiling` cards wait for the person (parked ones too) or
  are under way to them, no new design starts: `pull` gives none to an agent or the runner, `propose` proposes none,
  and a run or a sweep that was started for one does not take it. Below the mark, only as many designs start as it
  leaves places for. The answer says why and what to do instead. Builds of blessed inputs, cards the person sent back
  and urgent cards still go. `--lift` leaves the mark out for one run, when the person asks for it. (UC3, UC5, UC6, UC7)

**R7 The runner workflow.** The tool shall run cards on GitHub Actions when the integrator starts them:
- a. A run works one card. It takes that card or none, and picks no other. The integrator starts it, a person by
  hand, or the look for work (g). (UC7)
- b. The run claims its card when it runs, right before the agent starts. A card the runner may not take then is not
  taken (claim-lost). (UC7)
- c. Within `start_check_min` of a start, the integrator knows that the run works the card, or why not: each part
  (the claim, the sign-in, the agent's acknowledgement) shows its state as it ends (`watch`). (UC7)
- d. The tool proposes the box of each card (`propose`): a session for a card that may need the person, one batch at
  half the price for designs that are not urgent, either box for the rest. An API that takes no work (no credits,
  the spend limit, billing) releases the card with the kind api-closed, which is no failure of the card. While it
  lasts, every card goes to a session; after `api_retry_min` one card tries the API alone. The same holds where the
  API refuses the sign-in or the project's setup of the agent fails. The sweep pushes each card
  as soon as its answer passes. Its saved state names every card it claimed until the card is pushed or released, and
  the batch that holds its answer: a sweep that ends early loses no answer. The next one goes on with it: the tool
  starts it once by itself, after that `resume` names the run. (UC7)
- e. A run has three outcomes: good, the card's fault, the platform's fault. The platform's fault is a lost connection,
  a refused sign-in, a rate limit, a GitHub or an API that does not answer, or an agent program that ends without a
  result. It never raises the card's model and never marks it for the person. Every call to GitHub and to the Claude
  API goes through one door, with one time limit and one retry; a call that makes something goes again only where it is
  sure that the first one made nothing. Only a second run in a row that ends on the same card with no hand-in at all
  marks the card for the person: the card may be what ends the run. (UC7)
- f. What the tool assumes about its platforms (Claude Code, the Claude API, GitHub) stands in one table
  (`src/node/platform.js`): the assumption, who leans on it, the page that says it, a probe, and what to do when it is
  broken. `platform` runs the probes in seconds, with no session and no model call, and ends with an error when one is
  broken. What only a session shows is not probed, and its row names the steps by hand. The runner installs one named
  version of Claude Code; a workflow tries that one and the newest one on a schedule. (UC7, UC8)
- g. The runner starts on its own, and leans on no schedule. The look for work (`flow-next`) ends the claims of ended
  runs and starts what `propose` gives the API box. The end of each run asks for a look, also of a run that died. An
  event of an issue asks for one where it makes a card ready: a label, or the close of its last blocker; and where it
  frees a place in the person's queue (R6.d) or makes a card urgent. A schedule at
  minute 23 of each hour is the last net only: GitHub may run it late or never. The looks run one at a time, and many
  events ask for one. Any 60 minutes hold at most `runs_per_hour` runs; at most `max_workers` runs and one sweep go on
  at once. A look that finds the hour full waits for room. No loop: a card whose run of the last hour brought nothing,
  that two runs gave back, or whose run was cancelled is not started again by itself before it is handed in or a person
  writes on it, in a comment or a label. A card that cannot be read is not started.
  When nothing at all happens in a repository (no run, no event, no wake of the integrator, and GitHub drops the
  schedule), a dead claim stays: it holds only its own card, and the first of these ends it, or by hand
  `run --stage watchdog` or `release`. A session's claim ends by hand too: `flow-next` with the input `release`. Where cards
  wait only for time (the hour, the day's money, a closed API), the look waits an hour at most and asks for the next look
  itself. (UC7)
- h. An agent that was steered by a text it read cannot write on GitHub with the runner's rights. A run has three jobs,
  each on a machine of its own. The claim and the hand-in write on GitHub, and run no agent. The job of the agent has no
  right to write on GitHub, and what asks for its identity stands in no environment of the agent. The hand-in takes the
  claim from GitHub, and what the agent left as data: each text and field with its type and its length, and the commits
  as one file with a bound. It pushes no commit that changes a workflow, names a path outside the checkout or links out
  of it; what came with the base branch is no change of the agent. Where a commit message would close another card, the
  work goes up as one commit without it. The hand-in writes on a card only while the claim of its own run holds it, and
  it keeps the card's id and template. It says so on the card when it replaces a text that somebody changed meanwhile.
  No word of the agent closes the API (d) for the other cards: only a sign-in or a setup does, and the next run finds a
  closed API there. A job of the agent that leaves nothing hands nothing in: the next look ends the claim. What it left
  and the hand-in cannot get is the platform's fault. A workflow file that is newer than the tool ends its run before
  the claim. The check that the hand-in starts runs the agent's code, so `setup` asks that its workflow only reads. (UC7)
- i. The runs of any 24 hours cost at most about `day_budget_usd`: the tool sums the costs that the runs report on the
  cards. Above it, nothing starts by itself; one card says so once, with the time it goes on. A run or a sweep that the tool
  starts gets at most what the day has left, so the runs that go on side by side may pass the ceiling by that much each. A
  run that used up the rest of the day is no failure of the card. A run that died reports no cost. (UC7)

**R8 Ask the tool.** The tool shall answer every role with node:
- a. `how <role>` gives the role's steps; `moves <card>` the open moves and who may make each; `why <card>` the
  filter or tier that keeps a card from being pulled; `settings` every value and where it comes from. `moves` and `why`
  read the card and the blockers it waits on; `why` reads the plan only for the place of a card that nothing holds. (UC8)
- b. Every answer that refuses names what to do instead. (UC8)
- c. The tool says when it could not read something it needs. A card of another repository: in the plain answer and in
  `--json`. GitHub's rate limit: in the refusal, with the time it ends. No settings file: a command says so on standard
  error. A trace: `check` refuses, and the page names the cause. (UC8)

**R9 One file.** The tool shall be one HTML file:
- a. The file is the page, the logic, the help, the settings, the roles and the setup. `node flow.html` runs it; a
  browser shows it. No second file travels with it. (UC9)
- b. A builder makes the file from the sources; nobody edits it by hand. (UC9)
- c. The tool reads its settings from its own section of a project file, or from a whole file of its own. It looks for
  them from the current folder up to the top of the Git tree. (UC9)
- d. `setup` walks the person through GitHub (labels, the workflow) and the Claude sign-in for the runner, and
  checks each step. (UC9)
- e. A session downloads no tool. `setup --write` puts the file that runs into the project, at `.flow/flow.html`, and the
  integrator and the workers run it there. `setup` says when the project's file is older than the one that runs: by its
  version, then by the commit it was built from. It never puts an older file over a newer one. (UC6, UC9)

## 4. Out of scope for the first version

- Other issue trackers than GitHub.
- Other agents than Claude.
- Taking the tool into SE as a module: that is SE's side (SE's F66).

## 5. The work

The order of the work, who owns which files, and how SE switches over are in `PLAN.md`.
