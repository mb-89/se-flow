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

const COMMANDS = { waiting: ['waiting', '--json', '--all'], propose: ['propose', '--json'], 'propose --lift': ['propose', '--json', '--lift'], pull: ['pull', '--as', 'agent', '--json'] };
const temp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), name));
const real = https.fetch;
const env = { ...process.env };
test.afterEach(() => { https.fetch = real; process.env = { ...env }; });

// A fake GitHub, and an empty folder for the copy. `run` answers what the command prints as JSON.
function begin() {
  const h = hub();
  https.fetch = h.fetch;
  const project = temp('flow-copy-project-');
  fs.writeFileSync(path.join(project, 'flow.yaml'), 'depth: 2\n');
  Object.assign(process.env, { GH_TOKEN: 'x', FLOW_CACHE: temp('flow-copy-'), FLOW_PROJECT: project, FLOW_FIXTURE: '' });
  const file = (end) => path.join(process.env.FLOW_CACHE, end);
  const run = async ([name, ...args]) => {
    const said = [];
    const log = console.log;
    console.log = (t) => said.push(t);
    try { await require(`../src/commands/${name}.js`).run([...args, '--repo', h.repo]); } finally { console.log = log; }
    return args.includes('--json') ? JSON.parse(said.join('\n')) : said.join('\n');
  };
  const cost = (name) => h.cost(() => run(COMMANDS[name])).then((c) => [c.counted, c.free]);
  return {
    h, run, cost, file,
    // The copy is from some minutes ago.
    later() { const f = file('mb-89__SE.json'); const t = new Date(Date.now() - 300000); fs.utimesSync(f, t, t); },
    async each(before) {
      const out = {};
      for (const name of Object.keys(COMMANDS)) { if (before) await before(name); out[name] = await cost(name); }
      return out;
    },
  };
}
const all = (a, lift = a) => ({ waiting: a, propose: a, 'propose --lift': lift, pull: a });
const ready = (h) => [...h.issues.values()].filter((i) => i.state === 'open' && !i.labels.some((l) => /wait|sent|bless|build|design/.test(l.name)));

test('R3.g: with no copy, a command asks 107 answers, and not one for each of the 153 blocked cards', async () => {
  const out = {};
  for (const name of Object.keys(COMMANDS)) out[name] = await begin().cost(name);
  assert.deepStrictEqual(out, all([107, 0], [151, 0]), '[counted, free]');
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
  const bare = ({ read, ...a }) => a;
  for (const c of Object.values(COMMANDS)) {
    const now = bare(await w.run(c));
    assert.deepStrictEqual(bare(await w.run(c)), now);
    w.later();
    assert.deepStrictEqual(bare(await w.run(c)), now);
    fs.rmSync(w.file('mb-89__SE.json'));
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
  await w.run(['why', String(n), '--json']); // reads the card alone
  await w.run(COMMANDS.waiting);
  w.h.edit(n, { state: 'closed' });
  w.later();
  await w.run(COMMANDS.waiting);
  const got = await w.h.cost(() => w.run(['why', String(n), '--json']));
  assert.ok(got.counted > 0, 'the closed card is read from GitHub');
});

test('R3.g: the runner reads the cards of now, and a claim reads its card, however new the copy is', async () => {
  const w = begin();
  await w.run(COMMANDS.pull);
  const { make } = require('../src/node/runner/deps.js');
  const got = await w.h.cost(() => make().read(w.h.repo));
  assert.deepStrictEqual([got.counted, got.free], [0, 7]);
  const card = ready(w.h)[5].number;
  await w.run(COMMANDS.pull);
  w.h.label(card, 'none', 'se:wait-input');
  await assert.rejects(w.run(['claim', String(card), '--as', 'agent']), /wait-input/);
  assert.ok(w.h.counted.includes(String(card)), 'the claim asked GitHub');
});

test('R3.g: after a write from this machine the next command asks GitHub', async () => {
  const w = begin();
  await w.run(COMMANDS.pull);
  const { request } = require('../src/node/github-write.js').client({ repo: w.h.repo });
  await request('POST', `issues/${ready(w.h)[0].number}/comments`, { body: 'x' });
  assert.deepStrictEqual(await w.cost('pull'), [0, 7]);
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
  const at = { FLOW_CACHE: temp('flow-copy-') };
  const use = (...paths) => { const c = cache.open('o/r', at); for (const p of paths) if (!c.get(p)) c.set(p, 'e', p); c.save(Date.now()); return Object.keys(JSON.parse(fs.readFileSync(c.file, 'utf8'))).sort(); };
  assert.deepStrictEqual(use('a', 'b'), ['a', 'b']);
  assert.deepStrictEqual(use('a'), ['a', 'b']);
  t.mock.timers.setTime(Date.UTC(2030, 0, 2, 12));
  assert.deepStrictEqual(use('a'), ['a', 'b']);
  t.mock.timers.setTime(Date.UTC(2030, 0, 3, 12));
  assert.deepStrictEqual(use('a'), ['a']);
});
