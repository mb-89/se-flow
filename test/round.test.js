// `round` (SPEC R6.g): one call does all of a round that needs no session, and answers with what only a session can do.
const test = require('node:test');
const assert = require('node:assert');
const { issue } = require('./fixtures/acts/github.js');
const { NOW, ago, claimed, hub } = require('./round-hub.js');
const card = require('../src/card.js');
const plan = require('../src/plan.js');
const bless = require('../src/template/bless.js');

const HARD = ['se:with-person'];

test('R6.g: what needs a session comes with all that create_session takes, at most max_workers at once', async () => {
  const h = hub([1, 2, 3, 4].map((n) => [n, HARD]), { settings: { max_workers: 3 } });
  const r = await h.go();
  assert.strictEqual(r.start.length, 3);
  const [a] = r.start;
  assert.deepStrictEqual([a.card, a.title, a.source_url, a.permission_mode, a.model], [1, 'worker o/r#1', 'https://github.com/o/r', 'auto', require('../src/model.js').TIERS.opus]);
  assert.match(a.prompt, /You are the worker agent \(\.claude\/agents\/worker\.md\) for o\/r#1, phase design\. The integrator's session is\nsession_boss: report to it\./);
  assert.match(r.waits, /1 more/);
  assert.deepStrictEqual(h.asked, [], 'no card for a run');
});

test('R3.e, R6.g: a card whose text names an open blocker that GitHub has no link to is named, once', async () => {
  const text = (v) => issue(0, []).body.replace(/^blocked_by: .*$/m, `blocked_by: ${v}`);
  const h = hub([[46, HARD], [47, HARD], [48, HARD], [49, HARD]]);
  h.issues.get(46).body = h.issues.get(47).body = text('[]');
  h.issues.get(48).body = text('#46, #47, #2');
  h.issues.get(49).body = text('"the end of the iteration"');
  h.issues.get(46).body = h.issues.get(46).body.replace('id: ER1.4', 'id: ER9.9');
  h.issues.get(47).body = text('[ER9.9, ER0.0]');
  const r = await h.go();
  const [line] = r.tell.filter((t) => /no link/.test(t));
  assert.match(line, /^2 card\(s\) name a blocker in their text .*ER1\.4 \(#47\) \(ER1\.4 \(#46\)\), ER1\.4 \(#48\) \(ER1\.4 \(#46\), ER1\.4 \(#47\)\); remedy: /);
  assert.ok(r.tell.includes('2 card(s) hold a text in blocked_by that names no issue, and it holds up nothing: ER1.4 (#47) ("ER0.0"), ER1.4 (#49) ("the end of the iteration").'), r.tell.join('\n'));
  assert.deepStrictEqual((await h.go()).tell.filter((t) => /no link|blocked_by/.test(t)), []);
});

test('R6.g: a workflow that is red on main is told once, whatever its reason says next; after a green run it is told again', async () => {
  const h = hub([]);
  const pages = (reason) => ({ red: [{ id: 7, name: 'pages', href: 'https://github.com/o/r/actions/runs/1', reason, task: 'Renew the token in the repository\'s secrets. Then run it again.' }] });
  const said = async (now) => (await h.go({ redRuns: async () => now })).tell.filter((t) => /main|Not read/.test(t));
  assert.deepStrictEqual(await said(pages('Bad credentials')), ['`pages` is red on main: Bad credentials. Renew the token in the repository\'s secrets. Then run it again. https://github.com/o/r/actions/runs/1']);
  assert.deepStrictEqual(await said(pages('Bad credentials at 12:07')), []);
  assert.deepStrictEqual(await said({ red: [] }), []);
  assert.strictEqual((await said(pages('Bad credentials'))).length, 1);
  assert.deepStrictEqual([await said({ red: null, note: 'Not read.' }), await said({ red: null, note: 'Not read.' })], [['Not read.'], []]);
  assert.deepStrictEqual(await said(pages('Bad credentials')), [], 'a round that could not read them forgets none');
});

test('R6.g: the sessions whose claim has ended are named once, to be archived; one that holds a card or is on its way to one is not', async () => {
  const h = hub([1, 2, 3, 4].map((n) => [n, HARD]), { settings: { max_workers: 4 } });
  await h.go();
  const claim = (n, id) => { h.issues.get(n).labels.push({ name: 'se:design' }); h.notes.get(n).push(claimed(`session:${id}`)); };
  claim(1, 'session_a');
  claim(2, 'session_b');
  assert.deepStrictEqual((await h.go({ started: '1=session_a 2=session_b 3=session_c 4=session_d' })).archive, []);
  // One hands in, one gives its card back, one never claimed and has ended.
  h.issues.get(1).labels = h.issues.get(1).labels.filter((l) => l.name !== 'se:design').concat({ name: 'se:wait-input' });
  h.issues.get(2).labels = h.issues.get(2).labels.filter((l) => l.name !== 'se:design');
  h.notes.get(2).push({ id: 9, body: 'Released: the design needs an answer (session:session_b). The card is back in its queue.', user: { login: 'me' }, author_association: 'OWNER', created_at: ago(1) });
  const r = await h.go({ ended: '4=session_d' });
  assert.deepStrictEqual(r.archive.map((x) => [x.session, x.card]), [['session_a', 1], ['session_b', 2], ['session_d', 4]]);
  assert.match(r.archive[0].why, /ER1\.4 \(#1\) is wait-input$/);
  assert.match(r.archive[1].why, /ER1\.4 \(#2\) is ready, given back: the design needs an answer/);
  assert.match(r.then, /Archive the sessions of "archive"\./);
  assert.deepStrictEqual((await h.go()).archive, [], 'each once');
});

test('R6.g: a new integrator names the workers of the one before to its first round, and hears which are done', async () => {
  const h = hub([[1, ['se:wait-input']], [2, [...HARD, 'se:design'], { comments: [claimed('session:session_b')] }], [3, HARD]], { settings: { max_workers: 3 } });
  const r = await h.go({ started: '1=session_a 2=session_b 3=session_c 9=session_d' });
  assert.deepStrictEqual(r.archive.map((x) => x.session), ['session_a', 'session_d'], 'one handed in, the card of one is closed');
  assert.deepStrictEqual(r.start, [], 'the third may still claim its card, so nobody else starts on it');
});

test('R6.e, R6.g: what the person answered on the phone is work for the first round of a new integrator, with no further word', async () => {
  const me = { user: { login: 'person' }, author_association: 'OWNER' };
  const bless = require('../src/template/bless.js');
  const { body } = issue(0, []);
  const word = (act, tab, text) => ({ id: 9, ...me, body: bless.record({ tab, act, body, text }), created_at: ago(1) });
  const h = hub([
    [1, ['se:input-blessed'], { comments: [word('bless', 'input')] }],
    [2, ['se:sent-back'], { comments: [word('send-back', 'input', 'Name it after the part.')] }],
    [3, ['se:sent-back'], { comments: [word('send-back', 'output', 'The button is too small.')] }],
    [4, [], { comments: [{ id: 1, body: 'Released: which name? (session:session_x). The card is back in its queue.', ...me, created_at: ago(9) }, { id: 2, ...me, body: 'Take the short one.', created_at: ago(1) }] }],
    [5, ['se:output-blessed']],
  ], { settings: { max_workers: 5, merge: 'on' }, api: false });
  const r = await h.go();
  assert.deepStrictEqual(r.start.map((x) => x.card).sort(), [1, 2, 3, 4]);
  assert.deepStrictEqual(h.asked.map(([w]) => w), ['flow-merge.yml'], 'the blessed output goes to its merge');
});

// A card with the answer of the person and its new label, whose old label is still there.
function halfAnswered({ act = 'bless', labels = ['se:wait-input', 'se:input-blessed'], tab = 'input', by, over = {}, later = [], events } = {}) {
  const { body } = issue(0, []);
  const word = { id: 9, user: { login: 'person', type: 'User' }, author_association: 'OWNER', created_at: ago(20), body: bless.record({ tab, act, body, text: act === 'bless' ? '' : 'Shorter.', by }), ...over };
  const h = hub([[46, labels, { comments: [word, ...later] }]]);
  h.events = labelled(events || [[labels[0], 60], [labels[1], 20]]);
  return h;
}
const labelled = (list) => list.map(([name, min]) => ({ event: 'labeled', label: { name }, created_at: ago(min) }));
const writesOn = (h, n) => h.writes.filter((w) => w.includes(`issues/${n}/`));

test('R5.l, R6.g: the round ends an answer of the person that their phone lost half-way: only the old label goes, and the round says so', async () => {
  for (const [o, off, to] of [
    [{}, 'se:wait-input', 'input-blessed'],
    [{ act: 'bless-with-changes' }, 'se:wait-input', 'input-blessed'],
    [{ later: [{ id: 10, user: { login: 'person' }, author_association: 'OWNER', created_at: ago(10), body: `${require('../src/answers.js').FIND}agent:\n\nA typo.` }] }, 'se:wait-input', 'input-blessed'],
    [{ act: 'send-back', labels: ['se:wait-input', 'se:sent-back'] }, 'se:wait-input', 'sent-back'],
    [{ tab: 'output', labels: ['se:wait-output', 'se:output-blessed'] }, 'se:wait-output', 'done'],
    [{ tab: 'output', act: 'send-back', labels: ['se:wait-output', 'se:sent-back'] }, 'se:wait-output', 'sent-back'],
  ]) {
    const h = halfAnswered(o);
    const r = await h.go();
    assert.deepStrictEqual(writesOn(h, 46), [`DELETE issues/46/labels/${encodeURIComponent(off)}`], to);
    assert.ok(r.did.includes(`ER1.4 (#46): the answer of the person of 2026-12-22 11:40 UTC was cut short on its way. Its old label ${off} is off now, and the card is ${to}.`), r.did.join('\n'));
    assert.ok(!(await h.go()).did.some((l) => /cut short/.test(l)), 'once');
  }
  assert.deepStrictEqual((await halfAnswered().go()).start.map((x) => x.card), [46], 'its build starts in the same round');
});

test('R5.l, R6.g: with no such proof the round leaves a card in two states as it is', async () => {
  const { body } = issue(0, []);
  const says = (text) => ({ id: 10, user: { login: 'person', type: 'User' }, author_association: 'OWNER', created_at: ago(10), body: text });
  for (const [why, o] of Object.entries({
    'the tool wrote it': { by: 'tool' },
    'a session wrote it': { by: 'session' },
    'it came through an app': { over: { performed_via_github_app: { slug: 'claude' } } },
    'a stranger wrote it': { over: { author_association: 'NONE', user: { login: 'mallory' } } },
    'it is of another text': { over: { body: bless.record({ tab: 'input', act: 'bless', body: body.replace(/^## Design$/m, '## Design\n\nMore.') }) } },
    'it names no text': { over: { body: '<!-- se:answer {"v":1,"tab":"input","act":"bless"} --' + '>' } },
    'it says something else': { act: 'send-back' },
    'it is of the other half': { tab: 'output' },
    'a newer answer': { later: [says(bless.record({ tab: 'input', act: 'send-back', body, text: 'No.' }))] },
    'a newer word of the person': { later: [says('Wait with this one.')] },
    'a claim since': { later: [claimed('session:session_a')] },
    'the old label was set again since': { events: [['se:wait-input', 60], ['se:input-blessed', 20], ['se:wait-input', 5]] },
    'the new label is older than the answer': { events: [['se:wait-input', 60], ['se:input-blessed', 50]] },
    'a third state': { labels: ['se:wait-input', 'se:input-blessed', 'se:sent-back'] },
  })) {
    const h = halfAnswered(o);
    const r = await h.go();
    assert.deepStrictEqual(writesOn(h, 46), [], why);
    assert.ok(!r.did.some((l) => /cut short/.test(l)), why);
  }
  assert.notStrictEqual(body.replace(/^## Design$/m, 'x'), body, 'the other text is another one');
});

test('R5.l, R6.g: a card whose move cannot be ended now holds up no round', async () => {
  const h = halfAnswered();
  Object.defineProperty(h, 'events', { get() { throw new Error('GitHub gave no answer'); } });
  const r = await h.go();
  assert.ok(r.did.includes('ER1.4 (#46): a move was cut short, and it could not be ended now (GitHub gave no answer).'), r.did.join('\n'));
  assert.ok(r.then);
});

test('R5.o, R6.g: a round says why the last look of the merge left a card, and that two tools run, once, and reads it once', async () => {
  const merges = [{ id: 71, status: 'completed', conclusion: 'success', created_at: ago(10) }];
  const h = hub([[46, ['se:wait-output']], [47, ['se:wait-output']]], { merges, settings: { merge: 'on' } });
  const lines = require('../src/node/runner/merge.js').notes([{ card: 46, why: 'waits for the person: a person may see what it changes: 100% a.js,\nb.js.' }, { card: 5, why: 'gone' }], 'Two tools.');
  assert.ok(lines.every((l) => !l.includes('\n')) && lines.length === 2, lines.join('\n'));
  let reads = 0;
  h.gh.annotations = async () => { reads += 1; return lines.map((l) => { const m = /^::notice title=([\w-]+)::(.*)$/.exec(l); return { title: m[1], message: m[2].replace(/%0A/g, '\n').replace(/%25/g, '%') }; }); };
  const r = await h.go();
  assert.deepStrictEqual(r.tell.filter((t) => /left it|Two/.test(t)), ['Two tools.', 'ER1.4 (#46): flow-merge left it: waits for the person: a person may see what it changes: 100% a.js, b.js.']);
  assert.deepStrictEqual((await h.go()).tell.filter((t) => /left it|Two/.test(t)), []);
  assert.strictEqual(reads, 1);
});

test('R6.e, R6.g: a session whose tool is older than the one on the base starts no worker, and hands over to a new integrator', async () => {
  const h = hub([[1, HARD], [2, HARD]], { settings: { max_workers: 1 } });
  const asked = [];
  let old = false;
  const go = (o) => h.go({ ref: 'trunk', toolIsOld: async (src, ref) => { asked.push(ref); return old; }, ...o });
  assert.strictEqual((await go()).start.length, 1, 'the same tool: as ever');
  old = true;
  // A session it started has not claimed yet, and no other integrator would know of it.
  const first = await go({ started: '1=session_a' });
  assert.deepStrictEqual(first.start, []);
  assert.doesNotMatch(first.then, /new integrator/);
  h.issues.get(1).labels.push({ name: 'se:design' });
  h.notes.get(1).push(claimed('session:session_a'));
  const r = await go();
  assert.deepStrictEqual([r.start, r.waits], [[], '1 more card(s) wait for the new integrator.']);
  assert.strictEqual(r.then, 'There is a newer tool than the one of this session: tell the dispatcher so, for it starts a new integrator in your place. Then end your turn, set no timer, and do no more rounds.');
  assert.deepStrictEqual(asked, ['trunk', 'trunk', 'trunk']);
});

test('R6.g: a started session holds its place until it claims; one that does not claim in start_check_min is named', async () => {
  const h = hub([1, 2, 3].map((n) => [n, HARD]), { settings: { max_workers: 2 } });
  await h.go();
  const later = (min, o) => h.go({ now: () => NOW + min * 60000, ...o });
  const second = await later(0, { started: '1=session_a 2=session_b' });
  assert.deepStrictEqual([second.start, second.look], [[], []]);
  const third = await later(5);
  assert.deepStrictEqual(third.look.map((x) => [x.session, x.card]), [['session_a', 1], ['session_b', 2]]);
  assert.match(third.look[0].why, /has not claimed ER1\.4 \(#1\)/);
  // One claims, the other has ended.
  h.issues.get(1).labels.push({ name: 'se:design' });
  h.notes.get(1).push(claimed('session:session_a'));
  h.issues.get(1).updated_at = ago(-5);
  const fourth = await later(6, { ended: '2=session_b' });
  assert.deepStrictEqual([fourth.look, fourth.start.map((x) => x.card)], [[], [2]], 'card 2 is free again');
});

test('R6.g, R3.f: it ends the claims of ended runs, names a silent session, and ends its claim only when told that it has ended', async () => {
  const h = hub([[1, ['se:design'], { comments: [claimed('run:5/1')] }], [2, ['se:design'], { min: 200, comments: [claimed('session:session_x')] }], [3, ['se:design'], { min: 10, comments: [claimed('session:session_y')] }]]);
  const r = await h.go();
  assert.ok(r.did.some((l) => /ER1\.4 \(#1\): run 5 is gone/.test(l)), r.did.join('\n'));
  assert.deepStrictEqual(r.look.map((x) => [x.session, x.card]), [['session_x', 2]], 'a card that changed lately is not silent');
  assert.ok(!h.writes.some((w) => /issues\/2/.test(w)));
  const wrong = await h.go({ ended: '2=session_other' });
  assert.ok(wrong.did.some((l) => /#2.*not by session:session_other/.test(l)));
  assert.ok(!h.writes.some((w) => /issues\/2/.test(w)));
  await h.go({ ended: '2=session_x' });
  assert.ok(h.writes.some((w) => /issues\/2/.test(w)));
  await assert.rejects(h.go({ started: 'x' }), /"x".*expected .*12=session_.*remedy: /);
});

test('R6.g: a round starts the batch itself, and a card whose run is on its way gets nothing', async () => {
  const h = hub([[1, []], [2, []]], { api: true });
  const r = await h.go();
  assert.deepStrictEqual([h.asked, r.start], [[['flow-sweep.yml', { cards: '1 2' }]], []]);
  assert.ok(r.did.includes('Started one sweep of ER1.4 (#1), ER1.4 (#2) (run 7000007).'), r.did.join('\n'));
  const on = hub([[1, []]], { api: true, runs: [{ id: 9, status: 'in_progress', display_title: 'flow-runner #1 by-round', created_at: ago(99) }] });
  const one = await on.go();
  assert.deepStrictEqual([one.start, on.asked, one.idle], [[], [], false]);
  const lifted = hub([[1, []]], { api: true });
  await lifted.go({ lift: true });
  assert.deepStrictEqual(lifted.asked[0][1], { cards: '1', lift: 'true' });
});

test('R6.g: a card that was sent back too often goes to a worker on the next stronger model, never to the integrator', async () => {
  const back = () => ({ body: bless.record({ tab: 'output', act: 'send-back', body: issue(1, []).body, text: 'Again.' }), user: { login: 'person' }, author_association: 'OWNER', created_at: ago(300) });
  const r = await hub([[1, ['se:sent-back'], { comments: [back(), back()] }]]).go();
  assert.deepStrictEqual(r.start.map((x) => [x.card, x.model]), [[1, require('../src/model.js').TIERS.opus]]);
});

test('R6.g: what the person should hear comes once', async () => {
  const closed = { body: 'The API takes no work now: no credits. The card is free.\n\n<!-- flow:release {"kind":"api-closed"} --' + '>', user: { login: 'github-actions[bot]' }, author_association: 'NONE', created_at: ago(5) };
  const h = hub([[1, [], { min: 5, comments: [closed] }]]);
  const first = await h.go();
  assert.ok(first.tell.some((t) => /API takes no work/.test(t)), JSON.stringify(first.tell));
  assert.deepStrictEqual((await h.go()).tell, []);
  assert.strictEqual((await hub([]).go()).idle, true);
});

test('R6.g: a card that a worker gave back is named with the reason, and starts again only when the integrator says so', async () => {
  const back = (why) => ({ id: 5, body: `Released: ${why} (session:session_a). The card is back in its queue.`, user: { login: 'me' }, author_association: 'OWNER', created_at: ago(5) });
  const h = hub([[1, HARD, { comments: [back('the push asks for what a session may not write')] }], [2, HARD, { comments: [back('its owner has ended')] }]]);
  const r = await h.go();
  assert.deepStrictEqual(r.released, [{ card: 1, why: 'the push asks for what a session may not write' }]);
  assert.deepStrictEqual(r.start.map((x) => x.card), [2], 'a session that only ended is no fault of the card');
  assert.ok(r.tell.some((l) => /ER1\.4 \(#1\) starts no more by itself: the push asks/.test(l)));
  assert.deepStrictEqual((await h.go({ again: '1' })).start.map((x) => x.card), [1, 2]);
});

test('R6.g: a card that its worker gave back between two rounds is named at once: the giving back wins over "a worker is at work"', async () => {
  const h = hub([[1, HARD], [2, HARD]]);
  await h.go();
  // Both claimed and gave back before the next round, so no round saw a claim.
  h.notes.get(1).push(claimed('session:session_a'), { id: 5, body: 'Released: the design needs an answer (session:session_a). The card is back in its queue.', user: { login: 'me' }, author_association: 'OWNER', created_at: ago(1) });
  h.notes.get(2).push({ id: 6, body: 'Released: an old word (session:session_old). The card is back in its queue.', user: { login: 'me' }, author_association: 'OWNER', created_at: ago(9) });
  const r = await h.go({ started: '1=session_a 2=session_b' });
  assert.deepStrictEqual(r.released, [{ card: 1, why: 'the design needs an answer' }]);
  assert.ok(r.tell.some((l) => /^ER1\.4 \(#1\) starts no more by itself: the design needs an answer/.test(l)), r.tell.join('\n'));
  assert.deepStrictEqual(r.archive.map((x) => x.session), ['session_a'], 'the word of another session says nothing about the one on its way');
  assert.deepStrictEqual([r.start, r.look], [[], []]);
  const later = await h.go({ now: () => NOW + 60 * 60000 });
  assert.deepStrictEqual(later.look.map((x) => x.card), [2]);
  // The cause is gone: the card starts again, though its worker gave it back.
  assert.deepStrictEqual((await h.go({ again: '1' })).start.map((x) => x.card), [1]);
});

test('R6.g, R7.d: a round picks up a batch that is out: it fetches the paid answers first, and starts no second batch beside it', async () => {
  const cards = [[1, ['se:design', 'se:runner'], { comments: [claimed('run:31/1')] }], [2, []]];
  const swept = (conclusion, more = []) => hub(cards, { api: true, sweeps: [...more, { id: 31, name: 'flow-sweep 1', status: 'completed', conclusion, created_at: ago(400) }] });
  const h = swept('success');
  const r = await h.go();
  assert.deepStrictEqual(h.asked, [['flow-sweep.yml', { cards: '1', resume: '31' }]]);
  assert.ok(r.did.some((l) => /Started a sweep that fetches the answers of the batch of run 31 for ER1\.4 \(#1\), which are paid for \(run 7000007\)\./.test(l)), r.did.join('\n'));
  assert.match(r.waits, /1 more/);
  assert.deepStrictEqual(h.writes, [], 'the claim stays');
  const early = hub(cards, { api: false, sweeps: [{ id: 31, name: 'flow-sweep 1', status: 'completed', conclusion: 'success', created_at: ago(400) }] });
  assert.match((await early.go()).tell.join(), /paid for and wait: the API has no sign-in/);
  assert.deepStrictEqual([early.asked, early.writes], [[], []]);
  // Two faults one after the other: the claim ends, and the card is free again.
  const over = swept('failure', [{ id: 32, name: 'flow-sweep 1', status: 'completed', conclusion: 'failure', created_at: ago(200) }]);
  await over.go();
  assert.ok(over.writes.some((w) => /issues\/1/.test(w)));
  assert.ok(over.asked.every(([, i]) => !i.resume));
});

// A project whose secrets the integrator may not read: api null.
const dry = (id, min) => ({ id, name: 'flow-runner #9 by-round', status: 'completed', conclusion: 'success', created_at: ago(min) });
const checks = (h) => h.asked.filter(([, i]) => i.ask === 'sign-in');

test('R7.d, R6.g: nobody knows whether the runs have a sign-in: one dry run says it, the round waits for it, and a session starts at once', async () => {
  const h = hub([[1, []]], { settings: { batch: 'off' }, api: null, says: 'no-sign-in' });
  const r = await h.go();
  assert.deepStrictEqual(h.asked, [['flow-runner.yml', { card: '1', ask: 'sign-in', dry_run: 'true' }]]);
  assert.deepStrictEqual(r.start.map((x) => x.card), [1], 'no card waits for the next round');
  assert.match(r.did.join('\n'), /run 7000000, a dry run\)\.\nThe check of the sign-in says: no sign-in, took no card\./);
  assert.match(r.tell.join('\n'), /sessions take the issues: run 7000000: no sign-in, took no card; remedy: .*dry_run ticked/);
  const next = await h.go({ now: () => NOW + 60000 });
  assert.strictEqual(h.asked.length, 1, 'the answer stands');
  assert.deepStrictEqual(next.tell, [], 'and the person hears it once');
});

test('R7.d: a check that finds a sign-in lets the runs start in the same round; one that says nothing leaves the cards to sessions', async () => {
  const yes = hub([[1, []]], { settings: { batch: 'off' }, api: null, says: 'signed-in' });
  await yes.go();
  assert.deepStrictEqual(yes.asked.map(([, i]) => i.ask), ['sign-in', 'by-round']);
  const mute = hub([[1, []]], { settings: { batch: 'off' }, api: null, says: 'other' });
  const r = await mute.go();
  assert.deepStrictEqual([mute.asked.length, r.start.map((x) => x.card)], [1, [1]]);
});

test('R7.d: the newest word counts: a run that found no sign-in, what setup wrote after it, and a dry run after that', async () => {
  const at = async (o, wrote) => { const h = hub([[1, []]], { settings: { batch: 'off' }, api: null, ...o }); await h.go({ wrote }); return [checks(h).length, h.asked.length]; };
  const signs = { 41: 'no-sign-in', 42: 'claimed' };
  assert.deepStrictEqual(await at({ runs: [dry(41, 90)], signs }), [0, 0], 'a run took no card');
  assert.deepStrictEqual(await at({ runs: [dry(41, 90)], signs }, { sign_in: true, at: ago(30) }), [0, 1], 'setup says otherwise');
  assert.deepStrictEqual(await at({ runs: [dry(42, 10), dry(41, 90)], signs }, { sign_in: false, at: ago(30) }), [0, 1], 'a run has found one since');
  assert.deepStrictEqual(await at({}, { sign_in: false, at: ago(30) }), [0, 0], 'setup wrote that there is none: no run at all');
});

test('R6.g: the word that a cause is gone holds until a worker claims the card, over a run that took nothing', async () => {
  const back = (id) => ({ id, body: 'Released: the push asks for too much (session:session_a). The card is back in its queue.', user: { login: 'me' }, author_association: 'OWNER', created_at: ago(5) });
  const h = hub([[1, HARD, { comments: [back(5)] }]]);
  assert.deepStrictEqual((await h.go({ again: '1' })).released, []);
  assert.deepStrictEqual((await h.go()).start.map((x) => x.card), [1], 'said once');
  h.notes.get(1).push(back(6));
  assert.deepStrictEqual((await h.go()).released.map((x) => x.card), [1], 'a worker claimed it since, and gave it back again');
});

test('R5.a, R6.g: what the person clicked in the page is taken by the next round, whatever woke it: two blessed, one sent back', async () => {
  const acts = require('../src/acts.js');
  const merges = [{ id: 1, status: 'completed', conclusion: 'success', created_at: ago(100), run_started_at: ago(100), updated_at: ago(99) }];
  const h = hub([[1, ['se:wait-input']], [2, ['se:wait-output']], [3, ['se:wait-output']]], { merges, settings: { merge: 'on' } });
  const before = await h.go();
  assert.deepStrictEqual([before.start, h.asked, before.then], [[], [], 'Go on with your timer: no worker of yours is at work.']);
  for (const [n, act, text] of [[1, 'bless'], [2, 'bless'], [3, 'send back', 'The limit is wrong.']]) {
    const i = h.issues.get(n);
    await acts.perform(acts.steps(acts.cardOf(i), act, { role: 'person', body: i.body, comments: h.notes.get(n), text }).steps, async (method, p, b) => {
      if (/comments$/.test(p)) h.notes.get(n).push({ body: b.body, author_association: 'OWNER', user: { login: 'person' }, created_at: ago(0) });
      else if (method === 'POST') i.labels.push(...b.labels.map((name) => ({ name })));
      else i.labels = i.labels.filter((l) => l.name !== decodeURIComponent(p.split('/').pop()));
      Object.assign(i, { updated_at: ago(0), comments: h.notes.get(n).length });
      return {};
    });
  }
  const r = await h.go();
  assert.deepStrictEqual([r.start.map((x) => x.card).sort(), h.asked], [[1, 3], [['flow-merge.yml', {}]]]);
});

test('R6.g: a round that started the merge asks for one more with wait; that one returns when the merge has ended, and does the next steps', async () => {
  const merges = [];
  const h = hub([[1, ['se:accepted']], [2, HARD]], { merges, settings: { merge: 'on' } });
  const first = await h.go();
  assert.deepStrictEqual(h.asked, [['flow-merge.yml', {}]]);
  assert.match(first.then, /^Start the sessions of "start"\. Then call round with started \(.*\), wait: it answers within a minute, and says whether flow-merge still runs/);
  let slept = 0;
  const clock = (ends) => { let t = 0; return { now: () => t, sleep: async (s) => { t += s * 1000; slept += 1; if (slept === ends) { merges[0].status = 'completed'; h.issues.get(1).state = 'closed'; } } }; };
  // It takes longer than one call may last: the answer comes in time, with what the call saw, and asks for the next one.
  const still = await h.go({ wait: true, clock: clock(0) });
  assert.strictEqual(slept, 3, 'half a minute, a look each 10 seconds');
  assert.deepStrictEqual([still.did, still.start, still.then], [['flow-merge is still waiting to start (run 8000000, started 0 min ago).'], [], 'Still running: call round with wait again, now.']);
  // What the integrator has to say does not wait for the merge, and each ten minutes a whole round is done.
  const news = await h.go({ started: '2=session_a', wait: true, clock: clock(0) });
  assert.match(news.then, /^Then call round with wait: /);
  assert.match((await h.go({ wait: true, clock: clock(0), now: () => NOW + 11 * 60000 })).did.join('\n'), /on its way: it looks at ER1\.4 \(#1\)/);
  slept = 0;
  const third = await h.go({ wait: true, clock: clock(2) });
  assert.strictEqual(slept, 2, 'it returns as soon as the merge has ended');
  assert.strictEqual(third.then, 'Go on with your timer: a worker of yours is at work, so it is timer 1.');
  await h.go({ wait: true, clock: { now: () => 0, sleep: async () => assert.fail('nothing to wait for') } });
});

test('R6.g: a merge whose check takes long is waited for three minutes; then the integrator gets a timer and ends its turn, and the merge needs nobody', async () => {
  const merges = [];
  const h = hub([[1, ['se:accepted']]], { merges, settings: { merge: 'on' } });
  await h.go();
  merges[0].status = 'in_progress';
  const clock = () => { let t = 0; return { now: () => t, sleep: async (s) => { t += s * 1000; } }; };
  const call = (min) => h.go({ wait: true, clock: clock(), now: () => NOW + min * 60000 });
  assert.match((await call(1)).then, /^Still running: call round with wait again, now\.$/);
  let calls = 0;
  for (let min = 1; ; min += 0.5) { calls += 1; if (!/again, now/.test((await call(min)).then)) break; }
  assert.ok(calls <= 6, `${calls} calls, and not one each half minute for as long as a check takes`);
  for (const min of [4, 24]) assert.match((await call(min)).then, /^flow-merge works on GitHub by itself, .*set your timer to 20 minutes with the message "flow-merge is on its way: ask for a round\.", and end your turn\. Such a look does not count as one without work\.$/, `after ${min} min, also from a whole round`);
  merges[0].status = 'completed'; merges[0].conclusion = 'success'; h.issues.get(1).state = 'closed';
  assert.match((await call(44)).then, /^Go on with your timer: no worker/);
});

test('R5.o, R6.g: a first round on a repository with hundreds of cards that wait stays short: the outputs whose work the base holds stand in one line, each other cause in one', async () => {
  const at = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const merges = [{ id: 71, status: 'completed', conclusion: 'success', created_at: ago(10) }];
  const h = hub([...at(1, 226).map((n) => [n, ['se:wait-input']]), ...at(301, 329).map((n) => [n, ['se:wait-output']])], { merges, settings: { merge: 'on' } });
  const { notes } = require('../src/node/runner/merge.js');
  const { HELD } = require('../src/merge.js');
  const lines = notes([...at(301, 324).map((n) => ({ card: n, why: `${HELD}: its pull request #${n + 100} was merged on 2026-12-20` })), ...at(325, 329).map((n) => ({ card: n, why: `waits for the person: a person may see what it changes: docs/${n}.md (no code).` }))], '');
  h.gh.annotations = async () => lines.map((l) => { const m = /^::notice title=([\w-]+)::(.*)$/.exec(l); return { title: m[1], message: m[2].replace(/%0A/g, '\n') }; });
  const r = await h.go();
  const held = r.tell.find((t) => /holds already/.test(t));
  assert.match(held, /^24 output\(s\) whose work main holds already, so nobody builds them again: ER1\.4 \(#301\) \(its pull request #401 was merged on 2026-12-20\), .*ER1\.4 \(#324\) \(.*The person's yes closes a card/);
  assert.ok(r.tell.some((t) => /^ER1\.4 \(#325\), ER1\.4 \(#326\), ER1\.4 \(#327\), ER1\.4 \(#328\), ER1\.4 \(#329\): flow-merge left it: waits for the person: a person may see what it changes: docs\/325\.md/.test(t)), r.tell.join('\n'));
  assert.deepStrictEqual(r.start, []);
  assert.ok(JSON.stringify(r).length < 4000, `${JSON.stringify(r).length} letters`);
});

test('R5.o, R6.g: what is not proven stands apart from what is; a yes that waits for long keeps its reason; nothing is said that nobody knows', async () => {
  const merges = [{ id: 71, status: 'completed', conclusion: 'success', created_at: ago(10) }];
  const h = hub([[1, ['se:output-blessed'], { min: 600 }], [2, ['se:wait-output']], [3, ['se:output-blessed'], { min: 600 }]], { merges, settings: { merge: 'on' } });
  const { notes } = require('../src/node/runner/merge.js');
  const { HELD, UNPROVEN } = require('../src/merge.js');
  const lines = notes([{ card: 1, why: `${UNPROVEN}: only words speak for it` }, { card: 2, why: `${UNPROVEN}: only words speak for it` }, { card: 3, why: `${HELD}: commit abc1234 names the card and changes a.js` }], '');
  h.gh.annotations = async () => lines.map((l) => { const m = /^::notice title=([\w-]+)::(.*)$/.exec(l); return { title: m[1], message: m[2].replace(/%0A/g, '\n') }; });
  // Within the hour, so no look starts anew.
  h.gh.api = ((api) => async (m, p) => (/compare/.test(p) ? { files: [] } : api(m, p)))(h.gh.api);
  const t = (await h.go()).tell;
  assert.ok(t.some((x) => /^2 output\(s\) not proven, look by hand: ER1\.4 \(#1\) \(only words speak for it\), ER1\.4 \(#2\) \(/.test(x) && !/nobody builds/.test(x)), t.join('\n'));
  assert.ok(t.some((x) => /^1 output\(s\) whose work main holds already.*ER1\.4 \(#3\) \(commit abc1234 .*the integrator closes with that proof/.test(x)), t.join('\n'));
  assert.ok(!t.some((x) => /last run of the workflow|Up to/.test(x)), t.join('\n'));
});

test('R5.aa, R6.g: a design that nobody would notice gets a second look on a small model, starts by the rule, and is built in the same round', async () => {
  const rule = require('../src/design-rule.js');
  const CLOSE = '--' + '>';
  const body = issue(0, []).body.replace(/\n## Implementation[\s\S]*$/, '\n').replace(/^\| OP1 .*\n/m, '').replace('refs:', 'noticed: nothing\nrefs:');
  const me = { user: { login: 'person' }, author_association: 'OWNER' };
  const by = [{ id: 1, ...me, body: `Claimed by it (design).\n\n<!-- flow:claim {"owner":"session:author"} ${CLOSE}`, created_at: ago(90) }, { id: 2, ...me, body: 'Handed in (wait-input).', created_at: ago(80) }];
  const h = hub([[1, ['se:wait-input'], { comments: [...by] }], [2, ['se:wait-input'], { comments: [...by] }], [3, ['se:wait-input'], { comments: [...by] }], [4, ['se:wait-input']]], { settings: { visible: 'README.md', max_workers: 2 } });
  for (const n of [1, 2, 3]) h.issues.get(n).body = body.replace('id: ER1.4', `id: ER${n}.4`);
  h.issues.get(3).body = h.issues.get(3).body.replace('serves: [Q5]', 'serves: [Q9]');
  for (const [n, i] of h.issues) i.title = `ER${n}.4 A card`;
  const ctx = { unserved: (l) => (l.includes('Q5') ? '' : 'it serves Q9, and there is no such requirement; remedy: name one'), hasCode: () => false };
  const go = (o) => h.go({ rule: ctx, ...o });
  const first = await go();
  assert.deepStrictEqual(first.start.map((x) => [x.card, x.title, x.model]), [[1, 'worker o/r#1 (second look)', require('../src/model.js').TIERS.haiku]]);
  assert.match(first.start[0].prompt, /For each of the cards 1, 2:[\s\S]*mcp__flow__look[\s\S]*session_boss/);
  assert.ok(first.tell.some((t) => /^ER3\.4 \(#3\): its design waits for you, though it says that nobody notices it: it serves Q9/.test(t)), first.tell.join('\n'));
  // The session is on its way, then at work: nobody starts a second one, and it is not archived.
  const second = await go({ started: '1=session_l' });
  assert.deepStrictEqual([second.start, second.archive], [[], []]);
  h.notes.get(1).push({ id: 3, ...me, body: rule.lookRecord({ by: 'session:l', body: h.issues.get(1).body, found: 'nothing', evidence: 'Only the log module.' }), created_at: ago(10) });
  h.notes.get(2).push({ id: 3, ...me, body: rule.lookRecord({ by: 'session:l', body: h.issues.get(2).body, found: 'seen', evidence: 'The help changes.' }), created_at: ago(10) });
  const third = await go();
  assert.ok(h.writes.includes('POST issues/1/comments') && h.writes.includes('POST issues/1/labels'), h.writes.join());
  assert.match(third.did.join('\n'), /ER1\.4 \(#1\): its design starts by the rule/);
  assert.ok(third.tell.some((t) => /^ER2\.4 \(#2\): .*a second agent found something that you would notice: The help changes/.test(t)), third.tell.join('\n'));
  assert.deepStrictEqual(third.archive.map((x) => x.session), ['session_l']);
  assert.match(third.archive[0].why, /its second look is over: .*no work to keep/);
  // Switched off, it asks for nothing and lets nothing in.
  const off = hub([[1, ['se:wait-input'], { comments: [...by] }]], { settings: { visible: 'README.md', by_rule: 'off' } });
  off.issues.get(1).body = body;
  assert.deepStrictEqual([(await off.go({ rule: ctx })).start, off.writes], [[], []]);
});

test('R5.aa: each new design that the person will read is read by a second agent before them, a few at a time; a gap goes back to a worker once, and the look holds up nobody', async () => {
  const rule = require('../src/design-rule.js');
  const me = { user: { login: 'person' }, author_association: 'OWNER' };
  const { TIERS } = require('../src/model.js');
  const h = hub([...[1, 2, 3, 4].map((n) => [n, ['se:wait-input'], { min: 30 }]), [5, ['se:wait-input'], { min: 3 * 24 * 60 }], [6, ['se:wait-input', 'se:parked'], { min: 30 }]], { settings: { visible: 'README.md', design_look: 'on' } });
  const first = await h.go();
  assert.deepStrictEqual(first.start.map((x) => [x.card, x.title, x.model]), [[1, 'worker o/r#1 (second look)', TIERS.sonnet]]);
  assert.match(first.start[0].why, /a second look at 3 design\(s\) before the person reads them: ER1\.4 \(#1\), ER1\.4 \(#2\), ER1\.4 \(#3\)$/);
  await h.go({ started: '1=session_l' });
  const look = (n, found, evidence) => h.notes.get(n).push({ id: 3, ...me, body: require('../src/answers.js').marked(rule.lookRecord({ by: 'session:l', body: h.issues.get(n).body, found, evidence })), created_at: ago(10) });
  look(1, 'fix', 'D2 names no limit: 100 or none.');
  look(2, 'nothing', 'Each file is there.');
  assert.match(h.notes.get(1)[0].body, /something overtook it, it has a gap, or its text does not tell the person what they decide\.\n\nD2 names no limit/);
  look(3, 'fix', 'D1 has no unit.');
  h.notes.get(3).unshift({ id: 1, user: { login: 'github-actions[bot]' }, author_association: 'NONE', body: require('../src/template/bless.js').record({ tab: 'input', act: 'send-back', by: 'tool', body: 'x', text: 'a gap' }), created_at: ago(20) });
  const next = await h.go();
  assert.match(next.did.join('\n'), /^ER1\.4 \(#1\): its design goes back to a worker with the remark of the second look\.$/m);
  assert.ok(!/#[23]: its design/.test(next.did.join('\n')), 'the second time the person decides, with the remark on the issue');
  assert.deepStrictEqual(next.start.map((x) => [x.card, x.why]), [[4, 'a second look at 1 design(s) before the person reads them: ER1.4 (#4)'], [1, 'no run takes it now, so a session does']]);
  assert.ok(!next.tell.some((t) => /^#[23]/.test(t)), next.tell.join('\n'));
  assert.deepStrictEqual((await hub([[1, ['se:wait-input'], { min: 30 }]], { settings: { visible: 'README.md' } }).go()).start, [], 'the setting switches it off');
});

test('R5.h, R5.aa: a design that a comment says it replaces goes to a worker, who brings it into the text: no yes covers a comment', async () => {
  const me = { user: { login: 'person' }, author_association: 'OWNER' };
  const find = { id: 9, ...me, body: `${require('../src/answers.js').FIND}agent:\n\nThis text replaces the design above. A bless holds for this text.`, created_at: ago(10) };
  const h = hub([[1, ['se:wait-input'], { min: 10, comments: [find] }], [2, ['se:wait-input', 'se:parked'], { min: 10, comments: [{ ...find }] }]], { settings: { visible: 'README.md', design_look: 'on' } });
  const r = await h.go();
  assert.match(last(h, 1), /A comment says that it replaces the design, and no yes covers a comment\. Bring what it says into the text/);
  assert.ok(h.writes.includes('POST issues/1/labels'), h.writes.join());
  assert.ok(r.tell.some((t) => /#1.*a comment says that it replaces the design/.test(t)), r.tell.join('\n'));
  assert.deepStrictEqual(h.writes.filter((w) => /issues\/2\//.test(w)), [], 'a parked one is the person\'s');
});

test('R5.aa: a design that nobody would notice and that is weak goes back to a worker with the remark; the second time it is the integrator\'s, and the person hears of neither', async () => {
  const rule = require('../src/design-rule.js');
  const CLOSE = '--' + '>';
  const me = { user: { login: 'person' }, author_association: 'OWNER' };
  const body = issue(0, []).body.replace(/\n## Implementation[\s\S]*$/, '\n').replace(/^\| OP1 .*\n/m, '').replace('refs:', 'noticed: nothing\nrefs:');
  const look = { id: 3, ...me, body: rule.lookRecord({ by: 'session:l', body, found: 'fix', evidence: 'The name x2 says nothing; total would.' }), created_at: ago(10) };
  const back = { id: 4, user: { login: 'github-actions[bot]' }, author_association: 'NONE', body: require('../src/template/bless.js').record({ tab: 'input', act: 'send-back', by: 'tool', body, text: 'weak' }), created_at: ago(20) };
  const at = (more) => { const h = hub([[1, ['se:wait-input'], { comments: [{ id: 1, ...me, body: `Claimed by it (design).\n\n<!-- flow:claim {"owner":"session:author"} ${CLOSE}`, created_at: ago(90) }, { id: 2, ...me, body: 'Handed in (wait-input).', created_at: ago(80) }, ...more, look] }]], { settings: { visible: 'README.md' } }); h.issues.get(1).body = body; return h; };
  const ctx = { rule: { unserved: () => '', hasCode: () => false } };
  const once = at([]);
  const r = await once.go(ctx);
  assert.deepStrictEqual([once.writes.filter((w) => /comments|labels$/.test(w)), r.start.map((x) => x.card), r.released], [['POST issues/1/comments', 'POST issues/1/labels'], [1], []]);
  assert.match(r.did.join(), /ER1\.4 \(#1\): its design goes back to a worker with the remark/);
  const twice = at([back]);
  const s = await twice.go(ctx);
  assert.deepStrictEqual([twice.writes, s.tell, s.released.map((x) => x.card)], [[], [], [1]]);
  assert.match(s.released[0].why, /weak once more.*total would/);
  assert.match((await twice.go({ ...ctx, again: '1' })).did.join(), /goes back to a worker/);
});

test('R7.d: a project that said it has no sign-in hears no word about the closed API box', async () => {
  const h = hub([[1, []]], { settings: { batch: 'off' }, api: null });
  const r = await h.go({ wrote: { sign_in: false, at: ago(30) } });
  assert.deepStrictEqual([r.start.map((x) => x.card), r.tell], [[1], []]);
});

test('R5.aa: a second look that leaves no word is asked for twice, then the person hears it', async () => {
  const CLOSE = '--' + '>';
  const h = hub([[1, ['se:wait-input'], { comments: [{ id: 1, body: `Claimed by it (design).\n\n<!-- flow:claim {"owner":"session:author"} ${CLOSE}`, user: { login: 'p' }, author_association: 'OWNER', created_at: ago(90) }, { id: 2, body: 'Handed in (wait-input).', user: { login: 'p' }, author_association: 'OWNER', created_at: ago(80) }] }]], { settings: { visible: 'README.md' } });
  h.issues.get(1).body = issue(0, []).body.replace(/\n## Implementation[\s\S]*$/, '\n').replace(/^\| OP1 .*\n/m, '').replace('refs:', 'noticed: nothing\nrefs:');
  const go = (min, o) => h.go({ rule: { unserved: () => '', hasCode: () => false }, now: () => NOW + min * 60000, ...o });
  assert.strictEqual((await go(0)).start.length, 1);
  assert.strictEqual((await go(1, { started: '1=session_a' })).start.length, 0);
  assert.strictEqual((await go(40)).start.length, 1, 'half an hour later another one');
  await go(41, { started: '1=session_b' });
  const last = await go(80);
  assert.deepStrictEqual(last.start, []);
  assert.ok(last.tell.some((t) => /two sessions were to look at it and left no word/.test(t)), last.tell.join('\n'));
});

test('R6.g: a call that was cut comes again with the same words: no run and no merge starts twice, no worker is named twice, and what nobody heard is said again', async () => {
  const back = { id: 5, body: 'Released: no access (session:session_x). The card is back in its queue.', user: { login: 'me' }, author_association: 'OWNER', created_at: ago(5) };
  const h = hub([[1, ['se:accepted']], [2, []], [3, HARD], [4, HARD, { comments: [back] }]], { settings: { merge: 'on', batch: 'off' }, api: true });
  // GitHub is slow to list what was started.
  const list = h.gh.runs;
  h.gh.runs = async (f) => (f === 'flow-merge.yml' ? [] : list(f));
  // The clock of a call that takes 70 s.
  const slow = () => { let n = 0; return { now: () => (n++ ? 70000 : 0) }; };
  const cut = await h.go({ clock: slow() });
  assert.deepStrictEqual(h.asked.map(([w]) => w), ['flow-merge.yml', 'flow-runner.yml']);
  const again = await h.go();
  assert.deepStrictEqual(h.asked.length, 2, 'nothing starts twice');
  assert.deepStrictEqual(again.start.map((x) => x.card), cut.start.map((x) => x.card), 'nobody heard of these, so nobody started them');
  assert.ok(cut.tell.length && again.tell.join() === cut.tell.join(), 'the words come again');
  assert.deepStrictEqual((await h.go()).tell, [], 'and then no more');
  // The integrator says twice what it started and what has ended.
  const words = { started: '3=session_a' };
  await h.go(words);
  assert.deepStrictEqual((await h.go(words)).start, []);
  await h.go({ ended: '3=session_a' });
  const twice = await h.go({ ended: '3=session_a' });
  assert.deepStrictEqual([twice.released.map((x) => x.card), twice.start.map((x) => x.card)], [[4], [3]], 'one end counts once');
});

test('R6.g: a call never lasts as long as the check of the sign-in: the next call hears it', async () => {
  const h = hub([[1, []], [2, HARD]], { settings: { batch: 'off' }, api: null });
  const run = { id: 7000000, name: 'flow-runner #1 sign-in dry run', status: 'queued', created_at: ago(0) };
  h.gh.run = async () => run;
  const r = await h.go();
  assert.deepStrictEqual([r.start.map((x) => x.card), h.asked.length], [[2], 1]);
  assert.match(r.waits, /^1 card\(s\) wait until the check of the sign-in/);
  assert.match(r.then, /call round with started .*, wait: it answers within a minute/);
  const still = await h.go({ wait: true, clock: (() => { let t = 0; return { now: () => t, sleep: async (s) => { t += s * 1000; } }; })() });
  assert.match(still.did[0], /^the check of the sign-in is still waiting to start/);
  // It never starts: after start_check_min the sessions take the card.
  assert.deepStrictEqual((await h.go({ now: () => NOW + 4 * 60000, started: '2=session_b' })).start.map((x) => x.card), [1]);
  assert.strictEqual(h.asked.length, 1, 'one check');
});

test('R6.g: a session that stays silent asks for no round after round', async () => {
  const h = hub([[1, ['se:design'], { min: 600, comments: [claimed('session:session_a')] }]]);
  assert.strictEqual((await h.go()).then, 'Look at the sessions of "look". Then call round with ended (each one that has ended, the same way). Has none ended? Go on with your timer: no worker of yours is at work.');
});

test('R7.d: a token that may not read what the runs say ends no round: sessions take the cards, and the person hears how to say it', async () => {
  const mute = Object.assign(new Error('GitHub answers 403: Resource not accessible by personal access token'), { status: 403 });
  const h = hub([[1, []]], { settings: { batch: 'off' }, api: null, runs: [dry(41, 90)], mute });
  const r = await h.go();
  assert.deepStrictEqual([h.asked, r.start.map((x) => x.card)], [[], [1]], 'a dry run would tell it nothing either');
  assert.match(r.tell.join('\n'), /nobody knows whether it has a sign-in, .*403.*remedy: .*--sign-in yes, or no/);
  await h.go({ wrote: { sign_in: true, at: ago(30) } });
  assert.strictEqual(h.asked.length, 1, 'what setup wrote counts');
  // No run is there yet: the first dry run gives no answer that this token may read.
  const first = hub([[1, []]], { settings: { batch: 'off' }, api: null, says: 'signed-in', mute });
  assert.deepStrictEqual((await first.go()).start.map((x) => x.card), [1]);
  const down = hub([[1, []]], { settings: { batch: 'off' }, api: null, runs: [dry(41, 90)], mute: Object.assign(new Error('no answer'), { passing: true }) });
  assert.deepStrictEqual((await down.go()).start.map((x) => x.card), [1]);
});

test('R6.g: what the call names is kept before the first question to GitHub, so a rate limit loses no session and no word', async () => {
  const back = { id: 5, body: 'Released: the push asks for too much (session:session_a). The card is back in its queue.', user: { login: 'me' }, author_association: 'OWNER', created_at: ago(5) };
  const h = hub([[1, HARD], [2, HARD, { comments: [back] }]]);
  assert.deepStrictEqual((await h.go()).start.map((x) => x.card), [1]);
  const limit = async () => { throw Object.assign(new Error('rate limit'), { passing: true }); };
  await assert.rejects(h.go({ started: '1=session_a', again: '2', deps: { claimOf: limit, watchdog: limit, read: limit } }), /rate limit/);
  assert.deepStrictEqual((await h.go()).start.map((x) => x.card), [2], 'no second worker on card 1, and card 2 may start');
});

test('R6.g: two sessions that end on a card with no claim are enough: the card is named, until somebody says that the cause is gone', async () => {
  const h = hub([[1, HARD]]);
  await h.go();
  assert.deepStrictEqual((await h.go({ ended: '1=session_a' })).start.map((x) => x.card), [1], 'one may be an accident');
  assert.deepStrictEqual((await h.go({ ended: '1=session_a' })).start.map((x) => x.card), [1], 'the same one counts once');
  const r = await h.go({ started: '1=session_b', ended: '1=session_b' });
  assert.deepStrictEqual([r.start, r.released.map((x) => x.card)], [[], [1]]);
  assert.match(r.tell.join('\n'), /ER1\.4 \(#1\) starts no more by itself: 2 sessions started on it and ended with no claim \(session_a, session_b\)/);
  assert.deepStrictEqual((await h.go()).start, [], 'it stays so');
  assert.deepStrictEqual((await h.go({ again: '1' })).start.map((x) => x.card), [1]);
  assert.deepStrictEqual((await h.go({ ended: '1=session_c' })).start.map((x) => x.card), [1], 'the count is new');
});

// ---------- two builds, one file ----------

const { sameFiles } = require('../src/same-files.js');
const inFiles = (where) => issue(0, []).body.replace(/^where: .*$/m, `where: ${where}`);

test('R6.h: two issues with a blessed design that name the same file, and neither waits for the other, are a pair; a folder and a shared file are none', () => {
  const mk = (n, where, o = {}) => card.fromIssue(issue(n, [o.state || 'se:input-blessed'], { body: inFiles(where) }), { repo: o.repo || 'o/r', blockedBy: o.by });
  const of = (cards, shared) => sameFiles(plan.build(cards, { repo: 'o/r' }), shared).map((m) => `${m.repo}: ${m.file} ${m.pair.join(' ')}`);
  const [a, b] = ['[src/a.js, test/, src/list.js]', '["o/r: src/a.js (new)", test/, src/list.js]'];
  assert.deepStrictEqual(of([mk(1, a), mk(2, b)], ['src/list.js']), ['o/r: src/a.js o/r#1 o/r#2']);
  assert.deepStrictEqual(of([mk(1, a), mk(2, b)]).length, 2);
  assert.deepStrictEqual(of([mk(1, a), mk(3, '[x/]', { by: [1] }), mk(2, b, { by: [3] })]), [], 'one waits for the other through a third');
  assert.deepStrictEqual(of([mk(1, a), mk(2, b, { state: 'se:wait-input' })]), [], 'its design has no yes yet');
  assert.deepStrictEqual(sameFiles(plan.build([mk(1, '[src/old.js]'), mk(2, '[src/new.js]')], { repo: 'o/r' }), [], new Map([['src/old.js', ['src/new.js']]])).map((m) => m.file), ['src/new.js'], 'one names the file as it was called before');
  assert.deepStrictEqual(of([mk(1, '["x/y: src/a.js"]'), mk(2, '[src/a.js]', { repo: 'x/y' }), mk(3, '[src/a.js]')]), ['x/y: src/a.js o/r#1 x/y#2'], 'a file is one of its repository');
});

test('R6.h, R6.g: a round names two builds that change the same file, once, and starts the second one in a later round', async () => {
  const me = { user: { login: 'person' }, author_association: 'OWNER' };
  const body = inFiles('["src/a.js (new)", src/list.js]');
  const yes = () => ({ comments: [{ id: 9, ...me, body: bless.record({ tab: 'input', act: 'bless', body }), created_at: ago(1) }] });
  const h = hub([[12, [...HARD, 'se:input-blessed'], yes()], [15, [...HARD, 'se:input-blessed'], yes()], [16, HARD]], { settings: { max_workers: 3, shared_files: ['src/list.js'], bless_frees: 'off' } });
  for (const n of [12, 15]) h.issues.get(n).body = body;
  const first = await h.go();
  assert.deepStrictEqual(first.start.map((x) => x.card), [12, 16]);
  assert.deepStrictEqual(first.tell.filter((t) => /both change/.test(t)), ['ER1.4 (#12) and ER1.4 (#15) both change src/a.js, and neither waits for the other. A link between the two issues ends this message.']);
  assert.match(first.waits, /1 build\(s\) wait for a later round.*#15/);
  // The first one has started: the second goes too, and nobody hears it again.
  const next = await h.go({ started: '12=session_a 16=session_b' });
  assert.deepStrictEqual(next.start.map((x) => x.card), [15]);
  assert.deepStrictEqual(next.tell.filter((t) => /both change/.test(t)), []);
});

test('R6.h: two builds of one file meet also where one names it as it was called before a move', async () => {
  const me = { user: { login: 'person' }, author_association: 'OWNER' };
  const bodies = { 12: inFiles('[src/old.js, "src/made.js (new)"]'), 15: inFiles('[src/new.js]') };
  const yes = (n) => ({ comments: [{ id: 9, ...me, body: bless.record({ tab: 'input', act: 'bless', body: bodies[n] }), created_at: ago(1) }] });
  const h = hub([[12, [...HARD, 'se:input-blessed'], yes(12)], [15, [...HARD, 'se:input-blessed'], yes(15)]], { settings: { max_workers: 3, bless_frees: 'off' } });
  for (const n of [12, 15]) h.issues.get(n).body = bodies[n];
  const asked = [];
  h.gh.api = ((api) => async (m, p) => {
    if (/git\/trees|\/commits/.test(p)) asked.push(p.replace(/^repos\/[^/]+\/[^/]+\//, '').replace(/since=[^&]*/, 'since='));
    if (/git\/trees/.test(p)) return { tree: [{ path: 'src/new.js' }] };
    if (/commits\?.*old\.js/.test(p)) return [{ sha: 'm0ve' }];
    if (/commits\/m0ve/.test(p)) return { files: [{ status: 'renamed', filename: 'src/new.js', previous_filename: 'src/old.js' }] };
    return api(m, p);
  })(h.gh.api);
  const r = await h.go();
  assert.deepStrictEqual(r.tell.filter((t) => /both change/.test(t)), ['ER1.4 (#12) and ER1.4 (#15) both change src/new.js, and neither waits for the other. A link between the two issues ends this message.']);
  assert.deepStrictEqual(asked.filter((p) => /path=/.test(p)).length, 2, 'the old name, and the new file that is not there yet: ' + asked);
});

// ---------- what the person hears on the issue ----------

const said = require('../src/said.js');
const OWNER = { user: { login: 'person' }, author_association: 'OWNER' };
const blessed = (b) => ({ ...OWNER, id: 41, created_at: ago(30), body: bless.record({ tab: 'input', act: 'bless', body: b }) });
const words = (body, id = 42) => ({ ...OWNER, id, created_at: ago(20), body });
const last = (h, n) => h.notes.get(n)[h.notes.get(n).length - 1].body;

test('R5.af, R6.g: a yes that has no effect yet says so on its issue, once, and names what waits for the person', async () => {
  const b = issue(0, []).body;
  const h = hub([[1, ['se:input-blessed'], { on: [2, 3], comments: [blessed(b)] }], [2, ['se:wait-input']], [3, ['se:build'], { comments: [claimed('session:session_w')] }], [4, ['se:input-blessed', ...HARD], { comments: [blessed(b)] }]]);
  await h.go();
  assert.match(last(h, 1), /^Your yes stands, and nothing starts yet: this issue waits for #2, #3, and starts by itself after them\. #2 waits for you\./);
  assert.deepStrictEqual(h.writes.filter((w) => /comments/.test(w)), ['POST issues/1/comments'], 'an issue that starts says nothing');
  await h.go();
  assert.strictEqual(h.notes.get(1).length, 2, 'once for each yes');
});

test('R5.af, R6.g: a comment of the person on an issue that waits for them is work: one session answers, and the round asks no more', async () => {
  const at = (n) => [n, ['se:wait-input'], { comments: [words('Can the form also show who owns it?')] }];
  const h = hub([at(5), at(6), [7, ['se:wait-input'], { comments: [words('By an agent.\n\n_Generated by [Claude Code](https://claude.ai/code)_')] }], [8, ['se:wait-input', 'se:parked'], { comments: [words('Later.')] }]]);
  const first = await h.go();
  assert.deepStrictEqual(first.start.map((x) => [x.card, x.title, x.model]), [[5, 'worker o/r#5 (answer)', require('../src/model.js').TIERS.sonnet]]);
  assert.match(first.start[0].prompt, /cards 5, 6:[\s\S]*mcp__flow__reply/);
  assert.deepStrictEqual((await h.go({ started: '5=session_a' })).start, [], 'it is on its way');
  h.notes.get(5).push({ ...words(`${said.ANSWER}yes.\n\n<!-- flow:tool -->`, 50) });
  assert.deepStrictEqual((await h.go()).archive, [], 'one is still open');
  h.notes.get(6).push({ ...words(`${said.ANSWER}no.\n\n<!-- flow:tool -->`, 51) });
  const done = await h.go();
  assert.match(done.archive[0].why, /its answer is over: /);
  assert.deepStrictEqual(done.start, []);
});

test('R5.af, R5.y: with the setting provisional on, the round starts no build of an issue whose worker asked the person, and one again after their answer', async () => {
  const b = issue(0, []).body;
  const q = { ...OWNER, id: 43, created_at: ago(10), body: 'Waits for you: May the old branch go? I propose: yes.\n\n<!-- flow:tool -->' };
  const h = hub([[1, ['se:wait-input'], { comments: [blessed(b), q] }], [2, ['se:wait-input'], { comments: [] }]], { settings: { provisional: 'on' } });
  assert.deepStrictEqual((await h.go()).start.map((x) => x.card), [2]);
  assert.doesNotMatch((await h.go()).tell.join('\n'), /#1/);
  h.notes.get(1).push({ ...blessed(b), id: 44, created_at: ago(1) });
  h.issues.get(1).labels = h.issues.get(2).labels.map((l) => (l.name === 'se:wait-input' ? { name: 'se:input-blessed' } : l));
  assert.deepStrictEqual((await h.go({ started: '2=session_b' })).start.map((x) => x.card), [1]);
});

test('R5.af, R6.g: the notes of a yes to an output are shown by the round and answered by a session, also after the merge has closed the issue', async () => {
  const b = issue(0, []).body;
  const noted = (tab, notes) => ({ ...OWNER, id: 60, created_at: ago(20), body: bless.record({ tab, act: 'bless', body: b, notes }) });
  const h = hub([[5, ['se:output-blessed'], { comments: [noted('output', { M1: 'Write a ticket on how we do better.', CH4: 'I do not like this list.' })] }], [6, ['se:input-blessed', ...HARD], { comments: [noted('input', { D1: 'Shorter.' })] }]], { lists: true });
  const first = await h.go();
  assert.match(first.did.join('\n'), /^ER1\.4 \(#5\) is blessed, with 2 notes: M1 "Write a ticket on how we do better\."; CH4 "I do not like this list\."\. A session answers: a note that asks for something becomes an issue of its own\.$/m);
  assert.deepStrictEqual(first.start.filter((x) => /answer/.test(x.title)).map((x) => x.card), [5]);
  assert.match(first.start.find((x) => x.card === 5).prompt, /For each note: does it ask for something.*mcp__flow__new puts it in as an issue of its own, which quotes the note/);
  h.issues.get(5).state = 'closed';
  const next = await h.go({ started: '5=session_a' });
  assert.deepStrictEqual([next.archive, next.did.filter((l) => /with 2 notes/.test(l))], [[], []], 'it is on its way, and said once');
  h.notes.get(5).push({ ...words(`${said.ANSWER}M1 is #12, CH4 is #13.\n\n<!-- flow:tool -->`, 61) });
  assert.match((await h.go()).archive[0].why, /its answer is over: /);
});

test('R5.af: a session that left no answer is followed by one more, then the person hears it', async () => {
  const h = hub([[5, ['se:wait-input'], { comments: [words('Why so?')] }]]);
  let t = NOW;
  const go = (o) => h.go({ now: () => t, ...o });
  for (const id of ['session_a', 'session_b']) {
    assert.strictEqual((await go()).start.length, 1);
    await go({ started: `5=${id}` });
    t += 40 * 60000;
  }
  const r = await go();
  assert.deepStrictEqual(r.start, []);
  assert.match(r.tell.join('\n'), /ER1\.4 \(#5\): your comment has no answer: two sessions/);
});

test('R5.af, R6.e: the last round of an integrator says on the issue that the person reads next that nobody looks any more, and only where it finds no work', async () => {
  const h = hub([[1, ['se:wait-input']], [2, ['se:wait-input', 'se:parked']]]);
  const r = await h.go({ last: true });
  assert.strictEqual(r.then, 'Close down, as your last step says.');
  assert.match(last(h, 1), /^Nobody looks here now: [\s\S]*You can go on answering[\s\S]*"go on"/);
  await h.go({ last: true });
  assert.strictEqual(h.notes.get(1).length, 1, 'one word is enough while nothing else was said');
  const busy = hub([[1, ['se:wait-input']], [3, HARD]]);
  const b = await busy.go({ last: true });
  assert.strictEqual(b.start.length, 1);
  assert.deepStrictEqual(busy.writes, []);
  assert.doesNotMatch(b.then, /Close down/);
});

test('R5.af: a note with a yes is answered also where the merge took the issue before any round saw the yes', async () => {
  const h = hub([[5, ['se:wait-output'], { comments: [] }]], { lists: true });
  await h.go();
  const b = h.issues.get(5).body;
  h.notes.get(5).push({ ...OWNER, id: 60, created_at: ago(1), body: bless.record({ tab: 'output', act: 'bless', body: b, notes: { M1: 'Write a ticket.' } }) });
  h.issues.get(5).state = 'closed';
  assert.deepStrictEqual((await h.go()).start.filter((x) => /answer/.test(x.title)).map((x) => x.card), [5]);
});

// A made-up project with something in every kind. 1: its run is dead. 2: a design that the rule lets start. 3: a blessed result. 4 and 5: designs, 6: a build.
// 7: a design that a second agent has yet to read. 8: a comment of the person. 9: its batch is out. 10: an answer that was cut short.
function everyKind(o = {}) {
  const rule = require('../src/design-rule.js');
  const good = issue(0, []).body; const body = good.slice(0, good.indexOf('## Implementation')).replace(/^\| OP1 .*\n/m, '').replace('refs:', 'noticed: nothing\nrefs:');
  const me = { user: { login: 'person' }, author_association: 'OWNER' };
  const wrote = [{ id: 1, ...me, body: `Claimed by it (design).\n\n<!-- flow:claim {"owner":"session:author"} --` + '>', created_at: ago(40) }, { id: 2, ...me, body: 'Handed in (wait-input).', created_at: ago(30) }];
  const yes = (text) => ({ id: 9, ...me, body: bless.record({ tab: 'input', act: 'bless', body: text }), created_at: ago(20) });
  const h = hub([
    [1, ['se:design', 'se:runner'], { comments: [claimed('run:77/1')] }],
    [2, ['se:wait-input'], { comments: [...wrote, { id: 3, ...me, body: require('../src/answers.js').marked(rule.lookRecord({ by: 'session:l', body: body.replace('id: ER1.4', 'id: ER2.4'), found: 'nothing', evidence: 'Only the log module.' })), created_at: ago(10) }] }],
    [3, ['se:output-blessed']], [4, []], [5, HARD], [6, ['se:input-blessed'], { comments: [yes(good)] }],
    [7, ['se:wait-input'], { comments: wrote.map((x) => ({ ...x })) }],
    [8, ['se:wait-input'], { min: 5, comments: [{ id: 4, ...me, body: 'Why two?', created_at: ago(5) }] }],
    [9, ['se:design', 'se:runner'], { comments: [claimed('run:31/1')] }],
    [10, ['se:wait-input', 'se:input-blessed'], { comments: [yes(good)] }],
  ], { api: true, lists: true, sweeps: [{ id: 31, name: 'flow-sweep 9', status: 'completed', conclusion: 'success', created_at: ago(400) }], ...o, settings: { merge: 'on', visible: 'README.md', max_workers: 4, ...o.settings } });
  // The groups are apart: a mark of the person counts for its whole group.
  for (const n of [2, 7]) Object.assign(h.issues.get(n), { title: `ER${n}.4 A card`, body: body.replace('id: ER1.4', `id: ER${n}.4`) });
  h.events = labelled([['se:wait-input', 60], ['se:input-blessed', 20]]);
  return { ...h, full: (more) => h.go({ rule: { unserved: () => '', hasCode: () => false }, ...more }) };
}
const begun = (h, r) => ({ starts: h.asked.filter(([w]) => w !== 'flow-merge.yml'), sessions: r.start.map((x) => [x.card, x.title, x.model]) });

test('R6.g: a round with free does each step that starts no work, starts nothing else, and says what it left out; the full round after it starts what it would have', async () => {
  const plain = everyKind();
  const first = await plain.full(), want = begun(plain, first);
  assert.ok(want.starts.length > 1 && want.sessions.length > 1, 'the full round has something to start: ' + JSON.stringify(want));
  const h = everyKind();
  const r = await h.full({ free: true });
  assert.deepStrictEqual(h.asked, [['flow-merge.yml', {}]], 'the merge of what has its yes, and nothing else');
  assert.deepStrictEqual(r.start, []);
  const did = r.did.join('\n');
  for (const x of [/\(#1\)/, /\(#2\): its design starts by the rule/, /\(#10\): the answer of the person .* was cut short/, /Started flow-merge\. It merges what the person blessed, .*\(#3\)/]) assert.match(did, x);
  // What it left out is what the full round starts.
  const out = r.left_out;
  assert.deepStrictEqual(out.batch_out, [9]);
  assert.deepStrictEqual([out.looks, out.answers], [[7], [8]]);
  assert.deepStrictEqual(out.sessions, want.sessions.filter(([, t]) => !/\(/.test(t)).map(([n]) => n));
  const runs = want.starts.filter(([, i]) => i.card).map(([, i]) => Number(i.card)), batch = want.starts.filter(([w, i]) => w === 'flow-sweep.yml' && !i.resume).flatMap(([, i]) => i.cards.split(' ').map(Number));
  assert.deepStrictEqual([out.runs, out.batch], [runs, batch]);
  assert.match(r.waits, /^This round started no work\. A full round would start now: .*A batch is out, for ER1\.4 \(#9\)/);
  assert.match(r.then, /^Then call round with wait, free: it answers within a minute/);
  assert.strictEqual(r.idle, false);
  assert.match(first.waits, new RegExp(`^${out.later} more card`), 'as many wait for a place');
  // The next one, once the merge is over: it waits for no start that never comes, and calls for no full round.
  assert.match((await h.full({ free: true, now: () => NOW + 5 * 60000 })).then, /^flow-merge works on GitHub by itself, .*"flow-merge is on its way: ask for a round with free\."/);
  h.asked.length = 0;
  assert.deepStrictEqual(begun(h, await h.full()), want, 'nothing that it kept spoils the full round');
});

test('R6.g: a round with free names the batch that a full round would pay for, and leaves its issues free for it', async () => {
  const h = hub(Array.from({ length: 12 }, (_, i) => [i + 1, []]), { api: true });
  const r = await h.go({ free: true });
  assert.deepStrictEqual([h.asked, h.writes], [[], []]);
  assert.ok(r.left_out.batch.length > 10);
  assert.match(r.waits, /would start now: \d+ issue\(s\) in a paid batch: .* and \d+ more\.$/);
  await h.go();
  assert.deepStrictEqual(h.asked, [['flow-sweep.yml', { cards: r.left_out.batch.join(' ') }]]);
});

test('R6.g: a round with free sends nobody into a loop, asks for no sign-in, and is no last round', async () => {
  const h = hub([[1, []], [2, HARD]], { settings: { batch: 'off' }, api: null, says: 'signed-in' });
  const r = await h.go({ free: true });
  assert.deepStrictEqual([h.asked, h.writes, r.start], [[], [], []]);
  assert.deepStrictEqual([r.left_out.sessions, r.left_out.sign_in], [[2], [1]]);
  assert.match(r.waits, /first ask whether the runs have a sign-in, for 1 issue\(s\): ER1\.4 \(#1\)/);
  assert.strictEqual(r.then, 'Your next round is with free too, until work may start again. No worker of yours is at work: end your turn, and set no timer.');
  assert.strictEqual(checks(h).length, 0);
  await assert.rejects(h.go({ free: true, last: true }), /free and last.*expected.*remedy: /s);
  assert.deepStrictEqual((await h.go()).start.map((x) => x.card), [2], 'the full round is as ever');
  assert.strictEqual(checks(h).length, 1);
  assert.strictEqual((await hub([]).go({ free: true })).waits, 'This round started no work, and a full round would start none now.');
  assert.strictEqual((await hub([]).go()).left_out, undefined, 'a full round leaves nothing out');
  const { tool } = require('../src/commands/round.js');
  assert.deepStrictEqual(tool.args({ free: true }), ['--free']);
});

test('R5.o, R6.g: a round names the blessed outputs that wait for the test of merge_test in one line, for the integrator and not for the person; with no setting it says nothing of it', async () => {
  const { testMark, UNTESTED } = require('../src/merge.js');
  const BASE = 'b'.repeat(40);
  const by = (body) => ({ id: 9, body, user: { login: 'person' }, author_association: 'OWNER', created_at: ago(30) });
  const test1 = (base) => by(`${testMark({ base, tree: 't', command: 'npm run near', green: true, code: 0 })}Tested.`);
  const merges = [{ id: 71, status: 'completed', conclusion: 'success', created_at: ago(10) }];
  const make = (settings) => {
    const h = hub([[1, ['se:output-blessed']], [2, ['se:output-blessed'], { comments: [test1(BASE)] }], [3, ['se:output-blessed'], { comments: [test1('a'.repeat(40))] }], [4, ['se:output-blessed'], { on: [1] }], [5, ['se:wait-output']]], { merges, settings: { merge: 'on', ...settings } });
    const { notes } = require('../src/node/runner/merge.js');
    const lines = notes([{ card: 1, why: `${UNTESTED}: nobody has run it; remedy: x` }], '');
    h.gh.annotations = async () => lines.map((l) => { const m = /^::notice title=([\w-]+)::(.*)$/.exec(l); return { title: m[1], message: m[2] }; });
    h.gh.api = ((api) => async (m, p) => (/git\/ref\/heads\/main$/.test(p) ? { object: { sha: BASE } } : /compare/.test(p) ? { files: [] } : api(m, p)))(h.gh.api);
    return h;
  };
  const r = await make({ merge_test: 'npm run near' }).go();
  const named = r.did.filter((x) => /waiting for the test/.test(x));
  assert.strictEqual(named.length, 1, r.did.join('\n'));
  assert.match(named[0], /#1\).*#3\)\. .*node flow\.html tested <card>/);
  assert.doesNotMatch(named[0], /#[245]\b/);
  assert.match(r.then, /Run the test of one issue/);
  assert.strictEqual(r.idle, false);
  assert.doesNotMatch(r.tell.join('\n'), /waits for its test/);
  const none = await make({}).go();
  assert.doesNotMatch([...none.did, none.then].join('\n'), /[Tt]he test/);
});

// ---------- the setting judgement ----------

test('R5.o, R6.g: judgement on: the round starts one agent for the results that the merge left to it, never the person\'s word for it, and tells the integrator what is theirs', async () => {
  const merge = require('../src/merge.js'), rule = require('../src/design-rule.js'), answers = require('../src/answers.js'), { TIERS } = require('../src/model.js');
  const me = { user: { login: 'person' }, author_association: 'OWNER' };
  const sha = (n) => String(n).repeat(40);
  const handed = (n) => ({ id: 1, ...me, body: `Handed in (wait-output).${merge.headMark(sha(n))}`, created_at: ago(90) });
  const held = (kind, why) => ({ id: 2, ...me, body: answers.marked(`${kind}${why}`), created_at: ago(80) });
  const cards = () => [[1, ['se:wait-output'], { comments: [handed(1)] }], [2, ['se:wait-output'], { comments: [handed(2)] }], [3, ['se:wait-output'], { comments: [handed(3), held(merge.STUCK, 'reworked 3 times, and it still fails its check')] }],
    [4, ['se:output-blessed'], { comments: [handed(4), held(merge.HAND, 'let the tool merge')] }], [5, ['se:output-blessed'], { comments: [handed(5), held(merge.HAND, 'let the tool merge')] }]];
  const make = (settings) => {
    const h = hub(cards(), { settings: { merge: 'on', visible: 'README.md', ...settings }, merges: [{ id: 50, status: 'completed', conclusion: 'success', created_at: ago(20), run_started_at: ago(20), updated_at: ago(19) }] });
    h.gh.annotations = async (id) => (id === 50 ? [{ title: 'flow-left', message: [1, 2].map((n) => `#${n}: ${merge.READER}: a person may see what it changes: README.md`).join('\n') }] : []);
    for (const i of h.issues.values()) i.updated_at = ago(60);
    return h;
  };
  const h = make({ judgement: 'on' });
  const first = await h.go();
  assert.deepStrictEqual(first.start.map((x) => [x.card, x.title, x.model]), [[1, 'worker o/r#1 (second look at a result)', TIERS.sonnet]]);
  assert.match(first.start[0].prompt, /For each of the cards 1, 2:[\s\S]*mcp__flow__look[\s\S]*never their yes[\s\S]*session_boss/);
  assert.deepStrictEqual(first.released.map((x) => [x.card, /waits for you, and not for the person: reworked 3 times/.test(x.why)]), [[3, true]]);
  const click = first.tell.filter((t) => /Only you can do this in GitHub/.test(t));
  assert.ok(click.length === 1 && /let the tool merge\. It holds up .*#4.*#5/.test(click[0]), 'once for the project, and not for each issue');
  assert.ok(!first.tell.some((t) => /#[123]\b/.test(t)), first.tell.join('\n'));
  assert.deepStrictEqual((await h.go({ started: '1=session_r' })).start, [], 'one session at a time');
  for (const n of [1, 2]) h.notes.get(n).push({ id: 9, ...me, body: answers.marked(rule.lookRecord({ by: 'session:r', body: h.issues.get(n).body, head: sha(n), found: 'nothing', evidence: 'As the design says.', changed: 'README.md' })), created_at: ago(1) });
  const next = await h.go();
  assert.deepStrictEqual([next.start, next.archive.map((x) => x.session)], [[], ['session_r']]);
  assert.match(next.archive[0].why, /its reading of a result is over/);
  // What waits for the integrator starts again by their word alone.
  const more = await h.go({ again: '3 4' });
  assert.match(last(h, 3), /"by":"tool"[\s\S]*The integrator asks for one more try: reworked 3 times[\s\S]*no answer of the person/);
  assert.match(last(h, 4), /^Once more: the merge looks again\./);
  assert.ok(!more.released.some((x) => x.card === 3));
  // Off: the same issues, and nothing of it.
  const off = make({});
  const r = await off.go();
  assert.deepStrictEqual([r.start, r.released, off.writes], [[], [], []]);
});

test('R5.o: judgement on: after two reworks a stronger worker gets the result', async () => {
  const bot = { user: { login: 'github-actions[bot]' }, author_association: 'NONE' };
  const at = async (k, judgement) => {
    const h = hub([[1, ['se:sent-back'], { comments: [] }]], { settings: { batch: 'off', judgement }, api: null });
    const { body } = h.issues.get(1);
    for (let i = 0; i < k; i += 1) h.notes.get(1).push({ id: i + 1, ...bot, body: require('../src/template/bless.js').record({ tab: 'output', act: 'send-back', by: 'tool', body, text: 'red' }), created_at: ago(90 - i) });
    return (await h.go({ wrote: { sign_in: false, at: ago(30) } })).start[0].model;
  };
  const [two, three, off] = [await at(2, 'on'), await at(3, 'on'), await at(3, 'off')];
  assert.strictEqual(two, off);
  assert.notStrictEqual(three, two);
});
