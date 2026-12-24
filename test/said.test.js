// What was said on an issue outside the answers of the person (SPEC R5.af): src/said.js, `reply`, and `release --asks`.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const said = require('../src/said.js');
const acts = require('../src/acts.js');
const answers = require('../src/answers.js');
const card = require('../src/card.js');
const engine = require('../src/engine.js');
const bless = require('../src/template/bless.js');
const { issue, body } = require('./fixtures/acts/github.js');

const OWNER = { author_association: 'OWNER', user: { login: 'person' } };
let id = 0;
const by = (who, text) => ({ ...who, id: (id += 1), created_at: new Date(Date.UTC(2026, 11, 24, 6, id)).toISOString(), body: text });
const person = (text) => by(OWNER, text);
const tool = (text) => by(OWNER, answers.marked(text));
const yes = (tab) => person(bless.record({ tab, act: 'bless', body }));
const c = (state, comments, labels = []) => card.fromIssue(issue(7, [state, ...labels]), { comments });

test('R5.af: a comment waits for an answer only where the person wrote it, plain, on an issue that waits for them', () => {
  const asks = (state, list, labels) => !!said.unanswered(c(state, list, labels));
  assert.ok(asks('se:wait-input', [tool('Handed in (wait-input).'), person('Can it also show the owner?')]));
  assert.ok(asks('se:wait-output', [person('Why?')]));
  assert.ok(!asks('se:build', [person('Why?')]), 'the worker reads it');
  assert.ok(!asks('se:wait-input', [person('Later.')], ['se:parked']));
  assert.ok(!asks('se:wait-input', [person('Why?'), yes('input')]), 'an answer for the whole issue ends it');
  assert.ok(!asks('se:wait-input', [person('Why?'), tool('Handed in (wait-input).')]), 'a hand-in ends it');
  assert.ok(!asks('se:wait-input', [person('Why?'), tool(`${said.ANSWER}because.`)]));
  assert.ok(asks('se:wait-input', [person('Why?'), tool(`${said.ANSWER}because.`), person('And why that?')]));
  assert.ok(!asks('se:wait-input', [tool('Released: x (session:session_a). ')]));
  assert.ok(!asks('se:wait-input', [by({ author_association: 'NONE', user: { login: 'stranger' } }, 'Why?')]), 'a stranger starts nothing');
});

const asked = (at = c('se:build', [yes('input')])) => person(acts.steps(at, 'ask', { role: 'agent', text: 'May the old branch go? I propose: yes.' }).steps.find((s) => /comments$/.test(s.path)).body.body);

test('R5.af, R5.y: an issue that came back with a question of its worker is built ahead by nobody until the person answers; a provisional build asks nothing', () => {
  const merge = require('../src/merge.js');
  const plan = require('../src/plan.js');
  const { defaults } = require('../src/settings.js');
  const settings = { ...defaults(), provisional: 'on' };
  const q = asked();
  const waits = c('se:wait-input', [yes('input'), q]);
  const pulls = (x) => engine.guards['the setting provisional lets it'](x, { settings, plan: plan.build([x]) });
  assert.strictEqual(merge.waitsFor(waits.comments), 'May the old branch go? I propose: yes.', 'the question goes out with the token of a person');
  assert.match(pulls(waits), /a worker asked the person something/);
  assert.throws(() => acts.steps(waits, 'pull', { role: 'agent', by: 'a worker', provisional: 'on', comments: waits.comments }), /a worker asked the person something/);
  assert.strictEqual(pulls(c('se:wait-input', [yes('input'), q, yes('input')])), null, 'their answer frees it');
  assert.strictEqual(pulls(c('se:wait-input', [tool('Handed in (wait-input).')])), null);
  assert.throws(() => acts.steps(c('se:build', [], ['se:provisional']), 'ask', { role: 'agent', text: 'May I?' }), /is a provisional build.*decide it yourself, and write what you chose as a row of ### Choices/);
});

test('R5.af: a build that needs a word of the person goes back to them with its question; their bless starts it again', () => {
  const at = c('se:build', [yes('input')]);
  assert.throws(() => acts.steps(at, 'ask', { role: 'agent', text: ' ' }), /the question is empty/);
  const r = acts.steps(at, 'ask', { role: 'agent', text: 'May the old branch go? I propose: yes, for all of it is in the new one.' });
  assert.deepStrictEqual([r.from, r.to], ['build', 'wait-input']);
  const note = r.steps.find((s) => /comments$/.test(s.path)).body.body;
  assert.match(note, /^Waits for you: May the old branch go\?[\s\S]*Bless it, and the build goes on as proposed here/);
  const back = acts.steps(c('se:wait-input', [yes('input'), person(note)]), 'bless', { role: 'person' });
  assert.strictEqual(back.to, 'input-blessed');
  const again = c('se:input-blessed', [yes('input'), person(note), yes('input')]);
  assert.strictEqual(engine.phaseOf(again), 'build');
  assert.strictEqual(said.gaveUp(again), null);
  assert.throws(() => acts.steps(c('se:wait-input', []), 'ask', { role: 'agent', text: 'x' }), /no move "lease ends"/);
});
