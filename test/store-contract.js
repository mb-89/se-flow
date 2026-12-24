// What each store of issues must do (SPEC R10.a): one set of cases, for every adapter in the same way. test/store.test.js runs them in node, and
// test/page/store.cjs in a browser. So nothing here is node's.
//
//   cases: [{ name, run(place) }]
//   place: { open(from) -> a store of its own on the same issues, as another tab or another program has it;
//            edit(n, text): another program writes this text of an issue, past the tool }
'use strict';
const answers = require('../src/answers.js');
const bless = require('../src/template/bless.js');
const { say } = require('../src/store/store.js');

const show = (x) => JSON.stringify(x);
function equal(got, want, what) { if (show(got) !== show(want)) throw new Error(`${what || 'equal'}: got ${show(got)}, want ${show(want)}`); }
function ok(x, what) { if (!x) throw new Error(`${what}: it does not hold`); }
async function refused(p, re, what) {
  let e = null;
  try { await p; } catch (x) { e = x; }
  if (!e) throw new Error(`${what}: nothing was refused`);
  if (!re.test(e.message)) throw new Error(`${what}: refused with "${e.message}", want ${re}`);
  return e;
}
async function until(f, what) {
  const end = Date.now() + 8000;
  while (Date.now() < end) { if (await f()) return; await new Promise((r) => { setTimeout(r, 20); }); }
  throw new Error(`${what}: not within 8 s`);
}

const issue = (number, more = {}) => ({ number, title: `Issue ${number}`, body: 'A text.\n', labels: ['se:package'], state: 'open', reason: null, blockedBy: [], comments: [], last: 0, version: null, ...more });
const put = async (store, ...list) => store.write(list);
const YES = (body) => bless.record({ tab: 'input', act: 'bless', body });
const TOOL = (body) => bless.record({ tab: 'output', act: 'bless', by: 'tool', body, text: 'By the rule.' });
// Reads, changes and writes again until nobody was faster.
async function change(store, n, f) {
  for (;;) {
    const i = await store.read(n);
    f(i);
    try { return (await store.write([i]))[0]; } catch (e) { if (!e.changed) throw e; }
  }
}

const TEXTS = {
  plain: 'One line', 'no line end': '# A\n\ntext', 'many line ends': 'text\n\n\n', empty: '', 'line ends of Windows': '---\r\nid: A1\r\n---\r\n# A1 X\r\n',
  'lines that look like the marks of the file': '%% text\n%% comment 1 | x | by y | from page\n%%%\n%\n %% x\n%%', 'a head of its own': 'issue: 9\nstate: closed\n', letters: 'ä 漢 😀 \u2028 \uFEFF end', tabs: '\t\0x',
};

const cases = [];
const it = (name, run) => cases.push({ name, run });

it('an issue comes back as it was written, byte for byte, in its text and its comments', async (p) => {
  const names = Object.keys(TEXTS);
  const a = await p.open('command');
  const list = names.map((k, x) => { const i = issue(x + 1, { title: `T: ${k}, "x" #1`, body: TEXTS[k], labels: ['b', 'a c'], blockedBy: x ? [1] : [] }); for (const t of names) say(i, TEXTS[t]); return i; });
  await a.write(list);
  const b = await p.open('command');
  for (const [x, k] of names.entries()) {
    const i = await b.read(x + 1);
    equal([i.title, i.body, i.labels, i.blockedBy, i.state], [list[x].title, TEXTS[k], ['b', 'a c'], x ? [1] : [], 'open'], k);
    equal(i.comments.map((c) => c.body), names.map((t) => TEXTS[t]), `the comments of ${k}`);
  }
});

it('a list has every issue in the order of the numbers, and an issue that is not there is null', async (p) => {
  const s = await p.open('command');
  equal(await s.list(), { issues: [], broken: [] });
  await put(s, issue(10), issue(2), issue(1));
  equal((await s.list()).issues.map((i) => i.number), [1, 2, 10]);
  equal((await s.list()).issues[1], await s.read(2), 'one way of reading is like the other');
  equal(await s.read(3), null);
});

it('what a caller does to an issue it read changes nothing until it is written', async (p) => {
  const s = await p.open('command');
  const mine = issue(1);
  const [i] = await put(s, mine);
  for (const x of [i, mine]) { x.title = 'Other'; x.labels.push('z'); say(x, 'y'); }
  const now = await s.read(1);
  equal([now.title, now.labels, now.comments], ['Issue 1', ['se:package'], []]);
});

it('a write goes in only where the issue is as it was read', async (p) => {
  const [a, b] = [await p.open('command'), await p.open('command')];
  await put(a, issue(1));
  const [x, y] = [await a.read(1), await b.read(1)];
  equal(x.version, y.version, 'two readers have one version');
  const [z] = await a.write([{ ...x, title: 'First' }]);
  ok(z.version !== x.version, 'a new text has a new version');
  const e = await refused(b.write([{ ...y, title: 'Second' }]), /#1 has changed since it was read, so nothing was written; expected .*; remedy: /, 'an old read');
  ok(e.changed, 'the caller can tell it from another refusal');
  equal((await b.read(1)).title, 'First');
  ok((await refused(b.write([issue(1)]), /has changed/, 'a new issue on a number that is taken')).changed, 'it is a change too');
  ok((await refused(b.write([{ ...y, number: 7 }]), /has changed/, 'an issue that is gone')).changed, 'it is a change too');
  // The same words again are a change: who read before does not know of it.
  await b.write([await b.read(1)]);
  await refused(a.write([z]), /has changed/, 'a write that changed no word');
});

it('several issues go in together, or none of them', async (p) => {
  const s = await p.open('command');
  const [one, two] = await put(s, issue(1), issue(2));
  await s.write([{ ...two, title: 'Newer' }]);
  await refused(s.write([{ ...one, title: 'Half' }, { ...two, title: 'Half' }, issue(3)]), /has changed/, 'one of them has changed');
  equal((await s.list()).issues.map((i) => i.title), ['Issue 1', 'Newer']);
  await refused(s.write([one, one]), /twice/, 'one issue twice');
});

it('nobody sees half of a write: an answer is there with what it moves, or not at all', async (p) => {
  const [page, other] = [await p.open('page'), await p.open('command')];
  await put(page, issue(1, { labels: ['wait'] }), issue(2, { labels: ['wait'] }));
  let end = false;
  const looks = [];
  const reads = (async () => { while (!end) { const { issues } = await other.list(); looks.push(issues.map((i) => `${i.labels}/${i.comments.length}`).join(' ')); await new Promise((r) => { setTimeout(r, 0); }); } })();
  for (let n = 1; n <= 10; n += 1) {
    const both = (await page.list()).issues;
    for (const i of both) { say(i, YES(i.body)); i.labels = [`moved-${n}`]; }
    await page.write(both);
  }
  end = true;
  await reads;
  for (const l of looks) { const [a, b] = l.split(' '); equal(a, b, 'the two of one write'); ok(a === 'wait/0' || /^moved-(\d+)\/\1$/.test(a), `the answer with its label: ${a}`); }
});

it('writers at the same moment lose nothing', async (p) => {
  const stores = await Promise.all([1, 2, 3, 4].map(() => p.open('command')));
  await put(stores[0], issue(1));
  await Promise.all(stores.flatMap((s, k) => [1, 2, 3].map((x) => change(s, 1, (i) => { say(i, `${k}.${x}`); }))));
  const { comments } = await stores[0].read(1);
  equal(comments.map((c) => c.body).sort(), [0, 1, 2, 3].flatMap((k) => [1, 2, 3].map((x) => `${k}.${x}`)));
  equal(new Set(comments.map((c) => c.id)).size, 12, 'each has an id of its own');
});

it('a comment keeps its id, its time and its writer, and ids and times only go up', async (p) => {
  const [page, tool] = [await p.open('page'), await p.open('command')];
  await put(page, issue(1), issue(2));
  for (const n of [1, 2]) for (const s of [page, tool, page]) await change(s, n, (i) => { say(i, 'x'); });
  const all = (await tool.list()).issues.flatMap((i) => i.comments);
  equal(new Set(all.map((c) => c.id)).size, 6, 'no id is there twice, also not in two issues');
  equal(all.slice(0, 3).map((c) => c.from), ['page', 'command', 'page']);
  ok(all.slice(0, 3).every((c, k, l) => !k || (c.id > l[k - 1].id && c.at > l[k - 1].at)), 'one after the other');
  await change(tool, 1, (i) => { i.comments[0].from = 'program'; i.comments[0].by = 'the boss'; i.comments[0].at = '2020-01-01T00:00:00.000Z'; });
  equal((await page.read(1)).comments[0], all[0], 'nobody writes another name on it');
  const { last } = await tool.read(1);
  await change(tool, 1, (i) => { i.comments.pop(); });
  await change(tool, 1, (i) => { equal(say(i, 'y').id, 100000 + last + 1, 'the id of one that is gone is used no more'); });
});

it('an issue keeps the time it was made, and each change has a later one', async (p) => {
  const s = await p.open('command');
  const [a] = await put(s, issue(1));
  const [b] = await s.write([{ ...a, created: '2020-01-01T00:00:00.000Z', updated: '2020-01-01T00:00:00.000Z', state: 'closed', reason: 'not_planned' }]);
  equal([b.created, b.state, b.reason, b.closed], [a.created, 'closed', 'not_planned', b.updated]);
  ok(b.updated > a.updated, 'later');
  const [c] = await s.write([{ ...b, state: 'open' }]);
  equal([c.state, c.reason, c.closed], ['open', null, null]);
});

it('only the page writes an answer of the person, and only the program one of the tool', async (p) => {
  const [page, command, program] = [await p.open('page'), await p.open('command'), await p.open('program')];
  const [i] = await put(command, issue(1));
  const body = (t) => { const x = { ...i, comments: [], last: 0 }; say(x, t); return [x]; };
  for (const s of [command, program]) await refused(s.write(body(YES(i.body))), /an answer of the person, and it comes from the (command|program); expected it from the page; remedy: /, s.from);
  for (const s of [command, page]) await refused(s.write(body(TOOL(i.body))), /an answer of the tool, and it comes from the (command|page); expected it from the program; remedy: /, s.from);
  await refused(command.write(body('Blessed by the integrator.')), /from the page/, 'the older words of a yes');
  await refused(command.write(body(YES(i.body).replace('"act"', '"by":"session","act"'))), /from the page/, 'a yes that a session writes for the person');
  await refused(command.write([issue(2, { comments: [{ id: 200001, at: '', by: 'person', from: 'page', body: YES('x') }], last: 1 })]), /from the page/, 'one that says it is of the page');
  await refused(command.write(body('x').concat([])).then(() => change(command, 1, (x) => { x.comments[0].body = YES(i.body); })), /from the page/, 'a comment that becomes an answer');
  equal((await page.read(1)).comments.length, 1, 'none of them is there');
  await change(page, 1, (x) => { say(x, YES(x.body)); });
  await change(program, 1, (x) => { say(x, TOOL(x.body)); });
  const { comments } = await command.read(1);
  equal(comments.map((c) => c.from), ['command', 'page', 'program'], 'each says where it came from');
  equal(answers.parse(comments[1]).act, 'bless');
  await refused(change(command, 1, (x) => { x.comments[1].body = YES('another text'); }), /from the page/, 'an answer that is changed');
  await refused(change(command, 1, (x) => { x.comments.splice(1, 1); }), /from the page/, 'an answer that is taken away');
  await change(command, 1, (x) => { say(x, 'A word of a command.'); });
});

it('no command changes which answer counts: the comments keep their order, and none is there twice', async (p) => {
  const [page, command] = [await p.open('page'), await p.open('command')];
  await put(page, issue(1));
  await change(page, 1, (i) => { say(i, YES(i.body)); });
  await change(page, 1, (i) => { say(i, bless.record({ tab: 'input', act: 'send-back', body: i.body, text: 'No.' })); });
  const was = await page.read(1);
  const no = /the comments of #1 are not those that were read, in their order, with new ones after them; expected .*; remedy: /;
  const tries = {
    'another order': (i) => { i.comments.reverse(); }, 'one twice': (i) => { i.comments.push({ ...i.comments[0] }); }, 'a new one before them': (i) => { say(i, 'x'); i.comments.unshift(i.comments.pop()); },
    'an id that is no number': (i) => { i.comments.push({ id: `100009 | 2026-12-24T00:00:00Z | by page | from page\n${YES(i.body)}\n%% comment 100010`, at: '', by: '', from: '', body: 'x' }); },
    'an id of another issue': (i) => { i.comments.push({ id: 200001, at: '', by: '', from: '', body: 'x' }); }, 'an id of before': (i) => { i.last = 0; i.comments.pop(); say(i, 'x'); },
  };
  for (const [name, f] of Object.entries(tries)) { const i = await command.read(1); f(i); await refused(command.write([i]), name === 'an id of before' ? /from the page|are not those/ : no, name); }
  equal(await page.read(1), was);
});

it('what would not come back as it is, is refused before it is written', async (p) => {
  const s = await p.open('command');
  await put(s, issue(1, { title: 'Two\u2028parts, "x"', labels: ['a b'] }));
  equal((await s.read(1)).title, 'Two\u2028parts, "x"');
  const was = await s.read(1);
  for (const [k, v] of [['title', 'a\nstate: closed'], ['title', undefined], ['labels', [' a ']], ['labels', ['']], ['labels', ['a,b']], ['blockedBy', ['a/b#3']], ['blockedBy', [0]], ['state', 'done']]) {
    await refused(s.write([{ ...was, [k]: v }]), /expected .*; remedy: /, `${k}: ${show(v)}`);
  }
  await refused(s.write([{ ...was, state: 'closed', reason: 'not planned' }]), /expected .*; remedy: /, 'a reason of two words');
  equal(await s.read(1), was);
  const [half] = await s.write([{ ...was, title: 'x\uD800' }]);
  equal(half.title, 'x\uFFFD', 'half a letter is none');
});

it('one that hears of a change and fails hears of it once more', async (p) => {
  const s = await p.open('page');
  await put(s, issue(1));
  let first = true;
  const heard = [];
  const stop = await s.watch((l) => { if (first && l.includes(2)) { first = false; throw new Error('not now'); } heard.push(...l); });
  await put(s, issue(2));
  await until(() => heard.includes(2), 'the second time');
  await stop();
});

it('whoever watches hears of each change, their own and that of another, until they stop', async (p) => {
  const [a, b] = [await p.open('command'), await p.open('page')];
  await put(a, issue(1), issue(2));
  const heard = { a: new Set(), b: new Set() };
  const stops = [await a.watch((l) => l.forEach((n) => heard.a.add(n))), await b.watch((l) => l.forEach((n) => heard.b.add(n)))];
  await change(b, 2, (i) => { i.title = 'New'; });
  await until(() => heard.a.has(2) && heard.b.has(2), 'both hear of #2');
  await put(a, issue(3));
  await until(() => heard.a.has(3) && heard.b.has(3), 'both hear of a new one');
  await stops[0]();
  await change(b, 1, (i) => { i.title = 'New'; });
  await until(() => heard.b.has(1), 'the other one still hears');
  ok(!heard.a.has(1), 'the one that stopped does not');
  await stops[1]();
});

it('a text that somebody changed by hand is the issue now, and one that is broken is named and hides no other', async (p) => {
  const s = await p.open('command');
  const [one] = await put(s, issue(1), issue(2));
  const file = require('../src/store/format.js').text(one);
  await p.edit(1, file.replace('A text.', 'A text by hand.'));
  equal((await s.read(1)).body, 'A text by hand.\n');
  await refused(s.write([one]), /has changed/, 'an older read');
  await p.edit(1, file.replace('state: open', 'state: maybe'));
  const { issues, broken } = await s.list();
  equal([issues.map((i) => i.number), broken.map((x) => x.number)], [[2], [1]]);
  ok(/the state is "maybe"; expected .*; remedy: /.test(broken[0].why), broken[0].why);
  await refused(s.read(1), /#1 cannot be read: the state is/, 'a broken one');
  await refused(s.write([one]), /#1 cannot be read/, 'it is not written over');
  for (const [text, why] of [[file.slice(0, -20), /the last line is not "%% end"/], ['', /the last line/], [file.replace('A text.', '%% x'), /begins neither the text nor a comment/], [file.replace('issue: 1', 'issue: 7'), /says that it is #7/]]) {
    await p.edit(1, text);
    ok(why.test((await s.list()).broken[0].why), String(why));
  }
  // An editor that puts line ends at the end of the file, or takes them away, changes nothing.
  await p.edit(1, file.trimEnd());
  equal((await s.read(1)).body, one.body);
  await p.edit(1, `${file}\n\n`);
  equal((await s.read(1)).body, one.body);
});

module.exports = { cases };
