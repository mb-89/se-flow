// Where the time of a build went, in its Field report (SPEC R4.e; F22.a, IF1.e, F57.h and Q15 of mb-89/SE): the measure, the text, the session's
// transcript, the runner's stream, and the hand-in of each.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { tmp } = require('./tmp.js');
const R = require('../src/template/run-part.js');
const C = require('../src/template/checks.js');
const transcript = require('../src/node/transcript.js');
const act = require('../src/node/act.js');
const agent = require('../src/node/runner/agent.js');
const { ownerHere } = act;

const BODY = fs.readFileSync(path.join(__dirname, 'fixtures', 'acts', 'card.md'), 'utf8').replace('Work 41 min, overhead 12 min, lost 9 min: a merge', 'Lost: a merge');
const T0 = Date.parse('2026-02-01T10:00:00Z');
const says = (s, id, content, usage) => ({ at: T0 + s * 1000, type: 'assistant', message: { id, content, usage } });
const use = (id, name, input) => ({ type: 'tool_use', id, name, input });
const gives = (s, ...ids) => ({ at: T0 + s * 1000, type: 'user', message: { content: ids.map((id) => ({ type: 'tool_result', tool_use_id: id })) } });
const hears = (s) => ({ at: T0 + s * 1000, type: 'user', message: { content: 'Go on.' } });
const isPath = (w) => ['src/a.js', 'test', './internal/hub'].includes(w);

// 1000 s: 100 thinking, 50 reading, 200 tests, 100 shell beside them, 300 an agent, 250 a wait for a message.
const SESSION = [
  { at: T0, type: 'start' },
  says(100, 'm1', [{ type: 'text', text: 'I read the code first. Then I build.' }, use('a', 'Read', { file_path: 'src/a.js' })], { input_tokens: 1000, output_tokens: 10 }),
  gives(150, 'a'),
  says(150, 'm2', [use('b', 'Bash', { command: 'go test ./internal/hub', description: 'Run the tests of the hub' })], { input_tokens: 10, cache_read_input_tokens: 2099000, output_tokens: 47990 }),
  says(150, 'm2', [use('c', 'Bash', { command: 'git status --short | head -5' })], { input_tokens: 10, cache_read_input_tokens: 2099000, output_tokens: 47990 }),
  gives(350, 'b'), gives(450, 'c'),
  says(450, 'm3', [use('d', 'Agent', { description: 'Look at the page', prompt: 'secret words' })]),
  gives(750, 'd'),
  hears(1000),
];
const GOLDEN = `Work 15 %: thinking and writing 10 %, reading and editing 5 %. Waiting 85 %: tests 20 %, shell 10 %, other agents 30 %, messages 25 %. Tokens: 2.1 million read, 48,000 written.

| # | At | Share | Step | For |
|---|---|---|---|---|
| 1 | 10 % | 5 % | \`Read: src/a.js\` | I read the code first. |
| 2 | 15 % | 20 % | \`Bash: go test ./internal/hub\` | Run the tests of the hub |
| 3 | 15 % | 10 % | \`Bash: git status --short \\| head …\` |  |
| 4 | 45 % | 30 % | \`Agent\` | Look at the page |`;

test('R4.e: a recorded session gives one row for each step, and a split in which calls side by side count once (F22.a)', () => {
  assert.strictEqual(R.text(R.measure(SESSION), { isPath }), GOLDEN);
  assert.strictEqual(R.measure([]), null);
  assert.strictEqual(R.measure([SESSION[0]]), null, 'no time went');
});

test('R4.e: the shares of the split add up to 100 (F22.a)', () => {
  for (const n of [3, 7, 11, 13]) {
    const list = [{ at: T0, type: 'start' }];
    for (let i = 0; i < n; i += 1) list.push(says(i * 3 + 1, `m${i}`, [use(`t${i}`, ['Read', 'Bash', 'Agent', 'WebFetch'][i % 4], {})]), gives(i * 3 + 2 + (i % 3) / 3, `t${i}`));
    const [, work, wait] = /^Work (\d+) %.*Waiting (\d+) %/.exec(R.text(R.measure(list)));
    assert.strictEqual(Number(work) + Number(wait), 100);
    const kinds = [...R.text(R.measure(list)).split('\n')[0].matchAll(/[a-z] (\d+) %/g)].map((m) => Number(m[1]));
    assert.strictEqual(kinds.reduce((a, b) => a + b, 0), 200, 'the two halves, and their kinds');
  }
});

const many = (n, input = (i) => ({ command: `git show ${i}`, description: `Step ${i}` })) => [{ at: T0, type: 'start' }, ...Array.from({ length: n }, (_, i) => [says(i * 2, `m${i}`, [use(`t${i}`, 'Bash', input(i))]), gives(i * 2 + 1, `t${i}`)]).flat()];
const rows = (t) => t.split('\n').filter((l) => /^\| \d/.test(l));

test('R4.e: a long run has at most 100 rows, and the body stays below the limit of GitHub (F22.a)', () => {
  const text = R.text(R.measure(many(250)));
  assert.strictEqual(rows(text).length, 100);
  assert.match(rows(text)[50], /^\| 51 \| 20 % \| \d+ % \| … \| 151 steps are left out \|$/);
  assert.strictEqual(rows(R.text(R.measure(many(250, () => ({ command: 'git show 1', description: 'Look' }))))).length, 1, 'one purpose in a row is one row');
  assert.match(R.text(R.measure(many(250, () => ({ command: 'x', description: 'Look' })))), /\| `Bash ×250` \| Look \|/);
  const long = BODY.replace('## Design\n', `## Design\n\n${'word '.repeat(10900)}\n`);
  const out = R.put(long, (most) => R.text(R.measure(many(250)), { most }));
  assert.ok(out.length <= 65536 && out.length > long.length, String(out.length));
});

test('R4.e: the part holds no date, no time and no minute, and nothing that could be a secret, notify somebody or link an issue (F57.h, IF1.e)', () => {
  const step = (name, input, text) => R.text(R.measure([{ at: T0, type: 'start' }, says(1, 'm', [...(text ? [{ type: 'text', text }] : []), use('a', name, input)]), gives(60, 'a')]), { isPath }).split('\n').pop();
  for (const [command, want] of [
    ['curl -H "Authorization: Bearer abc123def" https://x.example/y', 'curl -H …'],
    ['TOKEN=hunter2 npm run deploy --token=hunter2 hunter2', '… run … --token=… …'],
    ['mysql -phunter2 hunter2 && node src/a.js hunter2', '… && node src/a.js …'],
    ['python3 - <<EOF\nhunter2 = 1\nEOF', 'python3 …'],
    ['echo $(cat hunter2) > hunter2 # hunter2', 'echo …'],
    ['git commit -m "hunter2 | hunter2"', 'git commit -m …'],
    ['for x in hunter2; do go test ./hunter2; done', '… ; go test … ; …'],
    ['cd /home/hunter2 && git log', 'git log'],
    ['echo "hunter2', 'echo …'],
  ]) {
    const got = step('Bash', { command });
    assert.ok(!got.includes('hunter2') && !got.includes('abc123'), got);
    assert.ok(got.includes(`\`Bash: ${want.replace(/\|/g, '\\|')}\``) || command.startsWith('TOKEN'), `${command}: ${got}`);
  }
  const why = step('Bash', { command: 'ls', description: 'Ask @octocat of #12 at 10:15 | 2026-02-01, 41 min <!-- flow:claim --> https://github.com/o/r/issues/3' });
  assert.ok(!/@|#\d|10:15|2026|41 min|<!--|https/.test(why), why);
  assert.strictEqual(C.workItemProblems(R.put(BODY, () => `x\n\n| # | At | Share | Step | For |\n|---|---|---|---|---|\n${why}`), 'wait-output').length, 0);
  assert.ok(!/\bmin\b|\d:\d|\d{4}-/.test(R.text(R.measure(SESSION), { isPath })));
  assert.match(R.text(R.measure(SESSION), { isPath, minutes: true }), /thinking and writing 10 % \(1\.7 min\)[^]*\| 2 \| 15 % \(2\.5 min\) \| 20 % \(3\.3 min\)/);
  assert.match(step('mcp__acme_internal__claim', { card: 7 }), /`claim`/, 'a server is not named');
});

test('R4.e: the check takes the table under ### Run of the Field report and nowhere else (F22.a)', () => {
  const part = R.text(R.measure(SESSION), { isPath });
  const body = R.put(BODY, () => part);
  assert.deepStrictEqual(C.workItemProblems(body, 'wait-output'), C.workItemProblems(BODY, 'wait-output'));
  assert.match(body, /\n### Run\n\nWork 15 %[^]*\n\nBottom line: /);
  const table = `| # | At | Share | Step | For |\n|---|---|---|---|---|\n| 1 | 1 % | 1 % | x | y |\n`;
  for (const wrong of [BODY.replace('## Design\n', `## Design\n\n### Run\n\n${table}\n`), body.replace('### Run', '### Other'), body.replace('| At |', '| Time |')]) {
    assert.ok(C.workItemProblems(wrong, 'wait-output').some((p) => /has the header/.test(p)));
  }
  // The part of a worker, or of the hand-in before, goes; the text around it stays.
  assert.strictEqual(R.put(body, () => part), body);
  assert.strictEqual(R.put(body.replace(/Work 15 %/, 'Nobody lost a minute'), () => part), body);
  assert.strictEqual(R.put('## Overview\n\nx\n', () => part), '## Overview\n\nx\n');
});

// ---------- a session ----------
const SID = '00000000-0000-4000-8000-000000000001';
const iso = (at) => new Date(at).toISOString();
const line = (e, more) => JSON.stringify({ timestamp: iso(e.at), type: e.type, uuid: `u${e.at}`, message: e.message, ...more });
const CLAIM = { id: 5, body: `Claimed by a worker.${require('../src/owner.js').mark(`session:${SID}`)}`, created_at: iso(T0), user: { login: 'me' }, author_association: 'OWNER' };
function home(lines, subs = {}) {
  const dir = tmp();
  const at = path.join(dir, 'projects', '-x');
  fs.mkdirSync(path.join(at, SID, 'subagents'), { recursive: true });
  fs.writeFileSync(path.join(at, `${SID}.jsonl`), lines.join('\n'));
  for (const [k, v] of Object.entries(subs)) fs.writeFileSync(path.join(at, SID, 'subagents', k), v.join('\n'));
  return { CLAUDE_CONFIG_DIR: dir, CLAUDE_CODE_SESSION_ID: SID, FLOW_CACHE: path.join(dir, 'cache') };
}
const partOf = (body) => /### Run\n\n([^]*?)\n\nBottom line:/.exec(body)[1];
const measured = (env, o = {}) => transcript.measured(BODY, { number: 7, repo: 'O/R', notes: [CLAIM], ...o }, env);

test('R4.e: a session gets the part from its transcript since the claim; the minutes stay in a file of this machine (IF1.e, F57.h)', () => {
  const before = [says(-500, 'm0', [use('z', 'Bash', { command: 'npm test' })], { input_tokens: 9e6 }), gives(-100, 'z')];
  const env = home([...before, ...SESSION.slice(1)].map((e) => line(e)).concat('{"half'));
  const part = partOf(measured(env));
  assert.match(part, /^Work 15 %[^]*Tokens: 2\.1 million read, 48,000 written\./);
  assert.strictEqual(rows(part).length, 4);
  const file = path.join(env.FLOW_CACHE, 'o__r.run-7.md');
  assert.match(fs.readFileSync(file, 'utf8'), /min\)/);
  if (process.platform !== 'win32') assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
  fs.rmSync(file);
  measured(env, { dry: true });
  assert.ok(!fs.existsSync(file), 'a dry run writes nothing');
});

test('R4.e: a worker that is a subagent is measured by its own transcript; the agents of a session count with their tokens', () => {
  const claims = (n) => says(1, `c${n}`, [use(`c${n}`, 'mcp__flow__claim', { card: n })], { input_tokens: 5 });
  const mine = [claims(7), gives(2, 'c7'), says(3, 'x', [use('x', 'Grep', {})]), gives(100, 'x')].map((e) => line(e, { isSidechain: true }));
  const other = [claims(8), gives(2, 'c8')].map((e) => line(e, { isSidechain: true }));
  assert.match(partOf(measured(home(SESSION.slice(1).map((e) => line(e)), { 'agent-a.jsonl': mine, 'agent-b.jsonl': other }))), /\| `claim` \|[^]*\| `Grep` \|/);
  const helper = [says(500, 'h', [{ type: 'text', text: 'x' }], { output_tokens: 52000 })].map((e) => line(e, { isSidechain: true }));
  assert.match(partOf(measured(home(SESSION.slice(1).map((e) => line(e)), { 'agent-a.jsonl': helper, 'agent-b.jsonl': other }))), /2\.1 million read, 100,000 written/);
});

test('R4.e: what cannot be measured is said, and the hand-in goes on', () => {
  for (const [env, notes, why] of [[{}, [CLAIM], 'no session of Claude Code made this hand-in'], [home([]), [], 'names no claim'], [home([]), [CLAIM], 'no step since the claim'],
    [{ ...home([]), CLAUDE_CODE_SESSION_ID: 'another' }, [CLAIM], 'no transcript here']]) {
    const body = measured(env, { notes });
    assert.match(partOf(body), new RegExp(`^Not measured: .*${why}\\.$`));
    assert.deepStrictEqual(C.workItemProblems(body, 'wait-output'), C.workItemProblems(BODY, 'wait-output'));
  }
});

test('R4.e: the hand-in of a build takes the measured text; a design gets none; a measured time in F1 or F5 is refused (F57.h)', async () => {
  const issue = (state) => ({ number: 7, title: 'X1 A card', state: 'open', labels: ['se:package', `se:${state}`].map((name) => ({ name })), body: BODY, comments: 1 });
  const go = async (state, body, o = {}) => {
    const wrote = [];
    const request = async (m, p, b) => {
      if (m !== 'GET') { wrote.push([m, p, b]); return { html_url: 'x' }; }
      if (/^issues\/7$/.test(p)) return issue(state);
      if (/comments/.test(p)) return [CLAIM];
      return /^pulls/.test(p) ? [] : { commit: { sha: 'abc' } };
    };
    await act.run(7, 'push', { body, role: 'agent', owner: `session:${SID}`, base: 'main', measured: (b) => R.put(b, () => 'MEASURED'), ...o }, { request });
    return (wrote.find((w) => w[0] === 'PATCH') || [])[2];
  };
  const next = BODY.replace(/(## Versions[^]*?\n)(\n##)/, '$1$2');
  const row = (b) => { const v = require('../src/template/versions.js'); return v.stamp(BODY, b, { date: '2026-02-01', event: 'Build', by: '', what: 'Built.' }); };
  assert.match((await go('build', row(next))).body, /### Run\n\nMEASURED\n\nBottom line/);
  assert.match((await go('build', row(R.put(next, () => 'I was quick.')))).body, /MEASURED/, 'what the worker wrote there goes');
  assert.doesNotMatch((await go('design', row(next.replace('Lost: a merge', 'Lost 9 min: a merge')))).body, /MEASURED/);
  await assert.rejects(go('build', row(next.replace('Lost: a merge', 'Lost 9 min: a merge'))), /row F1 names a measured time \("9 min"\).*remedy/);
});

test('R4.e, R7.e: a run is not refused for a minute in F1 or F5: its hand-in takes the time out (F57.h)', () => {
  const said = BODY.replace('Lost: a merge', 'Lost 9 min: a merge').replace('| F4 | What went badly', '| F4 | At 14 min, what went badly');
  assert.deepStrictEqual(R.timedRows(said), [{ id: 'F1', time: '9 min' }]);
  assert.strictEqual(R.untimed(said), said.replace('9 min', '…'));
  assert.strictEqual(R.untimed(BODY), BODY);
  assert.strictEqual(R.untimed(''), '');
});

test('R4.e: a time is known by its unit, and a name or a number is none', () => {
  for (const t of ['41 min', '2 hours', '1.5 h', '300 ms', 'at 10:15', '2026-02-01', '12 seconds']) assert.ok(R.timed(t), t);
  for (const t of ['', 'step 3 of 5', 'R4.e', '5 % of it', 'sha256', '3 minor faults', 'v1.2 s-expressions'.slice(0, 4), '#12']) assert.strictEqual(R.timed(t), '', t);
});

// ---------- the runner ----------
const runner = require('../src/node/runner/run.js');
const childOf = () => Object.assign(new EventEmitter(), { stdout: new EventEmitter(), kill() {} });

test('R4.e: the stream of a run gives the same part as the transcript of the same work; the minutes go into the log (IF1.e, F57.h)', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: T0 });
  const work = path.join(tmp(), 'w');
  fs.mkdirSync(path.join(work, 'out'), { recursive: true });
  fs.mkdirSync(path.join(work, 'in'));
  fs.writeFileSync(path.join(work, 'claim.json'), JSON.stringify({ number: 7, phase: 'build', model: 'm', owner: ownerHere() }));
  fs.writeFileSync(path.join(work, 'out', 'card.md'), BODY);
  const child = childOf();
  const said = [];
  const done = runner.work({ work, tree: tmp(), settings: {}, say: (x) => said.push(x) }, () => child);
  const usage = R.measure(SESSION).tokens;
  for (const e of SESSION.slice(1)) { t.mock.timers.setTime(e.at); child.stdout.emit('data', `${JSON.stringify({ type: e.type, message: e.message })}\n`); }
  child.stdout.emit('data', `${JSON.stringify({ type: 'result', subtype: 'success', duration_ms: 1e6, usage: { input_tokens: usage.read, output_tokens: usage.written } })}\n`);
  child.emit('close', 0);
  assert.strictEqual(await done, 0);
  const part = partOf(fs.readFileSync(path.join(work, 'out', 'card.md'), 'utf8'));
  assert.strictEqual(part, partOf(measured(home(SESSION.slice(1).map((e) => line(e))))));
  assert.match(said.join('\n'), /Where the time went:\nWork 15 %: thinking and writing 10 % \(1\.7 min\)/);
});

test('R7.e: a long step says once a minute that it lives, and nothing stops it (Q15)', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: T0 });
  const child = childOf();
  const log = [];
  const done = agent.work({ prompt: 'p', tree: '.', model: 'm', budget: 1, log: (x) => log.push(x), spawnImpl: () => child });
  child.stdout.emit('data', `${JSON.stringify(SESSION[3])}\n`);
  t.mock.timers.tick(180000);
  assert.strictEqual(log.filter((l) => /still running: Bash: go test/.test(l)).length, 3);
  child.stdout.emit('data', `${JSON.stringify({ type: 'result', subtype: 'success' })}\n`);
  child.emit('close', 0);
  assert.strictEqual((await done).ended, true);
  t.mock.timers.tick(180000);
  assert.strictEqual(log.length, 4, 'an agent that ended says nothing more');
});
