// The Versions table of a card: who made each version, push's refusal, and the runner's own row. SPEC R4.a, R7.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { TIERS } = require('../src/model.js');
const fs = require('node:fs');
const path = require('node:path');
const versions = require('../src/template/versions.js');
const acts = require('../src/acts.js');
const def = require('../flow.json');
const runner = require('../src/node/runner/run.js');
const { tmp } = require('./tmp.js');

const BODY = require('./told.js')(fs.readFileSync(path.join(__dirname, 'fixtures', 'work-item.md'), 'utf8'));
const ROW = { date: '2026-12-21', event: 'Build', by: 'session:a', what: 'Built it.' };

const design = def.states.find((x) => x.id === 'design').labels[0];
const cardOf = (body) => ({ number: 7, title: 'ER1.4', body, labels: [design], open: true, state: 'design', marks: {} });
const OLD_HEAD = '| Version | Date | Event | What changed |';

test('R4.a: an update adds a new Versions row; no row asks for a model, and none is needed', () => {
  const before = versions.stamp('', BODY, { ...ROW, event: 'Design' });
  assert.deepStrictEqual(versions.HEAD, ['Version', 'Date', 'Event', 'By', 'What changed']);
  assert.deepStrictEqual(versions.check('', before), []);
  assert.match(versions.check(before, BODY)[0], /no "## Versions" table.*leave By empty, push fills it/);
  assert.match(versions.check(before, before)[0], /the newest Versions row is v1, as before the update; add v2/);
  const old = before.replace('| Version | Date | Event | By | What changed |', '| Version | Date | Event | Model | What changed |').replace('| Design | session:a |', '| Design |  |');
  assert.deepStrictEqual(versions.check('', old), [], 'an older table with a Model column, left empty');
});

test('R2.a: the template states what its check asks, from the same data, and a new card filled by it passes', () => {
  const T = require('../src/template/index.js');
  const text = T.skeleton('work-item');
  const t = T.get('work-item');
  for (const x of [...t.met, ...t.needs, ...t.partly, t.trivial, ...Object.values(t.why_not).map((w) => w.says), 'CH1 under Choices', 'DV1 under Deviations', 'OP1 under Open points', 'D2, D4, D5 state facts', 'D4 says the same as implementation_trivial', `at most ${versions.WORDS} words`, 'true or false', 'Bottom line', 'no email address', '(new)', 'Disposition, which stays empty']) assert.ok(text.includes(x), x);
  // Filled as it says: the later chapters out, each <...> with its answer.
  const filled = text.replace(/## Design[\s\S]*$/, '').replace(/<!--[\s\S]*?--\>\n/, '').replace(/^(\w+_(?:api|trivial)): .*$/gm, '$1: false').replace(/^estimate_min: .*$/m, 'estimate_min: 30').replace(/^serves: .*$/m, 'serves: [R4.a]')
    .replace(/\| (O\d) \| ([^|]*) \|  \|  \| [^|]* \|/g, '| $1 | $2 | yes | | a test of R4.a |').replace(/<[^<>\n]*>/g, 'words');
  assert.deepStrictEqual(T.gaps(filled, 'backlog', { trace: null }).concat(acts.newGaps(filled, 'person')), []);
  // The comment is no part of the card, and stops nothing where somebody leaves it in.
  const left = filled.replace(/^(# .*\n)/m, `$1\n${/<!--[\s\S]*?--\>/.exec(text)[0]}\n`);
  assert.deepStrictEqual(T.gaps(left, 'backlog', { trace: null }).concat(acts.newGaps(left, 'person')), []);
  for (const k of T.kinds()) assert.match(T.skeleton(k), /What the check asks/, k);
  assert.doesNotMatch(T.skeleton('step'), /O2|D4|where names/, 'only the rules of its own check');
});

test('R4.a: nothing a worker reads asks it for a model name', () => {
  const texts = { template: require('../src/template/index.js').skeleton('work-item'), worker: require('../src/template/worker.js'), how: require('../src/roles.js').text(require('../src/roles.js').how('agent', require('../src/settings.js').defaults())), missing: versions.check('', BODY)[0] };
  for (const [name, t] of Object.entries(texts)) assert.doesNotMatch(t, /\b(haiku|sonnet|opus)\b|claude-[a-z]+-\d|\| Model \||your model|names (its|the) model/i, name);
  assert.match(texts.worker, /Write\n {3}no model name anywhere on the card/);
});

test('R4.a: stamp adds the runner\'s row, fills the writer\'s own new row, and gives an old table its By column', () => {
  const old = `---\nid: A\n---\n## Versions\n\n${OLD_HEAD}\n|---|---|---|---|\n| v1 | 2026-12-14 | Initial version | x |\n\n## Overview\n`;
  const added = versions.stamp(old, old, ROW);
  assert.match(added, /\| Version \| Date \| Event \| By \| What changed \|/);
  assert.match(added, /\| v1 \| 2026-12-14 \| Initial version \|  \| x \|\n\| v2 \| 2026-12-21 \| Build \| session:a \| Built it\. \|/);
  const own = added.replace('| Build | session:a | Built it. |', '| Build |  | My own words. |');
  assert.match(versions.stamp(old, own, { ...ROW, by: 'run:7/1' }), /\| v2 \| 2026-12-21 \| Build \| run:7\/1 \| My own words\. \|/);
  assert.match(versions.stamp('', '---\nid: A\n---\n# T\n', ROW), /^---\nid: A\n---\n\n## Versions\n\n\| Version/);
});

test('R5.f: a new row of Versions with seven words is refused, by a hand-in and by a new issue; an old one is not; the tool cuts its own', () => {
  const seven = versions.stamp('', BODY, ROW).replace('Built it.', 'One two three four five six seven');
  const push = (from, body) => acts.steps(cardOf(from), 'push', { role: 'agent', body });
  assert.throws(() => push('old', seven), /the Versions row v1 has 7 words in What changed; expected at most 6; remedy: /);
  assert.doesNotThrow(() => push('old', seven.replace(' seven', '')));
  assert.doesNotThrow(() => push(seven, versions.stamp(seven, seven, ROW)), 'the old row stays');
  assert.match(acts.newGaps(seven, 'person').join(), /7 words/);
  // The rows of an issue that is there are its past, also with another number or in a table whose rows had none.
  const odd = seven.replace('| v1 |', '| 1 |');
  assert.doesNotThrow(() => push(odd, versions.stamp(seven, seven, ROW)));
  // A run is paid, and nobody writes its row anew: it is cut, and no reason to refuse.
  assert.deepStrictEqual(acts.handInGaps(cardOf('old'), seven, 'wait-input', {}).filter((g) => /words/.test(g)), []);
  assert.match(versions.stamp('old', seven, { ...ROW, by: 'run:7/1' }), /\| run:7\/1 \| One two three four five six… \|/);
  assert.match(versions.stamp('', BODY, { ...ROW, what: 'One two three four five six seven eight' }), /\| One two three four five six… \|/);
});

test('R4.a: push fills By with the owner of the claim, or the role, and keeps what the writer named', () => {
  const pushed = (body, o) => acts.steps(cardOf('old'), 'push', { role: 'agent', body, ...o }).steps.find((x) => x.method === 'PATCH').body.body;
  const empty = versions.stamp('old', BODY, { ...ROW, event: 'Design', by: '' });
  assert.match(pushed(empty, { owner: 'session:session_x' }), /\| v1 \| 2026-12-21 \| Design \| session:session_x \| Built it\. \|/);
  assert.match(pushed(empty, { role: 'person' }), /\| Design \| person \| Built it\. \|/);
  assert.match(pushed(versions.stamp('old', BODY, ROW), { owner: 'session:session_x' }), /\| Build \| session:a \|/);
  assert.doesNotThrow(() => acts.steps(cardOf(BODY), 'push', { role: 'agent' }), 'no change of the body, nothing to add');
});

test('R4.a, R2.a: check names every fault of a text that push refuses, for it asks the same function; the template holds every part push asks for', async () => {
  const good = versions.stamp('old', BODY, { ...ROW, event: 'Design' });
  const faults = {
    'no Versions table': BODY, 'no new row': versions.stamp('', good, { ...ROW, event: 'x' }).replace('| v2 |', '| v1 |'),
    'a chapter less': good.replace(/^## Design[\s\S]*$/m, ''), 'no bottom line': good.replace(/^Bottom line:.*$/gm, ''),
    'a row with no answer': good.replace(/^(\| O1 \|[^|]*\|)[^|]*\|/m, '$1 |'), 'metadata gone': good.replace(/^guidance:.*\n/m, ''),
    'another id': good.replace(/^id: .*$/m, 'id: ZZ9'), 'a requirement gone': good.replace(/^serves: .*$/m, 'serves: [Q99]'),
    'an option missing': good.replace(/^\| D1 \|.*\n/m, ''),
  };
  const card = cardOf(BODY.replace('# ', '# Old '));
  const { project, HUB } = require('./project.js');
  const issue = { ...HUB.issues[1], body: card.body };
  const p = project({ hub: { ...HUB, issues: [issue], comments: { 7: [] } } });
  let named = 0;
  for (const [what, body] of Object.entries(faults)) {
    let gaps = [];
    try { acts.steps(card, 'push', { role: 'agent', body }); } catch (e) { gaps = e.gaps || []; }
    fs.writeFileSync(path.join(p.root, 'new.md'), body);
    const r = p.flow(['check', 'new.md', '--card', '7', '--json']);
    assert.deepStrictEqual(JSON.parse(r.stdout).problems, gaps, what);
    if (gaps.length) named += 1;
  }
  assert.ok(named >= 8, `${named} of the texts are refused`);
  // The template, filled or not, has each heading and table that push looks for.
  const missing = acts.refusals(cardOf('old'), require('../src/template/index.js').skeleton('work-item'), 'wait-input', {}).filter((g) => /is missing|no "## |has no .*table/.test(g) && !/metadata/.test(g));
  assert.deepStrictEqual(missing, []);
});

test('R7: the runner stamps its row with the run, and names no model on the card', async () => {
  const work = tmp();
  for (const d of ['in', 'out']) fs.mkdirSync(path.join(work, d));
  const old = BODY.replace(/^## Design[\s\S]*$/m, '');
  fs.writeFileSync(path.join(work, 'in', 'card.md'), old);
  fs.writeFileSync(path.join(work, 'out', 'card.md'), BODY);
  fs.writeFileSync(path.join(work, 'out', 'report.md'), 'Design written.\nMore.');
  fs.writeFileSync(path.join(work, 'out', 'result.json'), JSON.stringify({ ended: true, is_error: false, model: TIERS.opus }));
  fs.writeFileSync(path.join(work, 'claim.json'), JSON.stringify({ number: 7, title: 'ER1.4', phase: 'design', model: TIERS.opus, base: 'main' }));
  const pushed = [];
  const ctx = { work, repo: 'o/r', runUrl: 'RUN', settings: { runner_budget_usd: 100 }, say: () => {}, deps: { claimOf: async () => ({ held: true }), push: async (repo, n, body) => { pushed.push(body); } } };
  assert.strictEqual(await runner.handIn(ctx), 0);
  assert.strictEqual(pushed.length, 1);
  assert.match(pushed[0], /\| v1 \| \d{4}-\d\d-\d\d \| Design \| run RUN \| Design written\. \|/);
  assert.deepStrictEqual(versions.check(old, pushed[0]), [], 'the push the runner makes passes the check');
});

