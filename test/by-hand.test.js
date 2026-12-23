// What a person does by hand is told where it is looked for: the backlog has no command and no button, and a project gets the
// tool with setup.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const BUILT = require('./built.js');
const def = require('../flow.json');

const run = (...args) => execFileSync(process.execPath, [BUILT, ...args], { encoding: 'utf8' });
const label = (id) => def.states.find((s) => s.id === id).labels[0];

test('how person says how an issue goes into the backlog, where the reason goes, and how it comes out', () => {
  const line = (act) => run('how', 'person').split('\n').find((l) => l.startsWith(`  ${act}: `)) || '';
  assert.match(line('backlog'), new RegExp(`by hand on GitHub: .*comment.*label ${label('backlog')}.*${label('wait-input')}`));
  assert.match(line('plan'), new RegExp(`by hand on GitHub: .*milestone.*${label('backlog')}`));
});

test('no agent is told to do it', () => {
  for (const role of ['agent', 'integrator', 'dispatcher']) assert.doesNotMatch(run('how', role), /by hand on GitHub/);
});

test('help ends with the two things that have no command of their own name', () => {
  const says = run('help');
  assert.match(says, /Into the backlog: .*how person/);
  assert.match(says, /Into a project: .*setup --write/);
});
