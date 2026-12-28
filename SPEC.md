# se-flow: the specification

What the tool must do, and why.

The flow definition `flow.json` is part of this specification. Where this text and `flow.json` differ, `flow.json`
holds, and the difference is a bug in this text. The page's docs view (`flow.html#docs`) draws the definition.

## 1. Stories

**S1 Christmas.** The person goes home for Christmas. On the train they open the page on the phone, bless five designs,
send one back and mark the tool they want first as urgent. For the next days they look at the phone twice a day. Each
time, something waits for them: a design to bless or an output to check. Between their looks, the runner and the
sessions work through the plan, path to the urgent tool first.

**S2 One agent to talk to.** The person starts one agent, the dispatcher, and talks to it. It asks the tool `how` with
its role and gets its steps. For each repository with work it starts one integrator, a session of its own that the
person sees. The integrator keeps the loop of its repository and starts workers. Each worker claims one card, gets the
chapters to deliver, and hands them in with `push`. A push that misses a chapter is refused with every gap at once. A
question that only the person can answer is no gap.

**S3 A project without SE.** A developer has a small library with GitHub issues and no SE. They run `setup` in it, and
follow its steps for GitHub and Claude. The page shows their issues as a plan with milestones, and the runner works
their cards.

## 2. Use cases

| Id | Use case | Who | Main steps |
|---|---|---|---|
| UC1 | Put work in | person, agent | Get the template; fill it in the page or with `new`; the tool checks it; it is ready, or in the backlog where its text says so |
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
- a. `template <kind>` gives the template before any writing, with every rule of its check at the top, drawn from the
  data that the check reads; `new` and the page form check against it and refuse with every missing field at once.
  Nothing of the front matter is dropped in silence: `new` links the card to each issue that `blocked_by` names, here
  or in another repository, and refuses a name that is no issue, a key that does nothing and a line it cannot read. A
  hand-in keeps `blocked_by` as it is, for it makes no link. In a checkout of the repository `new` also refuses a file
  or a folder in `where` that is not there, with the name that comes close; one that the work makes says `(new)`.
  (UC1)
- b. A new card is ready. It goes to the backlog only where its text says so: `blocked_by` has the word `backlog`. Only
  a person takes a card out of the backlog. A card that an agent wrote names its session in its first version. No round
  starts the design of such a card before the person knows of it: they link it into a plan, mark it urgent, or send a
  session to it. One case needs no word of theirs: the agent marks it trivial by the template's rule (`design_trivial`
  and `implementation_trivial`), with the reason in row O3. The tool refuses the mark where it can see that it does not
  hold. The person still blesses its design, and its output where they see the change. (UC1,
  UC2)
- c. A milestone is a card with no content of its own: it is met when everything it depends on is met. An
  iteration is one milestone. (UC2)
- d. An agent attaches a find to an open card that it fits (`new --attach`): one comment, which the next worker of the
  card and the person read. A card that no worker starts again takes none. (UC1)
- e. A step of the process is a small card (`new step`): it names its step, and its one chapter is the result. It has
  no design to bless. With its result on the branch `work/<id>` it waits for the bless at once, with a pull request.
  Without it, it is ready, and its section Work says what to write; the claim makes the branch, and the hand-in brings
  the result. `after` names the steps before it, and `new` links to them. A name that no open issue has is refused.
  All else is as for every output. A step that a claim gives up is ready again and keeps its branch. A hand-in keeps
  `step`, `with_person`, `after` and `bless`. (UC1, UC4, UC5)

- f. `streams` says for each stream how much is left, when it probably ends, and how many days are left before the
  `deadline`. A stream is a line of issues that runs beside the others: the file of the setting `streams` names them,
  else the group of an issue does. The time comes from the issues finished lately; too few give no day. Lately is the
  last 14 days, and too few is fewer than 3. The time that an issue waited counts too. It names what waits for another
  stream (both issues), what no worker gets (with why), and refuses an issue that waits for a later milestone or
  another iteration, directly or through others: it counts in no stream. It only reads, and writes the measured time
  nowhere. The open issues of the current iteration stand in rounds of at most `max_workers`, each after its blockers:
  first what a worker has now, then what is urgent, then what most others wait for. (UC2)

**R3 Pulling work.** The tool shall give each caller the next card by one rule:
- a. One command, `pull --as <role>`, for an agent and the runner. `waiting` lists what waits for the person: it only
  reads, and nobody acts as the person by asking (`pull --as person` is its older spelling). `pull --card <n>` gives
  one card to read, and a claim gives the same: the text, the trusted comments and the chapters to deliver, so a
  worker asks GitHub for neither. (UC3, UC5)
- b. A worker gets only a card in a state it may pull from, with no claim on it, no open blocker, within the design
  depth, within the marks of the person's queue (R6), and, for the runner, not marked with-person and not marked as
  work that cannot run in an API session (`design_api`, `implementation_api`). A bless of a design that says
  `implementation_api: true` ends the mark with-person for its build (`bless_frees`). A step of the process (R2.e)
  that is done with the person is given to nobody, also after a send back, and no round starts a session for it: the
  session that they talk to claims it by its number. That is each step that says `with_person: true`, and each one of
  the first chapters (`person_chapters`, 4): there the person is at every step. `waiting` names those that are ready.
  (UC3)
- c. The order has tiers, then a score. Tiers: urgent, then the current milestone, then the next. A card a person
  marks urgent puts every open card it depends on, directly or through others, in the urgent tier with it. (UC2, UC3)
- d. Inside a tier, the score is the cost of delay divided by size: a weighted sum of the card's terms. How long a
  card has waited is not a term. A project sets the weights; the tiers and terms are code. (UC3)
- e. The cards that wait for the person have one order, on the page and in `waiting`: the first key of `flow.json` in
  which two cards differ decides. Parked cards come last, and before them designs with the mark with-person, for these
  are done in a session, not on the phone; the page says so on them and can bless them there all the same. The links
  are those that GitHub keeps, never the text of a card: where a text names an open blocker that has no link, `round`
  and `check --issue` say so. Only a ref, or the ID of an open card, counts as such a name. (UC5)
- f. A claim names its owner: the run of a workflow, or the session. It ends with its owner, never by a clock, and the
  card goes back where it was claimed from. GitHub says whether a run has ended: every start of the runner and of the
  sweep asks, and one look is enough. A batch outlives its run, so a sweep's claims stay until the answers are
  fetched: a round of the integrator starts the sweep that goes on with it. The tool cannot know whether a session
  lives: it ends no session's claim by itself. The look names the claim and its session; the integrator looks at the
  session and tells `round` that it has ended, and a worker that stops releases its own. A pull and a push leave no
  mark of an earlier claim on the card. (UC3, UC6, UC7)
- g. The tool spares GitHub's hourly quota, which the person's page shares with all their sessions.
  - A command that only reads answers from a saved copy, and asks only for what changed; the answer says its age. A
    copy of the last minute answers alone. A claim, the runner and each act ask GitHub.
  - Once most of the hour is used, sessions read from the copy alone, and say so: the rest is the person's. Most is
    4,000 calls, and it lasts until the hour is over.
  - `calls` says what each door of a machine asked in the last hour. A job writes it into its log. The settings of the
    page say it for the page, with what GitHub named last as used and left of its hour.
  - Each read writes the cards that wait for the person into a small file, so that another program can show them.
  - Labels go out as those to add and those to remove, so a label that the person sets in that moment stays. (UC3,
    UC5)
- h. A card whose form is broken is in no queue, on the page as in every command, and each names it apart. A worker still
  takes one that was sent back, to repair it. (UC3, UC5)

**R4 Pushing work and Git.** The tool shall take work back only through the template:
- a. `push` checks the chapters of the target state and refuses with every gap; `check` with the card asks the same
  function. The template holds every part that push asks for. Each update adds a row to `## Versions`, and push fills
  in who made it. No text on a card names a model. Nobody asks an agent for one. Nothing private goes to GitHub: no
  secret, email address, name of a machine or of a company's own GitHub, and no home path with a user's name. A text
  that an agent hands in is refused, and the refusal names the line and the kind, never the text. Only a line that it
  adds or changes counts. An invented value and code stop nothing. The title of a new issue, a find, an answer and the
  evidence of a second look are such texts too. In a comment that a command writes, a … stands in its place. (UC4)
  - What the person reads. The worker's text says how to write it, for one person on a phone who did not follow the
    work: one screen, 80 to 120 words, questions and choices included. The Overview opens with what it is, what changes for them and what they decide; so does the Implementation. What
    only the builder needs stands apart, under `For the builder`. `check` warns the agent where the opening is not there,
    of more than one screen, and of a commit, a path or a long sentence in it (the setting `voice`). A warning
    refuses nothing. (UC4, UC5)
- b. A design needs no branch. Claiming a build makes the branch `work/<id>` from the base branch (`runner_base`),
  with the blessed text as its first commit; pushing the build opens the pull request. A cloud session may not write a
  branch through GitHub's API, so there the claim makes it with `git push`. Each text that an agent gets names the
  project's own base branch. A session pushes its commits itself. Its hand-in of a build is refused where the branch
  on GitHub holds no work of it, or not the commit of the checkout, and names the command; or the worker says that
  nothing had to change, and the card says so. (UC4)
  - An old branch goes without the person. `branches` shows which may go and why each other one stays, and deletes
    nothing until it is told to. Without names it takes the branches whose work the base holds, but none at the tip of
    the base or with a commit of the last day. A branch with work of its own goes only when it is named, and only once
    a tag `archive/<branch>` keeps it; `branches --back` brings it back. A tag that is there never moves.
  - These stay, named or not: the base, the default branch, `provisional_branch`, both branches of an open pull request,
    and the branch of an open issue. A branch that moved since the look stays too. The tool cannot see a session at
    work on a branch: it names each branch with a commit of the last day.
  - A cloud session may not delete a branch, so the workflow `flow-branches` does it. One branch that GitHub refuses
    stops no other. The name of a branch is text, and never part of a command of a shell.
- c. A card that fails its own checks is sent back for rework by the tool. No worker steps over it. (UC3, UC4)
- d. No check passes by leaving something out. A question to the person, with its options, is a good hand-in: only a
  question with no options is refused. A choice that the person could well want otherwise is a row of its own (`Choices`), with the
  other option. Any other choice is a point under `For the builder`, where the builder and the second reader find it. A refused hand-in leaves its points (questions, choices, deviations) on the card. The next one
  keeps each point, or a row of Choices or Deviations names what became of it (a choice, or a point that the
  card had before: or a point under `For the builder`); else it is refused, and the refusal
  names each point that is gone. The same holds for the points of the card before the hand-in, except those the person
  answered, and for the requirements in `serves`. (UC4, UC5)
- e. The tests fail first (`red_tests`). A design brings its new tests as code blocks, and `red <file>` runs them on
  the base before anything is built, outside the checkout, with a time limit and no token. Each must fail at its own
  check; at least one test is there, and every other end is refused by its name. A test of several parts is red where
  one part fails so and none fails otherwise. In a file that a patch changes, a test that reads the same before and
  after does not count. The languages are Go, Node and Python. A design with no test says why under `For the builder` or in its Choices ("No new
  test"). The hand-in of the design asks this, and the hand-in of the build asks it again for the blessed tests. One
  that was never red needs a deviation that names its file. A card that waits or is blessed already is asked nothing.
  In a run they never run in a job that may write on GitHub. (UC4, UC7)
- f. A build stays inside its design. `push` compares the branch with the base, and refuses with every problem at
  once: a file that `where` does not hold, a test of the Design that is not as it was blessed, and a contract
  (`contracts`) that changed though D2 does not name it. A row of Deviations that names the file and says why lets
  each through; the refusal prints that row. A renamed file counts with both names, and one that was moved in the base
  counts by its name today. An entry of `where` may start with its repository and end with a note; one of another
  repository allows nothing here. Of a patch, each line that it adds must still be there. `push` then writes the list
  of changed files, `### Changes`. It is the first part of the Implementation, with a line for each file. A contract
  counts by blocks: a block begins at the left margin and goes by the quoted name of its first line, else by the word
  it begins with. Comments do not count. GitHub names at most 300 files: at 300, a deviation says "more than 300
  files". (UC4, UC5)
- g. A blessed design stays as the person blessed it (SE's F56.b): its front matter, Overview and Design, from the
  bless until the issue goes back to its design. A hand-in that changes them is refused, and the gate undoes an edit
  from outside and says so. Its way out is an act of the person alone, on the page: `take back`. It ends the yes, of the
  person or of the rule, of an issue that is blessed, in work, or sent back from its result. The design waits for them
  again, and no rule passes it. The branch and the text stay, the claim ends, and a hand-in is refused with the way to
  keep the work. Rows of Versions, the Implementation and the Field report are free. The person's text of a
  bless with changes stands in the first commit of the build; the design itself stays, and the Implementation says
  where the build follows that text. A change that somebody makes in a text while a worker works on the issue is no
  longer lost unseen: the gate keeps its lines in a comment, and the hand-in names each one that it lacks. (UC4, UC5)
- h. The tool writes into the Field report of each build where the time of its run went (`### Run`), from the record
  of the run. It gives shares, never a measured time: no issue holds one, and a hand-in with one in F1 or F5 is
  refused. The minutes stay on the machine or in the log of the job. A command shows its program, sub-commands, flags
  and the project's paths, and nothing else. Nobody else writes the part (one that stands there is replaced). Where
  nothing can be measured, it says why and the hand-in goes on. (UC4, UC5)
- i. No design departs from a decision of the project unseen. The setting `records` names the files of the decision
  records; a record is a heading `### DEC-<id>` whose bullet `Applies to` (or `Element`) names issues, groups, ranges,
  elements, paths or "every issue". The hand-in of a design is refused for each record that applies and that its list
  `### Records` does not name as `kept` or `replaced`, with why; the refusal has the ID of the record and the words
  that matched. A build whose design replaces a record is refused until the file on its branch says so. A design that
  waits already is not sent back for this, and without the setting nothing is asked. The page shows a kept record
  grey, a replaced one yellow, and one that the list leaves out red, and an opened line has the text of the record; a
  design with no list shows nothing of it. (UC4, UC5)

**R5 Review.** The tool shall keep the person's acts the person's:
- a. Only a person blesses, sends back, parks, drops, marks urgent, plans and backlogs. What the tool passes or sends back
  by itself (o, aa) is a record of the tool, and says so: nobody else's yes is ever written as the person's. The one
  yes that a session enters is the one that they typed in the chat, where they opened that (ah). (UC5, UC2)
- b. Only a card that waits for a person can be parked. (UC5)
- c. After an output's bless, the tool merges its branch, once the check passes on the merge (o). (UC5)
- d. The page works on a phone: every act is one or two taps, and the page loads from a saved copy without asking
  GitHub again for cards that have not changed. Nothing scrolls to the side, from 360 px up. A drawing is laid out for
  the width it has, and stands in the middle. (UC5, UC2)
- e. The design of the page is the person's: nobody changes what it shows unless they ask. Its tabs are MVP, List,
  Plan and Statistics. MVP is first and shows one card, the most important one, in full, with no text around it but
  the controls.
  - Statistics shows one repository over its days, and asks GitHub only when the person clicks Update. First the
    burn-down: the open issues of the plan, the new, finished and dropped ones of each day, and the day we arrive as a
    range that counts new issues, or that there is no end at this pace. Then what waits for the person, what agents
    can start, the backlog, the check time on the main branch, the lines of code, the size of the repository and the
    number of tests.
  - Code is what people of the project write to run. Documents, pages, generated and foreign files are left out. The
    lines are those of the last commit of each day; the tests are counted on the day of a click. Finished has the
    person's yes; a dropped issue counts in no pace.
  - "Clean up" shows when the check takes over 10 minutes on two days, or over 5 for a week, until a day has 5 or
    less.
  - The burn-down shows, and is kept, as soon as the issues are read: nothing that is read after them holds it up or
    takes it away.
  - The numbers stay on the device. A part that GitHub does not give, or that a closed page cut off, keeps its old
    numbers with their day; one line says in plain words which numbers are old, and why. (UC5)
- f. The versions of a card are a table at its top, newest first: the version, and the first six words of what
  changed. The person's own answers stand among them as "Your action", one that a session entered as "Entered by
  a session for you", and one from the chat (ah) as "Your word in the chat", each above the version that waited when it was given, by the times of the hand-ins; where no
  time tells, above the newest version it can belong to. A row opens to its date, event, author and the whole text. Each other table of a card shows one line for each row too, at every
  width: a tap on a row opens it whole, the next one folds it, and only a row that is cut has the sign for it. On
  a phone the folded row of a checklist shows its answer (Met) beside the ID, for a long question would hide it. What
  changed is a label of at most six words: a hand-in or a new issue whose new row has more is refused, and an old row
  stays. (UC5)
- g. The person's answer is for the text it was given on. A line whose text has changed has no answer, in any view.
  What the person typed stays with its card: over a write that failed, and over Park. (UC5)
- h. When an agent answers a note of the person, its answer stands folded over the card, headed "Answer to:" and the
  first words of the note. A find that an agent put on the card since its last hand-in (R2.d) stands there too, headed
  by its first sentence, before they answer. Where such a comment says that it replaces the text of the issue, the
  page says over that text that Bless does not cover the comment, and the round gives the design to a worker, who
  brings the comment into the text. Nothing else is shown so: no message of the tool, no message of a bot, no footer
  of a session. (UC5)
- i. The page asks GitHub only for what changed since its last read, and keeps one record per card. A new dependency
  link changes no card: the page finds it with the whole list, at most every five minutes, while a view shows what is
  blocked. MVP reads the comments only of its card and the next one. The tabs of a browser share the saved copy, and
  an old one never hides an issue that waits. (UC5, UC2)
- j. The open points of a card are in sight when it opens, in the order of how much they matter. Red comes first: it
  blocks the bless until the person answers. Then yellow. Inside a colour, a point that states its criticality, or its
  impact and likelihood, stands by that, the highest first; then what the person decides; then the order of the card.
  A point written beside the table, and the open points of an older card with no table, show there too. A card whose
  Overview (of a result: whose Implementation) opens for the person (R4.a) shows that opening first, then what they must
  answer, a question with its options in sight. All the rest is folded behind one line. `waiting` uses
  the same order. It names first each deviation from what the person blessed, which the page keeps behind the count of
  its grey lines, then the questions, then each choice the worker made. (UC5)
- k. When GitHub refuses the token, one short dialog asks for a new one, and the
  page goes on with what it holds. A browser with no token takes the one that an earlier cockpit left there, unless the
  person took it away; else one short dialog asks for it, and without it the page shows its saved copy, with a small link
  to paste the token. The page says "Nothing waits for you" only when it has read every repository; else it says
  "Not read yet", or "Reading…" while it reads. (UC5)
- l. An answer goes out at once and stands.
  - Where GitHub cannot take it (no network, a refused token, a fault 5xx, or a wait that it asks for), it stays on
    the device, with what the person typed, and goes out by itself later, also after a restart. Where the browser
    cannot keep it, one sentence says to leave the page open.
  - Right before it writes, the page reads the card. Its state or its text changed since the answer? Then nothing is
    written, the answer is thrown away, and one short sentence says so.
  - Each answer is sent once, also with several tabs. Every tab hears what became of it. A label that could not be
    written is tried again under the same rule, but never put back on a card that has moved on. One that GitHub
    refuses brings its card back with the reason. After a lost reply the same record may stand twice: the newest
    counts. A call with no reply ends after 20 seconds, and counts as no network.
  - The page goes on with what is left at its next start, when the network is back, when it comes into sight, and with
    each poll. Until then the row of the card says that the answer is kept.
  - An answer is for the question it was given on: where the card was put back to the person since, by GitHub's own
    times, it goes back to them too, also with the same text.
  - Where the page never comes back, the round ends the move: it takes the old label off, and nothing else, where the
    person's own answer proves the new state. That answer is of the text as it stands, the new label came with it, and
    nobody has set a label or written a word since, but for a find.
  - An answered card is not listed until it needs the person again. (UC5)
- m. The waiting cards stand in the order of R3.e. This is an order only: no text of the page speaks of it. A card
  that MVP has shown stays until the person answers or parks it, whatever changes meanwhile. Its Bless, and the one of
  an opened row of the list, waits until its text is there; while GitHub cannot be asked, that is the text the list
  brought. The next one is the first of the order at that moment. When a card that blocks others closes, the page
  reads the links again within a minute. An iteration that the person did not choose hides no card that waits for
  them. (UC5)
- n. Where the host serves `site/sw.js` beside the page, the page opens with no network once it was open before. The
  network goes first, so the page is the newest one whenever the network answers. After five seconds with no answer the
  last page seen opens; a newer one that then comes takes its place, and what was typed stays. Without that file the
  page works as before (R9.a). (UC5)
- o. The tool merges (`flow-merge`; the setting `merge`), and only a round or a person starts it. A round starts it
  again only where a card, a setting, a workflow or the tool has changed, and each hour while a yes waits. (UC4, UC5,
  UC7)
  - The yes. An output needs the yes of the person. A session that writes it for them must quote their words and the
    number of the issue, for it writes with their token. The record says that a session wrote it (`by`: `session`).
    Its yes to a design lets the build start without a quote. But the result of such a design comes to the person,
    whatever the settings say, unless a quotation in that yes names the issue, as the one of ah does. A yes that was
    taken back is none: the merge looks at the newest answer right before it merges, and no rule lets that output in.
  - Without a yes. The rule accepts an output whose design has its yes, whose checks are green and which changes
    nothing that a person sees (`visible`; in doubt a file is seen, a test never: `**/test/`, `**/tests/`,
    `**/__tests__/`, `**/testdata/`, `**/*.test.*`, `**/*.spec.*`, `**/*_test.*`, `**/test_*.py`). The tool judges
    that from the difference, not the worker. The record names the files, choices, deviations and open points. A step
    with `bless: no` goes in by its green checks alone, but for the tool's own file and the workflows. Every other
    step waits for the person.
  - The tool's own yes to a result counts only where the bot of GitHub wrote it and nobody changed it, for the rule runs
    in a workflow. In a session the tool may only say that an earlier yes stands (`stands`): that one must count by
    itself, and nothing may be handed in since. Any other comment that says it is the tool's lets nothing in: the result
    waits for the person.
  - The commit that a yes is for is the one of the hand-in before it, or the one that the bot of GitHub named since. A mark
    of a commit in any other comment counts for nothing, and neither does one in a comment that was changed later, the bot's too.
  - A comment of the tool repeats words of others: a row, a title, an error, a changed line. No mark comes in with them:
    each comment goes through one door, which breaks every mark that does not stand where the tool sets its own.
  - What waits all the same: an open point that asks the person, their mark with-person, an earlier send back of
    theirs, and what `by_rule` leaves to them.
  - A reader (the setting `judgement`: `off`, `on`, or paths and groups as in `by_rule`; it starts as `off`, and then
    every sentence here holds as if this point were not there). With it on, a result waits for the person only where
    they have something to decide, or would notice what they never read. A second agent reads each result that they may
    see and whose design they blessed (`look`): `nothing` (it is what they said yes to) lets it in, `seen` asks them
    that one point, and `fix` gives it to a worker. In doubt, and in a matter of taste, it is `seen`. The word is for
    one text and one commit, comes from no worker of the issue, stands in the name of the tool and is never a yes of the
    person. A `nothing` without the list of what changed is refused. The setting counts only as it stands on the base
    branch; no variable sets it, and `by_rule: off` switches it off too.
  - Always the person's, whatever a reader or a setting says: a result that they would notice and of which they read
    neither the design nor the result; a result whose design only a session let start; a change of the flow's settings,
    `.claude/`, `.flow/` or the workflows; a release (`kind: release`); provisional work; and what is theirs above. One
    that they sent back holds its whole group for them until it is done. The words of a yes that a session entered
    count only where the reader finds them to be about this issue.
  - With a reader, nothing red asks the person. A check that is not green, a text that is no row or a hand-in that does
    not fit its branch goes to a worker, after two reworks to a stronger one, and then to the integrator (`round`, in
    `released`; `again` has it tried once more). What only a click in GitHub can do is said once for the project. A yes
    that does not count is no question: the result is judged as one with none.
  - A known fault. With a reader, any agent that finds a fault in a result that waits says so with its evidence (`look`
    with `fix`): it goes back to a worker in the name of the tool. A yes that came meanwhile does not put it in, and may
    stand for what comes back. No `nothing` takes a fault away. The second fault goes to the integrator.
  - The list in the cockpit says in one folded line on top what went in without the person since yesterday.
  - Not green. An output with a check that is not green, or with no branch, goes back to a worker once, then to the
    person with the reason. A row that ends with `In the way: <why>` goes to the person at once, for a worker could do
    no more. What is `Missing:` alone is no reason, and neither is the text of the template. At most `max_workers`
    cards wait for a rework at once (the one that most others wait for first).
  - The merge. One at a time: the newest base goes into the branch, `runner_check` runs on exactly that commit, and
    GitHub merges that commit alone, by a way that the rules of the base allow (a merge commit, else a squash, else a
    rebase). The job runs no agent and no code of the project. `runner_check_jobs` names the jobs that decide. So the
    rules of the base hold for the tool too. The tool merges only the commit that the hand-in before the yes names, by
    its pull request. Where the branch changed after the hand-in or the text after the yes, or a rule of the base
    cannot be met, it waits for the person with one sentence. Where the base moves meanwhile, it starts again. A
    blessed output that is not merged frees no build. A blessed output with no branch keeps its yes, and `round` names
    it for the integrator. The comment of a merge names each other output that changes a file of this one too, but for
    the files of `shared_files`.
  - The project's own test. Where the setting `merge_test` names a command, its record takes the place of
    `runner_check`: without a green one for the join that the merge would make, nothing merges and the output stays
    blessed. An integrator runs it (`tested`) on that join, in a clean checkout on their own machine. The record is a
    comment on the issue, and counts only from a trusted writer, for the same files on the same base with the command
    that the base names. An exit of 0 alone proves nothing: the command hands over how many tests ran, passed, failed
    and did not run. With no counts, or where nothing ran and it gives no reason, there is no result: nothing merges
    and nothing goes back. Where the base moves or somebody changes the branch by hand, it is run again. A red one sends
    the output back like a red check, but nothing runs it once more by itself. `round` and `waiting` name the outputs
    that wait for it. It stops a slip and not a liar: who may write on the issue can write such a record by hand.
  - After the yes. A red check runs its failed jobs once more before the tool says anything. A conflict or a red check
    sends the card back, twice at most, with the tests that failed and a link to the run. Then it waits for the person
    with one sentence. A bless there runs a red check once more, and gives a conflict to a worker once more. Only an
    answer of the person starts the count again; a plain comment does not. The yes stands where the rework changed
    nothing that the person sees, no Design, and no row of Choices, Deviations or Open points; else the tool asks
    again and names what changed. With `judgement` on a second agent reads that first, and only its question asks them.
    A conflict over which the yes stood counts no rework; a red check does. Provisional
    work always asks again. So does work that stands on the shared branch (z).
  - A yes ends only with a reason. Where the check that sent an output back is green in a later attempt, and neither
    the text nor the branch has changed since the yes, `round` takes that send-back back. A yes with changes stands
    too: the integrator says what became of the words (`words`), and only words that ask for work on this result send
    it back.
  - In the base already. A hand-in that changes nothing names the commit (`In the base already:`), and the tool closes
    the card where Git confirms it. The commit is newer than the issue and changed a file that the issue names.
    Without such a commit a worker gets the card back once. Work that was taken out again does not count. What nothing
    proves is named for a person to look at and goes back to no worker by itself. Work that the base holds is never
    built again. Its output waits for the yes of the person. After a yes the integrator closes with a proof (`close`).
    Words prove little: a commit that names the card counts only where it changes a file of the card, and what the
    card added is still in the base or was taken out on purpose.
- p. An output that went back to a worker after its yes needs a second one only where the first does not stand (o). With
  `judgement` on the measure is the one of a new result: lost rows and red checks go to a worker, what changed goes to a
  second agent, and only a question, a setting or a lock goes to the person.
  While the merge has not looked yet, nobody is asked; then `round` names the card with the sentence of the tool, or
  with why it went back, what the worker did since, and each deviation. `round` names each card that stands still,
  with one sentence that says what sets it going again. The page does not show it. (UC6)
- q. The repositories are one list on the device, at the top of the page. Each has a light, one sentence why, and what
  repairs it. Closed, the list shows how many there are and one light. Red: the page cannot read or write it or GitHub
  does not answer. Yellow: it works, and something is missing, or a run on its main is red; then it names each red
  workflow, since when, for how many runs, why, and what only the person can repair. What the token may not read is
  said, never shown as green. No light is a colour alone. The page asks at most every five minutes. Remove keeps the
  token. A link with `#repos=` adds to the list, and never one that the person removed. (UC5, UC9)
- r. The plus asks for a repository and then names, in order, what the flow needs there: the repository, a token, the
  files, the labels, what its workflows may do, the Claude sign-in, a rule for its base. Each step has its direct link
  and a sign: done, to do, or not visible to the page. GitHub's page for a new token opens filled in, with "Issues:
  Read and write" and, for a private repository, "Contents: Read-only" and "Actions: Read-only". A token that reaches
  the repository already is named. The page makes the labels itself, and gives the text for the agent that does the
  files. No secret is typed here but the GitHub token. What is missing turns the light yellow; the page looks once a
  day. (UC9)
- s. The list is one table, grouped from the start by what a card needs: it waits for the person, is worked on, can
  start (the buffer), is blocked, or has a problem. A group with no card is not there, but for the buffer, so that an
  empty one is seen. The group of a card is `group` of its front matter, else its ID up to the first dot.
  - A folded row shows the rank, the title, the shares of green, yellow and red, the group and the buttons (and
    "parked" on a parked card); the opened row shows the rest.
  - Rank 1 is the most important: the order of m, then that of R3.c; then what is being worked on, what is blocked and
    the problems; the parked cards last.
  - The header of the buffer says how many issues the agents finished a step of in the last 60 minutes. Each issue
    counts once, and what the person does counts nothing. The number is not there while a repository cannot be read.
  - A number that is not read yet is `?`, never 0; a count that is not complete has a plus.
  - The person sorts, groups, filters and picks columns, and the device remembers it with the folds. A filter hides
    rows and changes nothing else. Its words are the filter language of SE, without `/pattern/`, for a pattern can
    lock the page. A word before a colon that names no column is a plain word. A text that cannot be read keeps the
    last filter, and one line says why.
  - Park, a sort and a new grouping leave the page where it is. A tap beside the open menu only closes it. One comment
    box is open at a time. (UC5)
- t. A tap goes only to the card the finger aimed at. An answering button takes a tap only when it stood under that
  point, for that card, for half a second before the finger came down. It does not matter what moved it: a poll, a
  message, a sort, an answer or the person's own scroll. The same holds for the folds beside the buttons, in the list,
  its opened rows and MVP. The keyboard is free of this. (UC5)
- u. Beside the metadata of the Overview, or under it on a narrow page, a small diagram shows what the card is for:
  the use case, the story and the value of the first requirement it serves that does not hold for every card. The
  project's trace file states them (`way`, `every`); a file without them draws nothing. Beside it stands only what is
  on the same way, with the same use case and the same value; the rest is not drawn, for "Serves" in the metadata
  names all. What holds for every card stands in the details of the card. A box shows its details on hover, focus or a
  tap, and lights each way through it. A step nobody names is an empty dashed box, and a line the file does not name
  is dashed, but not one to a value that every story serves without naming it (`implied`). (UC5)
- v. The list "All issues" of the Plan shows the streams of each repository (R2.f) as a progress map: for each stream
  how many issues are left, the day it probably ends, and how that stands to the deadline, with a bar of what is in
  work, waits, is ready or is blocked. It is folded, and its one line says whether all streams are in time. An opened
  stream lists its issues in the order of the schedule, each with its day. The green points that the file names stand
  below, each in the colour of the check on main. Where the merge asks for the project's own test (`merge_test`), or the
  project names no check, GitHub tests nothing, and the point says so in place of a colour. An issue that crosses a gate
  stands apart, with its reason. The page asks for the finished issues only
  while that list is open, every five minutes at most. No measured time leaves the memory of the page: neither its
  storage nor a request holds one. (UC5)
- x. The Plan is a road: it shows where we are now, and which branch is farther.
  - Each branch, the letters of the ID, is a line from what is done to its last open issue. All lines end at one
    height, so the higher one has more to go. Two borders cross them: how far it is built, and how far it is designed.
    Provisional work has a look of its own, and counts as neither.
  - Milestones stand under the lines as goals, with the issues to go. At the top stand the totals: done, waiting for
    the person, with the number and the order of MVP, and blocked behind that.
  - It opens on the band between the borders (unless all is in sight or the person scrolls first), and new data moves
    neither the lines nor what the person looks at. Only other repositories order the lines anew.
  - A tap on a line, a stop, a goal or a number shows its issues, what blocks them, and the way to answer in MVP.
    After the answer the Plan opens on the same list. "All issues" is the list of the same issues.
  - The done issues are read for the Plan alone, once for each device and repository, then once in a visit what
    changed since. (UC2, UC5)

- w. The message of a merge says in Git which issue it was, who blessed it and when: `SE-Issue: <owner/name#n>` and
  `SE-Blessed: <login> <time>`, beside the note of a release; for a step also `SE-Step: <step>` with the evidence that
  was blessed: `SE-Inputs` and `SE-Output`, the hashes in the newest checkpoint of the step on the branch. So SE reads
  the bless from Git and asks GitHub nothing. Only a yes of a person writes these lines. For one of the chat (ah) one
  line more says so, `SE-Blessed-In: chat <session> <time>`, and the others keep their form. A squash drops the commits of
  the branch: its message also holds the newest checkpoint of each other step (`SE-Step`, `SE-Inputs`, `SE-Output`
  and, where it has one, `SE-Review`), oldest first and before `SE-Issue`. (UC4, UC5)
- y. Work does not stop for the review, where the setting `provisional` allows it: a session may build a design that
  still waits, and on work that is not merged yet.
  - Its worker decides each open point itself, as a row of Choices that names it (a hand-in that leaves one out is
    refused). The issue has the mark `se:provisional`.
  - This is no bless: no page and no record says so, no rule accepts it, and nothing goes into the base or closes the
    issue before the person's yes.
  - They review design, decisions and result together. Each decision has Keep and Change. Change without a word takes
    the other option, and asks for the word where none is named. One Bless takes all of it as it stands; what changes
    after it needs a new one. Where the merge does not go, the next Bless is for all of it again. A send back names
    what is built on it and carries the decisions that they changed.
  - A design for a human, or a parked one, is never built ahead. `review_ceiling` holds no provisional build. No run
    of the API makes one. (UC3, UC4, UC5, UC6, UC7)
- z. Provisional work has one shared branch (`provisional_branch`), so work can stand on work that is not reviewed
  yet.
  - Each hand-in is one change there, of one issue. Its commit is `Provisional <ID> #<issue>`, with its decisions as
    lines under "Provisional decisions:". Handed-in work with a blessed design joins too. A hand-in that holds work of
    another issue that nobody handed in is refused. The branch takes in the base whenever that moves, and no push to
    it is forced. Where the base conflicts with the branch, nobody solves it there: the merge of the issue sends it to
    a worker. Where the branch was gone, what waits joins it again from the commit that was handed in.
  - A yes moves the change of its issue to the base, and nothing it stands next to, once the check is green on it.
    Where it cannot go alone or its check is red alone, the tool names the issues that must go first, and the page
    shows them as one group.
  - Only a no of the person, or their close as not planned, takes work out. The tool names what stands on it. What no
    longer fits goes to a worker. The rework starts with the refused work back in place. Where later work changed the
    same lines, that work stays, and the rework goes on top. A dropped issue goes out in any case.
  - Into the base go only lines of issues with a yes to exactly that state. The tool names each other line and whose
    it is. While there is one, nothing goes in. A line that another open issue brings goes in with that one; one that
    no issue brings goes to a worker. Files and their modes count as lines do.
  - A commit that somebody made there by hand is named, until `provisional --commit <commit> --card <n>` says whose it
    is; its decisions then get the same review. That issue is read once more, also after a yes. So is one whose work
    somebody joined there by hand otherwise than Git merges it.
  - A hand-in names what its merge left out of the base, and work in it that a no took out before.
  - With the setting off, `provisional` ends what was begun and touches nothing else. (UC4, UC5, UC6)
- aa. A design starts without the bless of the person where nobody would notice its result. All of it must hold: its
  checks are green; it serves a requirement that exists; it asks the person nothing; it says `noticed: nothing`; it
  names no file that a person sees (`visible`) as a document, a page or a text of rules; the person marked, parked or
  sent back neither the card nor one of its group (the first part of its ID); and a second agent, not its author,
  looked and found nothing, with its evidence on the card for this text.
  - The second look asks four things apart: would the person notice it (in doubt, yes), does it still fit, does it
    leave a gap, and would the build be right? What would be seen goes to the person. What is wrong or weak goes to a
    worker with the remark, and the second time to the integrator. The person hears of neither.
  - Every other new design gets the second look (`design_look`): first as the person, from the opening, the questions and
    the choices alone, who must be able to say what they decide and what changes for them; then for fit and gaps. A gap goes back once; then the
    remark stands on the issue, and the person decides. They may answer before the look. A design that says `noticed:
    nothing` and still waits is named with the reason. The build is judged as every other (o). `judgement` changes
    nothing for designs: each one that the person would notice comes to them first. (UC4, UC5, UC7)
- ab. The person keeps the brake. `retro` counts what went in by the rule and names each case that the person changed
  afterwards (sent back, reopened, or corrected by a card that says so with `corrects`), with the kind of decision;
  and how many designs a second agent sent back. It names no threshold. One setting, `by_rule`, switches the rule off
  or narrows it by path or group, for designs and builds, from the next round on. With `judgement` it also counts the
  words of the readers and the yeses that stood over a join, names each such result that the person changed, and shows
  three `nothing` by chance in full. (UC5)
- ac. A release is written from Git. Where the build of a card changes something a person sees (`visible`, as in o),
  the message of its merge ends with one trailer: `Release-Note: <the first sentence of the card's Outcome> (<ID>)`,
  for a merge commit and a squash alike. Another build has none. It stands in the last paragraph with the other
  trailers, so that Git reads it (`git interpret-trailers --parse`). (UC4, UC5)
- ad. A bless forwards a fix to a later issue: a line `forward to #12: <fix>` in its text. The fix becomes an open
  point of that issue's Design, or an entry of its `inherited`, and says where it came from. That issue must be an
  open work item, wait for the blessed one, directly or through others, and its design is not blessed yet; else the
  bless stops with the reason, and nothing is written. A step (R2.e) may forward to every such issue, for no link says
  what comes after it. The same line again adds nothing. A bless with only such lines is a plain bless, and nothing
  else of the plan changes. A hand-in keeps the point (R4.d), and a design answers each inherited fix in a row that
  names its issue. (UC5)
- ae. A change of a requirement, a decision or a test travels to each open issue that rests on it: `changed F12 --what
  "<what it says now>"`. It rests on an ID that its `serves`, `in` or `refs` names, or its Overview or Design; F37
  finds F37.b. The issue gets an open point (or an entry of `inherited` where it has no Design yet). An issue in work
  or sent back gets a comment, which its next hand-in keeps or answers (R4.d). A changed requirement does not bring a
  blessed issue back. Its state, its text and its bless stay, and it gets the same comment. The one who builds it
  decides, and a row of Choices says so in the result, where the person reads it. So does each one who works on an
  issue. They ask the person only where the change takes away something that the person said yes to. With `--wording`
  only words changed: a row in Versions, and the bless stands. With no option it lists the issues. The same change
  said again adds nothing. A result that goes back names the open issues that wait for it; they keep their state.
  (UC5, UC6)
- af. The person is answered on the issue itself, for they may read no session.
  - A comment of theirs on a waiting issue, or a note with their yes, is work: the round starts a session, which
    answers with `reply`. The answer changes no design and says that Send back does. A note that asks for something
    becomes an issue of its own. That issue quotes the note, and the answer names each line with its issue. A look
    for work (`waiting`) counts such a comment, but no issue that a worker gave back with a question.
  - A yes that has no effect yet says so once on its issue, and names what it waits for. A yes to work that was taken out
    of the base comes back to them.
  - A build that needs their word goes back with the question and a proposal (`release --asks`); a bless is the yes to
    the proposal.
  - A text for them names an issue by its ID first, with the number behind it: PG2.1 (#12).
  - An output joined with the newest base by hand is handed in again (`joined`), so that one yes is enough. An output
    that the tool sent back for its merge asks for no word about what the person saw with their yes, such as a file
    outside `where`.
  - The last round of an integrator says on the next issue that nobody looks any more, and how the work starts again.
    (UC5, UC6)
- ag. What an agent can do never waits for the person. A hand-in whose check or open point waits for a session of an
  agent is refused. The worker asks the integrator, which starts the session, and the result comes into the same
  hand-in. Where the integrator could not either, its words stand there, and the person hears it. (UC3, UC4, UC6)
- ah. Where the person opened it (`chat_yes: on`), a yes that they type in the chat with the dispatcher counts like
  their tap on Bless (`chat-yes`). It is off by default. Only the word `on` on the main branch opens it: no variable
  and no copy of an agent does.
  - The question. The tool makes it, and the agent sends it word for word, as its whole last message. It names each
    issue (at most five) with its project, what it brings, each open question with the answer that the yes gives,
    each row marked for the person or only partly met, and each deviation. It ends in fixed words: "To do it, type:
    yes 47. A yes does this and nothing else." The number is drawn from 10 to 99. The same question keeps it, and no
    number comes twice in a chat until all were used.
  - What counts. The whole message of the person is "yes" or "ja" and the number, right after the question. The record
    that Claude Code keeps of this session must show that they typed it. A tap, a paste, another session, a program, a
    timer and a message with no sure sign never count. Whatever the person sends after the yes takes it back, also
    where it still waits in the queue.
  - The issue must be as it was in the question: its title, its text, its commit and its newest comment. The tool knows its own
    question by a mark in the record. One refusal stops all the issues of the call, and nothing is written. The same
    call again writes nothing twice.
  - What a question cannot say in full goes to the page: provisional work, a row that is not met, an open point that
    waits for somebody else, a question with neither a proposal nor an answer of the person, a comment that takes the
    place of the text, a question of the tool with more than one line, words that are struck out.
  - The record holds the question and the yes in quotation marks, the session and the time (`chat`). The labels move
    as after a tap, and every later check stays. The chat takes no "no".
  - Take back. `take back` (R4.g) opens a design again in every project. Where the setting is on, it also ends the yes to
    a result before the merge, and the person may type it: the whole message is a word like "take back #12". It ends no
    yes that is newer than the word. A result waits again. Where the result of a taken-back design waits already, the
    next yes is for both. A window on the page lists each yes that stands. A move that broke off after its word goes on
    with the same call, or the next tap.
  - After the merge, on the page alone: the first tap shows what goes out and what was built on it, the second one
    writes an urgent issue that takes the work out, with the yes. What was built on it goes out too, or a worker
    repairs it, as they choose.
  - It is a rule and no wall: every session writes with the token of the person, and could change its own record. An
    agent may also send words of its own before the question, such as "this is only a test": the fixed words of the
    question alone stand against that. A mark `parked` that comes after the question does not stop a yes. (UC5, UC6)

**R6 The loop.** The tool shall tell the agents how to run the loop:
- a. Each repository with work has one integrator (`integrators_per_repo`). It keeps up to `max_workers` worker
  sessions, each with one card. (UC6)
- b. While fewer than `review_floor` cards wait for the person, a design may run one step further ahead. (UC3, UC6)
- c. No number splits designers from builders: the order decides. (UC6)
- d. The person is the only bottleneck. While more than `review_ceiling` cards wait for the person (parked ones too)
  or are under way to them, no new design starts (a provisional build does, see R5.y): `pull` gives none to an agent
  or the runner, `propose` proposes none, and a run or a sweep that was started for one does not take it. Below the
  mark, only as many designs start as it leaves places for. The answer says why and what to do instead. Builds of
  blessed inputs, cards the person sent back and urgent cards still go. `--lift` leaves the mark out for one run, when
  the person asks for it. (UC3, UC5, UC6, UC7)
- e. The person talks to one agent, the dispatcher. A plain session becomes it by itself when they say that they want
  to work on the project (R8.d). For a small direct question it stays what it is. They may name several projects:
  `waiting` looks into each, and one that the session may not read gets its integrator all the same.
  - Their sentence is the go: it looks at once, and starts an integrator where there is work, unless they said to
    start nothing. No agent asks for a go-ahead for a step of its `how`.
  - It stays free: it works no card but a step done with the person (R3.b), and waits for no other agent. It says what
    it started, and what waits for them.
  - A look (`waiting`) asks GitHub anew and names each repository where an agent has work now. Work is an issue that a
    worker may take, a claim that nobody seems to work any more, a comment to answer, or an output for the merge; what
    a look of the merge left to the person is none until it changes. For each repository it says how many ready issues
    wait, and which have a broken form. Only there does the dispatcher wake the integrator, start a missing one, or
    replace a dead one. Only the list of sessions says that one is dead, never a time (archived, failed, or running
    with its worker lost; one that sleeps lives). There is never a second one. Where a page of that list fails, the
    dispatcher starts none. No scheduled task starts one.
  - An integrator is a session of its own, `integrator <owner>/<name>`, so the person sees it. It ends each turn with
    one timer (`idle_look_min`), and closes itself after `idle_looks` looks with no work and no worker. The person may
    say it another way.
  - An integrator whose tool is older than se-flow's starts no worker, and has the dispatcher replace it once its
    sessions hold their cards. (UC6)
- f. A call of a session may be refused, by a rule or by the check of Auto mode. `how` names for each of the three
  agents the calls this may meet and what it does then: it says it once in one sentence, tries no other way, and goes
  on with the rest. One rule stands in the `how` of all four, the runner's too: a refused act is a question to the
  person, never a way around. The agent stops, names the lock in plain words, and asks before anything is written. A
  yes to the wish is no yes to a way around the lock, and an earlier case is no permission. Where no person reads
  along, as in a run, it tells the one who can ask them. A fault that a check finds in its own text or code is no
  lock: it mends that. (UC6)
- g. The integrator needs one tool, `round`, and judges nothing itself.
  - The tool ends dead claims and an answer of the person that was cut short (R5.l), starts the merge, and decides for
    each ready card: a session where it may need a person (`box_may_take`), the batch for a design that is not urgent,
    else a run or a session, whichever has fewer. It starts the runs, at most `max_workers` at once and within
    `day_budget_usd`. Where the API takes no work, sessions take the cards.
  - With `free` it does only the steps that start no work: dead claims, a cut answer, the rule, and the merge. It
    starts no session, run, batch, second look or test of the sign-in, and names what a full round would start now.
  - It answers with what only a session can do: the workers to start, the sessions to look at or archive, and what to
    tell the person, each once. A workflow that is red on main is one of these (told again when it was green in between).
  - Each answer says in `then` what comes next, and each call answers before a cloud session cuts it. A call that
    comes twice starts nothing twice and loses no word. The cut comes after 60 s. A call with `wait` waits half a
    minute at most. A merge that runs for more than three minutes gets a timer of 20 minutes, and such a look does not
    count as one without work.
  - A card that a worker gave back, or on which two sessions ended with no claim, starts again only when the
    integrator says that the cause is gone. That word holds until a worker claims the card. A card sent back
    `sent_back_limit` times goes to a stronger model. The round says why the last look of the merge left a card
    waiting, and where the jobs run another tool than the sessions. A new integrator names the workers of the one it
    replaces, so that theirs are archived too.
  - The integrator uses no shell and works no card; the dispatcher uses no shell in its steps either. (UC6)
- h. Two builds that change the same file are named before both run. `round` looks at the open cards whose design is
  blessed or whose build runs. For each file that two of them name in `where`, while neither waits for the other,
  directly or through others, it says one sentence, once. A folder does not count, nor does a file of the setting
  `shared_files`, in which parts only register themselves. A file that was moved since counts by its name today. Where
  both builds could start in one round, the first one starts and the second one waits for a later round. (UC6)

**R7 The runner workflow.** The tool shall run cards on GitHub Actions when the integrator starts them:
- a. A run works one card. It takes that card or none, and picks no other. The integrator's round starts it, or a
  person by hand. (UC7)
- b. The run claims its card when it runs, right before the agent starts. A card the runner may not take then is not
  taken (claim-lost). (UC7)
- c. Within `start_check_min` of a start, the integrator knows that the run works the card, or why not: each part
  (the claim, the sign-in, the agent's acknowledgement) shows its state as it ends (`watch`). (UC7)
- d. Where the API takes no work (no credits, the spend limit, a refused sign-in) or the project's setup of the agent
  fails, the card is released with the kind api-closed, which is no failure of the card. Sessions take every card
  meanwhile, and after `api_retry_min` one card tries the API alone. A project with no sign-in starts no run; where
  nobody knows, one dry run finds out. A sweep pushes each card as soon as its answer passes. One that ends early
  loses no answer: the next round starts a sweep that fetches them, without paying again. Two faults in a row, or a
  cancel of a person, end the batch and free its cards. (UC7)
- e. A run has three outcomes: good, the card's fault, the platform's fault. A lost connection, a refused sign-in, a
  rate limit, a service that does not answer, and an agent program that ends with no result are the platform's. That
  never raises the card's model and never marks it for the person. Only a second run in a row that ends on the same
  card with no hand-in marks the card for the person. Every call to GitHub and to the Claude API goes through one door
  with one time limit and one retry; a call that makes something goes again only where the first one surely made
  nothing. No step has a time limit: the log of the job says each minute which step still runs. The tool ends a run
  before GitHub does (`work_minutes`): the commits stay, and after two such runs a session takes the card. (UC7)
- f. What the tool assumes about its platforms (Claude Code, the Claude API, GitHub) stands in one table
  (`src/node/platform.js`): the assumption, who leans on it, the page that says it, a probe, and what to do when it is
  broken. `platform` runs the probes in seconds, with no session and no model call, and ends with an error when one is
  broken. What only a session shows is not probed, and its row names the steps by hand. The runner installs one named
  version of Claude Code; a workflow tries that one and the newest one, by hand and when its files change. (UC7, UC8)
- g. Nothing runs by itself without the person's word. Work starts in one place, the round of the integrator (R6.g),
  or by a person's hand. The workflows that `setup` writes have no schedule, and none starts another at its end;
  `flow-gate` judges a card when it changes, and starts nothing. A card whose run is on its way gets no second one. A
  card whose run of the last hour brought nothing, that two runs gave back, or whose run was cancelled goes to a
  session, until it is handed in or a person writes on it, in a comment or a label. A dead claim holds only its own
  card: the next round or the next run ends it, or by hand `end-dead-claims` or `release`. (UC7)
- h. An agent that was steered by a text it read cannot write on GitHub with the runner's rights.
  - The claim and the hand-in write and run no agent. The agent runs on a machine of its own, with no right to write
    and no way to the job's identity.
  - The hand-in takes what the agent left as data, with bounds. It takes the claim from GitHub, never from the agent.
    It writes only while the claim of its own run holds the card, keeps the ID and the template of the card, and says
    so where it replaces a text that somebody changed.
  - It pushes no commit that changes a workflow or leaves the checkout, and none whose message closes another card. In
    the last case the work goes up as one commit without that message. What came with the base branch is no change of
    the agent.
  - No word of the agent closes the API for other cards. Only a sign-in or a setup does. A job of the agent that
    leaves nothing hands nothing in, and the next look ends the claim; what the hand-in cannot get is the platform's
    fault. A workflow file that is newer than the tool ends its run before the claim.
  - The check runs the agent's code, so `setup` asks that its workflow only reads. (UC7)
- i. The runs of any 24 hours cost at most about `day_budget_usd`: the tool sums the costs that the runs report on the
  cards. Above it a round starts no run: sessions take the cards, and the person hears it once. A run or a sweep that
  a round starts gets at most what the day has left, so the runs that go on side by side may pass the ceiling by that
  much each. A run that used up the rest of the day is no failure of the card. A run that died reports no cost. (UC7)

**R8 Ask the tool.** The tool shall answer every role with node:
- a. `how <role>` gives the role's steps; `moves <card>` the open moves and who may make each; `help <card>` the
  filter or tier that keeps a card from being pulled; `settings` every value and where it comes from. `moves` and `help`
  read the card and the blockers it waits on; `help` reads the plan only for the place of a card that nothing holds. (UC8)
- b. Every answer that refuses names what to do instead. (UC8)
- c. The tool says when it could not read something it needs. A card of another repository: in the plain answer and in
  `--json`. GitHub's rate limit: in the refusal, with the time it ends. No settings file: a command says so on standard
  error. A trace: `check` refuses, and the page names the cause. (UC8)
- d. Agents call the commands as tools of an MCP server, `mcp`; people type them. The tools are the commands
  themselves, from the one table: one tool for each act, with what `flow.json` says of it, and whether it writes and
  what. An act that is the person's (`reserved`) is no tool. One that a setting opens (`setting`: `chat-yes`) refuses
  each call while that setting is off. The server speaks for an agent whatever its
  environment says. A tool that hands a file in reads it from the project or the temp folder only, and every tool
  works on the project's repository. A session that starts in a folder above several checkouts has no such server.
  There the dispatcher runs the commands of `how` in the shell, and the file of a checkout finds its project by its
  own place. (UC3, UC4, UC6, UC8)
- f. The server serves one role: `how` sets it, or `mcp --role`. Then it has the tools `flow.json` names for that
  role, and refuses any other, with whose it is. It keeps the role for its session, so a server that starts again
  knows it; another session, and a server with `--role`, never take it from there. The rules of a project may not
  count in a cloud session, and an agent file is only a text there, so the server keeps each agent to its work. The
  dispatcher's claim takes nothing but a step that is done with the person. (UC6, UC8)
- e. A command with no `--repo` works on the project's repository: `GITHUB_REPOSITORY`, else the Git remote. A command
  that `how` lists for a session runs as it is printed, in the project. (UC8)

**R9 One file.** The tool shall be one HTML file:
- a. The file is the page, the logic, the help, the settings, the roles and the setup. `node flow.html` runs it; a
  browser shows it. No second file travels with it. (UC9)
- b. A builder makes the file from the sources; nobody edits it by hand. (UC9)
- c. The tool reads its settings from its own section of a project file, or from a whole file of its own. It looks for
  them from the current folder up to the top of the Git tree. (UC9)
- d. `setup` walks the person through GitHub (labels, the workflow) and the Claude sign-in for the runner, and
  checks each step. (UC9)
- e. No project holds the tool, so that one version is in use. A project holds its settings, the workflows and the
  files of its sessions. A job takes the tool from se-flow's dev address when it starts, and stops where that gives no
  `flow.html`. A session pulls it once, when its server starts, into a place of its machine outside every project;
  where it cannot, it runs the copy of before and says how old that is, and without a copy it refuses. A copy that a
  project of before holds goes on to work, and `setup` says that it can go. (UC6, UC9)
- f. `setup --write` writes what the three agents of a project need: the server in `.mcp.json`, one agent file for
  each, and in `.claude/settings.json` an allow rule for each tool of the flow and each session tool their steps name
  (none for the end of a session), and a deny rule for each command that is the person's act. It denies `chat-yes` too,
  as a tool and as a command, and puts that lock back while `chat_yes` is off; it never takes it away. It allows no program
  with a wildcard. It merges: what it did not write stays, but for the wildcard rules it once asked for and Auto mode
  drops. A file it cannot read or did not write it leaves, and says so. (UC9)
- g. What each agent may do by itself is the person's statement. `setup --write` writes a draft of it into a file of
  its own, never into `CLAUDE.md`: it counts once the person has read it, corrected it and put it there. (UC9)

**R10 Tests of se-flow.** The runner of se-flow's own tests, `npm test`, shall:
- a. run a test only where it is asked for and the change is proven to reach it. In doubt it does not run. The ask for all
  is the ask for what the change reaches. Proof is that the test file changed, that it loads the changed file, or that it
  names that file or its folder. A run of `flow.html` is no proof: every source is in it.
  Of the page's tests each case counts by itself. It also runs where the change is in its own text, or in a helper of the
  file that it uses. Only what stands at the top of the file is a helper. A parameter, a variable inside a function, a key, a
  property, a text and a comment are no use of one.
- b. run every test only in a release: on the branch `release`, or on the tag of a release. Elsewhere it refuses the ask.
- c. name each test that did not run, with its reason, and each changed file that no test is proven to reach. Of the page's
  cases that it chose it says why, equal reasons together.
- d. start nothing where the choice holds more than a set share of the page's cases: a wrong choice then costs no time. It
  says how many, why each was chosen, how to see them all, and how to run single ones, and it ends as a failure. Only the
  run of every test in a release (b) is free of this.
- e. run single cases of the page's tests by a part of their name, also where the change does not reach them. It says first
  which ones start. The share of (d) holds here too. It refuses an empty name, and one that fits no case.

## 4. Out of scope for the first version

- Other issue trackers than GitHub.
- Other agents than Claude.
- Taking the tool into SE as a module: that is SE's side (SE's F66).
