// `comments` (SPEC R8.g): the issue as GitHub has it now, and who wrote each answer.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { project } = require('./project.js');
const { issue, body } = require('./fixtures/acts/github.js');
const { record } = require('../src/template/bless.js');
const answers = require('../src/answers.js');

const AT = '2026-12-22T10:00:00Z';
let id = 0;
const comment = (text, more = {}) => ({ id: (id += 1), body: text, user: { login: 'kim', type: 'User' }, author_association: 'OWNER', performed_via_github_app: null, created_at: AT, updated_at: AT, ...more });
const yes = (more) => record({ tab: 'output', act: 'bless', body, ...more });
const by = (text) => text.replace('"act"', '"by":"session","act"');
const app = (slug) => ({ performed_via_github_app: { slug } });

test('R8.g: comments gives a closed issue with every comment as GitHub has it, and writes nothing', () => {
  const all = [comment('A word.'), comment(yes()), ...Array.from({ length: 3 }, (_, k) => comment(`Word ${k}`, { author_association: 'NONE' }))];
  const p = project({ hub: { issues: [{ ...issue(8, []), state: 'closed' }, { ...issue(5, []), pull_request: {} }], comments: { 8: all } } });
  const r = p.flow(['comments', '8', '--json']);
  assert.strictEqual(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout);
  assert.deepStrictEqual([got.repo, got.number, got.body, got.comments], ['o/r', 8, issue(8, []).body, all]);
  assert.deepStrictEqual(got.answers, [{ comment: all[1].id, at: AT, writer: 'person', association: 'OWNER', edited: false, tab: 'output', act: 'bless' }]);
  assert.match(p.flow(['comments', '#8']).stdout, /5 comments, 1 answers\n {2}2026-12-22T10:00:00Z bless \(output\), by a person, as far as GitHub tells/);
  assert.match(p.flow(['comments', '5']).stderr, /#5 is a pull request; .*remedy: /);
  assert.deepStrictEqual(p.writes(), []);
});

test('R8.g: a saved copy never answers for GitHub', () => {
  const hub = { issues: [issue(8, [])], comments: { 8: [comment(yes())] } };
  const p = project({ hub });
  const copy = { FLOW_CACHE: `${p.beside}/copy` };
  p.flow(['moves', '8'], copy);
  hub.comments[8].push(comment(record({ tab: 'output', act: 'send-back', body, text: 'No.' })));
  require('node:fs').writeFileSync(p.env.FAKE_HUB, JSON.stringify(hub));
  assert.deepStrictEqual(JSON.parse(p.flow(['comments', '8', '--json'], copy).stdout).answers.map((x) => x.act), ['bless', 'send-back']);
});

test('R8.g: an answer that a session, an app or the tool wrote is never one of the person, also under their name', () => {
  const writer = (text, more) => answers.said([comment(text, more)]).map((x) => x.writer).join();
  assert.strictEqual(writer(yes()), 'person');
  assert.strictEqual(writer(by(yes())), 'session', 'the record says so');
  assert.strictEqual(writer(yes(), app('claude')), 'session', 'GitHub says so, and the record is silent');
  assert.strictEqual(writer(yes(), { user: { login: 'x[bot]', type: 'Bot' } }), 'session', 'a bot');
  assert.strictEqual(writer('Blessed by the integrator'), 'session');
  assert.strictEqual(writer(yes({ by: 'tool' })), 'tool');
  assert.strictEqual(writer(yes({ by: 'tool' }), app('github-actions')), 'tool');
  assert.strictEqual(writer(yes(), { author_association: 'NONE' }), '', 'a stranger answers nothing');
  assert.deepStrictEqual(answers.said([comment('<!-- se:answer {no} --' + '>'), comment(yes(), { updated_at: '2026-12-22T10:00:01Z' })]).map((x) => [x.bad, x.edited]), [[true, false], [undefined, true]]);
});
