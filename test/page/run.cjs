// The page's tests (SPEC R5.d): SE's cockpit tests (tools/cockpit/test/run.cjs), on flow.html. Chromium headless,
// the page opened from file://, against the fake GitHub API in fake-github.cjs. Where a case read a file of SE's
// repository, it is left out or reads se-flow's file instead; each such change is marked "se-flow:".
// Run: node test/page/run.cjs [name filter]; npm test runs it with the rest.
'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
// Playwright is no dependency of se-flow: where it is not installed (as in CI), the page's tests are skipped.
let chromium = null;
try { ({ chromium } = require('playwright')); } catch (e) { chromium = null; }
const { createFake } = require('./fake-github.cjs');
const { blessedPart } = require('../../src/template/bless.js');
const VERSION = require('../../package.json').version;
const { MAX_BYTES } = require('../../build.js');

const PAGE = path.resolve(__dirname, '..', '..', 'flow.html');
const PAGE_URL = 'file://' + PAGE;
const TOKEN = 'tok-person';
// Tests of the input and output parts turn the MVPs off (CP1.12): with ten MVPs, every small queue is all MVPs.
const NO_MVPS = { 'se-flow.mvps': '0' };

// Every open item carries estimate_min (DEC-U68); without it, the item is a problem.
const INPUT_BODY = [
  '---', 'id: CP9', 'estimate_min: 30', '---', '# CP9 A package', '',
  '## For the person', '', '1. **What you get:** one thing.', '2. **Risk:** none.', '',
  '## Bottom line', '', 'Technical text that is not the summary.', '',
].join('\n');
const OUTPUT_BODY = INPUT_BODY + ['## Design output', '', '### For the person', '', '- Built the thing.', '- It differs in one point.', '', '### Details', '', 'Long output text.', ''].join('\n');

// A raw body that only carries its estimate; the tests give its rendered HTML.
const BODY_X = '---\nestimate_min: 10\n---\nx';
// A poll: what changed since the last read, with its own ETag (SPEC R5.i).
const isListPoll = (r) => r.method === 'GET' && r.path.endsWith('/issues') && !!r.query.since;
// The whole list of open cards, for the dependency links.
const isWholeList = (r) => r.method === 'GET' && r.path.endsWith('/issues') && r.query.state === 'open' && r.query.labels === 'se:package' && r.query.per_page === '100';
function sha256(s) { return crypto.createHash('sha256').update(s, 'utf8').digest('hex'); }
function answer(tab, act, bodyText) {
  return '<!-- se:answer ' + JSON.stringify({ v: 1, tab, act, body_sha256: sha256(bodyText) }) + ' -->\n**Answer**';
}

async function until(fn, ms = 5000, what = 'condition') {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e; }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('timeout waiting for ' + what + (last instanceof Error ? ': ' + last.message : ''));
}
function assert(c, msg) { if (!c) throw new Error('assert: ' + msg); }
function eq(a, b, msg) { if (a !== b) throw new Error('assert ' + msg + ': got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b)); }

// Opens the page with stored settings (unless fresh), against the fake.
async function open(browser, fake, o = {}) {
  const ctx = await browser.newContext(Object.assign(o.viewport ? { viewport: o.viewport } : {}, o.touch ? { hasTouch: true, isMobile: true } : {}));
  const preset = o.fresh ? null : Object.assign({ 'se-flow.token': TOKEN, 'se-flow.repo': fake.owner + '/' + fake.repo }, o.storage || {});
  if (preset) {
    await ctx.addInitScript((p) => { if (!sessionStorage.getItem('preset')) { for (const k in p) localStorage.setItem(k, p[k]); sessionStorage.setItem('preset', '1'); } }, preset);
  }
  const page = await ctx.newPage();
  const outside = [];
  const errors = [];
  page.on('request', (r) => { const u = r.url(); if (!u.startsWith('file:') && !u.startsWith(fake.url)) outside.push(u); });
  page.on('pageerror', (e) => errors.push(String(e)));
  // Most tests work in Queues; o.view: 'mvp' or 'plan', or null for the page's own first view.
  const hash = o.hash != null ? o.hash : '#api=' + fake.url + '&poll=' + (o.poll || 150) + (o.list ? '&list=' + o.list : '') + '&hold=' + (o.hold || 0) + (o.view === null ? '' : '&view=' + (o.view || 'queues'));
  await page.goto((o.site ? o.site.url : PAGE_URL) + hash);
  return { ctx, page, outside, errors };
}
async function ready(page) { await page.waitForSelector('body[data-ready="1"]', { timeout: 5000 }); }
async function count(page, q) { return Number(await page.textContent('[data-queue="' + q + '"] .count')); }
async function items(page, q) { return page.$$eval('[data-queue="' + q + '"] [data-item]', (els) => els.map((e) => Number(e.dataset.item))); }
async function polls(page) { return Number(await page.getAttribute('body', 'data-polls')); }
// Types into the comment bubble of a row (CP1.5); opens the bubble first.
async function comment(page, n, text) {
  if (!(await page.isVisible('[data-item="' + n + '"] .bubble'))) await page.click('[data-item="' + n + '"] > summary button[data-act="comment"]');
  await page.fill('[data-item="' + n + '"] .bubble .answer-text', text);
}
async function openItem(page, n) {
  await page.click('[data-item="' + n + '"] > summary');
  await page.waitForSelector('[data-item="' + n + '"] .panel[data-loaded="1"]', { timeout: 5000 });
}

function seedStates(fake) {
  fake.add({ number: 1, title: 'Ready one' });
  fake.add({ number: 2, title: 'Blocked one', blocked_by: 1 });
  fake.add({ number: 3, title: 'Designing', labels: ['se:package', 'se:iter-2', 'se:design'], assignee: 'worker-a' });
  fake.add({ number: 4, title: 'Input waits', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  fake.add({ number: 5, title: 'Blessed input', labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: INPUT_BODY, comments: [{ body: answer('input', 'bless', INPUT_BODY) }] });
  fake.add({ number: 6, title: 'Building', labels: ['se:package', 'se:iter-2', 'se:build'] });
  fake.add({ number: 7, title: 'Output waits', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: OUTPUT_BODY });
  fake.add({ number: 8, title: 'Sent back', labels: ['se:package', 'se:iter-2', 'se:sent-back'], body: INPUT_BODY, comments: [{ body: answer('input', 'send-back', INPUT_BODY) }] });
  fake.add({ number: 9, title: 'Accepted', labels: ['se:package', 'se:iter-2', 'se:accepted'], body: OUTPUT_BODY, comments: [{ body: answer('output', 'bless', OUTPUT_BODY) }] });
  fake.add({ number: 10, title: 'Merged', state: 'closed', labels: ['se:package', 'se:iter-2'] });
  fake.add({ number: 11, title: 'Old iteration', labels: ['se:package', 'se:iter-1'] });
  fake.add({ number: 12, title: 'Not a package', labels: ['se:iter-2'] });
}

const tests = [];
const test = (name, fn) => tests.push({ name: 'R5.d: ' + name, fn });

test('T1 opens from disk, one file, no other host', async (b, fake) => {
  const html = fs.readFileSync(PAGE, 'utf8');
  // se-flow: the limit is build.js's MAX_BYTES (the person's decision of 21 Dec 2026: 5 MB), for the whole file.
  assert(Buffer.byteLength(html, 'utf8') <= MAX_BYTES, 'flow.html at most ' + MAX_BYTES + ' bytes, is ' + Buffer.byteLength(html, 'utf8'));
  assert(!/<(script|link|img|iframe)[^>]+(src|href)\s*=\s*["']?(https?:)?\/\//i.test(html), 'no external resource in the file');
  seedStates(fake);
  const { page, outside, errors } = await open(b, fake);
  await ready(page);
  eq(outside.length, 0, 'requests to other hosts ' + outside.join(' '));
  eq(errors.length, 0, 'page errors ' + errors.join(' '));
});

test('T2 first use shows a short box, and the help one tap away; menu reopens the help; forget token', async (b, fake) => {
  const { page } = await open(b, fake, { fresh: true });
  await page.waitForSelector('#first[open]', { timeout: 5000 });
  assert(!(await page.$('#help[open]')), 'not the manual');
  await page.click('#first [data-help="token"]');
  await page.waitForSelector('#help[open]', { timeout: 5000 });
  eq((await page.textContent('#menu [data-action="help"]')).trim(), 'Help', 'the help button reads just Help, before first use too');
  const text = await page.textContent('#help');
  for (const w of ['Fine-grained', 'Only select repositories', 'Issues', 'Read and write', 'Metadata', 'local storage', 'Forget token', 'Revoke'])
    assert(text.includes(w), 'help names ' + w);
  // se-flow: the page names no repository of its own; the link or the person does (PLAN.md "Hosting").
  eq(await page.inputValue('#f-repo'), '', 'no repository suggested');
  await page.fill('#f-repo', fake.owner + '/' + fake.repo);
  await page.fill('#f-token', TOKEN);
  await page.click('#f-save');
  await ready(page);
  // se-flow: the tokens are a list (PLAN.md "Hosting").
  eq(await page.evaluate(() => localStorage.getItem('se-flow.tokens')), JSON.stringify([TOKEN]), 'token stored');
  eq(await page.evaluate(() => localStorage.getItem('se-flow.repos')), 'acme/proj', 'repository stored');
  assert(!(await page.$('#help[open]')), 'help closed after save');
  await page.click('#menu > summary');
  await page.click('#menu [data-action="help"]');
  await page.waitForSelector('#help[open]');
  await page.click('#help [data-action="close"]');
  await page.click('#menu > summary');
  await page.click('#menu [data-action="forget"]');
  eq(await page.evaluate(() => localStorage.getItem('se-flow.tokens')), '[]', 'token removed');
  await page.waitForSelector('#help[open]');
});

test('T3 three queues with counts; done, blocked and others not shown', async (b, fake) => {
  seedStates(fake);
  const { page } = await open(b, fake);
  await ready(page);
  eq(JSON.stringify(await items(page, 'waiting')), '[4,7]', 'waiting items');
  eq(JSON.stringify(await items(page, 'working')), '[3,6]', 'working items');
  eq(JSON.stringify(await items(page, 'buffer')), '[5,8,1]', 'buffer items: blessed, sent back, ready');
  eq(await count(page, 'waiting'), 2, 'waiting count');
  eq(await count(page, 'working'), 2, 'working count');
  eq(await count(page, 'buffer'), 3, 'buffer count');
  eq(await page.getAttribute('#footer', 'data-done'), null, 'no done count: done is out of sight');
  eq(await page.getAttribute('#footer', 'data-blocked'), '1', 'blocked count');
  await page.click('[data-queue="buffer"] > summary');
  eq(await page.$eval('[data-queue="buffer"]', (d) => d.open), false, 'buffer collapses');
  const w = await page.textContent('[data-item="3"]');
  assert(w.includes('worker-a'), 'working item names its assignee');
});

test('T4 a waiting item shows exactly its summary, the link and two buttons', async (b, fake) => {
  seedStates(fake);
  fake.add({ number: 13, title: 'No summary', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: '---\nestimate_min: 10\n---\n# Nothing\n\nText.' });
  const { page } = await open(b, fake);
  await ready(page);
  await openItem(page, 4);
  const s4 = await page.textContent('[data-item="4"] .summary');
  assert(s4.includes('one thing') && s4.includes('Risk'), 'input summary shown');
  assert(!s4.includes('Technical text'), 'nothing beyond the summary');
  eq(await page.getAttribute('[data-item="4"] > summary > a.num', 'href'), 'https://github.com/acme/proj/issues/4', 'the number links to the issue');
  eq(await page.$('[data-item="4"] a.full'), null, 'no separate link to the full text');
  eq(JSON.stringify(await page.$$eval('[data-item="4"] button[data-act]', (bs) => bs.map((x) => x.dataset.act))), '["bless","send-back","park","comment"]', 'one bless button, send back, park and comment');
  assert((await page.textContent('[data-item="4"] button[data-act="bless"]')).includes('Bless'), 'input says Bless');
  await openItem(page, 7);
  const s7 = await page.textContent('[data-item="7"] .summary');
  assert(s7.includes('Built the thing') && !s7.includes('one thing') && !s7.includes('Long output'), 'output summary only');
  assert((await page.textContent('[data-item="7"] button[data-act="bless"]')).includes('Bless'), 'output says Bless');
  await openItem(page, 13);
  assert((await page.textContent('[data-item="13"] .summary')).includes('No summary'), 'no summary said');
  eq(JSON.stringify(await page.$$eval('[data-item="13"] button[data-act]', (bs) => bs.map((x) => x.dataset.act))), '["send-back","park","comment"]', 'no bless: send back, park and comment');
});

test('T5 bless writes one comment with hash, then the labels; text required', async (b, fake) => {
  seedStates(fake);
  const { page } = await open(b, fake);
  await ready(page);
  await openItem(page, 4);
  await page.click('[data-item="4"] button[data-act="send-back"]');
  assert((await page.textContent('[data-item="4"] .bubble')).includes('reason'), 'send back without text asks for the reason');
  eq(fake.issues.get(4).comments.length, 0, 'nothing written for an empty send back');
  await comment(page, 4, 'Rename the button.');
  await page.click('[data-item="4"] button[data-act="bless"]');
  // se-flow: the write (src/acts.js) adds the new label, then removes the old one: wait for both, not for the first.
  await until(() => fake.issues.get(4).labels.includes('se:input-blessed') && !fake.issues.get(4).labels.includes('se:wait-input'), 5000, 'label set and wait label removed');
  const cs = fake.issues.get(4).comments;
  eq(cs.length, 1, 'one comment');
  const first = cs[0].body.split('\n')[0];
  const mm = /^<!-- se:answer (\{.*\}) -->$/.exec(first);
  assert(mm, 'machine line: ' + first);
  const j = JSON.parse(mm[1]);
  eq(j.v, 1, 'v'); eq(j.tab, 'input', 'tab'); eq(j.act, 'bless-with-changes', 'act');
  eq(j.body_sha256, sha256(INPUT_BODY), 'hash of the body read');
  assert(cs[0].body.includes('Rename the button.'), 'text in comment');
  assert(!fake.issues.get(4).labels.includes('se:wait-input'), 'wait label removed');
  const writes = fake.log.filter((r) => r.method !== 'GET').map((r) => r.method + ' ' + r.path.replace(/.*\/issues\/4/, ''));
  eq(writes[0], 'POST /comments', 'comment first');
  await until(async () => (await items(page, 'buffer')).includes(4), 5000, 'item moves to buffer');
  // Output bless.
  await openItem(page, 7);
  await page.click('[data-item="7"] button[data-act="bless"]');
  await until(() => fake.issues.get(7).labels.includes('se:output-blessed'), 5000, 'output blessed');
  const j7 = JSON.parse(/se:answer (\{.*\}) -->/.exec(fake.issues.get(7).comments[0].body)[1]);
  eq(j7.tab, 'output', 'output tab'); eq(j7.act, 'bless', 'plain bless');
  await until(async () => !(await page.$('[data-item="7"]')), 5000, 'accepted item gone');
});

test('T6 a stale read writes nothing and shows the new version', async (b, fake) => {
  seedStates(fake);
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await openItem(page, 4);
  fake.change(4, (i) => { i.body = i.body.replace('one thing', 'another thing'); });
  await page.click('[data-item="4"] button[data-act="bless"]');
  await until(async () => (await page.textContent('[data-item="4"] .msg')).includes('changed'), 5000, 'stale message');
  eq(fake.issues.get(4).comments.length, 0, 'no comment');
  assert(fake.issues.get(4).labels.includes('se:wait-input'), 'label unchanged');
  assert((await page.textContent('[data-item="4"] .summary')).includes('another thing'), 'new version shown');
});

test('T7 unchanged polls cost no rate and bypass the browser cache', async (b, fake) => {
  seedStates(fake);
  const { page } = await open(b, fake, { poll: 100 });
  await ready(page);
  await until(async () => (await polls(page)) >= 2, 5000, 'first polls');
  const rate0 = fake.rateUsed;
  const n0 = fake.log.length;
  await until(async () => fake.log.slice(n0).filter(isListPoll).length >= 20, 10000, '20 polls');
  const heads = fake.log.slice(n0).filter(isListPoll);
  assert(heads.every((r) => r.inm), 'each poll sends If-None-Match');
  assert(heads.every((r) => r.status === 304), 'each poll answered 304');
  eq(fake.rateUsed, rate0, 'rate unchanged');
  eq(fake.log.slice(n0).filter((r) => r.method === 'GET' && !isListPoll(r)).length, 0, 'nothing else asked');
});

test('T8 a change shows within one poll; a close removes the item', async (b, fake) => {
  seedStates(fake);
  const { page } = await open(b, fake, { poll: 150 });
  await ready(page);
  fake.change(1, (i) => { i.labels.push('se:design'); });
  await until(async () => (await items(page, 'working')).includes(1), 3000, 'item 1 now worked on');
  const p0 = await polls(page);
  fake.change(6, (i) => { i.state = 'closed'; });
  await until(async () => !(await page.$('[data-item="6"]')), 3000, 'closed item gone');
  assert((await polls(page)) - p0 <= 2, 'seen within one poll');
});

test('T9 the sanitizer removes scripts, handlers and javascript links', async (b, fake) => {
  fake.add({ number: 20, title: 'Nasty', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: BODY_X,
    body_html: '<h2>For the person</h2><p>Safe <strong>text</strong> <a href="javascript:window.__pwned=1">bad</a> <a href="https://example.com/x">good</a></p>' +
      '<script>window.__pwned=2</script><img src="x" onerror="window.__pwned=3"><ul><li onclick="window.__pwned=4">item</li></ul><iframe src="https://example.com"></iframe>' });
  const { page, outside } = await open(b, fake);
  await ready(page);
  await openItem(page, 20);
  const html = await page.innerHTML('[data-item="20"] .summary');
  assert(html.includes('<strong>text</strong>') && html.includes('item'), 'safe parts kept');
  for (const bad of ['script', 'onerror', 'onclick', 'javascript:', 'iframe', '<img']) assert(!html.toLowerCase().includes(bad), 'removed ' + bad);
  assert(html.includes('href="https://example.com/x"'), 'https link kept');
  await page.click('[data-item="20"] .summary a:not([href])').catch(() => {});
  eq(await page.evaluate(() => window.__pwned || 0), 0, 'nothing ran');
  eq(outside.length, 0, 'no request to other hosts');
});

test('T10 401 opens help; 403 Retry-After pauses', async (b, fake) => {
  seedStates(fake);
  {
    const { page, ctx } = await open(b, fake, { storage: { 'se-flow.token': 'wrong' } });
    await page.waitForSelector('#renew[open]');
    assert((await page.textContent('#renew')).includes('refused'), 'says token refused');
    await ctx.close();
  }
  {
    const { page, ctx } = await open(b, fake, { poll: 100 });
    await ready(page);
    fake.failNext = { status: 403, headers: { 'Retry-After': '2' }, body: { message: 'secondary rate limit' } };
    await until(async () => (await page.textContent('#banner')).includes('paused'), 3000, 'pause banner');
    const n0 = fake.log.length;
    await new Promise((r) => setTimeout(r, 1000));
    eq(fake.log.length, n0, 'no request while paused');
    await until(async () => fake.log.length > n0, 4000, 'polls again after the wait');
    await ctx.close();
  }
});

test('T11 the API base stays local; the token goes nowhere else', async (b, fake) => {
  seedStates(fake);
  const { page, outside } = await open(b, fake, { hash: '#api=https://example.com&poll=150' });
  await page.waitForSelector('#banner');
  await until(async () => (await page.textContent('#banner')).includes('refused'), 3000, 'api refused');
  eq(outside.length, 0, 'no request to any other host: ' + outside.join(' '));
  for (const r of fake.log) eq(r.auth, 'Bearer ' + TOKEN, 'token only to the fake');
});

test('T13 any answer counts; the page shows who wrote it and through which app', async (b, fake) => {
  fake.add({ number: 30, title: 'Person', labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: INPUT_BODY, comments: [{ body: answer('input', 'bless', INPUT_BODY) }] });
  fake.add({ number: 31, title: 'App mark', labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: INPUT_BODY, comments: [{ body: answer('input', 'bless', INPUT_BODY), performed_via_github_app: { slug: 'claude' } }] });
  fake.add({ number: 32, title: 'Bot', labels: ['se:package', 'se:iter-2', 'se:sent-back'], body: INPUT_BODY, comments: [{ body: answer('input', 'send-back', INPUT_BODY), user: { login: 'helper[bot]', type: 'Bot' } }] });
  fake.add({ number: 33, title: 'Wrong act', labels: ['se:package', 'se:iter-2', 'se:sent-back'], body: INPUT_BODY, comments: [{ body: answer('input', 'bless', INPUT_BODY) }] });
  fake.add({ number: 34, title: 'No answer', labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: INPUT_BODY });
  const { page } = await open(b, fake);
  await ready(page);
  eq(JSON.stringify(await items(page, 'buffer')), '[30,31,32]', 'every readable answer counts');
  assert((await page.textContent('[data-item="30"]')).includes('by pat-person') && !(await page.textContent('[data-item="30"]')).includes('via'), 'author shown');
  assert((await page.textContent('[data-item="31"]')).includes('by pat-person via claude'), 'app shown');
  assert((await page.textContent('[data-item="32"]')).includes('by helper[bot]'), 'bot shown');
  assert((await page.textContent('#problems [data-problem-item="33"]')).includes('state se:sent-back does not fit the newest answer comment'), '#33 listed');
  assert((await page.textContent('#problems [data-problem-item="34"]')).includes('state se:input-blessed has no answer comment'), '#34 listed');
});

test('T14 a bot token can answer; the answer shows as the bot\'s', async (b, fake) => {
  seedStates(fake);
  fake.tokens['tok-agent'] = 'agent[bot]';
  fake.appMarkOnWrite = { slug: 'claude' };
  const { page } = await open(b, fake, { storage: { 'se-flow.token': 'tok-agent' } });
  await ready(page);
  await openItem(page, 4);
  await page.click('[data-item="4"] button[data-act="bless"]');
  await until(() => fake.issues.get(4).labels.includes('se:input-blessed'), 5000, 'blessed');
  await until(async () => (await items(page, 'buffer')).includes(4), 5000, 'in the buffer');
  await until(async () => (await page.textContent('[data-item="4"]')).includes('by agent[bot] via claude'), 5000, 'shown as the bot\'s, via the app, once a poll confirms it');
});

test('T15 any account: a colleague with their own token answers, and it counts as theirs', async (b, fake) => {
  seedStates(fake);
  fake.tokens['tok-colleague'] = 'colleague';
  const { page } = await open(b, fake, { storage: { 'se-flow.token': 'tok-colleague' } });
  await ready(page);
  await openItem(page, 4);
  await page.click('[data-item="4"] button[data-act="bless"]');
  await until(() => fake.issues.get(4).labels.includes('se:input-blessed'), 5000, 'blessed');
  eq(fake.issues.get(4).comments[0].user.login, 'colleague', 'written as the colleague');
  await until(async () => (await items(page, 'buffer')).includes(4), 5000, 'in the buffer');
  assert((await page.textContent('[data-item="4"]')).includes('by colleague'), 'shown as the colleague\'s answer');
});

// Visible text smaller than 14 px, and sideways scroll (DEC-U45).
async function phoneCheck(page, where) {
  const r = await page.evaluate(() => {
    const small = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      if (!n.nodeValue.trim()) continue;
      const e = n.parentElement;
      const rect = e.getBoundingClientRect();
      if (!rect.width || !rect.height || e.closest('[hidden]')) continue;
      const cs = getComputedStyle(e);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      const fs = parseFloat(cs.fontSize);
      if (fs < 14) small.push(e.tagName + '.' + e.className + ' ' + fs + 'px "' + n.nodeValue.trim().slice(0, 20) + '"');
    }
    const se = document.scrollingElement;
    return { small, sw: se.scrollWidth, cw: se.clientWidth };
  });
  assert(r.sw <= r.cw, where + ': sideways scroll, ' + r.sw + ' > ' + r.cw);
  assert(r.small.length === 0, where + ': text under 14 px: ' + r.small.slice(0, 3).join('; '));
}

function seedPlan(fake, offset = 0) {
  const add = (s) => fake.add(Object.assign({}, s, { number: s.number + offset }));
  add({ number: 1, title: 'WQ2.1 Plan from the issues' });
  add({ number: 2, title: 'CP1 Cockpit', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: OUTPUT_BODY });
  add({ number: 3, title: 'WQ10.1 Later', blocked_by: 2 });
  add({ number: 4, title: 'WQ2.10 Tenth', state: 'closed' });
  add({ number: 5, title: 'WQ2.2 Second', labels: ['se:package', 'se:iter-2', 'se:build'] });
  add({ number: 6, title: 'AB1.2 First group' });
  add({ number: 7, title: 'No id here' });
  add({ number: 8, title: 'AA1 Other iteration', labels: ['se:package', 'se:iter-1'] });
}
async function planRows(page) { return page.$$eval('#plan [data-plan-item]', (els) => els.filter((e) => !e.hidden).map((e) => Number(e.dataset.planItem))); }

test('T16 the plan tab shows every package of the iteration in plan order, with state and filters', async (b, fake) => {
  seedPlan(fake);
  const { page } = await open(b, fake, { poll: 150 });
  await ready(page);
  await page.click('#tabs [data-tab="plan"]');
  await page.waitForSelector('#plan:not([hidden])');
  eq(JSON.stringify(await planRows(page)), '[6,2,1,5,3,7]', 'group, then package id; no id last; done is not read');
  const st = async (n) => (await page.textContent('#plan [data-plan-item="' + n + '"] .state')).trim();
  eq(await st(3), 'blocked (2 open)', 'blocked with its count');
  eq(await st(5), 'building', 'state label');
  eq(await st(1), 'ready', 'ready');
  eq(await page.getAttribute('#plan [data-plan-item="2"] a', 'href'), 'https://github.com/acme/proj/issues/2', 'link');
  assert((await page.textContent('#plan [data-plan-item="2"]')).includes('CP1 Cockpit'), 'title');
  await page.uncheck('#plan-filters input[value="working"]');
  eq(JSON.stringify(await planRows(page)), '[6,2,1,3,7]', 'working filtered out');
  await page.check('#plan-filters input[value="working"]');
  fake.change(1, (i) => { i.labels.push('se:design'); });
  await until(async () => (await st(1)) === 'designing', 3000, 'plan follows the poll');
  const rate0 = fake.rateUsed;
  await page.click('#tabs [data-tab="queues"]');
  await page.click('#tabs [data-tab="plan"]');
  eq(fake.rateUsed, rate0, 'switching tabs costs no rate');
});

test('T16b a card parked for a later iteration does not make that iteration the one shown (20 Dec)', async (b, fake) => {
  seedPlan(fake);
  fake.add({ number: 9, title: 'PS2.12 Later', labels: ['se:package', 'se:iter-3', 'se:parked'] });
  const { page } = await open(b, fake, { poll: 150 });
  await ready(page);
  assert((await page.textContent('header .conn')).includes('iteration 2'), 'iteration 2 is shown: ' + await page.textContent('header .conn'));
  await page.click('#tabs [data-tab="plan"]');
  await page.waitForSelector('#plan:not([hidden])');
  eq(JSON.stringify(await planRows(page)), '[6,2,1,5,3,7]', 'the plan of iteration 2');
});

test('T17 help has chapters the person can pick', async (b, fake) => {
  seedStates(fake);
  const { page } = await open(b, fake);
  await ready(page);
  await page.click('#menu > summary');
  await page.click('#menu [data-action="help"]');
  await page.waitForSelector('#help[open]');
  const chapters = await page.$$eval('#help [data-chapter]', (bs) => bs.map((x) => x.dataset.chapter));
  eq(JSON.stringify(chapters), '["token","browser","pages","queues","problems","repos","cache","agents"]', 'eight chapters');
  const shown = async () => page.$$eval('#help [data-chapter-body]', (ss) => ss.filter((x) => !x.hidden).map((x) => x.dataset.chapterBody));
  eq(JSON.stringify(await shown()), '["token"]', 'token chapter first');
  const want = {
    token: ['Fine-grained', 'All repositories', 'Only select repositories', 'Issues', 'Read and write', 'Issue fields', 'Issue types', 'not needed'],
    browser: ['normal browser', 'file preview', 'network'],
    pages: ['GitHub Pages', 'Settings', 'Pages', 'branch', 'folder', 'https', 'holds no data'],
    queues: ['Waiting for you', 'Being worked on', 'Buffer', 'comment bubble', 'Comment', 'also when the row is folded', 'Send back', 'Plan', 'Design outputs: bless the result', 'next', 'Park', 'Parked', 'Blocked', 'Problems', 'folded', 'never shows', 'Reply to your note', 'BUF03', 'DEP31', 'Versions'],
    problems: ['No connection', 'paused', 'refused', 'Problems', 'It has no card of the flow', 'has no answer comment', 'two state labels', 'has no estimate_min'],
    repos: ['never leaves the browser', 'All repositories', 'ETag', 'other repositories still work'],
    agents: ['for agents, not for you', 'se:package', 'se:wait-output', 'body_sha256', 'blocked_by'],
  };
  for (const c of Object.keys(want)) {
    await page.click('#help [data-chapter="' + c + '"]');
    eq(JSON.stringify(await shown()), JSON.stringify([c]), 'only chapter ' + c);
    const t = await page.textContent('#help [data-chapter-body="' + c + '"]');
    for (const w of want[c]) assert(t.includes(w), c + ' names ' + w);
  }
});

test('T18 no connection names the cause and points to the browser chapter', async (b, fake) => {
  const { page } = await open(b, fake, { hash: '#api=http://127.0.0.1:9&poll=150' });
  await until(async () => (await page.textContent('#banner')).includes('No connection'), 5000, 'banner');
  const t = await page.textContent('#banner');
  assert(/Failed to fetch|ERR_|refused/i.test(t), 'banner names the fetch error: ' + t);
  await page.click('#banner [data-help="browser"]');
  await page.waitForSelector('#help[open]');
  eq(JSON.stringify(await page.$$eval('#help [data-chapter-body]', (ss) => ss.filter((x) => !x.hidden).map((x) => x.dataset.chapterBody))), '["browser"]', 'browser chapter shown');
});

test('T19 the page reads on a phone 412 px wide', async (b, fake) => {
  seedStates(fake);
  seedPlan(fake, 100);
  const { devices } = require('playwright');
  const ctx = await b.newContext(devices['Pixel 7']);
  await ctx.addInitScript((p) => { if (!sessionStorage.getItem('preset')) { for (const k in p) localStorage.setItem(k, p[k]); sessionStorage.setItem('preset', '1'); } }, { 'se-flow.token': TOKEN, 'se-flow.repo': 'acme/proj' });
  const page = await ctx.newPage();
  await page.goto(PAGE_URL + '#api=' + fake.url + '&poll=150');
  await ready(page);
  eq(await page.evaluate(() => window.innerWidth), 412, 'phone width');
  // The cockpit opens on MVP (CP1.16).
  eq(await page.getAttribute('#tabs [data-tab="mvp"]', 'aria-selected'), 'true', 'the cockpit opens on MVP');
  await phoneCheck(page, 'mvp');
  await page.click('#tabs [data-tab="queues"]');
  await phoneCheck(page, 'queues');
  await openItem(page, 4);
  await phoneCheck(page, 'open item');
  await openItem(page, 7);
  await phoneCheck(page, 'open output');
  await phoneCheck(page, 'queues with estimates');
  await page.click('#tabs [data-tab="plan"]');
  await phoneCheck(page, 'plan');
  await page.click('#menu > summary');
  await phoneCheck(page, 'menu');
  await page.click('#menu [data-action="help"]');
  for (const c of ['token', 'browser', 'pages', 'queues', 'problems', 'repos', 'cache', 'agents']) { await page.click('#help [data-chapter="' + c + '"]'); await phoneCheck(page, 'help ' + c); }
});

test('T20 a repository without SE packages turns its light yellow; no banner (CP1.6)', async (b, fake) => {
  fake.add({ number: 1, title: 'An ordinary issue', labels: ['bug'] });
  const { page } = await open(b, fake);
  await ready(page);
  const light = '#where .conn[data-repo="acme/proj"]';
  await until(async () => (await page.getAttribute(light, 'data-state')) === 'warn', 3000, 'yellow light');
  eq(await page.$('#empty'), null, 'no yellow banner about no packages');
  eq((await page.textContent('#banner')).trim(), '', 'no banner');
  assert((await page.textContent(light)).includes('It has no card of the flow. Is this the right repository?'), 'the light says why: ' + await page.textContent(light));
  const col = await page.$eval(light + ' .light', (c) => getComputedStyle(c).color);
  const warn = await page.evaluate(() => { const x = document.createElement('i'); x.style.color = 'var(--warn)'; document.body.append(x); const c = getComputedStyle(x).color; x.remove(); return c; });
  eq(col, warn, 'the light is yellow');
  fake.add({ number: 2, title: 'Ready one' });
  await until(async () => (await page.getAttribute(light, 'data-state')) === 'ok', 3000, 'light green once packages exist');
});

test('T21 several repositories: one queue, each row names its repository; a failed one stops only itself', async (b, fake) => {
  seedStates(fake);
  fake.add({ repo: 'acme/obs', number: 1, title: 'OB1 Other project input', labels: ['se:package', 'se:iter-5', 'se:wait-input'], body: INPUT_BODY });
  fake.add({ repo: 'acme/obs', number: 2, title: 'OB2 Other project ready', labels: ['se:package', 'se:iter-5'] });
  fake.forbidden.add('acme/locked');
  const { page } = await open(b, fake, { storage: { 'se-flow.mvps': '0', 'se-flow.repos': 'acme/proj\nacme/obs\nacme/gone\nacme/locked' }, poll: 150 });
  await ready(page);
  const keys = async (q) => page.$$eval('[data-queue="' + q + '"] [data-key]', (els) => els.map((e) => e.dataset.key));
  eq(JSON.stringify(await keys('waiting')), '["acme/proj#4","acme/obs#1","acme/proj#7"]', 'one waiting queue over both: inputs, then outputs');
  assert((await keys('buffer')).includes('acme/obs#2'), 'other repository in the buffer');
  assert((await page.textContent('[data-key="acme/obs#1"]')).includes('acme/obs'), 'row names its repository');
  assert((await page.textContent('#repo-errors [data-repo="acme/gone"]')).includes('not found'), 'gone repository named');
  assert((await page.textContent('#repo-errors [data-repo="acme/locked"]')).includes('403'), 'locked repository named');
  eq((await page.$$('#repo-errors [data-repo]')).length, 2, 'only the failed repositories');
  eq(await page.textContent('#banner'), '', 'no global banner');
  // Answer in the other repository: the write goes there.
  await page.click('[data-key="acme/obs#1"] > summary');
  await page.waitForSelector('[data-key="acme/obs#1"] .panel[data-loaded="1"]');
  await page.click('[data-key="acme/obs#1"] button[data-act="bless"]');
  await until(() => fake.issuesOf('acme/obs').get(1).labels.includes('se:input-blessed'), 5000, 'blessed in acme/obs');
  eq(fake.issues.get(1).comments.length, 0, 'nothing written to acme/proj #1');
  await until(async () => (await keys('buffer')).includes('acme/obs#1'), 5000, 'the bless shown');
  // One repository per tick: wait for two full rounds after the write, so the change is paid for.
  const p1 = await polls(page);
  await until(async () => (await polls(page)) >= p1 + 8, 8000, 'two full rounds of polls');
  // Plan: one group per repository, in the order of the setting.
  await page.click('#tabs [data-tab="plan"]');
  eq(JSON.stringify(await page.$$eval('#plan [data-plan-repo]', (g) => g.map((x) => x.dataset.planRepo))), '["acme/proj","acme/obs","acme/gone","acme/locked"]', 'plan groups');
  eq(await page.$$eval('[data-plan-repo="acme/obs"] [data-plan-item]', (r) => r.length), 2, 'obs rows');
  // Each repository polls with its own ETag; unchanged polls cost nothing.
  const rate0 = fake.rateUsed; const n0 = fake.log.length;
  await until(async () => fake.log.slice(n0).filter((r) => isListPoll(r) && r.path.includes('/acme/obs/')).length >= 3, 5000, 'obs polls');
  const heads = fake.log.slice(n0).filter((r) => isListPoll(r) && r.status === 304);
  assert(heads.some((r) => r.path.includes('/acme/proj/')) && heads.some((r) => r.path.includes('/acme/obs/')), 'both answer 304');
  eq(fake.rateUsed, rate0, 'no rate while unchanged');
  // The gone repository appears: its line goes and its items come.
  fake.add({ repo: 'acme/gone', number: 1, title: 'GO1 Back', labels: ['se:package', 'se:iter-1'] });
  await until(async () => !(await page.$('#repo-errors [data-repo="acme/gone"]')), 3000, 'gone repository recovers');
});

test('T22 the agent block: inline, generic, complete, and the same text as the help chapter', async (b, fake) => {
  const html = fs.readFileSync(PAGE, 'utf8');
  const head = html.slice(0, 1500);
  assert(head.includes('id="for-agents"') && head.includes('text/llms.txt'), 'pointer and block at the top of the file');
  const m = /<script type="text\/llms.txt" id="for-agents">\n([\s\S]*?)<\/script>/.exec(html);
  assert(m, 'block found');
  const t = m[1];
  assert(t.startsWith('# ') && /\n> /.test(t), 'llms.txt shape: H1, then a quote');
  for (const w of ['se:package', 'se:iter-', 'se:design', 'se:wait-input', 'se:input-blessed', 'se:build', 'se:wait-output', 'se:sent-back', 'se:output-blessed',
    'blocked_by', '## For the person', '## Design output', '### For the person', '<!-- se:answer', '"v":1', 'body_sha256', 'bless-with-changes', 'send-back',
    'never writes an answer comment', 'If-None-Match', 'BLUF', 'progressive disclosure', '<details><summary>', 'estimate_min', 'Reply to', 'never an `se:answer` comment', '## Versions', 'Changed after send-back', 'Design implemented', 'Initial version', 'Example: a design input', 'Example: a design output',
    'se:parked', 'node flow.html check', 'Blessed by the integrator (DEC-U76): ', '.se/calibration.yaml', 'Do not open']) assert(t.includes(w), 'names ' + w);
  for (const bad of ['mb-89', 'quackitect', 'obs-html']) assert(!t.includes(bad), 'generic: no ' + bad);
  seedStates(fake);
  const { page } = await open(b, fake);
  await ready(page);
  eq(await page.evaluate(() => document.getElementById('for-agents').getBoundingClientRect().height), 0, 'block not shown on the page');
  await page.click('#menu > summary');
  await page.click('#menu [data-action="help"]');
  await page.click('#help [data-chapter="agents"]');
  eq((await page.textContent('#agents-text')).trim(), t.trim(), 'chapter shows the same text');
});

test('T23 default poll every 10 s; several repositories are polled in turn, evenly spread', async (b, fake) => {
  seedStates(fake);
  {
    const { page, ctx } = await open(b, fake, { hash: '#api=' + fake.url });
    await ready(page);
    eq(await page.getAttribute('body', 'data-interval-ms'), '10000', 'default 10 s');
    await page.click('#menu > summary');
    await page.click('#menu [data-action="settings"]');
    eq(await page.inputValue('#s-interval'), '10', 'settings show 10');
    await ctx.close();
  }
  for (const r of ['acme/b', 'acme/c', 'acme/d']) fake.add({ repo: r, number: 1, title: 'X1 One', labels: ['se:package', 'se:iter-1'] });
  const { page } = await open(b, fake, { poll: 400, storage: { 'se-flow.repos': 'acme/proj\nacme/b\nacme/c\nacme/d' } });
  await ready(page);
  const n0 = fake.log.length;
  await until(() => fake.log.slice(n0).filter(isListPoll).length >= 16, 8000, '16 polls');
  const heads = fake.log.slice(n0).filter(isListPoll).slice(0, 16);
  const repo = (r) => r.path.split('/').slice(2, 4).join('/');
  const seq = heads.map(repo);
  for (let k = 4; k < seq.length; k++) eq(seq[k], seq[k - 4], 'round robin at ' + k);
  eq(new Set(seq.slice(0, 4)).size, 4, 'each repository once per round');
  const gaps = heads.slice(1).map((r, k) => r.t - heads[k].t);
  const avg = gaps.reduce((x, y) => x + y, 0) / gaps.length;
  assert(avg > 70 && avg < 160, 'probes spread about 100 ms apart, avg ' + avg.toFixed(0));
  assert(Math.max(...gaps) < 250, 'no burst gap: max ' + Math.max(...gaps));
  assert(Math.min(...gaps) > 30, 'not all at once: min ' + Math.min(...gaps));
});

test('T24 an answer moves the item at once, before any poll; a failed write puts it back with the error', async (b, fake) => {
  seedStates(fake);
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  const p0 = await polls(page);
  // Bless: GitHub answers slowly; the item moves to the buffer before the write is done.
  await openItem(page, 4);
  // se-flow: GitHub's answers are held, not timed: the move must show while nothing is answered.
  let go = fake.hold();
  await page.click('[data-item="4"] button[data-act="bless"]');
  await until(async () => (await items(page, 'buffer')).includes(4), 5000, 'moved to the buffer at once');
  eq(fake.issues.get(4).comments.length, 0, 'moved before the write');
  assert(!(await items(page, 'waiting')).includes(4), 'left the waiting queue');
  assert(!(await page.$('#problems [data-problem-item="4"]')), 'not a problem while the write runs');
  go();
  await until(() => fake.issues.get(4).labels.includes('se:input-blessed'), 10000, 'write done');
  // Bless an output: it leaves at once (done is not shown).
  await openItem(page, 7);
  go = fake.hold();
  await page.click('[data-item="7"] button[data-act="bless"]');
  await until(async () => !(await page.$('[data-item="7"]')), 5000, 'accepted item gone at once');
  eq(fake.issues.get(7).comments.length, 0, 'gone before the write');
  go();
  await until(() => fake.issues.get(7).labels.includes('se:output-blessed'), 10000, 'output bless written');
  eq(await polls(page), p0, 'no poll was needed');
  // A failed write: the item comes back to the waiting queue, with the error.
  fake.add({ number: 40, title: 'Fails', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  await page.click('#menu > summary');
  await page.click('#menu [data-action="refresh"]');
  await until(async () => (await items(page, 'waiting')).includes(40), 5000, 'new item shown');
  await openItem(page, 40);
  fake.failWrite = { status: 500, body: { message: 'Server Error' } };
  await comment(page, 40, 'Not like this.');
  await page.click('[data-item="40"] button[data-act="send-back"]');
  await until(async () => (await items(page, 'waiting')).includes(40) && (await page.textContent('[data-item="40"] .msg')).includes('Server Error'), 5000, 'back in waiting with the error');
  assert(await page.$('[data-item="40"] button[data-act="send-back"]'), 'buttons shown again');
  eq(await page.inputValue('[data-item="40"] .answer-text'), 'Not like this.', 'the text is kept');
  eq(fake.issues.get(40).comments.length, 0, 'nothing written');
});

// GitHub-style rendered body: headings in GitHub's wrapper.
const H = (n, t) => '<div class="markdown-heading" dir="auto"><h' + n + ' class="heading-element" dir="auto">' + t + '</h' + n + '><a class="anchor" href="#x"><svg></svg></a></div>';
const TICKET_IN = '<hr><div class="markdown-heading" dir="auto"><h2 class="heading-element">id: CP9</h2></div>' + H(1, 'CP9 A package') +
  H(2, 'For the person') + '<ol><li><strong>What you get:</strong> one thing.</li></ol>' +
  H(2, 'Bottom line') + '<p>Short bottom line.</p>' +
  H(2, 'Decisions') + '<table><thead><tr><th>#</th><th>Decision</th><th>Reason</th><th>Rejected</th></tr></thead><tbody><tr><td>D1</td><td>' + 'averyveryverylongwordwithoutspaces'.repeat(4) + '</td><td>why</td><td>other</td></tr></tbody></table>' +
  '<details><summary>More detail</summary><p>Inner detail text.</p></details>' +
  H(2, 'Tests') + '<p>Test list text.</p><p><img src="https://images.example.com/x.png" alt="diagram"></p>';
const TICKET_OUT = TICKET_IN + H(2, 'Design output') + H(3, 'For the person') + '<ul><li>Built the thing.</li></ul>' + H(3, 'Details') + '<p>Long output text.</p>';

test('T25 an open item shows the ticket: bottom line first, the rest folded, safe', async (b, fake) => {
  fake.add({ number: 50, title: 'CP9 Input', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: BODY_X, body_html: TICKET_IN });
  fake.add({ number: 51, title: 'CP9 Output', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: BODY_X, body_html: TICKET_OUT });
  const { page, outside } = await open(b, fake);
  await ready(page);
  await openItem(page, 50);
  const vis = (sel) => page.isVisible('[data-item="50"] ' + sel);
  assert(await page.isVisible('[data-item="50"] .ticket >> text=What you get'), 'For the person open');
  assert(await page.isVisible('[data-item="50"] .ticket >> text=Short bottom line'), 'bottom line open');
  assert(await page.isVisible('[data-item="50"] .ticket >> text=CP9 A package'), 'title open');
  for (const t of ['Decisions', 'Tests']) {
    assert(await page.isVisible('[data-item="50"] details.fold > summary >> text=' + t), t + ' folded, its heading shown');
    eq(await page.$eval('[data-item="50"] details.fold[data-section="' + t + '"]', (d) => d.open), false, t + ' closed');
  }
  assert(!(await page.isVisible('[data-item="50"] .ticket >> text=Test list text')), 'folded text hidden');
  assert(!(await page.isVisible('[data-item="50"] .ticket >> text=id: CP9')), 'front matter not shown open');
  await page.click('[data-item="50"] details.fold[data-section="Tests"] > summary');
  assert(await page.isVisible('[data-item="50"] .ticket >> text=Test list text'), 'opens on a tap');
  // Safe: no image loaded, a link instead; details from the body kept.
  eq((await page.$$('[data-item="50"] .ticket img')).length, 0, 'no image element');
  eq(await page.getAttribute('[data-item="50"] .ticket a.image-link', 'href'), 'https://images.example.com/x.png', 'image as a link');
  assert(!outside.some((u) => u.includes('images.example.com')), 'image not loaded');
  await page.click('[data-item="50"] details.fold[data-section="Decisions"] > summary');
  assert(await page.isVisible('[data-item="50"] .ticket details:not(.fold) > summary >> text=More detail'), 'body details kept');
  // Design output: it comes first and open, with its own For the person; the design input folded below.
  await openItem(page, 51);
  const first = await page.$eval('[data-item="51"] .ticket', (t) => t.firstElementChild.dataset.section);
  eq(first, 'Design output', 'Design output first');
  assert(await page.isVisible('[data-item="51"] .ticket >> text=Built the thing'), 'output summary open');
  eq(await page.$eval('[data-item="51"] details.fold[data-section="Details"]', (d) => d.open), false, 'output details folded');
  eq(await page.$eval('[data-item="51"] details.fold[data-section="Design input"]', (d) => d.open), false, 'design input folded');
  assert(!(await page.isVisible('[data-item="51"] .ticket >> text=What you get')), 'input summary folded away');
});

test('T26 the open ticket reads on a phone 412 px wide', async (b, fake) => {
  fake.add({ number: 50, title: 'CP9 Input', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: BODY_X, body_html: TICKET_IN });
  const { devices } = require('playwright');
  const ctx = await b.newContext(devices['Pixel 7']);
  await ctx.addInitScript((p) => { if (!sessionStorage.getItem('preset')) { for (const k in p) localStorage.setItem(k, p[k]); sessionStorage.setItem('preset', '1'); } }, { 'se-flow.token': TOKEN, 'se-flow.repo': 'acme/proj' });
  const page = await ctx.newPage();
  await page.goto(PAGE_URL + '#api=' + fake.url + '&poll=150&view=queues');
  await ready(page);
  await openItem(page, 50);
  for (const d of await page.$$('[data-item="50"] details.fold')) await d.evaluate((x) => { x.open = true; });
  await phoneCheck(page, 'open ticket, all sections open');
});

test('T27 only se:wait-input and se:wait-output wait for the person, also between two label calls', async (b, fake) => {
  seedStates(fake);
  for (const [poll, fast] of [[150, false], [60000, true]]) {
    const f = fake;
    const n = fast ? 61 : 60;
    f.add({ number: n, title: 'AB2.4 Transcript reader', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
    const { page, ctx } = await open(b, f, { poll });
    await ready(page);
    const step = async () => { if (fast) { await page.click('#menu > summary'); await page.click('#menu [data-action="refresh"]'); await ready(page); } else { const p0 = await polls(page); await until(async () => (await polls(page)) >= p0 + 2, 5000, 'two polls'); } };
    const where = async () => { for (const q of ['waiting', 'working', 'buffer']) if ((await items(page, q)).includes(n)) return q; return 'none'; };
    await openItem(page, n);
    await page.click('[data-item="' + n + '"] button[data-act="bless"]');
    await until(() => f.issues.get(n).labels.includes('se:input-blessed'), 5000, 'blessed');
    // The integrator moves it on in two calls; a poll may fall between them.
    const swap = async (from, to, mid, final) => {
      f.change(n, (i) => { i.labels = i.labels.filter((l) => l !== from); });
      await step();
      eq(await where(), mid, (fast ? 'refresh' : 'poll') + ': with no state label after ' + from);
      f.change(n, (i) => { i.labels.push(to); });
      await step();
      eq(await where(), final, (fast ? 'refresh' : 'poll') + ': ' + to);
    };
    await swap('se:input-blessed', 'se:build', 'buffer', 'working');
    await swap('se:build', 'se:wait-output', 'buffer', 'waiting');
    const tag = await page.textContent('[data-item="' + n + '"] .tag');
    assert(!tag.includes('building'), 'the waiting item does not say building: ' + tag);
    await ctx.close();
  }
});

test('T28 one bless button: text in the box makes it a bless with changes', async (b, fake) => {
  seedStates(fake);
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await openItem(page, 7);
  eq(JSON.stringify(await page.$$eval('[data-item="7"] button[data-act]', (bs) => bs.map((x) => x.textContent.trim()))), '["Bless","Send back","Park","Comment"]', 'output: Bless, Send back, Park and Comment');
  await page.click('[data-item="7"] button[data-act="bless"]');
  await until(() => fake.issues.get(7).comments.length === 1, 5000, 'accepted');
  eq(JSON.parse(/se:answer (\{.*\}) -->/.exec(fake.issues.get(7).comments[0].body)[1]).act, 'bless', 'empty box: plain bless');
  await openItem(page, 4);
  await comment(page, 4, '  Use the short name.  ');
  await page.click('[data-item="4"] button[data-act="bless"]');
  await until(() => fake.issues.get(4).comments.length === 1, 5000, 'blessed');
  const c = fake.issues.get(4).comments[0].body;
  eq(JSON.parse(/se:answer (\{.*\}) -->/.exec(c)[1]).act, 'bless-with-changes', 'text: bless with changes');
  assert(c.includes('Use the short name.'), 'text written');
  const help = await page.textContent('#help [data-chapter-body="queues"]');
  assert(!help.includes('Bless with changes</b>') && help.includes('comment bubble'), 'help explains the one button');
});

test('T29 design outputs are apart from design inputs: their own part, the design output first', async (b, fake) => {
  seedStates(fake);
  const { page } = await open(b, fake, { storage: NO_MVPS });
  await ready(page);
  const part = async (name) => page.$$eval('[data-queue="waiting"] [data-part="' + name + '"] [data-item]', (els) => els.map((e) => Number(e.dataset.item)));
  eq(JSON.stringify(await part('input')), '[4]', 'design inputs part');
  eq(JSON.stringify(await part('output')), '[7]', 'built part');
  assert((await page.textContent('[data-queue="waiting"] [data-part="input"] .part-head')).includes('Design inputs: bless the plan'), 'input heading');
  assert((await page.textContent('[data-queue="waiting"] [data-part="output"] .part-head')).includes('Design outputs: bless the result'), 'output heading');
  eq((await page.textContent('[data-item="7"] .tag')).trim(), '30 min', 'no state word under its part heading: only its time');
  await openItem(page, 7);
  assert((await page.textContent('[data-item="7"] .panel .meta')).includes('Design output: bless the result'), 'panel says design output');
  eq(await page.$eval('[data-item="7"] .ticket', (t) => t.firstElementChild.dataset.section), 'Design output', 'design output first');
  eq(await page.$eval('[data-item="7"] details.fold[data-section="Design input"] > summary', (x) => x.textContent), 'Design input (blessed before)', 'blessed input folded below');
  // One part empty: it hides; the other stays.
  fake.change(7, (i) => { i.labels = i.labels.filter((l) => l !== 'se:wait-output').concat(['se:build']); });
  await until(async () => !(await page.isVisible('[data-queue="waiting"] [data-part="output"]')), 3000, 'empty part hidden');
});

test('T30 worker limit in the settings; blessed items wait in plan order, the first is next', async (b, fake) => {
  for (const [n, t] of [[1, 'AB1.1 One'], [2, 'AB1.2 Two'], [3, 'AB1.3 Three']]) fake.add({ number: n, title: t, labels: ['se:package', 'se:iter-2', 'se:build'] });
  for (const [n, t] of [[4, 'CD2.10 Later'], [5, 'CD2.2 First'], [6, 'AB9.1 Earliest group']]) fake.add({ number: n, title: t, labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: INPUT_BODY, comments: [{ body: answer('input', 'bless', INPUT_BODY) }] });
  fake.add({ number: 7, title: 'EF1 Ready', labels: ['se:package', 'se:iter-2'] });
  const { page } = await open(b, fake, { poll: 150 });
  await ready(page);
  const part = async (name) => page.$$eval('[data-queue="buffer"] [data-part="' + name + '"] [data-item]', (els) => els.map((e) => Number(e.dataset.item)));
  eq(JSON.stringify(await part('blessed')), '[6,5,4]', 'blessed in plan order');
  assert((await page.textContent('[data-item="6"] .tag')).includes('next'), 'first is next');
  assert(!(await page.textContent('[data-item="5"] .tag')).includes('next'), 'only the first');
  eq((await page.textContent('[data-queue="buffer"] [data-part="blessed"] .part-head')).trim(), 'Blessed, waiting for a free worker', 'no building n of m (DEC-U69)');
  eq(JSON.stringify(await part('ready')), '[7]', 'ready part');
  await page.click('#menu > summary');
  await page.click('#menu [data-action="settings"]');
  eq(await page.inputValue('#s-workers'), '4', 'setting default 4');
  await page.fill('#s-workers', '2');
  await page.click('#s-save');
  eq(await page.evaluate(() => localStorage.getItem('se-flow.workers')), '2', 'setting kept');
});

test('T31a a card with more than 100 comments shows each new reply, and reads the pages in between', async (b, fake) => {
  const many = Array.from({ length: 230 }, (_, k) => ({ body: 'Remark ' + k + '.', user: { login: 'github-actions[bot]', type: 'Bot' }, author_association: 'NONE' }));
  many[150] = { body: answer('input', 'send-back', INPUT_BODY) };
  fake.add({ number: 60, title: 'AA1 Long talk', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY, comments: many });
  const { page } = await open(b, fake, { storage: NO_MVPS });
  await ready(page);
  await until(async () => (await page.textContent('[data-item="60"] .tag')).includes('reply'), 3000, 'the replies after the answer on the second page');
  await openItem(page, 60);
  const newest = async () => (await page.$$eval('[data-item="60"] .replies .reply-body', (els) => els.map((e) => e.textContent.trim())))[0];
  eq(await newest(), 'Remark 229.', 'the newest reply');
  fake.change(60, (i) => { i.comments.push(fake.mkComment({ body: 'The new reply.' })); });
  // The row the person reads stays as it is; opened again, it has the new reply.
  const again = async () => { for (let k = 0; k < 2; k++) await page.click('[data-item="60"] .fold-btn'); return (await newest()) === 'The new reply.'; };
  await until(again, 9000, 'the reply that came since');
});

test('T31e a draw asks for the iteration once for each repository, not once for each card, and draws the plan only where it shows (R5.h)', async (b, fake) => {
  for (let n = 1; n <= 60; n++) fake.add({ number: n, title: 'AA' + n + ' One', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  const { page } = await open(b, fake, { view: 'queues' });
  await ready(page);
  await page.evaluate(() => { window.asked = 0; const get = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { if (k === 'se-flow.iter') window.asked += 1; return get.call(this, k); }; });
  fake.change(1, (i) => { i.title = 'AA1 Changed'; });
  await until(async () => /Changed/.test(await page.textContent('[data-item="1"]')), 3000, 'the change is drawn');
  const asked = await page.evaluate(() => window.asked);
  assert(asked > 0 && asked < 30, 'asked ' + asked + ' times');
  eq(await page.$$eval('#plan-list .plan-row', (l) => l.length), 0, 'the hidden plan');
  await page.click('[data-tab="plan"]');
  eq(await page.$$eval('#plan-list .plan-row', (l) => l.length), 60, 'the plan');
});

test('T31f a card that closes while the list is read page by page hides no other card (R5.i)', async (b, fake) => {
  for (let n = 1; n <= 130; n++) fake.add({ number: n, title: 'AA' + n + ' One', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  const { page } = await open(b, fake, { list: 4000, storage: NO_MVPS });
  await ready(page);
  eq(await count(page, 'waiting'), 130, 'all wait');
  let closed = 0;
  // The list has changed, so all of it is read again: a card of the first page closes before the second page is sent.
  fake.failFn = (r) => {
    if (!closed && isWholeList(r) && r.query.page === '2') { closed = Number(first); fake.change(closed, (i) => { i.state = 'closed'; }); }
    return null;
  };
  let first = 0;
  fake.onList = (rec, list) => { if (!first && isWholeList(rec) && list.length) first = list[0].number; };
  fake.change(65, (i) => { i.title = 'AA65 Changed'; });
  await until(() => closed, 9000, 'the second page is asked for');
  await until(async () => (await count(page, 'waiting')) < 130, 5000, 'the closed card is gone');
  await page.waitForTimeout(300);
  eq(await count(page, 'waiting'), 129, 'every open card still waits');
});

test('T31d a card that waits and is not among the queues is named in each view, never "Nothing waits for you" alone (R5.d, R8.c)', async (b, fake) => {
  const wait = (iter) => ['se:package', 'se:wait-input'].concat(iter ? ['se:iter-' + iter] : []);
  fake.add({ number: 1, title: 'AA1 Bless me', labels: wait(2), body: INPUT_BODY });
  fake.add({ number: 2, title: 'AA2 Fails a check', labels: wait(2), body: NO_EST(INPUT_BODY) });
  fake.add({ number: 3, title: 'AA3 In two states', labels: wait(2).concat('se:input-blessed'), body: INPUT_BODY });
  fake.add({ number: 4, title: 'AA4 No iteration', labels: wait(), body: INPUT_BODY });
  fake.add({ number: 5, title: 'AA5 Designing, fails', labels: ['se:package', 'se:iter-2', 'se:design'], body: 'x' });
  const { page } = await open(b, fake, { view: 'mvp' });
  await ready(page);
  const note = () => page.textContent('#not-shown');
  for (const tab of ['mvp', 'groups', 'queues']) {
    await page.click('[data-tab="' + tab + '"]');
    assert(/2 cards that wait for you are not in the queue, for they have a problem: #2, #3/.test(await note()), tab + ': ' + await note());
    assert(/1 card that waits for you is outside the iteration shown: #4/.test(await note()), tab + ': ' + await note());
  }
  await page.click('#not-shown button');
  eq(await page.getAttribute('#problems-list', 'open'), '', 'the problems are open');
  fake.change(1, (i) => { i.labels = ['se:package', 'se:iter-2', 'se:design']; });
  await until(async () => (await items(page, 'waiting')).length === 0, 3000, 'the queue is empty');
  await page.click('[data-tab="mvp"]');
  eq(await page.textContent('#sw-empty'), 'Nothing else waits for you.', 'MVP');
  await page.click('[data-tab="groups"]');
  eq(await page.textContent('#g-empty'), 'Nothing else waits for you.', 'Groups');
  // All right again: no word of it.
  for (const n of [2, 3, 4]) fake.change(n, (i) => { i.labels = ['se:package', 'se:iter-2', 'se:design']; });
  await until(() => page.isHidden('#not-shown'), 3000, 'no note');
});

test('T31b a change read just before the connection goes is drawn when it is back', async (b, fake) => {
  fake.add({ number: 1, title: 'AA1 Design', labels: ['se:package', 'se:iter-2', 'se:design'], body: INPUT_BODY });
  const { page } = await open(b, fake);
  await ready(page);
  // The page asks twice after a change: for the change, and for the ETag of the next poll. The second ask is lost.
  let lost = 0;
  const since = new Set();
  fake.failFn = (r) => { if (!isListPoll(r) || r.status) return null; if (!since.size) { since.add(r.query.since); return null; } if (since.has(r.query.since) || lost > 1) return null; lost += 1; return { status: 502 }; };
  fake.change(1, (i) => { i.labels = ['se:package', 'se:iter-2', 'se:wait-input']; });
  await until(() => lost > 0, 5000, 'the lost ask');
  await until(async () => (await items(page, 'waiting')).includes(1), 3000, 'the card under Waiting for you');
});

test('T31c a phone that ends the page between the answer and its label: the next start finishes the answer', async (b, fake) => {
  fake.add({ number: 4, title: 'AA1 Input', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  // Hosted, as the person opens it: from file://, Chromium now and then gives a new page an old localStorage.
  const site = await hosted({ noWorker: true });
  const { page, ctx } = await open(b, fake, { storage: NO_MVPS, site });
  await ready(page);
  await openItem(page, 4);
  fake.failFn = (r) => (/labels/.test(r.path) && r.method !== 'GET' ? { status: 502 } : null);
  await page.click('[data-item="4"] button[data-act="bless"]');
  await until(async () => (await page.textContent('#banner')).includes('label change failed'), 5000, 'the message');
  const url = page.url();
  await page.close();
  fake.failFn = null;
  eq(fake.issues.get(4).labels.join(), 'se:package,se:iter-2,se:wait-input', 'the card still waits');
  const again = await ctx.newPage();
  await again.addInitScript((r) => { localStorage.setItem('se-flow.repo', r); localStorage.setItem('se-flow.token', 'tok-person'); }, fake.owner + '/' + fake.repo);
  await again.goto(url);
  await ready(again);
  await until(() => fake.issues.get(4).labels.join() === 'se:package,se:iter-2,se:input-blessed', 3000, 'the card has moved');
  eq(fake.issues.get(4).comments.length, 1, 'one record');
  eq((await items(again, 'waiting')).length, 0, 'it waits no more');
});

test('T31 agent replies after the person\'s answer show at the top of the item, newest first', async (b, fake) => {
  seedStates(fake);
  fake.add({ number: 60, title: 'AB5 Replied', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY, comments: [
    { body: 'An early comment before any answer.', user: { login: 'agent', type: 'User' } },
    { body: answer('input', 'send-back', INPUT_BODY) + '\n\nWhy two tabs?' },
    { body: 'Reworked: **one tab** now.', user: { login: 'pat-person', type: 'User' }, performed_via_github_app: { slug: 'claude' } },
    { body: 'Also renamed the button.', user: { login: 'pat-person', type: 'User' }, performed_via_github_app: { slug: 'claude' } },
  ] });
  fake.add({ number: 61, title: 'AB6 Answered last', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY, comments: [
    { body: 'Some note.' }, { body: answer('input', 'send-back', INPUT_BODY) + '\n\nNo.' } ] });
  const { page } = await open(b, fake);
  await ready(page);
  assert((await page.textContent('[data-item="60"] .tag')).includes('reply'), 'queue marks the reply');
  assert(!(await page.textContent('[data-item="61"] .tag')).includes('reply'), 'no reply after the newest answer');
  assert(!(await page.textContent('[data-item="4"] .tag')).includes('reply'), 'no reply without any answer');
  await openItem(page, 60);
  const head = await page.textContent('[data-item="60"] .replies .replies-head');
  assert(head.includes('Reply to your note'), 'heading');
  const texts = await page.$$eval('[data-item="60"] .replies .reply-body', (els) => els.map((e) => e.textContent.trim()));
  eq(JSON.stringify(texts), JSON.stringify(['Also renamed the button.', 'Reworked: one tab now.']), 'newest first');
  assert((await page.innerHTML('[data-item="60"] .replies')).includes('<strong>one tab</strong>'), 'rendered like the body');
  const first = await page.$eval('[data-item="60"] .panel', (p) => [...p.children].findIndex((c) => c.classList.contains('replies')) < [...p.children].findIndex((c) => c.classList.contains('ticket')));
  assert(first, 'replies above the ticket');
  await openItem(page, 61);
  eq((await page.$$('[data-item="61"] .replies')).length, 0, 'no reply section');
});

const FM = (est) => '---\nid: X\n' + (est != null ? 'estimate_min: ' + est + '\n' : '') + '---\n# T\n\n## For the person\n\n- x\n';
const iso = (ms) => new Date(ms).toISOString();
function built(fake, n, title, est, realMin, labels, state) {
  const t0 = Date.parse('2026-02-01T10:00:00Z') + n * 3600e3;
  fake.add({ number: n, title, state: state || 'open', labels: ['se:package', 'se:iter-2'].concat(labels), body: FM(est),
    comments: labels.includes('se:accepted') ? [{ body: answer('output', 'bless', FM(est)) }] : [],
    events: [{ event: 'labeled', label: 'se:build', at: iso(t0) }, { event: 'unlabeled', label: 'se:build', at: iso(t0 + realMin * 60e3) }, { event: 'labeled', label: 'se:wait-output', at: iso(t0 + realMin * 60e3) }] });
}

const CAL = (rows) => '# Agents: do not read this file.\nbuilds:\n' + rows.map(([e, r], k) => '  - item: acme/proj#' + (100 + k) + '\n    estimate_min: ' + e + '\n    real_min: ' + r + '\n').join('');
test('T32 estimates: calibrated silently from the file in Git; one time per queue; no text about it', async (b, fake) => {
  fake.files.set('acme/proj@:.se/calibration.yaml', CAL([[30, 60], [20, 20], [10, 30]]));
  fake.add({ number: 4, title: 'BB1.1 Building', labels: ['se:package', 'se:iter-2', 'se:build'], body: FM(30), events: [{ event: 'labeled', label: 'se:build', at: iso(Date.now() - 20 * 60e3) }] });
  for (const [n, t, e] of [[6, 'CC1.1 Small', 15], [7, 'CC1.2 Big', 45]])
    fake.add({ number: n, title: t, labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: FM(e), comments: [{ body: answer('input', 'bless', FM(e)) }] });
  const { page, ctx } = await open(b, fake, { poll: 300 });
  await ready(page);
  // Factor 2.0 (the median of 2, 1 and 3). #4 shows 60 min; #6 30 min, #7 90 min; each header sums its rows (CP1.9).
  await until(async () => (await page.textContent('[data-item="6"] .tag')).includes('30 min'), 5000, 'factor');
  assert((await page.textContent('[data-item="7"] .tag')).includes('1 h 30 min'), 'item: hours and minutes');
  eq(await page.textContent('[data-queue="working"] .qtime'), '1 h', 'being worked on: the sum of its rows');
  eq(await page.textContent('[data-queue="buffer"] .qtime'), '2 h', 'buffer: the sum of its rows');
  const view = await page.textContent('#view-queues');
  assert(!/without estimate|alibrat|target|left|workers/i.test(view), 'no detail text: ' + view.slice(0, 300));
  eq(fake.log.filter((r) => r.method !== 'GET').length, 0, 'nothing written to GitHub');
  // A reload asks the file with its ETag; no events are read for the times (CP1.9).
  const reads = fake.eventReads;
  await page.reload();
  await ready(page);
  await until(async () => (await page.textContent('[data-item="6"] .tag')).includes('30 min'), 5000, 'factor after reload');
  eq((fake.eventReads || 0) - (reads || 0), 0, 'no events read for the times');
  // No target anywhere: not in the settings, not in the help.
  await page.click('#menu > summary');
  await page.click('#menu [data-action="settings"]');
  eq((await page.$$('#s-target')).length, 0, 'no target setting');
  assert(!/target/i.test(await page.textContent('#help')), 'no target in the help');
  await ctx.close();
});

test('T33 not calibrated yet below 3 entries in the file: factor 1', async (b, fake) => {
  fake.files.set('acme/proj@:.se/calibration.yaml', CAL([[30, 60], [20, 40]]));
  fake.add({ number: 6, title: 'CC1.1 Small', labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: FM(15), comments: [{ body: answer('input', 'bless', FM(15)) }] });
  const { page } = await open(b, fake);
  await ready(page);
  await until(async () => (await page.textContent('[data-item="6"] .tag')).includes('15 min'), 5000, 'factor 1');
  assert(!/alibrat/i.test(await page.textContent('#view-queues')), 'no calibration text');
});

const VERSIONS = H(2, 'Versions') + '<table><thead><tr><th>Version</th><th>Date</th><th>Event</th><th>What changed</th></tr></thead><tbody>' +
  '<tr><td>v1</td><td>2026-12-01</td><td>Initial version</td><td>Design input written.</td></tr>' +
  '<tr><td>v2</td><td>2026-12-03</td><td>Changed after send-back</td><td>One tab now.</td></tr></tbody></table>';

test('T34 the versions list: open at the top, the person\'s actions merged in, newest first', async (b, fake) => {
  fake.add({ number: 70, title: 'AB7 Versioned', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: BODY_X,
    body_html: VERSIONS + H(2, 'For the person') + '<ol><li>Summary line.</li></ol>' + H(2, 'Decisions') + '<p>Folded.</p>',
    comments: [{ body: answer('input', 'send-back', 'x') + '\n\nWhy two tabs? Use one. More words.', created_at: '2026-12-02T09:00:00Z' }] });
  fake.issues.get(70).comments[0].created_at = '2026-12-02T09:00:00Z';
  const { page } = await open(b, fake);
  await ready(page);
  await openItem(page, 70);
  const first = await page.$eval('[data-item="70"] .ticket', (t) => t.firstElementChild.className);
  assert(first.includes('versions'), 'versions first: ' + first);
  eq(await page.$$eval('[data-item="70"] details.fold[data-section="Versions"]', (x) => x.length), 0, 'never folded');
  const rows = await page.$$eval('[data-item="70"] .versions .version-row', (r) => r.map((x) => x.dataset.kind + ': ' + x.textContent.replace(/\s+/g, ' ').trim()));
  eq(rows.length, 3, 'two versions and one action: ' + JSON.stringify(rows));
  assert(rows[0].startsWith('agent:') && rows[0].includes('v2') && rows[0].includes('One tab now.'), 'newest first: ' + rows[0]);
  assert(rows[1].startsWith('person:') && rows[1].includes('Your action') && rows[1].includes('Sent back') && rows[1].includes('Why two tabs?') && !rows[1].includes('More words'), 'person row, first sentence: ' + rows[1]);
  assert(rows[2].includes('v1') && rows[2].includes('Initial version'), 'oldest last: ' + rows[2]);
  assert((await page.textContent('[data-item="70"] .summary')).includes('Summary line.'), 'For the person still found');
  assert(!(await page.textContent('[data-item="70"] .summary')).includes('Initial version'), 'summary skips the versions');
  assert(await page.isVisible('[data-item="70"] .versions'), 'open');
});

test('T106 se-flow #27: each version row names its model: v2 · date · event · model — what changed; an old table without the column still reads', async (b, fake) => {
  const withModel = H(2, 'Versions') + '<table><thead><tr><th>Version</th><th>Date</th><th>Event</th><th>Model</th><th>What changed</th></tr></thead><tbody>' +
    '<tr><td>v1</td><td>2026-12-01</td><td>Initial version</td><td></td><td>Design input written.</td></tr>' +
    '<tr><td>v2</td><td>2026-12-21</td><td>Build</td><td>sonnet</td><td>Built it.</td></tr></tbody></table>';
  fake.add({ number: 71, title: 'AB8 Modelled', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: BODY_X,
    body_html: withModel + H(2, 'For the person') + '<ol><li>Summary line.</li></ol>' });
  fake.add({ number: 70, title: 'AB7 Versioned', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: BODY_X,
    body_html: VERSIONS + H(2, 'For the person') + '<ol><li>Summary line.</li></ol>' });
  const { page, errors } = await open(b, fake, { storage: NO_MVPS });
  await ready(page);
  const rowsOf = (n) => page.$$eval('[data-item="' + n + '"] .versions .version-row', (r) => r.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
  await openItem(page, 71);
  eq(JSON.stringify(await rowsOf(71)), JSON.stringify(['v2 · 2026-12-21 · Build · sonnet — Built it.', 'v1 · 2026-12-01 · Initial version — Design input written.']), 'the model in the row');
  eq(await page.textContent('[data-item="71"] .versions .version-model'), 'sonnet', 'the model is its own element');
  await openItem(page, 70);
  eq((await rowsOf(70))[0], 'v2 · 2026-12-03 · Changed after send-back — One tab now.', 'an old table reads as before');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T35 flow tags: BUFnn frees packages, DEPnn counts all that depend; two digits; read only where needed', async (b, fake) => {
  fake.add({ number: 1, title: 'AA1 Root', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  fake.add({ number: 2, title: 'AA2 Second', labels: ['se:package', 'se:iter-2'], blockedBy: [1] });
  fake.add({ number: 3, title: 'AA3 Third', labels: ['se:package', 'se:iter-2'], blockedBy: [1, 2] });
  fake.add({ number: 4, title: 'AA4 Fourth', labels: ['se:package', 'se:iter-2'], blockedBy: [3] });
  fake.add({ number: 7, title: 'AA7 Done', state: 'closed', labels: ['se:package', 'se:iter-2'] });
  fake.add({ number: 8, title: 'AA8 Eighth', labels: ['se:package', 'se:iter-2'], blockedBy: [7, 1] });
  fake.add({ repo: 'acme/other', number: 1, title: 'BB1 Other root', labels: ['se:package', 'se:iter-2', 'se:build'] });
  fake.add({ number: 5, title: 'AA5 Cross', labels: ['se:package', 'se:iter-2'], blockedBy: [{ repo: 'acme/other', number: 1 }] });
  const { page } = await open(b, fake, { poll: 150, storage: { 'se-flow.repos': 'acme/proj\nacme/other' } });
  await ready(page);
  const tags = async (sel) => (await page.textContent(sel + ' .flow')).replace(/\s+/g, ' ').trim();
  await until(async () => (await tags('[data-key="acme/proj#1"]')) === 'BUF02 DEP04', 5000, 'tags of #1: ' + await tags('[data-key="acme/proj#1"]').catch(() => ''));
  eq(await tags('[data-key="acme/other#1"]'), 'BUF01 DEP01', 'cross-repository');
  await page.click('#tabs [data-tab="plan"]');
  eq(await tags('#plan [data-key="acme/proj#3"]'), 'BUF01 DEP01', 'plan: #3');
  eq(await tags('#plan [data-key="acme/proj#2"]'), 'BUF00 DEP02', 'plan: #2');
  assert(await page.$eval('#plan [data-key="acme/proj#2"] .buf', (x) => x.classList.contains('zero')), 'zero dimmed');
  eq(fake.depReads, 5, 'dependencies read only for issues with blockers');
  // A change to one issue re-reads only that issue's dependencies.
  const r0 = fake.depReads;
  fake.change(4, (i) => { i.blockedBy = [3, 2]; });
  await until(async () => (await tags('#plan [data-key="acme/proj#2"]')) === 'BUF00 DEP02', 3000, 'still');
  await until(() => fake.depReads > r0, 3000, 'one re-read');
  await new Promise((r) => setTimeout(r, 600));
  eq(fake.depReads - r0, 1, 'only the changed issue');
  await page.click('#tabs [data-tab="queues"]');
  await page.setViewportSize({ width: 412, height: 900 });
  await phoneCheck(page, 'queues with flow tags');
});

test('T36 a reload draws the saved state at once; the marks stay grey until each repository answers 304', async (b, fake) => {
  seedStates(fake);
  fake.add({ repo: 'acme/obs', number: 1, title: 'OB1 Other', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  const { page } = await open(b, fake, { poll: 60000, storage: { 'se-flow.mvps': '0', 'se-flow.repos': 'acme/proj\nacme/obs' } });
  await ready(page);
  await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'saved');
  // Whole cards in IndexedDB (CP1.17); nothing in localStorage.
  eq(await page.evaluate(() => localStorage.getItem('se-flow.cache')), null, 'no saved state in localStorage');
  const whole = await savedState(page);
  assert(whole && whole.issues.some((i) => (i.body || '').includes('Technical text')), 'the bodies whole');
  const n0 = fake.log.length;
  // se-flow: GitHub's answers are held, not timed.
  const go = fake.hold();
  await page.reload();
  await page.waitForSelector('body[data-ready="1"]');
  eq(JSON.stringify(await items(page, 'waiting')), '[4,1,7]', 'queues from the saved state');
  eq(fake.log.slice(n0).filter((r) => r.path.endsWith('/issues')).length <= 2, true, 'drawn before GitHub answered');
  // The marks are the only sign of an old state: grey until confirmed; no banner, no text.
  eq(await page.getAttribute('body', 'data-conn'), 'idle', 'grey while checking');
  eq(JSON.stringify(await page.$$eval('#where .conn', (cs) => cs.map((c) => c.dataset.state))), '["checking","checking"]', 'repository marks grey');
  eq((await page.textContent('#banner')).trim(), '', 'no banner');
  go();
  await page.waitForSelector('body[data-conn="live"]', { timeout: 5000 });
  await until(async () => JSON.stringify(await page.$$eval('#where .conn', (cs) => cs.map((c) => c.dataset.state))) === '["warn","ok"]', 5000, 'marks in colour: a card of the first one stands still');
  const reqs = fake.log.slice(n0).filter((r) => r.path.endsWith('/issues'));
  eq(reqs.length, 2, 'only two issue requests: ' + reqs.map((r) => r.path + '?' + new URLSearchParams(r.query)).join(' '));
  assert(reqs.every((r) => isListPoll(r) && r.status === 304 && r.inm), 'two asks for changes with If-None-Match, both 304');
  // A changed issue: one since read; its comments are asked with their ETag.
  const n2 = fake.log.length;
  fake.change(5, (i) => { i.title = 'Blessed input, new title'; });
  await page.reload();
  await until(async () => (await page.textContent('[data-item="5"] .title')) === 'Blessed input, new title', 5000, 'change read');
  await new Promise((r) => setTimeout(r, 300));
  const after = fake.log.slice(n2).filter((r) => /\/comments/.test(r.path));
  eq(JSON.stringify(after.map((r) => r.path)), '["/repos/acme/proj/issues/5/comments"]', 'comments of the changed issue only');
  assert(after[0].inm, 'with If-None-Match');
  // Clear cache: the next load reads everything again.
  await page.click('#menu > summary');
  await page.click('#menu [data-action="settings"]');
  eq(await page.$('#s-requests'), null, 'no request counter');
  const n1 = fake.log.length;
  await page.click('#s-clear');
  await until(async () => fake.log.slice(n1).some((r) => r.query.state === 'open' && r.path.endsWith('/issues') && r.query.per_page !== '1'), 5000, 'full read after clear');
  await ready(page);
  const help = await page.textContent('#help [data-chapter-body="cache"]');
  assert(help.includes('IndexedDB') && help.includes('Clear cache'), 'help chapter on the cache');
});

test('T37 an answer collapses the item to its row and removes it; the next row takes its place; the buffer row shows the answer', async (b, fake) => {
  for (let n = 1; n <= 12; n++) fake.add({ number: n, title: 'AA' + n + ' Item ' + n, labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  // Rows below the waiting queue, so the page is long enough to scroll the next queue into place.
  for (let n = 21; n <= 32; n++) fake.add({ number: n, title: 'BB' + n + ' Ready ' + n });
  const { page } = await open(b, fake, { poll: 60000 });
  await page.setViewportSize({ width: 412, height: 800 });
  await ready(page);
  await openItem(page, 5);
  // The person reads down to the buttons: the row's top is above the screen.
  await page.$eval('[data-item="5"] button[data-act="send-back"]', (x) => x.scrollIntoView({ block: 'end' }));
  await comment(page, 5, 'Not clear.\nWhat is the outcome?');
  const y0 = Math.max(0, await page.$eval('[data-item="5"]', (x) => x.getBoundingClientRect().top));
  // se-flow: GitHub's answers are held while the test looks: "at once" means before any answer, not within a time.
  let go = fake.hold();
  await page.click('[data-item="5"] button[data-act="send-back"]');
  await until(async () => !(await items(page, 'waiting')).includes(5), 5000, 'left the waiting queue at once');
  eq(await page.$eval('[data-item="5"]', (x) => x.open), false, 'collapsed to one row');
  const y6 = await page.$eval('[data-item="6"]', (x) => x.getBoundingClientRect().top);
  assert(Math.abs(y6 - y0) <= 2, 'the next row takes the place of the answered one: ' + y6 + ' vs ' + y0);
  assert((await items(page, 'buffer')).includes(5), 'in the buffer');
  go();
  await until(() => fake.issues.get(5).labels.includes('se:sent-back'), 10000, 'write done');
  // The last row of a part: the next part or queue takes its place.
  await openItem(page, 12);
  await page.$eval('[data-item="12"] button[data-act="bless"]', (x) => x.scrollIntoView({ block: 'end' }));
  const z0 = Math.max(0, await page.$eval('[data-item="12"]', (x) => x.getBoundingClientRect().top));
  go = fake.hold();
  await page.click('[data-item="12"] button[data-act="bless"]');
  await until(async () => !(await items(page, 'waiting')).includes(12), 5000, 'blessed item left at once');
  const zw = await page.$eval('[data-queue="working"]', (x) => x.getBoundingClientRect().top);
  assert(Math.abs(zw - z0) <= 2, 'the queue after it takes its place: ' + zw + ' vs ' + z0);
  go();
  // A row in the buffer shows the person's answer and the ticket, not only the state.
  await until(() => fake.issues.get(12).labels.includes('se:input-blessed'), 10000, 'bless done');
  await page.click('#menu > summary');
  await page.click('#menu [data-action="refresh"]');
  await until(async () => (await items(page, 'buffer')).includes(5), 5000, 'still in the buffer after a read');
  await page.click('[data-item="5"] > summary');
  await page.waitForSelector('[data-item="5"] [data-your-answer]', { timeout: 5000 });
  const t = await page.textContent('[data-item="5"] .panel');
  assert(t.includes('Your answer: Sent back') && t.includes('What is the outcome?'), 'answer shown: ' + t.slice(0, 200));
  // se-flow: the ticket comes after the answer, once GitHub sent the body's HTML: wait for it, do not race it.
  await page.waitForSelector('[data-item="5"] .panel .ticket', { timeout: 5000 });
  assert(!(await page.$('[data-item="5"] .panel button[data-act]')), 'no buttons outside the waiting queue');
});

test('T38 a row that moves to another queue by a poll arrives folded', async (b, fake) => {
  fake.add({ number: 1, title: 'AA1 One', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  fake.add({ number: 2, title: 'AA2 Two', labels: ['se:package', 'se:iter-2', 'se:design'], body: INPUT_BODY });
  const { page } = await open(b, fake, { poll: 150 });
  await ready(page);
  await openItem(page, 1);
  await page.click('[data-item="2"] > summary');
  // An agent moves both on: 1 to building, 2 to waiting.
  fake.change(1, (i) => { i.labels = ['se:package', 'se:iter-2', 'se:build']; });
  fake.change(2, (i) => { i.labels = ['se:package', 'se:iter-2', 'se:wait-input']; });
  await until(async () => (await items(page, 'working')).includes(1) && (await items(page, 'waiting')).includes(2), 5000, 'moved by the poll');
  eq(await page.$eval('[data-item="1"]', (x) => x.open), false, 'folded in its new queue');
  eq(await page.$eval('[data-item="2"]', (x) => x.open), false, 'folded in its new queue too');
  // Opened again in "Waiting for you", it shows the ticket and the buttons, not the old state line.
  await openItem(page, 2);
  assert(await page.$('[data-item="2"] .panel .ticket'), 'ticket shown');
  assert(await page.$('[data-item="2"] button[data-act="bless"]'), 'bless button shown: ' + (await page.textContent('[data-item="2"] .panel')).slice(0, 300));
  assert(!(await page.textContent('[data-item="2"] .panel')).includes('State: designing'), 'no stale state line');
});

// The detail requests of one start: comments, links and events, with the issue number.
const DETAIL = /\/issues\/(\d+)\/(comments|events|dependencies)/;
const detailReqs = (log) => log.filter((r) => r.method === 'GET' && DETAIL.test(r.path)).map((r) => ({ n: Number(DETAIL.exec(r.path)[1]), t: r.t }));

test('T39 a start reads in the order of the queues: connection, open items, details of waiting, working, buffer; nothing closed', async (b, fake) => {
  seedStates(fake);
  fake.add({ number: 20, title: 'Building with estimate', labels: ['se:package', 'se:iter-2', 'se:build'], body: FM(30), events: [{ event: 'labeled', label: 'se:build', at: iso(Date.now() - 5 * 60e3) }] });
  fake.add({ number: 22, title: 'Blessed with estimate', labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: FM(10), comments: [{ body: answer('input', 'bless', FM(10)) }] });
  fake.add({ number: 21, title: 'Merged with estimate', state: 'closed', labels: ['se:package', 'se:iter-2'], body: FM(10), events: [{ event: 'labeled', label: 'se:build', at: iso(Date.now() - 60 * 60e3) }, { event: 'labeled', label: 'se:wait-output', at: iso(Date.now() - 40 * 60e3) }] });
  // A card without a comment needs no request for its comments: these two have one.
  for (const n of [4, 7]) fake.issues.get(n).comments.push(fake.mkComment({ body: 'Handed in.' }));
  // Every detail answer takes 150 ms, so the requests that run at once form clear batches.
  fake.delayFn = (r) => (DETAIL.test(r.path) ? 150 : 0);
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  const log = fake.log;
  const at = (f) => log.findIndex(f);
  const isList = (r) => r.path.endsWith('/issues') && r.query.per_page !== '1' && !isListPoll(r);
  const firstList = at(isList);
  assert(at((r) => r.path === '/user') < firstList && at((r) => r.query.per_page === '1') < firstList, 'connection before the lists');
  eq(at((r) => isList(r) && r.query.state !== 'open'), -1, 'no list of closed items');
  // "Waiting for you" first: its two labels before the list of all open items.
  const waitReads = log.filter((r) => isList(r) && /se:wait-(input|output)/.test(r.query.labels || ''));
  eq(waitReads.length, 2, 'two reads for the waiting labels');
  assert(waitReads.every((r) => log.indexOf(r) < at((r2) => isList(r2) && r2.query.labels === 'se:package' && r2.query.state === 'open')), 'waiting labels before all open items');
  // Rank of each issue: 0 waiting, 1 being worked on, 2 buffer. Accepted (#9) and closed items (#10, #21): nothing.
  // The builds (#6, #20) are not read: the times need no label events (CP1.9). #22 makes a second batch.
  const RANK = { 4: 0, 7: 0, 5: 2, 8: 2, 2: 2, 22: 2 };
  const d = detailReqs(log);
  eq(JSON.stringify(d.map((x) => x.n).sort((x, y) => x - y)), JSON.stringify(Object.keys(RANK).map(Number).sort((x, y) => x - y)), 'the detail requests');
  // At most 5 at once; the batches follow the queue order.
  const batches = [];
  for (const x of d) { const last = batches[batches.length - 1]; if (last && x.t - last[0].t < 75) last.push(x); else batches.push([x]); }
  assert(batches.length >= 2 && batches.every((bt) => bt.length <= 5), 'batches of at most 5: ' + JSON.stringify(batches.map((bt) => bt.map((x) => x.n))));
  for (let k = 1; k < batches.length; k++) {
    const hi = Math.max(...batches[k - 1].map((x) => RANK[x.n])), lo = Math.min(...batches[k].map((x) => RANK[x.n]));
    assert(hi <= lo, 'queue order: ' + JSON.stringify(batches.map((bt) => bt.map((x) => x.n))));
  }
  eq(JSON.stringify(await items(page, 'waiting')), '[4,7]', 'waiting items');
});

test('T40 the connection mark comes first; the queues fill page by page and item by item; no "Nothing here"', async (b, fake) => {
  for (let n = 1; n <= 120; n++) fake.add({ number: n, title: 'Ready ' + n });
  for (let n = 201; n <= 206; n++) fake.add({ number: n, title: 'Sent back ' + n, labels: ['se:package', 'se:iter-2', 'se:sent-back'], body: INPUT_BODY, comments: [{ body: answer('input', 'send-back', INPUT_BODY) }] });
  fake.add({ number: 300, title: 'Input waits', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  // se-flow: the test holds each answer back until it has seen what came before, instead of timing them (a wall-clock
  // bound failed on a loaded machine). The first page of each open list waits for the connection mark; the later
  // pages for the first one to be drawn; each answer comment for the count before it.
  const gates = new Map();
  const gate = (k) => { if (!gates.has(k)) { let open; const p = new Promise((r) => { open = r; }); gates.set(k, { p, open }); } return gates.get(k); };
  const release = (k) => gate(k).open();
  fake.delayFn = (r) => {
    if (r.query.state === 'open' && r.path.endsWith('/issues') && r.query.per_page !== '1') return gate(r.query.page && r.query.page !== '1' ? 'later pages' : 'first page').p;
    const m = DETAIL.exec(r.path);
    return m && Number(m[1]) > 200 && Number(m[1]) < 300 ? gate('comments ' + m[1]).p : 0;
  };
  const { page } = await open(b, fake, { poll: 60000 });
  await page.waitForSelector('body[data-conn="live"]');
  await page.waitForSelector('#where .conn[data-repo="acme/proj"][data-state="ok"]', { state: 'attached' });
  eq((await page.$$('[data-item]')).length, 0, 'connection mark before any item');
  eq(await page.textContent('[data-queue="waiting"] .count'), '–', 'no count before the first page');
  // An empty queue shows its heading and its count, nothing else.
  for (const q of ['waiting', 'working', 'buffer']) assert(!(await page.textContent('[data-queue="' + q + '"]')).includes('Nothing here'), 'no "Nothing here" in ' + q);
  // Page 1 (25 items) is drawn while page 2 is still on its way.
  release('first page');
  await until(async () => (await count(page, 'buffer')) > 0, 5000, 'first page drawn');
  const c1 = await count(page, 'buffer');
  assert(await page.$('body[data-loading="1"]') && !(await page.$('body[data-ready]')), 'drawn while the read runs');
  assert(c1 <= 25, 'first page only: ' + c1);
  release('later pages');
  await until(async () => (await count(page, 'buffer')) === 120, 5000, 'every page drawn, the answered items not yet');
  // Then the answered items fill in one by one.
  for (let n = 201; n <= 206; n++) {
    release('comments ' + n);
    await until(async () => (await count(page, 'buffer')) === 120 + (n - 200), 5000, 'item ' + n + ' drawn');
  }
  await page.waitForSelector('body[data-ready="1"]');
  eq(await count(page, 'buffer'), 126, 'all in the buffer');
  eq(await count(page, 'working'), 0, 'empty queue count');
  eq(await page.$eval('[data-queue="working"]', (q) => q.querySelectorAll('[data-item]').length), 0, 'no rows');
});

test('T41 an error part-way: what loaded stays with the error; the next poll reads the rest', async (b, fake) => {
  seedStates(fake);
  let fail = true;
  fake.failFn = (r) => (fail && /\/issues\/8\/comments/.test(r.path) ? { status: 502, body: { message: 'Bad Gateway' } } : null);
  const { page } = await open(b, fake, { poll: 400 });
  await until(async () => (await page.textContent('#banner')).includes('502'), 5000, 'error shown');
  eq(JSON.stringify(await items(page, 'waiting')), '[4,7]', 'what loaded stays');
  // The read stops at the error: #8 and the items after it in the queue order wait for the next poll.
  const pend = Number(await page.getAttribute('#footer', 'data-pending'));
  assert(pend >= 1, 'the items not read yet are counted');
  assert((await page.textContent('#footer-text')).includes('Not read yet: ' + pend), 'and named');
  assert(!(await page.textContent('#problems')).includes('#8'), 'not shown as a problem');
  fail = false;
  await until(async () => (await items(page, 'buffer')).includes(8), 5000, 'read by the next poll');
  await ready(page);
  eq(await page.getAttribute('#footer', 'data-pending'), '0', 'nothing left');
});

test('T42 the help has a close X at its top right that stays while the help scrolls; Escape closes too', async (b, fake) => {
  seedStates(fake);
  const { page } = await open(b, fake, { poll: 60000 });
  await page.setViewportSize({ width: 412, height: 700 });
  await ready(page);
  const openHelp = async () => { await page.click('#menu > summary'); await page.click('#menu [data-action="help"]'); await page.waitForSelector('#help[open]'); };
  await openHelp();
  await page.click('#help [data-chapter="agents"]');
  eq(await page.$$eval('#help button', (bs) => bs.filter((x) => /^close$/i.test(x.textContent.trim())).length), 0, 'no close button at the bottom');
  // Scrolled to the end, the X is still at the top right of the help, on screen.
  await page.$eval('#help', (h) => { h.scrollTop = h.scrollHeight; });
  const pos = await page.$eval('#help .dlg-x button', (x) => { const r = x.getBoundingClientRect(); const d = x.closest('dialog').getBoundingClientRect(); return { top: r.top - d.top, right: d.right - r.right, vis: r.top >= 0 && r.bottom <= innerHeight }; });
  assert(pos.vis && pos.top < 30 && pos.right < 30, 'X at the top right after scrolling: ' + JSON.stringify(pos));
  assert(await page.$eval('#help', (h) => h.scrollTop > 200), 'the help did scroll');
  await page.click('#help .dlg-x button');
  assert(!(await page.$('#help[open]')), 'X closes');
  // Keyboard: the X takes the focus and Enter closes; Escape closes too.
  await openHelp();
  await page.focus('#help .dlg-x button');
  await page.keyboard.press('Enter');
  assert(!(await page.$('#help[open]')), 'Enter on the X closes');
  await openHelp();
  await page.keyboard.press('Escape');
  assert(!(await page.$('#help[open]')), 'Escape closes');
});

test('T43 blocked items are not in the buffer or its time; an empty queue shows no time', async (b, fake) => {
  // Factor 1 (no finished builds). Builds: AA1 60, AA2 30. The build's age does not count (CP1.9).
  fake.add({ number: 1, title: 'AA1 Build one', labels: ['se:package', 'se:iter-2', 'se:build'], body: FM(60), events: [{ event: 'labeled', label: 'se:build', at: iso(Date.now() - 20 * 60e3) }] });
  fake.add({ number: 2, title: 'AA2 Build two', labels: ['se:package', 'se:iter-2', 'se:build'], body: FM(30), events: [{ event: 'labeled', label: 'se:build', at: iso(Date.now()) }] });
  // Blessed, in plan order: CC1 30; CC2 80 after AA1; CC3 20; CC4 40 after CC1; CC5 40; CC6 without estimate.
  const bl = (n, title, est, blockedBy) => fake.add({ number: n, title, labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: FM(est), blockedBy, comments: [{ body: answer('input', 'bless', FM(est)) }] });
  bl(11, 'CC1 One', 30); bl(12, 'CC2 Two', 80, [1]); bl(13, 'CC3 Three', 20); bl(14, 'CC4 Four', 40, [11]); bl(15, 'CC5 Five', 40); bl(16, 'CC6 Six', null);
  // CC6 has no estimate: a problem, not in a queue (DEC-U68).
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  // CC2 and CC4 have an open blocker: under Blocked, not in the buffer and not in its time (DEC-U70). 30 + 20 + 40.
  await until(async () => (await page.textContent('[data-queue="buffer"] .qtime')) === '1 h 30 min', 5000, 'buffer time: ' + await page.textContent('[data-queue="buffer"] .qtime'));
  eq(await page.textContent('[data-queue="working"] .qtime'), '1 h 30 min', 'the sum of the builds');
  assert(!/without estimate/.test(await page.textContent('#view-queues')), 'no text about the item without estimate');
  eq(await page.$('[data-queue] [data-item="16"]'), null, 'not in a queue');
  assert((await page.textContent('#problems')).includes('has no estimate_min'), 'a problem instead');
  eq(await page.getAttribute('#footer', 'data-blocked'), '2', 'CC2 and CC4 blocked');
  // The worker setting does not change the times: there is no schedule.
  await page.click('#menu > summary');
  await page.click('#menu [data-action="settings"]');
  await page.fill('#s-workers', '2');
  await page.click('#s-save');
  await ready(page);
  eq(await page.textContent('[data-queue="buffer"] .qtime'), '1 h 30 min', 'two workers: the same sum');
  // An empty queue shows no time.
  for (const n of [1, 2]) fake.change(n, (i) => { i.state = 'closed'; });
  for (const n of [11, 12, 13, 14, 15, 16]) fake.change(n, (i) => { i.labels = ['se:package', 'se:iter-2', 'se:build']; });
  await page.click('#menu > summary');
  await page.click('#menu [data-action="refresh"]');
  await ready(page);
  eq(await count(page, 'buffer'), 0, 'buffer empty');
  eq(await page.textContent('[data-queue="buffer"] .qtime'), '', 'no time for an empty buffer');
});

// ---------- CP1.3: park, numbers-only heads, writer check ----------
const EST = (est, rest) => '---\nid: X\n' + (est != null ? 'estimate_min: ' + est + '\n' : '') + '---\n' + (rest || '# T\n\n## For the person\n\n- x\n');
const IN_EST = (est) => EST(est, INPUT_BODY.replace(/^---[\s\S]*?---\n/, ''));
const NO_EST = (body) => body.replace(/^estimate_min: .*\n/m, '');
const OUT_EST = (est) => EST(est, OUTPUT_BODY.replace(/^---[\s\S]*?---\n/, ''));
const INTEGRATOR = 'Accepted by the integrator (DEC-U76): went to plan, no deviation.';
const CHECK = path.resolve(__dirname, '..', '..', 'flow.html');
function runCheck(args, input) {
  const { spawnSync } = require('child_process');
  // se-flow: `node flow.html check <issue> --comments <comments>` in place of SE's check.cjs <issue> [<comments>].
  const a = ['check', args[0]].concat(args[1] ? ['--comments', args[1]] : []);
  return spawnSync(process.execPath, [CHECK, ...a], { input, encoding: 'utf8' });
}

test('T54 the design output: only the heading "## Design output" is read, and the page says "Design output"', async (b, fake) => {
  fake.add({ number: 1, title: 'AA1 Old heading', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: '---\nestimate_min: 10\n---\n' + INPUT_BODY.replace(/^---[\s\S]*?---\n/, '') + '## Output\n\n### For the person\n\n- Old form.\n' });
  fake.add({ number: 2, title: 'AA2 New heading', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: OUTPUT_BODY });
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await openItem(page, 1);
  assert((await page.textContent('[data-item="1"] .panel')).includes('No summary: this design output'), 'old heading not read: ' + (await page.textContent('[data-item="1"] .panel')).slice(0, 120));
  await openItem(page, 2);
  const panel = await page.textContent('[data-item="2"] .panel');
  assert(panel.includes('Design output: bless the result'), 'says design output');
  await page.click('[data-item="2"] button[data-act="bless"]');
  await until(() => fake.issues.get(2).comments.length === 1, 3000, 'accepted');
  const c = fake.issues.get(2).comments[0].body;
  assert(c.includes('**Blessed** (design output)') && c.includes('"tab":"output"'), 'comment says design output; the tab field stays: ' + c);
});

test('T44 park: a waiting item goes to Parked by a label, and back; no comment; the agents see no change', async (b, fake) => {
  fake.add({ number: 1, title: 'AA1 Input', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: IN_EST(30) });
  fake.add({ number: 2, title: 'AA2 Output', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: OUT_EST(20) });
  fake.add({ number: 3, title: 'AA3 Parked on the phone', labels: ['se:package', 'se:iter-2', 'se:wait-input', 'se:parked'], body: IN_EST(10) });
  const { page } = await open(b, fake, { poll: 200, storage: NO_MVPS });
  await ready(page);
  const part = async (name) => page.$$eval('[data-queue="waiting"] [data-part="' + name + '"] [data-item]', (els) => els.map((e) => Number(e.dataset.item)));
  eq(JSON.stringify(await part('parked')), '[3]', 'the label from another device parks it here too');
  eq((await page.textContent('[data-queue="waiting"] [data-part="parked"] .part-head')).trim(), 'Parked', 'a part named Parked');
  eq(await count(page, 'waiting'), 3, 'the agents still wait for a parked item');
  await openItem(page, 1);
  const acts = await page.$$eval('[data-item="1"] .buttons button', (bs) => bs.map((x) => x.dataset.act));
  eq(JSON.stringify(acts), '["bless","send-back","park","comment"]', 'Park next to Bless and Send back');
  const n0 = fake.log.length;
  await page.click('[data-item="1"] button[data-act="park"]');
  await until(async () => JSON.stringify(await part('parked')) === '[1,3]', 3000, 'parked at once');
  await until(() => fake.issues.get(1).labels.includes('se:parked'), 3000, 'label written');
  const writes = fake.log.slice(n0).filter((r) => r.method !== 'GET');
  eq(JSON.stringify(writes.map((r) => r.method + ' ' + r.path)), '["POST /repos/acme/proj/issues/1/labels"]', 'one label write, no comment');
  eq(fake.issues.get(1).comments.length, 0, 'no comment');
  assert(fake.issues.get(1).labels.includes('se:wait-input'), 'state label unchanged');
  await new Promise((r) => setTimeout(r, 500));
  eq(JSON.stringify(await part('parked')), '[1,3]', 'stays parked after the poll');
  await openItem(page, 3);
  const acts3 = await page.$$eval('[data-item="3"] .buttons button', (bs) => bs.map((x) => x.dataset.act));
  eq(JSON.stringify(acts3), '["bless","send-back","unpark","comment"]', 'Unpark on a parked item');
  await page.click('[data-item="3"] button[data-act="unpark"]');
  await until(async () => JSON.stringify(await part('input')) === '[3]', 3000, 'back in its part');
  await until(() => !fake.issues.get(3).labels.includes('se:parked'), 3000, 'label removed');
  // An answer to a parked item removes the park label too. Park folds the row (CP1.5); it now has Unpark.
  eq(await page.$eval('[data-item="1"]', (d) => d.open), false, 'folded after the move');
  await until(async () => (await page.$$eval('[data-item="1"] .buttons button', (bs) => bs.map((x) => x.dataset.act))).includes('unpark'), 3000, 'buttons drawn again');
  await page.click('[data-item="1"] button[data-act="bless"]');
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed') && !fake.issues.get(1).labels.includes('se:parked'), 3000, 'blessed and unparked');
});

test('T45 queue heads: a count and one time pill; no "building n of m"; minutes, hours and minutes, days and hours', async (b, fake) => {
  fake.add({ number: 1, title: 'AA1 In', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: IN_EST(45) });
  fake.add({ number: 2, title: 'AA2 Out', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: OUT_EST(155) });
  fake.add({ number: 3, title: 'BB1 Build', labels: ['se:package', 'se:iter-2', 'se:build'], body: EST(40), events: [{ event: 'labeled', label: 'se:build', at: iso(Date.now()) }] });
  fake.add({ number: 4, title: 'CC1 Blessed', labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: EST(3000), comments: [{ body: answer('input', 'bless', EST(3000)) }] });
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await until(async () => (await page.textContent('[data-queue="buffer"] .qtime')) === '2 d 2 h', 5000, 'days and hours: ' + await page.textContent('[data-queue="buffer"] .qtime'));
  eq(await page.textContent('[data-queue="waiting"] .qtime'), '3 h 20 min', 'waiting: the sum, hours and minutes');
  eq(await page.textContent('[data-queue="working"] .qtime'), '40 min', 'minutes');
  const head = await page.$eval('[data-queue="waiting"] > summary', (s) => s.innerText.replace(/\s+/g, ' ').trim());
  eq(head, 'Waiting for you 2 · 3 h 20 min', 'numbers only');
  eq((await page.textContent('[data-queue="buffer"] [data-part="blessed"] .part-head')).trim(), 'Blessed, waiting for a free worker', 'no building n of m');
  assert(!/about/.test(await page.textContent('#view-queues')), 'no "about"');
  eq((await page.textContent('[data-item="3"] .tag')).includes('40 min'), true, 'a row shows its own time');
});

test('T46 an open item without estimate_min is a problem, never zero minutes; done and accepted items are not checked', async (b, fake) => {
  fake.add({ number: 1, title: 'AA1 Ready, no estimate', body: '---\nid: AA1\n---\n# x' });
  fake.add({ number: 2, title: 'AA2 Input, no estimate', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: NO_EST(INPUT_BODY) });
  fake.add({ number: 3, title: 'AA3 Build, no estimate', labels: ['se:package', 'se:iter-2', 'se:build'], body: '' });
  fake.add({ number: 4, title: 'AA4 Fine', body: EST(20) });
  fake.add({ number: 5, title: 'AA5 Accepted, no estimate', labels: ['se:package', 'se:iter-2', 'se:accepted'], body: NO_EST(OUTPUT_BODY) });
  fake.add({ number: 6, title: 'AA6 Merged, no estimate', state: 'closed', body: '' });
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  const probs = await page.$$eval('#problems li', (ls) => ls.map((l) => Number(l.dataset.problemItem) + ': ' + l.textContent));
  eq(JSON.stringify(probs.map((x) => parseInt(x, 10))), '[1,2,3]', 'three problems: ' + JSON.stringify(probs));
  assert(probs.every((x) => x.includes('has no estimate_min')), 'named: ' + probs[0]);
  eq(JSON.stringify(await items(page, 'buffer')), '[4]', 'only the item with an estimate in a queue');
  eq(await count(page, 'waiting'), 0, 'the input without an estimate is not offered');
  eq(await page.textContent('[data-queue="working"] .qtime'), '', 'never counted as zero minutes');
  assert(!fake.log.some((r) => /\/issues\/(5|6)\//.test(r.path)), 'nothing read about accepted or done items');
});

test('T47 writer check: check.cjs runs the page\'s own item checks on one issue; a failing write is refused', async (b, fake) => {
  const fs2 = require('fs');
  const os = require('os');
  const dir = fs2.mkdtempSync(path.join(os.tmpdir(), 'se-check-'));
  const put = (name, v) => { const f = path.join(dir, name); fs2.writeFileSync(f, JSON.stringify(v)); return f; };
  const iss = (labels, body, state) => ({ number: 9, title: 'AA9 X', state: state || 'open', labels: labels.map((name) => ({ name })), body });
  let r = runCheck([put('ok.json', iss(['se:package', 'se:wait-input'], IN_EST(30)))]);
  eq(r.status, 0, 'a good item passes: ' + r.stdout + r.stderr);
  r = runCheck([put('noest.json', iss(['se:package', 'se:wait-output'], NO_EST(OUTPUT_BODY)))]);
  eq(r.status, 1, 'no estimate: refused');
  assert(r.stdout.includes('has no estimate_min'), 'says why: ' + r.stdout);
  r = runCheck([put('two.json', iss(['se:package', 'se:build', 'se:wait-output'], EST(5)))]);
  eq(r.status, 1, 'two state labels: refused');
  assert(r.stdout.includes('two state labels'), 'says why: ' + r.stdout);
  // An accepted state needs its record: the person's accept answer, or the integrator's accept comment (DEC-U76).
  const acc = put('acc.json', iss(['se:package', 'se:accepted'], OUT_EST(20)));
  r = runCheck([acc]);
  eq(r.status, 1, 'an answered state without its comments: refused');
  r = runCheck([acc, put('c0.json', [{ body: 'Plain talk.', user: { login: 'se-bot' } }])]);
  eq(r.status, 1, 'no record: refused');
  assert(r.stdout.includes('has no answer comment'), 'says why: ' + r.stdout);
  r = runCheck([acc, put('c1.json', [{ author_association: 'OWNER', body: INTEGRATOR, user: { login: 'se-bot' } }])]);
  eq(r.status, 0, 'the integrator accept is a valid record: ' + r.stdout);
  r = runCheck([put('closed.json', iss(['se:package'], '', 'closed'))]);
  eq(r.status, 0, 'done is not checked');
  r = runCheck(['-'], JSON.stringify(iss(['se:package'], EST(3))));
  eq(r.status, 0, 'reads standard input');
  r = runCheck([put('bad.json', { nothing: 1 })]);
  eq(r.status, 2, 'not an issue: exit 2');
  // The same verdicts as the page, item by item.
  seedStates(fake);
  fake.issues.get(2).body = '';
  fake.issues.get(8).labels.push('se:build');
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  const pageBad = new Set(await page.$$eval('#problems li', (ls) => ls.map((l) => Number(l.dataset.problemItem))));
  for (const i of fake.issues.values()) {
    if (i.state !== 'open' || !i.labels.includes('se:package') || !i.labels.includes('se:iter-2') || i.labels.includes('se:accepted')) continue;
    const res = runCheck([put('i.json', { number: i.number, title: i.title, state: i.state, labels: i.labels.map((name) => ({ name })), body: i.body }), put('c.json', i.comments)]);
    eq(res.status === 1, pageBad.has(i.number), 'item ' + i.number + ' same verdict: ' + res.stdout);
  }
  assert(pageBad.size > 0, 'some problems seen');
});

test('T48 the buffer holds startable work only; a new dependency link shows with the next whole list, also after a reload', async (b, fake) => {
  fake.add({ number: 1, title: 'AA1 Blocker', labels: ['se:package', 'se:iter-2', 'se:build'], body: EST(30) });
  fake.add({ number: 2, title: 'BB1 Blessed, blocked', labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: EST(10), blockedBy: [1], comments: [{ body: answer('input', 'bless', EST(10)) }] });
  fake.add({ number: 3, title: 'BB2 Sent back, blocked', labels: ['se:package', 'se:iter-2', 'se:sent-back'], body: EST(10), blockedBy: [1], comments: [{ body: answer('input', 'send-back', EST(10)) }] });
  fake.add({ number: 4, title: 'BB3 Blessed, free', labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: EST(10), comments: [{ body: answer('input', 'bless', EST(10)) }] });
  fake.add({ number: 5, title: 'BB4 Ready', body: EST(10) });
  const { page } = await open(b, fake, { poll: 200, list: 300 });
  await ready(page);
  eq(JSON.stringify(await items(page, 'buffer')), '[4,5]', 'blocked items are not in the buffer');
  eq(await page.getAttribute('#footer', 'data-blocked'), '2', 'they count as blocked');
  // A new link: GitHub does not change the issue's update time.
  const u0 = fake.issues.get(5).updated_at;
  fake.issues.get(5).blockedBy = [1];
  await until(async () => !(await items(page, 'buffer')).includes(5), 3000, 'the new link shows with the next whole list');
  eq(fake.issues.get(5).updated_at, u0, 'no update time changed');
  eq(await page.getAttribute('#footer', 'data-blocked'), '3', 'blocked count follows');
  await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'saved');
  // Unchanged polls are 304 and cost no rate.
  const rate0 = fake.rateUsed;
  const n0 = fake.log.length;
  await until(() => fake.log.slice(n0).filter(isListPoll).length >= 4, 5000, 'list polls');
  assert(fake.log.slice(n0).filter(isListPoll).every((r) => r.inm && r.status === 304), 'list polls with If-None-Match, 304');
  eq(fake.rateUsed, rate0, 'rate unchanged');
  // A link that goes away while the page is closed shows after a reload.
  await page.goto('about:blank');
  fake.issues.get(5).blockedBy = [];
  await page.goto(PAGE_URL + '#api=' + fake.url + '&poll=60000&list=300&view=queues');
  await until(async () => (await items(page, 'buffer')).includes(5), 5000, 'free again after the reload');
});

test('T49 the calibration comes from .se/calibration.yaml in Git; nothing measured or kept in the browser', async (b, fake) => {
  const cal = (rows) => '# Agents: do not read this file.\nbuilds:\n' + rows.map(([e, r], k) => '  - item: acme/proj#' + (100 + k) + '\n    estimate_min: ' + e + '\n    real_min: ' + r + '\n').join('');
  fake.files.set('acme/proj@:.se/calibration.yaml', cal([[30, 60], [20, 20], [10, 30]]));
  fake.add({ number: 6, title: 'CC1 Small', labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: EST(15), comments: [{ body: answer('input', 'bless', EST(15)) }] });
  fake.add({ number: 7, title: 'AA1 Merged', state: 'closed', body: EST(10), events: [{ event: 'labeled', label: 'se:build', at: iso(0) }, { event: 'labeled', label: 'se:wait-output', at: iso(600e3) }] });
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  // Factor 2: the median of 2, 1 and 3.
  await until(async () => (await page.textContent('[data-item="6"] .tag')).includes('30 min'), 5000, 'factor from the file: ' + await page.textContent('[data-item="6"] .tag'));
  eq(fake.eventReads || 0, 0, 'no build measured from events');
  eq(await page.evaluate(() => localStorage.getItem('se-flow.builds')), null, 'no calibration in the browser');
  // Below three entries: factor 1.
  fake.files.set('acme/proj@:.se/calibration.yaml', cal([[30, 60]]));
  await page.click('#menu > summary');
  await page.click('#menu [data-action="refresh"]');
  await until(async () => (await page.textContent('[data-item="6"] .tag')).includes('15 min'), 5000, 'factor 1');
  // se-flow: the check of SE's own .se/calibration.yaml stays in SE.
});

test('T50 nothing done shows: an accept by the integrator or the person, and a closed issue, never show (CP1.4)', async (b, fake) => {
  fake.add({ number: 1, title: 'AA1 By the integrator', labels: ['se:package', 'se:iter-2', 'se:accepted'], body: OUT_EST(20), comments: [{ body: INTEGRATOR, user: { login: 'se-bot', type: 'User' } }] });
  fake.add({ number: 2, title: 'AA2 By the person', labels: ['se:package', 'se:iter-2', 'se:accepted'], body: OUT_EST(20), comments: [{ body: answer('output', 'bless', OUT_EST(20)) }] });
  fake.add({ number: 3, title: 'AA3 Closed', state: 'closed', labels: ['se:package', 'se:iter-2'] });
  fake.add({ number: 4, title: 'AA4 Ready', labels: ['se:package', 'se:iter-2'] });
  const { page } = await open(b, fake, { poll: 150 });
  await ready(page);
  await until(async () => (await polls(page)) >= 3, 5000, 'polls');
  eq(await page.$('[data-part="integrator"]'), null, 'no "Accepted by the integrator" list');
  assert(!(await page.textContent('#view-queues')).includes('Accepted by the integrator'), 'the words do not show');
  for (const n of [1, 2, 3]) eq(await page.$('[data-item="' + n + '"]'), null, '#' + n + ' not in a queue');
  eq(JSON.stringify(await items(page, 'buffer')), '[4]', 'only the open work');
  eq(await count(page, 'waiting'), 0, 'nothing waits');
  eq((await page.textContent('#problems')).trim(), '', 'no problem');
  assert(!fake.log.some((r) => r.path.endsWith('/issues/comments')), 'no read of comments for accepted items');
  await page.click('#tabs [data-tab="plan"]');
  eq(JSON.stringify(await planRows(page)), '[4]', 'the plan shows no done item');
  assert(/· 1 package$/.test((await page.textContent('#plan .plan-repo h3')).trim()), 'the plan counts no done item: ' + await page.textContent('#plan .plan-repo h3'));
  assert(!/Done/.test(await page.innerText('main')), 'no Done count on the screen');
});

test('T56b R5.p: what stands still without an integrator is a list of its own, one sentence each, and it goes when nothing does', async (b, fake) => {
  fake.add({ number: 1, title: 'Ready one' });
  const { page } = await open(b, fake, { poll: 150 });
  await ready(page);
  eq(await page.isVisible('#needs-list'), false, 'nothing stands still');
  fake.add({ number: 2, title: 'Marked', labels: ['se:package', 'se:iter-2', 'se:with-person'] });
  fake.add({ number: 3, title: 'In a session', labels: ['se:package', 'se:iter-2', 'se:build'] });
  await page.waitForSelector('#needs-list [data-needs-item="3"]', { state: 'visible' });
  assert(/tell the integrator, or run node flow\.html release 3/.test(await page.textContent('#needs [data-needs-item="3"]')), 'how a session\'s claim ends');
  assert(/No run takes its design by itself: it is marked se:with-person\. Start a session/.test(await page.textContent('#needs [data-needs-item="2"]')), await page.textContent('#needs'));
  eq((await page.textContent('#needs-list .count')).trim(), '2', 'the count');
});

test('R5.p: the first tab says in one line how many cards stand still without the person, and the line opens their list', async (b, fake) => {
  fake.add({ number: 1, title: 'Ready one' });
  const { page } = await open(b, fake, { poll: 150, view: null });
  await ready(page);
  eq(await page.isVisible('#swipe'), true, 'the page opens on Now');
  eq(await page.isVisible('#sw-needs'), false, 'nothing stands still, so no line');
  fake.add({ number: 3, title: 'In a session', labels: ['se:package', 'se:iter-2', 'se:build'] });
  await page.waitForSelector('#sw-needs', { state: 'visible' });
  eq((await page.textContent('#sw-needs')).trim(), '1 card stands still without you', 'one card');
  fake.add({ number: 2, title: 'Marked', labels: ['se:package', 'se:iter-2', 'se:with-person'] });
  await until(async () => (await page.textContent('#sw-needs')).trim() === '2 cards stand still without you', 3000, 'two cards');
  await page.click('#sw-needs button');
  eq(await page.isVisible('#needs [data-needs-item="3"]'), true, 'the list with its sentences');
  await page.click('#tabs [data-tab="mvp"]');
  for (const n of [2, 3]) fake.change(n, (i) => { i.labels = ['se:package', 'se:iter-2']; });
  await until(async () => !(await page.isVisible('#sw-needs')), 3000, 'the line goes');
});

const planRow = (n) => '#plan [data-plan-item="' + n + '"]';
async function inBacklog(b, fake, o) {
  fake.add({ number: 1, title: 'Dropped', labels: ['se:package', 'se:iter-2', 'se:backlog'], body: INPUT_BODY });
  fake.add({ number: 2, title: 'Ready one' });
  const r = await open(b, fake, Object.assign({ view: 'plan' }, o));
  await ready(r.page);
  return r;
}

test('R2.b: a dropped card comes back from the plan with one tap: ready again, and no comment', async (b, fake) => {
  const { page } = await inBacklog(b, fake);
  eq(await page.$(planRow(2) + ' button'), null, 'a ready card has no such act');
  await page.click(planRow(1) + ' [data-act="plan"]');
  await until(() => !fake.issues.get(1).labels.includes('se:backlog'), 5000, 'out of the backlog');
  eq(fake.issues.get(1).labels.join(), 'se:package,se:iter-2', 'ready has no label of its own');
  eq(fake.issues.get(1).comments.length, 0, 'no record');
  await until(async () => (await page.textContent(planRow(1) + ' .state')).trim() === 'ready', 3000, 'the row says so');
  await until(async () => !(await page.$(planRow(1) + ' button')), 3000, 'and the act is gone');
});

test('R5.l: the plan of a dropped card can be undone for five seconds, and leaves no trace', async (b, fake) => {
  const { page } = await inBacklog(b, fake, { hold: 1500 });
  await page.click(planRow(1) + ' [data-act="plan"]');
  await page.click(planRow(1) + ' [data-act="undo"]');
  await page.waitForSelector(planRow(1) + ' [data-act="plan"]');
  await page.waitForTimeout(1800);
  eq(writes(fake).length, 0, 'nothing written');
});

test('R5.l: GitHub took the plan of a dropped card and its answer got lost: the page is content with it', async (b, fake) => {
  const { page, ctx } = await inBacklog(b, fake, { site: await hosted({ noWorker: true }) });
  await ctx.route('**/issues/1/labels/**', async (r) => { await r.fetch(); await r.abort(); });
  await page.click(planRow(1) + ' [data-act="plan"]');
  await until(() => !fake.issues.get(1).labels.includes('se:backlog'), 5000, 'GitHub has it');
  await page.waitForTimeout(300);
  await ctx.unroute('**/issues/1/labels/**');
  await page.reload();
  await until(async () => !(await stored(page, 'se-flow.outbox')).length, 8000, 'settled');
  eq(await page.isVisible('#lost'), false, 'no false word');
  eq(writes(fake).length, 1, 'written once');
});

test('R5.l: a dropped card that another device planned meanwhile gets nothing written, and the page says so', async (b, fake) => {
  const { page } = await inBacklog(b, fake, { poll: 60000 });
  fake.change(1, (i) => { i.labels = ['se:package', 'se:iter-2', 'se:design']; });
  await page.click(planRow(1) + ' [data-act="plan"]');
  await until(async () => (await page.textContent('#lost')).includes('Dropped This card changed somewhere else, your answer was not sent.'), 3000, 'the page says it');
  eq(writes(fake).length, 0, 'nothing written');
});

test('T56 Blocked and Problems: own lists with a count, folded at each start, opened with a click (CP1.4)', async (b, fake) => {
  seedStates(fake);
  fake.add({ number: 13, title: 'Two states', labels: ['se:package', 'se:iter-2', 'se:design', 'se:build'] });
  fake.add({ number: 14, title: 'Also blocked', blocked_by: 2 });
  const { page } = await open(b, fake, { poll: 150 });
  await ready(page);
  const fold = async (id) => page.$eval('#' + id, (d) => ({ tag: d.tagName, open: d.open, count: d.querySelector(':scope > summary .count').textContent.trim(), head: d.querySelector(':scope > summary').textContent.trim() }));
  await until(async () => (await fold('blocked-list')).count === '2', 5000, 'blocked count 2');
  let bl = await fold('blocked-list'), pr = await fold('problems-list');
  eq(bl.tag, 'DETAILS', 'Blocked is a fold');
  eq(pr.tag, 'DETAILS', 'Problems is a fold');
  assert(bl.head.startsWith('Blocked'), 'Blocked heading: ' + bl.head);
  assert(pr.head.startsWith('Problems'), 'Problems heading: ' + pr.head);
  eq(pr.count, '1', 'problems count');
  eq(bl.open, false, 'Blocked starts folded');
  eq(pr.open, false, 'Problems starts folded');
  eq(await page.isVisible('#blocked-list [data-blocked-item="2"]'), false, 'a blocked row is hidden while folded');
  eq(await page.isVisible('#problems [data-problem-item="13"]'), false, 'a problem row is hidden while folded');
  await page.click('#blocked-list > summary');
  await page.click('#problems-list > summary');
  await page.waitForSelector('#blocked-list [data-blocked-item="2"]', { state: 'visible' });
  eq(JSON.stringify(await page.$$eval('#blocked-list [data-blocked-item]', (e) => e.map((x) => Number(x.dataset.blockedItem)))), '[2,14]', 'the blocked items, in plan order');
  assert((await page.textContent('#blocked-list [data-blocked-item="2"]')).includes('Blocked one'), 'a row names its item');
  eq(await page.getAttribute('#blocked-list [data-blocked-item="2"] a', 'href'), 'https://github.com/acme/proj/issues/2', 'a row links to its issue');
  assert(await page.isVisible('#problems [data-problem-item="13"]'), 'the problem row shows when open');
  // A poll keeps them open; the next start folds them again: the page stores nothing about the fold.
  const p0 = await polls(page);
  await until(async () => (await polls(page)) >= p0 + 2, 5000, 'polls');
  eq((await fold('blocked-list')).open, true, 'a poll keeps Blocked open');
  eq((await fold('problems-list')).open, true, 'a poll keeps Problems open');
  const keys = await page.evaluate(() => Object.keys(localStorage).join(' '));
  assert(!/fold|blocked|problem|open/i.test(keys), 'nothing stored about the fold: ' + keys);
  await page.reload();
  await ready(page);
  eq((await fold('blocked-list')).open, false, 'Blocked folded after a new start');
  eq((await fold('problems-list')).open, false, 'Problems folded after a new start');
  eq((await fold('blocked-list')).count, '2', 'count shown while folded');
});

test('T51 done is out of sight: no closed issue is read; no Done count', async (b, fake) => {
  seedStates(fake);
  for (const n of [1, 3, 6]) fake.issues.get(n).body = EST(10);
  const { page } = await open(b, fake, { poll: 150 });
  await ready(page);
  await until(async () => (await polls(page)) >= 3, 5000, 'polls');
  const lists = fake.log.filter((r) => r.path.endsWith('/issues') && r.method === 'GET');
  assert(lists.every((r) => r.query.state === 'open' || r.query.per_page === '1' || isListPoll(r)), 'only open lists (and the head probe, and what changed): ' + lists.filter((r) => r.query.state !== 'open').map((r) => r.query.state + '/' + r.query.per_page).join(' '));
  assert(!fake.log.some((r) => /\/issues\/(9|10)\//.test(r.path)), 'nothing read about accepted or closed items');
  assert(!/Done/.test(await page.textContent('#footer-text')), 'no Done count: ' + await page.textContent('#footer-text'));
  eq(await page.$('#plan-filters input[value="done"]'), null, 'no done filter in the plan');
  fake.change(6, (i) => { i.state = 'closed'; });
  await until(async () => !(await page.$('[data-item="6"]')), 3000, 'a closed item goes');
});

// se-flow: the version is se-flow's (package.json); a newer one is the version of package.json on se-flow's main.
const bumped = () => { const v = VERSION.split('.').map(Number); v[v.length - 1] += 1; return v.join('.'); };
test('T52b a token that cannot read the file: the page reads the public file without it; where that fails too, a ? with the reason (20 Dec)', async (b, fake) => {
  fake.files.set('acme/proj@night:package.json', JSON.stringify({ name: 'se-flow', version: bumped() }));
  fake.publicFiles = true;
  // The token has no Contents permission.
  fake.failFn = (rec) => (rec.auth && /\/contents\//.test(rec.path) ? { status: 403, body: { message: 'Resource not accessible by personal access token' } } : null);
  fake.add({ number: 1, title: 'AA1 One', body: EST(5) });
  const { page } = await open(b, fake, { hash: '#api=' + fake.url + '&poll=60000&src=acme/proj@night' });
  await ready(page);
  await until(async () => (await page.getAttribute('#version', 'data-newer')) === '1', 5000, 'asterisk without the token');
  eq((await page.textContent('#version')).trim(), 'v' + VERSION + ' *', 'version with an asterisk');
  // Not public either: a question mark that says why.
  fake.publicFiles = false;
  await page.reload();
  await ready(page);
  await until(async () => (await page.getAttribute('#version', 'data-unknown')) === '1', 5000, 'question mark');
  eq((await page.textContent('#version')).trim(), 'v' + VERSION + ' ?', 'version with a question mark');
  assert((await page.getAttribute('#version', 'title')).includes('Not compared with Git'), 'the reason: ' + await page.getAttribute('#version', 'title'));
});

test('T52 the page shows its version; a newer one in Git gets an asterisk and links to the releases', async (b, fake) => {
  fake.files.set('acme/proj@night:package.json', JSON.stringify({ name: 'se-flow', version: bumped() }));
  fake.add({ number: 1, title: 'AA1 One', body: EST(5) });
  const { page } = await open(b, fake, { hash: '#api=' + fake.url + '&poll=60000&src=acme/proj@night' });
  await ready(page);
  await until(async () => (await page.getAttribute('#version', 'data-newer')) === '1', 5000, 'asterisk');
  eq((await page.textContent('#version')).trim(), 'v' + VERSION + ' *', 'version with an asterisk');
  eq(await page.getAttribute('#version', 'href'), 'https://github.com/acme/proj/releases', 'links to the releases');
  // The same version: no star.
  fake.files.set('acme/proj@night:package.json', JSON.stringify({ name: 'se-flow', version: VERSION }));
  await page.reload();
  await ready(page);
  await new Promise((r) => setTimeout(r, 400));
  eq((await page.textContent('#version')).trim(), 'v' + VERSION, 'no asterisk');
  eq(await page.getAttribute('#version', 'data-newer'), null, 'not newer');
  eq(await page.getAttribute('#version', 'href'), null, 'no link');
});
test('T53 offline: the saved state shows with the reason; nothing is lost', async (b, fake) => {
  seedStates(fake);
  for (const n of [1, 3, 6]) fake.issues.get(n).body = EST(10);
  fake.issues.get(4).labels.push('se:parked');
  fake.issues.get(4).body = IN_EST(30);
  const { page, ctx } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'saved');
  const before = { w: await items(page, 'waiting'), b: await items(page, 'buffer') };
  await ctx.route(fake.url + '/**', (r) => r.abort('internetdisconnected'));
  await page.reload();
  await ready(page);
  await until(async () => (await page.getAttribute('body', 'data-conn')) === 'offline', 5000, 'offline state');
  await until(async () => (await page.getAttribute('#where .conn', 'data-state')) === 'error', 3000, 'the light turns red when offline');
  eq(JSON.stringify(await items(page, 'waiting')), JSON.stringify(before.w), 'waiting from the saved state');
  eq(JSON.stringify(await items(page, 'buffer')), JSON.stringify(before.b), 'buffer from the saved state');
  eq(JSON.stringify(await page.$$eval('[data-part="parked"] [data-item]', (e) => e.map((x) => Number(x.dataset.item)))), '[4]', 'parked from the saved state');
  assert((await page.textContent('#banner')).includes('No connection'), 'says why');
});

// ---------- CP1.5: answer buttons on every row ----------
const rowActs = (page, n) => page.$$eval('[data-item="' + n + '"] > summary button[data-act]', (bs) => bs.filter((x) => x.offsetParent).map((x) => x.dataset.act));
test('T57 every row under "Waiting for you" shows Bless, Send back, Park and Comment, also folded (CP1.5)', async (b, fake) => {
  seedStates(fake);
  fake.add({ number: 14, title: 'Parked input', labels: ['se:package', 'se:iter-2', 'se:wait-input', 'se:parked'], body: INPUT_BODY });
  const { page } = await open(b, fake);
  await ready(page);
  await until(async () => (await items(page, 'waiting')).length === 3, 5000, 'three waiting rows');
  eq(await page.$eval('[data-item="4"]', (d) => d.open), false, 'the row is folded');
  eq(JSON.stringify(await rowActs(page, 4)), '["bless","send-back","park","comment"]', 'four buttons on the folded input row');
  eq(JSON.stringify(await page.$$eval('[data-item="7"] > summary button[data-act]', (bs) => bs.map((x) => x.textContent.trim()))), '["Bless","Send back","Park","Comment"]', 'output row says Bless');
  eq(JSON.stringify(await rowActs(page, 14)), '["bless","send-back","unpark","comment"]', 'a parked row has Unpark');
  for (const n of [1, 3, 5, 6, 8]) eq(JSON.stringify(await rowActs(page, n)), '[]', 'no buttons on row ' + n + ' outside "Waiting for you"');
  // The fold keeps the disclosure pattern: a button with aria-expanded and aria-controls.
  const fb = '[data-item="4"] > summary button.fold-btn';
  eq(await page.getAttribute(fb, 'aria-expanded'), 'false', 'fold button says folded');
  const ctl = await page.getAttribute(fb, 'aria-controls');
  assert(ctl && await page.$('#' + ctl + '.panel'), 'aria-controls names the panel');
  await page.focus(fb);
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-item="4"] .panel[data-loaded="1"]');
  eq(await page.getAttribute(fb, 'aria-expanded'), 'true', 'Enter opens; aria-expanded follows');
  eq(JSON.stringify(await rowActs(page, 4)), '["bless","send-back","park","comment"]', 'the same four buttons when open');
  eq(await page.$$eval('[data-item="4"] .panel button[data-act], [data-item="4"] .panel textarea', (x) => x.length), 0, 'no second set in the panel');
  await page.keyboard.press(' ');
  await until(async () => !(await page.$eval('[data-item="4"]', (d) => d.open)), 3000, 'Space folds');
});

test('T58 Bless on a folded row writes the answer, folds the row and removes it; the rows below move up (CP1.5)', async (b, fake) => {
  fake.add({ number: 1, title: 'AA1 First', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  fake.add({ number: 2, title: 'AA2 Second', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  fake.add({ number: 3, title: 'AA3 Third', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await until(async () => JSON.stringify(await items(page, 'waiting')) === '[1,2,3]', 5000, 'three rows');
  const y2 = await page.$eval('[data-item="2"]', (d) => d.getBoundingClientRect().top);
  await page.click('[data-item="1"] > summary button[data-act="bless"]');
  await until(async () => JSON.stringify(await items(page, 'waiting')) === '[2,3]', 3000, 'row 1 leaves at once');
  const y1 = await page.$eval('[data-item="2"]', (d) => d.getBoundingClientRect().top);
  assert(y1 < y2, 'row 2 moves up: ' + y2 + ' -> ' + y1);
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed'), 5000, 'label set');
  const j = JSON.parse(/se:answer (\{.*\}) -->/.exec(fake.issues.get(1).comments[0].body)[1]);
  eq(j.act, 'bless', 'a plain bless'); eq(j.body_sha256, sha256(INPUT_BODY), 'hash of the body read');
  eq(await page.$eval('[data-item="1"]', (d) => d.open), false, 'folded in its new queue');
  // With text in the bubble, Bless is a bless with changes; the text goes in the comment.
  await page.click('[data-item="2"] > summary button[data-act="comment"]');
  await page.keyboard.type('Use the short name.');
  await page.click('[data-item="2"] > summary button[data-act="bless"]');
  await until(() => fake.issues.get(2).labels.includes('se:input-blessed'), 5000, 'label set on 2');
  const c2 = fake.issues.get(2).comments[0].body;
  eq(JSON.parse(/se:answer (\{.*\}) -->/.exec(c2)[1]).act, 'bless-with-changes', 'bless with changes');
  assert(c2.includes('Use the short name.'), 'the bubble text in the comment');
  eq(JSON.stringify(await items(page, 'waiting')), '[3]', 'only row 3 waits');
  assert(!(await page.isVisible('[data-item="2"] .bubble')), 'the bubble closes with the answer');
  // Park folds the row and moves it to "Parked".
  await page.click('[data-item="3"] > summary button[data-act="park"]');
  await until(async () => JSON.stringify(await page.$$eval('[data-part="parked"] [data-item]', (e) => e.map((x) => Number(x.dataset.item)))) === '[3]', 3000, 'parked');
  await until(() => fake.issues.get(3).labels.includes('se:parked'), 3000, 'park label');
  eq(await page.$eval('[data-item="3"]', (d) => d.open), false, 'parked row folded');
});

test('T59 Comment opens a bubble at the right of the row with the cursor in it; Escape closes it (CP1.5)', async (b, fake) => {
  seedStates(fake);
  const { page } = await open(b, fake);
  await ready(page);
  await page.setViewportSize({ width: 1500, height: 800 });
  const cb = '[data-item="4"] > summary button[data-act="comment"]';
  await page.waitForSelector(cb);
  eq(await page.getAttribute(cb, 'aria-expanded'), 'false', 'bubble closed');
  await page.focus('[data-item="4"] > summary button[data-act="park"]');
  await page.keyboard.press('Tab');
  eq(await page.evaluate(() => document.activeElement.dataset.act), 'comment', 'Tab reaches Comment');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-item="4"] .bubble textarea', { state: 'visible' });
  eq(await page.evaluate(() => document.activeElement.matches('[data-item="4"] .bubble textarea')), true, 'the cursor is in the bubble');
  eq(await page.getAttribute(cb, 'aria-expanded'), 'true', 'Comment says open');
  eq(await page.$eval('[data-item="4"]', (d) => d.open), false, 'the row stays folded');
  await page.keyboard.type('A note');
  eq(await page.$eval('[data-item="4"]', (d) => d.open), false, 'typing a space does not open the row');
  const row = await page.$eval('[data-queue="waiting"]', (d) => d.getBoundingClientRect());
  const bub = await page.$eval('[data-item="4"] .bubble', (d) => d.getBoundingClientRect());
  assert(bub.left >= row.right - 1, 'bubble at the right of the row on a wide screen: ' + bub.left + ' vs ' + row.right);
  await page.keyboard.press('Escape');
  assert(!(await page.isVisible('[data-item="4"] .bubble')), 'Escape closes the bubble');
  eq(await page.evaluate(() => document.activeElement.dataset.act), 'comment', 'focus back on Comment');
  await page.keyboard.press(' ');
  await page.waitForSelector('[data-item="4"] .bubble textarea', { state: 'visible' });
  eq(await page.inputValue('[data-item="4"] .bubble textarea'), 'A note', 'Space opens it again; the text stays');
  // A narrow screen: the bubble is under the row.
  await page.setViewportSize({ width: 390, height: 800 });
  const r2 = await page.$eval('[data-item="4"] > summary .fold-btn', (d) => d.getBoundingClientRect());
  const b2 = await page.$eval('[data-item="4"] .bubble', (d) => d.getBoundingClientRect());
  assert(b2.top >= r2.bottom - 1 && b2.right <= 390, 'bubble under the row on a narrow screen');
  eq(await page.evaluate(() => document.documentElement.scrollWidth <= 390), true, 'no side scroll');
});

test('T60 Send back with no text writes nothing, opens the bubble and asks for the reason (CP1.5)', async (b, fake) => {
  seedStates(fake);
  const { page } = await open(b, fake);
  await ready(page);
  await page.click('[data-item="4"] > summary button[data-act="send-back"]');
  await page.waitForSelector('[data-item="4"] .bubble textarea', { state: 'visible' });
  eq(await page.evaluate(() => document.activeElement.matches('[data-item="4"] .bubble textarea')), true, 'cursor in the bubble');
  assert(/reason/i.test(await page.textContent('[data-item="4"] .bubble')), 'asks for the reason');
  await new Promise((r) => setTimeout(r, 300));
  eq(fake.issues.get(4).comments.length, 0, 'nothing written');
  eq(JSON.stringify(await items(page, 'waiting')).includes('4'), true, 'row 4 still waits');
  await page.keyboard.type('Not clear.');
  await page.click('[data-item="4"] > summary button[data-act="send-back"]');
  await until(() => fake.issues.get(4).labels.includes('se:sent-back'), 5000, 'sent back');
  assert(fake.issues.get(4).comments[0].body.includes('Not clear.'), 'the reason in the comment');
  await until(async () => !(await items(page, 'waiting')).includes(4), 3000, 'row removed from waiting');
});

test('T61 an open item: the design input and the design output are each one fold group (CP1.5)', async (b, fake) => {
  seedStates(fake);
  const { page } = await open(b, fake);
  await ready(page);
  await openItem(page, 4);
  const gi = '[data-item="4"] .ticket > details.group[data-group="input"]';
  eq(await page.$eval(gi, (d) => d.open), true, 'input group open on a design input');
  eq((await page.textContent(gi + ' > summary')).trim(), 'Design input', 'its name');
  assert(await page.$(gi + ' details.fold[data-section="Bottom line"]') || await page.$(gi + ' [data-section="Bottom line"]'), 'its sections inside it');
  await page.click(gi + ' > summary');
  eq(await page.$eval(gi, (d) => d.open), false, 'a click folds the input group');
  assert(!(await page.isVisible('[data-item="4"] .ticket >> text=What you get')), 'its text hides');
  await openItem(page, 7);
  const go = '[data-item="7"] .ticket > details.group[data-group="output"]';
  const gi7 = '[data-item="7"] .ticket > details.group[data-group="input"]';
  eq(await page.$eval(go, (d) => d.open), true, 'output group open');
  eq(await page.$eval(gi7, (d) => d.open), false, 'input group folded on a design output');
  eq((await page.textContent(go + ' > summary')).trim(), 'Design output', 'output group name');
  assert(await page.$(go + ' details.fold[data-section="Details"]'), 'output sections fold inside it');
  await page.click(go + ' > summary');
  eq(await page.$eval(go, (d) => d.open), false, 'a click folds the output group');
  await page.focus(gi7 + ' > summary');
  await page.keyboard.press('Enter');
  eq(await page.$eval(gi7, (d) => d.open), true, 'Enter opens the input group');
});

// ---------- CP1.6: folded groups and one status light ----------
test('T62 every heading of the queues folds and opens on a click: Parked, Design inputs, Design outputs (CP1.6)', async (b, fake) => {
  seedStates(fake);
  fake.add({ number: 9, title: 'Parked one', labels: ['se:package', 'se:iter-2', 'se:wait-input', 'se:parked'], body: INPUT_BODY });
  const { page } = await open(b, fake, { storage: NO_MVPS });
  await ready(page);
  const heads = [['waiting', 'input', 'Design inputs: bless the plan', 4], ['waiting', 'output', 'Design outputs: bless the result', 7], ['waiting', 'parked', 'Parked', 9], ['buffer', 'ready', 'Ready to design', 1]];
  for (const [q, pt, name, n] of heads) {
    const g = '[data-queue="' + q + '"] details.part[data-part="' + pt + '"]';
    assert(await page.$(g), name + ' is a fold group');
    eq((await page.textContent(g + ' > summary.part-head')).trim(), name, name + ' heading');
    eq(await page.$eval(g, (d) => d.open), true, name + ' open at the start');
    await page.click(g + ' > summary');
    eq(await page.$eval(g, (d) => d.open), false, name + ': a click folds it');
    assert(!(await page.isVisible('[data-item="' + n + '"]')), name + ': its rows hide');
  }
  // A poll keeps a folded group folded; the fold is not stored.
  const p0 = await polls(page);
  await until(async () => (await polls(page)) >= p0 + 2, 3000, 'two polls');
  eq(await page.$eval('details.part[data-part="parked"]', (d) => d.open), false, 'a poll keeps the group folded');
  const g = '[data-queue="waiting"] details.part[data-part="input"]';
  await page.focus(g + ' > summary');
  await page.keyboard.press('Enter');
  eq(await page.$eval(g, (d) => d.open), true, 'Enter opens a group');
  assert(await page.isVisible('[data-item="4"]'), 'its rows show again');
  // The Plan: each repository heading folds too.
  await page.click('#tabs [data-tab="plan"]');
  const pg = '#plan details.plan-repo[data-plan-repo="acme/proj"]';
  assert(await page.$(pg), 'plan group is a fold');
  eq(await page.$eval(pg, (d) => d.open), true, 'plan group open');
  await page.click(pg + ' > summary');
  eq(await page.$eval(pg, (d) => d.open), false, 'a click folds the plan group');
});

test('T63 no "SE cockpit" status bar: one status light per repository and chapter, no second one (CP1.6)', async (b, fake) => {
  twoFine(fake);
  const { page, ctx } = await open(b, fake, { storage: { 'se-flow.repos': 'acme/proj\nacme/obs' } });
  await ready(page);
  eq(await page.$('#status'), null, 'no round mark for the whole page');
  eq(await page.$('header h1'), null, 'no "SE cockpit" title in the bar');
  assert(!(await page.textContent('header')).includes('SE cockpit'), 'the bar does not say SE cockpit');
  await until(async () => JSON.stringify(await page.$$eval('header [data-state]', (cs) => cs.map((c) => c.dataset.repo))) === '["acme/proj","acme/obs"]', 3000, 'one light per repository, no other');
  eq(await page.$$eval('header .conn', (cs) => cs.every((c) => c.dataset.state === 'ok')), true, 'all green');
  // The state of the connection shows in the lights: with no answer each light is red.
  await ctx.route(fake.url + '/**', (r) => r.abort('internetdisconnected'));
  await until(async () => JSON.stringify(await page.$$eval('header .conn', (cs) => cs.map((c) => c.dataset.state))) === '["error","error"]', 5000, 'lights red when offline');
  await ctx.unroute(fake.url + '/**');
  await until(async () => JSON.stringify(await page.$$eval('header .conn', (cs) => cs.map((c) => c.dataset.state))) === '["ok","ok"]', 5000, 'lights green again');
  // One repository: its light names the chapter (the iteration).
  const one = await open(b, fake);
  await ready(one.page);
  assert((await one.page.textContent('header .conn')).includes('acme/proj · iteration'), 'the light names repository and chapter');
});

// A JSON file for check.cjs, in a fresh temporary folder.
let putDir = null;
function putFile(name, v) {
  if (!putDir) putDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'se-check-'));
  const f = path.join(putDir, name); fs.writeFileSync(f, JSON.stringify(v)); return f;
}
const OLD_INTEGRATOR = 'Accepted by the integrator (DEC-U76): went to plan, no deviation.';
const NEW_INTEGRATOR = 'Blessed by the integrator (DEC-U76): went to plan, no deviation.';
// The words of the page: every element's text, scripts and styles left out, with closed dialogs and folds included.
const pageWords = (page) => page.evaluate(() => { const c = document.body.cloneNode(true); c.querySelectorAll('script, style').forEach((x) => x.remove()); return c.textContent; });

test('T64 no "accept" in the cockpit\'s words: page, help, agent help, the comments it writes and check.cjs (CP1.7)', async (b, fake) => {
  const html = fs.readFileSync(PAGE, 'utf8');
  // se-flow: the source is the page's own: src/page/ and the checks; other cards' modules in the bundle are not the page.
  const SRC = path.resolve(__dirname, '..', '..', 'src');
  const own = fs.readdirSync(path.join(SRC, 'page')).map((f) => path.join(SRC, 'page', f)).concat([path.join(SRC, 'template', 'checks.js')]);
  // The source: only the HTTP header name and the two old names that the readers know.
  const rest = own.map((f) => fs.readFileSync(f, 'utf8')).join('\n').replace(/'Accept':/g, '').replace(/accepted: 'done'/g, '').replace(/se:accepted/g, '').replace(/Accepted by the integrator \(DEC-U76\)/g, '');
  const hits = rest.split('\n').map((l, n) => [n + 1, l]).filter(([, l]) => /accept/i.test(l)).map(([n, l]) => n + ': ' + l.trim().slice(0, 80));
  eq(JSON.stringify(hits), '[]', 'no other "accept" in cockpit.html');
  // The agent help names the old label only to say it means the same.
  const llms = /<script type="text\/llms.txt" id="for-agents">\n([\s\S]*?)<\/script>/.exec(html)[1];
  eq(JSON.stringify(llms.split('\n').filter((l) => /accept/i.test(l.replace(/se:accepted/g, '').replace(/Accepted by the integrator \(DEC-U76\)/g, '')))), '[]', 'agent help: no "accept" but the old names');
  // se-flow: the check is the same file as the page; checked above.
  // The page as shown: queues, an open output, the plan and the help.
  seedStates(fake);
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await openItem(page, 7);
  await page.click('#tabs [data-tab="plan"]');
  await page.click('#tabs [data-tab="queues"]');
  const words = await pageWords(page);
  assert(words.includes('Design outputs: bless the result'), 'the output heading is there');
  // The agent help, shown in the help, names the old label only to say it means the same.
  const m = /.{0,40}accept.{0,40}/i.exec(words.replace(/se:accepted/g, '').replace('Accepted: It has had', '')); // the title of a seeded card
  eq(m && m[0], null, 'no "accept" on the page');
  // The answer comments it writes.
  await page.click('[data-item="7"] button[data-act="bless"]');
  await until(() => fake.issues.get(7).comments.length === 1, 5000, 'output blessed');
  await openItem(page, 4);
  await comment(page, 4, 'Use the short name.');
  await page.click('[data-item="4"] button[data-act="bless"]');
  await until(() => fake.issues.get(4).comments.length === 1, 5000, 'input blessed');
  for (const n of [7, 4]) assert(!/accept/i.test(fake.issues.get(n).comments[0].body), '#' + n + ' comment: ' + fake.issues.get(n).comments[0].body);
  assert(fake.issues.get(7).comments[0].body.includes('**Blessed** (design output)'), 'output comment says Blessed');
  // A refused check says nothing of "accept".
  const r = runCheck([putFile('nob.json', { number: 9, title: 'AA9 X', state: 'open', labels: [{ name: 'se:package' }, { name: 'se:output-blessed' }], body: NO_EST(OUTPUT_BODY) }), putFile('noc.json', [])]);
  eq(r.status, 1, 'refused');
  assert(!/accept/i.test(r.stdout), 'check.cjs lines: ' + r.stdout);
});

test('T65 the old label se:accepted and the new se:output-blessed show the same; both is one state (CP1.7)', async (b, fake) => {
  const person = [{ author_association: 'OWNER', body: answer('output', 'bless', OUT_EST(20)) }];
  const by = (t) => [{ author_association: 'OWNER', body: t, user: { login: 'se-bot', type: 'User' } }];
  const cases = [
    [1, ['se:accepted'], person], [2, ['se:output-blessed'], person], [3, ['se:accepted', 'se:output-blessed'], person],
    [4, ['se:accepted'], by(OLD_INTEGRATOR)], [5, ['se:output-blessed'], by(NEW_INTEGRATOR)], [6, ['se:output-blessed'], by(OLD_INTEGRATOR)],
    [7, ['se:accepted'], by(NEW_INTEGRATOR)],
  ];
  for (const [n, ls, cs] of cases) fake.add({ number: n, title: 'AA' + n + ' Done', labels: ['se:package', 'se:iter-2'].concat(ls), body: OUT_EST(20), comments: cs });
  fake.add({ number: 8, title: 'AA8 Ready', labels: ['se:package', 'se:iter-2'] });
  const { page } = await open(b, fake, { poll: 150 });
  await ready(page);
  await until(async () => (await polls(page)) >= 2, 5000, 'polls');
  for (const [n] of cases) eq(await page.$('[data-item="' + n + '"]'), null, '#' + n + ' is done: not shown');
  eq(JSON.stringify(await items(page, 'buffer')), '[8]', 'only the open work');
  eq((await page.textContent('#problems')).trim(), '', 'no problem');
  await page.click('#tabs [data-tab="plan"]');
  eq(JSON.stringify(await planRows(page)), '[8]', 'the plan shows no done item');
  // check.cjs: the same verdict for each.
  for (const [n, ls, cs] of cases) {
    const r = runCheck([putFile('i' + n + '.json', { number: n, title: 'AA' + n, state: 'open', labels: ['se:package'].concat(ls).map((name) => ({ name })), body: OUT_EST(20) }), putFile('c' + n + '.json', cs)]);
    eq(r.status, 0, '#' + n + ' ' + ls.join('+') + ' passes: ' + r.stdout);
  }
  // The old and the new name ask for the same record: an input bless does not fit either.
  for (const l of ['se:accepted', 'se:output-blessed']) {
    const r = runCheck([putFile('w.json', { number: 9, title: 'AA9', state: 'open', labels: [{ name: 'se:package' }, { name: l }], body: OUT_EST(20) }), putFile('wc.json', [{ author_association: 'OWNER', body: answer('input', 'bless', OUT_EST(20)) }])]);
    eq(r.status, 1, l + ' with an input bless: refused');
    // se-flow: the check names the state by its flow.json id; SE's se:output-blessed is `done`.
    assert(r.stdout.includes('state done does not fit'), l + ' is named by its new name: ' + r.stdout);
  }
});

test('T67 queue time is the sum of its rows (CP1.9)', async (b, fake) => {
  blessed(fake, 1, 30); blessed(fake, 2, 60); blessed(fake, 3, 90);
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await until(async () => (await qtime(page, 'buffer')) === '3 h', 5000, 'header: ' + await qtime(page, 'buffer'));
  eq(JSON.stringify([await tagOf(page, 1), await tagOf(page, 2), await tagOf(page, 3)]), '["30 min","1 h","1 h 30 min"]', 'rows');
});

test('T68 rows and header follow the calibration together, with no page reload (CP1.9)', async (b, fake) => {
  blessed(fake, 1, 30); blessed(fake, 2, 60); blessed(fake, 3, 90);
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await until(async () => (await qtime(page, 'buffer')) === '3 h', 5000, 'factor 1: ' + await qtime(page, 'buffer'));
  // The page reads the file at each start and Refresh, as before (CP1.x).
  fake.files.set('acme/proj@:.se/calibration.yaml', CAL([[30, 60], [20, 40], [10, 20]]));
  await page.click('#menu > summary');
  await page.click('#menu [data-action="refresh"]');
  await until(async () => (await qtime(page, 'buffer')) === '6 h', 5000, 'factor 2: ' + await qtime(page, 'buffer'));
  eq(JSON.stringify([await tagOf(page, 1), await tagOf(page, 2), await tagOf(page, 3)]), '["1 h","2 h","3 h"]', 'rows');
});

test('T69 "Being worked on" counts design and build rows (CP1.9)', async (b, fake) => {
  fake.add({ number: 1, title: 'AA1 Design', labels: ['se:package', 'se:iter-2', 'se:design'], body: EST(20) });
  fake.add({ number: 2, title: 'AA2 Build', labels: ['se:package', 'se:iter-2', 'se:build'], body: EST(40), events: [{ event: 'labeled', label: 'se:build', at: iso(Date.now() - 30 * 60e3) }] });
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await until(async () => (await qtime(page, 'working')) === '1 h', 5000, 'header: ' + await qtime(page, 'working'));
  eq(JSON.stringify([await tagOf(page, 1), await tagOf(page, 2)]), '["20 min","40 min"]', 'rows');
});

test('T70 rows under "Waiting for you" show their time (CP1.9)', async (b, fake) => {
  fake.add({ number: 1, title: 'AA1 In', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: IN_EST(45) });
  fake.add({ number: 2, title: 'AA2 Out', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: OUT_EST(155) });
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await until(async () => (await qtime(page, 'waiting')) === '3 h 20 min', 5000, 'header: ' + await qtime(page, 'waiting'));
  eq(JSON.stringify([await tagOf(page, 1), await tagOf(page, 2)]), '["45 min","2 h 35 min"]', 'rows');
});

test('T71 the header sums the rounded rows (CP1.9)', async (b, fake) => {
  blessed(fake, 1, 32); blessed(fake, 2, 33);
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await until(async () => (await qtime(page, 'buffer')) === '1 h 5 min', 5000, 'header: ' + await qtime(page, 'buffer'));
  eq(JSON.stringify([await tagOf(page, 1), await tagOf(page, 2)]), '["30 min","35 min"]', 'rows');
});

// ---------- The work item template (PS2.10) ----------
const WI_BODY = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'work-item.md'), 'utf8');
function wiEdit(body, from, to) { assert(body.includes(from), 'fixture has ' + from); return body.replace(from, to); }
const lineIds = (page, n) => page.$$eval('[data-item="' + n + '"] .bottom-line details.ln', (ds) => ds.map((d) => d.dataset.line + ':' + d.dataset.colour));
const lineBtn = (n, id, act) => '[data-item="' + n + '"] details.ln[data-line="' + id + '"] > summary button[data-act="' + act + '"]';
const rowBless = (n) => '[data-item="' + n + '"] > summary button[data-act="bless"]';
const marker = (c) => JSON.parse(/se:answer (\{.*\}) -->/.exec(c.body)[1]);

test('T72b a card that fails its trace joins no queue: it is listed as a problem; the setting trace names the file (TR1, F56.a)', async (b, fake) => {
  fake.files.set('acme/proj@:se.yaml', 'components:\n  flow:\n    trace: plan/trace.json\n');
  fake.files.set('acme/proj@:plan/trace.json', JSON.stringify({ facets: { Q5: 'Test: every stop carries all four' } }));
  fake.add({ number: 1, title: 'ER1.4 Error IDs', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: WI_BODY });
  fake.add({ number: 2, title: 'ER1.5 Untraced', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: wiEdit(WI_BODY, 'serves: [Q5]', 'serves: [DEC-U81]') });
  const { page, errors } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await until(() => page.$('details.queue[data-queue="waiting"] [data-item="1"]'), 5000, 'the traced card waits');
  await until(async () => (await page.textContent('#problems [data-problem-item="2"]').catch(() => '')).includes('serves DEC-U81'), 5000, 'the untraced card is a problem');
  eq(await page.$('[data-queue] [data-item="2"]'), null, 'the untraced card is in no queue');
  eq(await page.$('#repo-errors [data-trace]'), null, 'a trace that was read is not mentioned');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T72c the page says when the trace could not be read, and why; a project that names no trace is not asked for one (R8.c)', async (b, fake) => {
  const said = async (repo) => (await page.textContent('#repo-errors [data-trace="' + repo + '"]').catch(() => '')) || '';
  const names = (trace) => 'depth: 2\ntrace: ' + trace + '\n';
  fake.files.set('acme/gone@:flow.yaml', names('gone.json'));
  fake.files.set('acme/broken@:flow.yaml', names('broken.json'));
  fake.files.set('acme/broken@:broken.json', '{ no json');
  fake.files.set('acme/odd@:flow.yaml', 'dept: 2\n');
  fake.files.set('acme/none@:flow.yaml', 'depth: 2\n');
  fake.failFn = (r) => (r.path.includes('/acme/shut/contents/') ? { status: 403, body: { message: 'Resource not accessible by personal access token' } } : null);
  const all = ['acme/gone', 'acme/broken', 'acme/odd', 'acme/none', 'acme/shut'];
  all.forEach((repo, i) => fake.add({ repo, number: i + 1, title: 'A1.' + (i + 1) + ' Card', labels: ['se:package', 'se:iter-2'], body: 'x' }));
  const { page, errors } = await open(b, fake, { poll: 60000, storage: { 'se-flow.repos': all.join('\n') } });
  await ready(page);
  await until(async () => (await said('acme/gone')).includes('gone.json, which the setting trace names, is not there. Remedy:'), 5000, 'a file that is not there: ' + await said('acme/gone'));
  assert((await said('acme/broken')).includes('not checked against the trace. broken.json could not be read'), 'broken JSON');
  assert((await said('acme/odd')).includes('names the setting "dept"'), 'broken settings');
  assert((await said('acme/shut')).includes('se.yaml could not be read (Resource not accessible'), 'a refused read');
  eq(await said('acme/none'), '', 'no trace is named');
  eq(fake.requests((r) => r.path.includes('trace65')).length, 0, 'no path of its own');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T72 a work item opens on its generated Bottom line: status bar, the lines to answer most critical first, the chapter bottom lines; then four chapters (PS2.10)', async (b, fake) => {
  fake.add({ number: 1, title: 'ER1.4 Error IDs', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: WI_BODY });
  const { page, errors } = await open(b, fake, { poll: 60000 });
  await ready(page);
  // The folded row shows the shares of green, yellow and red lines, as the mockup does.
  await until(async () => (await page.textContent('[data-item="1"] .flow .shares').catch(() => '')) === '0% 50% 50%', 5000, 'shares in the row');
  await openItem(page, 1);
  eq(JSON.stringify(await page.$$eval('[data-item="1"] .ticket > details.chapter', (ds) => ds.map((d) => d.dataset.chapter + (d.open ? ':open' : '')))),
    '["Bottom line:open","Overview","Design","Implementation","Field report"]', 'chapters');
  eq(JSON.stringify(await lineIds(page, 1)), '["OP3:r","F6:r","M1:y","OP2:y","DV1:n"]', 'lines of the implementation');
  eq(await page.getAttribute('[data-item="1"] .bottom-line .sbar', 'aria-label'), '0% green, 50% yellow, 50% red', 'status bar');
  eq(JSON.stringify(await page.$$eval('[data-item="1"] .bottom-line .bls li', (ls) => ls.map((l) => l.querySelector('a').textContent))), '["Overview","Design","Implementation","Field report"]', 'chapter bottom lines');
  // A chapter link opens its chapter.
  // A chapter link opens its chapter and scrolls to its header (the person, 20 Dec).
  await page.setViewportSize({ width: 1280, height: 400 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('[data-item="1"] .bottom-line .bls li:nth-child(2) a');
  await until(() => page.$eval('[data-item="1"] details.chapter[data-chapter="Design"]', (d) => d.open), 2000, 'the link opens Design');
  await until(() => page.$eval('[data-item="1"] details.chapter[data-chapter="Design"] > summary', (s) => { const y = s.getBoundingClientRect().top; return y >= 0 && y < 60; }), 3000, 'the link scrolls to the Design header');
  await page.setViewportSize({ width: 1280, height: 720 });
  // The item's number links to the issue on GitHub; no separate link to the full text.
  eq(await page.getAttribute('[data-item="1"] > summary > a.num', 'href'), 'https://github.com/acme/proj/issues/1', 'the number links to the issue');
  eq(await page.$('[data-item="1"] a.full'), null, 'no link "Read the full work item"');
  // A line folds open to its details.
  await page.click('[data-item="1"] details.ln[data-line="M1"] > summary .fold-btn');
  const m1 = await page.textContent('[data-item="1"] details.ln[data-line="M1"] .detail');
  assert(m1.includes('se note list') && m1.includes('Met:') && m1.includes('Missing:'), 'M1 details show what is met and what is missing: ' + m1);
  eq(await page.$$eval('[data-item="1"] details.ln[data-line="M1"] .detail ul.parts.missing li', (ls) => ls.length), 2, 'one missing item per line');
  const op3 = await page.textContent('[data-item="1"] details.ln[data-line="OP3"] .detail');
  assert(op3.includes('The problem:') && op3.includes('When you bless it:') && op3.includes('--fix'), 'OP3 details show its problem and proposal: ' + op3);
  // The Overview shows the metadata from the front matter.
  assert((await page.textContent('[data-item="1"] details.chapter[data-chapter="Overview"] dl')).includes('Guidance'), 'metadata list');
  eq(await page.getAttribute('[data-item="1"] details.chapter[data-chapter="Overview"] dl a', 'href'), 'https://github.com/acme/proj/issues/2773', 'an issue in the metadata links');
  // No "For the person" is needed: Bless stays.
  eq(JSON.stringify(await rowActs(page, 1)), '["bless","send-back","park","comment"]', 'row buttons');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T72c the questions to the person come first, then each choice the worker made; a design with neither says so (R5.j)', async (b, fake) => {
  const point = '| OP1 | Old error texts in the help stay. |';
  const asks = wiEdit(WI_BODY, '#2772 rewrites it. | #2772 |', '#2772 rewrites it. | |');
  const chosen = wiEdit(asks, '### Open points\n\n| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |\n|---|---|---|---|---|---|---|\n' + point,
    '### Choices\n\n| ID | Choice | Instead of | Why |\n|---|---|---|---|\n| CH1 | One table per package. | One table for SE. | A package owns its errors. |\n\n### Open points\n\n| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |\n|---|---|---|---|---|---|---|\n' + point);
  // A point that needs a part from outside is neither a question nor a choice.
  const silent = wiEdit(WI_BODY, '| decision | Rewrite the help here or leave it to #2772, which plans a new help. |', '| mechanism | `src/help.js` must read the table. |');
  fake.add({ number: 1, title: 'ER1.4 Error IDs', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: chosen });
  fake.add({ number: 2, title: 'ER1.5 Silent', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: silent });
  const { page, errors } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await openItem(page, 1);
  eq(JSON.stringify(await lineIds(page, 1)), '["OP1:r","D4:r","CH1:y"]', 'the question first, the choice shown');
  await page.click('[data-item="1"] details.ln[data-line="CH1"] > summary .fold-btn');
  const ch = await page.textContent('[data-item="1"] details.ln[data-line="CH1"] .detail');
  assert(ch.includes('Instead of:') && ch.includes('One table for SE.') && ch.includes('overturn'), 'the choice names the other option: ' + ch);
  assert((await page.textContent('[data-item="1"] details.ln[data-line="OP1"] .detail')).includes('Your options:'), 'the question names the options');
  const silence = 'names no open question and no choice';
  assert(!(await page.textContent('[data-item="1"] .bottom-line')).includes(silence), 'not on a card that asks');
  await openItem(page, 2);
  assert((await page.textContent('[data-item="2"] .bottom-line')).includes(silence), 'a design with neither says so');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T73 a red line not blessed, or a sent-back line, greys out Bless and names the lines; with none, Bless blesses every line (PS2.10)', async (b, fake) => {
  fake.add({ number: 1, title: 'ER1.4 Error IDs', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: WI_BODY });
  const green = wiEdit(WI_BODY, '| D4 | Will the implementation be trivial? | no | ! |', '| D4 | Will the implementation be trivial? | no | |');
  fake.add({ number: 2, title: 'ER1.5 Another', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: green });
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await openItem(page, 1);
  eq(await page.getAttribute(rowBless(1), 'aria-disabled'), 'true', 'Bless greyed out');
  assert((await page.getAttribute(rowBless(1), 'title')).includes('OP3, F6'), 'tooltip names the red lines');
  await page.click(rowBless(1), { force: true });
  assert((await page.textContent('[data-item="1"] > summary .msg')).includes('OP3, F6'), 'a click on the greyed-out Bless says what waits');
  eq(fake.issues.get(1).comments.length, 0, 'a greyed-out Bless writes nothing');
  await page.click(lineBtn(1, 'OP3', 'bless'));
  await page.click(lineBtn(1, 'F6', 'bless'));
  eq(await page.getAttribute(lineBtn(1, 'OP3', 'bless'), 'aria-pressed'), 'true', 'the line answer shows');
  eq(await page.getAttribute(rowBless(1), 'aria-disabled'), null, 'Bless free');
  await page.click(lineBtn(1, 'M1', 'send-back'));
  eq(await page.getAttribute(rowBless(1), 'aria-disabled'), 'true', 'a sent-back line greys out Bless');
  assert((await page.getAttribute(rowBless(1), 'title')).includes('M1'), 'tooltip names M1');
  // A comment on the line goes with the answer; Send back of the item needs no text of its own then.
  await page.click(lineBtn(1, 'M1', 'comment'));
  await page.fill('[data-item="1"] details.ln[data-line="M1"] .answer-text', 'Reach the notes errors live.');
  await page.click('[data-item="1"] > summary button[data-act="send-back"]');
  await until(() => fake.issues.get(1).labels.includes('se:sent-back'), 5000, 'sent back');
  const j = marker(fake.issues.get(1).comments[0]);
  eq(j.act, 'send-back', 'act'); eq(JSON.stringify(j.lines), '{"OP3":"bless","F6":"bless","M1":"send-back"}', 'lines');
  eq(JSON.stringify(j.notes), '{"M1":"Reach the notes errors live."}', 'notes');
  assert(fake.issues.get(1).comments[0].body.includes('M1'), 'the comment text names the line');
  // Nothing red, nothing answered: Bless blesses every line.
  await openItem(page, 2);
  eq(JSON.stringify(await lineIds(page, 2)), '["OP1:y"]', 'lines of the design: D4 states a fact, grey');
  eq(await page.getAttribute(rowBless(2), 'aria-disabled'), null, 'Bless free');
  await page.click(rowBless(2));
  await until(() => fake.issues.get(2).labels.includes('se:input-blessed'), 5000, 'blessed');
  const k = marker(fake.issues.get(2).comments[0]);
  eq(k.act, 'bless', 'act'); eq(JSON.stringify(k.lines), '{"OP1":"bless"}', 'every line blessed');
  // The bless covers the design part only (21 Dec): its hash is the hash of that part, cut as the runner cuts it.
  eq(k.part_sha256, sha256(blessedPart(green, 'input')), 'the part the bless covers');
  eq(j.part_sha256, sha256(blessedPart(WI_BODY, 'output')), 'a send-back of the output names its part');
});

test('T74 an answer still points at its line after the agent edits the body (PS2.10)', async (b, fake) => {
  const before = WI_BODY;
  const after = wiEdit(WI_BODY, '| D1 | Are all interfaces named? | yes |', '| D4 | Will the implementation be trivial? | no | ! | Texts reach the person; now with the list of texts. |\n| D1 | Are all interfaces named? | yes |')
    .replace('| D4 | Will the implementation be trivial? | no | ! | OP1 is open. |\n', '');
  const old = '<!-- se:answer ' + JSON.stringify({ v: 1, tab: 'input', act: 'send-back', body_sha256: sha256(before), lines: { D4: 'send-back', OP1: 'bless' }, notes: { D4: 'List the texts.' } }) + ' -->\n**Sent back** (design)';
  fake.add({ number: 1, title: 'ER1.4 Error IDs', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: after, comments: [{ body: old }] });
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await openItem(page, 1);
  const last = await page.textContent('[data-item="1"] details.ln[data-line="D4"] .last-answer');
  assert(last.includes('Sent back') && last.includes('List the texts.'), 'D4 shows its last answer: ' + last);
  assert((await page.textContent('[data-item="1"] details.ln[data-line="D4"]')).includes('now with the list of texts'), 'with its new text');
  assert((await page.textContent('[data-item="1"] details.ln[data-line="OP1"] .last-answer')).includes('Blessed'), 'OP1 shows its bless');
});

// ---------- CP1.12: MVPs first, ten at a time ----------
// A body with its estimate and its blocked_by in the front matter.
const VAL = (est, blocked, rest) => '---\nid: X\nestimate_min: ' + est + '\n' + (blocked ? 'blocked_by: [' + blocked.map((x) => '"' + x + '"').join(', ') + ']\n' : '') + '---\n' + (rest || '# T\n');
// Items 1..12 wait (odd: design input, even: output), 13 is parked; 20..26 and a closed card wait on them.
// Values, by GitHub's links: 12:2 (20, 22), 10:1 (25), 3:1, 11:1, 6:1 (item 5, so 5 is behind the front), 13:1 but
// parked; the closed card counts for nothing. Ties: 3 and 11 have 20 min, 3 waits longer; 2 has 10 min.
function seedValues(fake) {
  const est = { 2: 10, 3: 20, 11: 20, 6: 50 };
  const by = { 5: ['#6'] };
  for (let n = 1; n <= 12; n++) {
    const out = n % 2 === 0;
    const rest = (out ? OUTPUT_BODY : INPUT_BODY).replace(/^---[\s\S]*?---\n/, '');
    fake.add({ number: n, title: (n === 3 ? 'CP1.3' : 'ZZ' + n) + ' Item ' + n, labels: ['se:package', 'se:iter-2', out ? 'se:wait-output' : 'se:wait-input'], body: VAL(est[n] || 30, by[n], rest), blockedBy: n === 5 ? [6] : undefined });
  }
  fake.add({ number: 13, title: 'ZZ13 Parked', labels: ['se:package', 'se:iter-2', 'se:wait-input', 'se:parked'], body: VAL(5, null, INPUT_BODY.replace(/^---[\s\S]*?---\n/, '')) });
  fake.add({ number: 20, title: 'ZZ20 Card', body: VAL(10, ['#12']), blockedBy: [12] });
  fake.add({ number: 21, title: 'ZZ21 Card', body: VAL(10, ['20']), blockedBy: [20] });
  fake.add({ number: 22, title: 'ZZ22 Card', body: VAL(10, ['#11', 'acme/proj#12']), blockedBy: [11, 12] });
  fake.add({ number: 23, title: 'ZZ23 Card', body: VAL(10, ['CP1.3']), blockedBy: [3] });
  fake.add({ number: 24, title: 'ZZ24 Card', body: VAL(10, ['#25']), blockedBy: [25] });
  fake.add({ number: 25, title: 'ZZ25 Card', body: VAL(10, ['#24', '#10']), blockedBy: [24, 10] });
  fake.add({ number: 26, title: 'ZZ26 Card', body: VAL(10, ['#13']), blockedBy: [13] });
  fake.add({ number: 27, title: 'ZZ27 Closed', state: 'closed', body: VAL(10, ['#9']) });
}
const partItems = (page, name) => page.$$eval('[data-queue="waiting"] [data-part="' + name + '"] [data-item]', (els) => els.map((e) => Number(e.dataset.item)));

test('T75 MVPs: the ten waiting items of most value, inputs and outputs mixed; ties to the shorter estimate, then the longer wait (CP1.12, F56.a)', async (b, fake) => {
  seedValues(fake);
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  eq(JSON.stringify(await partItems(page, 'mvps')), '[12,3,11,10,6,2,1,4,7,8]', 'the ten of most value, in order');
  eq((await page.textContent('[data-queue="waiting"] [data-part="mvps"] .part-head')).trim(), 'Most important', 'the head');
  const help = await page.textContent('#help [data-chapter-body="queues"]');
  assert(help.includes('Most important') && help.includes('GitHub') && help.includes('estimate_min') && help.includes('longer wait'), 'the help states the formula');
  // The number is a setting: 3 shows three.
  const { page: p3 } = await open(b, fake, { poll: 60000, storage: { 'se-flow.mvps': '3' } });
  await ready(p3);
  eq(JSON.stringify(await partItems(p3, 'mvps')), '[12,3,11]', 'the setting gives three');
});

test('T76 MVPs: answering one fills the list from the bottom (CP1.12, F56.a)', async (b, fake) => {
  seedValues(fake);
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await page.click('[data-item="12"] > summary button[data-act="bless"]');
  await until(async () => JSON.stringify(await partItems(page, 'mvps')) === '[3,11,10,6,2,1,4,7,8,9]', 3000, 'refilled from the bottom');
  await until(() => fake.issues.get(12).labels.includes('se:output-blessed'), 3000, 'the bless is written');
  eq(JSON.stringify(await partItems(page, 'output')), '[]', 'the item that moved up is not listed below');
});

test('T77 the parts of "Waiting for you": MVPs, Design inputs, Design outputs, Parked; an MVP is not listed again (CP1.12)', async (b, fake) => {
  seedValues(fake);
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  const parts = await page.$$eval('[data-queue="waiting"] details.part', (ds) => ds.map((d) => d.dataset.part + ':' + d.querySelector('.part-head').textContent.trim()));
  eq(JSON.stringify(parts), JSON.stringify(['mvps:Most important', 'input:Design inputs: bless the plan', 'output:Design outputs: bless the result', 'later:Later: they wait for another card', 'parked:Parked']), 'the order of the parts');
  eq(JSON.stringify(await partItems(page, 'input')), '[9]', 'the inputs below');
  eq(JSON.stringify(await partItems(page, 'output')), '[]', 'no output below');
  eq(JSON.stringify(await partItems(page, 'later')), '[5]', 'the card behind the front is later');
  eq(JSON.stringify(await partItems(page, 'parked')), '[13]', 'a parked item stays parked, whatever its value');
  const all = await items(page, 'waiting');
  eq(all.length, new Set(all).size, 'each item once');
  eq(await count(page, 'waiting'), 13, 'the count is every waiting item');
});

test('T78 output rows are white like the others, not green (CP1.12)', async (b, fake) => {
  seedValues(fake);
  const { page } = await open(b, fake, { poll: 60000, storage: { 'se-flow.mvps': '0' } });
  await ready(page);
  const colour = (sel) => page.$eval(sel, (e) => getComputedStyle(e).color + '|' + getComputedStyle(e).backgroundColor);
  const ok = await page.evaluate(() => { const s = document.createElement('span'); s.style.color = 'var(--ok)'; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; });
  const inHead = await colour('[data-queue="waiting"] [data-part="input"] .part-head');
  const outHead = await colour('[data-queue="waiting"] [data-part="output"] .part-head');
  eq(outHead, inHead, 'the output head looks like the input head');
  eq(await colour('[data-item="2"] > summary'), await colour('[data-item="1"] > summary'), 'an output row looks like an input row');
  assert(!outHead.startsWith(ok + '|') && !(await colour('[data-item="2"] .title')).startsWith(ok + '|'), 'nothing green');
});

// ---------- CP1.13: Swipe through the MVPs, at a phone's size ----------
const PHONE = { width: 390, height: 844 };
const SW = '#swipe';
const swCard = (page) => page.getAttribute('#sw-card', 'data-card').then(Number);
const swDeck = (page) => page.getAttribute(SW, 'data-deck');
// A drag on the card with the mouse (Pointer Events), from its middle.
// A point on the screen inside the card, below the floating bar: where a finger or the mouse starts.
async function cardPoint(page) {
  await page.waitForFunction(() => getComputedStyle(document.getElementById('sw-card')).transform === 'none', null, { timeout: 3000 });
  return page.evaluate(() => {
    const c = document.getElementById('sw-card').getBoundingClientRect();
    const top = Math.max(c.top, document.getElementById('sw-bar').getBoundingClientRect().bottom) + 10;
    const bottom = Math.min(c.bottom, window.innerHeight) - 10;
    // The title, where it is on screen: the lines of the card are controls, and a move on a control is not a swipe.
    const h = document.getElementById('sw-title').getBoundingClientRect();
    if (h.top >= top - 10 && h.bottom <= bottom + 10) return { x: h.x + h.width / 2, y: h.y + h.height / 2 };
    return { x: c.x + c.width / 2, y: (top + bottom) / 2 };
  });
}
// A drag with the mouse (Pointer Events), from inside the card.
async function drag(page, dx, dy) {
  const r = await cardPoint(page);
  await page.mouse.move(r.x, r.y);
  await page.mouse.down();
  for (let k = 1; k <= 8; k++) await page.mouse.move(r.x + dx * k / 8, r.y + dy * k / 8);
  await page.mouse.up();
}
async function inSwipe(b, fake, o = {}) {
  const r = await open(b, fake, Object.assign({ poll: 60000, viewport: PHONE, view: null }, o));
  await ready(r.page);
  await r.page.waitForSelector(SW + ':not([hidden]) #sw-card:not([hidden])', { timeout: 5000 });
  await until(() => r.page.$('#sw-body .ticket'), 5000, 'the card is read');
  return r;
}
// A long body: the card's text scrolls.
const LONG = (body) => body.replace('## Overview', '## Overview\n\n' + Array.from({ length: 60 }, (_, k) => 'Line ' + k + ' of a long overview.').join('\n\n'));

test('T79 MVP is the first tab and the cockpit opens on it at every size: one card, the unparked ones by value, then the parked ones (CP1.16, F56.a)', async (b, fake) => {
  seedValues(fake);
  const { page, errors } = await inSwipe(b, fake);
  eq(JSON.stringify(await page.$$eval('#tabs [data-tab]', (bs) => bs.map((x) => x.dataset.tab + ':' + x.getAttribute('aria-selected')))), '["mvp:true","groups:false","queues:false","plan:false"]', 'MVP is the first tab, and open');
  eq(JSON.stringify(await page.$$eval('#tabs [data-tab]', (bs) => bs.map((x) => x.textContent)).then((x) => x.slice(0, 2))), '["Now","Groups"]', 'its name says what it is');
  assert((await page.textContent('#sw-bar')).includes('Matters most now'), 'and so does its head: ' + await page.textContent('#sw-bar'));
  eq(await page.$('#q-mode'), null, 'no List or Swipe mode');
  eq(await page.isVisible('#view-queues'), false, 'Queues is behind its tab');
  eq(await page.$$eval('#sw-card', (c) => c.length), 1, 'one card');
  eq(await swCard(page), 12, 'the card of most value first');
  eq(await swDeck(page), '12,3,11,10,6,2,1,4,7,8,9,5,13', 'every waiting card by value, the parked one last');
  assert((await page.textContent('#sw-prog')).startsWith('1 of 11'), 'the progress in the front');
  eq(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no sideways scroll at 390 px');
  eq(errors.length, 0, 'page errors ' + errors.join(' '));
  await phoneCheck(page, 'mvp');
  // A wide screen opens on MVP too, also after a reload from Queues: nothing to choose.
  const { page: wide } = await open(b, fake, { poll: 60000, viewport: { width: 1280, height: 800 }, view: null });
  await ready(wide);
  eq(await wide.getAttribute('#tabs [data-tab="mvp"]', 'aria-selected'), 'true', 'a wide screen opens on MVP');
  await wide.click('#tabs [data-tab="queues"]');
  eq(await wide.isVisible('#view-queues'), true, 'Queues shows the list');
  await wide.reload();
  await ready(wide);
  eq(await wide.getAttribute('#tabs [data-tab="mvp"]', 'aria-selected'), 'true', 'and the page opens on MVP again');
});

test('T80 Bless on MVP writes the same bless record as the Bless button of a row (CP1.13, CP1.16, F56.b)', async (b, fake) => {
  const green = wiEdit(WI_BODY, '| D4 | Will the implementation be trivial? | no | ! |', '| D4 | Will the implementation be trivial? | no | |');
  fake.add({ number: 1, title: 'ER1.5 One', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: green });
  fake.add({ number: 2, title: 'ER1.6 Twin', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: green });
  fake.add({ number: 9, title: 'ZZ9 Card', body: VAL(10, ['#1']), blockedBy: [1] });
  const { page } = await inSwipe(b, fake);
  eq(await swCard(page), 1, 'the card of most value: #9 waits on it');
  await page.click('#sw-acts [data-act="bless"]');
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed'), 5000, 'blessed in Swipe');
  await until(async () => (await swCard(page)) === 2, 3000, 'the next card comes up');
  await page.click('#tabs [data-tab="queues"]');
  await openItem(page, 2);
  await page.click(rowBless(2));
  await until(() => fake.issues.get(2).labels.includes('se:input-blessed'), 5000, 'blessed by the button');
  const s = marker(fake.issues.get(1).comments[0]), k = marker(fake.issues.get(2).comments[0]);
  eq(JSON.stringify(Object.assign({}, s, { body_sha256: 0 })), JSON.stringify(Object.assign({}, k, { body_sha256: 0 })), 'the same record but the hash of the whole body');
  eq(s.part_sha256, k.part_sha256, 'the same hash of the part read');
  eq(fake.issues.get(1).comments.length, 1, 'one comment');
});

test('T81 Bless on MVP waits while a red line waits, and names it; after the lines are blessed it blesses (CP1.13, CP1.16, F56.b)', async (b, fake) => {
  fake.add({ number: 1, title: 'ER1.4 Error IDs', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: WI_BODY });
  const { page } = await inSwipe(b, fake);
  eq(await page.getAttribute('#sw-acts [data-act="bless"]', 'aria-disabled'), 'true', 'Bless greyed out');
  await page.click('#sw-acts [data-act="bless"]', { force: true });
  await until(async () => (await page.textContent('#sw-msg')).includes('OP3, F6'), 3000, 'the message names the lines');
  assert(await page.$('#sw-body .ln.wait[data-line="OP3"]'), 'the waiting line is marked');
  eq(fake.issues.get(1).comments.length, 0, 'nothing written');
  eq(await swCard(page), 1, 'the card stays');
  await page.click('#sw-body details.ln[data-line="OP3"] > summary button[data-act="bless"]');
  await page.click('#sw-body details.ln[data-line="F6"] > summary button[data-act="bless"]');
  await until(async () => (await page.getAttribute('#sw-acts [data-act="bless"]', 'aria-disabled')) === null, 3000, 'Bless free');
  await page.keyboard.press('ArrowRight');
  await until(() => fake.issues.get(1).labels.includes('se:output-blessed'), 5000, 'blessed');
  const ls = marker(fake.issues.get(1).comments[0]).lines;
  eq(ls.OP3 + ' ' + ls.F6, 'bless bless', 'the lines go with the answer');
});

test('T82 Send back with no comment opens the comment bubble and writes nothing; with one it sends back (CP1.13, F56.d)', async (b, fake) => {
  fake.add({ number: 1, title: 'CP9 A package', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  const { page } = await inSwipe(b, fake);
  await page.click('#sw-acts [data-act="send-back"]');
  await page.waitForSelector('#sw-reason:not([hidden])', { timeout: 3000 });
  eq(await page.getAttribute('#sw-acts [data-act="comment"]', 'aria-expanded'), 'true', 'the Comment button shows the bubble open');
  eq(fake.issues.get(1).comments.length, 0, 'nothing written');
  eq(await page.evaluate(() => document.activeElement.id), 'sw-text', 'the cursor is in the comment');
  await page.fill('#sw-text', 'Split it in two.');
  await page.click('#sw-acts [data-act="send-back"]');
  await until(() => fake.issues.get(1).labels.includes('se:sent-back'), 5000, 'sent back');
  const c = fake.issues.get(1).comments[0];
  eq(marker(c).act, 'send-back', 'the send-back record');
  assert(c.body.includes('Split it in two.'), 'with the reason');
});

test('T83 a scroll or a drag up never parks, also at the end of the text; Park parks and the card goes behind the unparked ones (CP1.13, F56.a)', async (b, fake) => {
  const body = LONG(WI_BODY.replace('| D4 | Will the implementation be trivial? | no | ! |', '| D4 | Will the implementation be trivial? | no | |'));
  fake.add({ number: 1, title: 'ER1.4 Long', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: body });
  fake.add({ number: 2, title: 'CP9 Next', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  fake.add({ number: 9, title: 'ZZ9 Card', body: VAL(10, ['#1']), blockedBy: [1] });
  const { page } = await inSwipe(b, fake);
  eq(await swCard(page), 1, 'the long card first');
  // Open the Overview: the text is now longer than the card.
  await page.click('#sw-body details[data-chapter="Overview"] > summary');
  assert(await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 50), 'the page scrolls');
  await drag(page, 0, -300);
  await page.mouse.wheel(0, 2000);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await drag(page, 0, -300);
  await page.mouse.wheel(0, -500);
  await new Promise((r) => setTimeout(r, 300));
  eq(fake.log.filter((r) => r.method !== 'GET').length, 0, 'a scroll and a drag up park nothing, also at the end');
  await page.click('#sw-acts [data-act="park"]');
  await until(() => fake.issues.get(1).labels.includes('se:parked'), 5000, 'parked');
  eq(fake.issues.get(1).comments.length, 0, 'no comment');
  await until(async () => (await swDeck(page)) === '2,1', 3000, 'the parked card goes behind');
  eq(await swCard(page), 2, 'the next card is on top');
});

test('T84 the buttons and the arrow keys answer; a drag sideways, up or down writes nothing (CP1.13)', async (b, fake) => {
  fake.add({ number: 1, title: 'CP9 One', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: VAL(10, ['#9'], INPUT_BODY.replace(/^---[\s\S]*?---\n/, '')) });
  fake.add({ number: 2, title: 'CP9 Two', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  fake.add({ number: 3, title: 'CP9 Three', labels: ['se:package', 'se:iter-2', 'se:wait-input', 'se:parked'], body: INPUT_BODY });
  fake.add({ number: 9, title: 'ZZ9 Card', body: VAL(10, ['#1']), blockedBy: [1] });
  const { page } = await inSwipe(b, fake);
  for (const [dx, dy] of [[200, 0], [-200, 0], [0, -300], [0, 300]]) await drag(page, dx, dy);
  await new Promise((r) => setTimeout(r, 300));
  eq(fake.log.filter((r) => r.method !== 'GET').length, 0, 'no drag writes anything');
  eq(await swCard(page), 1, 'the card stays');
  await page.click('#sw-acts [data-act="park"]');
  await until(() => fake.issues.get(1).labels.includes('se:parked'), 5000, 'the button parks');
  await until(async () => (await swCard(page)) === 2, 3000, 'the next card');
  await page.keyboard.press('ArrowRight');
  // The bless is done when its last write is: the new label there and the wait label gone (src/acts.js removes last).
  await until(() => fake.issues.get(2).labels.includes('se:input-blessed') && !fake.issues.get(2).labels.includes('se:wait-input'), 5000, 'the key blesses');
  // Only parked cards are left: the progress says so; up on a parked card moves it to the end and writes nothing.
  await until(async () => (await page.textContent('#sw-prog')).includes('now the parked ones'), 3000, 'the parked ones come');
  const top = await swCard(page);
  const writes = fake.log.filter((r) => r.method !== 'GET').length;
  await page.click('#sw-acts [data-act="park"]');
  await until(async () => (await swCard(page)) !== top, 3000, 'the parked card moves to the end');
  eq(fake.log.filter((r) => r.method !== 'GET').length, writes, 'nothing written');
});

test('T85 MVP reads comments only for the card on screen and the next one, no dependency links; a restart reads with ETags (CP1.13, IF6)', async (b, fake) => {
  seedValues(fake);
  fake.add({ number: 30, title: 'ZZ30 Blocked', blocked_by: 20 });
  fake.add({ number: 31, title: 'Blessed input', labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: INPUT_BODY, comments: [{ body: answer('input', 'bless', INPUT_BODY) }] });
  // A card without a comment needs no request for them: each waiting card has one.
  for (const i of fake.issues.values()) if (!i.comments.length) i.comments.push(fake.mkComment({ body: 'Handed in.' }));
  const { page } = await inSwipe(b, fake);
  await new Promise((r) => setTimeout(r, 500));
  const nums = (rs) => [...new Set(rs.map((r) => Number(r.path.split('/')[5])))].sort((x, y) => x - y);
  eq(JSON.stringify(nums(fake.requests((r) => r.method === 'GET' && r.path.endsWith('/comments')))), '[3,12]', 'comments of the card on screen and the next one');
  eq(fake.requests((r) => r.path.includes('/dependencies/')).length, 0, 'no dependency links');
  // Queues reads the rest when it opens.
  await page.click('#tabs [data-tab="queues"]');
  await until(() => fake.requests((r) => r.path.endsWith('/31/comments')).length > 0, 5000, 'the list reads the comments it needs');
  await page.click('#tabs [data-tab="mvp"]');
  // A restart from the saved state: every repeated read is conditional.
  await page.waitForSelector('body[data-cache="saved"]', { timeout: 5000 });
  const mark = fake.log.length;
  await page.reload();
  await ready(page);
  await new Promise((r) => setTimeout(r, 500));
  const again = fake.log.slice(mark).filter((r) => r.method === 'GET' && /\/issues(\/\d+(\/comments)?)?$/.test(r.path));
  assert(again.length > 0, 'the restart asks GitHub');
  eq(again.filter((r) => !r.inm).map((r) => r.path).join(' '), '', 'every repeated read carries If-None-Match');
});

// A finger on the card, through the browser's own touch input (CDP): the path a phone takes.
async function swipeTouch(page, dx, dy, from) {
  const r = from ? await page.$eval(from, (e) => { const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }) : await cardPoint(page);
  const cdp = await page.context().newCDPSession(page);
  const at = (k) => [{ x: r.x + dx * k / 8, y: r.y + dy * k / 8 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  for (let k = 1; k <= 8; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(k) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

test('T86 on a touch screen: a finger sideways, up or down answers nothing; up and down scroll the page (CP1.13, F56.a, F56.b)', async (b, fake) => {
  const body = LONG(WI_BODY.replace('| D4 | Will the implementation be trivial? | no | ! |', '| D4 | Will the implementation be trivial? | no | |'));
  fake.add({ number: 1, title: 'ER1.4 Long', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: body });
  fake.add({ number: 2, title: 'CP9 Next', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  fake.add({ number: 9, title: 'ZZ9 Card', body: VAL(10, ['#1']), blockedBy: [1] });
  const { page, errors } = await inSwipe(b, fake, { touch: true });
  await page.click('#sw-body details[data-chapter="Overview"] > summary');
  await swipeTouch(page, 250, 0, '#sw-prog');
  await swipeTouch(page, -250, 0);
  const y0 = await page.evaluate(() => window.scrollY);
  await swipeTouch(page, 0, -300);
  await until(async () => (await page.evaluate(() => window.scrollY)) > y0 + 100, 3000, 'a finger up scrolls the page');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await swipeTouch(page, 0, -300);
  await swipeTouch(page, 0, 300);
  await new Promise((r) => setTimeout(r, 1000));
  eq(fake.log.filter((r) => r.method !== 'GET').length, 0, 'no finger move writes anything, also up at the end of the text');
  eq(await swCard(page), 1, 'the card stays');
  eq(await page.evaluate(() => getComputedStyle(document.body).touchAction), 'auto', 'the page leaves every move to the browser');
  await page.tap('#sw-acts [data-act="park"]');
  await until(() => fake.issues.get(1).labels.includes('se:parked'), 5000, 'a tap on Park parks');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T87 MVP is part of the page: no inner scroll box; the buttons float at the top in the page\'s style (CP1.13)', async (b, fake) => {
  const body = LONG(WI_BODY.replace('| D4 | Will the implementation be trivial? | no | ! |', '| D4 | Will the implementation be trivial? | no | |'));
  fake.add({ number: 1, title: 'ER1.4 Long', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: body });
  const { page } = await inSwipe(b, fake);
  await page.click('#sw-body details[data-chapter="Overview"] > summary');
  const box = await page.$eval('#sw-body', (e) => [getComputedStyle(e).overflowY, e.scrollHeight - e.clientHeight]);
  eq(JSON.stringify(box), '["visible",0]', 'the card text does not scroll by itself');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  assert(await page.evaluate(() => window.scrollY > 200), 'the page scrolls');
  const bar = await page.evaluate(() => [document.querySelector('header').getBoundingClientRect().bottom, document.getElementById('sw-acts').getBoundingClientRect().top]);
  assert(bar[1] >= bar[0] - 1 && bar[1] < bar[0] + 80, 'the buttons float under the header: ' + bar.join(' '));
  // The page's own button style: the same as the answer buttons of a queue row.
  const style = (sel) => page.$eval(sel, (e) => { const c = getComputedStyle(e); return [c.fontSize, c.paddingTop, c.paddingLeft, c.borderRadius, c.borderTopColor, c.backgroundColor, c.color].join('|'); });
  for (const act of ['bless', 'send-back']) eq(await style('#sw-acts [data-act="' + act + '"]'), await style('[data-item="1"] > summary .row-acts [data-act="' + act + '"]'), act + ' looks like the row button');
  eq((await page.textContent('#sw-acts')).trim(), 'Send backParkCommentBless', 'the button words');
  eq(await style('#sw-acts [data-act="comment"]'), await style('[data-item="1"] > summary .row-acts [data-act="comment"]'), 'Comment looks like the row button');
});

test('T93 Comment on MVP opens a speech bubble over the card and a second tap closes it; Bless with its text blesses with changes (CP1.13, F56.b)', async (b, fake) => {
  fake.add({ number: 1, title: 'CP9 A package', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  const { page, errors } = await inSwipe(b, fake, { touch: true });
  const cardTop = () => page.$eval('#sw-card', (c) => Math.round(c.getBoundingClientRect().top));
  const top0 = await cardTop();
  await page.tap('#sw-acts [data-act="comment"]');
  await page.waitForSelector('#sw-reason:not([hidden])', { timeout: 2000 });
  eq(await page.getAttribute('#sw-acts [data-act="comment"]', 'aria-expanded'), 'true', 'the button shows it open');
  eq(await page.evaluate(() => document.activeElement.id), 'sw-text', 'the cursor is in the comment');
  // Over the card, not beside it and not pushing it down; inside the phone's width.
  eq(await cardTop(), top0, 'the card does not move');
  const g = await page.evaluate(() => { const r = document.getElementById('sw-reason').getBoundingClientRect(); const c = document.getElementById('sw-card').getBoundingClientRect(); return { left: r.left, right: r.right, over: r.bottom > c.top && r.top < c.bottom, w: window.innerWidth, pos: getComputedStyle(document.getElementById('sw-reason')).position }; });
  eq(g.pos, 'absolute', 'the bubble floats');
  assert(g.over, 'the bubble lies over the card');
  assert(g.left >= 0 && g.right <= g.w, 'the bubble fits the screen: ' + g.left + ' ' + g.right);
  await page.tap('#sw-acts [data-act="comment"]');
  await page.waitForSelector('#sw-reason[hidden]', { state: 'attached', timeout: 2000 });
  eq(await page.getAttribute('#sw-acts [data-act="comment"]', 'aria-expanded'), 'false', 'a second tap closes it');
  await page.tap('#sw-acts [data-act="comment"]');
  await page.fill('#sw-text', 'Keep the old chart.');
  await page.tap('#sw-acts [data-act="bless"]');
  await until(() => fake.issues.get(1).comments.length === 1, 5000, 'blessed');
  assert(fake.issues.get(1).comments[0].body.includes('Keep the old chart.'), 'the comment goes with the bless');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});


// ---------- Dictation in every field (PG16, IF4.g) ----------
// A fake speech API: start() counts; window.__say(text, final) and window.__end() drive the recogniser that runs.
function fakeSpeech() {
  window.__starts = 0;
  class SR {
    start() { window.__starts += 1; window.__sr = this; window.__lang = this.lang; }
    stop() { setTimeout(() => this.onend && this.onend(), 0); }
    abort() { this.stop(); }
  }
  window.__say = (text, final) => { const r = [{ transcript: text }]; r.isFinal = final; window.__sr.onresult({ resultIndex: 0, results: [r] }); };
  window.__fail = (error) => { window.__sr.onerror({ error }); window.__sr.onend(); };
  window.__end = () => window.__sr.onend();
  Object.defineProperty(window, 'SpeechRecognition', { value: SR, configurable: true, writable: true });
  Object.defineProperty(window, 'webkitSpeechRecognition', { value: SR, configurable: true, writable: true });
}
function noSpeech() {
  for (const k of ['SpeechRecognition', 'webkitSpeechRecognition']) Object.defineProperty(window, k, { value: undefined, configurable: true, writable: true });
}
async function dictateInto(page, field, words) {
  const m = await page.$(field);
  const btn = await m.evaluateHandle((f) => f.parentElement.querySelector(':scope > .dictate'));
  await btn.click();
  await until(() => page.evaluate(() => window.__starts > 0 && window.__sr), 2000, 'the recogniser starts');
  eq(await btn.getAttribute('aria-pressed'), 'true', 'the bubble is pressed');
  await page.evaluate(([w]) => window.__say(w.split(' ').slice(0, 2).join(' '), false), [words]);
  const pop = await m.evaluateHandle((f) => f.parentElement.querySelector(':scope > .dictate-pop'));
  assert((await pop.textContent()).includes(words.split(' ').slice(0, 2).join(' ')), 'the words not yet final show in the pop-up');
  eq(await m.inputValue().then((v) => v.includes(words)), false, 'words not yet final stay out of the field');
  await page.evaluate(([w]) => { window.__say(w, true); window.__end(); }, [words]);
  await until(async () => (await btn.getAttribute('aria-pressed')) === 'false', 2000, 'the bubble is idle again');
  return btn;
}

test('T88 dictation, speech API faked: the words land in an item comment and in a line comment, the line note holds them, nothing is sent (PG16, IF4.g)', async (b, fake) => {
  fake.add({ number: 1, title: 'ER1.4 Error IDs', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: WI_BODY });
  const { page, errors, ctx } = await open(b, fake, { poll: 60000 });
  await ctx.addInitScript(fakeSpeech);
  await page.reload();
  await ready(page);
  await openItem(page, 1);
  // The item comment: the bubble sits inside the field and adds no row.
  await page.click('[data-item="1"] > summary button[data-act="comment"]');
  const item = '[data-item="1"] > summary .bubble .answer-text';
  const box0 = await page.$eval(item, (f) => { const r = f.getBoundingClientRect(); return [r.width, r.height]; });
  const btn = await page.$eval(item, (f) => !!f.parentElement.querySelector(':scope > .dictate'));
  assert(btn, 'the field has its bubble');
  const geo = await page.$eval(item, (f) => {
    const b = f.parentElement.querySelector(':scope > .dictate').getBoundingClientRect(); const r = f.getBoundingClientRect();
    return { inside: b.left >= r.left && b.right <= r.right && b.top >= r.top && b.bottom <= r.bottom, room: parseFloat(getComputedStyle(f).paddingRight) >= b.width, bottomRight: r.right - b.right < 16 && r.bottom - b.bottom < 16 };
  });
  assert(geo.inside, 'the bubble is inside the field');
  assert(geo.room, 'the field keeps room for the bubble');
  assert(geo.bottomRight, 'the bubble sits bottom right in a text box');
  // A twin field without the bubble, in the same place: the bubble changes neither width nor height.
  const twin = await page.$eval(item, (f) => {
    const t = document.createElement('textarea'); t.className = f.className; t.rows = f.rows; t.setAttribute('data-dictate', 'off');
    f.parentElement.after(t); const r = t.getBoundingClientRect(); t.remove(); return [r.width, r.height];
  });
  eq(JSON.stringify(box0), JSON.stringify(twin), 'the field keeps its size');
  await page.fill(item, 'Bless, but');
  await page.$eval(item, (f) => f.setSelectionRange(f.value.length, f.value.length));
  await dictateInto(page, item, 'keep the old chart');
  eq(await page.inputValue(item), 'Bless, but keep the old chart', 'the words land at the cursor with a space');
  eq(await page.evaluate(() => window.__lang), await page.evaluate(() => navigator.language), 'the person\'s language');
  // A line comment: the words reach the line note that goes with the answer.
  await page.click(lineBtn(1, 'OP3', 'bless'));
  await page.click(lineBtn(1, 'F6', 'bless'));
  await page.click(lineBtn(1, 'M1', 'comment'));
  const line = '[data-item="1"] details.ln[data-line="M1"] .answer-text';
  await page.focus(line);
  await dictateInto(page, line, 'Reach the notes errors live.');
  eq(fake.log.filter((r) => r.method !== 'GET').length, 0, 'dictation sends nothing');
  await page.click('[data-item="1"] > summary button[data-act="send-back"]');
  await until(() => fake.issues.get(1).labels.includes('se:sent-back'), 5000, 'sent back by the person');
  eq(JSON.stringify(marker(fake.issues.get(1).comments[0]).notes), '{"M1":"Reach the notes errors live."}', 'the line note holds the dictated words');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T89 dictation without the speech API: the bubble opens the hint for the device and focuses the field (PG16, IF4.g)', async (b, fake) => {
  fake.add({ number: 4, title: 'Input waits', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  const { page, errors, ctx } = await open(b, fake, { poll: 60000, viewport: PHONE });
  await ctx.addInitScript(noSpeech);
  await page.reload();
  await ready(page);
  await page.click('[data-item="4"] > summary button[data-act="comment"]');
  const f = '[data-item="4"] > summary .bubble .answer-text';
  const btn = await page.$eval(f, (x) => { const b = x.parentElement.querySelector(':scope > .dictate').getBoundingClientRect(); return [b.width, b.height]; });
  assert(btn[0] >= 32 && btn[1] >= 32, 'the bubble is at least 32 px');
  await page.$eval(f, (x) => x.parentElement.querySelector(':scope > .dictate').click());
  const pop = await page.$eval(f, (x) => { const p = x.parentElement.querySelector(':scope > .dictate-pop'); return p && !p.hidden ? p.textContent : ''; });
  eq(pop, await page.evaluate(() => window.SEDictate.hintFor(navigator.userAgent, navigator.maxTouchPoints > 1)), 'the hint for this device');
  eq(await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('answer-text')), true, 'the field has the focus');
  // The hint per device is a pure function.
  const hints = await page.evaluate(() => ['Linux; Android 14', 'iPhone; CPU iPhone OS 17', 'Macintosh; Intel Mac OS X', 'Windows NT 10.0', 'X11; Linux x86_64'].map((u) => window.SEDictate.hintFor(u)));
  assert(hints[0].includes('keyboard') && hints[1].includes('keyboard'), 'a phone uses the keyboard microphone');
  assert(hints[2].includes('Fn'), 'a Mac uses Fn twice');
  assert(hints[3].includes('Win+H'), 'Windows uses Win+H');
  assert(hints[4].includes('Chrome'), 'any other names a browser that has it');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T90 dictation, a refused service (Edge with the policy off) shows the device hint; the repository field has no bubble (PG16, IF4.g)', async (b, fake) => {
  fake.add({ number: 4, title: 'Input waits', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  const { page, errors, ctx } = await open(b, fake, { poll: 60000 });
  await ctx.addInitScript(fakeSpeech);
  await page.reload();
  await ready(page);
  await page.click('[data-item="4"] > summary button[data-act="comment"]');
  const f = '[data-item="4"] > summary .bubble .answer-text';
  await page.$eval(f, (x) => x.parentElement.querySelector(':scope > .dictate').click());
  await until(() => page.evaluate(() => window.__starts > 0), 2000, 'the recogniser starts');
  await page.evaluate(() => window.__fail('service-not-allowed'));
  const pop = await page.$eval(f, (x) => { const p = x.parentElement.querySelector(':scope > .dictate-pop'); return p && !p.hidden ? p.textContent : ''; });
  assert(pop.includes('no dictation'), 'the hint shows: ' + pop);
  eq(await page.$eval(f, (x) => x.parentElement.querySelector(':scope > .dictate').getAttribute('aria-pressed')), 'false', 'the bubble is idle');
  eq(await page.$$eval('#f-repo, #a-repo, #f-token, #s-workers', (fs) => fs.filter((x) => x.parentElement.querySelector(':scope > .dictate')).length), 0, 'no bubble on repository, token and number fields');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T92 the page carries the dictation script; flow.html stays within build.js\'s MAX_BYTES (PG16)', async () => {
  // se-flow: SE's check that the copy equals se/internal/pages/frame/dictate.js stays in SE.
  const html = fs.readFileSync(PAGE, 'utf8');
  assert(html.includes('window.SEDictate'), 'the page has the dictation script');
  assert(fs.statSync(PAGE).size <= MAX_BYTES, 'flow.html at most ' + MAX_BYTES + ' bytes (build.js), is ' + fs.statSync(PAGE).size);
});
test('T94 the list of a card\'s lines shows only yellow and red ones; the grey ones are behind their count, in List and on MVP (CP1.15, F56.c)', async (b, fake) => {
  fake.add({ number: 1, title: 'ER1.4 Error IDs', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: WI_BODY });
  const { page, errors } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await openItem(page, 1);
  const row = '[data-item="1"]';
  eq(JSON.stringify(await shownLines(page, row)), '["OP3:r","F6:r","M1:y","OP2:y"]', 'yellow and red only, most critical first');
  eq(JSON.stringify(await greyLines(page, row)), '["DV1:n"]', 'the grey deviation is behind the count');
  eq((await page.textContent(row + ' details.grey-lines > summary')).trim(), '1 grey line', 'the count names it');
  eq(await page.$eval(row + ' details.grey-lines', (d) => d.open), false, 'folded');
  eq(await page.isVisible(row + ' details.grey-lines details.ln[data-line="DV1"]'), false, 'the grey line is not shown');
  await page.click(row + ' details.grey-lines > summary');
  eq(await page.isVisible(row + ' details.grey-lines details.ln[data-line="DV1"]'), true, 'a tap on the count shows it');
  // Swipe shows the same list.
  await page.click('#tabs [data-tab="mvp"]');
  await until(() => page.$('#sw-body .ticket'), 5000, 'the card in Swipe');
  eq(JSON.stringify(await shownLines(page, '#sw-body')), '["OP3:r","F6:r","M1:y","OP2:y"]', 'Swipe: yellow and red only');
  eq(JSON.stringify(await greyLines(page, '#sw-body')), '["DV1:n"]', 'Swipe: the grey one behind its count');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T95 Bless waits for a red line and never for a grey one; the bless still names every line (CP1.15, F56.b)', async (b, fake) => {
  fake.add({ number: 1, title: 'ER1.4 Error IDs', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: WI_BODY });
  const { page, errors } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await openItem(page, 1);
  assert((await page.getAttribute(rowBless(1), 'title')).includes('OP3, F6'), 'Bless waits for the red lines');
  assert(!(await page.getAttribute(rowBless(1), 'title')).includes('DV1'), 'not for the grey one');
  await page.click(lineBtn(1, 'OP3', 'bless'));
  await page.click(lineBtn(1, 'F6', 'bless'));
  eq(await page.getAttribute(rowBless(1), 'aria-disabled'), null, 'Bless free with the grey line unanswered');
  await page.click(rowBless(1));
  await until(() => fake.issues.get(1).labels.includes('se:output-blessed'), 5000, 'blessed');
  eq(JSON.stringify(marker(fake.issues.get(1).comments[0]).lines), '{"OP3":"bless","F6":"bless","M1":"bless","OP2":"bless","DV1":"bless"}', 'the record names every line, as before');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});


// ---------- The saved state keeps whole cards (CP1.17) ----------
// Waiting work items whose template check reads the chapters, and a card that is a problem in full.
function seedCards(fake) {
  fake.add({ number: 1, title: 'ER1.4 Error IDs', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: WI_BODY });
  fake.add({ number: 2, title: 'ER1.5 Twin', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: WI_BODY });
  fake.add({ number: 3, title: 'ER1.6 Broken', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: WI_BODY.replace(/## Design[\s\S]*$/, '').replace('## Overview', '## Overvue') });
  fake.add({ number: 4, title: 'Ready one' });
}
const queuesNow = (page) => page.evaluate(() => ({ waiting: [...document.querySelectorAll('[data-queue="waiting"] [data-item]')].map((e) => Number(e.dataset.item)).sort(), problems: [...document.querySelectorAll('#problems [data-problem-item]')].map((e) => Number(e.dataset.problemItem)).sort() }));
// The requests that are no ETag ask: a read that costs rate.
const unconditional = (fake, n0) => fake.log.slice(n0).filter((r) => r.method === 'GET' && !r.inm && r.path !== '/user' && !r.path.endsWith('/rate_limit'));
const savedState = (page) => page.evaluate(() => new Promise((ok) => {
  const r = indexedDB.open('se-flow-state', 1);
  r.onerror = () => ok(null);
  // One record per card, beside the record of the page itself: here as one object, the cards in .issues.
  r.onsuccess = () => {
    const st = r.result.transaction('state').objectStore('state');
    const snap = st.get('snap'), cards = st.getAll(IDBKeyRange.bound('card ', 'card!'));
    cards.onsuccess = () => { ok(snap.result ? Object.assign(snap.result, { issues: cards.result.map((c) => c.issue) }) : null); r.result.close(); };
    cards.onerror = () => ok(null);
  };
}));
// A copy of the page whose script differs by one comment: another page version, in the same browser storage.
function otherPage() {
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'se-cockpit-'));
  const html = fs.readFileSync(PAGE, 'utf8').replace('<title>se-flow</title>', '<title>se-flow</title><!-- another page version -->');
  const p = path.join(dir, 'flow.html');
  fs.writeFileSync(p, html);
  return 'file://' + p;
}
// A card of template version 1: its old point table and no D7 (the version 1 checks accept it, version 2 does not).
const WI_V1 = WI_BODY.replace('template_version: 2\n', 'template_version: 1\n')
  .replace('| D7 | Does the module state only things about itself? | yes | | Each module names its own error IDs in its errors file; `se help` collects them. |\n', '')
  .replace('| ID | Point | Problem | Needs | Why not you | Proposal | Disposition |\n|---|---|---|---|---|---|---|\n| OP1 | Old error texts in the help stay. | The help shows the old texts without IDs, so a person cannot look an error up by its ID. | decision | Rewrite the help here or leave it to #2772, which plans a new help. | Leave the help as it is here; #2772 rewrites it. | #2772 |',
    '| ID | Point | Criticality | Disposition |\n|---|---|---|---|\n| OP1 | Old error texts in the help stay. | to do | #2772 |');

test('T96 a saved state written by another page version is used as it is: the same queues as a fresh read, and only ETag asks (CP1.17, F56.a)', async (b, fake) => {
  seedCards(fake);
  const { page, errors } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'saved');
  const fresh = await queuesNow(page);
  eq(JSON.stringify(fresh), '{"waiting":[1,2],"problems":[3]}', 'a fresh read: two waiting, one real problem');
  const n0 = fake.log.length;
  const go = fake.hold();
  await page.goto(otherPage() + '#api=' + fake.url + '&poll=60000&view=queues');
  await page.waitForSelector('body[data-ready="1"]');
  eq(JSON.stringify(await queuesNow(page)), JSON.stringify(fresh), 'the new page draws the same queues before GitHub answers');
  go();
  await page.waitForSelector('body[data-conn="live"]', { timeout: 5000 });
  await new Promise((r) => setTimeout(r, 300));
  eq(JSON.stringify(await queuesNow(page)), JSON.stringify(fresh), 'and after');
  // The cards: no issue, comment or link is read again; only ETag asks (the page's version check and absent files
  // are a fixed few per start, read as before).
  eq(JSON.stringify(unconditional(fake, n0).filter((r) => r.path.includes('/issues')).map((r) => r.path)), '[]', 'a new page version reads no card again');
  assert(fake.log.slice(n0).some((r) => r.path.endsWith('/issues') && r.inm), 'it asks the open list with its ETag');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T97 a card not read in full is listed as not read, never as a problem; the saved state of the old pages is migrated by a list read (CP1.17, F56.a)', async (b, fake) => {
  seedCards(fake);
  const { page, errors } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'saved');
  const fresh = await queuesNow(page);
  // The saved state of pages 1.18 to 1.25: localStorage, the front matter of each body only.
  await page.evaluate(async (s) => {
    const cut = (b) => { const m = /^---\s*\n[\s\S]*?\n---/.exec(b || ''); return m ? m[0] : ''; };
    s.v = 'cp1-17'; delete s.shape;
    for (const i of s.issues) i.body = cut(i.body);
    s.ccache = [];
    localStorage.setItem('se-flow.cache', JSON.stringify(s));
    await new Promise((ok) => { const r = indexedDB.deleteDatabase('se-flow-state'); r.onsuccess = r.onerror = r.onblocked = () => ok(); });
  }, await savedState(page));
  const n0 = fake.log.length;
  const go = fake.hold();
  await page.reload();
  await page.waitForSelector('body[data-ready="1"]');
  const early = await queuesNow(page);
  eq(JSON.stringify(early.problems), '[]', 'no card is a problem from a cut body: ' + JSON.stringify(early));
  assert(!early.waiting.includes(1) && !early.waiting.includes(2), 'the cut cards are not read yet');
  go();
  await until(async () => JSON.stringify(await queuesNow(page)) === JSON.stringify(fresh), 8000, 'read in full: the same queues as the fresh read');
  const lists = unconditional(fake, n0).filter((r) => r.path.endsWith('/issues'));
  assert(lists.length >= 1 && lists.length <= 2, 'migrated by a list read, not a full read: ' + lists.length);
  await until(async () => (await savedState(page)) !== null, 5000, 'saved in the new shape');
  eq(await page.evaluate(() => localStorage.getItem('se-flow.cache')), null, 'the old saved state is gone');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T98 a card of template version 1 is checked by the version 1 checks, one of version 2 by the version 2 checks (CP1.17, F56.a)', async (b, fake) => {
  fake.add({ number: 1, title: 'ER1.4 Old card', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: WI_V1 });
  fake.add({ number: 2, title: 'ER1.5 Same text, version 2', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: WI_V1.replace('template_version: 1\n', 'template_version: 2\n') });
  const { page, errors } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await until(async () => (await queuesNow(page)).waiting.includes(1), 5000, 'the version 1 card waits');
  const q = await queuesNow(page);
  eq(JSON.stringify(q), '{"waiting":[1],"problems":[2]}', 'version 1 checks accept the old table; version 2 checks do not');
  assert((await page.textContent('#problems [data-problem-item="2"]')).includes('version 1'), 'the problem names the version');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T99 the saved state holds whole bodies in IndexedDB, and a restart draws the queues before any request (CP1.17, IF4.c)', async (b, fake) => {
  seedCards(fake);
  const { page, errors } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'saved');
  const fresh = await queuesNow(page);
  const s = await savedState(page);
  assert(s && s.shape === 3, 'IndexedDB holds the saved state');
  eq(s.issues.find((i) => i.number === 1).body, WI_BODY, 'the body whole, as GitHub sent it');
  eq(await page.evaluate(() => localStorage.getItem('se-flow.cache')), null, 'nothing in localStorage');
  const n0 = fake.log.length;
  const go = fake.hold();
  await page.reload();
  await page.waitForSelector('body[data-ready="1"]');
  eq(JSON.stringify(await queuesNow(page)), JSON.stringify(fresh), 'the queues drawn from the saved state');
  eq(fake.log.slice(n0).filter((r) => r.status).length, 0, 'before any request was answered');
  go();
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

// ---------- CP1.9: queue times add up to their rows ----------
const tagOf = async (page, n) => (await page.textContent('[data-item="' + n + '"] .tag')).split(' · ').pop();
const qtime = (page, q) => page.textContent('[data-queue="' + q + '"] .qtime');
const blessed = (fake, n, est) => fake.add({ number: n, title: 'CC' + n + ' Blessed', labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: EST(est), comments: [{ body: answer('input', 'bless', EST(est)) }] });
// ---------- Only yellow and red lines in the list (CP1.15) ----------
// The lines shown in the list, and the grey ones behind their count.
const shownLines = (page, scope) => page.$$eval(scope + ' .bottom-line .section-body > .lines > details.ln', (ds) => ds.map((d) => d.dataset.line + ':' + d.dataset.colour));
const greyLines = (page, scope) => page.$$eval(scope + ' .bottom-line details.grey-lines details.ln', (ds) => ds.map((d) => d.dataset.line + ':' + d.dataset.colour));

// ---------- What a poll reads, and what it saves (SPEC R5.i) ----------
test('R5.i: a changed card is the only card a poll reads; a card that closes or loses its label goes', async (b, fake) => {
  fake.add({ number: 90, title: 'An issue that is no card', labels: [] });
  for (let n = 1; n <= 60; n++) fake.add({ number: n, title: 'AA1.' + n + ' Card', body: EST(10) });
  const { page } = await open(b, fake, { poll: 100 });
  await ready(page);
  eq(fake.log.filter(isWholeList).length, 0, 'the first read has every open card once: no second list for the polls');
  const n0 = fake.log.length;
  const sent = [];
  fake.onList = (rec, list) => { if (fake.log.indexOf(rec) >= n0) sent.push(...list.map((i) => i.number)); };
  fake.change(7, (i) => { i.title = 'AA1.7 New title'; });
  await until(async () => (await page.textContent('[data-item="7"] .title')) === 'AA1.7 New title', 3000, 'the change shows');
  await until(async () => fake.log.slice(-2).every((r) => isListPoll(r) && r.status === 304), 3000, 'free again');
  eq(JSON.stringify([...new Set(sent)]), '[60,7]', 'only the changed card and the newest one before it came over the network');
  assert(sent.length <= 3, 'three records, not 60: ' + sent.length);
  fake.change(8, (i) => { i.labels = ['se:iter-2']; });
  fake.change(9, (i) => { i.state = 'closed'; });
  await until(async () => !(await page.$('[data-item="8"]')) && !(await page.$('[data-item="9"]')), 3000, 'both go');
  eq(await count(page, 'buffer'), 58, 'the others stay');
});

test('R5.i: the saved state has one record per card, and a change writes that card only', async (b, fake) => {
  for (let n = 1; n <= 5; n++) fake.add({ number: n, title: 'AA1.' + n + ' Card', body: EST(10) });
  const { page, ctx } = await open(b, fake, { poll: 100 });
  await ctx.addInitScript(() => { const put = IDBObjectStore.prototype.put; window.__puts = []; IDBObjectStore.prototype.put = function (v, k) { window.__puts.push(k); return put.call(this, v, k); }; });
  await ready(page);
  await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'saved');
  await page.reload();
  await ready(page);
  fake.change(3, (i) => { i.title = 'AA1.3 New'; });
  await until(async () => (await page.evaluate(() => window.__puts)).length > 0, 5000, 'saved again');
  await new Promise((r) => setTimeout(r, 400));
  eq(JSON.stringify([...new Set(await page.evaluate(() => window.__puts))].sort()), '["card acme/proj#3","snap"]', 'one card and the page\'s own record');
  eq((await savedState(page)).issues.find((i) => i.number === 3).title, 'AA1.3 New', 'saved');
});

test('R5.i: a saved state with every card in one record is taken over with no read', async (b, fake) => {
  seedCards(fake);
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'saved');
  const fresh = await queuesNow(page);
  await page.evaluate((s) => new Promise((ok) => {
    const r = indexedDB.open('se-flow-state', 1);
    r.onsuccess = () => { const t = r.result.transaction('state', 'readwrite'), st = t.objectStore('state'); st.clear(); st.put(Object.assign(s, { shape: 2, ccache: [], deps: [] }), 'snap'); t.oncomplete = () => { r.result.close(); ok(); }; };
  }), await savedState(page));
  const n0 = fake.log.length;
  await page.reload();
  await page.waitForSelector('body[data-conn="live"]', { timeout: 5000 });
  eq(JSON.stringify(await queuesNow(page)), JSON.stringify(fresh), 'the same queues');
  eq(unconditional(fake, n0).filter((r) => r.path.endsWith('/issues')).length, 0, 'no list read again');
});

// ---------- Groups (SPEC R5.e to R5.h) ----------
const CALM = WI_BODY.replace('| no | ! | OP1 is open. |', '| no | | OP1 is open. |');  // a design with no line to answer
const ASKS = WI_BODY.replace('| #2772 |', '| |');                                       // OP1 and D4 wait for the person
const gBody = (body, group) => body.replace('id: ER1.4\n', 'id: ER1.4\ngroup: ' + group + '\n');
const WAITS = ['se:package', 'se:iter-2', 'se:wait-input'], BUILT = ['se:package', 'se:iter-2', 'se:wait-output'];
function seedGroups(fake) {
  fake.add({ number: 1, title: 'TPL1.1 Alpha', labels: WAITS, body: gBody(CALM, 'TPL1') });
  fake.add({ number: 2, title: 'TPL1.2 Beta', labels: WAITS, body: gBody(CALM, 'TPL1') });
  fake.add({ number: 3, title: 'TPL1.3 Gamma', labels: WAITS, body: gBody(ASKS, 'TPL1') });
  fake.add({ number: 4, title: 'PG12.1 Delta', labels: BUILT, body: gBody(WI_BODY, 'PG12') });
  fake.add({ number: 5, title: 'PG12.2 Epsilon', labels: WAITS, body: gBody(CALM, 'PG12') });
  fake.add({ number: 8, title: 'ZZ1 First behind', body: EST(10), blockedBy: [2] });
  fake.add({ number: 9, title: 'ZZ2 Second behind', body: EST(10), blockedBy: [2] });
}
async function inGroups(b, fake, o = {}) {
  const r = await open(b, fake, Object.assign({ poll: 60000, view: 'groups' }, o));
  await ready(r.page);
  await r.page.waitForSelector('#g-cards .gc');
  return r;
}
const gc = (n) => '#g-cards .gc[data-card="' + n + '"]';
const gCards = (page) => page.$$eval('#g-cards .gc', (es) => es.map((e) => Number(e.dataset.card)));
const writes = (fake) => fake.log.filter((r) => r.method !== 'GET');

test('R5.e: Groups shows all waiting cards of one group on one screen; the group that unlocks most comes first', async (b, fake) => {
  seedGroups(fake);
  const { page, errors } = await inGroups(b, fake);
  eq(JSON.stringify(await page.$$eval('#g-pick option', (os) => os.map((x) => x.textContent))), '["Beta and 2 more (TPL1) · 3 cards · unlocks 2","Delta and 1 more (PG12) · 2 cards"]', 'the groups');
  eq(JSON.stringify(await gCards(page)), '[2,1,3]', 'the cards of the first group, the one that unlocks most on top');
  await until(async () => (await page.textContent(gc(2) + ' .gc-waits')).includes('ZZ1 First behind; ZZ2 Second behind'), 3000, 'what waits on it, by name');
  eq(fake.blockingReads, 1, 'only the card that others wait on was asked for them');
  await page.click('#g-next');
  eq(JSON.stringify((await gCards(page)).sort()), '[4,5]', 'the next group');
  await page.click('#g-next');
  eq(JSON.stringify(await gCards(page)), '[2,1,3]', 'and round again');
  eq(writes(fake).length, 0, 'looking writes nothing');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R5.f: a card shows its outcome, its plan or result, and its questions; one with none says so and names what to check first; the full text is one click away', async (b, fake) => {
  seedGroups(fake);
  const { page } = await inGroups(b, fake);
  const t1 = await page.textContent(gc(1));
  assert(t1.includes('finds its cause by searching the ID') && t1.includes('The plan: 14 errors get IDs'), 'outcome and plan: ' + t1);
  assert(t1.includes('No question for you. Check this first: Wrapped errors lose the ID') && t1.includes('(D3:'), 'what to check first, and where it stands');
  const t3 = await page.textContent(gc(3));
  assert(t3.includes('2 questions for you') && t3.includes('Old error texts in the help stay.') && t3.includes('Yes means: Leave the help as it is here'), 'the questions: ' + t3);
  await page.click(gc(1) + ' [data-act="full"]');
  await page.waitForSelector(gc(1) + ' .gc-full .ticket details.chapter', { timeout: 5000 });
  eq(JSON.stringify(await page.$$eval(gc(1) + ' .gc-full details.chapter', (cs) => cs.map((c) => c.dataset.chapter))), '["Bottom line","Overview","Design","Implementation","Field report"]', 'the whole card, in its place');
  // A line answered in the full text counts on the card.
  await page.click(gc(3) + ' [data-act="full"]');
  await page.click(gc(3) + ' .gc-full .ln[data-line="OP1"] > summary [data-act="bless"]');
  await until(async () => (await page.getAttribute(gc(3) + ' li[data-line="OP1"] [data-line-act="bless"]', 'aria-pressed')) === 'true', 3000, 'the same answer');
});

test('R5.f, R5.j: a card shows the options of each question and each choice the worker made; a bless waits for no choice', async (b, fake) => {
  const row = '### Choices\n\n| ID | Choice | Instead of | Why |\n|---|---|---|---|\n| CH1 | Keep the old name. | Rename it now. | No caller asks for it. |\n\n### Open points';
  fake.add({ number: 1, title: 'TPL1.1 Alpha', labels: WAITS, body: gBody(CALM, 'TPL1').replace('### Open points', row) });
  const { page, errors } = await inGroups(b, fake);
  const t = await page.textContent(gc(1));
  assert(t.includes('One choice the worker made') && t.includes('Keep the old name.') && t.includes('Instead of: Rename it now.'), 'the choice: ' + t);
  eq(await page.locator(gc(1) + ' li[data-line="CH1"] [data-line-act]').count(), 2, 'its answers');
  await page.click(gc(1) + ' [data-act="bless"]');
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed'), 5000, 'blessed with no answer to the choice');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R5.f: text under a point list that is no row shows on the card, and the card is not in the group\'s bless by itself', async (b, fake) => {
  const text = (x) => x.replace(/\| ID \| Point[^]*?\n\n/, '- OP1: Delete the user data, or keep it?\n\n');
  for (const n of [1, 2]) fake.add({ number: n, title: 'TPL1.' + n + ' C', labels: WAITS, body: gBody(n === 1 ? text(CALM) : CALM, 'TPL1') });
  const { page, errors } = await inGroups(b, fake);
  const t = await page.textContent(gc(1));
  assert(t.includes('Outside the table of Open points') && t.includes('Delete the user data, or keep it?') && !t.includes('No question for you') && !t.includes('names no open question'), 'the text: ' + t);
  eq(await page.isChecked(gc(1) + ' .gc-in input'), false, 'the person puts it in');
  assert((await page.textContent(gc(2))).includes('With an issue already: OP1 Old error texts in the help stay. (#2772)'), 'a question an issue took');
  await page.click('#tabs [data-tab="mvp"]');
  await until(async () => /Outside the table of Open points/.test(await page.textContent('#swipe')) || (await page.textContent('#sw-title')).includes('TPL1.2'), 3000, 'MVP');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R5.g: bless, bless with a note, send back, later and drop: one record per card, the same as the other views write', async (b, fake) => {
  seedGroups(fake);
  for (const n of [6, 7]) fake.add({ number: n, title: 'TPL1.' + n + ' More', labels: WAITS, body: gBody(CALM, 'TPL1') });
  const { page } = await inGroups(b, fake);
  const body = (n) => fake.issues.get(n).body;
  const has = (n, l) => fake.issues.get(n).labels.includes(l) && !fake.issues.get(n).labels.includes('se:wait-input');
  // Bless.
  await page.click(gc(1) + ' [data-act="bless"]');
  await until(() => has(1, 'se:input-blessed'), 5000, 'blessed');
  const j = marker(fake.issues.get(1).comments[0]);
  eq(j.act + ' ' + j.tab, 'bless input', 'the record');
  eq(j.body_sha256, sha256(body(1)), 'the hash of the text');
  eq(j.part_sha256, sha256(blessedPart(body(1), 'input')), 'the hash of the part');
  // Bless with a note.
  await page.fill(gc(2) + ' .answer-text', 'Name the tool too.');
  eq(await page.textContent(gc(2) + ' [data-act="bless"]'), 'Bless with note', 'the button says what it does');
  await page.click(gc(2) + ' [data-act="bless"]');
  await until(() => has(2, 'se:input-blessed'), 5000, 'blessed with the note');
  eq(marker(fake.issues.get(2).comments[0]).act, 'bless-with-changes', 'the act');
  assert(fake.issues.get(2).comments[0].body.includes('Name the tool too.'), 'the note');
  // Send back: a reason first.
  await page.click(gc(6) + ' [data-act="send-back"]');
  assert((await page.textContent(gc(6) + ' .msg')).includes('Say in one sentence'), 'asks for the reason');
  eq(fake.issues.get(6).comments.length, 0, 'nothing written');
  await page.fill(gc(6) + ' .answer-text', 'Why do we need this?');
  await page.click(gc(6) + ' [data-act="send-back"]');
  await until(() => has(6, 'se:sent-back'), 5000, 'sent back');
  assert(fake.issues.get(6).comments[0].body.includes('Why do we need this?'), 'the reason');
  // Later: the park label, no comment.
  await page.click(gc(3) + ' [data-act="later"]');
  await until(() => fake.issues.get(3).labels.includes('se:parked'), 5000, 'parked');
  eq(fake.issues.get(3).comments.length, 0, 'no record for a park');
  // Drop: a second tap, then the record and the backlog.
  await page.click(gc(7) + ' [data-act="drop"]');
  eq(await page.textContent(gc(7) + ' [data-act="drop"]'), 'Drop it: tap again', 'asks once');
  eq(writes(fake).filter((r) => r.path.includes('/issues/7/')).length, 0, 'nothing written yet');
  await page.click(gc(7) + ' [data-act="drop"]');
  await until(() => has(7, 'se:backlog'), 5000, 'in the backlog');
  eq(marker(fake.issues.get(7).comments[0]).act, 'drop', 'the record of the drop');
  await until(async () => (await page.textContent('#g-foot')).includes('is done.'), 3000, 'the group is done');
  assert((await page.textContent('#g-progress')).includes('5 answered today'), 'the progress: ' + await page.textContent('#g-progress'));
  await page.click('#g-foot [data-group-act="next"]');
  eq(JSON.stringify((await gCards(page)).sort()), '[4,5]', 'the next group');
  eq(await page.$(gc(4) + ' [data-act="drop"]'), null, 'a result has no drop');
});

test('R5.g: a bless waits for a yes to each question; a no sends the card back', async (b, fake) => {
  seedGroups(fake);
  const { page } = await inGroups(b, fake);
  await page.click(gc(3) + ' [data-act="bless"]', { force: true });
  assert((await page.textContent(gc(3) + ' .msg')).includes('OP1'), 'names the question: ' + await page.textContent(gc(3) + ' .msg'));
  eq(writes(fake).length, 0, 'nothing written');
  for (const id of ['OP1', 'D4']) await page.click(gc(3) + ' li[data-line="' + id + '"] [data-line-act="bless"]');
  await page.click(gc(3) + ' [data-act="bless"]');
  await until(() => fake.issues.get(3).labels.includes('se:input-blessed'), 5000, 'blessed');
  const l = marker(fake.issues.get(3).comments[0]).lines;
  eq(l.OP1 + ' ' + l.D4, 'bless bless', 'each line is in the record');
  await page.selectOption('#g-pick', { index: 1 });
  await page.click(gc(4) + ' li[data-line="OP3"] [data-line-act="send-back"]');
  eq(await page.getAttribute(gc(4) + ' [data-act="bless"]', 'aria-disabled'), 'true', 'a no keeps the bless back');
  await page.click(gc(4) + ' [data-act="send-back"]');
  await until(() => fake.issues.get(4).labels.includes('se:sent-back'), 5000, 'sent back');
  eq(JSON.stringify(marker(fake.issues.get(4).comments[0]).lines), '{"OP3":"send-back"}', 'the line sent back is the reason');
});

test('R5.g: one act blesses the group: the cards the button names, one record each; a card taken out and one with a question stay', async (b, fake) => {
  seedGroups(fake);
  for (const n of [6, 7]) fake.add({ number: n, title: 'TPL1.' + n + ' More', labels: WAITS, body: gBody(CALM, 'TPL1').replace('14 errors', n + ' errors') });
  const { page } = await inGroups(b, fake);
  eq(await page.isDisabled(gc(3) + ' .gc-in input'), true, 'a card with a question is not in the act');
  await page.uncheck(gc(6) + ' .gc-in input');
  await page.fill(gc(7) + ' .answer-text', 'Shorter names.');
  eq(await page.textContent('#g-foot [data-group-act="bless"]'), 'Bless these 3: TPL1.2, TPL1.1, TPL1.7', 'the button names the cards');
  const why = await page.textContent('#g-foot .meta');
  assert(why.includes('TPL1.3 waits for your answer') && why.includes('you took out TPL1.6'), 'and those it leaves: ' + why);
  await page.click('#g-foot [data-group-act="bless"]');
  await until(() => [1, 2, 7].every((n) => fake.issues.get(n).labels.includes('se:input-blessed') && !fake.issues.get(n).labels.includes('se:wait-input')), 8000, 'three blessed');
  for (const n of [1, 2, 7]) {
    eq(fake.issues.get(n).comments.length, 1, 'one record on #' + n);
    eq(marker(fake.issues.get(n).comments[0]).body_sha256, sha256(fake.issues.get(n).body), 'its own hash on #' + n);
  }
  eq(marker(fake.issues.get(7).comments[0]).act, 'bless-with-changes', 'a note goes with its card');
  for (const n of [3, 6]) { eq(fake.issues.get(n).comments.length, 0, 'nothing on #' + n); assert(fake.issues.get(n).labels.includes('se:wait-input'), '#' + n + ' still waits'); }
  // One after the other: the writes of a card end before the next card's begin.
  const order = writes(fake).map((r) => r.path.split('/')[5]);
  eq(new Set(order).size, order.filter((n, k) => n !== order[k - 1]).length, 'no burst: ' + order.join(' '));
});

test('R5.g: a card that changed after it was read gets nothing written; its new text shows, out of the group', async (b, fake) => {
  seedGroups(fake);
  const { page } = await inGroups(b, fake);
  await page.fill(gc(1) + ' .answer-text', 'Keep my words.');
  fake.change(1, (i) => { i.body = i.body.replace('14 errors get', '15 errors get'); });
  await page.click('#g-foot [data-group-act="bless"]');
  await until(async () => (await page.textContent(gc(1) + ' .msg')).includes('This card changed somewhere else, your answer was not sent.'), 5000, 'it says so');
  eq(fake.issues.get(1).comments.length, 0, 'no record');
  assert((await page.textContent(gc(1))).includes('15 errors get'), 'the new text');
  eq(await page.inputValue(gc(1) + ' .answer-text'), 'Keep my words.', 'the note stays');
  eq(await page.isChecked(gc(1) + ' .gc-in input'), false, 'out of the group until the person puts it back');
  await until(() => fake.issues.get(2).labels.includes('se:input-blessed'), 5000, 'the other card is blessed');
  // Moved on by someone else: the same.
  fake.change(1, (i) => { i.labels = ['se:package', 'se:iter-2', 'se:design']; });
  await page.click(gc(1) + ' [data-act="bless"]');
  await until(async () => (await page.textContent(gc(1) + ' .gc-over').catch(() => '')).startsWith('Moved on before your answer'), 3000, 'it says so in one line');
  eq(fake.issues.get(1).comments.length, 0, 'no record');
});

// The question of a card with another text under its ID; a card's lines on the screen, with the answer pressed.
const otherOP1 = (x) => x.replace(/\| OP1 \| .*/, '| OP1 | Delete the user data on upgrade. | Old data blocks it. | decision | Delete it or keep it. | Delete it. | |');
const pressed = (page, n) => page.$$eval(gc(n) + ' .gc-asks li', (ls) => ls.map((l) => l.dataset.line + ' ' + [...l.querySelectorAll('[aria-pressed="true"]')].map((x) => x.textContent)).join(', '));

test('R5.g: a yes is for the text it was given to: a question that changed on or off the screen has no answer, in any view', async (b, fake) => {
  seedGroups(fake);
  const { page } = await inGroups(b, fake, { poll: 200 });
  const yes = async (n) => { for (const id of ['OP1', 'D4']) await page.click(gc(n) + ' li[data-line="' + id + '"] [data-line-act="bless"]'); };
  const change = async (text) => { fake.change(3, (i) => { i.body = text(i.body); }); const at = await polls(page); await until(async () => (await polls(page)) > at + 1, 5000, 'a poll'); };
  await yes(3);
  // The person looks at another group while the card changes.
  await page.click('#g-next');
  await change(otherOP1);
  await page.click('#g-prev');
  await page.waitForSelector(gc(3));
  eq(await pressed(page, 3), 'OP1 , D4 Fine', 'the new question has no answer; the row that stayed has its own');
  eq(await page.getAttribute(gc(3) + ' [data-act="bless"]', 'aria-disabled'), 'true', 'the bless waits');
  assert(await page.$(gc(3) + ' .gc-changed'), 'it says that the text changed');
  await page.click(gc(3) + ' li[data-line="OP1"] [data-line-act="bless"]');
  eq(await page.isChecked(gc(3) + ' .gc-in input'), false, 'out of the group until the person puts it back');
  // The same while the card is on the screen, and in Queues.
  await change((x) => x.replace('Delete the user data on upgrade.', 'Delete the backups on upgrade.'));
  await until(async () => (await page.textContent(gc(3))).includes('Delete the backups'), 5000, 'the new text');
  eq(await pressed(page, 3), 'OP1 , D4 Fine', 'on the screen');
  await page.click('#tabs [data-tab="queues"]');
  await openItem(page, 3);
  eq(JSON.stringify(await page.$$eval('[data-item="3"] .ln [aria-pressed="true"]', (xs) => xs.map((x) => x.closest('.ln').dataset.line))), '["D4"]', 'in Queues');
  eq(writes(fake).length, 0, 'nothing is written');
});

test('R5.g: a card with no question that changed off the screen says so and is out of the group', async (b, fake) => {
  seedGroups(fake);
  const { page } = await inGroups(b, fake, { poll: 200 });
  await page.click('#g-next');
  fake.change(1, (i) => { i.body = i.body.replace('14 errors get', '15 errors get'); });
  const at = await polls(page);
  await until(async () => (await polls(page)) > at + 1, 5000, 'a poll');
  await page.click('#g-prev');
  assert(await page.$(gc(1) + ' .gc-changed'), 'it says so');
  eq(await page.isChecked(gc(1) + ' .gc-in input'), false, 'out of the group');
  eq(await page.isChecked(gc(2) + ' .gc-in input'), true, 'the other one is in');
});

test('R5.g, R5.h: a card that waits again after its answer comes back to the screen', async (b, fake) => {
  for (const n of [1, 2]) fake.add({ number: n, title: 'TPL1.' + n + ' C', labels: WAITS, body: gBody(CALM, 'TPL1') });
  const { page } = await inGroups(b, fake, { poll: 200 });
  await page.fill(gc(1) + ' .answer-text', 'Do it otherwise.');
  await page.click(gc(1) + ' [data-act="send-back"]');
  await page.click(gc(2) + ' [data-act="later"]');
  await until(() => fake.issues.get(1).labels.includes('se:sent-back') && fake.issues.get(2).labels.includes('se:parked'), 5000, 'both answered');
  await until(async () => (await page.textContent('#g-foot')).includes('Nothing else waits for you.'), 5000, 'done');
  fake.change(1, (i) => { i.labels = WAITS.slice(); i.body = i.body.replace('14 errors get', '20 errors get'); });
  fake.change(2, (i) => { i.labels = WAITS.slice(); });
  await until(async () => (await page.textContent('#g-progress')).startsWith('2 wait'), 5000, 'both wait again: ' + await page.textContent('#g-progress'));
  assert(await page.isVisible(gc(1) + ' [data-act="bless"]') && (await page.textContent(gc(1))).includes('20 errors get'), 'the new text, to answer');
  assert(await page.isVisible(gc(2) + ' [data-act="bless"]'), 'the unparked one');
});

test('R5.g: Later keeps the note and the answers: it writes neither', async (b, fake) => {
  seedGroups(fake);
  const { page } = await inGroups(b, fake, { poll: 200 });
  const unpark = async () => { await until(() => fake.issues.get(3).labels.includes('se:parked'), 5000, 'parked'); await page.waitForTimeout(500); fake.change(3, (i) => { i.labels = i.labels.filter((l) => l !== 'se:parked'); }); };
  await page.click(gc(3) + ' li[data-line="OP1"] [data-line-act="bless"]');
  await page.fill(gc(3) + ' .answer-text', 'A long thought.');
  await page.click(gc(3) + ' [data-act="later"]');
  await page.click('#g-next');
  await unpark();
  await page.waitForTimeout(500);
  await page.click('#g-prev');
  await page.waitForSelector(gc(3));
  eq(await page.inputValue(gc(3) + ' .answer-text'), 'A long thought.', 'the note');
  eq(await pressed(page, 3), 'OP1 Yes, D4 ', 'the answer');
});

test('R5.g: Park in MVP keeps the typed comment for the card, and gives it to no other', async (b, fake) => {
  for (const n of [1, 2]) fake.add({ number: n, title: 'TPL1.' + n + ' C', labels: WAITS, body: gBody(CALM, 'TPL1') });
  const { page } = await open(b, fake, { poll: 60000, view: 'mvp' });
  await ready(page);
  const top = async () => Number(await page.getAttribute('#sw-card', 'data-card'));
  const one = await top();
  await page.click('#sw-acts [data-act="comment"]');
  await page.fill('#sw-text', 'A long thought.');
  await page.click('#sw-acts [data-act="park"]');
  await until(async () => (await top()) !== one, 5000, 'the next card');
  eq(await page.inputValue('#sw-text'), '', 'the next card has no text');
  await page.click('#sw-acts [data-act="park"]');
  await until(async () => (await top()) === one, 5000, 'the parked card again');
  eq(await page.inputValue('#sw-text'), 'A long thought.', 'the text');
  eq(await page.isVisible('#sw-reason'), true, 'in sight');
});

test('R5.g: a write that fails puts the card back with the reason and the note', async (b, fake) => {
  seedGroups(fake);
  const { page } = await inGroups(b, fake);
  await page.fill(gc(1) + ' .answer-text', 'My note.');
  fake.failWrite = { status: 500, body: { message: 'boom' } };
  await page.click(gc(1) + ' [data-act="bless"]');
  await until(async () => (await page.textContent(gc(1) + ' .msg')).includes('Not written: boom'), 5000, 'the reason');
  eq(await page.inputValue(gc(1) + ' .answer-text'), 'My note.', 'the note stays');
  await page.click(gc(1) + ' [data-act="bless"]');
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed'), 5000, 'the second try');
});

test('R5.g: in a group\'s bless, a card whose labels GitHub refuses holds back no other card, and the page goes on reading', async (b, fake) => {
  for (const n of [1, 2, 3]) fake.add({ number: n, title: 'TPL1.' + n + ' C', labels: WAITS, body: gBody(CALM, 'TPL1') });
  const { page } = await inGroups(b, fake, { poll: 200 });
  let refuse = true;
  fake.failFn = (r) => (refuse && r.method === 'POST' && /issues\/2\/labels$/.test(r.path) ? { status: 403, body: { message: 'Issue is locked' } } : null);
  await page.click('#g-foot [data-group-act="bless"]');
  await until(() => [1, 3].every((n) => fake.issues.get(n).labels.includes('se:input-blessed')), 5000, 'the others are blessed');
  await until(async () => /TPL1\.2.*the label change failed/.test(await page.textContent('#banner')), 5000, 'the one says so');
  fake.add({ number: 9, title: 'TPL9.1 New', labels: WAITS, body: gBody(CALM, 'TPL9') });
  await until(async () => (await page.$$eval('#g-pick option', (o) => o.map((x) => x.textContent))).some((x) => x.includes('TPL9')), 5000, 'a new card shows');
  eq(fake.issues.get(2).comments.length, 1, 'one record, however often the page tries');
  refuse = false;
  await until(() => !fake.issues.get(2).labels.includes('se:wait-input'), 5000, 'it follows');
});

test('R5.h: the keyboard answers a whole group, and typing a note answers nothing', async (b, fake) => {
  seedGroups(fake);
  const { page } = await inGroups(b, fake);
  const key = (k) => page.keyboard.press(k);
  const on = () => page.evaluate(() => { const c = document.activeElement.closest('.gc'); return c && Number(c.dataset.card); });
  await key('j');
  eq(await on(), 2, 'the first card');
  await key('j'); await key('k');
  eq(await on(), 2, 'down and up');
  await key('n');
  await page.keyboard.type('blow');
  eq(writes(fake).length, 0, 'letters in a note are letters');
  await page.fill(gc(2) + ' .answer-text', '');
  await key('Escape');
  await key('b');
  await until(() => fake.issues.get(2).labels.includes('se:input-blessed'), 5000, 'b blesses');
  eq(await on(), 1, 'the next card has the focus');
  await key('x');
  eq(await page.isChecked(gc(1) + ' .gc-in input'), false, 'x takes it out');
  await key('x');
  await key('j'); await key('y'); await key('y');
  eq(await page.textContent('#g-foot [data-group-act="bless"]'), 'Bless these 2: TPL1.1, TPL1.3', 'y answers the questions');
  await key('B');
  await until(() => [1, 3].every((n) => fake.issues.get(n).labels.includes('se:input-blessed')), 8000, 'Shift+B blesses the group');
  await key(']');
  eq(JSON.stringify((await gCards(page)).sort()), '[4,5]', '] goes on');
});

test('R5.h: Groups on a phone: no sideways scroll, big buttons, dictation in the note', async (b, fake) => {
  seedGroups(fake);
  const { page, ctx, errors } = await inGroups(b, fake, { viewport: PHONE, touch: true });
  await ctx.addInitScript(fakeSpeech);
  await page.reload();
  await ready(page);
  await phoneCheck(page, 'groups');
  await page.click(gc(1) + ' [data-act="full"]');
  await page.waitForSelector(gc(1) + ' .gc-full .ticket');
  await phoneCheck(page, 'groups with a full text');
  const small = await page.$$eval('#g-bar button, .gc > .buttons button, .gc-asks .buttons button, #g-foot button', (bs) => bs.filter((x) => x.getBoundingClientRect().height < 40).map((x) => x.textContent));
  eq(JSON.stringify(small), '[]', 'every button is 40 px high');
  const note = gc(1) + ' .answer-text';
  await page.focus(note);
  await dictateInto(page, note, 'keep the old chart');
  eq(await page.inputValue(note), 'keep the old chart', 'the words land in the note');
  eq(await page.textContent(gc(1) + ' [data-act="bless"]'), 'Bless with note', 'and count as the note');
  eq(writes(fake).length, 0, 'dictation sends nothing');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R5.h: a reply to the person\'s note shows on the card; only the group on screen is read', async (b, fake) => {
  seedGroups(fake);
  const sent = { body: answer('input', 'send-back', 'x') };
  for (const n of [1, 5]) fake.issues.get(n).comments.push(fake.mkComment(sent), fake.mkComment({ body: 'We need it for the release.', user: { login: 'worker-a', type: 'User' } }));
  const { page } = await inGroups(b, fake);
  await until(async () => (await page.textContent(gc(1) + ' .replies').catch(() => '')).includes('We need it for the release.'), 3000, 'the reply');
  const asked = [...new Set(fake.log.filter((r) => /\/comments$/.test(r.path)).map((r) => r.path.split('/')[5]))];
  eq(JSON.stringify(asked), '["1"]', 'the comments of the group on screen, where there are any');
});

// ---------- A holiday with the cockpit on a phone (SPEC R5.k and on) ----------
const FOOT = '\n\n\n---\n_Generated by [Claude Code](https://claude.ai/code)_';
const byTool = (body) => ({ body: body + FOOT, user: { login: 'pat-person', type: 'User' } });
const sentBack = (why) => ({ body: answer('input', 'send-back', 'x') + '\n\n' + why });

test('R5.k: only an answer to the person is a reply; the lines of the tool are none, and the outcome stands before it', async (b, fake) => {
  seedGroups(fake);
  const put = (n, ...cs) => fake.issues.get(n).comments.push(...cs.map((c) => fake.mkComment(c)));
  put(1, sentBack('Why do we need this?'), byTool('Claimed by agent (design).\n\n<!-- flow:claim {"owner":"session:x"} -->'), byTool('Reply to your note: the release check reads it.'), byTool('Handed in (wait-input).'));
  put(2, sentBack('Smaller, please.'), byTool('Heartbeat of the cloud runner: https://example.com/1'), byTool('Handed in (wait-input).'));
  put(3, sentBack('Which file?'), byTool('Handed in (wait-input).\n\nThis hand-in changes the text the person blessed: the edits of the card show how.'));
  const { page } = await inGroups(b, fake);
  await until(() => page.$(gc(1) + ' .reply'), 3000, 'the reply');
  eq(JSON.stringify(await page.$$eval(gc(1) + ' .reply-body', (es) => es.map((e) => e.textContent.trim()))), '["Reply to your note: the release check reads it."]', 'the one real answer, with no footer');
  eq(await page.$(gc(2) + ' .reply'), null, 'lines of the tool are no reply');
  eq(await page.textContent(gc(3) + ' .reply-body').then((t) => t.trim()), 'This hand-in changes the text the person blessed: the edits of the card show how.', 'what a hand-in says to the person stays');
  assert((await page.textContent(gc(2) + ' .gc-again')).includes('You sent it back: “Smaller, please.”'), 'the person\'s own words: ' + await page.textContent(gc(2)));
  const order = await page.$eval(gc(1), (e) => { const y = (s) => e.querySelector(s).getBoundingClientRect().top; return y('.gc-out') < y('.gc-see') && y('.gc-see') < y('.gc-again') && y('.gc-again') < y('.reply'); });
  assert(order, 'the outcome and the plan first, then the person\'s words, then the reply');
  eq(await page.$(gc(5) + ' .gc-again'), null, 'nothing on a card the person sees the first time');
  await page.click('#tabs [data-tab="queues"]');
  await until(async () => (await page.textContent('[data-item="1"] .tag')).includes('reply'), 3000, 'the mark in the queue');
  assert(!(await page.textContent('[data-item="2"] .tag')).includes('reply'), 'no mark for lines of the tool');
});

test('R5.k: a group shows a plain title before its code', async (b, fake) => {
  seedGroups(fake);
  fake.add({ number: 20, title: 'TPL1 Every template written', body: EST(10) });
  const { page } = await inGroups(b, fake);
  eq(JSON.stringify(await page.$$eval('#g-pick option', (os) => os.map((x) => x.textContent))), '["Every template written (TPL1) · 3 cards · unlocks 2","Delta and 1 more (PG12) · 2 cards"]', 'the card of the group names it, else its first card');
  eq(await page.textContent('#g-title'), 'Every template written', 'the title in full over the cards');
});

test('R5.k: a token that GitHub refuses asks for a new one, in one short dialog, and the page goes on where it was', async (b, fake) => {
  seedGroups(fake);
  const { page } = await inGroups(b, fake, { viewport: PHONE, touch: true, poll: 200 });
  await page.fill(gc(1) + ' .answer-text', 'Keep my words.');
  fake.tokens = Object.assign(fake.tokens, { 'tok-new': 'pat-person' });
  delete fake.tokens[TOKEN];
  await page.waitForSelector('#renew[open]', { timeout: 5000 });
  const t = await page.textContent('#renew');
  assert(t.includes('refused') && t.includes('Issues') && t.length < 700, 'says why and what to do, short: ' + t);
  eq(await page.$('#help[open]'), null, 'no wall of help');
  assert(await page.$eval('#r-save', (e) => e.getBoundingClientRect().bottom <= window.innerHeight), 'everything on the first screen');
  assert((await page.getAttribute('#renew a[href*="personal-access-tokens"]', 'href')).startsWith('https://github.com/settings/'), 'the link to GitHub');
  await page.fill('#r-token', 'tok-new');
  await page.click('#r-save');
  await until(async () => (await page.getAttribute('body', 'data-conn')) === 'live', 5000, 'live again');
  eq(await page.inputValue(gc(1) + ' .answer-text'), 'Keep my words.', 'the note is still there');
  eq(await page.evaluate(() => localStorage.getItem('se-flow.tokens')), '["tok-new"]', 'the refused token is gone');
});

const stored = (page, k) => page.evaluate((x) => JSON.parse(localStorage.getItem(x) || '[]'), k);

test('R5.l: a wrong tap is undone in the first seconds with no trace; after that the answer stands', async (b, fake) => {
  seedGroups(fake);
  const { page } = await inGroups(b, fake, { hold: 1500, poll: 200 });
  await page.fill(gc(1) + ' .answer-text', 'My note.');
  await page.click(gc(1) + ' [data-act="bless"]');
  await page.click(gc(1) + ' [data-act="undo"]');
  eq(await page.inputValue(gc(1) + ' .answer-text'), 'My note.', 'the card is back with its note');
  await page.waitForTimeout(1800);
  eq(writes(fake).length, 0, 'nothing was written');
  assert((await page.textContent('#g-progress')).includes('0 answered today'), 'and nothing counted');
  await page.click(gc(1) + ' [data-act="bless"]');
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed') && !fake.issues.get(1).labels.includes('se:wait-input'), 5000, 'blessed');
  await until(async () => !(await page.isVisible(gc(1) + ' [data-act="undo"]')), 3000, 'no undo any more');
  eq(await page.$('#tabs [data-tab="decided"]'), null, 'no list of what is answered');
});

test('R5.l: one undo takes back the bless of a whole group', async (b, fake) => {
  seedGroups(fake);
  const { page } = await inGroups(b, fake, { hold: 2000 });
  await page.selectOption('#g-pick', { index: 1 });
  await page.click(gc(4) + ' [data-act="later"]');
  await page.click('#g-foot [data-group-act="bless"]');
  await page.click('#g-foot [data-group-act="undo"]');
  await page.waitForTimeout(2300);
  eq(writes(fake).length, 0, 'nothing was written');
  eq(await page.isVisible(gc(5) + ' [data-act="bless"]') && await page.isVisible(gc(4) + ' [data-act="bless"]'), true, 'both cards are back');
});

test('R5.l: with no network the answers wait on the phone, also over a restart, and go out once when it is back', async (b, fake) => {
  seedGroups(fake);
  const site = await hosted();                         // see T31c; its service worker opens the page with no network
  const { page, ctx, errors } = await inGroups(b, fake, { viewport: PHONE, touch: true, poll: 300, site });
  await until(() => kept(page), 5000, 'the page is kept');
  await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'saved');
  await ctx.setOffline(true);
  await page.click(gc(1) + ' [data-act="bless"]');
  await page.fill(gc(3) + ' .answer-text', 'Why do we need this?');
  await page.click(gc(3) + ' [data-act="send-back"]');
  await page.fill(gc(2) + ' .answer-text', 'Half a thought');
  await until(async () => (await page.textContent('#banner')).includes('Your 2 answers wait on this device'), 5000, 'says that they wait: ' + await page.textContent('#banner'));
  assert((await page.textContent(gc(1) + ' .gc-over')).includes('not sent yet'), 'and so does the card');
  eq((await stored(page, 'se-flow.outbox')).length, 2, 'kept');
  // The phone drops the page, and the owner opens it again with no network.
  await page.reload();
  await ready(page);
  await page.waitForSelector(gc(2));
  eq(JSON.stringify(await gCards(page)), '[2]', 'the answered cards do not wait again');
  eq(await page.inputValue(gc(2) + ' .answer-text'), 'Half a thought', 'what was typed is still there');
  eq(writes(fake).length, 0, 'nothing went out');
  await ctx.setOffline(false);
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed') && fake.issues.get(3).labels.includes('se:sent-back') && !fake.issues.get(3).labels.includes('se:wait-input'), 8000, 'both go out');
  await page.waitForTimeout(500);
  eq(fake.issues.get(1).comments.length + ' ' + fake.issues.get(3).comments.length, '1 1', 'once each');
  eq((await stored(page, 'se-flow.outbox')).length, 0, 'nothing waits any more');
  eq((await page.textContent('#banner')).trim(), '', 'the notice goes');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R5.l: the network goes after the record and before the label: the label follows', async (b, fake) => {
  seedGroups(fake);
  const site = await hosted({ noWorker: true });      // see T31c: storage over a reload
  const { page, ctx } = await inGroups(b, fake, { site });
  fake.failFn = (r) => { if (r.method === 'POST' && r.path.endsWith('/issues/1/comments')) { ctx.setOffline(true); } return null; };
  await page.click(gc(1) + ' [data-act="bless"]');
  await until(() => fake.issues.get(1).comments.length === 1, 5000, 'the record');
  fake.failFn = null;
  await page.waitForTimeout(300);
  await page.reload().catch(() => {});
  await ctx.setOffline(false);
  await page.reload();
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed') && !fake.issues.get(1).labels.includes('se:wait-input'), 8000, 'the labels follow');
  // The reply to the record got lost, so it may stand there twice, with the same words: the newest one counts.
  const said = fake.issues.get(1).comments.map((c) => c.body);
  assert(said.length <= 2 && said.every((x) => x === said[0]), 'the same record: ' + JSON.stringify(said));
});

test('R5.l: GitHub took the whole answer, its last word got lost, and a worker has the card since: the page writes nothing more', async (b, fake) => {
  seedGroups(fake);
  const site = await hosted({ noWorker: true });      // see T31c: storage over a reload
  const { page, ctx } = await inGroups(b, fake, { site });
  // The last request reaches GitHub, and its answer does not reach the page.
  await ctx.route('**/issues/1/labels/**', async (r) => { await r.fetch(); await r.abort(); });
  await page.click(gc(1) + ' [data-act="bless"]');
  await until(() => !fake.issues.get(1).labels.includes('se:wait-input'), 5000, 'GitHub has it all');
  await page.waitForTimeout(300);
  eq((await stored(page, 'se-flow.outbox')).length, 1, 'the page does not know');
  fake.change(1, (i) => { i.labels = ['se:package', 'se:iter-2', 'se:build']; });
  await ctx.unroute('**/issues/1/labels/**');
  await page.reload();
  await until(async () => !(await stored(page, 'se-flow.outbox')).length, 8000, 'settled');
  await page.waitForTimeout(300);
  eq(fake.issues.get(1).labels.join(), 'se:package,se:iter-2,se:build', 'the worker keeps the card');
  eq(fake.issues.get(1).comments.length, 1, 'one record');
});

test('R5.k: the tabs fit a narrow phone, whatever its font', async (b, fake) => {
  seedGroups(fake);
  const { page } = await inGroups(b, fake, { viewport: { width: 320, height: 640 }, touch: true });
  await phoneCheck(page, '320 px');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addStyleTag({ content: '#tabs { letter-spacing: 1px; }' });
  await phoneCheck(page, 'a wider font');
  eq(await page.$$eval('#tabs button', (bs) => bs.filter((x) => x.getBoundingClientRect().right > window.innerWidth).length), 0, 'each tab in sight');
});

test('R5.l: a card that changed somewhere else gets nothing written: the answer is thrown away, its words show, and Reload', async (b, fake) => {
  seedGroups(fake);
  const site = await hosted({ noWorker: true });      // see T31c: storage over a reload
  const { page, ctx } = await inGroups(b, fake, { site });
  // Another tab, or a worker, was first: once with the state, once with the text.
  await ctx.setOffline(true);
  await page.fill(gc(3) + ' .answer-text', 'Why do we need this?');
  await page.click(gc(3) + ' [data-act="send-back"]');
  await page.click(gc(1) + ' [data-act="bless"]');
  await page.waitForTimeout(300);
  fake.change(3, (i) => { i.labels = ['se:package', 'se:iter-2', 'se:build']; });
  fake.change(1, (i) => { i.body = i.body.replace('14 errors get', '15 errors get'); });
  await ctx.setOffline(false);
  await until(async () => (await page.$$('#lost li')).length === 2, 8000, 'both are named');
  const t = await page.textContent('#lost');
  assert(t.includes('This card changed somewhere else, your answer was not sent. Reload.') && t.includes('Send back\nWhy do we need this?'), 'the reason and the words: ' + t);
  eq(writes(fake).length, 0, 'nothing written');
  eq((await stored(page, 'se-flow.outbox')).length, 0, 'thrown away');
  eq(fake.issues.get(3).labels.join(), 'se:package,se:iter-2,se:build', 'the worker keeps the card');
  await page.click('#lost > button');
  await ready(page);
  await page.waitForSelector(gc(1));
  eq(await page.isVisible('#lost'), false, 'gone after the reload');
});

test('R5.l: an answer that another tab has sent is not sent again, and a card that waits again shows in both tabs', async (b, fake) => {
  seedGroups(fake);
  const site = await hosted({ noWorker: true });
  const { page, ctx } = await inGroups(b, fake, { poll: 200, site });
  await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'saved');
  await ctx.setOffline(true);
  await page.click(gc(1) + ' [data-act="bless"]');
  await page.waitForTimeout(300);
  const two = await ctx.newPage();
  await ctx.setOffline(false);
  await until(() => !fake.issues.get(1).labels.includes('se:wait-input'), 10000, 'it is out');
  await two.goto(page.url());
  await ready(two);
  await page.waitForTimeout(500);
  eq(fake.issues.get(1).comments.length, 1, 'one record');
  fake.change(1, (i) => { i.labels = WAITS.slice(); });
  for (const p of [page, two]) await until(async () => (await p.$$eval('#g-pick option', (o) => o.map((x) => x.textContent))).some((x) => x.includes('(TPL1) · 3 cards')) && !(await p.$('.gc:not([data-done=""])')), 5000, 'it waits again in each tab');
});

test('R5.l: a token that runs out in the middle loses no answer', async (b, fake) => {
  seedGroups(fake);
  const { page } = await inGroups(b, fake, { poll: 60000 });
  const old = fake.tokens[TOKEN];
  delete fake.tokens[TOKEN];
  await page.click(gc(1) + ' [data-act="bless"]');
  await page.waitForSelector('#renew[open]', { timeout: 5000 });
  fake.tokens['tok-new'] = old;
  await page.fill('#r-token', 'tok-new');
  await page.click('#r-save');
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed'), 5000, 'it goes out with the new token');
  eq(fake.issues.get(1).comments.length, 1, 'once');
});

test('R5.l: Bless on the tab Now with no network waits on the device too', async (b, fake) => {
  fake.add({ number: 1, title: 'TPL1.1 Alpha', labels: WAITS, body: gBody(CALM, 'TPL1') });
  const { page, ctx } = await inSwipe(b, fake, { poll: 300 });
  await ctx.setOffline(true);
  await page.click('#sw-acts [data-act="bless"]');
  await until(async () => (await page.textContent('#banner')).includes('Your answer waits on this device'), 5000, 'it waits');
  await ctx.setOffline(false);
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed'), 8000, 'it goes out');
  eq(fake.issues.get(1).comments.length, 1, 'once');
});

test('R5.l: Now has an undo too, and shows the brief and the replies before the card', async (b, fake) => {
  for (const n of [1, 2]) fake.add({ number: n, title: 'TPL1.' + n + ' Card', labels: WAITS, body: gBody(CALM, 'TPL1'), comments: n === 1 ? [sentBack('Why?'), byTool('Because of the release.')] : [] });
  const { page } = await inSwipe(b, fake, { hold: 1500 });
  const t = await page.textContent('#sw-body');
  assert(t.indexOf('The plan: 14 errors') >= 0 && t.indexOf('The plan: 14 errors') < t.indexOf('Bottom line'), 'the plan first');
  await until(async () => /You sent it back: “Why\?”[\s\S]*Because of the release/.test(await page.textContent('#sw-body')), 3000, 'what came back');
  await page.click('#sw-acts [data-act="bless"]');
  await until(async () => (await swCard(page)) === 2, 3000, 'the next card');
  assert((await page.textContent('#sw-last')).includes('Blessed: TPL1.1 Card'), 'says what happened');
  await page.click('#sw-last button');
  await until(async () => (await swCard(page)) === 1, 3000, 'the card is back');
  await page.waitForTimeout(1700);
  eq(writes(fake).length, 0, 'nothing was written');
});

// ---------- The front (SPEC R5.m) ----------
test('R5.m: the page opens on the front: the cards with no open blocker, those that open most first; what is behind says for what it waits', async (b, fake) => {
  const add = (n, title, blockedBy, labels = WAITS) => fake.add({ number: n, title, labels, body: gBody(CALM, 'TPL1').replace('blocked_by: ["#2773"]', 'blocked_by: ["#1"]'), blockedBy });
  add(1, 'TPL1.1 Opens nothing'); add(2, 'TPL1.2 Opens two'); add(3, 'TPL1.3 Behind', [2]); add(4, 'TPL1.4 Opens one');
  add(5, 'TPL1.5 Behind too', [2, 4], ['se:package', 'se:iter-2']);
  const { page } = await inSwipe(b, fake, { poll: 200, list: 5000 });
  eq(await swDeck(page), '2,4,1,3', 'the front by what it opens, whatever the text of a card says; then what is behind');
  eq(await page.textContent('#sw-front'), 'Front: 3 cards, of these 2 open others. Later: 1.', 'the line at the top');
  assert((await page.textContent('#sw-prog')).startsWith('1 of 3'), 'the count is of the front');
  for (const n of [4, 1, 3]) { await page.click('#sw-acts [data-act="bless"]'); await until(async () => (await swCard(page)) === n, 3000, 'the next one comes up: ' + n); }
  await until(async () => (await page.textContent('#sw-later')).includes('Later: it waits for TPL1.2 Opens two (input blessed)'), 3000, 'what it waits for: ' + await page.textContent('#sw-later'));
  eq(await page.textContent('#sw-front'), 'Front: no card. Later: 1.', 'the front is empty');
  // The blocker is done: GitHub changes no text of the card behind it, and yet it comes to the front.
  fake.change(2, (i) => { i.state = 'closed'; });
  await until(async () => (await page.textContent('#sw-front')).startsWith('Front: 1 card'), 14000, 'the next layer: ' + await page.textContent('#sw-front'));
});

test('R5.m: Groups marks a card behind the front, puts it last and leaves it out of the group\'s bless', async (b, fake) => {
  for (const n of [1, 2, 3]) fake.add({ number: n, title: 'TPL1.' + n + ' Card', labels: WAITS, body: gBody(CALM, 'TPL1'), blockedBy: n === 1 ? [9] : undefined });
  for (const n of [4, 5]) fake.add({ number: n, title: 'PG12.' + n + ' Deep', labels: WAITS, body: gBody(CALM, 'PG12'), blockedBy: [9] });
  for (const n of [6, 7]) fake.add({ number: n, title: 'ZZ' + n + ' Card', body: EST(10), blockedBy: [4] });
  fake.add({ number: 9, title: 'QQ1 Blocker', labels: ['se:package', 'se:iter-2', 'se:build'], body: EST(10) });
  fake.add({ number: 30, title: 'A plain issue', labels: [] });
  const { page } = await inGroups(b, fake);
  eq(JSON.stringify(await gCards(page)), '[2,3,1]', 'the front first, and the group with a front before the deep one that opens more');
  await until(async () => (await page.textContent(gc(1) + ' .gc-later')) === 'Later: it waits for QQ1 Blocker (building).', 3000, 'the mark');
  // The name of the card another group's cards wait for, and of one that is no card of the page.
  fake.issues.get(4).blockedBy = [30];
  await page.click('#g-next');
  await until(async () => (await page.textContent(gc(5) + ' .gc-later')).includes('QQ1 Blocker'), 3000, 'read when its group shows');
  await until(async () => (await page.textContent(gc(4) + ' .gc-later')).includes('A plain issue'), 3000, 'an issue that is no card has its title too: ' + await page.textContent(gc(4) + ' .gc-later'));
  await page.click('#g-prev');
  eq(await page.isVisible(gc(2) + ' .gc-later'), false, 'none on a card of the front');
  eq(await page.textContent('#g-foot [data-group-act="bless"]'), 'Bless these 2: TPL1.2, TPL1.3', 'the act is for the front');
  await page.check(gc(1) + ' .gc-in input');
  eq(await page.textContent('#g-foot [data-group-act="bless"]'), 'Bless these 3: TPL1.2, TPL1.3, TPL1.1', 'the person may put it in');
  assert((await page.textContent('#g-front')).startsWith('Front: 2 cards'), 'the line: ' + await page.textContent('#g-front'));
});

// ---------- The page opens with no network (SPEC R5.n) ----------
// A site as the hosting serves it: the page and, beside it, site/sw.js. site.hang holds the page back.
async function hosted(o = {}) {
  const http = require('http');
  const site = { html: fs.readFileSync(PAGE, 'utf8'), hang: null, status: 200, asked: 0 };
  const sw = fs.readFileSync(path.join(__dirname, '..', '..', 'site', 'sw.js'), 'utf8');
  const server = http.createServer(async (req, res) => {
    const p = req.url.split('?')[0];
    if (p === '/dev/sw.js' && !o.noWorker) { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(sw); }
    if (p !== '/dev/') { res.writeHead(404); return res.end('no'); }
    site.asked += 1;
    if (site.hang) await site.hang;
    res.writeHead(site.status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'max-age=600' });
    res.end(site.status === 200 ? site.html : 'an error page');
  });
  server.unref();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  site.url = 'http://127.0.0.1:' + port + '/dev/';
  site.down = () => new Promise((r) => { server.closeAllConnections(); server.close(r); });
  site.up = () => new Promise((r) => server.listen(port, '127.0.0.1', r));
  return site;
}
const kept = (page) => page.evaluate(async () => { for (const n of await caches.keys()) if ((await (await caches.open(n)).keys()).length) return true; return false; });
async function visit(b, fake, site) {
  seedGroups(fake);
  const ctx = await b.newContext();
  await ctx.addInitScript((p) => { for (const k in p) if (!localStorage.getItem(k)) localStorage.setItem(k, p[k]); }, { 'se-flow.token': TOKEN, 'se-flow.repo': fake.owner + '/' + fake.repo });
  const page = await ctx.newPage();
  await page.goto(site.url + '#api=' + fake.url + '&poll=60000&hold=0&view=groups');
  await ready(page);
  return page;
}

test('R5.n: a page that was open once opens with no network, with its cards; with the network it is always the newest one', async (b, fake) => {
  const site = await hosted();
  try {
    const page = await visit(b, fake, site);
    await until(() => kept(page), 5000, 'the page is kept');
    await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'the cards are saved');
    await site.down();
    await page.reload();
    await ready(page);
    await page.waitForSelector(gc(1));
    // A new version is out: the next open shows it, whatever the browser's own cache says.
    site.html = site.html.replace('<title>se-flow</title>', '<title>newer</title>');
    await site.up();
    await page.reload();
    eq(await page.title(), 'newer', 'the new version at once');
    // An error of the host is no version; the one kept stands in, and the error page is not kept.
    site.status = 503;
    await page.reload();
    eq(await page.title(), 'newer', 'the newest one that was seen');
    await site.down();
    await page.reload();
    eq(await page.title(), 'newer', 'also with no network');
  } finally { await site.down().catch(() => {}); }
});

test('R5.n: a network that does not answer opens the kept page; a newer version that comes late takes its place', async (b, fake) => {
  const site = await hosted();
  try {
    const page = await visit(b, fake, site);
    await until(() => kept(page), 5000, 'the page is kept');
    let go;
    site.hang = new Promise((r) => { go = r; });
    site.html = site.html.replace('<title>se-flow</title>', '<title>newer</title>');
    await page.reload({ timeout: 15000 });
    eq(await page.title(), 'se-flow', 'the kept page, after a short wait');
    await page.waitForSelector(gc(1));
    await page.fill(gc(1) + ' .answer-text', 'Half a thought');
    site.hang = null; go();
    await until(async () => (await page.title()) === 'newer', 8000, 'the newer one takes its place');
    await page.waitForSelector(gc(1));
    eq(await page.inputValue(gc(1) + ' .answer-text'), 'Half a thought', 'what was typed stays');
  } finally { await site.down().catch(() => {}); }
});

test('R5.n: the page works as before where the host has no such file, and from the disk', async (b, fake) => {
  const site = await hosted({ noWorker: true });
  try {
    const page = await visit(b, fake, site);
    await page.waitForSelector(gc(1));
    eq(await page.evaluate(() => navigator.serviceWorker.getRegistrations().then((r) => r.length)), 0, 'nothing registered');
    eq((await page.textContent('#banner')).trim(), '', 'and nothing said');
  } finally { await site.down(); }
});

// ---------- The link names the repositories (se-flow, PLAN.md "Hosting") ----------
test('T101 R5.q: a link with #repos= adds its repositories to the list, and names an entry that is none', async (b, fake) => {
  fake.add({ number: 1, title: 'AA1 Waits', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: IN_EST(30) });
  fake.add({ repo: 'acme/other', number: 2, title: 'BB1 Waits', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: IN_EST(30) });
  const { page, errors } = await open(b, fake, { storage: { 'se-flow.repos': 'acme/other', 'se-flow.repo': null }, hash: '#api=' + fake.url + '&poll=60000&view=queues&repos=acme/proj,not-a-repo' });
  await ready(page);
  eq(JSON.stringify((await items(page, 'waiting')).sort()), '[1,2]', 'both are shown');
  assert((await page.textContent('#banner')).includes('not-a-repo'), 'the entry that is no owner/name is named: ' + await page.textContent('#banner'));
  eq(await page.evaluate(() => localStorage.getItem('se-flow.repos')), 'acme/other\nacme/proj', 'the list holds both');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

const repoRows = (page) => page.$$eval('#where .conn', (cs) => cs.map((c) => c.dataset.repo + ' ' + c.dataset.state));
const closed = async (page) => (await page.getAttribute('#where > summary', 'aria-label')) + ' | ' + (await page.$$eval('#where > summary .light', (ds) => ds.map((d) => d.dataset.dot + ' ' + d.textContent.trim()))).join(', ');
const TWO = { 'se-flow.repos': 'acme/proj\nacme/obs' };
function twoFine(fake) {
  fake.add({ number: 1, title: 'AA1 Ready' });
  fake.add({ repo: 'acme/obs', number: 2, title: 'OB2 Ready' });
}

test('R5.q: the repositories are one drop-down: closed a number and a light, open a row for each with the reason', async (b, fake) => {
  twoFine(fake);
  const { page } = await open(b, fake, { storage: TWO });
  await ready(page);
  eq((await page.textContent('#where > summary')).trim().startsWith('2 repos'), true, 'the number');
  await until(async () => (await closed(page)) === '2 repositories: 2 green | ok ●', 3000, 'one green light: ' + await closed(page));
  // Work that stands still turns it yellow; a repository that cannot be read, red.
  fake.add({ number: 3, title: 'AA3 In a session', labels: ['se:package', 'se:iter-2', 'se:build'] });
  await until(async () => (await closed(page)) === '2 repositories: 1 green, 1 yellow | warn ▲ 1', 3000, 'a yellow light');
  fake.forbidden.add('acme/obs');
  await until(async () => (await closed(page)) === '2 repositories: 1 yellow, 1 red | warn ▲ 1, error ■ 1', 3000, 'a yellow and a red light');
  eq(await page.isVisible('#where .conn'), false, 'closed at first');
  await page.click('#where > summary');
  eq(JSON.stringify(await repoRows(page)), '["acme/proj warn","acme/obs error"]', 'a row for each');
  const obs = '#where .conn[data-repo="acme/obs"]';
  assert((await page.textContent(obs)).includes('GitHub refused the access'), 'why it is red: ' + await page.textContent(obs));
  eq(await page.getAttribute(obs + ' a', 'href'), 'https://github.com/settings/personal-access-tokens', 'the link that repairs it');
  // The repair of the yellow one: the cards that stand still.
  await page.click('#where .conn[data-repo="acme/proj"] [data-act="fix"]');
  eq(await page.isVisible('#needs [data-needs-item="3"]'), true, 'the cards that stand still');
  eq(await page.isVisible('#where .conn'), false, 'and the list is closed');
});

test('R5.q: remove takes a repository off the list and keeps its token; the link does not bring it back, the plus does', async (b, fake) => {
  twoRepos(fake);
  const hash = '#api=' + fake.url + '&poll=150&view=queues&repos=acme/proj,acme/obs';
  const site = await hosted({ noWorker: true });      // see T31c: storage over a reload
  const { page, errors } = await open(b, fake, { storage: twoStore(['tok-a', 'tok-b']), hash, site });
  await ready(page);
  eq(JSON.stringify((await items(page, 'waiting')).sort()), '[1,2]', 'both');
  await page.click('#where > summary');
  await page.click('#where [data-remove="acme/obs"]');
  await until(async () => JSON.stringify(await items(page, 'waiting')) === '[1]', 3000, 'its cards go');
  assert((await page.textContent('#where .said')).includes('acme/obs is off the list. Its token stays'), 'it says so');
  eq(await page.evaluate(() => localStorage.getItem('se-flow.tokens')), '["tok-a","tok-b"]', 'no token is removed');
  eq(JSON.parse(await page.evaluate(() => localStorage.getItem('se-flow.token-for')))['acme/obs'], 'tok-b', 'nor whose it is');
  await page.waitForTimeout(400);
  const n = fake.log.length;
  await page.reload();
  await ready(page);
  await page.waitForTimeout(400);
  eq(JSON.stringify(await repoRows(page)), '["acme/proj ok"]', 'the link does not bring it back');
  assert(!fake.log.slice(n).some((r) => r.path.startsWith('/repos/acme/obs')), 'it is not asked');
  // The plus: a wrong name is refused with the reason; the address of its page on GitHub is good too.
  await page.click('#where > summary');
  await page.click('#where [data-act="add"]');
  await page.fill('#a-repo', 'obs');
  await page.click('#a-add');
  assert((await page.textContent('#a-err')).includes('owner/name'), 'what is expected');
  await page.fill('#a-repo', 'https://github.com/acme/obs/issues');
  await page.click('#a-add');
  await until(async () => JSON.stringify((await items(page, 'waiting')).sort()) === '[1,2]', 3000, 'it is back, with its token');
  await page.fill('#a-repo', 'ACME/obs');
  await page.click('#a-add');
  await until(async () => (await page.inputValue('#a-repo')) === 'acme/obs', 3000, 'the name as the list has it');
  eq(await page.evaluate(() => localStorage.getItem('se-flow.repos')), 'acme/proj\nacme/obs', 'the list');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

const step = (id) => '#a-steps [data-step="' + id + '"]';
const signs = (page) => page.$$eval('#a-steps [data-step]', (ds) => ds.map((d) => d.dataset.step + ' ' + d.dataset.done).join(', '));
async function addOne(page, name) {
  await page.click('#where > summary');
  await page.click('#where [data-act="add"]');
  await page.fill('#a-repo', name);
  await page.click('#a-add');
  await page.waitForSelector(step('name'));
}

test('R5.r: the plus names each step for the repository just typed, looks where it can, and makes the labels itself', async (b, fake) => {
  twoFine(fake);
  fake.repos.set('acme/new', new Map());
  fake.lacks['acme/new'] = { files: true, labels: ['se:design', 'se:parked'], rules: true };
  const { page, errors } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await addOne(page, 'acme/new');
  eq(await signs(page), 'name true, token null, files false, labels false, actions null, secret null, rule false', 'the signs');
  eq(await page.getAttribute(step('files'), 'open') != null, true, 'the first step that is left stands open');
  assert((await page.textContent(step('files') + ' pre')).includes('setup --write --repo acme/new'), 'the text for the agent');
  eq(await page.getAttribute(step('secret') + ' a', 'href'), 'https://github.com/acme/new/settings/secrets/actions/new', 'the direct link');
  // Yellow, with the reason, and the way back to these steps.
  await page.click(step('labels') + ' summary');
  await page.click('#a-steps [data-act="labels"]');
  await until(async () => (await signs(page)).includes('labels true'), 5000, 'the labels are made');
  assert((await signs(page)).includes('token true'), 'a write that worked proves the token: ' + await signs(page));
  eq(JSON.stringify(writes(fake).map((r) => r.path)), '["/repos/acme/new/labels","/repos/acme/new/labels"]', 'one write for each missing label, and no other');
  // The agent's pull request is in: look again.
  await page.click('#adding [data-action="close"]');
  await until(async () => (await page.getAttribute('#where .conn[data-repo="acme/new"]', 'data-state')) === 'warn', 5000, 'yellow');
  await page.click('#where > summary');
  assert((await page.textContent('#where .conn[data-repo="acme/new"]')).includes('Its setup lacks 4 of 4 workflows, the file .flow/flow.html.'), await page.textContent('#where .conn[data-repo="acme/new"]'));
  await page.click('#where .conn[data-repo="acme/new"] [data-act="fix"]');
  await page.waitForSelector(step('files'));
  fake.lacks['acme/new'] = {};
  fake.add({ repo: 'acme/new', number: 1, title: 'NN1 Ready' });
  await page.click('#a-again');
  await until(async () => (await signs(page)).includes('files true'), 5000, 'the files are seen');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R5.r: a private repository that no token reaches: a new token pasted there opens it, and is kept', async (b, fake) => {
  twoRepos(fake);
  fake.lacks['acme/obs'] = { hidden: true };
  const { page } = await open(b, fake, { storage: Object.assign(twoStore(['tok-a']), { 'se-flow.repos': 'acme/proj' }), poll: 60000 });
  await ready(page);
  await addOne(page, 'acme/obs');
  assert((await signs(page)).startsWith('name false, token false, files null'), await signs(page));
  await page.click(step('name') + ' summary');
  await page.click(step('token') + ' summary');
  const url = new URL(await page.getAttribute(step('token') + ' a:nth-of-type(2)', 'href'));
  eq(url.searchParams.get('target_name') + ' ' + url.searchParams.get('issues') + ' ' + url.searchParams.get('contents'), 'acme write read', 'the page for a new token is filled in');
  await page.fill('#a-steps input', 'tok-b');
  await page.click('#a-steps [data-act="token"]');
  await until(async () => (await signs(page)).startsWith('name true, token true, files true, labels true'), 5000, 'it reaches it: ' + await signs(page));
  assert((await page.textContent(step('token'))).includes('…ok-b'), 'which token, by its end');
  assert(!(await page.content()).includes('tok-b'), 'never in full');
  eq(await page.evaluate(() => localStorage.getItem('se-flow.tokens')), '["tok-a","tok-b"]', 'kept beside the other one');
  await until(async () => JSON.stringify((await items(page, 'waiting')).sort()) === '[1,2]', 5000, 'its cards show');
});

test('R5.r: the steps on a phone: no sideways scroll, big buttons', async (b, fake) => {
  twoFine(fake);
  const { page } = await open(b, fake, { poll: 60000, viewport: { width: 320, height: 700 }, touch: true });
  await ready(page);
  await addOne(page, 'acme/obs');
  for (const d of await page.$$('#a-steps summary')) if (!(await d.evaluate((x) => x.parentElement.open))) await d.click();
  eq(await page.evaluate(() => [document.documentElement.scrollWidth, document.querySelector('#adding').scrollWidth <= document.querySelector('#adding').clientWidth].join()), '320,true', 'no sideways scroll');
  for (const q of await page.$$('#a-steps button, #a-steps summary, #adding .row button')) { const x = await q.boundingBox(); assert(x.height >= 40, await q.textContent() + ' ' + JSON.stringify(x)); }
});

test('R5.q: a token that may read and not write turns the light red', async (b, fake) => {
  seedGroups(fake);
  const { page } = await inGroups(b, fake, { poll: 150 });
  fake.failFn = (r) => (r.method === 'POST' ? { status: 403, body: { message: 'Resource not accessible by personal access token' } } : null);
  await page.click(gc(1) + ' [data-act="bless"]');
  await until(async () => (await page.textContent('#where .conn')).includes('The token may read it, not write.'), 5000, 'the reason: ' + await page.textContent('#where .conn'));
  eq(await page.getAttribute('#where .conn', 'data-state'), 'error', 'red');
  fake.failFn = null;
  await page.click(gc(1) + ' [data-act="bless"]');
  await until(async () => (await page.getAttribute('#where .conn', 'data-state')) !== 'error', 5000, 'and a write that works ends it');
});

test('R5.q: the drop-down on a phone: the bar stays in one line, and each act is big enough for a thumb', async (b, fake) => {
  twoFine(fake);
  const { page } = await open(b, fake, { storage: TWO, viewport: { width: 320, height: 700 }, touch: true });
  await ready(page);
  await page.click('#where > summary');
  eq(await page.evaluate(() => document.documentElement.scrollWidth), 320, 'no sideways scroll');
  const box = async (q) => (await page.$(q)).boundingBox();
  for (const q of ['#where [data-act="add"]', '#where [data-remove="acme/obs"]', '#where > summary']) { const x = await box(q); assert(x.height >= 40 && x.width >= 40 && x.x >= 0 && x.x + x.width <= 320, q + ' ' + JSON.stringify(x)); }
  assert((await box('header')).height < 70, 'one line: ' + JSON.stringify(await box('header')));
  const menu = await box('#menu'); assert(menu.x + menu.width > 300, 'the menu stands at the right: ' + JSON.stringify(menu));
});

test('T102 without #repos= the stored list shows; with neither, the page asks for one and suggests none', async (b, fake) => {
  fake.add({ number: 1, title: 'AA1 Waits', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: IN_EST(30) });
  const { page } = await open(b, fake);
  await ready(page);
  eq(JSON.stringify(await items(page, 'waiting')), '[1]', 'the stored repository is shown');
  // A token but no list and no link: the first-use form asks for the repositories, with an empty field.
  const { page: p2 } = await open(b, fake, { storage: { 'se-flow.repo': '' } });
  await p2.waitForSelector('#help[open]', { timeout: 5000 });
  eq(await p2.inputValue('#f-repo'), '', 'no repository suggested');
  await p2.fill('#f-repo', 'acme/proj');
  await p2.click('#f-save');
  await ready(p2);
  eq(await p2.evaluate(() => localStorage.getItem('se-flow.repos')), 'acme/proj', 'stored without a link');
});

// ---------- Several tokens (se-flow, PLAN.md "Hosting") ----------
// Two repositories, each reached by its own token only.
function twoRepos(fake) {
  fake.tokens['tok-a'] = 'pat-person';
  fake.tokens['tok-b'] = 'pat-person';
  fake.add({ number: 1, title: 'AA1 Waits in proj', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: IN_EST(30) });
  fake.add({ repo: 'acme/obs', number: 2, title: 'OB2 Waits in obs', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: IN_EST(30) });
  fake.tokenRepos = { 'tok-a': ['acme/proj'], 'tok-b': ['acme/obs'] };
  // se-flow's own package.json is public, as on GitHub: the version check takes no token.
  fake.publicFiles = true;
  fake.files.set('mb-89/se-flow@main:package.json', JSON.stringify({ name: 'se-flow', version: VERSION }));
}
const tokenOf = (r) => (r.auth || '').replace(/^Bearer /, '');
const twoStore = (list) => ({ 'se-flow.token': '', 'se-flow.tokens': JSON.stringify(list), 'se-flow.repos': 'acme/proj\nacme/obs', 'se-flow.mvps': '0' });

test('T103 two tokens for two repositories: each repository gets the token that reaches it, remembered; the settings show each by its last four characters', async (b, fake) => {
  twoRepos(fake);
  const { page, errors } = await open(b, fake, { storage: twoStore(['tok-b', 'tok-a']), poll: 60000 });
  await ready(page);
  eq(JSON.stringify((await items(page, 'waiting')).sort()), '[1,2]', 'both repositories are read');
  const map = JSON.parse(await page.evaluate(() => localStorage.getItem('se-flow.token-for')));
  eq(JSON.stringify([map['acme/proj'], map['acme/obs']]), '["tok-a","tok-b"]', 'the token of each repository');
  // Once known, every request to a repository uses its token.
  const n0 = fake.log.length;
  await page.click('#menu > summary');
  await page.click('#menu [data-action="refresh"]');
  await ready(page);
  const later = fake.log.slice(n0).filter((r) => r.path.startsWith('/repos/acme/'));
  assert(later.length > 0, 'requests after the refresh');
  assert(later.every((r) => tokenOf(r) === (r.path.startsWith('/repos/acme/obs') ? 'tok-b' : 'tok-a')), 'each repository with its own token: ' + JSON.stringify(later.filter((r) => tokenOf(r) !== (r.path.startsWith('/repos/acme/obs') ? 'tok-b' : 'tok-a')).map((r) => r.path + ' ' + tokenOf(r)).slice(0, 3)));
  // The settings: the last four characters and the repositories each serves; no token in full.
  await page.click('#menu > summary');
  await page.click('#menu [data-action="settings"]');
  const rows = await page.$$eval('#s-tokens .token-row', (rs) => rs.map((r) => r.textContent.replace(/\s+/g, ' ').trim()));
  eq(JSON.stringify(rows), JSON.stringify(['…ok-b acme/obs Remove', '…ok-a acme/proj Remove']), 'the token rows');
  assert(!(await page.textContent('#settings')).includes('tok-a'), 'no token in full');
  // Remove one: it goes from the list and from the mapping.
  await page.click('#s-tokens [data-remove-token="…ok-b"]');
  eq(await page.evaluate(() => localStorage.getItem('se-flow.tokens')), '["tok-a"]', 'removed from the list');
  eq(await page.evaluate(() => localStorage.getItem('se-flow.token-for')), '{"acme/proj":"tok-a"}', 'and from the mapping');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T104 a token that GitHub later refuses for a repository is dropped for it, and the next one is tried', async (b, fake) => {
  twoRepos(fake);
  // tok-b reaches both; tok-a is remembered for proj, then loses it.
  fake.tokenRepos['tok-b'] = ['acme/proj', 'acme/obs'];
  const { page, errors } = await open(b, fake, { storage: twoStore(['tok-a', 'tok-b']), poll: 150 });
  await ready(page);
  eq(JSON.parse(await page.evaluate(() => localStorage.getItem('se-flow.token-for')))['acme/proj'], 'tok-a', 'tok-a first');
  fake.tokenRepos['tok-a'] = [];
  fake.tokenRefusal = 403;
  fake.change(1, (i) => { i.title = 'AA1 Changed'; });
  await until(async () => JSON.parse(await page.evaluate(() => localStorage.getItem('se-flow.token-for')))['acme/proj'] === 'tok-b', 5000, 'falls over to tok-b');
  await until(async () => (await page.textContent('[data-item="1"]')).includes('AA1 Changed'), 5000, 'the change is read with tok-b');
  eq((await page.textContent('#repo-errors')).trim(), '', 'no repository error');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T105 a repository that no token reaches is named, with the remedy; the others work', async (b, fake) => {
  twoRepos(fake);
  const { page } = await open(b, fake, { storage: twoStore(['tok-a']), poll: 60000 });
  await ready(page);
  eq(JSON.stringify(await items(page, 'waiting')), '[1]', 'the reachable repository is shown');
  const t = await page.textContent('#repo-errors');
  assert(t.includes('acme/obs') && t.includes('no token reaches it') && t.includes('Issues: Read and write'), 'named with the remedy: ' + t);
});

// ---------- A browser with no token, and what is not read (SPEC R5.k) ----------
const emptyText = (page) => page.textContent('#sw-empty');
const LIST = { 'se-flow.token': '', 'se-flow.repo': '', 'se-flow.repos': 'acme/proj' };
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36';

test('R5.k: a browser with no token gets one short box, asks GitHub nothing, and no tab says that nothing waits', async (b, fake) => {
  seedStates(fake);
  const { page, errors } = await open(b, fake, { storage: LIST, view: 'mvp', viewport: { width: 390, height: 844 }, touch: true });
  await page.waitForSelector('#first[open]', { timeout: 5000 });
  eq(await page.$('#help[open]'), null, 'no manual');
  assert((await page.textContent('#first')).includes('This browser does not know your token yet.'), 'says what is the case');
  eq(await page.isVisible('#t-app') || await page.isVisible('#t-store'), false, 'no guess about the browser');
  await page.click('#first [data-action="close"]');
  assert((await page.textContent('#banner')).includes('no token'), 'the page says why');
  for (const tab of ['mvp', 'groups', 'queues', 'plan']) {
    await page.click('[data-tab="' + tab + '"]');
    const t = (await page.innerText('main')).replace('0 answered today', '');
    assert(!/nothing (else )?wait|no card|\b0\b/i.test(t), tab + ': ' + t);
    assert(/not read yet|–/i.test(t), tab + ' says it is not read: ' + t);
  }
  eq(await page.getAttribute('#where .conn', 'data-state'), 'checking', 'no green light');
  assert((await page.textContent('#where .conn')).includes('no token'), 'and why');
  eq(fake.log.length, 0, 'GitHub is not asked');
  // One token per line, with what a paste brings along.
  await page.click('#banner button');
  await page.fill('#t-token', '\n   ' + TOKEN + '  \n\n tok-second \n');
  await page.click('#t-save');
  await ready(page);
  eq(await page.evaluate(() => localStorage.getItem('se-flow.tokens')), JSON.stringify([TOKEN, 'tok-second']), 'the tokens are stored');
  eq(await page.$('dialog[open]'), null, 'the box is closed');
  eq((await page.textContent('#banner')).trim(), '', 'and the line is gone');
  eq(errors.length, 0, errors.join(' '));
});

test('R5.k: the box names another app or blocked storage only where the page knows it', async (b, fake) => {
  seedStates(fake);
  for (const [ua, app] of [[ANDROID, true], [IPHONE + 'Mobile/15E148 [FBAN/FBIOS]', true], [IPHONE + 'Version/18.0 Mobile/15E148 Safari/604.1', false], [ANDROID.replace('; wv', ''), false]]) {
    const ctx = await b.newContext({ userAgent: ua });
    const page = await ctx.newPage();
    await page.goto(PAGE_URL + '#api=' + fake.url + '&repos=acme/proj');
    await page.waitForSelector('#first[open]', { timeout: 5000 });
    eq(await page.isVisible('#t-app'), app, ua);
    eq(await page.isVisible('#t-store'), false, 'storage works');
    await ctx.close();
  }
  // Blocked storage: said, and the token still works until the page closes.
  const ctx = await b.newContext();
  await ctx.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }));
  const page = await ctx.newPage();
  await page.goto(PAGE_URL + '#api=' + fake.url + '&view=queues&repos=acme/proj');
  await page.waitForSelector('#first[open]', { timeout: 5000 });
  eq(await page.isVisible('#t-store'), true, 'says that storage is blocked');
  await page.fill('#t-token', TOKEN);
  await page.click('#t-save');
  await until(async () => (await items(page, 'waiting')).length === 2, 5000, 'the cards are read');
  eq(await page.$('dialog[open]'), null, 'the box does not come back');
});

test('R5.k: the token of an earlier cockpit is found, also after a stored list went empty or broke; not after the person took it away', async (b, fake) => {
  seedStates(fake);
  for (const list of [null, '[]', '["tok', '{}', '[""]']) {
    const { page, ctx } = await open(b, fake, { storage: Object.assign({}, LIST, { 'se-cockpit.token': TOKEN }, list == null ? {} : { 'se-flow.tokens': list }) });
    await ready(page);
    eq(JSON.stringify(await items(page, 'waiting')), '[4,7]', 'read with the old token, list ' + list);
    eq(await page.$('dialog[open]'), null, 'nothing asked, list ' + list);
    await ctx.close();
  }
  const old = Object.assign({}, LIST, { 'se-cockpit.token': TOKEN });
  const { page } = await open(b, fake, { storage: old });
  await ready(page);
  await page.click('#menu > summary');
  await page.click('#menu [data-action="forget"]');
  await page.waitForSelector('#help[open]');
  eq(await page.textContent('[data-queue="waiting"] .count'), '–', 'no count of what is gone');
  await page.reload();
  await page.waitForSelector('#first[open]', { timeout: 5000 });
  // The same for Remove of the last one.
  const { page: p2 } = await open(b, fake, { storage: old });
  await ready(p2);
  await p2.click('#menu > summary');
  await p2.click('#menu [data-action="settings"]');
  await p2.click('#s-tokens [data-remove-token]');
  assert((await p2.textContent('#s-tokens')).includes('No token'), 'it stays away');
});

test('R5.k: with no token the saved copy shows and says so; the answer waits, and goes out with the token', async (b, fake) => {
  seedStates(fake);
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await openItem(page, 4);
  await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'saved');
  await page.evaluate(() => { localStorage.setItem('se-flow.tokens', '[]'); });
  const n = fake.log.length;
  await page.reload();
  await page.waitForSelector('#first[open]', { timeout: 5000 });
  await page.click('#first [data-action="close"]');
  eq(JSON.stringify(await items(page, 'waiting')), '[4,7]', 'the saved cards');
  assert((await page.textContent('#banner')).includes('saved at its last read'), 'says that it is the saved copy');
  await page.click('[data-item="7"] button[data-act="park"]');
  await page.waitForTimeout(300);
  eq(await page.$('dialog[open]'), null, 'no box comes back');
  eq(fake.log.length, n, 'GitHub is not asked');
  await page.click('#banner button');
  await page.fill('#t-token', TOKEN);
  await page.click('#t-save');
  await until(() => fake.issues.get(7).labels.includes('se:parked'), 5000, 'the answer goes out');
});

test('R5.k: "Nothing waits for you" needs a read of every repository; a failed read says so', async (b, fake) => {
  fake.add({ number: 1, title: 'Ready one' });
  const at = { storage: { 'se-flow.token': '', 'se-flow.tokens': JSON.stringify(['tok-person']), 'se-flow.repos': 'acme/proj' }, view: 'mvp' };
  // While the read runs.
  let go; const held = new Promise((r) => { go = r; });
  fake.delayFn = (r) => (r.path.endsWith('/issues') && r.query.per_page !== '1' ? held : 0);
  const { page, ctx } = await open(b, fake, at);
  await page.waitForSelector('body[data-conn="live"]');
  eq(await emptyText(page), 'Reading the cards…', 'while it reads');
  go(); fake.delayFn = null;
  await until(async () => (await emptyText(page)) === 'Nothing waits for you.', 5000, 'once it is read');
  // The network goes: it was so at the last read.
  await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'saved');
  await ctx.route(fake.url + '/**', (r) => r.abort('internetdisconnected'));
  await until(async () => (await emptyText(page)) === 'Nothing waited for you at the last read.', 5000, 'offline: ' + await emptyText(page));
  await page.reload();
  await until(async () => (await emptyText(page)) === 'Nothing waited for you at the last read.', 5000, 'offline from the copy');
  await ctx.unroute(fake.url + '/**');
  await until(async () => (await emptyText(page)) === 'Nothing waits for you.', 5000, 'back');
  await ctx.close();
  // No first read at all: refused, or offline.
  const { page: p2 } = await open(b, fake, Object.assign({}, at, { storage: Object.assign({}, at.storage, { 'se-flow.tokens': '["wrong"]' }) }));
  await p2.waitForSelector('#renew[open]');
  assert((await emptyText(p2)).startsWith('Not read yet'), 'refused: ' + await emptyText(p2));
  // One of two repositories cannot be read.
  const { page: p3 } = await open(b, fake, Object.assign({}, at, { storage: Object.assign({}, at.storage, { 'se-flow.repos': 'acme/proj\nacme/gone' }) }));
  await until(async () => (await emptyText(p3)).startsWith('Not read yet: acme/gone.'), 5000, 'names the one not read');
});

// ---------- The docs view (se-flow, SPEC R1.d) ----------
const FLOW = require('../../flow.json');
const DAGRE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/dagre/0.8.5/dagre.min.js';
test('T100 R1.d: #docs draws the flow from flow.json: one node per state, every setting and command; without dagre it says why', async (b) => {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // dagre from cdnjs when this machine reaches it; else the view without diagrams.
  let dagre = null;
  try { const r = await fetch(DAGRE_URL); if (r.ok) dagre = await r.text(); } catch (e) { dagre = null; }
  await page.route(DAGRE_URL, (route) => (dagre ? route.fulfill({ status: 200, contentType: 'text/javascript', body: dagre }) : route.abort()));
  await page.goto(PAGE_URL + '#docs');
  await page.waitForSelector('body[data-docs]', { timeout: 10000 });
  eq(await page.isVisible('#view-queues'), false, 'the queues are hidden');
  const settings = await page.$$eval('#t-settings tbody tr code', (cs) => cs.map((c) => c.textContent));
  eq(JSON.stringify(settings), JSON.stringify(FLOW.settings.map((x) => x.id)), 'every setting of flow.json');
  const cmds = await page.$$eval('#t-cmds tbody tr code', (cs) => cs.map((c) => c.textContent));
  eq(JSON.stringify(cmds), JSON.stringify(FLOW.commands.map((c) => 'node flow.html ' + c.cmd)), 'every command of flow.json');
  eq(JSON.parse(await page.textContent('#src')).version, FLOW.version, 'the definition as it is');
  if (dagre) {
    eq(await page.getAttribute('body', 'data-docs'), 'drawn', 'drawn with dagre');
    const labels = await page.$$eval('#f-life .n text:not(.sub)', (ts) => ts.map((t) => t.textContent));
    for (const st of FLOW.states) assert(labels.includes(st.label), 'the state ' + st.label + ' is drawn');
    for (const id of ['f-put', 'f-pull', 'f-loop', 'f-runner', 'f-git']) assert((await page.$$('#' + id + ' .n')).length > 2, id + ' is drawn');
  } else {
    eq(await page.getAttribute('body', 'data-docs'), 'no-dagre', 'no dagre');
    assert((await page.textContent('#docs')).includes('needs the layout library dagre'), 'says why');
  }
  eq(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no sideways scroll at 390 px');
  // Back to the queues: the page starts afresh, without the docs.
  await page.click('#docs-back');
  await page.waitForFunction(() => !document.querySelector('#docs'), null, { timeout: 5000 });
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

// Each page test is a test of node:test, so a failure names itself in the TAP of the full run ("not ok … R5.d: T5 …").
// One browser serves them all, one after the other; each test gets a fresh fake GitHub.
const nodeTest = require('node:test');
if (!chromium) {
  // CI sets FLOW_PAGE_TESTS=required: there a missing Playwright is a failure, not a skip.
  if (process.env.FLOW_PAGE_TESTS === 'required') nodeTest('R5.d: the page tests need Playwright', () => { throw new Error("require('playwright') failed, and FLOW_PAGE_TESTS=required; remedy: install Playwright's Chromium"); });
  else nodeTest('R5.d: the page tests', { skip: "they need Playwright (require('playwright')); it is not installed" }, () => {});
} else {
  // node test/page/run.cjs <filter>: only the tests whose name holds the filter.
  const filter = process.argv[2] || '';
  let browser = null;
  nodeTest.before(async () => { browser = await chromium.launch(); });
  nodeTest.after(async () => { if (browser) await browser.close(); });
  for (const t of tests.filter((x) => x.name.includes(filter))) {
    nodeTest(t.name, async () => {
      const fake = createFake({ owner: 'acme', repo: 'proj' });
      // An issue without a body of its own carries an estimate, as every item must (DEC-U68).
      const add = fake.add;
      fake.add = (spec) => add(spec.body === undefined ? Object.assign({ body: '---\nestimate_min: 10\n---\n' }, spec) : spec);
      await fake.start();
      const ctxs0 = new Set(browser.contexts());
      try {
        await t.fn(browser, fake);
      } finally {
        for (const c of browser.contexts()) if (!ctxs0.has(c)) await c.close();
        await fake.stop();
      }
    });
  }
}
