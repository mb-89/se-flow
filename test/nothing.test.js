// A hand-in that changes nothing (SPEC R5.o): whether its work is in the base is a question to git, and no question to the person.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { sh } = require('./actions.js');
const { bodyOf, within } = require('./provisional-world.js');

const OFF = { setting: 'off' };
const RULES = { visible: '!*.txt README.md' };
// #1 has the yes to its design, and its worker says that nothing had to change. `inMain`: somebody brought the work into main before, and the worker names that commit.
const nothing = async (w, { inMain = true, text } = {}) => {
  await w.answer(1, 'bless', { text });
  w.shift += 5000;
  w.main({ 'a.txt': 'the work\n' }, 'Another package');
  await w.claim(1);
  const sha = sh(['rev-parse', 'main'], w.git);
  await w.push(1, inMain ? bodyOf(1).replace('## Implementation\n', `## Implementation\n\nIn the base already: ${sha}.\n`) : bodyOf(1), { nothing: true });
};

test('R5.o: a hand-in that changes nothing, whose work main got since the issue was made, is closed by the rule, and the person is asked nothing', within([{ n: 1 }], async (w) => {
  await nothing(w, { text: 'Why was it not set right?' });
  const said = await w.look(RULES);
  assert.match(said, /#1: closed by the rule: it changes nothing, and commit [0-9a-f]{7} \("Another package"\) changed a\.txt/);
  assert.strictEqual(w.at(1), 'closed');
  assert.match(w.words(1), /Accepted by the rule: it changes nothing, so there is nothing to read\. The person blessed its design[^]*Its work is in `main` already: commit [0-9a-f]{7}/);
  assert.doesNotMatch(w.words(1), /Waits for you/);
}, OFF));

test('R5.o: where the worker names no commit of main, a worker gets it back once, and only then the person', within([{ n: 1 }], async (w) => {
  await nothing(w, { inMain: false });
  assert.match(await w.look(RULES), /#1: goes back to a worker: it changes nothing, and its Implementation names no commit that has its work/);
  await w.claim(1);
  await w.push(1, bodyOf(1), { nothing: true });
  assert.match(await w.look(RULES), /#1: waits for the person: it changes nothing/);
}, OFF));

test('R5.o: a yes of the person to such a hand-in closes it, and asks for no pull request', within([{ n: 1 }], async (w) => {
  await nothing(w);
  await w.answer(1, 'bless');
  await w.look();
  assert.strictEqual(w.at(1), 'closed');
  assert.match(w.words(1), /It changes no file, and its work is in `main` already/);
}, OFF));

test('R5.o: after a no of the person they read such a hand-in themselves', within([{ n: 1 }], async (w) => {
  await nothing(w);
  await w.answer(1, 'send back', { text: 'No, it is not there.' });
  await w.claim(1);
  await w.push(1, bodyOf(1), { nothing: true });
  assert.match(await w.look(RULES), /#1: waits for the person: the person sent it back before/);
}, OFF));
