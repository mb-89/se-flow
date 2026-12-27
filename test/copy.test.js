// What a command asks GitHub, and what the saved copy answers (SPEC R3.g): the counts of a plan of about 290 open cards.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const https = require('../src/node/https.js');
const cache = require('../src/node/cache.js');
const { hub } = require('./fixtures/counted-hub.js');
const { tmp } = require('./tmp.js');

const COMMANDS = { waiting: ['waiting', '--json', '--all'], propose: ['propose', '--json'], 'propose --lift': ['propose', '--json', '--lift'], pull: ['pull', '--as', 'agent', '--json'] };
const real = https.fetch;
const env = { ...process.env };
test.afterEach(() => { https.fetch = real; process.env = { ...env }; });

// A fake GitHub, and an empty folder for the copy. `run` answers what the command prints as JSON.
function begin(settings = 'depth: 2\n') {
  const h = hub();
  https.fetch = h.fetch;
  const project = tmp();
  fs.writeFileSync(path.join(project, 'flow.yaml'), settings);
  Object.assign(process.env, { GH_TOKEN: 'x', FLOW_CACHE: tmp(), FLOW_PROJECT: project, FLOW_FIXTURE: '' });
  const file = (end) => path.join(process.env.FLOW_CACHE, end);
  const run = async ([name, ...args], repo = h.repo) => {
    const said = [];
    const log = console.log;
    console.log = (t) => said.push(t);
    try { await require(`../src/commands/${name}.js`).run([...args, '--repo', repo]); } finally { console.log = log; }
    return args.includes('--json') ? JSON.parse(said.join('\n')) : said.join('\n');
  };
  const cost = (name) => h.cost(() => run(COMMANDS[name])).then((c) => [c.counted, c.free]);
  return {
    h, run, cost, file,
    // The copy is from some minutes ago.
    later() { const f = file('mb-89__se.json'); const t = new Date(Date.now() - 300000); if (fs.existsSync(f)) fs.utimesSync(f, t, t); },
    async each(before) {
      const out = {};
      for (const name of Object.keys(COMMANDS)) { if (before) await before(name); out[name] = await cost(name); }
      return out;
    },
  };
}
const all = (a, lift = a) => ({ waiting: a, propose: a, 'propose --lift': lift, pull: a });
const source = require('../src/node/cards-source.js');
const write = (repo, n) => require('../src/node/github-write.js').client({ repo }).request('POST', `issues/${n}/comments`, { body: 'x' });
// An issue of another repository.
const far = (repo, n, labels, over = {}) => ({
  number: n, state: 'open', title: 'elsewhere', body: '', labels: labels.map((name) => ({ name })), comments: 0, author_association: 'OWNER', updated_at: '2026-12-20T10:00:00Z',
  repository_url: `https://api.github.com/repos/${repo}`, issue_dependencies_summary: { blocked_by: 0, total_blocked_by: 0, blocking: 1, total_blocking: 1 }, ...over,
});
const ready = (h) => [...h.issues.values()].filter((i) => i.state === 'open' && !i.labels.some((l) => /wait|sent|bless|build|design/.test(l.name)));

test('R3.g: with no copy, a command asks 107 answers, and not one for each of the 153 blocked cards', async () => {
  const out = {};
  for (const name of Object.keys(COMMANDS)) out[name] = await begin().cost(name);
  assert.deepStrictEqual(out, { ...all([107, 0], [151, 0]), waiting: [108, 0] }, '[counted, free]; waiting asks for the workflows too');
});

test('R3.g, R3.e: the links decide what a card waits for, never its text: two cards whose texts name the blocker of the other', async () => {
  const w = begin();
  const first = await source.cardsFor({ repo: w.h.repo });
  const [a, b, c, d] = ready(w.h).map((i) => i.number).filter((n) => { const x = first.plan.card(n); return x && !x.blockedBy.length && !x.blocking.length; }).slice(0, 4);
  const text = (n, v) => w.h.edit(n, { body: `---\nid: X${n}\nblocked_by: ["#${v}"]\n---\n` });
  const blockers = async () => { const src = await source.cardsFor({ repo: w.h.repo, now: true }); return [c, d].map((n) => src.plan.card(n).blockedBy.map((r) => Number(r.split('#')[1]))); };
  assert.deepStrictEqual(await blockers(), [[], []]);
  w.h.link(c, a);
  w.h.link(d, b);
  text(c, b);
  text(d, a);
  assert.deepStrictEqual(await blockers(), [[a], [b]], 'every count agrees with the texts, and the texts are wrong');
});

test('R3.g, R5.o: the look for the person asks for no comment of an output whose repository has other work already', async () => {
  const w = begin('depth: 2\nmerge: "on"\nvisible: "README.md"\n');
  const free = (await source.cardsFor({ repo: w.h.repo })).cards.filter((c) => c.state === 'ready' && !c.blockedBy.length).slice(0, 8).map((c) => c.number);
  for (const n of free) { w.h.label(n, 'none', 'se:wait-output'); w.h.edit(n, { comments: 1 }); }
  w.h.counted = [];
  const { work } = await w.run([...COMMANDS.waiting, '--now']);
  assert.ok(work['mb-89/SE'] >= 1);
  assert.deepStrictEqual(w.h.counted.filter((p) => free.some((n) => p.endsWith(`/${n}/comments`))), []);
});

test('R3.a, R5.o: waiting sets an output apart that the merge has yet to look at, and says what came to a card since its hand-in', async () => {
  const w = begin('depth: 2\nmerge: "on"\nvisible: "README.md"\n');
  const bless = require('../src/template/bless.js');
  const by = (n, login, body) => ({ id: n, body, author_association: 'OWNER', user: { login }, created_at: `2026-12-2${n}T10:00:00Z` });
  const put = (n, list) => { w.h.edit(n, { comments: list.length }); w.h.comments.set(n, list); };
  const { cards } = await source.cardsFor({ repo: w.h.repo });
  const said1 = (c) => [by(1, 'person', bless.record({ tab: 'input', act: 'bless', body: c.body }))];
  const out = cards.find((c) => c.state === 'wait-output' && require('../src/merge.js').moves({ ...c, comments: said1(c) }, { merge: 'on', visible: 'README.md' }));
  const design = cards.find((c) => c.state === 'wait-input').number;
  put(out.number, said1(out));
  put(design, [by(1, 'person', 'An old word.'), by(2, 'person', 'Handed in (wait-input).\n\n<!-- flow:tool -->'), by(3, 'person', 'A find for this card, by the agent:\n\nThe sensor needs 24 V.'), by(4, 'person', 'Which sensor?')]);
  const seen = await w.run(['waiting', '--all', '--now']);
  assert.match(seen, new RegExp(`^The merge looks at these first, and they go in without you where nothing that you see has changed: [^\\n]*\\(#${out.number}\\)\\.$`, 'm'));
  assert.doesNotMatch(seen, new RegExp(`\\d\\. [^\\n]*\\(#${out.number}\\)`), 'and it stands in no order');
  assert.match(seen, new RegExp(`\\d\\. [^\\n]*\\(#${design}\\)[^\\n]*\\n     New since its hand-in: a find: The sensor needs 24 V\\.\\n     New since its hand-in: Which sensor\\?`));
  assert.doesNotMatch(seen, /An old word/);
  const said = await w.run([...COMMANDS.waiting, '--now']);
  assert.deepStrictEqual(said.merge_first.map((x) => x.ref), [out.ref]);
  assert.ok(said.first.some((x) => x.says), 'the first ones say what they do');
  assert.deepStrictEqual(said.order.find((x) => x.card.number === design).news, ['a find: The sensor needs 24 V.', 'Which sensor?']);

  const again = await w.h.cost(() => w.run([...COMMANDS.waiting, '--now']));
  assert.ok(again.counted < 5, `the comments that have not changed are asked for free: ${w.h.counted}`);
});

test('R3.a, R5.o: waiting says that a session let the design start without the person, and leaves that output to them', async () => {
  const w = begin('depth: 2\nmerge: "on"\nvisible: "README.md"\n');
  const bless = require('../src/template/bless.js');
  const merge = require('../src/merge.js');
  const said = (c, more) => [{ id: 1, body: bless.record({ tab: 'input', act: 'bless', body: c.body, ...more }), author_association: 'OWNER', user: { login: 'person' }, created_at: '2026-12-21T10:00:00Z' }];
  const { cards } = await source.cardsFor({ repo: w.h.repo });
  const out = cards.find((c) => c.state === 'wait-output' && merge.moves({ ...c, comments: said(c) }, { merge: 'on', visible: 'README.md' }));
  w.h.edit(out.number, { comments: 1 });
  w.h.comments.set(out.number, said(out, { by: 'session', text: 'They said "start what you can without me".' }));
  const got = await w.run([...COMMANDS.waiting, '--now']);
  assert.strictEqual(got.merge_first, undefined);
  assert.strictEqual(got.order.find((x) => x.card.number === out.number).also[0], `${merge.UNREAD}.`);
});

test('R3.g: within a minute no command asks GitHub at all; later one asks only the lists, and no answer counts', async () => {
  const w = begin();
  await w.each();
  assert.deepStrictEqual(await w.each(), all([0, 0]));
  assert.deepStrictEqual(await w.each(() => w.later()), all([0, 7]));
});

test('R3.g: with a copy, a change costs the page of the list it is on and the cards it touches', async () => {
  const cases = {
    'a card moves': [[1, 6], ({ h }) => h.label(ready(h)[40].number, 'none', 'se:wait-input')],
    'ten cards move': [[2, 8], ({ h }) => ready(h).slice(0, 100).filter((_, k) => k % 10 === 0).forEach((i) => h.label(i.number, 'none', 'se:wait-input'))],
    'a card closes': [[3, 5], ({ h }) => h.edit(ready(h)[60].number, { state: 'closed' })],
    'a new link': [[3, 5], ({ h }) => h.link(ready(h)[3].number, ready(h)[70].number)],
  };
  for (const [what, [want, change]] of Object.entries(cases)) {
    const w = begin();
    await w.each();
    w.later();
    change(w);
    assert.deepStrictEqual(await w.cost('propose'), want, what);
    assert.deepStrictEqual((await w.each())['propose --lift'], [0, 0], what);
  }
});

test('R3.g: the answer is the same from no copy, from a copy, and with no question to GitHub', async () => {
  const w = begin();
  const bare = ({ read, age, ...a }) => a;
  for (const c of Object.values(COMMANDS)) {
    const now = bare(await w.run(c));
    assert.deepStrictEqual(bare(await w.run(c)), now);
    w.later();
    assert.deepStrictEqual(bare(await w.run(c)), now);
    fs.rmSync(w.file('mb-89__se.json'));
    assert.deepStrictEqual(bare(await w.run(c)), now);
  }
});

test('R3.g: an exchange of blockers after a first read is seen', async () => {
  const w = begin();
  const { cards } = await require('../src/node/cards-source.js').cardsFor({ repo: w.h.repo });
  const [a, b, c] = cards.filter((x) => !x.blockedBy.length && x.kind === 'card').slice(-3).map((x) => x.number);
  w.h.link(a, b);
  const blockers = async () => { w.later(); return (await require('../src/node/cards-source.js').cardsFor({ repo: w.h.repo })).plan.card(a).blockedBy; };
  assert.deepStrictEqual(await blockers(), [`mb-89/se#${b}`]);
  w.h.unlink(a, b);
  w.h.link(a, c);
  assert.deepStrictEqual(await blockers(), [`mb-89/se#${c}`]);
});

test('R3.g: an answer from the copy says how old it is', async () => {
  const w = begin();
  await w.run(COMMANDS.pull);
  assert.match(await w.run(['pull', '--as', 'agent']), /From the saved copy: GitHub was asked \d+ s ago\./);
  assert.strictEqual((await w.run(COMMANDS.waiting)).read.requests, 0);
  w.later();
  assert.doesNotMatch(await w.run(['pull', '--as', 'agent']), /From the saved copy/);
});

test('R3.g: a card that the copy holds from an earlier read, and that has left the plan, is asked', async () => {
  const w = begin();
  const n = ready(w.h)[60].number;
  await w.run(['help', String(n), '--json']); // reads the card alone
  await w.run(COMMANDS.waiting);
  w.h.edit(n, { state: 'closed' });
  w.later();
  await w.run(COMMANDS.waiting);
  const got = await w.h.cost(() => w.run(['help', String(n), '--json']));
  assert.ok(got.counted > 0, 'the closed card is read from GitHub');
});

test('R3.g: the runner reads the cards of now, and a claim reads its card, however new the copy is', async () => {
  const w = begin();
  await w.run(COMMANDS.pull);
  const { make } = require('../src/node/runner/deps.js');
  const got = await w.h.cost(() => make().read(w.h.repo));
  // The one issue that this token cannot read is asked again; nothing else counts.
  assert.deepStrictEqual([w.h.counted, got.free], [['repos/mb-89/se-sandbox/issues/34'], 7]);
  const card = ready(w.h)[5].number;
  await w.run(COMMANDS.pull);
  w.h.label(card, 'none', 'se:wait-input');
  await assert.rejects(w.run(['claim', String(card), '--as', 'agent']), /wait-input/);
  assert.ok(w.h.counted.includes(String(card)), 'the claim asked GitHub');
});

test('R3.a: pull with a number names the way to that issue, and a claim names where its text stands', async () => {
  const w = begin();
  await assert.rejects(w.run(['pull', '15', '--as', 'agent']), /takes no number: 15; .*remedy: node flow\.html pull --as agent --card 15$/);
  const card = ready(w.h)[5].number;
  assert.match(await w.run(['claim', String(card), '--as', 'agent']), new RegExp(`the chapters to deliver: node flow\\.html pull --as agent --card ${card}`));
});

test('R3.g: after a write from this machine the next command asks GitHub', async () => {
  const w = begin();
  await w.run(COMMANDS.pull);
  await write(w.h.repo, ready(w.h)[0].number);
  assert.deepStrictEqual(await w.cost('pull'), [0, 7]);
  // The merge of a pull request closes its card; it goes through the runner's own calls.
  const gh = require('../src/node/runner/rest.js').door(w.h.repo, 'x');
  // A process that ends in the middle of a write has said so before.
  let said = 0;
  const before = cache.open(w.h.repo).written;
  w.h.meanwhile = async () => { said = cache.open(w.h.repo).written; w.h.meanwhile = null; await new Promise((r) => setTimeout(r, 5)); };
  await gh.api('PUT', `repos/${w.h.repo}/issues/${ready(w.h)[0].number}`, {});
  assert.ok(said > before && cache.open(w.h.repo).written > said, 'before the write, and after it');
  assert.deepStrictEqual(await w.cost('pull'), [0, 7]);
});

// Whether `waiting` names a card: in order, or apart, for a card that a test only relabels has a broken form (R3.h).
const names = (a, ref) => [...a.order.map((x) => x.card.ref), ...a.broken.map((x) => x.card)].some((r) => r.endsWith(ref));

test('R3.g: a write of this machine during a read of another command leaves the copy of that read old', async () => {
  for (const start of ['no copy', 'an old copy', 'a new copy']) {
    const w = begin();
    if (start === 'no copy') fs.rmdirSync(process.env.FLOW_CACHE);
    else await w.run(COMMANDS.waiting);
    if (start === 'an old copy') w.later();
    const n = ready(w.h)[5].number;
    const change = async () => { await write(w.h.repo, n); w.h.label(n, 'none', 'se:wait-input'); };
    if (start === 'a new copy') {
      // It asks nothing, but it saves once more when its comments are read.
      const src = await source.cardsFor({ repo: w.h.repo });
      await change();
      src.save();
    } else {
      let last = '';
      w.h.meanwhile = async (p) => { if (/dependencies/.test(p) && !last) { last = p; await change(); } };
      await w.run(COMMANDS.waiting);
      assert.ok(last, 'the write came after the lists');
      w.h.meanwhile = null;
    }
    assert.ok(names(await w.run(COMMANDS.waiting), `#${n}`), start);
  }
});

test('R3.g: a repository has one copy, whatever the case of its name, and a write under one name counts for the other', async () => {
  const w = begin();
  await w.run(COMMANDS.waiting, 'mb-89/SE');
  const again = async (repo) => { const c = await w.h.cost(() => w.run(COMMANDS.waiting, repo)); return [c.counted, c.free]; };
  assert.deepStrictEqual(await again('mb-89/se'), [0, 0]);
  await write('mb-89/se', ready(w.h)[0].number);
  assert.deepStrictEqual(await again('MB-89/SE'), [0, 7]);
  assert.deepStrictEqual(fs.readdirSync(process.env.FLOW_CACHE).filter((f) => f !== 'calls').sort(), ['last-write', 'mb-89__se.json', 'mb-89__se.red.json', 'mb-89__se.waiting.json']);
  const { storeOf } = require('../src/node/round.js');
  storeOf('mb-89/SE').set({ told: ['x'] });
  assert.deepStrictEqual(storeOf('mb-89/se').get(), { told: ['x'] });
});

test('R3.g: a write to another repository counts for each plan that holds a card of it', async () => {
  const w = begin();
  const n = ready(w.h)[3].number;
  w.h.link(n, 7, 'o/far');
  w.h.elsewhere.set('o/far#7', far('o/far', 7, ['se:package', 'se:wait-input']));
  const waits = async () => names(await w.run(COMMANDS.waiting), 'o/far#7');
  assert.strictEqual(await waits(), true);
  w.h.elsewhere.set('o/far#7', far('o/far', 7, ['se:package', 'se:input-blessed'], { updated_at: '2026-12-21T10:00:00Z' }));
  assert.strictEqual(await waits(), true, 'the copy answers');
  await write('o/far', 7);
  assert.strictEqual(await waits(), false);
});

test('R3.g: an older read that ends last replaces neither the copy nor the list of the cards that wait', () => {
  const at = { FLOW_CACHE: tmp() };
  const now = Date.now();
  const [older, newer] = [cache.open('o/r', at), cache.open('o/r', at)];
  newer.set('a', 'e', 'new');
  newer.save(now - 1000);
  older.set('a', 'e', 'old');
  older.save(now - 2000);
  const got = cache.open('o/r', at);
  assert.deepStrictEqual([got.at, got.get('a').data], [now - 1000, 'new']);
  cache.waiting('o/r', now - 1000, [], at);
  cache.waiting('o/r', now - 2000, [{ card: 'o/r#1', state: 'wait-input' }], at);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(at.FLOW_CACHE, 'o__r.waiting.json'), 'utf8')).waiting, []);
});

test('R3.g: what this token cannot read is kept for this token alone, not for a read of now, and only where GitHub refused it', async () => {
  const w = begin();
  const unread = async (now) => { w.later(); return (await source.cardsFor({ repo: w.h.repo, now })).unread; };
  const [there, name] = [['mb-89/se-sandbox#34'], /could not read mb-89\/se-sandbox#34/];
  assert.deepStrictEqual(await unread(), there);
  const readable = () => w.h.elsewhere.set(there[0], far('mb-89/se-sandbox', 34, []));
  readable();
  assert.deepStrictEqual(await unread(), there, 'the same token asks once an hour');
  process.env.GH_TOKEN = 'one that reads it';
  assert.deepStrictEqual(await unread(), []);
  w.h.elsewhere.clear();
  assert.deepStrictEqual(await unread(), there);
  readable();
  assert.deepStrictEqual(await unread(true), [], 'the runner and the round ask now');
  // An answer that is cut off is no refusal: the same minute gives the same answer, and the next read asks again.
  const whole = https.fetch;
  https.fetch = async (url, init) => { const r = await whole(url, init); return /se-sandbox/.test(url) ? { ...r, status: 200, ok: true, text: async () => '{"numb' } : r; };
  assert.deepStrictEqual(await unread(), there);
  https.fetch = whole;
  assert.match(await w.run(['waiting']), name);
  assert.deepStrictEqual(await unread(), []);
});

test('R3.g: a copy answers only the token that read it; another one asks the lists, and no unchanged answer counts', async () => {
  const w = begin();
  await w.run(COMMANDS.waiting);
  process.env.GH_TOKEN = 'reads-nothing';
  w.h.refused = 'reads-nothing';
  for (const c of Object.values(COMMANDS)) await assert.rejects(w.run(c), /answers 404/);
  Object.assign(process.env, { GH_TOKEN: '', GITHUB_TOKEN: '', PATH: '' });
  await assert.rejects(w.run(COMMANDS.waiting), /no GitHub token/);
  process.env.GH_TOKEN = 'reads-too';
  // The issue that the first token could not read is asked: this one may read it.
  assert.deepStrictEqual(await w.cost('waiting'), [1, 7]);
  assert.deepStrictEqual(await w.cost('waiting'), [0, 0]);
  const file = w.file('mb-89__se.json');
  assert.ok(!fs.readFileSync(file, 'utf8').includes('reads-too'), 'the copy holds no token');
  if (process.platform !== 'win32') assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
});

test('R3.g: a list without a blocker that the token was not told of is not kept for another token', async () => {
  const w = begin();
  const n = (await source.cardsFor({ repo: w.h.repo })).cards.find((x) => x.kind === 'card' && !x.blockedBy.length).number;
  w.h.link(n, 7, 'o/far');
  w.h.elsewhere.set('o/far#7', far('o/far', 7, ['se:package']));
  // The count of the card names the blocker, and the list for the first token does not.
  const whole = https.fetch;
  const list = new RegExp(`issues/${n}/dependencies/blocked_by`);
  https.fetch = async (url, init) => { const r = await whole(url, init); return list.test(url) && init.headers.Authorization === 'Bearer x' ? { ...r, status: 200, ok: true, headers: { get: () => '"short"' }, text: async () => '[]' } : r; };
  const blockers = async () => { w.later(); return (await source.cardsFor({ repo: w.h.repo })).plan.card(n).blockedBy; };
  assert.deepStrictEqual(await blockers(), []);
  process.env.GH_TOKEN = 'sees-all';
  assert.deepStrictEqual(await blockers(), ['o/far#7']);
});

test('R3.g: a file that another user put in the folder is no copy', { skip: !process.getuid }, async (t) => {
  const w = begin();
  await w.run(COMMANDS.waiting);
  assert.strictEqual((await source.cardsFor({ repo: w.h.repo })).copied, true);
  t.mock.method(process, 'getuid', () => 54321);
  assert.deepStrictEqual(cache.open(w.h.repo).at, 0);
  assert.strictEqual((await source.cardsFor({ repo: w.h.repo })).copied, false);
});

test('R3.g: a last-write of another user stops no mark: a new file takes its place, or the copies go', async (t) => {
  const real = { utimesSync: fs.utimesSync, writeFileSync: fs.writeFileSync, renameSync: fs.renameSync };
  for (const locked of [['utimesSync', 'writeFileSync'], ['utimesSync', 'writeFileSync', 'renameSync']]) {
    const w = begin();
    await w.run(COMMANDS.waiting);
    fs.writeFileSync(w.file('last-write'), '');
    fs.writeFileSync(w.file('calls'), '');
    fs.utimesSync(w.file('last-write'), new Date(0), new Date(0));
    assert.strictEqual((await source.cardsFor({ repo: w.h.repo })).copied, true, 'the copy is fresh');
    // As the kernel answers for a file that is not ours, and for a folder that is not.
    for (const f of locked) t.mock.method(fs, f, (...a) => { if (a.some((x) => String(x) === w.file('last-write'))) throw new Error('EPERM'); return real[f](...a); });
    await write(w.h.repo, ready(w.h)[0].number);
    t.mock.restoreAll();
    assert.strictEqual((await source.cardsFor({ repo: w.h.repo })).copied, false, locked.join());
    assert.ok(fs.existsSync(w.file('calls')), 'the count of the hour is no copy');
  }
});

test('R3.g: the copy that an older version left under the name in GitHub\'s case goes, and the folder is of this user alone', async () => {
  const w = begin();
  fs.rmSync(process.env.FLOW_CACHE, { recursive: true });
  const mode = () => (process.platform === 'win32' ? 0o700 : fs.statSync(process.env.FLOW_CACHE).mode & 0o777);
  await w.run(COMMANDS.waiting);
  assert.strictEqual(mode(), 0o700);
  fs.rmSync(process.env.FLOW_CACHE, { recursive: true });
  const calls = require('../src/node/calls.js');
  calls.count({}, null);
  calls.lastHour();
  assert.strictEqual(mode(), 0o700, 'also where the count of the hour is the first file');
  await w.run(COMMANDS.waiting);
  fs.writeFileSync(w.file('mb-89__SE.json'), '{}');
  fs.writeFileSync(w.file('mb-89__Other.json'), '{}');
  await w.run(COMMANDS.waiting);
  assert.deepStrictEqual(fs.readdirSync(process.env.FLOW_CACHE).filter((f) => /^mb-89__[^.]*\.json$/.test(f)).sort(), ['mb-89__Other.json', 'mb-89__se.json']);
});

test('R3.g: a cache that fails makes no write and no read fail', async (t) => {
  const w = begin();
  const n = ready(w.h)[0].number;
  const file = tmp() + '/a-file';
  fs.writeFileSync(file, '');
  const ok = async (what) => {
    assert.ok(await write(w.h.repo, n), what);
    assert.strictEqual((await source.cardsFor({ repo: w.h.repo })).copied, false, what);
  };
  process.env.FLOW_CACHE = file;
  await ok('the folder is a file');
  process.env.FLOW_CACHE = tmp();
  for (const text of ['null', '{"a', '[]']) { fs.writeFileSync(w.file('mb-89__se.json'), text); await ok(text); }
  // A user id with no name has no home folder.
  const home = t.mock.method(os, 'homedir', () => { throw new Error('uv_os_homedir returned ENOENT'); });
  delete process.env.FLOW_CACHE;
  delete process.env.XDG_CACHE_HOME;
  await ok('no home');
  assert.ok(home.mock.callCount() > 0);
  assert.deepStrictEqual(require('../src/node/round.js').storeOf('o/none').get(), {});
});

test('R3.g: why and moves say the same from the copy as from GitHub, for each role', async () => {
  const w = begin('depth: 9\nreview_ceiling: 999\n');
  const { stopped, card } = require('../src/definition.js').github;
  const [a, b, c] = ready(w.h).filter((i) => i.labels.some((l) => l.name === card)).slice(-3).map((i) => i.number);
  // A run stopped on one; one waits on a card of another repository; one waits for the person, with nothing unread before it.
  w.h.comments.set(a, [{ id: 1, body: `${stopped[0]}: budget`, author_association: 'OWNER', user: { login: 'person' }, created_at: new Date().toISOString() }]);
  w.h.edit(a, { comments: 1 });
  w.h.link(b, 7, 'o/far');
  w.h.elsewhere.set('o/far#7', far('o/far', 7, [card, 'se:wait-input']));
  w.h.label(c, 'none', 'se:wait-input');
  const copies = process.env.FLOW_CACHE;
  await w.run(COMMANDS.waiting);
  for (const name of ['help', 'moves']) {
    for (const as of ['agent', 'runner', 'person']) {
      for (const x of [a, b, c, 'o/far#7']) {
        const ask = [name, String(x), '--as', as, '--json'];
        process.env.FLOW_CACHE = 'off';
        const real = await w.run(ask);
        process.env.FLOW_CACHE = copies;
        fs.utimesSync(w.file('mb-89__se.json'), new Date(), new Date());
        const { age, ...got } = await w.run(ask);
        assert.strictEqual(typeof age, 'number', 'it is the answer of the copy');
        assert.deepStrictEqual(got, real, ask.join(' '));
        if (x === a && as === 'runner' && name === 'help') assert.strictEqual(got.held.id, 'box_may_take');
      }
    }
  }
});

test('R3.g: each JSON answer from the copy says its age, as the contract has it, and an answer of GitHub does not', async () => {
  const w = begin();
  const n = String(ready(w.h)[0].number);
  const asks = { '#Propose': ['propose', '--json'], '#Help': ['help', n, '--json'], '#Moves': ['moves', n, '--json'], '#Pull': ['pull', '--as', 'agent', '--json'], '#Pull ': ['waiting', '--json'] };
  const ages = (r) => [r.age, r.read && r.read.age].filter((x) => x !== undefined);
  assert.deepStrictEqual(ages(await w.run(asks['#Propose'])), []);
  const { cueBinary, vet } = require('../contract/run.js');
  const cue = cueBinary({ ...env });
  const schema = path.join(__dirname, '..', 'contract', 'flow.cue');
  const parts = fs.readFileSync(schema, 'utf8').split(/\n(?=#)/);
  for (const [def, ask] of Object.entries(asks)) {
    const got = await w.run(ask);
    assert.ok(ages(got).length === 1 && Number.isInteger(ages(got)[0]), ask[0]);
    assert.match(parts.find((p) => p.startsWith(`${def.trim()}: {`)), /\bage\??: /, def);
    if (cue) assert.deepStrictEqual(vet(cue, schema, def.trim(), got), [], ask[0]);
  }
});

test('R3.g: a read of now sees an exchange of blockers between two cards once they change', async () => {
  const w = begin();
  const read = async () => { w.later(); const { plan } = await source.cardsFor({ repo: w.h.repo, now: true }); return (n) => plan.card(n).blockedBy.map((b) => Number(b.split('#')[1])); };
  const all = (await source.cardsFor({ repo: w.h.repo })).cards;
  const free = all.filter((c) => c.kind === 'card' && c.repo === 'mb-89/se' && !c.blockedBy.length && !all.some((d) => d.blockedBy.includes(c.ref))).slice(-6).map((c) => c.number);
  const [a, e, b, d, g, c] = free;
  for (const [x, y] of [[a, b], [e, b], [d, c], [g, c]]) w.h.link(x, y);
  const before = await read();
  assert.deepStrictEqual([before(a), before(d)], [[b], [c]]);
  w.h.unlink(a, b); w.h.link(a, c); w.h.unlink(d, c); w.h.link(d, b);
  for (const n of [a, d]) w.h.edit(n, { title: 'changed' });
  const after = await read();
  assert.deepStrictEqual([after(a), after(d)], [[c], [b]]);
});

test('R3.g: each read of all cards writes the cards that wait for the person beside the copy, for programs that ask nobody', async () => {
  const w = begin();
  const t0 = Date.now();
  await w.run(COMMANDS.propose);
  const file = w.file('mb-89__se.waiting.json');
  const got = JSON.parse(fs.readFileSync(file, 'utf8'));
  const { waiting, order } = await w.run(COMMANDS.waiting);
  assert.deepStrictEqual([got.repo, got.waiting.length, order.length], ['mb-89/se', waiting, waiting]);
  assert.deepStrictEqual(got.waiting.map((x) => `${x.card} ${x.state}`).sort(), order.map((x) => `${x.card.ref} ${x.card.state}`).sort());
  assert.ok(Date.parse(got.read) >= t0 && Date.parse(got.read) <= Date.now());
  // An answer of the copy is no read: the time stays.
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), got);
  // Without a copy there is no file.
  process.env.FLOW_CACHE = 'off';
  await w.run(COMMANDS.propose);
  assert.strictEqual(cache.folder(), null);
});

test('R3.g: the copy keeps what each command used today or yesterday, and drops the rest', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2030, 0, 1, 12) });
  const at = { FLOW_CACHE: tmp() };
  const use = (...paths) => { const c = cache.open('o/r', at); for (const p of paths) if (!c.get(p)) c.set(p, 'e', p); c.save(Date.now()); return Object.keys(JSON.parse(fs.readFileSync(c.file, 'utf8'))).sort(); };
  assert.deepStrictEqual(use('a', 'b'), ['a', 'b']);
  assert.deepStrictEqual(use('a'), ['a', 'b']);
  t.mock.timers.setTime(Date.UTC(2030, 0, 2, 12));
  assert.deepStrictEqual(use('a'), ['a', 'b']);
  t.mock.timers.setTime(Date.UTC(2030, 0, 3, 12));
  assert.deepStrictEqual(use('a'), ['a']);
});

test('R3.g: once 4,000 questions of the hour are used, a session reads the copy and says so; what acts, and a person, still ask', async () => {
  const w = begin();
  process.env.CLAUDE_CODE_REMOTE_SESSION_ID = 'cse_a';
  delete process.env.GITHUB_ACTIONS;
  const hour = (used, minutes = 20) => Object.assign(w.h, { used, reset: Math.round(Date.now() / 1000) + minutes * 60 });
  const asked = async (f) => { const c = await w.h.cost(f); return c.counted + c.free; };
  hour(3900);
  await w.run(COMMANDS.waiting);
  w.later();
  assert.ok(await asked(() => w.run(COMMANDS.waiting)) > 0, 'below the mark it asks what changed');
  hour(4100);
  w.later();
  await w.run(COMMANDS.waiting);
  w.later();
  let answer;
  assert.strictEqual(await asked(async () => { answer = await w.run(COMMANDS.waiting); }), 0);
  assert.match(answer.spared, /^4100 questions to GitHub are used in this hour, for the person's page and all sessions together: .*brought up to date after \d\d:\d\d UTC\.$/);
  assert.ok(answer.read.age >= 300, String(answer.read.age));
  assert.match(await w.run(['pull', '--as', 'agent']), /4100 questions to GitHub are used/);
  assert.ok(await asked(() => source.cardsFor({ repo: w.h.repo, now: true })) > 0, 'a round, a claim, a run');
  w.later();
  const mine = process.env.CLAUDE_CODE_REMOTE_SESSION_ID;
  for (const k of ['CLAUDE_CODE_REMOTE_SESSION_ID', 'CLAUDE_CODE_SESSION_ID']) delete process.env[k];
  assert.ok(await asked(() => w.run(COMMANDS.waiting)) > 0, 'the person\'s own terminal');
  process.env.CLAUDE_CODE_REMOTE_SESSION_ID = mine;
  await write(w.h.repo, ready(w.h)[0].number);
  assert.ok(await asked(() => w.run(COMMANDS.waiting)) > 0, 'what this machine wrote itself, it reads');
  // The hour is over: the count of the last one says nothing.
  fs.writeFileSync(w.file('calls'), JSON.stringify({ door: 'commands', minutes: [], rates: { core: { used: 4900, reset: Date.now() - 1000 } } }) + '\n');
  w.later();
  assert.ok(await asked(() => w.run(COMMANDS.waiting)) > 0);
});

test('R6.g: the red runs on main are asked every five minutes, whatever command wants them; until then no question goes out', async () => {
  const w = begin();
  await w.each();
  const asks = async () => { w.h.counted = []; w.h.free = 0; await require('../src/node/red-runs.js')(w.h.repo, () => 't'); return [w.h.counted.length, w.h.free]; };
  assert.deepStrictEqual(await asks(), [0, 0], 'waiting has asked');
  const old = new Date(Date.now() - 301000);
  fs.utimesSync(w.file('mb-89__se.red.json'), old, old);
  assert.deepStrictEqual([await asks(), await asks()], [[0, 1], [0, 0]]);
});

test('R6.g: red runs that cannot be read stop no look and no round: a refused right and a broken answer each give a line', async () => {
  const w = begin();
  const good = https.fetch;
  const red = require('../src/node/red-runs.js');
  const say = (status, body) => { https.fetch = async (u, i) => (/actions/.test(u) ? { status, ok: status < 300, headers: { get: () => null }, text: async () => JSON.stringify(body) } : good(u, i)); };
  say(403, { message: 'Resource not accessible by personal access token' });
  assert.deepStrictEqual((await w.run([...COMMANDS.waiting, '--now'])).red, ['The runs on main were not read. The token needs "Actions: Read-only".']);
  say(200, {});
  const { red: none, note } = await red(w.h.repo, () => 't');
  assert.strictEqual(none, null);
  assert.match(note, /^The runs on main were not read: /);
});

test('R3.a, R5.o: waiting names the blessed outputs that nobody has tested for the merge in one line, and counts them as work for an integrator', async () => {
  const run = async (settings) => {
    const w = begin(settings);
    const i = [...w.h.issues.values()].find((x) => x.state === 'open' && x.labels.some((l) => l.name === 'se:wait-output'));
    w.h.edit(i.number, { labels: i.labels.map((l) => ({ name: l.name === 'se:wait-output' ? 'se:output-blessed' : l.name })), issue_dependencies_summary: { blocked_by: 0, total_blocked_by: 0, blocking: 0, total_blocking: 0 } });
    const there = https.fetch;
    https.fetch = async (url, o) => (/\/git\/ref\/heads\/main$/.test(String(url)) ? new Response(JSON.stringify({ object: { sha: 'b'.repeat(40) } }), { status: 200 }) : there(url, o));
    return [i.number, await w.run(['waiting', '--now'])];
  };
  const [n, said] = await run('depth: 2\nmerge: "on"\nmerge_test: "npm run near"\n');
  assert.match(said, new RegExp(`^Blessed, and waiting for the test that the merge asks for: (?:#\\d+, )*#${n}\\. An integrator runs it`, 'm'));
  assert.doesNotMatch((await run('depth: 2\nmerge: "on"\n'))[1], /waiting for the test/);
  // One that is tested is work for the merge, no more for this.
  const card = require('../src/card.js'), plan = require('../src/plan.js'), { workOf } = require('../src/commands/pull.js'), { defaults, testMark } = { ...require('../src/settings.js'), ...require('../src/merge.js') };
  const { issue } = require('./fixtures/acts/github.js');
  const work = (comments, more) => {
    const all = [card.fromIssue(issue(1, ['se:output-blessed'], { updated_at: '2026-12-20T10:00:00Z' }), { repo: 'o/r', comments, blockedBy: [] })];
    const api = async (method, p) => (/git\/ref/.test(p) ? { object: { sha: 'b'.repeat(40) } } : { workflow_runs: [{ id: 1, status: 'completed', conclusion: 'success', created_at: new Date().toISOString() }] });
    const values = { ...defaults(), ...more };
    return workOf({ plan: plan.build(all), api }, values, values);
  };
  const green = { id: 9, user: { login: 'person' }, author_association: 'OWNER', body: testMark({ base: 'b'.repeat(40), tree: 't', command: 'x', green: true }) };
  assert.deepStrictEqual([Object.values(await work([], { merge_test: 'x' })), Object.values(await work([green], { merge_test: 'x' })), Object.values(await work([], {}))], [[1], [], []]);
});
