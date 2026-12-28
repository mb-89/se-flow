// Who holds a card and for how long (SPEC R3.f), and that a lost connection loses nothing (R7.d, R7.e). The runner's
// doors run on the acts and a small GitHub in memory; the Claude API is a stub.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const deps = require('../src/node/runner/deps.js');
const act = require('../src/node/act.js');
const card = require('../src/card.js');
const batch = require('../src/node/runner/batch.js');
const { issue, body: CARD } = require('./fixtures/acts/github.js');
const def = require('../flow.json');
const { tmp } = require('./tmp.js');

const BOT = { user: { login: 'github-actions[bot]' }, author_association: 'NONE' };

// A GitHub that keeps its issues, comments and runs. `down(method, path)` true: the connection is lost there.
function github(cards, runs = {}) {
  const issues = new Map(cards.map(([n, labels]) => [n, issue(n, labels, { comments: 0 })]));
  const comments = new Map(cards.map(([n]) => [n, []]));
  const gh = { issues, comments, runs, down: () => false, sweeps: [], before: null };
  let id = 0;
  gh.request = async (method, p, b) => {
    if (gh.before) await gh.before(method, p);
    if (gh.down(method, p)) throw Object.assign(new Error('GitHub gave no answer (socket hang up)'), { fault: 'platform', passing: true });
    if (/dependencies\/blocked_by/.test(p)) return [];
    const m = /^issues\/(\d+)(\/labels|\/comments)?(?:\/(.+))?/.exec(p);
    const run = /^actions\/runs\/(\d+)$/.exec(p);
    if (run) { if (runs[run[1]]) return runs[run[1]]; throw Object.assign(new Error('gone'), { status: 404, fault: 'platform' }); }
    const one = /^issues\/comments\/(\d+)$/.exec(p);
    if (one) { for (const [n, list] of comments) comments.set(n, list.filter((c) => c.id !== Number(one[1]))); return null; }
    if (/^actions\/workflows\/flow-sweep\.yml\/runs/.test(p)) return { workflow_runs: gh.sweeps };
    if (!m) return method === 'GET' && /^git\/ref\/heads\/work/.test(p) ? Promise.reject(Object.assign(new Error('no branch'), { status: 404 })) : { sha: 's', object: { sha: 's' }, tree: { sha: 't' } };
    const i = issues.get(Number(m[1]));
    if (m[2] === '/labels') {
      if (method === 'POST') { for (const name of b.labels) if (!i.labels.some((l) => l.name === name)) i.labels.push({ name }); } else i.labels = i.labels.filter((l) => l.name !== decodeURIComponent(m[3]));
      return {};
    }
    if (m[2] === '/comments') {
      if (method === 'GET') return JSON.parse(JSON.stringify(comments.get(i.number)));
      comments.get(i.number).push(Object.assign({ id: id += 1, created_at: new Date().toISOString(), body: b.body }, gh.as || BOT));
      return comments.get(i.number).at(-1);
    }
    if (method === 'PATCH') Object.assign(i, b);
    return JSON.parse(JSON.stringify(i));
  };
  gh.labels = (n) => issues.get(n).labels.map((l) => l.name).filter((l) => l !== 'se:package').sort().join(' ');
  gh.read = () => [...issues.values()].map((i) => card.fromIssue(JSON.parse(JSON.stringify(i)), { repo: 'o/r' }));
  // The runner's doors as one run sees them.
  gh.doors = (env = {}) => deps.make({ request: gh.request, env, mods: { ...deps.modules(), source: { cardsFor: async () => ({ cards: gh.read() }) } } });
  gh.act = (n, name, opts, env = {}) => act.run(n, name, opts, { request: gh.request, repo: { owner: 'o', name: 'r', full: 'o/r' }, env });
  return gh;
}
const run = (id, attempt = 1) => ({ GITHUB_ACTIONS: 'true', GITHUB_RUN_ID: String(id), GITHUB_RUN_ATTEMPT: String(attempt) });
const session = (id) => ({ CLAUDE_CODE_REMOTE_SESSION_ID: `cse_${id}` });

test('R3.f: a fresh claim lives through any number of looks, whatever an earlier claim left on the card', async () => {
  const gh = github([[7, []]]);
  gh.as = { user: { login: 'person' }, author_association: 'OWNER' };
  const d = gh.doors(run(1));
  await gh.act(7, 'pull', { role: 'agent', by: 'a worker session' }, session('one'));
  await d.watchdog('o/r');
  await gh.act(7, 'push', { role: 'agent' });
  await gh.act(7, 'bless', { role: 'person' });
  await gh.act(7, 'pull', { role: 'agent', by: 'a worker session' }, session('two'));
  for (let i = 0; i < 3; i += 1) await d.watchdog('o/r');
  assert.strictEqual(gh.labels(7), 'se:build', 'session two works; no pass ends its claim');
});

test('R5.a: a label that the person sets while an act writes stays: labels go out one by one, never as a whole list', async () => {
  const acts = [['pull', [], { role: 'agent' }, 'se:design'], ['push', ['se:design'], { role: 'agent', body: require('../src/template/versions.js').stamp(CARD, CARD, { date: '2026-12-21', event: 'Design', model: 'opus', what: 'The design.' }) }, 'se:wait-input'], ['lease ends', ['se:design'], { role: 'tool', owner: 'session:session_a', note: 'It ended.' }, ''], ['bless', ['se:wait-input'], { role: 'person' }, 'se:input-blessed'], ['send back', ['se:wait-input'], { role: 'person', text: 'Name the file.' }, 'se:sent-back']];
  for (const [name, labels, opts, left] of acts) {
    const gh = github([[7, labels]]);
    gh.before = async (method) => { if (method !== 'GET') { gh.before = null; await gh.request('POST', 'issues/7/labels', { labels: ['mine'] }); } };
    await gh.act(7, name, opts);
    assert.strictEqual(gh.labels(7), ['mine', left].filter(Boolean).sort().join(' '), name);
  }
});

test('R3.f: a pull and a push take the old mark of the watchdog off', async () => {
  const gh = github([[1, ['se:suspect']], [2, ['se:design', 'se:suspect']]]);
  await gh.act(1, 'pull', { role: 'agent' });
  await gh.act(2, 'push', { role: 'agent' });
  assert.deepStrictEqual([gh.labels(1), gh.labels(2)], ['se:design', 'se:wait-input']);
});

test('R3.f: the claim of a run ends when the run has ended, at the first look; the claim of a run that lives stays', async () => {
  const gh = github([[1, []], [2, []], [3, []], [4, []]], { 11: { status: 'completed', conclusion: 'failure' }, 12: { status: 'in_progress', run_attempt: 1 }, 13: { status: 'in_progress', run_attempt: 2 } });
  for (const [n, id] of [[1, 11], [2, 12], [3, 13], [4, 14]]) await gh.doors(run(id)).claim('o/r', n, {});
  const d = gh.doors(run(99));
  assert.match((await d.watchdog('o/r', { dryRun: true }))[0], /#1: run 11 has ended \(failure\); a real run releases it/);
  assert.strictEqual(gh.labels(1), 'se:design se:runner');
  const lines = await d.watchdog('o/r');
  assert.deepStrictEqual([1, 2, 3, 4].map(gh.labels), ['', 'se:design se:runner', '', ''], lines.join('\n'));
  assert.match(lines[2], /attempt 1 of run 13 has ended/);
  assert.match(lines[3], /run 14 is gone/);
  assert.ok(!gh.issues.get(1).labels.some((l) => l.name === 'se:with-person'), 'one dead run says nothing about the card');
});

test('R3.f: a claim of the version before, with the run only in its text, ends with that run too', async () => {
  const gh = github([[5, ['se:design', 'se:runner']]], { 50874033280: { status: 'completed', conclusion: 'failure', path: '.github/workflows/flow-sweep.yml' } });
  gh.comments.get(5).push({ body: "Claimed by the runner's sweep (https://github.com/o/r/actions/runs/50874033280), for one batch at half the price (design).", ...BOT });
  await gh.doors(run(99)).watchdog('o/r');
  assert.strictEqual(gh.labels(5), '');
});

// Runs `other` once, right before the request that `where` names.
function between(gh, where, other) {
  gh.before = async (m, p) => { if (!where(m, p)) return; gh.before = null; await other(); };
}

test('R3.f: two that claim one card at once: the first one holds it, and the other writes nothing more and says who', async () => {
  const COMMENT = (m, p) => m === 'POST' && p === 'issues/1/comments';
  const READ = (m, p) => m === 'GET' && p.startsWith('issues/1/comments');
  for (const where of [COMMENT, READ]) {
    const gh = github([[1, []]]);
    between(gh, where, () => gh.doors(run(12)).claim('o/r', 1, {}));
    await assert.rejects(gh.act(1, 'pull', { role: 'agent' }, session('abc')), /#1 (was claimed by run:12\/1|moved to design) at the same moment.*remedy: /);
    assert.strictEqual(gh.labels(1), 'se:design se:runner');
    assert.deepStrictEqual(gh.comments.get(1).map((c) => /"owner":"([^"]*)"/.exec(c.body)[1]), ['run:12/1']);
  }
  // Both comments are there before either label: the later comment gives way, the earlier one stays.
  const gh = github([[1, []]]);
  let second;
  between(gh, (m, p) => m === 'POST' && p === 'issues/1/labels', async () => { second = await gh.act(1, 'pull', { role: 'agent' }, session('abc')).catch((e) => e); });
  await gh.doors(run(12)).claim('o/r', 1, {});
  assert.match(second.message, /claimed by run:12\/1/);
  assert.strictEqual(gh.labels(1), 'se:design se:runner');
  assert.strictEqual(gh.comments.get(1).length, 1);
});

test('R3.f: a run that loses the claim to another ends as claim-lost, with no work done and nothing released', async () => {
  const runner = require('../src/node/runner/run.js');
  const gh = github([[1, []]]);
  const ctx = { repo: 'o/r', settings: require('../src/node/runner/settings.js').load({}), deps: gh.doors(run(1)), wanted: 1, path: [], say: () => {}, work: tmp(), runUrl: 'RUN' };
  between(gh, (m, p) => m === 'POST' && p === 'issues/1/comments', () => gh.act(1, 'pull', { role: 'agent' }, session('abc')));
  await assert.rejects(runner.walk(ctx, 'started', ['claim', 'claim_lost']), /claimed by session:session_abc/);
  assert.deepStrictEqual([ctx.state.state, gh.labels(1), gh.comments.get(1).length], ['claim-lost', 'se:design', 1]);
});

test('R3.f, R4.a: a session hands in only what it holds: the claim of another owner stays, and the way back works', async () => {
  const gh = github([[1, []]], { 12: { status: 'completed', conclusion: 'failure' } });
  gh.as = { user: { login: 'person' }, author_association: 'OWNER' };
  await gh.doors(run(12)).claim('o/r', 1, {});
  const push = () => gh.act(1, 'push', { role: 'agent', body: good }, session('late'));
  await assert.rejects(push(), /the claim of #1 is of run:12\/1, not of session:session_late.*remedy: .*release 1 --owner run:12\/1.*claim 1/);
  assert.strictEqual(gh.labels(1), 'se:design se:runner');
  await gh.doors(run(99)).release('o/r', 1, { owner: 'run:12/1', note: 'Released: x' });
  await gh.act(1, 'pull', { role: 'agent' }, session('late'));
  await push();
  assert.strictEqual(gh.labels(1), 'se:wait-input');
  // A claim that names nobody (a person's) binds nobody.
  gh.comments.set(1, []);
  gh.issues.get(1).labels = [{ name: 'se:package' }, { name: 'se:design' }];
  await push();
  assert.strictEqual(gh.labels(1), 'se:wait-input');
});

test('R1.b, R3.f: a move that was cut between its two labels ends when the same command runs again; another one is told which', async () => {
  const S = session('one');
  const moves = {
    push: (gh) => gh.act(7, 'push', { role: 'agent', body: good }, S), claim: (gh) => gh.act(7, 'pull', { role: 'agent' }, S),
    bless: (gh) => gh.act(7, 'bless', { role: 'person' }), back: (gh) => gh.act(7, 'send back', { role: 'person', text: 'no' }),
  };
  const DESIGNED = ['claim', 'push'], BLESSED = [...DESIGNED, 'bless'], BUILT = [...BLESSED, 'claim', 'push'];
  for (const path of [DESIGNED, BLESSED, [...DESIGNED, 'back'], [...DESIGNED, 'back', 'claim'], [...BLESSED, 'claim'], BUILT, [...BUILT, 'bless'], [...BUILT, 'back']]) {
    const start = async () => { const gh = github([[7, []]]); gh.as = { user: { login: 'person' }, author_association: 'OWNER' }; for (const m of path.slice(0, -1)) await moves[m](gh); return gh; };
    const last = moves[path.at(-1)];
    const whole = await start();
    await last(whole);
    const cut = await start();
    cut.down = (m, p) => m === 'DELETE' && p.startsWith('issues/7/labels');
    await assert.rejects(last(cut), /no answer/);
    cut.down = () => false;
    assert.strictEqual(cut.labels(7).split(' ').length, 2, path.join(' '));
    const other = { push: 'bless', bless: 'back', back: 'bless', claim: 'bless' }[path.at(-1)];
    // The remedy names the move that was cut; between the same two states another one may stand beside it.
    const own = { push: 'push', claim: 'pull', bless: 'bless', back: 'send back' }[path.at(-1)];
    await assert.rejects(moves[other](cut), (e) => {
      const [, named] = /#7 is in two states, .* and .*: a move was cut short.*remedy: run it again \(([^)]+)\), or take one of the labels/.exec(e.message) || [];
      assert.ok(named && named.split(' or ').includes(own), `${path.join(' ')}: ${e.message}`);
      return true;
    });
    await last(cut);
    assert.strictEqual(cut.labels(7), whole.labels(7), path.join(' '));
  }
});

test('R3.f: two looks at once: the second one leaves the claim that somebody made after the first', async () => {
  const gh = github([[1, []]]);
  await gh.doors(run(12)).claim('o/r', 1, {});
  assert.strictEqual((await gh.doors(run(99)).release('o/r', 1, { owner: 'run:11/1', note: 'x' })).to, null);
  assert.deepStrictEqual([gh.labels(1), gh.comments.get(1).length], ['se:design se:runner', 1]);
});

test('R3.f: a stranger\'s comment claims nothing', async () => {
  const gh = github([[5, []]], { 12: { status: 'in_progress' }, 11: { status: 'completed' } });
  await gh.doors(run(12)).claim('o/r', 5, {});
  gh.comments.get(5).push({ body: 'Claimed by me.\n\n<!-- flow:claim {"owner":"run:11/1"} --' + '>', user: { login: 'mallory' }, author_association: 'NONE' });
  await gh.doors(run(99)).watchdog('o/r');
  assert.strictEqual(gh.labels(5), 'se:design se:runner');
});

test('R3.f: a sweep\'s claims stay while another sweep goes on with its batch; the sweep that starts keeps its own', async () => {
  const sweep = { status: 'completed', conclusion: 'success', path: '.github/workflows/flow-sweep.yml' };
  const gh = github([[1, []], [2, []]], { 21: sweep });
  for (const n of [1, 2]) await gh.doors(run(21)).claim('o/r', n, {});
  gh.sweeps = [{ id: 22, name: 'flow-sweep 1 2', status: 'queued' }, { id: 21, name: 'flow-sweep 1 2', status: 'completed', conclusion: 'success' }];
  assert.match((await gh.doors(run(99)).watchdog('o/r'))[0], /the sweep 22 goes on with its batch/);
  assert.strictEqual(gh.labels(1), 'se:design se:runner');
  gh.sweeps = [{ id: 22, name: 'flow-sweep 2', status: 'in_progress' }, { id: 21, name: 'flow-sweep 1 2', status: 'completed', conclusion: 'cancelled' }];
  await gh.doors(run(22)).watchdog('o/r', { keep: [2] });
  assert.deepStrictEqual([gh.labels(1), gh.labels(2)], ['', 'se:design se:runner']);
});

test('R3.f: a GitHub that gives no answer ends no claim', async () => {
  const gh = github([[1, []]], { 11: { status: 'completed' } });
  await gh.doors(run(11)).claim('o/r', 1, {});
  gh.down = (m, p) => p.startsWith('actions/');
  assert.match((await gh.doors(run(99)).watchdog('o/r'))[0], /#1: held by run:11\/1; GitHub gave no answer/);
  assert.strictEqual(gh.labels(1), 'se:design se:runner');
});

test('R3.b, R7.b: a card named by hand is taken whatever its mark; a run that the tool started leaves it to a session', async () => {
  const runner = require('../src/node/runner/run.js');
  const take = async (byItself) => {
    const gh = github([[1, ['se:with-person']]]);
    const ctx = { repo: 'o/r', settings: require('../src/node/runner/settings.js').load({}), deps: gh.doors(run(1)), wanted: 1, byItself, path: [], say: () => {}, work: tmp(), runUrl: 'RUN' };
    return [await runner.walk(ctx, 'started', ['claim', 'claim_lost']), gh.labels(1), ctx.why];
  };
  assert.deepStrictEqual((await take(false)).slice(0, 2), ['claim', 'se:design se:runner se:with-person']);
  const [end, labels, why] = await take(true);
  assert.deepStrictEqual([end, labels], ['claim_lost', 'se:with-person']);
  assert.match(why, /marked se:with-person/);
});

test('R7.b, R9.c: the claim goes by the settings of the run, a repository variable too', async () => {
  const gh = github([[1, []]]);
  gh.issues.get(1).author_association = 'OWNER';
  const d = gh.doors(run(1));
  const take = async (env) => (await d.pull(gh.read().map((c) => ({ ...c, blockedBy: ['o/r#2'], state: 'ready' })), { card: 1, settings: require('../src/node/runner/settings.js').load(env) })).entries.length;
  assert.deepStrictEqual([await take({}), await take({ FLOW_DEPTH: '0', FLOW_REVIEW_FLOOR: '0' })], [1, 0]);
});

test('R3.f: a claim that ends puts the card back where it was claimed from, and repairs a change of state cut short', async () => {
  const gh = github([[1, ['se:sent-back']], [2, ['se:design', 'se:wait-input', 'se:runner', 'se:suspect']]], { 11: { status: 'completed' } });
  gh.comments.get(1).push({ body: '<!-- se:answer {"act":"send-back","tab":"input"} --' + '>\nToo long.', user: { login: 'person' }, author_association: 'OWNER' });
  const d = gh.doors(run(11));
  await d.claim('o/r', 1, {});
  assert.strictEqual(gh.labels(1), 'se:design se:runner');
  await gh.doors(run(99)).watchdog('o/r');
  assert.strictEqual(gh.labels(1), 'se:sent-back');
  await d.release('o/r', 2, { note: 'x' });
  assert.strictEqual(gh.labels(2), 'se:wait-input', 'the hand-in was done; only its last label step was lost');
});

test('R3.f: the claim of a session: no look ends it, the look says how; release needs the owner by name and refuses a live run', async () => {
  const gh = github([[1, []], [2, []]], { 12: { status: 'in_progress' } });
  await gh.act(1, 'pull', { role: 'agent' }, session('abc'));
  await gh.doors(run(12)).claim('o/r', 2, {});
  const d = gh.doors(run(99));
  assert.match((await d.watchdog('o/r'))[0], /^#1: held by session:session_abc; the tool cannot ask a session\. When it has ended: node flow\.html release 1 --owner session:session_abc$/);
  const release = require('../src/commands/release.js');
  const log = console.log;
  console.log = () => {};
  try {
    await assert.rejects(release.run(['1', '--repo', 'o/r', '--owner', 'session:other'], d), /#1 is held by session:session_abc, not by session:other; .*remedy: look whether/);
    await assert.rejects(release.run(['2', '--repo', 'o/r', '--owner', 'run:12/1'], d), /run 12 is in_progress; .*remedy: wait for it/);
    assert.strictEqual(await release.run(['1', '--repo', 'o/r', '--owner', 'session:session_abc'], d), 0);
    await assert.rejects(release.run(['1', '--repo', 'o/r', '--owner', 'session:session_abc'], d), /claimed by nobody/);
  } finally { console.log = log; }
  assert.deepStrictEqual([gh.labels(1), gh.labels(2)], ['', 'se:design se:runner']);
});

test('R3.f: a start of the runner frees the card a dead run holds, and takes it', async () => {
  const runner = require('../src/node/runner/run.js');
  const gh = github([[1, []]], { 11: { status: 'completed', conclusion: 'cancelled' } });
  await gh.doors(run(11)).claim('o/r', 1, {});
  const lines = [];
  const settings = require('../src/node/runner/settings.js').load({});
  const ctx = { repo: 'o/r', settings, deps: gh.doors(run(99)), wanted: 1, path: [], lines, say: (t) => lines.push(t), work: tmp(), runUrl: 'RUN' };
  assert.strictEqual(await runner.walk(ctx, 'started', ['claim', 'claim_lost']), 'claim', lines.join('\n'));
  assert.match(gh.comments.get(1).pop().body, /"owner":"run:99\/1"/);
});

test('R3.f, R7.e: the second run in a row that ends on a card with no hand-in gives it the mark with-person; a hand-in between starts anew', async () => {
  const gh = github([[1, []], [2, []]], { 11: { status: 'completed' }, 12: { status: 'completed' } });
  for (const id of [11, 12]) {
    for (const n of [1, 2]) await gh.doors(run(id)).claim('o/r', n, {});
    await gh.doors(run(99)).watchdog('o/r');
    if (id === 11) gh.comments.get(2).push({ body: 'Handed in (wait-input).', ...BOT });
  }
  assert.deepStrictEqual([gh.labels(1), gh.labels(2)], ['se:with-person', '']);
});

test('R3.f, R7.h: only the look at the claims says that a run ended on a card, and a push needs the claim it names', async () => {
  const gh = github([[1, []]], { 11: { status: 'completed' } });
  gh.comments.set(1, [{ body: 'Stopped by the runner: x.\n\nThe report: its run ended without a hand-in.', ...BOT }]);
  await gh.doors(run(11)).claim('o/r', 1, {});
  await assert.rejects(gh.doors(run(12)).push('o/r', 1, good, { owner: 'run:12/1' }), /the claim of #1 is not of run:12\/1 any more/);
  await gh.doors(run(99)).watchdog('o/r');
  assert.strictEqual(gh.labels(1), '', 'the first run that died, whatever a report says');
});

test('R3.f, R7.g: the look at the claims and the start after it read the cards once; a claim that ended asks for a new read', async () => {
  const gh = github([[1, []], [2, []]], { 11: { status: 'completed' } });
  let reads = 0;
  const env = run(99);
  const d = deps.make({ request: gh.request, env, mods: { ...deps.modules(), source: { cardsFor: async () => { reads += 1; return { cards: gh.read() }; } } } });
  await d.watchdog('o/r');
  await d.readCards('o/r');
  assert.strictEqual(reads, 1);
  await d.readCards('o/r');
  assert.strictEqual(reads, 2, 'a read counts once: a later one asks again');
  await gh.doors(run(11)).claim('o/r', 2, {});
  await d.watchdog('o/r');
  assert.ok(!(await d.readCards('o/r')).find((c) => c.number === 2).claimed);
});

test('R7.e: a hand-in stands when only the note about it is lost: the card is not given back, and the note is in the summary', async () => {
  const runner = require('../src/node/runner/run.js');
  const gh = github([[1, ['se:design', 'se:runner']]]);
  let n = 0;
  gh.down = (m, p) => m === 'POST' && p === 'issues/1/comments' && (n += 1) > 1;
  const work = tmp();
  const summary = path.join(work, 'summary.md');
  fs.mkdirSync(path.join(work, 'out'));
  fs.writeFileSync(path.join(work, 'claim.json'), JSON.stringify({ number: 1, phase: 'design', labels: ['se:design'], model: require('../src/model.js').TIERS.opus, owner: 'run:5/1' }));
  gh.comments.set(1, [{ body: 'Claimed by the runner (design).\n\n<!-- flow:claim {"owner":"run:5/1"} -->', author_association: 'OWNER', user: { login: 'me' } }]);
  for (const [f, t] of [['result.json', '{"ended":true,"is_error":false}'], ['card.md', good], ['report.md', 'What I found.']]) fs.writeFileSync(path.join(work, 'out', f), t);
  const ctx = { work, settings: S, repo: 'o/r', runUrl: 'R', say: () => {}, deps: gh.doors({ ...run(5), GITHUB_STEP_SUMMARY: summary }) };
  assert.strictEqual(await runner.handIn(ctx), 0);
  assert.deepStrictEqual([ctx.state.state, gh.labels(1), gh.comments.get(1).length], ['done', 'se:wait-input', 2]);
  assert.match(fs.readFileSync(summary, 'utf8'), /What I found\./);
});

test('R3.f: a card GitHub refuses to release does not stop the look; the next one is released', async () => {
  const gh = github([[1, []], [2, []]], { 11: { status: 'completed' } });
  for (const n of [1, 2]) await gh.doors(run(11)).claim('o/r', n, {});
  gh.down = (m, p) => m !== 'GET' && p.startsWith('issues/1/');
  const lines = await gh.doors(run(99)).watchdog('o/r');
  assert.match(lines[0], /^#1: .*not released: GitHub gave no answer/);
  assert.deepStrictEqual([gh.labels(1), gh.labels(2)], ['se:design se:runner', '']);
});

test('R3.f: a release that comes too late says so', async () => {
  const gh = github([[1, []]]);
  await gh.act(1, 'pull', { role: 'agent' }, session('abc'));
  const d = { ...gh.doors(run(99)), claimOf: async () => ({ held: true, owner: 'session:old' }) };
  await assert.rejects(require('../src/commands/release.js').run(['1', '--repo', 'o/r', '--owner', 'session:old'], d), /held by session:old no more, and nothing was written/);
  assert.strictEqual(gh.labels(1), 'se:design');
});

test('R4.b, R7.e: a pull request GitHub does not open leaves the build claimed, to be pushed again', async () => {
  const gh = github([[1, ['se:build']]]);
  gh.down = (m, p) => p === 'pulls';
  await assert.rejects(gh.act(1, 'push', { role: 'agent' }), /GitHub gave no answer/);
  assert.strictEqual(gh.labels(1), 'se:build');
  gh.down = () => false;
  await gh.act(1, 'push', { role: 'agent' });
  assert.strictEqual(gh.labels(1), 'se:wait-output');
});

// ---------- R7.d: the sweep loses no answer ----------
const usage = { input_tokens: 1000, output_tokens: 1000 };
const lost = () => Object.assign(new Error('the Claude API gave no answer (socket hang up)'), { fault: 'platform', passing: true });
// A Claude API that keeps its batches; `answer(custom id)` gives the text.
function claude(answer) {
  const made = [];
  const c = { made, creates: 0, create: null, messages: { batches: {
    create: async ({ requests }) => {
      c.creates += 1;
      const b = { id: `b${made.length + 1}`, processing_status: 'ended', created_at: new Date(0).toISOString(), request_counts: { succeeded: requests.length }, requests };
      if (c.create) c.create(b); else made.push(b);
      return b;
    },
    list: async () => made,
    retrieve: async (id) => made.find((b) => b.id === id),
    results: async (id) => made.find((b) => b.id === id).requests.map((r) => ({ custom_id: r.custom_id, result: { type: 'succeeded', message: { content: [{ type: 'text', text: answer(r.custom_id) }], usage } } })),
  } } };
  return c;
}
const S = { ...require('../src/node/runner/settings.js').load({}), batch_wait_min: 0 };
const good = CARD.replace(/\n*$/, '\n');
const sweep = (gh, id, client, o, how = 'sweep') => require('../src/node/runner/sweep.js')[how]({
  repo: 'o/r', deps: gh.doors(run(id)), settings: S, door: 'batch', clientImpl: client, sleep: async () => {}, owner: `run:${id}/1`, runUrl: `R${id}`,
  gh: { comments: async (n) => gh.comments.get(n) }, ...o,
});

test('R7.d: a run that dies between two rounds loses no answer: the state names the batch that holds each open item', async () => {
  const file = path.join(tmp(), 'batch.json');
  const reqs = ['c1', 'c2', 'c3'].map((n) => ({ id: batch.itemId(n, n), system: 's', messages: [{ role: 'user', content: n }] }));
  const door = (dies) => ({ name: 'batch', sent: [], async submit(r, k) { if (k === 2 && dies) throw new Error('socket hang up'); this.sent.push([k, r.length]); return { id: `B${k}`, ids: r.map((x) => batch.customId(x.id, k)) }; }, wait: async () => true, results: async (x) => x.ids.map((id) => ({ id, text: id.includes('-r2-') ? 'good' : 'bad', cost: 1, error: '' })) });
  const check = async (id, text) => (id.startsWith('c1') || text === 'good' ? [] : ['bad']);
  const one = door(true);
  await assert.rejects(batch.run(reqs, check, { batch: one, standard: one }, { statePath: file, meta: { cards: { 1: {}, 2: {}, 3: {} } } }), /socket hang up/);
  const state = batch.loadState(file);
  assert.deepStrictEqual(state.batches.map((b) => [b.id, Object.keys(b.items).map((x) => x.slice(0, 2))]), [['B1', ['c2', 'c3']]]);
  const two = door(false);
  const out = await batch.run(reqs.slice(1), check, { batch: two, standard: two }, { statePath: file, state });
  assert.deepStrictEqual(two.sent, [[2, 2]], 'round 1 is read again, not sent again');
  assert.deepStrictEqual(out.map((o) => [o.text, o.rounds]), [['good', 2], ['good', 2]]);
  assert.deepStrictEqual(batch.loadState(file).batches, []);
});

test('R7.d: a card is pushed when its answer passes; the sweep that dies after keeps the rest, and the next one goes on', async () => {
  const gh = github([[1, []], [2, []]], { 31: { status: 'completed', conclusion: 'failure', path: '.github/workflows/flow-sweep.yml' } });
  const out = tmp();
  const api = claude((id) => (id.startsWith('c1') || id.includes('-r2-') ? `<card>\n${good}</card>\n<report>Done.</report>` : 'no card'));
  api.create = (b) => { if (api.made.length) throw new Error('a fault of the tool'); api.made.push(b); };
  await assert.rejects(sweep(gh, 31, api, { numbers: [1, 2], out }), /a fault of the tool/);
  assert.deepStrictEqual([gh.labels(1), gh.labels(2)], ['se:wait-input', 'se:design se:runner'], 'the first round\'s good answer is on the card');
  assert.deepStrictEqual(Object.keys(batch.loadState(path.join(out, 'batch.json')).cards), ['2']);
  // Another run looks in between: the claim stays, so nobody pays for the card again.
  gh.sweeps = [{ id: 31, status: 'completed', conclusion: 'failure', name: 'flow-sweep 1 2', created_at: '2026-12-21T10:00:00Z' }];
  assert.match((await gh.doors(run(99)).watchdog('o/r')).join(), /#2: held by run:31\/1; its batch is out, and a round goes on with run 31/);
  assert.strictEqual(gh.labels(2), 'se:design se:runner');
  api.create = null;
  const r = await sweep(gh, 32, api, { resume: true, out });
  assert.deepStrictEqual(r.rows.map((x) => [x.number, x.result, x.rounds]), [[2, 'pushed', 2]]);
  assert.strictEqual(gh.labels(2), 'se:wait-input');
  assert.deepStrictEqual(batch.loadState(path.join(out, 'batch.json')), { cards: {}, batches: [], door: 'batch' });
});

test('R7.d: a sweep that dies starts nothing: it ends red, and says where the answers are', async () => {
  const gh = github([[1, []]]);
  const api = claude(() => '');
  api.create = () => { throw new Error('a fault of the tool'); };
  await assert.rejects(sweep(gh, 31, api, { numbers: [1], out: tmp() }, 'sweepOn'), /a fault of the tool; the answers of #1 are kept in the artifact of this run; a round goes on with them, once after a fault; remedy: .*resume/);
});

test('R7.d: a batch goes on until its answers are there; two faults in a row, or a cancel of a person, end it', () => {
  const { batchOf } = require('../src/node/runner/tries.js');
  const r = (id, cards, conclusion, status = 'completed') => ({ id, name: `flow-sweep ${cards}`, status, conclusion, created_at: new Date(Date.UTC(2026, 11, 1, id)).toISOString() });
  const of = (...sweeps) => batchOf(sweeps, 31, 2);
  assert.deepStrictEqual(of(r(31, '1 2', 'success')), { resume: [31] }, 'its batch had not ended');
  assert.deepStrictEqual(of(r(32, '2', 'failure'), r(31, '1 2', 'success')), { resume: [32, 31] }, 'the newest that has the state');
  assert.deepStrictEqual(of(r(33, '1 9', 'success'), r(31, '1 2', 'failure')), { resume: [31] }, 'a batch without the card says nothing of it');
  assert.deepStrictEqual(of(r(32, '2', null, 'queued'), r(31, '1 2', 'failure')), { live: 32 });
  assert.deepStrictEqual(of(r(32, '2', 'failure'), r(31, '1 2', 'failure')), {});
  assert.deepStrictEqual(of(r(31, '1 2', 'cancelled')), {});
  assert.deepStrictEqual(of(r(31, '1 2 list', 'success')), {}, 'a list waits for a session');
  assert.deepStrictEqual(of(...Array.from({ length: 21 }, (_, i) => r(31 + i, '2', 'success'))), {}, 'it does not go on for ever');
  assert.deepStrictEqual(of(), {});
});

test('R7.d: the state of the newest run counts; a run that left none passes the word to the one before', async () => {
  const { fetchState } = require('../src/node/runner/sweep.js');
  const asked = [];
  const gone = { status: 1, stderr: 'no valid artifacts found to download' };
  await fetchState('o/r', '32 31', tmp(), { wait: async () => {}, run: (c, a) => { asked.push(a[2]); return a[2] === '32' ? gone : { status: 0 }; } });
  assert.deepStrictEqual(asked, ['32', '31']);
  await assert.rejects(fetchState('o/r', '32 31', tmp(), { wait: async () => {}, run: (c, a) => { assert.strictEqual(a[2], '32', 'a fault that may pass takes no older state'); return { status: 1, stderr: 'timeout' }; } }), /run 32 .*timeout/);
});

test('R7.d: a resumed sweep leaves a card somebody else has claimed since', async () => {
  const gh = github([[2, []]], { 31: { status: 'completed', path: 'flow-sweep.yml' } });
  const out = tmp();
  const api = claude(() => `<card>\n${good}</card>`);
  api.create = () => { throw new Error('dies'); };
  await assert.rejects(sweep(gh, 31, api, { numbers: [2], out }), /dies/);
  gh.sweeps = [{ id: 31, name: 'flow-sweep 2', status: 'completed', conclusion: 'cancelled' }];
  await gh.doors(run(99)).watchdog('o/r');
  gh.as = { user: { login: 'person' }, author_association: 'OWNER' };
  await gh.act(2, 'pull', { role: 'agent' }, session('abc'));
  api.create = null;
  const r = await sweep(gh, 32, api, { resume: true, out });
  assert.deepStrictEqual([r.rows.map((x) => x.result), gh.labels(2), api.made.length], [['left'], 'se:design', 0]);
});

test('R7.d: a state of the version before names no owner: a session that holds the card keeps it', async () => {
  const gh = github([[1, []], [2, []]]);
  const out = tmp();
  await gh.doors(run(31)).claim('o/r', 1, {});
  gh.as = { user: { login: 'person' }, author_association: 'OWNER' };
  await gh.act(2, 'pull', { role: 'agent' }, session('abc'));
  const items = Object.fromEntries([1, 2].map((n) => [batch.itemId(`c${n}`, CARD), { urgent: false, tail: [], cost: 0, rounds: 0 }]));
  batch.saveState(path.join(out, 'batch.json'), { cards: { 1: { phase: 'design', chapters: [] }, 2: { phase: 'design', chapters: [] } }, batches: [{ door: 'batch', round: 1, id: 'b1', items }] });
  const api = claude(() => `<card>\n${good}</card>`);
  api.made.push({ id: 'b1', processing_status: 'ended', requests: Object.keys(items).map((id) => ({ custom_id: batch.customId(id, 1) })) });
  const r = await sweep(gh, 32, api, { resume: true, out });
  assert.deepStrictEqual(r.rows.map((x) => [x.number, x.result]).sort(), [[1, 'pushed'], [2, 'left']]);
  assert.deepStrictEqual([gh.labels(1), gh.labels(2), api.creates], ['se:wait-input', 'se:design', 0]);
});

test('R7.d: a list that waits for a session is no fault', async () => {
  assert.strictEqual((await sweep(github([[1, []]]), 31, null, { numbers: [1], out: tmp(), door: 'list' }, 'sweepOn')).waiting, true);
});

test('R7.d: the artifact of the sweep to resume is asked for again when the connection is lost', async () => {
  const { fetchState } = require('../src/node/runner/sweep.js');
  const out = tmp();
  let n = 0;
  const wait = async () => {};
  await fetchState('o/r', '31', out, { wait, run: (cmd, args) => { n += 1; assert.deepStrictEqual([cmd, ...args.slice(0, 3)], ['gh', 'run', 'download', '31']); return { status: n < 3 ? 1 : 0 }; } });
  assert.strictEqual(n, 3);
  await assert.rejects(fetchState('o/r', '31', out, { wait, run: () => ({ status: 1 }) }), /artifact of run 31 could not be read \(exit 1\); .*resume 31 again/);
});

test('R7.d: a batch that fails ends the run only after the other batches have ended', async () => {
  const reqs = ['c1', 'c2'].map((n) => ({ id: batch.itemId(n, n), system: 's', messages: [{ role: 'user', content: n }] }));
  const state = { batches: reqs.map((r, i) => ({ door: 'batch', round: 1, id: `B${i + 1}`, items: { [r.id]: { tail: [], cost: 0, rounds: 0 } } })) };
  const door = { name: 'batch', wait: async (b) => { if (b.id === 'B1') throw new Error('B1 is gone'); await new Promise((r) => setTimeout(r, 20)); return true; }, results: async (b) => b.ids.map((id) => ({ id, text: 'x', cost: 0, error: '' })) };
  const done = [];
  await assert.rejects(batch.run(reqs, async () => [], { batch: door, standard: door }, { state, done: (o) => { done.push(o.id.slice(0, 2)); } }), /B1 is gone/);
  assert.deepStrictEqual(done, ['c2']);
});

test('R7.d: GitHub down at the push keeps the card and its answer; the next sweep pushes it and pays nothing', async () => {
  const gh = github([[1, []]], { 31: { status: 'completed', path: 'flow-sweep.yml' } });
  const out = tmp();
  const api = claude(() => `<card>\n${good}</card>\n<report>Done.</report>`);
  api.create = (b) => { api.made.push(b); gh.down = () => true; };
  const r = await sweep(gh, 31, api, { numbers: [1], out });
  assert.deepStrictEqual([r.waiting, r.rows[0].result], [true, 'waiting']);
  gh.down = () => false;
  assert.strictEqual(gh.labels(1), 'se:design se:runner', 'neither moved nor marked');
  const next = await sweep(gh, 32, api, { resume: true, out });
  assert.deepStrictEqual([next.rows[0].result, next.waiting, api.creates, gh.labels(1)], ['pushed', false, 1, 'se:wait-input']);
});

test('R7.d: a hand-in GitHub does not take ends the run red; the one that goes on pays nothing, at the full price too', async () => {
  for (const door of ['batch', 'standard']) {
    const gh = github([[1, []]]);
    gh.down = (m) => m === 'PATCH';
    const api = claude(() => `<card>\n${good}</card>`);
    let paid = 0;
    api.messages.create = async () => { paid += 1; return { content: [{ type: 'text', text: `<card>\n${good}</card>` }], usage }; };
    const out = tmp();
    await assert.rejects(sweep(gh, 31, api, { numbers: [1], out, door }, 'sweepOn'), /GitHub gave no answer.*#1 .*kept in the artifact/, door);
    gh.down = () => false;
    await sweep(gh, 50, api, { resume: true, out, door }, 'sweepOn');
    assert.deepStrictEqual([gh.labels(1), paid + api.creates], ['se:wait-input', 1], door);
  }
});

test('R7.d: a batch that has not ended is no fault: its run ends green, and the next one goes on with it and pays nothing', async () => {
  const api = claude(() => `<card>\n${good}</card>`);
  let asked = 0;
  api.messages.batches.retrieve = async (id) => { asked += 1; return asked < 3 ? { processing_status: 'in_progress' } : api.made.find((b) => b.id === id); };
  const gh = github([[1, []]]);
  const out = tmp();
  assert.strictEqual((await sweep(gh, 31, api, { numbers: [1], out }, 'sweepOn')).waiting, true);
  for (let id = 32; gh.labels(1) !== 'se:wait-input' && id < 40; id += 1) await sweep(gh, id, api, { resume: true, out }, 'sweepOn');
  assert.deepStrictEqual([gh.labels(1), api.creates], ['se:wait-input', 1]);
});

test('R7.e, R7.g: a batch the API refuses for the sign-in gives its cards back as sign-in; one that is out is kept', async () => {
  const refuse = () => { throw Object.assign(new Error('the Claude API answers 401: invalid x-api-key'), { status: 401, fault: 'platform' }); };
  const gh = github([[1, []]]);
  const api = claude(() => '');
  api.create = refuse;
  await sweep(gh, 31, api, { numbers: [1], out: tmp() });
  assert.strictEqual(gh.labels(1), '');
  assert.match(gh.comments.get(1).pop().body, /^Released by the runner \(sign-in\): the API refused the sign-in .*Run: R31\n\n<!-- flow:release \{"kind":"sign-in"\}/s);
  const paid = claude(() => '');
  paid.messages.batches.retrieve = async () => refuse();
  const out = tmp();
  await assert.rejects(sweep(github([[1, []]]), 31, paid, { numbers: [1], out }), /answers 401/);
  assert.strictEqual(batch.loadState(path.join(out, 'batch.json')).batches.length, 1);
});

test('R7.d: one claim that is lost ends no sweep: the others go on', async () => {
  const gh = github([[1, []], [2, []]]);
  gh.down = (m, p) => m === 'POST' && p === 'issues/1/comments';
  const r = await sweep(gh, 31, claude(() => `<card>\n${good}</card>`), { numbers: [1, 2], out: tmp() });
  assert.deepStrictEqual(r.rows.map((x) => [x.number, x.result]), [[1, 'not claimed'], [2, 'pushed']]);
});

test('R7.d: a card that somebody closed while its batch ran ends no sweep: the others go on', async () => {
  const gh = github([[1, []], [2, []]]);
  const api = claude(() => `<card>\n${good}</card>`);
  api.create = (b) => { api.made.push(b); gh.issues.get(1).state = 'closed'; };
  const r = await sweep(gh, 31, api, { numbers: [1, 2], out: tmp() });
  assert.deepStrictEqual(r.rows.map((x) => [x.number, x.result]), [[1, 'refused'], [2, 'pushed']]);
  assert.match(r.rows[0].note, /#1 is closed/);
  assert.strictEqual(gh.labels(2), 'se:wait-input');
});

test('R7.d: a card whose text names the tags of the answer is read whole, and its report is the one after it', () => {
  const { parse } = require('../src/node/runner/sweep.js');
  const body = 'It writes `<card>` and `</card>`, then `<report>` and `</report>`.\n\nThe end.\n';
  assert.deepStrictEqual(parse(`<card>\n${body}</card>\n<report>The report.</report>`), { body, report: 'The report.' });
  assert.deepStrictEqual(parse(`<card>\n${body}</card>`), { body, report: '' });
  assert.deepStrictEqual(parse(`<card>\n${body}</card>\n<report>It has \`</card>\` too.</report>`), { body, report: 'It has `</card>` too.' });
  assert.deepStrictEqual(parse('<card>\ncut'), { body: null, report: '' });
});

test('R7.d: a submit whose answer was lost is looked for before it is sent again; a poll that is lost is asked again', async () => {
  let t = 0;
  const door = (c) => batch.batchDoor(c, { model: 'm', pollS: 60, waitMin: 330, sleep: async (s) => { t += s * 1000; }, clock: () => t });
  const reqs = [{ id: batch.itemId('c1', 'x'), system: 's', messages: [{ role: 'user', content: 'x' }] }];
  const arrived = claude(() => 'yes');
  arrived.create = (b) => { arrived.made.push(b); throw lost(); };
  assert.deepStrictEqual([(await door(arrived).submit(reqs)).id, arrived.creates], ['b1', 1], 'the batch is there: it is not paid twice');
  const never = claude(() => 'yes');
  never.create = (b) => { if (never.creates === 1) throw lost(); never.made.push(b); };
  assert.deepStrictEqual([(await door(never).submit(reqs)).id, never.creates], ['b1', 2]);
  let asked = 0;
  never.messages.batches.retrieve = async () => { asked += 1; if (asked < 5) throw lost(); return { processing_status: 'ended' }; };
  assert.strictEqual(await door(never).wait({ id: 'b1' }), true);
});

test('R7.e: a hand-in GitHub does not take is the platform\'s fault: no step up, no mark; a refusal is the card\'s', async () => {
  const runner = require('../src/node/runner/run.js');
  const { TIERS } = require('../src/model.js');
  const handIn = async (error) => {
    const work = tmp();
    fs.mkdirSync(path.join(work, 'out'));
    fs.writeFileSync(path.join(work, 'claim.json'), JSON.stringify({ number: 1, phase: 'design', labels: ['se:design'], model: TIERS.sonnet }));
    fs.writeFileSync(path.join(work, 'out', 'result.json'), JSON.stringify({ ended: true, is_error: false }));
    fs.writeFileSync(path.join(work, 'out', 'card.md'), good);
    const released = [];
    await runner.handIn({ work, settings: S, repo: 'o/r', runUrl: 'R', say: () => {}, deps: { claimOf: async () => ({ held: true }), push: async () => { throw error; }, release: async (repo, n, o) => { released.push(o); } } });
    return released[0];
  };
  const down = await handIn(Object.assign(new Error('GitHub gave no answer'), { fault: 'platform' }));
  assert.deepStrictEqual([down.addLabels, down.withPerson], [undefined, undefined]);
  assert.match(down.note, /^Released by the runner \(platform\): GitHub did not take the hand-in/);
  assert.deepStrictEqual((await handIn(new Error('no chapter Design'))).addLabels, ['se:model-opus']);
});

test('R3.f: every claimed state has a way back, and no setting ends a claim by time', () => {
  for (const s of ['design', 'build']) assert.ok(def.transitions.some((t) => t.act === 'lease ends' && t.from === s && t.to === 'sent-back'));
  assert.ok(!def.settings.some((s) => s.id === 'lease'));
});
