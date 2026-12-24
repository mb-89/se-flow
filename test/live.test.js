// What an agent can do never waits for the person (SPEC R5.ag): src/live.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const live = require('../src/live.js');
const acts = require('../src/acts.js');
const roles = require('../src/roles.js');
const { bodyOf } = require('./provisional-world.js');
const { issue } = require('./fixtures/acts/github.js');
const settings = require('../src/settings.js').defaults();

const row = (met, evidence) => bodyOf(4).replace(/^(\| M1 \|[^|]*\|)[^|]*\|([^|]*\|)[^|]*\|$/m, (x, a, b) => `${a} ${met} |${b} ${evidence} |`);
const point = (needs, problem, disp = '') => bodyOf(4).replace(/(## Implementation[\s\S]*?### Open points\n\n\|[^\n]*\n\|[^\n]*\n)/, `$1| OP9 | The proof is missing | ${problem} | ${needs} | "refused" by the run | Start one. | ${disp} |\n`);

test('R5.ag: a hand-in whose check or open point waits for a session of an agent is refused, with the way to get one', () => {
  for (const b of [row('partly', 'Met: the test. Missing: a real session. In the way: it needs a live agent session.'), row('no', 'Not tried in a real session.'), row('no', 'In the way: this run has no `claude -p`.'), point('access', 'It needs a real agent session.'), point('decision', 'Whether to run it: it takes a Claude Code session or a test.')]) {
    const [gap, ...more] = live.gaps(b);
    assert.match(gap || b.slice(-1500), /^(row M1|open point OP9) waits for a session of an agent, which an agent can start; expected what that session showed; remedy: message the integrator .*into this same hand-in; a run of the API gives the issue back/);
    assert.deepStrictEqual(more, []);
  }
  const card = acts.cardOf({ ...issue(4, ['se:build']), body: bodyOf(4) });
  assert.ok(acts.handInGaps(card, row('no', 'It needs a live session.'), 'wait-output').some((g) => /row M1 waits for a session/.test(g)), 'the push asks it');
});

test('R5.ag: what only names a session, is done, is with an issue, or what the integrator could not do either, passes', () => {
  for (const b of [bodyOf(4), row('yes', 'A real session showed it: it needs no live session any more.'), row('partly', 'Met: a. Missing: b. In the way: the integrator was refused a live session: "403".'), row('no', 'In the way: the board is not there yet.'), point('access', 'It needs a live session.', '#12'), point('decision', 'Which name does a cloud session get?')]) assert.deepStrictEqual(live.gaps(b), []);
});

test('R5.ag, R6.e: the texts of the worker, the integrator and the dispatcher say it', () => {
  const how = (r) => roles.text(roles.how(r, settings, 'o/r'));
  assert.ok(require('../src/template/worker.js').includes(live.WORKER));
  assert.match(how('integrator'), /A worker asks you for a session of an agent, .*mcp__claude-code-remote__create_session with the title "helper o\/r#<n>".*Ask nobody first/);
  assert.match(how('dispatcher'), /What an agent can do never goes to the person/);
});
