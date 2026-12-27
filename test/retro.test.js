// `retro` (SPEC R5.ab): which decisions of the agents the person changed, and how the hand-ins ended. The issues and the comments are made up, in the
// forms that GitHub holds; what the rule let in is tested in design-rule.test.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const bless = require('../src/template/bless.js');
const { count, retro } = require('../src/node/retro.js');
const { decisionsOf } = require('../src/template/checks.js');
const command = require('../src/commands/retro.js');

const NOW = Date.parse('2026-12-22T12:00:00Z');
const at = (h) => new Date(Date.parse('2026-12-20T00:00:00Z') + h * 3600000).toISOString().slice(0, 19) + 'Z';
let id = 0;
const by = (login) => ({ user: { login }, author_association: login === 'person' ? 'OWNER' : 'NONE' });
const BOT = 'github-actions[bot]';
const note = (n, h, body, login = 'person') => ({ id: (id += 1), created_at: at(h), issue_url: `https://api.github.com/repos/o/r/issues/${n}`, body, ...by(login) });
const say = (n, h, r) => note(n, h, bless.record({ tab: 'input', body: 'x', ...r }), r.by === 'tool' ? BOT : 'person');
const claim = (n, h, owner, phase = 'design') => note(n, h, `Claimed by a worker (${phase}).${owner ? `\n\n<!-- flow:claim {"owner":"${owner}"} --` + '>' : ''}`, BOT);
const handed = (n, h, state = 'wait-input') => note(n, h, `Handed in (${state}).\n\n<!-- flow:tool --` + '>', BOT);
const report = (n, h, usd, what = '(design)', tail = '') => note(n, h, `Handed in by the runner ${what}\n\nDone.\n\nCost: $${usd} of API credits, ${tail || '9 turns.'}`, BOT);
const row = (...c) => `| ${c.join(' | ')} |`;
const CHOICES = (...ids) => ['### Choices', '', row('ID', 'Choice', 'Instead of', 'Why'), row('---', '---', '---', '---'), ...ids.map((x) => row(x, 'this', 'that', 'so')), ''].join('\n');
const DEVIATIONS = (...ids) => ['### Deviations', '', row('ID', 'Deviation', 'Why'), row('---', '---', '---'), ...ids.map((x) => row(x, 'other', 'so')), ''].join('\n');
const body = ({ kind = 'feature', front = '', design = '', build = '' } = {}) => `---\ntemplate: work-item\ntemplate_version: 2\nkind: ${kind}\n${front}---\n# X\n\n## Design\n\n${design}\n${build ? `## Implementation\n\n${build}\n` : ''}`;
const issue = (number, more = {}) => ({ number, state: 'open', state_reason: null, title: `X${number}.1 A lamp`, body: body(), labels: [{ name: 'se:package' }], created_at: at(0), comments: 0, ...more });

// GitHub from memory: { api, asked }. `old`: comments from before the window, which only the issue itself gives.
function world(issues, comments, { events = {}, old = [] } = {}) {
  const asked = [];
  const api = async (method, path) => {
    asked.push(`${method} ${path}`);
    const m = /\/issues\/(\d+)\/(comments|events)/.exec(path);
    if (m) return m[2] === 'events' ? events[m[1]] || [] : [...old, ...comments].filter((c) => c.issue_url.endsWith(`/${m[1]}`));
    return /issues\/comments\?/.test(path) ? comments : issues;
  };
  return { api, asked, run: (o) => retro(api, 'o/r', { now: NOW, ...o }) };
}

test('R5.ab: a line that the person sent back or commented is named with their words, and a yes to the whole issue is no answer to a line', async () => {
  const text = body({ design: CHOICES('CH1', 'CH2', 'CH3', 'CH4', 'CH5') });
  const d = (await world([issue(1, { body: text }), issue(2, { body: text })], [
    say(1, 1, { act: 'send-back', lines: { CH1: 'send-back', CH2: 'send-back', CH3: 'bless' }, notes: { CH1: 'Blue, not red.', CH2: 'Smaller.' } }),
    say(1, 2, { act: 'bless-with-changes', lines: { CH1: 'bless', CH2: 'bless', CH3: 'bless', CH4: 'bless', CH5: 'bless' }, notes: { CH4: 'Yes, and soon.' } }),
    say(2, 1, { act: 'bless', lines: { CH1: 'bless', CH2: 'bless', CH3: 'bless', CH4: 'bless', CH5: 'bless' } }),
  ]).run()).decisions;
  assert.deepStrictEqual([d.lines, d.answered, d.sent_back, d.commented, d.whole, d.open], [10, 4, 2, 1, 6, 0], 'CH1 stays sent back though a later answer says yes to it');
  assert.deepStrictEqual(d.rows.map((r) => [r.card, r.tab, r.id, r.how, r.by, r.words, r.gone]), [[1, 'input', 'CH1', 'sent back', 'person', 'Blue, not red.', false], [1, 'input', 'CH2', 'sent back', 'person', 'Smaller.', false], [1, 'input', 'CH4', 'commented', 'person', 'Yes, and soon.', false]]);
  assert.deepStrictEqual(d.by_kind, { feature: { answered: 4, sent_back: 2, commented: 1 } });
});

test('R5.ab: a choice counts as a point for the builder too, and one that is gone from the text is still named', async () => {
  const text = body({ design: '### Choices\n\nNone.\n\n### For the builder\n\n- CH1: this, instead of that.\n- **CH2:** and this.\n- See CH9.\n\n```\n- CH8: code\n```\n', build: DEVIATIONS('DV1') });
  assert.deepStrictEqual(decisionsOf(text), [{ id: 'CH1', tab: 'input' }, { id: 'CH2', tab: 'input' }, { id: 'DV1', tab: 'output' }]);
  const d = (await world([issue(1, { body: text })], [say(1, 1, { act: 'send-back', lines: { CH1: 'send-back', CH7: 'send-back' }, text: 'Neither.' })]).run()).decisions;
  assert.deepStrictEqual(d.rows.map((r) => [r.id, r.gone, r.words]), [['CH1', false, 'Neither.'], ['CH7', true, 'Neither.']]);
  assert.deepStrictEqual([d.lines, d.whole, d.open], [4, 1, 1], 'CH2 went back with the design, and nobody answered the build');
});

test('R5.ab: the tool and the integrator answer for nobody, and what a session entered stands apart', async () => {
  const d = (await world([issue(1, { body: body({ design: CHOICES('CH1') }) })], [
    say(1, 1, { act: 'send-back', by: 'tool', lines: { CH1: 'send-back' } }),
    note(1, 2, 'Blessed by the integrator (DEC-U76). CH1: as recommended.'),
    note(1, 3, '<!-- se:answer {"tab":"input","act":"send-back","lines":{broken} --' + '>'),
  ]).run()).decisions;
  assert.deepStrictEqual([d.answered, d.open, d.rows.length, d.issues.length], [0, 1, 0, 0]);
  const s = (await world([issue(1, { body: body({ design: CHOICES('CH1') }) }), issue(2)], [
    say(1, 1, { act: 'send-back', by: 'session', lines: { CH1: 'send-back' }, text: 'They said no.' }),
    say(2, 1, { act: 'send-back', by: 'session', text: 'See chat.' }), say(2, 2, { act: 'send-back', text: 'All of it.' }),
  ]).run()).decisions;
  assert.deepStrictEqual([s.answered, s.sent_back, s.by_session], [0, 0, { answered: 1, sent_back: 1, commented: 0 }]);
  assert.deepStrictEqual(s.issues.map((x) => [x.card, x.by, x.words]), [[2, 'session', 'See chat.'], [2, 'person', 'All of it.']], 'an answer to a line is none to the whole issue');
});

test('R5.ab: a hand-in stands with its phase, its model, its kind, its end and the words that sent it back', async () => {
  const o = (await world([issue(1, { body: body({ front: 'design_trivial: true\n' }), labels: [{ name: 'se:package' }, { name: 'se:input-blessed' }] })], [
    claim(1, 1, 'session:a'), handed(1, 2), say(1, 3, { act: 'send-back', text: 'Too big.' }), claim(1, 4, 'session:a'), handed(1, 5), say(1, 6, { act: 'bless' }),
  ]).run()).outcomes;
  assert.deepStrictEqual(o.handins.map((h) => [h.card, h.phase, h.kind, h.asked_for, h.way, h.cost, h.end, h.by, h.words]), [[1, 'design', 'feature', 'sonnet', 'session', null, 'sent back', 'person', 'Too big.'], [1, 'design', 'feature', 'sonnet', 'session', null, 'blessed', 'person', '']]);
  assert.deepStrictEqual(o.by_model, [{ phase: 'design', asked_for: 'sonnet', kind: 'feature', n: 2, ends: { 'sent back': 1, blessed: 1 }, priced: 0, mean_cost: null }]);
});

test('R5.ab: the end of a hand-in says who ended it: the tool, the integrator, a session for the person, nobody, or it waits', async () => {
  const L = (x) => [{ name: 'se:package' }, { name: x }];
  const ends = (await world([issue(1), issue(2), issue(3), issue(4, { labels: L('se:wait-output') }), issue(5, { state: 'closed', state_reason: 'not_planned' }), issue(6), issue(7, { labels: L('se:wait-input') })], [
    handed(1, 1), say(1, 2, { act: 'bless', by: 'tool' }), handed(2, 1), note(2, 2, 'Blessed by the integrator (DEC-U76).'), handed(3, 1, 'wait-output'), say(3, 2, { tab: 'output', act: 'send-back', by: 'tool', text: 'red' }),
    handed(4, 1, 'wait-output'), handed(5, 1), handed(6, 1), say(6, 2, { act: 'bless', by: 'session' }),
    handed(7, 1), say(7, 2, { tab: 'output', act: 'bless' }), note(7, 3, 'Handed in (wait-input).', 'stranger'),
  ]).run()).outcomes.handins.map((h) => [h.card, h.phase, h.end, h.by]);
  assert.deepStrictEqual(ends.sort((a, b) => a[0] - b[0]), [[1, 'design', 'passed by the tool', 'tool'], [2, 'design', 'passed by the integrator', 'integrator'], [3, 'build', 'sent back by the tool', 'tool'], [4, 'build', 'waits', null], [5, 'design', 'went on with no answer', null], [6, 'design', 'blessed', 'session'], [7, 'design', 'waits', null]]);
});

test('R5.ab: a batch, a run and a session stand in rows of their own, with the mean cost; the two comments of a run are one hand-in', async () => {
  const n = [1, 2, 3, 4, 5, 6];
  const r = await world(n.map((x) => issue(x)), [
    ...[1, 2].flatMap((x) => [claim(x, 1, 'run:7/1'), handed(x, 2), report(x, 3, `0.${x}0`, '(design), from one batch.', '2 round(s), door batch. Run: x')]),
    ...[3, 4].flatMap((x) => [claim(x, 1, 'run:8/1'), handed(x, 2), report(x, 3, `${x}.00`)]),
    ...[5, 6].flatMap((x) => [claim(x, 1, 'session:s'), handed(x, 2)]),
    note(3, 0.5, 'Released by the runner: it ended early.\n\nCost: $0.25 of API credits, 3 turns.', BOT),
  ]).run(), o = r.outcomes;
  assert.strictEqual(o.handins.length, 6);
  assert.deepStrictEqual(o.by_way.map((x) => [x.way, x.n, x.priced, x.mean_cost && Number(x.mean_cost.toFixed(2))]), [['batch', 2, 2, 0.15], ['run', 2, 2, 3.5], ['session', 2, 0, null]]);
  assert.strictEqual(o.lost_cost, 0.25, 'a try that handed nothing in cost money too');
  const said = command.words(r);
  const five = await world([1, 2, 3, 4, 5].map((x) => issue(x)), [1, 2, 3, 4, 5].flatMap((x) => [claim(x, 1, 'run:8/1'), handed(x, 2), report(x, 3, '2.00'), say(x, 4, { act: 'bless', ...(x > 3 ? { by: 'session' } : {}) })])).run();
  assert.match(command.words(five), /\n  design, run, feature: 5; 3 blessed, 2 blessed \(by a session\); mean cost \$2\.00\n/);
  assert.match(said, /Too few to compare: .*design, session, feature: 2; cost not known on GitHub/);
  assert.match(said, /Too few to compare: .*design, run, feature: 2; mean cost \$3\.50/);
});

test('R5.ab: a claim of an earlier hand-in says nothing of a later one, and a model that was raised later is none of the first hand-in', async () => {
  const o = (await world([issue(1, { labels: [{ name: 'se:package' }, { name: 'se:model-opus' }], body: body({ front: 'design_trivial: true\n' }) })], [
    claim(1, 1, 'run:7/1'), handed(1, 2), report(1, 3, '1.00'), say(1, 4, { act: 'send-back', text: 'no' }), note(1, 5, 'Escalated by the runner: too hard.', BOT), handed(1, 6),
  ]).run()).outcomes.handins;
  assert.deepStrictEqual(o.map((h) => [h.asked_for, h.way]), [['sonnet', 'run'], ['opus', 'not known']]);
  const named = (await world([issue(1)], [handed(1, 1), report(1, 2, '1.00', '(design)', '9 turns, haiku.')]).run()).outcomes.handins;
  assert.strictEqual(named[0].asked_for, 'haiku', 'the cost line names the model');
});

test('R5.ab: a merged build needed a fix where its issue was opened again, or a later issue names it by its number or by an id that it alone has', async () => {
  const merged = (n) => note(n, 5, 'Merged into `main` as `abc`.', BOT);
  const shut = { state: 'closed', state_reason: 'completed', closed_at: at(5) };
  const later = (n, corrects, h = 9) => issue(n, { title: `Y${n}.1 Fix`, created_at: at(h), body: body({ front: `corrects: ${corrects}\n` }) });
  const world_ = (more) => world([issue(1, shut), issue(2, shut), issue(3, shut), ...more], [merged(1), merged(2), merged(3)]);
  const o = (await world_([later(10, '"#1"'), later(11, '[X2.1]')]).run()).outcomes;
  assert.deepStrictEqual([o.merged, o.fixed, o.with_corrects, o.issues], [3, [{ card: 1, by: 10, how: 'corrects' }, { card: 2, by: 11, how: 'corrects' }], 2, 5]);
  const twice = (await world_([issue(4, { title: 'X2.1 The same id' }), later(11, 'X2.1'), later(12, 'none'), later(13, '3', 1)]).run()).outcomes;
  assert.deepStrictEqual([twice.fixed, twice.with_corrects], [[], 3], 'two issues have the id; one that is older than the merge corrects nothing');
  const again = (await world([issue(1, { state_reason: 'reopened' }), issue(2, { ...shut })], [merged(1), say(2, 4, { tab: 'output', act: 'bless' })], { events: { 1: [{ event: 'reopened', actor: { login: 'person' }, created_at: at(7) }] } }).run()).outcomes;
  assert.deepStrictEqual([again.merged, again.fixed], [2, [{ card: 1, by: 1, how: 'opened again' }]], 'one that was closed as completed after a yes is merged too');
  assert.match(command.words({ ...(await world_([later(10, '1')]).run()), repo: 'o/r', by_rule: 'on' }), /1 of 3 merged builds have a recorded fix; 1 of 4 issues say that they correct one\./);
});

test('R5.ab: what the answer had before stays as it was, and only GitHub is asked, by reads', async () => {
  const comments = [say(1, 1, { act: 'bless', by: 'tool' }), say(1, 2, { act: 'send-back', lines: { CH1: 'send-back' }, text: 'no' })], w = world([issue(1, { comments: 2 })], comments);
  const r = await w.run(), was = await count(w.api, 'o/r', { now: NOW });
  assert.deepStrictEqual(Object.keys(was), ['days', 'designs', 'builds', 'fixes', 'changed']);
  for (const k of Object.keys(was)) assert.deepStrictEqual(r[k], was[k], k);
  assert.ok(w.asked.every((x) => x.startsWith('GET repos/o/r/issues')), w.asked.join('\n'));
  assert.ok(!w.asked.some((x) => /issues\/1\/comments/.test(x)), 'an issue whose comments are all there is not asked again');
});

test('R5.ab: the older comments of an issue say whose claim a hand-in of the window had, and are none of the window themselves', async () => {
  const old = [{ ...claim(1, 0, 'session:a'), created_at: '2026-11-01T00:00:00Z' }, { ...handed(1, 0), created_at: '2026-11-02T00:00:00Z' }, { ...claim(1, 0, 'session:b'), created_at: '2026-11-03T00:00:00Z' }];
  const w = world([issue(1, { comments: 4 })], [handed(1, 2)], { old });
  const o = (await w.run()).outcomes.handins;
  assert.deepStrictEqual(o.map((h) => [h.way, h.at]), [['session', '2026-12-20T02:00:00.000Z']]);
  assert.strictEqual(w.asked.filter((x) => /issues\/1\/comments/.test(x)).length, 1);
});
