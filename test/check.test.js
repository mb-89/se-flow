// The command `check` and the states the checks read (SPEC R2.a, R4.a), with the cases of SE's writer check
// (tools/cockpit/test/run.cjs T47, T65 and workitem.cjs T1h, T7c).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../src/template/checks.js');
const { tmp } = require('./tmp.js');
const BUILT = require('./built.js');

const BODY = fs.readFileSync(path.join(__dirname, 'fixtures', 'work-item.md'), 'utf8');
// In a folder of no project, for the texts name files of another one.
const AWAY = tmp();
const check = (args, input) => spawnSync(process.execPath, [BUILT, 'check', ...args], { input, encoding: 'utf8', cwd: AWAY });
const dir = tmp();
const put = (name, v) => { const f = path.join(dir, name); fs.writeFileSync(f, typeof v === 'string' ? v : JSON.stringify(v)); return f; };
const iss = (labels, body, state) => ({ number: 9, title: 'AA9 X', state: state || 'open', labels: labels.map((name) => ({ name })), body });
const EST = (n) => '---\nid: X\nestimate_min: ' + n + '\n---\n# T\n';
const NO_EST = (body) => body.replace(/^estimate_min: .*\n/m, '');
const answer = (tab, act) => '<!-- se:answer ' + JSON.stringify({ v: 1, tab, act }) + ' -' + '->\n**' + act + '**';
const OLD_INTEGRATOR = 'Accepted by the integrator (DEC-U76): went to plan, no deviation.';
const NEW_INTEGRATOR = 'Blessed by the integrator (DEC-U76): went to plan, no deviation.';

test('R4.a: a label names a state by flow.json\'s mapping; old names map to the same state', () => {
  const FLOW = require('../flow.json');
  for (const st of FLOW.states) for (const l of st.labels || []) assert.strictEqual(C.stateOfLabel(l), st.id, l);
  assert.strictEqual(C.stateOfLabel('se:wait-input'), 'wait-input');
  assert.strictEqual(C.stateOfLabel('se:output-blessed'), 'done');
  assert.strictEqual(C.stateOfLabel('se:accepted'), 'done');
  assert.strictEqual(C.stateOfLabel('se:parked'), null, 'a mark is no state');
  assert.strictEqual(C.stateOfLabel('wait-output'), null, 'only the labels of the mapping name states');
  assert.deepStrictEqual(C.states(['se:accepted', 'se:output-blessed', 'se:package']), ['done'], 'both names are one state');
});

test('R4.a: a card of src/card.js is checked by its state id and its open flag', () => {
  const card = { number: 7, title: 'ER1.4', body: BODY, labels: [], open: true, state: 'wait-output' };
  assert.deepStrictEqual(C.problems(card, null), []);
  const cut = BODY.slice(0, BODY.indexOf('## Field report'));
  assert.ok(C.problems(Object.assign({}, card, { body: cut }), null).some((p) => p.includes('Field report') && p.includes('missing')));
  assert.deepStrictEqual(C.problems(Object.assign({}, card, { body: cut, open: false }), null), [], 'a closed card is not checked');
});

test('R2.a: check refuses a bad work item with exit 1 and names the row (SE T1h)', () => {
  const f = put('o2.json', iss(['se:wait-output'], BODY.replace('| O2 | Which checks show it is done? | yes |', '| O2 | Which checks show it is done? | |')));
  const r = check([f]);
  assert.strictEqual(r.status, 1, r.stderr);
  assert.match(r.stdout, /^#9 AA9 X: row O2/m);
  assert.strictEqual(check([put('good.json', iss(['se:wait-output'], BODY))]).status, 0);
});

test('R2.a: check reads a Markdown body with --state, and refuses an unknown state with the remedy', () => {
  const f = put('item.md', BODY);
  assert.strictEqual(check([f, '--state', 'wait-output']).status, 0);
  const cut = put('cut.md', BODY.slice(0, BODY.indexOf('## Implementation')));
  assert.strictEqual(check([cut]).status, 0, 'no state: ready, the Overview is due');
  const r = check([cut, '--state', 'wait-output']);
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, /chapter "Implementation" is missing; it is due in wait-output/);
  const bad = check([f, '--state', 'nope']);
  assert.strictEqual(bad.status, 2);
  assert.match(bad.stderr, /remedy: one of backlog, ready/);
});

test('R2.a: check --json gives the problems as JSON', () => {
  const r = check([put('noest.json', iss(['se:wait-output'], NO_EST(BODY))), '--json']);
  assert.strictEqual(r.status, 1);
  const j = JSON.parse(r.stdout);
  assert.strictEqual(j.number, 9);
  assert.ok(j.problems.includes('has no estimate_min in its front matter'), r.stdout);
});

test('R4.a: check reads the trace and refuses an untraced card; a list names each failing issue (SE T7c)', () => {
  const trace = put('trace.json', { facets: { Q5: 'Test: every stop carries all four', 'F56.a': 'x' } });
  const bad = iss(['se:wait-output'], BODY.replace('serves: [Q5]', 'serves: [DEC-U81]'));
  let r = check([put('t.json', bad), '--trace', trace]);
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, /serves DEC-U81/);
  assert.strictEqual(check([put('t.json', bad)]).status, 0, 'without a trace nothing is judged');
  r = check([put('list.json', [iss(['se:wait-output'], BODY), Object.assign(bad, { number: 8 })]), '--trace', trace]);
  assert.strictEqual(r.status, 1);
  assert.ok(r.stdout.startsWith('#8 ') && !r.stdout.includes('#9 '), r.stdout);
});

test('R4.a: the writer check: estimate, state labels, answer records, standard input, bad input (SE T47)', () => {
  let r = check([put('noest.json', iss(['se:package', 'se:wait-output'], NO_EST(BODY)))]);
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, /has no estimate_min/);
  r = check([put('two.json', iss(['se:package', 'se:build', 'se:wait-output'], EST(5)))]);
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, /two state labels: build, wait-output; remedy: keep one state label/);
  const acc = put('acc.json', iss(['se:package', 'se:accepted'], EST(20)));
  r = check([acc]);
  assert.strictEqual(r.status, 1, 'an answered state without its comments');
  assert.match(r.stdout, /needs its comments/);
  r = check([acc, '--comments', put('c0.json', [{ body: 'Plain talk.', user: { login: 'bot' } }])]);
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, /has no answer comment/);
  r = check([acc, '--comments', put('c1.json', [{ body: OLD_INTEGRATOR, author_association: 'OWNER', user: { login: 'bot' } }])]);
  assert.strictEqual(r.status, 0, 'the integrator\'s bless is a record: ' + r.stdout);
  assert.strictEqual(check([put('closed.json', iss(['se:package'], '', 'closed'))]).status, 0, 'closed is not checked');
  assert.strictEqual(check(['-'], JSON.stringify(iss(['se:package'], EST(3)))).status, 0, 'reads standard input');
  r = check([put('bad.json', { nothing: 1 })]);
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /remedy:/);
  assert.strictEqual(check([]).status, 2, 'no file');
});

test('R4.a: the old label se:accepted and se:output-blessed are one state and ask for the same record (SE T65)', () => {
  const person = [{ body: answer('output', 'bless'), author_association: 'OWNER' }];
  const by = (t) => [{ body: t, author_association: 'OWNER', user: { login: 'bot' } }];
  const cases = [[['se:accepted'], person], [['se:output-blessed'], person], [['se:accepted', 'se:output-blessed'], person],
    [['se:accepted'], by(OLD_INTEGRATOR)], [['se:output-blessed'], by(NEW_INTEGRATOR)], [['se:output-blessed'], by(OLD_INTEGRATOR)], [['se:accepted'], by(NEW_INTEGRATOR)]];
  for (const [ls, cs] of cases) {
    const r = check([put('i.json', iss(['se:package'].concat(ls), EST(20))), '--comments', put('c.json', cs)]);
    assert.strictEqual(r.status, 0, ls.join('+') + ': ' + r.stdout);
  }
  for (const l of ['se:accepted', 'se:output-blessed']) {
    const r = check([put('w.json', iss(['se:package', l], EST(20))), '--comments', put('wc.json', [{ body: answer('input', 'bless'), author_association: 'OWNER' }])]);
    assert.strictEqual(r.status, 1);
    assert.match(r.stdout, /state done does not fit the newest answer comment \(bless of the input\)/);
  }
});

test('R2.a: check of a new card says what `new` refuses of its front matter', () => {
  const r = check([put('new.md', BODY.replace(/^blocked_by: .*$/m, 'blocked_by: ["ER1.0"]\nmilestone: "#3"')), '--state', 'backlog']);
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, /blocked_by: "ER1.0" names no issue/);
  assert.match(r.stdout, /front matter milestone does nothing/);
});

test('R4.a: check --issue refuses a number that is none, with the remedy', () => {
  const r = check(['--issue', 'x', '--repo', 'a/b']);
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /remedy: --issue 12/);
});
