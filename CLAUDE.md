# se-flow: rules for agents

Your card is a GitHub issue of this repository: read only your own card. Of `SPEC.md` read the requirements that the card
names in `serves`, and what these point to. `flow.json` is the flow definition, part of the spec. `PLAN.md` has the
hosting, the versions and the contracts.

## Build and test

- `npm test` builds `flow.html` and runs the tests that your change is proven to reach (SPEC R10), no others; the log names each
  one that did not run, and why. Node 22, no dependencies. GitHub runs no test: `check.yml` is
  always green, so run them before each push. `battery.yml` runs all of them, for a release only.
  `npm test -- test/x.test.js` asks for one file, and `npm test -- --case "part of its name"` runs single cases of the page's tests, touched
  or not. A run that would start more than a tenth of the page's cases starts nothing, and names the ways on: take one of them. Every test runs only in a release, which only the person asks for. Do not go
  round it with `node --test`, `node test/page/run.cjs` or a call of `run()` of `run-tests.js`. A test takes its folders from `test/tmp.js`: one that is left behind fails the run.
- `node build.js` makes `flow.html` from `src/` and `flow.json`. Nobody edits `flow.html` by hand, and it is not
  committed: a release attaches it.
- `node flow.html <command>` runs a command; open `flow.html` in a browser for the page.

## The one-file rules

- `flow.html` is a page and a CommonJS script at once (see the head of `build.js`). The build refuses a page that
  holds `*/` and a bundle that holds `-->` or `--!>`. Write `'--' + '>'` where a string needs it.
- Code is CommonJS: `require('./x.js')` with relative paths, `module.exports`. No ES modules, no `package.json`
  with `"type": "module"`, no npm dependencies.
- Shared modules run in node and in the browser: no node built-ins in them. Node-only code (fs, child_process,
  network writes) lives in `src/node/` and in `src/commands/`. The page never requires `src/node/`.
- A third-party library goes in only as a file of its own under `src/vendor/`, with its license at its head.

## Shapes every module uses

- The definition: `require('./definition.js')` (it is `flow.json`). Never copy a value of it into code.
- A card (made by `src/card.js`): `{ number, title, body, labels: [..], open, state, marks: { parked,
  urgent, withPerson }, blockedBy: [refs], blocking: [refs], milestone, updatedAt, createdAt, repo, ref }`. `state` is a state id
  of `flow.json`, read from the labels by the mapping in `flow.json`. A ref is `owner/name#n` in lower case
  (`src/ref.js`): blockers and milestones may be in other repositories.
- The text of a card's body: `src/body.js` reads its headings, chapters, front matter and tables. No other module matches
  them with a pattern of its own: a line in a code fence is no heading.
- A refusal: an `Error` whose message has the cause, what was expected, and `remedy: ...`.
- A command: a module in `src/commands/` that exports `{ name, run(args) }` and returns the exit code; add one
  line to `src/commands/index.js`. `--json` gives the answer as JSON for agents and tools.

## Names map to code

Every name in `flow.json` has one function in the code, and back (SPEC R1.c). A test checks it.

## Lean code

- Each thing exists once: a value, a rule, a template, a text, a list. Code that needs it reads it from that one
  place. Before you add something, search for it; when you find a second copy, remove one in the same pull request.
- Move behaviour, not lines: port what SE's code does, and leave out what the spec no longer asks for.
- `flow.html` may be up to 5 MB. That is room, not a reason to copy code.

## Moving code out of SE

This tool is an extraction from SE (https://github.com/mb-89/SE, branch main): clone it read-only into the temp
folder and port the behaviour your card names, with the cases of its tests. Do not change SE: the removal from SE
is a later card. Where SE's code and `SPEC.md` or `flow.json` differ, the spec holds; say so in your pull request.

## Git and pull requests

- One branch per card, one pull request into `main`. The tests your change touches must pass before the push. Keep each pull request to your card's files; a
  shared file (`src/commands/index.js`, `flow.json`) gets only the lines your card needs.
- Never commit a handover, a chat transcript, or a secret. Handover notes stay local.
- End each commit message with `Co-Authored-By: Claude <noreply@anthropic.com>`.
- Tests name the requirement letter they check, like `R3.c: ...`.

## Prose

Short sentences, plain words, active voice. A refusal says the cause, the expectation and the remedy.
