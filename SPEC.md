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

**S2 One agent to talk to.** The person starts one agent, the dispatcher, and talks to it. It asks the tool `how` with its
role and gets its steps. For each repository with work it starts one integrator, a session of its own that the person sees.
The integrator keeps the loop of its repository and starts workers. Each worker claims one card, gets the chapters to
deliver, and hands them in with `push`. A push that misses a chapter is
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
| UC5 | Review | person | See what waits, one card at a time or all in one list, most valuable first; bless, send back or park; the tool merges a blessed output |
| UC6 | Run the loop | dispatcher, integrator | Dispatcher: stay free for the person, keep one living integrator for each repository with work. Integrator: keep the workers busy; keep something waiting for the person |
| UC7 | Run the runner | runner workflow | Take the one card the integrator starts it for; claim it, sign in, acknowledge, work, hand in; show each state as it ends |
| UC8 | Ask the tool | everyone | `how <role>`, `moves`, `help <card>`, `settings`, `flow` |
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
- a. `template <kind>` gives the template before any writing, with every rule of its check at the top, drawn from the data that the check reads; `new` and the page form check against it and refuse
  with every missing field at once. Nothing of the front matter is dropped in silence: `new` links the card to each
  issue that `blocked_by` names, here or in another repository, and refuses a name that is no issue, a key that does
  nothing and a line it cannot read. A hand-in keeps `blocked_by` as it is, for it makes no link. In a checkout of the
  repository `new` also refuses a file or a folder in `where` that is not there, with the name that comes close; one that the work makes says `(new)`. (UC1)
- b. A card with no plan link goes to the backlog. Only a person plans it out of the backlog. One case needs no plan: an agent
  writes a card for what it found, and marks it trivial by the template's rule (`design_trivial` and `implementation_trivial`),
  with the reason in row O3. That card is ready at once. The tool refuses the mark where it can see that it does not hold. The person
  still blesses its design, and its output where they see the change. (UC1, UC2)
- c. A milestone is a card with no content of its own: it is met when everything it depends on is met. An
  iteration is one milestone. (UC2)
- d. An agent attaches a find to an open card that it fits (`new --attach`): one comment, which the next worker of the card and the
  person read. A card that no worker starts again takes none. (UC1)
- e. A step of the process is a small card (`new step`): it names its step, and its one chapter is the result. It has no design to bless. With its
  result, which is on the branch `work/<id>` before the card is there, it waits for the bless of its output at once, with its pull request. Without it, it is
  a step to do: it is ready at once, with no branch and no pull request, and its section Work says what to write. A claim makes its branch, and its
  hand-in brings the result. `after` names the steps that must be done before, and `new` links to their open issues; a name that no open issue has is
  refused. A step that a claim gives up is ready again and keeps its branch. A hand-in keeps `step`, `with_person`, `after` and `bless`.
  A send back, a yes with changes and the merge are those of every output. (UC1, UC4, UC5)

- f. `streams` says for each stream how much is left and when it probably ends. A stream is a line of issues that runs beside the
  others: the file that the setting `streams` names has the elements of each; without it, the group of an issue is its stream. The open
  issues of the current iteration stand in rounds of at most `max_workers`, each after its blockers: what a worker has now first, then what
  is urgent, then what most others wait for. One issue takes as long as one took in the last 14 days, its waiting too; fewer than 3
  finished ones give no day. The setting `deadline`, else SE's `plan.deadline`, adds the days to spare. An issue that waits for work of
  another stream is a sync point, and both are named. One that waits, directly or through others, for an open milestone or for another
  iteration crosses a gate: it is refused, and counts in no stream. What gets no round, such as a parked issue, is named with
  why. The command only reads, and writes the measured time nowhere. (UC2)

**R3 Pulling work.** The tool shall give each caller the next card by one rule:
- a. One command, `pull --as <role>`, for an agent and the runner. `waiting` lists what waits for the person: it only reads,
  and nobody acts as the person by asking (`pull --as person` is its older spelling). `pull --card <n>` gives one card to read, and a claim gives the same:
  the text, the trusted comments and the chapters to deliver, so a worker asks GitHub for neither. (UC3, UC5)
- b. A worker gets only a card in a state it may pull from, with no claim on it, no open blocker, within the design
  depth, within the marks of the person's queue (R6), and, for the runner, not marked with-person and not marked as
  work that cannot run in an API session (`design_api`, `implementation_api`). A bless of a design that says
  `implementation_api: true` ends the mark with-person for its build (`bless_frees`). A step of the process (R2.e) that is done with the person is given
  to nobody, also after a send back, and no round starts a session for it: the session that they talk to claims it by its number. That is each step that
  says `with_person: true`, and each one of the first chapters (`person_chapters`, 4): there the person is at every step. `waiting` names those that are ready. (UC3)
- c. The order has tiers, then a score. Tiers: urgent, then the current milestone, then the next. A card a person
  marks urgent puts every open card it depends on, directly or through others, in the urgent tier with it. (UC2, UC3)
- d. Inside a tier, the score is the cost of delay divided by size: a weighted sum of the card's terms. How long a
  card has waited is not a term. A project sets the weights; the tiers and terms are code. (UC3)
- e. The cards that wait for the person have one order, on the page, in `waiting` and in `pull --as person`: one function, whose
  keys `flow.json` names. The first key in which two cards differ decides. Parked cards come after every unparked one.
  Then a design with the mark with-person comes after every other card, urgent or not: "everything that we mark as for a
  human, that probably is something that we do in a session like this and not on the phone" (the person, 23 Dec). The
  page says on it "for a human: in a session", and it can be blessed there as any other. On a result the mark says only
  how the work was done. Then a card with an open question to the person: their answer is what it waits for. Then urgent, with every open card on its path (c). Then the front, layer by layer: the cards
  with no open blocker, those that open most other cards first. Then the shorter estimate, then the card that has not
  changed for longer, then the plan order. The links are those that GitHub keeps, never the text of a card. Where a text
  names an open blocker that has no link, `round` and `check --issue` say so. Only a ref, or the id of an open card,
  counts as a name; any other text is said in one line. (UC5)
- f. A claim names its owner: the run of a workflow, or the session. It ends with its owner, never by a clock, and the
  card goes back where it was claimed from. GitHub says whether a run has ended: every start of the runner and of the
  sweep asks, and one look is enough. A batch outlives its run, so a sweep's claims stay until the
  answers are fetched: a round of the integrator starts the sweep that goes on with it. The tool cannot know whether a
  session lives: it ends no session's claim by itself. The look names the claim and its session; the integrator looks at
  the session and tells `round` that it has ended, and a worker that stops releases its own. A pull and a push leave no mark of an earlier claim on the card. (UC3, UC6, UC7)
- g. A command that only reads answers from the saved copy of GitHub's answers, and asks GitHub only for what changed. A
  copy of the last minute answers alone, and the answer says its age. The runner, a claim and each other act ask GitHub.
  GitHub counts the questions of the person's page and of all their sessions together. Once 4,000 are used in an hour, a
  session's reads answer from the copy until the hour is over, and the answer says so: the rest is the person's.
  Each read of all cards also writes the cards that wait for the person, with the time, into a small file beside the
  copy: another program shows them from there and never asks GitHub. Each door, which is the page, the commands, the server of
  an agent and a job, counts its own calls of the last hour as totals: how many, how many were conditional, and how many GitHub
  answered with "not changed", and it keeps what GitHub said last of the hour. `calls` says it for the doors of a machine, and a
  job writes it into its log. A read of all cards takes a blocker from the card's text where GitHub's counts at both ends agree
  with it. A round's own questions are conditional too. Labels go out as those to add and those to remove,
  never as the whole list: a label that the person sets in that moment stays. (UC3, UC5)
- h. A card whose form is broken is in no queue, on the page as in every command, and each names it apart. A worker still
  takes one that was sent back, to repair it. (UC3, UC5)

**R4 Pushing work and Git.** The tool shall take work back only through the template:
- a. `push` checks the chapters of the target state and refuses with every gap. `check` with the card asks the same function, so
  it names everything that push would refuse, and the template holds every part push asks for. Each update adds a row to
  `## Versions`: the date, what changed, and who made it, which push fills in. Nothing asks an agent for its model, and
  the tool writes none into a card's text. A line that a hand-in adds or changes holds no secret, no email address, no
  name of a machine or of a company's own GitHub, and no home path with the name of a user; an invented value and code
  stop nothing. The refusal names the line and the kind, never the text. The same holds for the text and the title of a new
  issue, and for a find, an answer and the evidence of a second look that a command writes. The one door of the commands and the jobs reads each
  text once more before it goes to GitHub: a comment goes out with a … in the place of private data. (UC4)
- b. A design needs no branch. Claiming a build makes the branch `work/<id>` from the base branch (`runner_base`),
  with the blessed text as its first commit; pushing the build opens the pull request. A cloud session may not write a branch through GitHub's
  API, so there the claim makes it with `git push`. Each text that an agent gets names the project's own base
  branch. A session pushes its commits itself. Its hand-in of a build is refused where the branch on GitHub holds no work
  of it, or not the commit of the checkout, and names the command; or the worker says that nothing had to change, and the
  card says so. (UC4)
- c. A card that fails its own checks is sent back for rework by the tool. No worker steps over it. (UC3, UC4)
- d. No check passes by leaving something out. A question to the person, with its options, is a good hand-in: only a
  question with no options is refused. A choice the worker made in place of a question is a row of its own (`Choices`),
  with the other option. A refused hand-in leaves its points (questions, choices, deviations) on the card. The next one
  keeps each point, or a row of Choices or Deviations names what became of it; else it is refused, and the refusal
  names each point that is gone. The same holds for the points of the card before the hand-in, except those the person
  answered, and for the requirements in `serves`. (UC4, UC5)
- e. The tests fail first. Where the setting `red_tests` is on, a design brings its new tests as code blocks. The first line of a
  block says what it is: `<language> <path>` is a new file at that path, `diff` a patch, and any other block is only shown. `red <file>`
  runs them before anything is built, in a worktree of the base outside the checkout, with a time limit and no token, and the worktree goes
  also after an error. Go, Node and Python have a row each that says how a failure reads. Only a failure at the test's own check
  counts: a test that passes, is skipped, does not build, crashes, runs out of time, misses a file or a program, or fails in a way that nobody can
  tell is refused by its name. A test of several parts is red where a part fails at its own check and none fails otherwise. In a file that a patch changes, a test that
  reads the same before and after the patch does not count. At least one test must be red. A design with no test is refused, unless a row of its Choices starts with "No new test"
  and says why. The hand-in asks it, never a card that waits or is blessed. `push` runs the tests before it writes; in a run the job of the agent
  runs them at its end, and the hand-in reads the answer as data: they never run in a job that may write on GitHub. A build's hand-in runs those of the blessed
  design again, where the branch began: one that was never red needs a deviation that names its file. (UC4, UC7)
- f. A build stays inside its design. `push` reads what the branch changed from GitHub's comparison with the base, for a session and a run alike, and refuses with every
  problem at once: a file that no entry of `where` holds (a renamed file counts with both names; one that was moved in the base since the card was made counts by its name today; an entry may start with its repository
  and end with a note, and one of another repository allows nothing here); a test file of the Design that the branch has not as it was blessed (of a
  patch, each line it adds is still there); and a file of the setting `contracts` in which a block changed that D2 does not name in backticks. A
  block begins at the left margin and goes by the quoted name of its first line, else by the word it begins with; comments do not count. The way around each is
  one: a row of Deviations that names the file in backticks and says why, which the refusal prints ready to fill. At 300 files, the
  most that GitHub names, a deviation says "more than 300 files". Then `push` writes `### Changes` as the first part of the Implementation, a line
  for each file with the lines added and removed. (UC4, UC5)
- g. A blessed design stays as the person blessed it (SE's F56.b): its front matter, Overview and Design, from the bless until the issue goes back to
  its design. A hand-in that changes them is refused, and the gate undoes an edit from outside and says so. Rows of Versions, the Implementation
  and the Field report are free. The person's text of a bless with changes stands in the first commit of the build; the design
  itself stays, and the Implementation says where the build follows that text. A change that somebody makes in a text while a worker works on the issue is no
  longer lost unseen: the gate keeps its lines in a comment, and the hand-in names each one that it lacks. (UC4, UC5)
- h. The tool writes into the Field report of each build where the time of its run went, as the part `### Run`: one line with the split of
  work and waiting and the tokens, and a table with a row for each step (when it started, its share, what ran, and what it was for). It
  makes the part from the record of the run: the stream of the runner's agent, or the transcript of the session since its claim.
  Everything stands in shares of the run. No issue holds a measured time, so a hand-in with one in F1 or F5 is refused. The minutes
  stay on the machine beside the saved copies, or in the log of the job. A command shows its program, its sub-commands, its
  flags and the paths of the project, and nothing else. Nobody else writes the part: one that stands there is replaced. Where
  nothing can be measured, the part says why, and the hand-in goes on. (UC4, UC5)
- i. No design departs from a decision of the project unseen. The setting `records` names the files of the decision records; a
  record is a heading `### DEC-<id>` whose bullet `Applies to` (or `Element`) names issues, groups, ranges, elements, paths or
  "every issue". The hand-in of a design is refused for each record that applies and that its list `### Records` does not name as
  `kept` or `replaced`, with why; the refusal has the ID of the record and the words that matched. A build whose design
  replaces a record is refused until the file on its branch says so. A design that waits already is not sent back for this,
  and without the setting nothing is asked. The page shows a kept record grey, a replaced one yellow, and one that the list
  leaves out red, and an opened line has the text of the record; a design with no list shows nothing of it. (UC4, UC5)
- j. A hand-in tells its story (24 Dec, on a phone: "I do not understand what I bless"). The section `## Story` of the text has the effect as a headline, `Today` (what is
  wrong for the person now) and `After` (what they get), in their words. The push refuses, with every gap at once: a line that is missing; a sentence of more than 25 words; a file,
  a test, a code name or the ID of a row in it, while a command that they type may stand in backticks; a question to them whose Proposal does not say the advice, and what follows from
  yes and from no (`<advice>. Yes: ... No: ...`), asked so that yes takes the advice, which no program can see and the second look asks; and a remark of their last answer, in its text or on a line, that no item under `Since your answer` takes up. An item
  quotes three words of the remark or more, and says what became of it. The words of any open point that waits for them hold to the same. No program can say whether the story is
  true: the second look tells it again (R5.aa). A new issue may leave the section out, and one from before that waits is not sent back for it. A step (R2.e) has none.
  The yes to a result covers its story; the yes to a design does not freeze it, for the build says what was built. (UC4, UC5)

**R5 Review.** The tool shall keep the person's acts the person's:
- a. Only a person blesses, sends back, parks, drops, marks urgent, plans and backlogs. What the tool passes or sends back
  by itself (o, s) is a record of the tool, and says so: nobody else's yes is ever written as the person's. (UC5, UC2)
- b. Only a card that waits for a person can be parked. (UC5)
- c. After an output's bless, the tool merges its branch, once the check passes on the merge (k). (UC5)
- d. The page works on a phone: every act is one or two taps, and the page loads from a saved copy without asking
  GitHub again for cards that have not changed. Nothing scrolls to the side, from 360 px up: "I never want to have to
  scroll to the side" (the person, 22 Dec). A drawing is laid out for the width it has, and stands in the middle:
  "figures and diagrams should be centered". (UC5, UC2)
- e. The design of the page is the person's: nobody changes what it shows unless they ask. Its tabs are MVP, List,
  Plan and Statistics. MVP is the first tab and shows one card, the most important one, in full. Around the card stand the tabs, the
  drop-down of the repositories, the menu and the buttons, and no other text. Statistics shows one repository over its days, and asks GitHub only when the
  person clicks Update (23 Dec: "a list of statistics ... over time filled from Git", "you would not update automatically"). First the
  burn-down ("to me, the burn down chart is the most useful"): the open issues of the plan, and for each day the new, the finished and the
  dropped ones; over it the day we arrive, as a range that counts new issues, or that there is no end at this pace. Finished has the person's
  yes; a dropped issue is in no pace. Then what waits for the person, what agents can start, what lies in the backlog, how long the check on
  the main branch takes, the lines of code, what the repository takes at GitHub with its branches and history (23 Dec: "how big is that thing, and does it make
  sense?"; its row asks for the largest folders and files when it opens), and the number of tests. Code is what people of the project write to run, so documents, pages,
  generated and foreign files are left out; it is read at the last commit of each day, and the tests are counted for the day of a click. One
  sign, "Clean up", stands under the headline when that check takes too long: over 10 minutes on two days, or over 5 for a week, until a day
  has 5 or less. All numbers stay on the device, never in Git. A click loads only what these need ("you only download what you need").
  The lines are GitHub's own count, which may take one more for the end of a text: the texts that the page reads tell that. A last line without
  an end is a line, but where GitHub takes one more, it is none. Where GitHub does not give one part, the others are
  there, the old numbers of that part stay with their day, and one line says why. (UC5)
- f. The versions of a card are a table at its top, newest first: the version, and the first six words of what changed. The
  person's own answers stand among them as "Your action", each above the version that waited when it was given, by the times
  of the hand-ins; where no time tells, above the newest version it can belong to. A row opens to its date, event, author
  and the whole text. Each other table of a card shows one line for each row too, at every width: a tap on a row opens it whole, the next one folds it, and
  only a row that is cut has the sign for it. What changed is a label of at most six words: a hand-in or a new issue whose new row has more is refused, and an
  old row stays. (UC5)
- g. The person's answer is for the text it was given on. A line whose text has changed has no answer, in any view. What the
  person typed stays with its card: over a write that failed, and over Park. (UC5)
- h. When an agent answers a note of the person, its answer stands folded over the card, headed "Answer to:" and the first
  words of the note. A find that an agent put on the card since its last hand-in (R2.d) stands there too, headed by its first
  sentence, so the person knows of it before they answer. Where such a comment says that it replaces the text of the issue, the page says over that text that Bless does
  not cover the comment, and the round gives the design to a worker, who brings the comment into the text. Nothing else is shown so: no message of the tool, no message of a bot, no footer of a session. (UC5)
- i. The page asks GitHub only for what changed since its last read, and keeps one record per card. A new dependency
  link changes no card: the page finds it with the whole list, at most every five minutes, while a view shows what is
  blocked. MVP reads the comments only of its card and the next one. (UC5, UC2)
- j. The open points of a card are in sight when it opens, in the order of how much they matter. Red comes first: it blocks the
  bless until the person answers. Then yellow. Inside a colour, a point that states its criticality, or its impact and
  likelihood, stands by that, the highest first; then what the person decides; then the order of the card. A point
  written beside the table, and the open points of an older card with no table, show there too. `waiting` uses the same
  order. It names first each deviation from what the person blessed, which the page keeps behind the count of its grey lines,
  then the questions, then each choice the worker made. (UC5)
- k. When GitHub refuses the token, one short dialog asks for a new one, and the
  page goes on with what it holds. A browser with no token takes the one that an earlier cockpit left there, unless the
  person took it away; else one short dialog asks for it, and without it the page shows its saved copy, with a small link
  to paste the token. The page says "Nothing waits for you" only when it has read every repository; else it says
  "Not read yet", or "Reading…" while it reads. (UC5)
- l. An answer goes out at once and stands. With no network, with a refused token, after a fault of GitHub (5xx), or while GitHub asks the page to wait, the answers stay on the device, also over a
  restart of the page, and go out by themselves when it is back. So does what the person has typed. Right before it writes, the page
  reads the card. If its state or its text is no longer the one the answer was given on, the page writes nothing, throws
  the answer away and says so in one short sentence.
  The tabs of a browser share the answers: one tab sends each of them once, and every tab hears what became of it, also one that
  opens later. An answer that GitHub refuses brings its card back with the reason. A card stays away only while its answer waits or
  is written. Where the browser cannot keep an answer, the page sends it from its memory, and one sentence says to leave it open.
  It never puts a label back on a card that has moved on. Where a label could not be written, the page tries it again
  under the same rule. A reply of GitHub that gets lost may leave the same record twice: the newest one counts. A card the
  person has answered is not listed; it comes back into the queue by itself when it needs them again. (UC5)
- m. The waiting cards stand in the order of R3.e. This is an order only: no text of the page speaks of it. A card that MVP
  has shown stays until the person answers or parks it, whatever changes meanwhile. Its Bless, and the one of an opened row
  of the list, waits until its text is there; while GitHub cannot be asked, that is the text the list brought. The next one is the first of the order
  at that moment. When a card that blocks others closes, the page reads the links again within a minute. An iteration that
  the person did not choose hides no card that waits for them. (UC5)
- n. Where the host serves `site/sw.js` beside the page, the page opens with no network once it was open before. The
  network goes first, so the page is the newest one whenever the network answers. After five seconds with no answer the
  last page seen opens; a newer one that then comes takes its place, and what was typed stays. Without that file the
  page works as before (R9.a). (UC5)
- o. The tool merges (`flow-merge`; the setting `merge`), and only a round of the integrator or a person starts it. An output needs the yes of the person. A session writes with
  the token of the person and says so (`by`: `session`): its yes to a design lets the build start, and its yes to an output counts only with the words of
  the person in quotation marks and the number of the issue. One
  rule accepts it without: its design has its yes, of the person or by the rule (s), each check of it is green, and nothing a person sees has changed.
  The worker does not say so: the tool reads the difference of the build. The setting `visible` names the paths a person
  sees; a text in the code that changed is seen too, and in doubt a file is seen. A test is never seen, whatever
  a path of the setting says: `**/test/`, `**/tests/`, `**/__tests__/`, `**/testdata/`, `**/*.test.*`, `**/*.spec.*`, `**/*_test.*`,
  `**/test_*.py`. The record says "Accepted by the rule:
  nothing visible changed". It names the files, and a line for each choice, deviation and open point of the worker. A hand-in that
  changes no file is no question to them either. Its Implementation says `In the base already: <commit>`. Where git
  confirms that commit, the tool closes the issue by the rule and names it: it is newer than the issue, changed the files that
  the issue names, and was not taken out again. Without it a worker gets the issue back once. An output waits for the person where they see the change, where an open point asks them for a decision, where they set the
  mark with-person, and where they sent it back before. A mark that the tool set has its answer in the bless of the design.
  A check that is not green, or a branch that is not there, goes back to a worker once, before the person sees it; the
  second time it waits for them, with the reason. A step of the process (R2.e) waits for the person, but for one that says `bless: no`: that one goes in
  when its rows are green and no open point asks them, whatever it changes but the tool's own file and the workflows. The mark with-person, a send back by the person and `by_rule` hold it all the same,
  and its merge names nobody who blessed it. Where each row that is not green ends with `In the way: <why>`, it waits for
  them at once, with that sentence: a worker could do no more. What is `Missing:` alone is no reason, and neither is the text of the
  template. Only an answer of the person starts the count of the reworks again, or ends a question of the tool; a plain comment does neither. Where it asks because no rework is left, a bless runs a red check once more, and gives a conflict to a worker once more. At most `max_workers` cards wait for a rework at once, the one that most
  others wait for first.
  A round starts `flow-merge` again only where such a card has changed since the last look, or the settings, the workflows
  or a tool that the project holds, or a repository variable `FLOW_<NAME>`; and each
  hour while an output with its yes waits.
  The tool merges only the commit that the hand-in before the yes names, by its pull request. One merge at a time: it
  merges the newest base into the branch, runs `runner_check` on exactly that commit, reports each green job as a status of
  the commit, and lets GitHub merge that commit alone. Where the setting `runner_check_jobs` names jobs, they alone decide; another
  red one holds up nothing, and the comment of the merge names it. Before a merge the tool names each other output that changes a file of this one too, by what
  their branches change, in the order in which it takes them; the comment of the merge says the same. A file of the setting `shared_files` does not count. The tool merges in a way that the repository and the rules of the base allow:
  a merge commit, else a squash, else a rebase; `setup` says so where none is left. After a squash the commits of the branch are not in the base, so the
  proof that the base holds the work is another: merging the branch once more changes nothing, each file of the branch stood in the base as
  the branch left it, or GitHub says that its pull request was merged at that commit. Held means now: work that was taken out again is not held.
  Words prove little: a commit that names the card counts only where it changes a file of the card's `where`, or the file that such a one was moved to since the card was made, as Git tells, and only while each file that
  the card's own commits added is in the base, or a later commit took it out on purpose. A merge that left it out is no purpose: the tool names what
  is missing and that merge, and a person looks. And also with that proof the yes of the person closes nothing by itself; the integrator closes the card with that proof (`close`: a commit of the base and its files, after the yes; a yes with changes counts once nothing of its words is left to do, and `close` says what became of them). What nothing proves
  is named apart, "not proven, look by hand", and goes back to no worker by itself.
  An output whose work the base holds already is never built again: it waits for the yes of the person, and `round` names all of
  them in one line, with the proof. Only a branch that is gone, with work that the base does not hold, goes back. Where the base has moved, it starts again. So the rules of the base
  hold for the tool too, and it needs no right to pass them by. Then the card closes, and what waited on it may be built. A
  blessed output that is not merged frees no build. A conflict or a red check sends the card back for rework, twice at
  most; then it waits for the person with one sentence. For a red check the comment names the tests that failed and what the first of them
  said, or the end of the step that failed, within a bound, and links to the run, which holds the whole log. A check that GitHub does not show yet, a moment after its start, is no refusal: the tool
  looks again. A yes with changes sends it back for the changes, and the new
  output waits for a yes. After a conflict or a red check the yes of the
  person stands where the worker who handed it in again changed nothing that they see. The tool compares with git's own merge of the blessed commit and the
  base that was joined: each file that differs is one nobody sees (`visible`), or the card changes the same lines of it as before. The Design is the one
  they blessed, no row of Choices, Deviations or Open points is new or changed, and each check is green or as they blessed it. Then the tool says
  so in one line, "Your yes stands: …", checks and merges. Else it asks for a second yes, and the sentence names the file or the row. A conflict over which the
  yes stood counts no rework; a red check does. Provisional work, and work that stands on the shared branch (y), always asks. The same sentence comes with each merge the tool may not make: a branch that changed after the
  hand-in, a text that changed after the yes, a rule of the base it cannot meet. A blessed
  output with no branch is no question to the person: it stays done, and `round` names it for the integrator. The job that merges runs no agent and no
  code of the project. (UC4, UC5, UC7)
- p. An output that went back to a worker after its yes needs a second one only where the first does not stand (o). While the merge has not looked
  yet, nobody is asked; then `round` names the card with the sentence of the tool, or with why it went back, what the worker did since, and each deviation. What stands still without a session or the integrator is named by `round`, with one sentence for each card that says what
  sets it going again. The page does not show it. (UC6)
- q. The repositories are one list on the device, at the top of the page. Closed, it shows how many there are and one light:
  green when all are green, else a yellow and a red one with their numbers. Open, each has a row: its light, one sentence
  why, what repairs it, and Remove. Red: the page cannot read or write it, or GitHub does not answer. Yellow: it works,
  and something is missing, or a run on its main is red. Then the row names each red workflow, whatever else is wrong: how
  long, how many runs in a row, the reason, and what only the person can repair. Runs that the token may not read are
  said, never shown as green. The page asks at most every five minutes. No light is a colour alone. Remove keeps the token, so adding the repository
  again needs none. The link's `#repos=` adds to the list, and never one that the person removed. (UC5, UC9)
- r. The plus asks for a repository and then names, in order, what the flow needs there: the repository, a token, the
  files, the labels, what its workflows may do, the Claude sign-in, a rule for its base. Each step has its direct link and a
  sign: done, to do, or not visible to the page. GitHub's page for a new token opens filled in, with "Issues: Read and
  write" and, for a private repository, "Contents: Read-only" and "Actions: Read-only". A token that reaches the repository already is named. The
  page makes the labels itself, and gives the text for the agent that does the files. No secret is typed here but the
  GitHub token. What is missing turns the light yellow; the page looks once a day. (UC9)
- s. The list is one table with one level of headers, from the start by the state of the card: what waits for the
  person, what is being worked on, the buffer, what is blocked, and the problems. They fold, and one with no card to
  show is not there. Only the header of the buffer stands with no card too, as "Buffer (0)", once every repository is read; it has nothing to unfold. A folded row shows the rank, the title, the shares of green, yellow and red, the group, the
  buttons, and "parked" on a parked card. The opened row shows every other attribute, and the card. The group is an
  attribute of the card: `group` in its front matter as it stands, else its ID up to the first dot. Rank 1 is the most
  important: what waits for the person in the order of m, what a worker can start in the order of R3.c, then what is
  being worked on, what is blocked and the problems; the parked cards last. The header of the buffer also says how many
  issues the agents finished a step of in the last 60 minutes, "N done in the last hour", with 0 too: a design or a result handed in, or
  the issue closed as completed, each issue once; what the person does counts nothing. It asks for the new comments only where an issue has changed, goes down by
  the clock, and is not there while the page cannot read each repository. A number that is not read yet shows as "?", never as 0, and
  a count of cards that are not all read has a plus; both fill in by themselves. The list starts by rank, and sorts by each
  column inside its headers, the shares by green. Its options menu groups by state, step, group, repository or
  nothing, filters by the values of each field and by words, and picks the columns. The words are the filter language of SE and
  obs-html: a word, `name: value` with the name of a column, and, or, not, brackets and `*`. It reads no `/pattern/`: no text of a
  filter may lock the page. Another word before a colon is a word like each other. A text that cannot be
  read keeps the last filter that could, and one line says why. The device remembers all of it,
  and the folds. A filter only hides rows: it loses no typed text and no answer, and changes nothing in MVP. A tap
  beside the open menu only closes it. Park, a sort and a new grouping leave the page where it is. One comment box is
  open at a time. (UC5)
- t. A tap goes only to the card the finger aimed at. An answering button takes a tap only when it stood under that point, for
  that card, for half a second before the finger came down. It does not matter what moved it: a poll, a message, a sort, an
  answer or the person's own scroll. The same holds for the folds beside the buttons, in the list, its opened rows and MVP.
  The keyboard is free of this. (UC5)
- u. Beside the metadata of the Overview, or under it on a narrow page, a small diagram shows what the card is for: the use
  case, the story and the value of the first requirement it serves that does not hold for every card. The project's trace
  file states them (`way`, `every`); a file without them draws nothing. Beside it stands only what is on the same way,
  with the same use case and the same value; the rest is not drawn, for "Serves" in the metadata names all. What holds for
  every card stands in the details of the card. A box shows its details on hover, focus or a tap, and lights each way
  through it. A step nobody names is an empty dashed box, and a line the file does not name is dashed, but
  not one to a value that every story serves without naming it (`implied`). (UC5)
- v. The list "All issues" of the Plan shows the streams of each repository (R2.f) as a progress map: for each stream how many issues are left, the day it
  probably ends, and how that stands to the deadline, with a bar of what is in work, waits, is ready or is blocked. It is folded,
  and its one line says whether all streams are in time. An opened stream lists its issues in the order of the schedule, each with its
  day. The green points that the file names stand below, and an issue that crosses a gate stands apart, with its reason. The page asks
  for the finished issues only while that list is open, every five minutes at most. No measured time leaves the memory of the page:
  neither its storage nor a request holds one. (UC5)
- x. The Plan is a road (23 Dec: "like either a skill tree that's filled in or like a process that's walked through", "when you open that plan, you get jumped onto the
  level where we are currently at. And then you could see that maybe on one branch we're farther than on the other"). Each branch, the letters of the ID, is a line from
  what is done at the top to its last open issue, and all lines end at one height: the one that stands higher has more to go. Two borders cross them, how far it is built
  and how far it is designed. Provisional work stands under the first, with a look of its own that shows without colour: it counts neither as built nor as done.
  Milestones, also those with only the milestone label, stand under the lines as goals, with the number of issues to go. A number is `?` or `8+` until all it counts is
  read, and the goals keep their places until then. At the top stand the totals: done, waiting for the person (the number and the order of MVP) and blocked behind that.
  The Plan opens with the band between the borders in the middle of the screen, unless all of it is in sight from the top or the person scrolls first. This is so with the
  first map, and the band stays there, in sight, while the rest is read. New data later moves neither the lines' places nor what they look at; other repositories order the lines
  anew. A tap on a line, a stop, a goal or a number shows its issues, on a phone in a sheet at the bottom: what blocks each, what it blocks, and the way to answer it in
  MVP. What the tap marks stands above the sheet. After Answer, the Plan opens on the same list. "All issues" is the list with the states, of the same issues. The issues
  that are done are read for the Plan alone, once for each device and repository, then once in a visit what changed since; MVP and List never ask for them. (UC2, UC5)

- w. The message of a merge says in Git which issue it was, who blessed it and when: `SE-Issue: <owner/name#n>` and `SE-Blessed: <login> <time>`, beside the
  note of a release; for a step also `SE-Step: <step>` with the evidence that was blessed: `SE-Inputs` and `SE-Output`, the hashes in the newest
  checkpoint of the step on the branch. So SE reads the bless from Git and asks GitHub nothing. Only a yes of a person writes these lines.
  A squash drops the commits of the branch: its message also holds the newest checkpoint of each other step (`SE-Step`, `SE-Inputs`, `SE-Output` and,
  where it has one, `SE-Review`), oldest first and before `SE-Issue`. (UC4, UC5)
- y. Work does not stop for the review (22 Dec: "make decisions yourself and mark them as provisional. And then provisionals also end up for me to review.
  But you can continue to work"; "I'd rather we do some work and throw it away because it turns out it wasn't correct than waste this allowance"). With the
  setting `provisional` (off; on; or paths and groups, as `by_rule`), a session may build a design that still waits for the person, and a build may stand on work
  that is handed in and not merged. Its worker decides each open point of the design itself, as a row of Choices that names it (`OP1: ...`); a hand-in that leaves one
  out is refused. The issue has the mark `se:provisional`. This is no bless, and no page and no record says so: no rule accepts it, and nothing brings it into the base
  or closes it before the person's yes. They review one thing: the design, the decisions and the result, with the word "provisional" on it. Each decision has Keep and
  Change, one tap each; Change without a word takes the other option, and asks for the word where none is named. One Bless takes all of it, as it stands: where the work, the decisions or the design change after
  it, or the merge does not go, the next Bless is for all of it again. A send back carries the decisions that they changed, and names the issues that
  are built on it. A design for a human (`se:with-person`) and a parked one are never built ahead. `review_ceiling` holds no provisional build, and no run of the API
  makes one. (UC3, UC4, UC5, UC6, UC7)
- z. Provisional work has one shared branch (22 Dec: "a provisional main, and then like a provisional dev, and then everyone goes on that ... and then we can later move stuff from
  there to our dev. Just make sure we're not blocking ourselves, or we're not having to redo stuff"): the setting `provisional_branch` (`provisional/dev`). It is one line of
  commits, and each commit is one change, its difference from the commit before it. The change belongs to one thing: an issue, the base that comes in, or something that goes out. Nobody
  looks below the line: a squash, a rebase or a merge on the branch of a worker says nothing of whose a line is. Each hand-in is one commit there,
  `Provisional <ID> #<issue>`, with its decisions as lines under "Provisional decisions:". Handed-in work with a blessed design joins too. A provisional build starts from
  this branch, and the branch takes in the base whenever that moves. The bless of an issue moves its own change, and nothing it stands next to, to the base, once the check is
  green on it: a branch that began at the base goes in as Git merges it, like every other issue; from any other the change goes alone, as one commit. Where Git cannot move it alone, or its check is red alone, the tool names the issues that must go first, and the page shows them as one group. A no takes the change
  out again and names what stands on it; the rework starts with that work back in place. Only a no of the person, or their close of the issue as not planned, takes work out. Where later work changed the same lines, it stays, and the rework goes on top; where the two no longer fit, a worker gets the one that stands on the other. One command of the
  integrator, `provisional`, does all of this that is due, and gives the decisions of the commits that somebody made by hand to their issue, for the same review; what somebody
  wrote there stays. It lists each commit that names no issue, and `--commit <commit> --card <n>` names it: that issue is read once more, also after a yes. So is an issue whose work somebody
  joined there by hand otherwise than Git merges it. Where the base conflicts with the branch, nobody solves it there: the merge of the issue sends it to a worker. Where the shared branch was gone, what waits joins it again from the commit that was handed in. A dropped issue goes out in any case, and what no longer fits without it goes back to a worker. With the setting off again, the command ends what was begun
  and touches no other issue, and the merge of any other issue looks at this branch only where its commit stands on it. No push to the branch is forced. Right before anything goes into the base, one last
  look counts: what goes in is the sum of the changes of issues whose newest answer is a yes to exactly that state, each line, file and mode as often as they add it or take it away, no more and no less; what the base did itself counts once. A line that the branch of an issue has too, and that another open one brought, goes in with that one. Else nothing goes in, and the tool names the lines: what another open issue brings goes in with that one, and where none does, a worker gets the lines. A hand-in brings no branch that nobody handed
  in. It names the new lines of the base that a merge in it left out, and the issues whose work went out after a no and stands whole in this change again: the person decides with that before them. (UC4, UC5, UC6)
- aa. A design starts without the bless of the person by one rule (22 Dec: "designs I would not notice. I guess yes"). All of it must hold:
  its checks are green; it serves a requirement that exists, in the trace or in the project's file of requirements; no open point
  asks the person; it says itself what a person would notice, and says `noticed: nothing`; a second agent, not its author, looked for something and found
  nothing, and its word with its evidence stands on the card for this text; no file it names is a document, a page or a text of rules that
  a person sees (`visible`); and the person marked, parked or sent back neither the card nor one of its group (the first part of its id). The round
  asks, and starts one session of a small model for the second looks. It answers its questions apart: would the person notice it (in doubt, yes), does it still fit what is there, is there a gap, and would
  the build be right? Something seen goes to the person. A design that is wrong or weak, and that nobody would notice, goes back to a worker with the remark, and
  the second time to the integrator; the person hears of neither. A design that says "nothing" and still waits is named with the reason. The build is judged
  as every other (o): one that changes something a person sees waits for them.
  Every other new design gets a second look too (the setting `design_look`; 24 Dec: ten real designs, nine with a gap that somebody would notice), for two things
  alone: does it still fit what was decided and built since, and would a builder have to make something up? A gap goes back to a worker with the remark, once;
  after that the remark stands on the issue, and the person decides. The look holds up nobody: they may answer before it.
  Where the issue tells its story (R4.j), that agent first gets the first screen alone and says what changes for the person and what their yes does; then it gets the rest and compares. A
  difference is a gap too, and so is a choice of the agent that the person would notice. A result with a story gets the same look, once for each text, but for one that comes back
  from its merge. What it said stands on the issue with its word. (UC4, UC5, UC7)
- ab. The person keeps the brake. `retro` counts what went in by the rule and names each case that the person changed afterwards (sent back, reopened, or
  corrected by a card that says so with `corrects`), with the kind of decision; and how many designs a second agent sent back. It names no threshold. One setting, `by_rule`, switches the rule off or narrows it by
  path or group, for designs and builds, from the next round on. (UC5)
- ac. A release is written from Git (22 Dec). Where the build of a card changes something a person sees (`visible`, as in o), the message of its merge
  ends with one trailer: `Release-Note: <the first sentence of the card's Outcome> (<ID>)`, for a merge commit and a squash alike. Another build has none. It stands in the last
  paragraph with the other trailers, so that Git reads it (`git interpret-trailers --parse`). (UC4, UC5)
- ad. A bless forwards a fix to a later issue: a line `forward to #12: <fix>` in its text, on the page and in the command `bless`. The fix becomes
  an open point of the Design of that issue, or an entry of its `inherited` where it has no Design yet, and says which issue it came from. Nothing
  else of the plan changes, and a bless with only such lines is a plain bless. The named issue is an open work item that waits for the blessed
  one, directly or through others, and its design is not blessed yet; else the bless stops with the reason, and nothing is written. The same
  line again adds nothing. A hand-in keeps the point (R4.d), and a design answers each inherited fix in a row that names its issue.
  A step (R2.e) forwards to every open work item whose design is not blessed: no link says what comes after a step of the process. (UC5)
- ae. A change of a requirement, a decision or a test travels to each open issue that rests on it (SE's F57.i): `changed F12 --what "<what it says now>"`.
  An issue rests on an ID that its `serves`, `in` or `refs` name, or its Overview or Design; F37 finds F37.b. With `--wording` only words changed: the
  issue gets a row in Versions, and a bless stands. With `--what` it gets one open point, or an entry of `inherited` where it has no Design yet. A design with
  a yes that nobody builds yet then waits for the person again (the move `align`). An issue in work or sent back gets a comment, and its next hand-in keeps the point or
  answers it (R4.d). The same change said again adds nothing, and with no option the command only lists the issues. A result that goes back names the open issues that wait for it. They keep
  their state, for no build starts before what it waits for is done. (UC5, UC6)
- af. What the person does on an issue is answered there, for they may read no session all day (24 Dec, a day played on a copy of the board).
  A plain comment of theirs on an issue that waits for them is work: the round starts one session, which answers with `reply`, up to ten at once. The answer
  changes no design: it says that Send back does.
  The notes that they write on lines with their yes to an output are work too, for the merge closes the issue: the round names them, and the same session answers. A note that asks for
  something becomes an issue in the backlog that quotes it, and the answer names each line with its issue.
  A yes to a design that waits for other issues says so once on its issue, and names those that wait for the person.
  A build that needs their word goes back to them with `release --asks`: the question and the proposal stand on the issue, and a bless is the yes to the proposal.
  A yes to work that was taken out of the base again comes back to them, for nothing would ever merge it.
  The last round of an integrator (`round --last`) says on the issue they read next that nobody looks any more, and how they start the work again.
  A look for work (`waiting`) counts such a comment, and no issue that a worker gave back with a question.
  An output that the tool sent back for its merge asks for no word about what the person saw with their yes: its files outside `where`, and a row of its report.
  `joined` hands in an output again whose branch got the newest base before their yes, with the files joined by hand: one yes is enough then.
- ag. What an agent can do never waits for the person (24 Dec: "If you need an agent session, request it without involving a human ... In general. If something is missing you can just do, do it").
  A hand-in whose check or open point waits for a session of an agent is refused. The worker asks the integrator, which starts the session, and the result comes into the same hand-in. Where
  the integrator could not either, its words stand there, and the person hears it. (UC3, UC4, UC6)
- ah. An issue with a story (R4.j) opens on it, in MVP and in the list: the effect, Today, After, Your yes, You decide, and Since your answer, with their own words before each
  item. The tool writes "Your yes" from the state, and "You decide" from the points that Bless waits for: each stands below it, a question open with the advice and what follows from Bless and
  from Send back. All else is one tap away, closed: the shares, the choices of the agent, what an issue took, the rows of the template, the versions. What Bless waits for stays as it is,
  so nothing that waits for them is hidden, and "You decide" names the number of checks that are met only in part. An issue without a story shows as before. (UC5)

**R6 The loop.** The tool shall tell the agents how to run the loop:
- a. Each repository with work has one integrator (`integrators_per_repo`). It keeps up to `max_workers` worker sessions, each
  with one card. (UC6)
- b. While fewer than `review_floor` cards wait for the person, a design may run one step further ahead. (UC3, UC6)
- c. No number splits designers from builders: the order decides. (UC6)
- d. The person is the only bottleneck. While more than `review_ceiling` cards wait for the person (parked ones too) or
  are under way to them, no new design starts (a provisional build does, see R5.y): `pull` gives none to an agent or the runner, `propose` proposes none,
  and a run or a sweep that was started for one does not take it. Below the mark, only as many designs start as it
  leaves places for. The answer says why and what to do instead. Builds of blessed inputs, cards the person sent back
  and urgent cards still go. `--lift` leaves the mark out for one run, when the person asks for it. (UC3, UC5, UC6, UC7)
- e. The person starts one agent, the dispatcher (`how dispatcher`), and talks to it. A plain session does as well: told to work on the project or its issues, or only to go on
  ("let's continue", "what's next"), it goes by the flow before any other tool's next step and becomes the dispatcher by itself, by what the tool's server says to every session (R8.d); for a small direct question it stays what it is. The person may name several
  projects: `waiting` looks into each, and one that the session may not read gets its integrator all the same. Their sentence that they want to work is the go, as is a
  later "look" or "go on": the look comes at once, and where there is work the integrator starts with no question before it, unless they said to start nothing. No agent asks for
  a go-ahead for a step of its `how`; it asks only for the person's acts and answers. It stays free for them: it works no card,
  but a step of the process with them, once they say yes to it (R3.b), and waits for no other agent. At the end of a look it says what it started, and which issues wait for them in the page, with its link. For each repository with work it starts one integrator, as a session of its own titled
  `integrator <owner>/<name>`, so the person sees it. The dispatcher looks when the person speaks to it, and nothing
  else starts an integrator. At a look `waiting` asks GitHub anew, never the saved copy, and names where an agent has work now: an issue
  that a worker may take, a claim that nobody seems to work any more, an output for the merge. An output that a finished look of
  the merge left to the person is no work until it changes. It writes a repository's name as GitHub does, for the title of its integrator, and says for each how many
  ready issues wait for another issue or for the person, and which have a broken form. The look comes before any integrator: only where there is work does
  the dispatcher wake the integrator with a message, start a missing one, or replace a dead one: archived, failed, or running with its worker lost, as the list of sessions says it; never one that sleeps, and never by a time.
  It reads each page of that list, and starts none where a page fails. An integrator that finds an older one tells the dispatcher and closes itself. Where there is none, it starts
  none and wakes none, and says so, with what waits for the person. That message and the reports of its workers start the rounds of the integrator.
  It also ends each turn with one timer to itself, of `idle_look_min`: then it looks for work and at its workers. Work or a dead worker starts a round. After
  `idle_looks` looks in a row with no work and no worker at work it tells the dispatcher and closes itself. The person may say it another way, to either of the two. No scheduled
  task rings: the session it starts has no session tools, so it can start and wake nobody (tried; to try again when the tools change). A session keeps the tool of its checkout. So `round` compares it with the one
  on the base: where that is newer, it starts no worker, and once the sessions it started hold their cards, the integrator
  tells the dispatcher, which starts a new one in its place. (UC6)
- f. A call of a session may be refused, by a rule or by the check of Auto mode. `how` names for each of the three agents the
  calls this may meet and what it does then: it says it once in one sentence, tries no other way, and goes on with the
  rest. (UC6)
- g. Everything the integrator needs is one short tool, `round`. It ends the claims of ended runs, picks up a batch
  that is out, starts `flow-merge` where an output has its yes or may need none, and decides for each ready card: a session where it may need a person
  (`box_may_take`), the batch for a design that is not urgent, else a run or a session, whichever has fewer. It starts the runs and the
  sweep itself, at most `max_workers` at once and within `day_budget_usd`. While the API takes no work, has no sign-in or has
  spent the day's money, sessions take its cards. It answers with what only a session can do: the workers to start, each with
  its title, model and prompt and at most `max_workers` at once; the sessions to look at; and what to tell the person, each once.
  A workflow that is red on main is told once, and again when it was green in between; `waiting` names it as long as it is red.
  A card that a worker gave back in its own words is named with them, and starts again when the integrator says that the cause is
  gone: said once, it holds until a worker claims the card. A card on which two sessions ended with no claim is named the same
  way, and starts no third one until then.
  It names the sessions that the integrator started and whose claim has ended, each once, and the integrator archives them. A new integrator names the workers of the one it replaces to its first round, by their titles, so
  theirs are archived too.
  It says why the last look of `flow-merge` left a card waiting, and where the jobs run another tool than the sessions: the run
  leaves both as annotations of its job, which the round reads once for each look. What a call names is kept before the first question to GitHub. The integrator tells the next `round` which sessions it started and which have ended.
  Nothing wakes the integrator when a merge ends. So each answer says in `then` what comes next: one more round, with `wait`
  where a merge is on its way, or the end of the turn. A cloud session cuts a call after 60 s, so each call answers before: a round
  with `wait` waits half a minute, and says that the merge has ended, and does the next steps, or that it still runs, and asks for the next
  call. That goes on for three minutes. A merge with a long check needs hours for some results, and nobody has to watch it: then the round names a
  timer of 20 minutes, and such a look does not count as one without work. A call that was cut may come again with the same words: no run starts twice, no worker is named twice, and what nobody heard is said again. It works no card: one that was sent
  back `sent_back_limit` times goes to a worker on the next stronger model. Neither the integrator nor the dispatcher uses a
  shell in any step. (UC6)
- h. Two builds that change the same file are named before both run. `round` looks at the open cards whose design is blessed or whose build runs. For each file that
  two of them name in `where`, while neither waits for the other, directly or through others, it says one sentence, once. A folder does not count, nor does a file of the
  setting `shared_files`, in which parts only register themselves. A file that was moved since counts by its name today. Where both builds could start in one round, the first one starts and the second one waits for a later round. (UC6)

**R7 The runner workflow.** The tool shall run cards on GitHub Actions when the integrator starts them:
- a. A run works one card. It takes that card or none, and picks no other. The integrator's round starts it, or a person by
  hand. (UC7)
- b. The run claims its card when it runs, right before the agent starts. A card the runner may not take then is not
  taken (claim-lost). (UC7)
- c. Within `start_check_min` of a start, the integrator knows that the run works the card, or why not: each part
  (the claim, the sign-in, the agent's acknowledgement) shows its state as it ends (`watch`). (UC7)
- d. The tool proposes the box of each card (`propose`): a session for a card that may need the person, one batch at
  half the price for designs that are not urgent, either box for the rest. An API that takes no work (no credits,
  the spend limit, billing) releases the card with the kind api-closed, which is no failure of the card. While it
  lasts, every card goes to a session; after `api_retry_min` one card tries the API alone. The same holds where the
  API refuses the sign-in or the project's setup of the agent fails. Where the project has no sign-in, no run starts, and
  sessions take the cards at once: a round reads it from the names of the secrets, else from the newest of what the runs
  said and what `setup` wrote. Where nobody knows, it starts one dry run and waits for the answer. The sweep pushes each card
  as soon as its answer passes. Its saved state names every card it claimed until the card is pushed or released, and
  the batch that holds its answer: a sweep that ends early loses no answer. No sweep starts another. A
  round picks up a batch that is out and starts a sweep that fetches its answers, without paying for them again (`resume`
  names the runs). Two faults one after the other, or a cancel of a person, end the batch and free its cards. (UC7)
- e. A run has three outcomes: good, the card's fault, the platform's fault. The platform's fault is a lost connection,
  a refused sign-in, a rate limit, a GitHub or an API that does not answer, or an agent program that ends without a
  result. It never raises the card's model and never marks it for the person. Every call to GitHub and to the Claude
  API goes through one door, with one time limit and one retry; a call that makes something goes again only where it is
  sure that the first one made nothing. Only a second run in a row that ends on the same card with no hand-in at all
  marks the card for the person: the card may be what ends the run. No step has a time limit: the log of the job says each minute which step
  still runs. GitHub ends each job after six hours, so the tool ends a run before that (`work_minutes`). That is no fault of the
  card: its commits stay, and after two such runs a session takes it. (UC7)
- f. What the tool assumes about its platforms (Claude Code, the Claude API, GitHub) stands in one table
  (`src/node/platform.js`): the assumption, who leans on it, the page that says it, a probe, and what to do when it is
  broken. `platform` runs the probes in seconds, with no session and no model call, and ends with an error when one is
  broken. What only a session shows is not probed, and its row names the steps by hand. The runner installs one named
  version of Claude Code; a workflow tries that one and the newest one, by hand and when its files change. (UC7, UC8)
- g. Nothing runs by itself without the person's word. Work starts in one place, the round of the integrator (R6.g), or by a
  person's hand. The workflows that `setup` writes have no schedule, and none starts another at its end; `flow-gate` judges a
  card when it changes, and starts nothing. A card whose run is on its way gets no second one. A card whose run of the last
  hour brought nothing, that two runs gave back, or whose run was cancelled goes to a session, until it is handed in or a
  person writes on it, in a comment or a label. A dead claim holds only its own card: the next round or the next run ends it,
  or by hand `end-dead-claims` or `release`. (UC7)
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
  cards. Above it a round starts no run: sessions take the cards, and the person hears it once. A run or a sweep that a round
  starts gets at most what the day has left, so the runs that go on side by side may pass the ceiling by that much each. A
  run that used up the rest of the day is no failure of the card. A run that died reports no cost. (UC7)

**R8 Ask the tool.** The tool shall answer every role with node:
- a. `how <role>` gives the role's steps; `moves <card>` the open moves and who may make each; `help <card>` the
  filter or tier that keeps a card from being pulled; `settings` every value and where it comes from. `moves` and `help`
  read the card and the blockers it waits on; `help` reads the plan only for the place of a card that nothing holds. (UC8)
- b. Every answer that refuses names what to do instead. (UC8)
- c. The tool says when it could not read something it needs. A card of another repository: in the plain answer and in
  `--json`. GitHub's rate limit: in the refusal, with the time it ends. No settings file: a command says so on standard
  error. A trace: `check` refuses, and the page names the cause. (UC8)
- d. Agents call the commands as tools of an MCP server, `mcp`; people type them. The tools are the commands themselves, from the
  one table: one tool for each act, with what `flow.json` says of it, and whether it writes and what. An act that is the
  person's (`reserved`: bless, send back, park, urgent) is no tool, and the server speaks for an agent whatever its
  environment says. A tool that hands a file in reads it from the project or the temp folder only, and every tool works on
  the project's repository. A session that starts in a folder above several checkouts has no such server. There the dispatcher
  runs the commands of `how` in the shell, and the file of a checkout finds its project by its own place. (UC3, UC4, UC6, UC8)
- f. The server serves one role: `how` sets it, or `mcp --role`. Then it has the tools `flow.json` names for that role, and
  refuses any other, with whose it is. It keeps the role for its session, so a server that starts again knows it; another
  session, and a server with `--role`, never take it from there. The rules of a project may not count in a cloud session, and an agent file is only a
  text there, so the server keeps each agent to its work. The dispatcher's claim takes nothing but a step that is done with the person. (UC6, UC8)
- e. A command with no `--repo` works on the project's repository: `GITHUB_REPOSITORY`, else the Git remote. A command that
  `how` lists for a session runs as it is printed, in the project. (UC8)

**R9 One file.** The tool shall be one HTML file:
- a. The file is the page, the logic, the help, the settings, the roles and the setup. `node flow.html` runs it; a
  browser shows it. No second file travels with it. (UC9)
- b. A builder makes the file from the sources; nobody edits it by hand. (UC9)
- c. The tool reads its settings from its own section of a project file, or from a whole file of its own. It looks for
  them from the current folder up to the top of the Git tree. (UC9)
- d. `setup` walks the person through GitHub (labels, the workflow) and the Claude sign-in for the runner, and
  checks each step. (UC9)
- e. No project holds the tool (24 Dec: "Why put flows tool file everywhere? Only put the config and tell the agent to use the file from flow itself or pull it once. No need to
  have it in multiple vcs"). A project holds its settings, the workflows and the files of its sessions. A job takes the tool from se-flow's dev address when it starts, and stops where
  that gives no `flow.html`. A session pulls it once, when its server starts, into a place of its machine outside every project; where it cannot, it runs the copy of before and says
  how old that is, and without a copy it refuses. A copy that a project of before holds goes on to work, and `setup` says that it can go. (UC6, UC9)
- f. `setup --write` writes what the three agents of a project need: the server in `.mcp.json`, one agent file for each, and in
  `.claude/settings.json` an allow rule for each tool of the flow and each session tool their steps name (none for the end of a session), and a deny rule for
  each command that is the person's act. It allows no program with a wildcard. It merges: what it did not write stays, but for
  the wildcard rules it once asked for and Auto mode drops. A file it cannot read or did not write it leaves, and says so. (UC9)
- g. What each agent may do by itself is the person's statement. `setup --write` writes a draft of it into a file of its own,
  never into `CLAUDE.md`: it counts once the person has read it, corrected it and put it there. (UC9)

## 4. Out of scope for the first version

- Other issue trackers than GitHub.
- Other agents than Claude.
- Taking the tool into SE as a module: that is SE's side (SE's F66).

## 5. The work

The order of the work, who owns which files, and how SE switches over are in `PLAN.md`.
