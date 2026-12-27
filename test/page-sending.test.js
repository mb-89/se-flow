// The answers of the person on their way (SPEC R5.l): src/page/sending.js with all its parts, a browser of the test for one or more tabs,
// and the fake GitHub of the page's tests.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { makeSending, KEPT } = require('../src/page/sending.js');
const { CHANGED } = require('../src/page/send.js');
const BLESS = require('../src/page/act-bless.js');
const SEND_BACK = require('../src/page/act-send-back.js');
const { PARK, UNPARK } = require('../src/page/act-park.js');
const sha256 = require('../src/sha256.js');
const { browser, github, ASKS } = require('./outbox-world.js');

const fixture = (f) => fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8');
const IN = ['se:package', 'se:wait-input'], BLESSED = 'se:package,se:input-blessed', OUTBOX = 'se-flow.outbox';
const issue = (number, more) => ({ number, title: 'Issue ' + number, labels: IN, body: 'Design ' + number + '.', ...more });

// A tab of the page: what cockpit.js does with the ports, as short as it gets. `moved`: the cards at their new place; `top`: the banner;
// `lost`: the box "changed somewhere else"; `words`: what a card keeps.
function tab(b, g, { within, lock = b.lock, gh = g.net.gh } = {}) {
  const t = { top: { kind: '', text: '' }, moved: new Map(), lost: [], words: new Map(), stop: 0, draws: 0, lists: 0, eyes: true };
  const say = (text, kind = '') => { t.top = { kind, text }; };
  t.box = makeSending({
    ...ASKS, acts: [BLESS, SEND_BACK, PARK, UNPARK], load: () => b.load(OUTBOX), store: (text) => b.store(OUTBOX, text), db: b.db, gh,
    lock: (o, f) => { if (!lock) throw new TypeError('no locks'); return lock(OUTBOX, o, f); },
    within: within || (async (ms, f) => f(new AbortController().signal)), now: Date.now, pausedUntil: () => t.stop, inSight: () => t.eyes,
    page: {
      hides: (k, id) => t.moved.get(k) === id, unmove: (k, id) => { if (t.moved.get(k) === id) t.moved.delete(k); },
      unmoveAll: (keep) => { const n = t.moved.size; for (const [k, id] of [...t.moved]) if (!keep(id)) t.moved.delete(k); return t.moved.size < n; },
      moved: (k) => t.moved.delete(k), move: (e) => t.moved.set(e.k, e.id), answered: () => {}, mayWrite: () => {}, save: () => {},
      failed: (e) => { if (ASKS.rateLimited(e)) t.stop = Date.now() + 60000; say('failed ' + e.status, 'error'); },
      lost: (r) => t.lost.push(r.title), sayAtTop: (title, note) => say(title + ': ' + note, 'error'), noted: () => ({}), words: (k, text) => t.words.set(k, text),
      said: () => t.top, say, draw: () => { t.draws += 1; }, drawSoon: () => { t.draws += 1; }, changed: () => { t.lists += 1; },
    },
  });
  for (const e of t.box.list()) t.moved.set(e.k, e.id); // as the page does at its start
  t.give = (n, act = 'bless', text = '') => {
    const i = g.fake.issues.get(n), tab_ = i.labels.includes('se:wait-output') ? 'output' : 'input';
    return t.box.add({ k: 'acme/proj#' + n, repo: 'acme/proj', number: n, act, text, lines: undefined, notes: undefined, built: [], tab: tab_, sha: sha256(i.body), given: i.updated_at }, i.title);
  };
  return t;
}
const kept = (b) => JSON.parse(b.load(OUTBOX) || '[]');
const records = (g, ...ns) => ns.map((n) => g.said(n).filter((c) => /se:answer/.test(c)).length).join();
const down = () => 'before', up = () => null;
// Cuts the calls of one issue.
const only = (n, what, how) => (m, p) => (p.includes('/issues/' + n) && (m + ' ' + p).includes(what) ? how : null);

test('R5.l: with no network the answers wait, and go out in their order after a restart, each once', async (t) => {
  const b = browser(), g = await github(t, issue(1), issue(2), issue(3)), one = tab(b, g);
  g.net.cut = down;
  one.give(1); one.give(2, 'send-back', 'Too long.'); one.give(3, 'later');
  await one.box.pump();
  assert.deepStrictEqual(kept(b).map((e) => [e.number, e.act, e.text]), [[1, 'bless', ''], [2, 'send-back', 'Too long.'], [3, 'later', '']]);
  assert.deepStrictEqual([one.moved.size, [...one.box.held()]], [3, ['acme/proj#1']], 'one try, not one for each');
  assert.deepStrictEqual([one.box.kept(true), one.box.kept(false)], ['Your 3 answers are kept, and go out by themselves.', '']);
  const two = tab(b, g);                      // the restart
  assert.strictEqual(two.moved.size, 3, 'their cards do not wait again');
  g.net.cut = up;
  await two.box.pump();
  assert.deepStrictEqual([kept(b), records(g, 1, 2, 3)], [[], '1,1,0']);
  assert.deepStrictEqual([1, 2, 3].map(g.labels), [BLESSED, 'se:package,se:sent-back', IN.concat('se:parked').join()]);
  assert.deepStrictEqual(g.net.calls.filter((c) => c.startsWith('POST')), ['POST issues/1/comments', 'POST issues/1/labels', 'POST issues/2/comments', 'POST issues/2/labels', 'POST issues/3/labels']);
  assert.match(g.said(2)[0], /Too long\./);
});

test('R5.l: one answer that waits says so in one sentence, and the promise gives what became of it', async (t) => {
  const b = browser(), g = await github(t, issue(1)), one = tab(b, g);
  g.net.cut = down;
  const p = one.give(1);
  await one.box.pump();
  assert.strictEqual(one.box.kept(true), KEPT);
  g.net.cut = up;
  await one.box.pump();
  assert.deepStrictEqual([await p, one.box.kept(true), one.box.isOut(b.data.get('answers')[0].id)], [{ ok: true }, '', true]);
});

for (const how of ['before', 'after']) test(`R5.l: the network goes after the record and before the label (${how}), and a restart: the labels follow, and no second record`, async (t) => {
  const b = browser(), g = await github(t, issue(1), issue(2)), one = tab(b, g);
  g.net.cut = only(1, how === 'after' ? 'POST /repos/acme/proj/issues/1/comments' : 'POST /repos/acme/proj/issues/1/labels', how);
  one.give(1); one.give(2);
  await one.box.pump();
  assert.deepStrictEqual([records(g, 1, 2), g.labels(1), kept(b).length], ['1,0', IN.join(), 2]);
  g.net.cut = up;
  await tab(b, g).box.pump();
  assert.deepStrictEqual([records(g, 1, 2), g.labels(1), g.labels(2), kept(b)], ['1,1', BLESSED, BLESSED, []]);
});

test('R5.l: two answers to one issue go out in their order: Park, then Bless; a refused Park leaves the Bless', async (t) => {
  const b = browser(), g = await github(t, issue(1)), one = tab(b, g);
  g.net.cut = down;
  one.give(1, 'later'); one.give(1, 'bless', 'Good.');
  await one.box.pump();
  assert.deepStrictEqual([one.box.find('acme/proj#1').act, kept(b).map((e) => e.act)], ['bless', ['later', 'bless']]);
  g.net.cut = up;
  await tab(b, g).box.pump();
  assert.deepStrictEqual([g.labels(1), records(g, 1), kept(b)], [BLESSED, '1', []], 'parked, blessed, and parked no more');
  const c = browser(), h = await github(t, issue(1)), two = tab(c, h);
  h.net.cut = (m, p) => (/labels$/.test(p) && !h.said().length ? { status: 422, message: 'no' } : null);
  const [park, bless] = [two.give(1, 'later'), two.give(1)];
  assert.deepStrictEqual([await park, await bless], [{ ok: false, note: 'Not written: no.' }, { ok: true }]);
  assert.deepStrictEqual([h.labels(1), two.moved.size], [BLESSED, 1], 'its card stays where the second answer put it');
});

test('R5.l: GitHub refuses one answer (403, 404, 422): it comes back with the reason, and the next one goes out', async (t) => {
  for (const status of [403, 404, 422]) {
    const b = browser(), g = await github(t, issue(1), issue(2)), one = tab(b, g);
    g.net.cut = only(1, 'POST', { status, message: 'no comment' });
    const [no, yes] = [one.give(1, 'bless', 'My words.'), one.give(2)];
    assert.deepStrictEqual(await no, { ok: false, note: 'Not written: no comment.' });
    assert.deepStrictEqual(await yes, { ok: true });
    assert.deepStrictEqual([kept(b), records(g, 1, 2), [...one.moved.keys()]], [[], '0,1', ['acme/proj#2']]);
    assert.strictEqual(one.words.size, 0, 'the place where it was typed gets the words back');
  }
});

test('R5.l: a refused token (401) and a wait (429 with Retry-After) hold all answers back, and none is lost', async (t) => {
  for (const cut of [{ status: 401 }, { status: 429, headers: { 'Retry-After': '9' } }]) {
    const b = browser(), g = await github(t, issue(1), issue(2)), one = tab(b, g);
    g.net.cut = () => cut;
    one.give(1); one.give(2);
    await one.box.pump();
    assert.deepStrictEqual([g.net.calls, kept(b).length], [['GET issues/1'], 2], 'one ask');
    await one.box.pump();
    assert.strictEqual(g.net.calls.length, cut.status === 429 ? 1 : 2, 'and none while GitHub asks to wait');
    g.net.cut = up; one.stop = 0;
    await one.box.pump();
    assert.deepStrictEqual([kept(b), records(g, 1, 2)], [[], '1,1']);
  }
});

test('R5.l: a fault of GitHub holds back no other answer; the top says it until the last such one is over', async (t) => {
  const b = browser(), g = await github(t, issue(1), issue(2), issue(3)), one = tab(b, g);
  g.net.cut = (m, p) => (/issues\/[12]/.test(p) ? { status: 502 } : null);
  one.give(1); one.give(2); one.give(3);
  await one.box.pump();
  assert.deepStrictEqual([kept(b).map((e) => [e.number, e.late]), records(g, 1, 2, 3)], [[[1, true], [2, true]], '0,0,1']);
  assert.deepStrictEqual(one.top, { kind: 'late', text: 'Issue 2: GitHub answered 502, so your answer is kept, and goes out by itself.' });
  assert.deepStrictEqual([...one.box.held()], ['acme/proj#1', 'acme/proj#2']);
  g.net.cut = only(2, '', { status: 502 });
  await one.box.pump();
  assert.strictEqual(one.top.kind, 'late', 'one is still on its way');
  g.net.cut = up;
  await one.box.pump();
  assert.deepStrictEqual([one.top.text, kept(b), records(g, 1, 2, 3)], ['', [], '1,1,1']);
});

test('R5.l: two tabs at once send each answer once, whoever gave it, and each hears of its own', async (t) => {
  const b = browser(), g = await github(t, ...[1, 2, 3, 4].map((n) => issue(n))), [one, two] = [tab(b, g), tab(b, g)];
  const all = [one.give(1), two.give(2), one.give(3), two.give(4)];
  await Promise.all([one.box.pump(), two.box.pump()]);
  await Promise.all([one.box.hear(), two.box.hear()]);
  assert.deepStrictEqual((await Promise.all(all)).map((r) => r.ok), [true, true, true, true]);
  assert.deepStrictEqual([records(g, 1, 2, 3, 4), kept(b), one.lost, two.lost], ['1,1,1,1', [], [], []]);
});

test('R5.l: an answer that another tab sends and GitHub refuses comes back where it was given, and that tab alone says why at the top', async (t) => {
  const b = browser(), g = await github(t, issue(1)), one = tab(b, g, { gh: async () => { throw Object.assign(new Error('network'), { status: -1 }); } });
  const p = one.give(1, 'send-back', 'Too long.');
  await one.box.pump();
  const two = tab(b, g);
  g.net.cut = only(1, 'POST', { status: 422, message: 'no comment' });
  await two.box.pump();
  assert.deepStrictEqual([two.top.text, two.words.get('acme/proj#1'), two.moved.size], ['Issue 1: Not written: no comment. Your words are kept in the comment of this issue on MVP.', 'Too long.', 0]);
  await one.box.hear();
  const r = await p;
  assert.deepStrictEqual([r.ok, r.other, r.note, one.moved.size, one.words.size], [false, true, 'Not written: no comment.', 0, 0]);
});

test('R5.l: an answer that another tab has sent, and that the storage holds all the same, is asked for nowhere, and nobody calls it unsent', async (t) => {
  const b = browser(), g = await github(t, issue(1)), one = tab(b, g);
  g.net.cut = down;
  const p = one.give(1);
  await one.box.pump();
  const was = b.load(OUTBOX);
  g.net.cut = up;
  await tab(b, g).box.pump();
  b.store(OUTBOX, was);                       // written at the same moment, from what a tab had read before
  const n = g.net.calls.length;
  await one.box.pump();
  assert.deepStrictEqual([(await p).ok, g.net.calls.length, one.lost, kept(b), records(g, 1)], [true, n, [], [], '1']);
});

test('R5.l: a tab that the phone has stopped holds the lock: the next one goes on after a while; so does a browser with no locks', async (t) => {
  const b = browser(), g = await github(t, issue(1), issue(2));
  b.lock(OUTBOX, { signal: new AbortController().signal }, () => new Promise(() => {}));
  const waits = [], soon = async (ms, f) => { waits.push(ms); const c = new AbortController(), x = setTimeout(() => c.abort(), 10); try { return await f(c.signal); } finally { clearTimeout(x); } };
  assert.deepStrictEqual(await tab(b, g, { within: soon }).give(1), { ok: true });
  assert.strictEqual(waits[0], 30000);
  assert.deepStrictEqual(await tab(browser(), g, { lock: null }).give(2), { ok: true });
  assert.strictEqual(records(g, 1, 2), '1,1');
});

test('R5.l: the text or the state of an issue changed since: nothing is written, and the answer is thrown away with its reason', async (t) => {
  const b = browser(), g = await github(t, issue(1), issue(2), issue(3)), one = tab(b, g);
  g.net.cut = down;
  const all = [one.give(1), one.give(2, 'send-back', 'Why?'), one.give(3)];
  await one.box.pump();
  g.fake.change(1, (i) => { i.body = 'Another design.'; });
  g.fake.change(2, (i) => { i.labels = ['se:package', 'se:build']; });
  g.net.cut = up;
  await one.box.pump();
  const [text, state, same] = await Promise.all(all);
  assert.deepStrictEqual([text.note, text.gone, state.gone, same.ok], [CHANGED, false, true, true]);
  assert.deepStrictEqual([one.lost, records(g, 1, 2, 3), kept(b), g.labels(2)], [['Issue 2'], '0,0,1', [], 'se:package,se:build']);
});

test('R5.l: a store that is full or blocked loses no answer: it goes out from memory, and one sentence says to leave the page open', async (t) => {
  for (const [what, no] of [['full', (b) => { b.room = 0; }], ['blocked', (b) => { b.blocked = true; }], ['blocked, and with no database', (b) => { b.blocked = b.noDb = true; }]]) {
    const b = browser(), g = await github(t, issue(1), issue(2)), one = tab(b, g);
    no(b);
    g.net.cut = down;
    one.give(1);
    assert.strictEqual(one.box.kept(false), 'This browser has no room to keep your answer: leave the page open until it is sent.', what);
    one.give(2);
    await one.box.pump();
    assert.strictEqual(one.box.kept(true), 'This browser has no room to keep your answers: leave the page open until they are sent.');
    g.net.cut = up;
    await one.box.pump();
    assert.deepStrictEqual([records(g, 1, 2), one.box.list(), one.box.kept(true)], ['1,1', [], ''], what);
  }
});

test('R5.l: a store that gets full keeps what it holds: that one goes out after a restart, and the new one from memory', async (t) => {
  const b = browser(), g = await github(t, issue(1), issue(2)), one = tab(b, g);
  g.net.cut = down;
  one.give(1);
  await one.box.pump();
  b.room = 0;
  one.give(2);
  assert.deepStrictEqual(kept(b).map((e) => e.number), [1]);
  assert.match(one.box.kept(false), /no room to keep your answer:/);
  g.net.cut = up;
  await tab(b, g).box.pump();                 // another tab sends the one that is kept
  await one.box.pump();
  assert.deepStrictEqual([records(g, 1, 2), kept(b)], ['1,1', []]);
});

// ---------- the way there and the way back ----------
// What a real page of an earlier build (main 907e6a3, and c0b7a1c just the same) kept in the browser at a cut, and what it then wrote.
// Made with prelim/tests-57/old-and-new.cjs. This page keeps the same bytes, so an earlier page can send them; and it sends theirs the same.
const WHOLE = fixture('work-item.md'), CALM = WHOLE.replace('| no | ! | OP1 is open. |', '| no | | OP1 is open. |');
const plain = (text) => text.replace(/\|\d{13}\|[a-z0-9]{1,5}/g, '|TIME|RANDOM').replace(/"at":\d{13}/g, '"at":TIME');
const old = JSON.parse(fixture('outbox-kept.json'));
const setUp = (t, x) => github(t, { number: 1, title: 'ER1.4 Error IDs', labels: x.labels, body: x.body === 'whole' ? WHOLE : CALM },
  { number: 9, title: 'ER1.9 Later', labels: IN, body: CALM.slice(0, CALM.indexOf('\n## Implementation')).replace(/ER1\.4/g, 'ER1.9'), blockedBy: [1] });
for (const kind of new Set(old.map((x) => x.kind))) test('R5.l: the answers of an earlier page and of this one are the same to both: ' + kind, async (t) => {
  for (const x of old.filter((y) => y.kind === kind)) {
    const g = await setUp(t, x), b = browser(), one = tab(b, g), [method, at, how] = x.at, name = kind + ': ' + x.cut;
    const cut = (m, p) => (m === method && (p.endsWith(at) || (at.endsWith('/') && p.includes(at))) ? (how === 502 ? { status: 502 } : how) : null);
    g.net.cut = cut;
    for (const e of JSON.parse(x.store)) { const { id, at: when, title, had, seen, words, sent, held, late, ...given } = e; one.box.add(given, title); }
    await one.box.pump();
    assert.strictEqual(plain(b.load(OUTBOX)), plain(x.store), name + ': the same bytes');
    assert.deepStrictEqual([g.said().length, g.labels()], [x.half.comments, x.half.labels], name);
    b.kept.set(OUTBOX, x.store);
    g.net.cut = up;
    await tab(b, g).box.pump();
    assert.deepStrictEqual({ labels: g.labels(), comments: g.said() }, x.end, name);
    assert.deepStrictEqual(g.fake.log.filter((r) => r.method !== 'GET').map((r) => r.method + ' ' + r.path.replace('/repos/acme/proj/', '')), x.writes, name + ': the same writes in the same order');
    assert.strictEqual(b.load(OUTBOX), '[]');
  }
});
