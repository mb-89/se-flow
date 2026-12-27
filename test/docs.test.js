// The flow page (SPEC R1.d): that it draws the definition, and nothing beside it. The layout of one drawing is in test/draw.test.js; how
// it looks is tested in test/page/run.cjs.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { page } = require('./page-el.js');
const F = require('../src/definition.js');
const { showDocs, isDocs } = require('../src/page/docs.js');

const plain = (s) => s.replace(/&(lt|gt|quot|#39|amp);/g, (m, c) => ({ lt: '<', gt: '>', quot: '"', '#39': "'", amp: '&' }[c]));
// Elements from markup that the page itself writes: each one is closed.
function fill(into, html, document) {
  into.replaceChildren();
  let at = into;
  for (const [, end, tag, attrs, text] of html.matchAll(/<(\/?)([\w]+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*\/?>|([^<]+)/g)) {
    if (text) { at.append(plain(text)); continue; }
    if (end) { at = at.parentNode; continue; }
    const e = document.createElement(tag);
    for (const [, k, v = ''] of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) e.setAttribute(k, plain(v));
    at.append(e);
    at = e;
  }
}
// The flow page of a window of `width` px, without the layout library: its host does not answer.
async function opened(width = 800) {
  const p = page(), { document } = p, proto = Object.getPrototypeOf(document.body);
  Object.defineProperty(proto, 'innerHTML', { configurable: true, set(html) { fill(this, html.replace(/<(path|rect|polygon|input)\b([^>]*?)\/?>/g, '<$1$2></$1>'), document); } });
  Object.defineProperty(proto, 'parentElement', { configurable: true, get() { return this.parentNode; } });
  const make = document.createElement;
  document.createElement = (tag) => {
    const e = make(tag);
    if (tag === 'canvas') e.getContext = () => ({ measureText: (t) => ({ width: t.length * 7 }) });
    if (tag === 'script') queueMicrotask(() => e.onerror());
    if (tag === 'svg') Object.defineProperty(e, 'parentElement', { get: () => ({ clientWidth: width }) });
    return e;
  };
  const list = p.el('main', { id: 'view' }, 'the list');
  document.body.append(list);
  Object.defineProperty(globalThis, 'location', { value: { hash: '#docs' }, configurable: true });
  await showDocs();
  return { ...p, list };
}
const attrs = (root, selector, name) => root.querySelectorAll(selector).map((e) => e.getAttribute(name));

test('R1.d: the flow page draws each state of the definition as one step, and each transition as a move', async () => {
  const { $, document, list } = await opened();
  assert.strictEqual(list.hidden, true, 'the list gives way');
  assert.strictEqual(document.body.dataset.docs, 'drawn');
  assert.deepStrictEqual(attrs($('#f-life'), '[data-node]', 'data-node').sort(), ['new', ...F.states.map((s) => s.id)].sort());
  // A move that a setting opens stands on the line of another one that goes the same way.
  const ways = (l) => [...new Set(l)].sort();
  assert.deepStrictEqual(ways(attrs($('#f-life'), '[data-move]', 'data-move')), ways(F.transitions.flatMap((t) => [].concat(t.from).map((from) => from + ' ' + t.to))));
  const persons = $('#f-life').querySelectorAll('.person').map((e) => e.dataset.node);
  assert.deepStrictEqual(persons.sort(), F.states.filter((s) => s.person).map((s) => s.id).sort(), 'what waits for a person is marked');
  for (const [id, name] of [['f-overview', 'overview'], ['f-put', 'put'], ['f-loop', 'dispatcher'], ['f-runner', 'runner']]) assert.deepStrictEqual(attrs($('#' + id), '[data-node]', 'data-node').sort(), F.procedures[name].nodes.map((x) => x.id).sort(), name);
});

test('R1.d: the tables name every setting and every command, and the definition stands there as it is', async () => {
  const { $ } = await opened();
  assert.deepStrictEqual($('#t-settings tbody').tell('code'), F.settings.map((s) => s.id));
  assert.deepStrictEqual($('#t-cmds tbody').tell('code'), F.commands.map((c) => 'node flow.html ' + c.cmd));
  assert.deepStrictEqual(JSON.parse($('#src').textContent), F);
});

test('R1.d: a weight that the person changes orders the sample anew, and changes the definition by nothing', async () => {
  const { $ } = await opened(), before = JSON.stringify(F), table = () => $('#t-sample tbody').tell('tr');
  const first = table(), weights = $('#w-work').querySelectorAll('input');
  assert.strictEqual(first.length, F.order.sample.length);
  assert.deepStrictEqual(weights.map((x) => x.dataset.term), F.order.work.terms.map((t) => t.id));
  for (const x of weights) { x.value = '0'; x.fire('input', { target: x }); }
  assert.ok(table().every((r) => /0\.0$/.test(r)), 'with no weight there is no score: ' + table().join(' | '));
  assert.notDeepStrictEqual(table(), first);
  assert.strictEqual(JSON.stringify(F), before);
});

test('R1.d: the copy button copies the definition, and says so; where the browser refuses, it says what to do', async () => {
  const { $ } = await opened();
  let copied = '';
  const clip = (writeText) => Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText } }, configurable: true });
  const press = async () => { $('#copy').click(); await new Promise(setImmediate); return $('#copied').textContent; };
  clip(async (t) => { copied = t; });
  assert.strictEqual(await press(), 'Copied.');
  assert.deepStrictEqual(JSON.parse(copied), F);
  clip(async () => { throw new Error('no'); });
  assert.match(await press(), /select the text below/);
});

test('R1.d: the way back to the list leaves the address of the flow page', async () => {
  const { $ } = await opened();
  assert.strictEqual(isDocs(), true);
  $('#docs-back').click();
  assert.strictEqual(location.hash, '');
  assert.strictEqual(isDocs(), false);
});
