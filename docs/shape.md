# The shape of se-flow

PROVISIONAL: taken from SPEC.md and PLAN.md for a trial of the process. The person has not read it.

## Shape

One file, `flow.html`, is a page in the browser and a script for node. The state of the work is in the labels of GitHub,
so no server is needed. A server of our own was left out: somebody would have to run it (PLAN.md, Hosting).

## Parts

- `flow.json` with `src/definition.js` and `src/engine.js`: the definition and the moves (R1). Tests: `test/engine.test.js`.
- `src/template/` with `src/commands/new.js`: the templates and their check (R2). Tests: `test/template.test.js`.

Test command: node --test tests/need.test.js
