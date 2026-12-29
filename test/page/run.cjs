// The page's tests (SPEC R5.d): SE's cockpit tests (tools/cockpit/test/run.cjs), on flow.html. Chromium headless,
// the page as a site serves it, and from file://, against the fake GitHub API in fake-github.cjs. Where a case read a file of SE's
// repository, it is left out or reads se-flow's file instead; each such change is marked "se-flow:".
// Run: node test/page/run.cjs [name filter]; npm test runs it with the rest.
'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { tmp } = require('../tmp.js');
// Playwright is no dependency of se-flow: where it is not installed (as in CI), the page's tests are skipped.
let chromium = null;
try { ({ chromium } = require('playwright')); } catch (e) { chromium = null; }
const { createFake, renderMarkdown } = require('./fake-github.cjs');
const ANSWERS = require('../../src/answers.js');
const { blessedPart } = require('../../src/template/bless.js');
const VERSION = require('../../package.json').version;
const { MAX_BYTES } = require('../../build.js');

const PAGE = require('../built.js');
const PAGE_URL = 'file://' + PAGE;
const TOKEN = 'tok-person';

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
// The polls that GitHub has answered: a request stands in the log before its answer.
const polled = (log) => log.filter((r) => isListPoll(r) && r.status);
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

// What the page asks for, in its own order: each request, and each wait in ms (for open's `init`). A test of order or of
// spacing reads it here, and not the time at which the fake heard of it: that depends on how busy the machine is.
const recordAsks = () => {
  window.asked = [];
  const { setTimeout, fetch } = window;
  window.setTimeout = (fn, ms, ...x) => { window.asked.push({ ms }); return setTimeout(fn, ms, ...x); };
  window.fetch = (url, o = {}) => { window.asked.push({ method: o.method || 'GET', url: String(url) }); return fetch(url, o); };
};
const asksOf = async (page) => (await page.evaluate(() => window.asked)).map((x) => {
  if (!x.url) return x;
  const u = new URL(x.url);
  return { method: x.method, path: u.pathname, query: Object.fromEntries(u.searchParams) };
});
// The page has stood still for more than the half second of SPEC R5.t, by its own timers: they run beside those of its rule.
const rest = (page) => page.evaluate(() => new Promise((ok) => { let n = 0; const t = setInterval(() => { if (++n === 7) { clearInterval(t); ok(); } }, 100); }));
// The browser has laid the page out, and every watcher of a size has answered.
const drawn = (page) => page.evaluate(() => new Promise((ok) => { let n = 0; const f = () => (++n > 4 ? ok() : requestAnimationFrame(f)); f(); }));
// The page scrolls no more: it stood still for 12 frames in a row.
const scrollRests = (page) => page.evaluate(() => new Promise((ok) => { let n = 0, y = null; const f = () => { n = window.scrollY === y ? n + 1 : 0; y = window.scrollY; if (n > 12) ok(); else requestAnimationFrame(f); }; f(); }));
// Changes what the browser keeps for the page, with the page gone: an open page saves its own state at any moment.
async function inStore(page, change, arg) {
  const url = page.url(), blank = new URL('blank.html', url).href;
  await page.route(blank, (r) => r.fulfill({ contentType: 'text/html', body: '<!DOCTYPE html>' }));
  await page.goto(blank);
  await page.evaluate(change, arg);
  return url;
}
// The page asks the fake GitHub. still: how long a button stands before a tap on it counts (SPEC R5.t); 0, for a test aims
// in no time.
const hashOf = (fake, still = 0) => '#api=' + fake.url + '&still=' + still;
// Opens the page with stored settings (unless fresh), against the fake; on a site of its own (o.site), or on the one of all tests.
let theSite = null;
async function open(browser, fake, o = {}) {
  const ctx = await browser.newContext(Object.assign(o.viewport ? { viewport: o.viewport } : {}, o.touch ? { hasTouch: true, isMobile: true } : {}));
  const preset = o.fresh ? null : Object.assign({ 'se-flow.token': TOKEN, 'se-flow.repo': fake.owner + '/' + fake.repo }, o.storage || {});
  if (preset) {
    await ctx.addInitScript((p) => { if (!sessionStorage.getItem('preset')) { for (const k in p) localStorage.setItem(k, p[k]); sessionStorage.setItem('preset', '1'); } }, preset);
  }
  if (o.init) await ctx.addInitScript(o.init);
  const page = await ctx.newPage();
  // Hosted, as the person opens it: from file://, Chromium now and then gives a new page an old localStorage.
  const site = o.site || await (theSite = theSite || hosted({ noWorker: true }));
  const outside = [];
  const errors = [];
  page.on('request', (r) => { const u = r.url(); if (!u.startsWith(site.url) && !u.startsWith(fake.url)) outside.push(u); });
  page.on('pageerror', (e) => errors.push(String(e)));
  // MVP waits for the whole order however busy the machine is; o.show: the short moment after which it shows what it knows.
  // Most tests work in the list; o.view: 'mvp' or 'plan', or null for the page's own first view.
  const hash = o.hash != null ? o.hash : hashOf(fake, o.still) + '&poll=' + (o.poll || 150) + (o.list ? '&list=' + o.list : '') + '&show=' + (o.show || 60000) + (o.view === null ? '' : '&view=' + (o.view || 'queues'));
  await page.goto(site.url + hash);
  return { ctx, page, outside, errors };
}
async function ready(page) { await page.waitForSelector('body[data-ready="1"]', { timeout: 5000 }); }
async function count(page, q) { return parseInt(await page.textContent('[data-queue="' + q + '"] .count'), 10); }
async function items(page, q) { return page.$$eval('[data-queue="' + q + '"] [data-item]:not([hidden])', (els) => els.map((e) => Number(e.dataset.item))); }
// The cards with the mark "parked" in their row.
const parkedIn = (page) => page.$$eval('[data-queue="waiting"] [data-item]', (els) => els.filter((e) => e.querySelector('.mark').textContent === 'parked').map((e) => Number(e.dataset.item)));
async function polls(page) { return Number(await page.getAttribute('body', 'data-polls')); }
// Types into the comment bubble of a row (CP1.5); opens the bubble first.
async function comment(page, n, text) {
  if (!(await page.isVisible('[data-item="' + n + '"] .bubble'))) await page.click('[data-item="' + n + '"] > summary button[data-act="comment"]');
  await page.fill('[data-item="' + n + '"] .bubble .answer-text', text);
}
// One attribute of a card, from its opened row (SPEC R5.s); a folded row is folded again.
async function attr(page, n, name) {
  const row = '[data-item="' + n + '"]';
  const was = await page.$eval(row, (d) => { const o = d.open; d.open = true; return o; });
  await page.waitForSelector(row + ' > .attrs dt', { state: 'attached', timeout: 3000 });
  const v = await page.$eval(row + ' > .attrs', (l, k) => { const t = [...l.querySelectorAll('dt')].find((x) => x.textContent === k); return t ? t.nextElementSibling.textContent : ''; }, name);
  if (!was) await page.$eval(row, (d) => { d.open = false; });
  return v;
}
const PROBLEM = '[data-queue="problem"] ';
async function openItem(page, n) {
  await page.click('[data-item="' + n + '"] > summary > .fold-btn');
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

test('R5.y, R5.z: a provisional issue is reviewed once: design, decisions and result; Change takes the other option, and names what is built on it', async (b, fake) => {
  const P = require('../../src/provisional.js');
  const card = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'acts', 'card.md'), 'utf8').replace('| partly | | Met:', '| yes | | Met:').replace('| ! | In SE:', '| | In SE:').replace('| no | ! |', '| no | |').replace(/^\| (DV|OP|CH)\d+ .*\n/gm, '')
    .replace(/(### Open points\n\n\|[^\n]*\n\|[^\n]*\n)/, '$1| OP1 | Which name does it get? | Two fit. | decision | count or tally | count | |\n')
    .replace('### Deviations', '### Choices\n\n| ID | Choice | Instead of | Why |\n|---|---|---|---|\n| CH1 | OP1: count | tally | It is shorter. |\n\n### Deviations');
  const labels = ['se:package', 'se:iter-2', 'se:wait-output', 'se:provisional'];
  fake.add({ number: 1, title: 'The first', labels, body: card, comments: [{ body: 'Handed in (wait-output).' }] });
  fake.add({ number: 2, title: 'On top of it', labels, body: card.replace('ER1.4', 'ER1.5'), comments: [{ body: 'Handed in (wait-output).' + P.mark([1]) }] });
  fake.add({ number: 3, title: 'Beside it', labels, body: card.replace('ER1.4', 'ER1.6'), comments: [{ body: 'Handed in (wait-output).' + P.mark([]) }] });
  // #5 goes after #6, which has its yes, and after #7; its decision names no other option.
  fake.add({ number: 5, title: 'The last', labels, body: card.replace('ER1.4', 'ER1.8').replace('| OP1: count | tally |', `| OP1: count | ${P.NOT_SAID} |`), comments: [{ body: 'Handed in (wait-output).' + P.mark([6, 7]) }] });
  fake.add({ number: 6, title: 'Has its yes', labels: ['se:package', 'se:iter-2', 'se:output-blessed'], body: card.replace('ER1.4', 'ER1.9') });
  fake.add({ number: 7, title: 'Has none', labels: ['se:package', 'se:iter-2', 'se:build'], body: card.replace('ER1.4', 'ER1.10') });
  fake.add({ number: 4, title: 'By a link', labels, body: card.replace('ER1.4', 'ER1.7'), blockedBy: [1], comments: [{ body: 'Handed in (wait-output).' + P.mark([]) }] });
  const { page } = await open(b, fake, { view: 'mvp' });
  await ready(page);
  // Two stand on it, one by a link of GitHub and one by its mark alone; with a third card before them on the way. No part of the list is shown as all.
  const seen = [];
  await until(async () => { const t = await page.textContent('#sw-meta'); if (/built on it/.test(t)) seen.push(t); return seen.length; }, 5000, 'what is built on it');
  assert(/built on it: #2, #4$/.test(seen[0]), 'all that is built on it: ' + seen[0]);
  assert(/Provisional: bless design, decisions and result/.test(await page.textContent('#sw-meta')), 'the word provisional');
  const lines = await page.$$eval('#sw-body .ln', (els) => els.map((e) => [e.dataset.line, ...[...e.querySelectorAll('summary [data-act]')].map((x) => x.textContent)].join(' ')));
  assert(lines.includes('CH1 Keep Change Comment'), 'one tap each: ' + lines.join(' | '));
  assert(!lines.some((l) => l.startsWith('OP1')), 'the question stands in the line of its decision');
  await page.click('#sw-body .ln[data-line="CH1"] > summary [data-act="send-back"]');
  await page.click('#sw-acts [data-act="send-back"]');
  const said = await until(() => fake.issues.get(1).comments.find((c) => /se:answer/.test(c.body)), 5000, 'the answer');
  assert(/"CH1":"Take the other option: tally"/.test(said.body), 'the other option: ' + said.body);
  assert(/built on it, so look at them too: #2, #4/.test(said.body), 'names what stands on it');
  await until(async () => (await page.getAttribute('#sw-card', 'data-card')) === '2', 5000, 'the next card');
  await until(async () => /bless with #1/.test(await page.textContent('#sw-meta')), 5000, 'the group');
  await until(async () => (await page.getAttribute('#sw-acts [data-act="bless"]', 'aria-disabled')) !== 'true', 5000, 'Bless');
  await page.click('#sw-acts [data-act="bless"]');
  await until(() => { const l = fake.issues.get(2).labels; return l.includes('se:output-blessed') && !l.includes('se:provisional') && !l.includes('se:wait-output'); }, 5000, 'blessed, and provisional no more');
  assert(/"design":"[0-9a-f]{64}"/.test(fake.issues.get(2).comments.pop().body), 'one yes, for the design too');
  for (let i = 0; i < 4 && (await page.getAttribute('#sw-card', 'data-card')) !== '5'; i += 1) {
    const on = await page.getAttribute('#sw-card', 'data-card');
    await until(async () => (await page.getAttribute('#sw-acts [data-act="bless"]', 'aria-disabled')) !== 'true', 5000, 'Bless');
    await page.click('#sw-acts [data-act="bless"]');
    await until(async () => (await page.getAttribute('#sw-card', 'data-card')) !== on, 5000, 'the card after #' + on);
  }
  await until(async () => /bless with #7/.test(await page.textContent('#sw-meta')), 5000, 'the one that has no yes');
  assert(!/#6/.test(await page.textContent('#sw-meta')), 'who has a yes needs none: ' + await page.textContent('#sw-meta'));
  await page.click('#sw-body .ln[data-line="CH1"] > summary [data-act="send-back"]');
  eq(await page.evaluate(() => document.activeElement.closest('.ln') && document.activeElement.tagName + document.activeElement.closest('.ln').dataset.line), 'TEXTAREACH1', 'Change asks for the word');
  await page.click('#sw-acts [data-act="bless"]', { force: true });
  eq(await page.textContent('#sw-msg'), 'You change CH1: press Send back for the whole issue, or keep it.', 'the grey Bless says what to do');
  await page.click('#sw-acts [data-act="send-back"]');
  await until(async () => /CH1 names no other option: say what you want in its place/.test(await page.textContent('#sw-msg')), 5000, 'no send back without a word');
  await page.fill('#sw-body .ln[data-line="CH1"] textarea', 'sum');
  await page.click('#sw-acts [data-act="send-back"]');
  const last = await until(() => fake.issues.get(5).comments.find((c) => /se:answer/.test(c.body)), 5000, 'the answer');
  assert(/"CH1":"sum"/.test(last.body) && !/not said/.test(last.body), 'the word of the person: ' + last.body);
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
  eq(await attr(page, 3, 'Held by'), 'worker-a', 'working item names its assignee');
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
  eq(await page.getAttribute('[data-item="4"] > .attrs a.num', 'href'), 'https://github.com/acme/proj/issues/4', 'the number links to the issue');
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
  await until(async () => polled(fake.log.slice(n0)).length >= 20, 10000, '20 polls');
  const heads = polled(fake.log.slice(n0));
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
    // A poll gets the refusal, not a look at the setup that is still under way. The log has the time between two polls: it
    // is right however busy the machine is.
    let refused = null;
    fake.failFn = (r) => (!refused && isListPoll(r) ? (refused = r, { status: 403, headers: { 'Retry-After': '2' }, body: { message: 'secondary rate limit' } }) : null);
    await until(async () => (await page.textContent('#banner')).includes('paused'), 5000, 'pause banner');
    const next = await until(() => fake.log.slice(fake.log.indexOf(refused) + 1).find(isListPoll), 10000, 'polls again after the wait');
    assert(next.t - refused.t >= 2000, 'no poll while paused: the next after ' + (next.t - refused.t) + ' ms');
    await ctx.close();
  }
});

test('T10c R5.l: the page says in a line or two that GitHub asks it to wait, without the rest of GitHub\'s text', async (b, fake) => {
  seedStates(fake);
  const { page } = await open(b, fake, { poll: 100, viewport: { width: 390, height: 844 } });
  await ready(page);
  fake.failFn = () => ({ status: 403, headers: { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + 1500) },
    body: { message: 'API rate limit exceeded for user ID 1. If you reach out to GitHub Support for help, please include the request ID 0A:1B and timestamp 2026-12-22 21:00:00 UTC. For more on scraping GitHub and how it may affect your rights, please review our Terms of Service (https://docs.github.com/en/site-policy/github-terms/github-terms-of-service)' } });
  await until(async () => (await page.textContent('#banner')).includes('paused'), 5000, 'pause banner');
  const said = await page.textContent('#banner');
  assert(said.endsWith('(API rate limit exceeded for user ID 1).'), said);
});

test('T10b R5.r: GitHub asks to wait while the page looks at the setup: it pauses and says so, and no right is missing', async (b, fake) => {
  seedStates(fake);
  let hit = 0;
  fake.failFn = (r) => (/\/labels$/.test(r.path) && r.method === 'GET' && !hit++ ? { status: 403, headers: { 'Retry-After': '2' }, body: { message: 'secondary rate limit' } } : null);
  const { page } = await open(b, fake, { poll: 100 });
  await until(async () => (await page.textContent('#banner')).includes('paused'), 5000, 'pause banner');
  const n0 = fake.log.length;
  await new Promise((r) => setTimeout(r, 1000));
  eq(fake.log.length, n0, 'no request while paused');
  await until(async () => fake.log.length > n0, 4000, 'polls again after the wait');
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
  eq(await attr(page, 30, 'Answered by'), 'pat-person', 'author shown');
  eq(await attr(page, 31, 'Answered by'), 'pat-person via claude', 'app shown');
  eq(await attr(page, 32, 'Answered by'), 'helper[bot]', 'bot shown');
  eq(JSON.stringify(await items(page, 'problem')), '[33,34]', 'the problems');
  assert((await attr(page, 33, 'Problem')).includes('state se:sent-back does not fit the newest answer comment'), '#33 listed');
  assert((await attr(page, 34, 'Problem')).includes('state se:input-blessed has no answer comment'), '#34 listed');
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
  await until(async () => (await attr(page, 4, 'Answered by')) === 'agent[bot] via claude', 5000, 'shown as the bot\'s, via the app, once a poll confirms it');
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
  eq(await attr(page, 4, 'Answered by'), 'colleague', 'shown as the colleague\'s answer');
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
// The Plan with its list of all issues open: the road stands above it.
async function openPlan(page) { await page.click('#tabs [data-tab="plan"]'); await page.$eval('#plan-all', (d) => { d.open = true; }); await drawn(page); }
async function planRows(page) { return page.$$eval('#plan [data-plan-item]', (els) => els.filter((e) => !e.hidden).map((e) => Number(e.dataset.planItem))); }

test('T16 the plan tab shows every package of the iteration in plan order, with state and filters', async (b, fake) => {
  seedPlan(fake);
  const { page } = await open(b, fake, { poll: 150 });
  await ready(page);
  await openPlan(page);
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
  await until(() => fake.log.slice(-4).every((r) => r.status === 304), 5000, 'only polls are left');
  const rate0 = fake.rateUsed;
  await page.click('#tabs [data-tab="queues"]');
  await openPlan(page);
  eq(fake.rateUsed, rate0, 'switching tabs costs no rate');
});

test('T16b a card parked for a later iteration does not make that iteration the one shown (20 Dec)', async (b, fake) => {
  seedPlan(fake);
  fake.add({ number: 9, title: 'PS2.12 Later', labels: ['se:package', 'se:iter-3', 'se:parked'] });
  const { page } = await open(b, fake, { poll: 150 });
  await ready(page);
  assert((await page.textContent('header .conn')).includes('iteration 2'), 'iteration 2 is shown: ' + await page.textContent('header .conn'));
  await openPlan(page);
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
    queues: ['Waiting for you', 'Being worked on', 'Buffer', 'comment bubble', 'Comment', 'also when the row is folded', 'Send back', 'Plan', 'design output', 'next', 'Park', 'marked "parked"', 'Blocked', 'Problems', 'folded', 'never shows', 'Answer to:', 'BUF03', 'DEP31', 'Versions'],
    problems: ['No connection', 'paused', 'refused', 'Problems', 'It has no issue of the flow', 'has no answer comment', 'two state labels', 'has no estimate_min'],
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

test('R9.a: the file alone in an empty folder opens in standards mode, and asks for no other file', async (b) => {
  const at = path.join(tmp(), 'flow.html');
  fs.copyFileSync(PAGE, at);
  const page = await (await b.newContext()).newPage();
  const asked = [], errors = [];
  page.on('request', (r) => asked.push(r.url()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('file://' + at);
  await page.waitForSelector('#first[open]', { timeout: 5000 });
  eq(await page.evaluate(() => document.compatMode), 'CSS1Compat', 'standards mode');
  eq(JSON.stringify(asked), JSON.stringify(['file://' + at]), 'the file and nothing else');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T19 the page reads on a phone 412 px wide', async (b, fake) => {
  seedStates(fake);
  seedPlan(fake, 100);
  const { devices } = require('playwright');
  const ctx = await b.newContext(devices['Pixel 7']);
  await ctx.addInitScript((p) => { if (!sessionStorage.getItem('preset')) { for (const k in p) localStorage.setItem(k, p[k]); sessionStorage.setItem('preset', '1'); } }, { 'se-flow.token': TOKEN, 'se-flow.repo': 'acme/proj' });
  const page = await ctx.newPage();
  await page.goto(PAGE_URL + hashOf(fake) + '&poll=150');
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
  await openPlan(page);
  await phoneCheck(page, 'plan');
  await page.click('.rd-line', { position: { x: 20, y: 10 } });
  await page.click('.rd-sheet .rd-item[data-road-item] .rd-row');
  await phoneCheck(page, 'plan with its sheet');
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
  assert((await page.textContent(light)).includes('It has no issue of the flow. Is this the right repository?'), 'the light says why: ' + await page.textContent(light));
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
  const { page } = await open(b, fake, { storage: { 'se-flow.repos': 'acme/proj\nacme/obs\nacme/gone\nacme/locked' }, poll: 150 });
  await ready(page);
  const keys = async (q) => page.$$eval('[data-queue="' + q + '"] [data-key]', (els) => els.map((e) => e.dataset.key));
  eq(JSON.stringify(await keys('waiting')), '["acme/proj#4","acme/proj#7","acme/obs#1"]', 'one waiting queue over both');
  assert((await keys('buffer')).includes('acme/obs#2'), 'other repository in the buffer');
  assert((await page.textContent('#repo-errors [data-repo="acme/gone"]')).includes('not found'), 'gone repository named');
  assert((await page.textContent('#repo-errors [data-repo="acme/locked"]')).includes('403'), 'locked repository named');
  eq((await page.$$('#repo-errors [data-repo]')).length, 2, 'only the failed repositories');
  eq(await page.textContent('#banner'), '', 'no global banner');
  // Answer in the other repository: the write goes there.
  await page.click('[data-key="acme/obs#1"] > summary');
  await page.waitForSelector('[data-key="acme/obs#1"] .panel[data-loaded="1"]');
  assert((await page.textContent('[data-key="acme/obs#1"] > .attrs')).includes('acme/obs'), 'the opened row names its repository');
  await page.click('[data-key="acme/obs#1"] button[data-act="bless"]');
  await until(() => fake.issuesOf('acme/obs').get(1).labels.includes('se:input-blessed'), 5000, 'blessed in acme/obs');
  eq(fake.issues.get(1).comments.length, 0, 'nothing written to acme/proj #1');
  await until(async () => (await keys('buffer')).includes('acme/obs#1'), 5000, 'the bless shown');
  // One repository per tick: wait for two full rounds after the write, so the change is paid for.
  const p1 = await polls(page);
  await until(async () => (await polls(page)) >= p1 + 8, 8000, 'two full rounds of polls');
  // Plan: one group per repository, in the order of the setting.
  await openPlan(page);
  eq(JSON.stringify(await page.$$eval('#plan [data-plan-repo]', (g) => g.map((x) => x.dataset.planRepo))), '["acme/proj","acme/obs","acme/gone","acme/locked"]', 'plan groups');
  eq(await page.$$eval('[data-plan-repo="acme/obs"] [data-plan-item]', (r) => r.length), 2, 'obs rows');
  // The Plan reads the finished issues of each once: that is paid for too.
  await until(() => ['proj', 'obs'].every((x) => fake.log.some((r) => r.query.state === 'closed' && r.path === `/repos/acme/${x}/issues` && r.status)), 5000, 'the finished issues of both');
  // Each repository polls with its own ETag; unchanged polls cost nothing.
  const rate0 = fake.rateUsed; const n0 = fake.log.length;
  await until(async () => fake.log.slice(n0).filter((r) => isListPoll(r) && r.path.includes('/acme/obs/')).length >= 3, 5000, 'obs polls');
  const heads = fake.log.slice(n0).filter((r) => isListPoll(r) && r.status === 304);
  assert(heads.some((r) => r.path.includes('/acme/proj/')) && heads.some((r) => r.path.includes('/acme/obs/')), 'both answer 304');
  eq(fake.rateUsed, rate0, 'no rate while unchanged');
  // The gone repository appears: its line goes and its items come.
  fake.add({ repo: 'acme/gone', number: 1, title: 'GO1 Back', labels: ['se:package', 'se:iter-1'] });
  await until(async () => !(await page.$('#repo-errors [data-repo="acme/gone"]')), 10000, 'gone repository recovers, with its turn among four and a read of its own');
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
    const { page, ctx } = await open(b, fake, { hash: hashOf(fake) });
    await ready(page);
    eq(await page.getAttribute('body', 'data-interval-ms'), '10000', 'default 10 s');
    await page.click('#menu > summary');
    await page.click('#menu [data-action="settings"]');
    eq(await page.inputValue('#s-interval'), '10', 'settings show 10');
    await ctx.close();
  }
  for (const r of ['acme/b', 'acme/c', 'acme/d']) fake.add({ repo: r, number: 1, title: 'X1 One', labels: ['se:package', 'se:iter-1'] });
  const { page } = await open(b, fake, { poll: 400, init: recordAsks, storage: { 'se-flow.repos': 'acme/proj\nacme/b\nacme/c\nacme/d' } });
  await ready(page);
  const n0 = fake.log.length, a0 = (await asksOf(page)).length;
  await until(() => fake.log.slice(n0).filter(isListPoll).length >= 17, 20000, '17 polls');
  const heads = fake.log.slice(n0).filter(isListPoll).slice(0, 16);
  const repo = (r) => r.path.split('/').slice(2, 4).join('/');
  const seq = heads.map(repo);
  for (let k = 4; k < seq.length; k++) eq(seq[k], seq[k - 4], 'round robin at ' + k);
  eq(new Set(seq.slice(0, 4)).size, 4, 'each repository once per round');
  const asked = (await asksOf(page)).slice(a0).map((x) => (x.ms === 100 ? 'wait' : x.path && isListPoll(x) ? 'poll' : '')).filter(Boolean);
  const turns = asked.slice(asked.indexOf('wait')).join(' ');
  assert(/^(wait poll ?){15,}(wait)?$/.test(turns), 'a quarter of 400 ms between each two, never two at once: ' + turns);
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
  assert(!(await page.$(PROBLEM + '[data-item="4"]')), 'not a problem while the write runs');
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
  fake.failWrite = { status: 422, body: { message: 'Server Error' } };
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
  await page.goto(PAGE_URL + hashOf(fake) + '&poll=150&view=queues');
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
    eq(await attr(page, n, 'State'), 'design output', 'the waiting item does not say building');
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

test('T28b a line "forward to #<n>: <fix>" goes to the later issue, and the bless stays a plain one; one that cannot go there leaves the text and writes nothing (R5.ad)', async (b, fake) => {
  seedStates(fake);
  const design = WI_BODY.slice(0, WI_BODY.indexOf('\n## Implementation'));
  fake.add({ number: 80, title: 'Later', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: design, blockedBy: [7] });
  const { page, errors } = await open(b, fake, { poll: 60000 });
  await ready(page);
  const bless = '[data-item="7"] button[data-act="bless"]';
  await openItem(page, 7);
  await comment(page, 7, 'forward to #4: a search field');
  await page.click(bless);
  await until(async () => (await page.textContent('body')).includes('#4 is no work item'), 5000, 'the reason');
  await until(async () => await page.inputValue('[data-item="7"] .answer-text') === 'forward to #4: a search field', 5000, 'the text comes back');
  eq(fake.log.filter((r) => ['POST', 'PATCH', 'DELETE'].includes(r.method)).length, 0, 'nothing written');
  await comment(page, 7, 'forward to #80: a search field');
  await page.click(bless);
  await until(() => fake.issues.get(7).labels.includes('se:output-blessed'), 5000, 'blessed');
  const c = fake.issues.get(7).comments.at(-1);
  eq(marker(c).act, 'bless', 'a plain bless');
  assert(c.body.includes('Forwarded to #80: a search field'), 'the answer names it');
  assert(fake.issues.get(80).body.includes('| a search field | Found at the bless of #7. |'), 'the open point');
  eq(JSON.stringify(fake.issues.get(80).labels), '["se:package","se:iter-2","se:wait-input"]', 'its labels stay');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T29 design inputs and design outputs stand under one header; the opened row says which, the design output first', async (b, fake) => {
  seedStates(fake);
  const { page } = await open(b, fake);
  await ready(page);
  eq(JSON.stringify(await items(page, 'waiting')), '[4,7]', 'both');
  eq(JSON.stringify([await attr(page, 4, 'State'), await attr(page, 7, 'State'), await attr(page, 5, 'State'), await attr(page, 8, 'State')]), '["design input","design output","blessed · next","sent back"]', 'the states');
  await openItem(page, 7);
  eq(await page.$eval('[data-item="7"] .ticket', (t) => t.firstElementChild.dataset.section), 'Design output', 'design output first');
  eq(await page.$eval('[data-item="7"] details.fold[data-section="Design input"] > summary', (x) => x.textContent), 'Design input (blessed before)', 'blessed input folded below');
});

test('T30 the buffer stands in the order in which workers get it, the first is next', async (b, fake) => {
  for (const [n, t] of [[1, 'AB1.1 One'], [2, 'AB1.2 Two'], [3, 'AB1.3 Three']]) fake.add({ number: n, title: t, labels: ['se:package', 'se:iter-2', 'se:build'] });
  for (const [n, t] of [[4, 'CD2.10 Later'], [5, 'CD2.2 First'], [6, 'AB9.1 Earliest group']]) fake.add({ number: n, title: t, labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: INPUT_BODY, comments: [{ body: answer('input', 'bless', INPUT_BODY) }] });
  fake.add({ number: 7, title: 'AA1 Ready', labels: ['se:package', 'se:iter-2'] });
  const { page } = await open(b, fake, { poll: 150 });
  await ready(page);
  eq(JSON.stringify(await items(page, 'buffer')), '[4,5,6,7]', 'as `pull` gives them');
  eq(await attr(page, 4, 'State'), 'blessed · next', 'first is next');
  eq(await attr(page, 5, 'State'), 'blessed', 'only the first');
  eq((await page.textContent('[data-queue="buffer"] > summary .name')).trim(), 'Buffer', 'no building n of m (DEC-U69)');
  // The setting "Workers" did nothing: the limit of the runs is max_workers of the project's settings.
  eq(await page.$('#s-workers'), null, 'no worker limit in the settings');
  assert(!(await page.textContent('#agents-text')).includes('worker limit'), 'and the page tells the agents of none');
});

test('T31a a card with more than 100 comments shows each new reply, and reads the pages in between', async (b, fake) => {
  const many = Array.from({ length: 230 }, (_, k) => ({ body: 'Remark ' + k + '.', user: { login: 'worker-a', type: 'User' } }));
  many[150] = { body: answer('input', 'send-back', INPUT_BODY) + '\n\nWhy?' };
  fake.add({ number: 60, title: 'AA1 Long talk', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY, comments: many });
  const { page } = await open(b, fake);
  await ready(page);
  await openItem(page, 60);
  const newest = async () => (await page.$$eval('[data-item="60"] .replies .reply-body', (els) => els.map((e) => e.textContent.trim())))[0];
  eq(await newest(), 'Remark 229.', 'the newest reply');
  fake.change(60, (i) => { i.comments.push(fake.mkComment({ body: 'The new reply.' })); });
  // The row the person reads stays as it is; opened again, it has the new reply.
  const again = async () => { for (let k = 0; k < 2; k++) await page.click('[data-item="60"] .fold-btn'); return (await newest()) === 'The new reply.'; };
  await until(again, 9000, 'the reply that came since');
});

test('T31e a draw asks for the iteration once for each repository, not once for each card, and draws the plan only where it shows (R5.i)', async (b, fake) => {
  for (let n = 1; n <= 60; n++) fake.add({ number: n, title: 'AA' + n + ' One', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  const { page } = await open(b, fake, { view: 'queues' });
  await ready(page);
  await page.evaluate(() => { window.asked = 0; const get = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { if (k === 'se-flow.iter') window.asked += 1; return get.call(this, k); }; });
  fake.change(1, (i) => { i.title = 'AA1 Changed'; });
  await until(async () => /Changed/.test(await page.textContent('[data-item="1"]')), 3000, 'the change is drawn');
  const asked = await page.evaluate(() => window.asked);
  assert(asked > 0 && asked < 30, 'asked ' + asked + ' times');
  eq(await page.$$eval('#plan-list .plan-row', (l) => l.length), 0, 'the hidden plan');
  await openPlan(page);
  eq(await page.$$eval('#plan-list .plan-row', (l) => l.length), 60, 'the plan');
});

test('T31f a card that closes while the list is read page by page hides no other card (R5.i)', async (b, fake) => {
  for (let n = 1; n <= 130; n++) fake.add({ number: n, title: 'AA' + n + ' One', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  const { page } = await open(b, fake, { list: 4000 });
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

test('T31d a card that waits is hidden by no iteration that the person did not set; one they set hides it (R5.d)', async (b, fake) => {
  const wait = (iter) => ['se:package', 'se:wait-input'].concat(iter ? ['se:iter-' + iter] : []);
  for (const [n, iter] of [[1, 2], [2, 1], [3, 0]]) fake.add({ number: n, title: 'AA' + n + ' Bless me', labels: wait(iter), body: INPUT_BODY });
  fake.add({ number: 4, title: 'AA4 Old and ready', labels: ['se:package', 'se:iter-1'] });
  const { page, ctx } = await open(b, fake);
  await ready(page);
  eq(JSON.stringify(await items(page, 'waiting')), '[1,2,3]', 'every card that waits');
  eq(await count(page, 'buffer'), 0, 'the rest is of the newest iteration');
  await page.click('[data-tab="mvp"]');
  eq((await swDeck(page)).split(',').sort().join(), '1,2,3', 'MVP');
  await ctx.close();
  const { page: p2 } = await open(b, fake, { storage: { 'se-flow.iter': '2' } });
  await ready(p2);
  eq(JSON.stringify(await items(p2, 'waiting')), '[1]', 'the iteration the person set');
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
  const { page, ctx } = await open(b, fake);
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
  await openItem(page, 60);
  const head = await page.textContent('[data-item="60"] .replies .replies-head');
  eq(head, 'Answer to: Why two tabs?', 'the head names the note');
  eq(await page.isVisible('[data-item="60"] .reply-body'), false, 'folded');
  await page.click('[data-item="60"] .replies-head');
  eq(await page.isVisible('[data-item="60"] .reply-body'), true, 'open');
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
test('T32 estimates: calibrated silently from the file in Git; no text about it', async (b, fake) => {
  fake.files.set('acme/proj@:.se/calibration.yaml', CAL([[30, 60], [20, 20], [10, 30]]));
  fake.add({ number: 4, title: 'BB1.1 Building', labels: ['se:package', 'se:iter-2', 'se:build'], body: FM(30), events: [{ event: 'labeled', label: 'se:build', at: iso(Date.now() - 20 * 60e3) }] });
  for (const [n, t, e] of [[6, 'CC1.1 Small', 15], [7, 'CC1.2 Big', 45]])
    fake.add({ number: n, title: t, labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: FM(e), comments: [{ body: answer('input', 'bless', FM(e)) }] });
  const { page, ctx } = await open(b, fake, { poll: 300 });
  await ready(page);
  // Factor 2.0 (the median of 2, 1 and 3). #6 shows 30 min, #7 90 min (CP1.9).
  await until(async () => (await attr(page, 6, 'Time')) === '30 min', 5000, 'factor');
  assert((await attr(page, 7, 'Time')) === '1 h 30 min', 'item: hours and minutes');
  const view = await page.textContent('#view-queues');
  assert(!/without estimate|alibrat|target|left|workers/i.test(view), 'no detail text: ' + view.slice(0, 300));
  eq(fake.log.filter((r) => r.method !== 'GET').length, 0, 'nothing written to GitHub');
  // A reload asks the file with its ETag; no events are read for the times (CP1.9).
  const reads = fake.eventReads;
  await page.reload();
  await ready(page);
  await until(async () => (await attr(page, 6, 'Time')) === '30 min', 5000, 'factor after reload');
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
  await until(async () => (await attr(page, 6, 'Time')) === '15 min', 5000, 'factor 1');
  assert(!/alibrat/i.test(await page.textContent('#view-queues')), 'no calibration text');
});

const VERSIONS = H(2, 'Versions') + '<table><thead><tr><th>Version</th><th>Date</th><th>Event</th><th>What changed</th></tr></thead><tbody>' +
  '<tr><td>v1</td><td>2026-12-01</td><td>Initial version</td><td>Design input written.</td></tr>' +
  '<tr><td>v2</td><td>2026-12-03</td><td>Changed after send-back</td><td>One tab now.</td></tr></tbody></table>';

test('T34 the versions are a table, newest first: the number and the first six words, with the person\'s actions; a row opens to all of it (CP1.18)', async (b, fake) => {
  const table = VERSIONS.replace('One tab now.', 'One tab now, and the second one is gone for good.');
  fake.add({ number: 70, title: 'AB7 Versioned', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: BODY_X,
    body_html: table + H(2, 'For the person') + '<ol><li>Summary line.</li></ol>' + H(2, 'Decisions') + '<p>Folded.</p>',
    comments: [{ body: answer('input', 'send-back', 'x') + '\n\nWhy two tabs? Use one. More words.', created_at: '2026-12-02T09:00:00Z' }] });
  fake.issues.get(70).comments[0].created_at = '2026-12-02T09:00:00Z';
  const { page } = await open(b, fake);
  await ready(page);
  await openItem(page, 70);
  const at = '[data-item="70"] .versions ';
  assert((await page.$eval('[data-item="70"] .ticket', (t) => t.firstElementChild.className)).includes('versions'), 'versions first');
  eq(await page.$$eval('[data-item="70"] details.fold[data-section="Versions"]', (x) => x.length), 0, 'never folded');
  eq(JSON.stringify(await page.$$eval(at + 'thead th', (x) => x.map((y) => y.textContent))), '["Version","What changed"]', 'the columns');
  eq(JSON.stringify(await page.$$eval(at + '.version-row', (r) => r.map((x) => [...x.children].map((c) => c.textContent).join(' | ')))),
    '["v2 | One tab now, and the second…","Your action | Sent back","v1 | Design input written."]', 'newest first, one short line each');
  eq(await page.$$eval(at + '.version-more', (r) => r.filter((x) => !x.hidden).length), 0, 'each row is folded');
  for (const n of [1, 2]) await page.click(at + '.version-row:nth-of-type(' + (2 * n - 1) + ') button');
  eq(JSON.stringify(await page.$$eval(at + '.version-more:not([hidden]) dl', (r) => r.map((x) => [...x.children].map((c) => c.textContent).join('|')))),
    '["Date|2026-12-03|Event|Changed after send-back|What changed|One tab now, and the second one is gone for good.","Date|2026-12-02|Event|Sent back|Your note|Why two tabs? Use one. More words."]', 'all of it');
  await page.click(at + '.version-row button');
  eq(await page.$$eval(at + '.version-more', (r) => r.filter((x) => !x.hidden).length), 1, 'and folded again');
  assert((await page.textContent('[data-item="70"] .summary')).includes('Summary line.'), 'For the person still found');
  assert(!(await page.textContent('[data-item="70"] .summary')).includes('Design input written'), 'summary skips the versions');
});

test('R5.f: a yes to a design stands between the design and the build, though all are of one day (se-sandbox#47)', async (b, fake) => {
  const day = '2026-12-22', [A, B] = ['session:session_01HPuFoG31tDyEVeeG4tUjmx', 'session:session_01HPuFoHtrnwCciq6MQ7m2XE'];
  const table = H(2, 'Versions') + '<table><thead><tr><th>Version</th><th>Date</th><th>Event</th><th>By</th><th>What changed</th></tr></thead><tbody>' +
    [['v1', day, 'Card', '', 'Initial version.'], ['v2', day, 'Design', A, 'The Design chapter.'], ['v3', day, 'Build', B, 'Moved the tests.']]
      .map((r) => '<tr>' + r.map((c) => '<td>' + c + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
  const said = [['14:49:59', 'Claimed by a worker session (design).\n\n<!-- flow:claim {"owner":"' + A + '"} -->'], ['14:50:33', 'Handed in (wait-input).\n\n<!-- flow:tool -->'],
    ['14:56:10', answer('input', 'bless', 'x') + '\n**Blessed** (design input)\n'], ['14:57:33', 'Claimed by a worker session (build).\n\n<!-- flow:claim {"owner":"' + B + '"} -->'], ['14:58:29', 'Handed in (wait-output).\n\n<!-- flow:tool -->']];
  fake.add({ number: 47, title: 'GR2.2 The tests', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: BODY_X, body_html: table + H(2, 'For the person') + '<ol><li>Summary line.</li></ol>',
    comments: said.map(([, body]) => ({ body })) });
  fake.issues.get(47).comments.forEach((c, n) => { c.created_at = day + 'T' + said[n][0] + 'Z'; });
  const { page } = await open(b, fake);
  await ready(page);
  await openItem(page, 47);
  eq(JSON.stringify(await page.$$eval('[data-item="47"] .version-row', (r) => r.map((x) => [...x.children].map((c) => c.textContent).join(' | ')))),
    '["v3 | Moved the tests.","Your action | Blessed","v2 | The Design chapter.","v1 | Initial version."]', 'newest first');
});

// What a session enters with the person's token, as records of src/template/bless.js have it.
const entered = (tab, act, body, more = {}) => '<!-- se:answer ' + JSON.stringify({ v: 1, tab, act, by: 'session', body_sha256: sha256(body), ...more }) + ' -->\n**' + (act === 'bless' ? 'Blessed' : 'Sent back') + '** (design ' + tab + ')\n\n';
test('R5.f: an answer that a session entered says so in the versions, and the row opens to its words; at 360 px no row runs over the edge', async (b, fake) => {
  const words = 'Asked about this issue, they said: "in general it is okay, so please do it".';
  fake.add({ number: 70, title: 'AB7 Versioned', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: BODY_X, body_html: VERSIONS + H(2, 'For the person') + '<ol><li>Summary line.</li></ol>',
    comments: [{ body: entered('input', 'send-back', 'x') + 'They said "another way".' }, { body: answer('input', 'bless', 'y') + '\n\nMine.' }, { body: entered('input', 'bless', 'y') + words }] });
  fake.issues.get(70).comments.forEach((c, n) => { c.created_at = '2026-12-0' + [2, 4, 5][n] + 'T09:00:00Z'; });
  const { page } = await open(b, fake, { viewport: { width: 360, height: 800 } });
  await ready(page);
  await openItem(page, 70);
  const at = '[data-item="70"] .versions ';
  eq(JSON.stringify(await page.$$eval(at + '.version-row', (r) => r.map((x) => [...x.children].map((c) => c.textContent).join(' | ')))),
    '["Entered by a session for you | Blessed","Your action | Blessed","v2 | One tab now.","Entered by a session for you | Sent back","v1 | Design input written."]', 'who entered each');
  await page.click(at + '.version-row button');
  const more = await page.textContent(at + '.version-more:not([hidden]) dl');
  assert(more.includes(words) && !more.includes('Your note'), 'its words, and no note of the person: ' + more);
  const over = await page.$$eval(at + ':is(table, th, td, button)', (l) => l.filter((e) => e.checkVisibility() && (e.getBoundingClientRect().right > innerWidth || (e.tagName !== 'BUTTON' && e.scrollWidth > e.clientWidth + 1))).map((e) => e.textContent.slice(0, 40)));
  eq(JSON.stringify(over), '[]', 'nothing over the edge');
  if (process.env.SHOTS) await page.locator('[data-item="70"] .versions').screenshot({ path: process.env.SHOTS + '/entered.png' });
});

test('R5.f: the answer of an opened row, and the last answer on a line, say that a session entered them', async (b, fake) => {
  const said = entered('output', 'send-back', WI_BODY, { lines: { M1: 'send-back' }, notes: { M1: 'Reach the errors.' } }) + 'They said "not like this".';
  fake.add({ number: 5, title: 'AB5 Back', labels: ['se:package', 'se:iter-2', 'se:sent-back'], body: WI_BODY, comments: [{ body: said }] });
  fake.add({ number: 6, title: 'AB6 Here', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: WI_BODY, comments: [{ body: said }] });
  const { page } = await open(b, fake, { viewport: { width: 360, height: 800 } });
  await ready(page);
  await openItem(page, 6);
  eq(await page.textContent('[data-item="6"] details.ln[data-line="M1"] .last-answer'), 'Entered by a session for you: Sent back — Reach the errors.', 'the line');
  await page.click('[data-item="5"] > summary');
  await page.waitForSelector('[data-item="5"] [data-your-answer]', { timeout: 5000 });
  const t = await page.textContent('[data-item="5"] [data-your-answer]');
  assert(t.startsWith('Entered by a session for you: Sent back') && t.includes('not like this'), 'the row: ' + t);
  eq(JSON.stringify(await sideways(page)), '[]', 'no sideways scroll at 360 px');
});

test('T106 se-flow #27: a version row names its author, from the column By, or Model in an older table; a table with neither still reads', async (b, fake) => {
  const withModel = H(2, 'Versions') + '<table><thead><tr><th>Version</th><th>Date</th><th>Event</th><th>Model</th><th>What changed</th></tr></thead><tbody>' +
    '<tr><td>v1</td><td>2026-12-01</td><td>Initial version</td><td></td><td>Design input written.</td></tr>' +
    '<tr><td>v2</td><td>2026-12-21</td><td>Build</td><td>sonnet</td><td>Built it.</td></tr></tbody></table>';
  fake.add({ number: 71, title: 'AB8 Modelled', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: BODY_X,
    body_html: withModel + H(2, 'For the person') + '<ol><li>Summary line.</li></ol>' });
  fake.add({ number: 70, title: 'AB7 Versioned', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: BODY_X,
    body_html: VERSIONS + H(2, 'For the person') + '<ol><li>Summary line.</li></ol>' });
  fake.add({ number: 72, title: 'AB9 By', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: BODY_X, body_html: withModel.replace('Model', 'By') + H(2, 'For the person') + '<ol><li>Summary line.</li></ol>' });
  const { page, errors } = await open(b, fake);
  await ready(page);
  const who = async (n) => { await openItem(page, n); return page.$eval('[data-item="' + n + '"] .version-more dl', (d) => { const at = [...d.children].findIndex((x) => x.textContent === 'By'); return at < 0 ? '' : d.children[at + 1].textContent; }); };
  eq(await who(71), 'sonnet', 'the model');
  eq(await who(72), 'sonnet', 'the column By');
  eq(await who(70), '', 'an old table');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T35 what waits on a card: Buffer and Dependencies in its opened row, BUFnn and DEPnn in the plan; read only where needed', async (b, fake) => {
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
  const both = async (q) => (await attr(page, q, 'Buffer')) + ' ' + (await attr(page, q, 'Dependencies'));
  await until(async () => (await both('1"][data-repo="acme/proj')) === '2 4', 5000, 'the attributes of #1');
  eq(await both('1"][data-repo="acme/other'), '1 1', 'cross-repository');
  await openPlan(page);
  eq(await tags('#plan [data-key="acme/proj#1"]'), 'BUF02 DEP04', 'plan: #1');
  eq(await tags('#plan [data-key="acme/proj#3"]'), 'BUF01 DEP01', 'plan: #3');
  eq(await tags('#plan [data-key="acme/proj#2"]'), 'BUF00 DEP02', 'plan: #2');
  assert(await page.$eval('#plan [data-key="acme/proj#2"] .buf', (x) => x.classList.contains('zero')), 'zero dimmed');
  // The answer of #1 names three of the five that wait.
  const linkReads = () => (fake.depReads || 0) + (fake.blockingReads || 0);
  eq(linkReads(), 4, 'links read only as far as they are needed');
  // A change to one issue re-reads only that issue's dependencies.
  const r0 = linkReads();
  fake.change(4, (i) => { i.blockedBy = [3, 2]; });
  await until(async () => (await tags('#plan [data-key="acme/proj#2"]')) === 'BUF00 DEP02', 3000, 'still');
  await until(() => linkReads() > r0, 3000, 'one re-read');
  await new Promise((r) => setTimeout(r, 600));
  eq(linkReads() - r0, 1, 'only the changed issue');
  await page.click('#tabs [data-tab="queues"]');
  await page.setViewportSize({ width: 412, height: 900 });
  await phoneCheck(page, 'queues with flow tags');
});

test('T36 a reload draws the saved state at once; the marks stay grey until each repository answers 304', async (b, fake) => {
  seedStates(fake);
  fake.add({ repo: 'acme/obs', number: 1, title: 'OB1 Other', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  const { page } = await open(b, fake, { poll: 60000, storage: { 'se-flow.repos': 'acme/proj\nacme/obs' } });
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
  eq(JSON.stringify(await items(page, 'waiting')), '[4,7,1]', 'queues from the saved state');
  eq(fake.log.slice(n0).filter((r) => r.path.endsWith('/issues')).length <= 2, true, 'drawn before GitHub answered');
  // The marks are the only sign of an old state: grey until confirmed; no banner, no text.
  eq(await page.getAttribute('body', 'data-conn'), 'idle', 'grey while checking');
  eq(JSON.stringify(await page.$$eval('#where .conn', (cs) => cs.map((c) => c.dataset.state))), '["checking","checking"]', 'repository marks grey');
  eq((await page.textContent('#banner')).trim(), '', 'no banner');
  go();
  await page.waitForSelector('body[data-conn="live"]', { timeout: 5000 });
  await until(async () => JSON.stringify(await page.$$eval('#where .conn', (cs) => cs.map((c) => c.dataset.state))) === '["ok","ok"]', 5000, 'marks in colour');
  const lists = fake.log.slice(n0).filter((r) => r.path.endsWith('/issues')), reqs = lists.filter((r) => r.query.labels !== 'se:milestone');
  assert(lists.length <= 4 && lists.every((r) => r.status === 304), 'the milestones too have not changed');
  eq(reqs.length, 2, 'only two issue requests: ' + reqs.map((r) => r.path + '?' + new URLSearchParams(r.query)).join(' '));
  assert(reqs.every((r) => isListPoll(r) && r.status === 304 && r.inm), 'two asks for changes with If-None-Match, both 304');
  // A changed issue: one since read; its comments are asked with their ETag.
  const n2 = fake.log.length;
  fake.change(5, (i) => { i.title = 'Blessed input, new title'; });
  await page.reload();
  await until(async () => (await page.textContent('[data-item="5"] .title')) === 'Blessed input, new title', 5000, 'change read');
  // The page saves once it has read all that changed.
  await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'saved again');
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
  // The last row of a header: the next header takes its place.
  await openItem(page, 12);
  await page.$eval('[data-item="12"] button[data-act="bless"]', (x) => x.scrollIntoView({ block: 'end' }));
  const z0 = Math.max(0, await page.$eval('[data-item="12"]', (x) => x.getBoundingClientRect().top));
  go = fake.hold();
  await page.click('[data-item="12"] button[data-act="bless"]');
  await until(async () => !(await items(page, 'waiting')).includes(12), 5000, 'blessed item left at once');
  const zw = await page.$eval('[data-queue="buffer"]', (x) => x.getBoundingClientRect().top);
  assert(Math.abs(zw - z0) <= 2, 'the queue after it takes its place: ' + zw + ' vs ' + z0);
  go();
  // A row in the buffer shows the person's answer and the ticket, not only the state.
  await until(() => fake.issues.get(12).labels.includes('se:input-blessed'), 10000, 'bless done');
  await page.click('#menu > summary');
  await page.click('#menu [data-action="refresh"]');
  // The read empties the lists and fills them again, and a row opened in between folds: wait for its end.
  await ready(page);
  assert((await items(page, 'buffer')).includes(5), 'still in the buffer after a read');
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
  eq(await attr(page, 2, 'State'), 'design input', 'no stale state');
});

// The detail requests of one start: comments, links and events, with the issue number.
const DETAIL = /\/issues\/(\d+)\/(comments|events|dependencies)/;

test('T39 a start reads in the order of the queues: connection, open items, details of waiting, working, buffer; nothing closed', async (b, fake) => {
  seedStates(fake);
  fake.add({ number: 20, title: 'Building with estimate', labels: ['se:package', 'se:iter-2', 'se:build'], body: FM(30), events: [{ event: 'labeled', label: 'se:build', at: iso(Date.now() - 5 * 60e3) }] });
  fake.add({ number: 22, title: 'Blessed with estimate', labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: FM(10), comments: [{ body: answer('input', 'bless', FM(10)) }] });
  fake.add({ number: 21, title: 'Merged with estimate', state: 'closed', labels: ['se:package', 'se:iter-2'], body: FM(10), events: [{ event: 'labeled', label: 'se:build', at: iso(Date.now() - 60 * 60e3) }, { event: 'labeled', label: 'se:wait-output', at: iso(Date.now() - 40 * 60e3) }] });
  // A card without a comment needs no request for its comments: these two have one.
  for (const n of [4, 7]) fake.issues.get(n).comments.push(fake.mkComment({ body: 'Handed in.' }));
  // Every detail answer takes a while, so those that run at once are seen together: most is the largest number of them.
  let running = 0, most = 0;
  fake.delayFn = (r) => {
    if (!DETAIL.test(r.path)) return 0;
    most = Math.max(most, running += 1);
    return new Promise((ok) => setTimeout(() => { running -= 1; ok(); }, 150));
  };
  const { page } = await open(b, fake, { poll: 60000, init: recordAsks });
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
  // The builds (#6, #20) are not read: the times need no label events (CP1.9). With #22 there are more than five.
  // The links come after the comments, those first that most cards wait for.
  const RANK = { 4: 0, 7: 0, 5: 2, 8: 2, 2: 2, 22: 2 };
  const asks = (await asksOf(page)).filter((x) => x.path && DETAIL.test(x.path)), isLink = (x) => x.path.includes('/dependencies/');
  assert(asks.every((x, n) => !n || isLink(x) || !isLink(asks[n - 1])), 'the comments before the links');
  const all = asks.map((x) => Number(DETAIL.exec(x.path)[1])), d = asks.filter((x) => !isLink(x)).map((x) => Number(DETAIL.exec(x.path)[1]));
  eq(JSON.stringify([...all].sort((x, y) => x - y)), JSON.stringify(Object.keys(RANK).map(Number).sort((x, y) => x - y)), 'the detail requests');
  assert(most <= 5, 'at most 5 at once: ' + most);
  assert(d.every((n, k) => !k || RANK[d[k - 1]] <= RANK[n]), 'queue order: ' + d);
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
  eq(await page.textContent('#where .conn[data-repo="acme/proj"] .why'), 'Not read yet.', 'the list of repositories: GitHub answers, and nothing is read');
  eq((await page.$$('[data-item]')).length, 0, 'connection mark before any item');
  // No header before its first card, and no "nothing": the list only says that the page reads.
  eq((await page.innerText('#queues')).replace(/\s+/g, ' ').trim(), 'Rank↑ Issue % Group Answer ☷ Reading…', 'the list before the first page');
  // Page 1 (25 items) is drawn while page 2 is still on its way.
  release('first page');
  await until(async () => (await count(page, 'buffer')) > 0, 5000, 'first page drawn');
  const c1 = await count(page, 'buffer');
  assert(await page.$('body[data-loading="1"]') && !(await page.$('body[data-ready]')), 'drawn while the read runs');
  assert(c1 <= 25, 'first page only: ' + c1);
  eq(await page.textContent('[data-queue="buffer"] .count'), c1 + '+', 'and more to come');
  release('later pages');
  await until(async () => (await count(page, 'buffer')) === 120, 5000, 'every page drawn, the answered items not yet');
  // Then the answered items fill in one by one.
  for (let n = 201; n <= 206; n++) {
    release('comments ' + n);
    await until(async () => (await count(page, 'buffer')) === 120 + (n - 200), 5000, 'item ' + n + ' drawn');
  }
  await page.waitForSelector('body[data-ready="1"]');
  eq(await page.textContent('[data-queue="buffer"] .count'), '126', 'all in the buffer');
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
  eq(await page.$(PROBLEM + '[data-item]'), null, 'not shown as a problem');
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

test('T43 blocked items and items without an estimate are not in the buffer', async (b, fake) => {
  // Factor 1 (no finished builds). Builds: AA1 60, AA2 30. The build's age does not count (CP1.9).
  fake.add({ number: 1, title: 'AA1 Build one', labels: ['se:package', 'se:iter-2', 'se:build'], body: FM(60), events: [{ event: 'labeled', label: 'se:build', at: iso(Date.now() - 20 * 60e3) }] });
  fake.add({ number: 2, title: 'AA2 Build two', labels: ['se:package', 'se:iter-2', 'se:build'], body: FM(30), events: [{ event: 'labeled', label: 'se:build', at: iso(Date.now()) }] });
  // Blessed, in plan order: CC1 30; CC2 80 after AA1; CC3 20; CC4 40 after CC1; CC5 40; CC6 without estimate.
  const bl = (n, title, est, blockedBy) => fake.add({ number: n, title, labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: FM(est), blockedBy, comments: [{ body: answer('input', 'bless', FM(est)) }] });
  bl(11, 'CC1 One', 30); bl(12, 'CC2 Two', 80, [1]); bl(13, 'CC3 Three', 20); bl(14, 'CC4 Four', 40, [11]); bl(15, 'CC5 Five', 40); bl(16, 'CC6 Six', null);
  // CC6 has no estimate: a problem, not in a queue (DEC-U68).
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  // CC2 and CC4 have an open blocker: under Blocked, not in the buffer (DEC-U70).
  eq(JSON.stringify(await items(page, 'buffer')), '[11,13,15]', 'the buffer');
  assert(!/without estimate/.test(await page.textContent('#view-queues')), 'no text about the item without estimate');
  eq(JSON.stringify(await items(page, 'problem')), '[16]', 'a problem instead');
  assert((await attr(page, 16, 'Problem')).includes('has no estimate_min'), 'its reason');
  eq(await page.getAttribute('#footer', 'data-blocked'), '2', 'CC2 and CC4 blocked');
  for (const n of [1, 2]) fake.change(n, (i) => { i.state = 'closed'; });
  for (const n of [11, 12, 13, 14, 15, 16]) fake.change(n, (i) => { i.labels = ['se:package', 'se:iter-2', 'se:build']; });
  await page.click('#menu > summary');
  await page.click('#menu [data-action="refresh"]');
  await ready(page);
  eq(await count(page, 'buffer'), 0, 'buffer empty');
});

// ---------- CP1.3: park, numbers-only heads, writer check ----------
const EST = (est, rest) => '---\nid: X\n' + (est != null ? 'estimate_min: ' + est + '\n' : '') + '---\n' + (rest || '# T\n\n## For the person\n\n- x\n');
const IN_EST = (est) => EST(est, INPUT_BODY.replace(/^---[\s\S]*?---\n/, ''));
const NO_EST = (body) => body.replace(/^estimate_min: .*\n/m, '');
const OUT_EST = (est) => EST(est, OUTPUT_BODY.replace(/^---[\s\S]*?---\n/, ''));
const INTEGRATOR = 'Accepted by the integrator (DEC-U76): went to plan, no deviation.';
function runCheck(args, input) {
  const { spawnSync } = require('child_process');
  // se-flow: `node flow.html check <issue> --comments <comments>` in place of SE's check.cjs <issue> [<comments>].
  const a = ['check', args[0]].concat(args[1] ? ['--comments', args[1]] : []);
  return spawnSync(process.execPath, [PAGE, ...a], { input, encoding: 'utf8' });
}

test('T54 the design output: only the heading "## Design output" is read, and the page says "Design output"', async (b, fake) => {
  fake.add({ number: 1, title: 'AA1 Old heading', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: '---\nestimate_min: 10\n---\n' + INPUT_BODY.replace(/^---[\s\S]*?---\n/, '') + '## Output\n\n### For the person\n\n- Old form.\n' });
  fake.add({ number: 2, title: 'AA2 New heading', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: OUTPUT_BODY });
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await openItem(page, 1);
  assert((await page.textContent('[data-item="1"] .panel')).includes('No summary: this design output'), 'old heading not read: ' + (await page.textContent('[data-item="1"] .panel')).slice(0, 120));
  await openItem(page, 2);
  eq(await attr(page, 2, 'State'), 'design output', 'says output');
  await page.click('[data-item="2"] button[data-act="bless"]');
  await until(() => fake.issues.get(2).comments.length === 1, 3000, 'accepted');
  const c = fake.issues.get(2).comments[0].body;
  assert(c.includes('**Blessed** (design output)') && c.includes('"tab":"output"'), 'comment says design output; the tab field stays: ' + c);
});

test('T44 park: a waiting item goes to the end by a label, with the mark "parked", and back; no comment; the agents see no change', async (b, fake) => {
  fake.add({ number: 1, title: 'AA1 Input', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: IN_EST(30) });
  fake.add({ number: 2, title: 'AA2 Output', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: OUT_EST(20) });
  fake.add({ number: 3, title: 'AA3 Parked on the phone', labels: ['se:package', 'se:iter-2', 'se:wait-input', 'se:parked'], body: IN_EST(10) });
  const { page } = await open(b, fake, { poll: 200 });
  await ready(page);
  eq(JSON.stringify(await items(page, 'waiting')), '[2,1,3]', 'the parked one last, though its estimate is the shortest');
  eq(JSON.stringify(await parkedIn(page)), '[3]', 'the label from another device parks it here too');
  eq(await count(page, 'waiting'), 3, 'the agents still wait for a parked item');
  await openItem(page, 1);
  const acts = await page.$$eval('[data-item="1"] .buttons button', (bs) => bs.map((x) => x.dataset.act));
  eq(JSON.stringify(acts), '["bless","send-back","park","comment"]', 'Park next to Bless and Send back');
  const n0 = fake.log.length;
  await page.click('[data-item="1"] button[data-act="park"]');
  await until(async () => JSON.stringify(await parkedIn(page)) === '[3,1]', 3000, 'parked at once');
  eq(JSON.stringify(await items(page, 'waiting')), '[2,3,1]', 'at the end');
  await until(() => fake.issues.get(1).labels.includes('se:parked'), 3000, 'label written');
  const writes = fake.log.slice(n0).filter((r) => r.method !== 'GET');
  eq(JSON.stringify(writes.map((r) => r.method + ' ' + r.path)), '["POST /repos/acme/proj/issues/1/labels"]', 'one label write, no comment');
  eq(fake.issues.get(1).comments.length, 0, 'no comment');
  assert(fake.issues.get(1).labels.includes('se:wait-input'), 'state label unchanged');
  await new Promise((r) => setTimeout(r, 500));
  eq(JSON.stringify(await parkedIn(page)), '[3,1]', 'stays parked after the poll');
  await openItem(page, 3);
  const acts3 = await page.$$eval('[data-item="3"] .buttons button', (bs) => bs.map((x) => x.dataset.act));
  eq(JSON.stringify(acts3), '["bless","send-back","unpark","comment"]', 'Unpark on a parked item');
  await page.click('[data-item="3"] button[data-act="unpark"]');
  await until(async () => JSON.stringify(await parkedIn(page)) === '[1]', 3000, 'back in its place');
  await until(() => !fake.issues.get(3).labels.includes('se:parked'), 3000, 'label removed');
  // An answer to a parked item removes the park label too. Park folds the row (CP1.5); it now has Unpark.
  eq(await page.$eval('[data-item="1"]', (d) => d.open), false, 'folded after the move');
  await until(async () => (await page.$$eval('[data-item="1"] .buttons button', (bs) => bs.map((x) => x.dataset.act))).includes('unpark'), 3000, 'buttons drawn again');
  await page.click('[data-item="1"] button[data-act="bless"]');
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed') && !fake.issues.get(1).labels.includes('se:parked'), 3000, 'blessed and unparked');
});

test('T45 a queue head is its name and its count; the time of a card is in its opened row: minutes, hours and minutes, days and hours', async (b, fake) => {
  fake.add({ number: 1, title: 'AA1 In', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: IN_EST(45) });
  fake.add({ number: 2, title: 'AA2 Out', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: OUT_EST(155) });
  fake.add({ number: 3, title: 'BB1 Build', labels: ['se:package', 'se:iter-2', 'se:build'], body: EST(40), events: [{ event: 'labeled', label: 'se:build', at: iso(Date.now()) }] });
  fake.add({ number: 4, title: 'CC1 Blessed', labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: EST(3000), comments: [{ body: answer('input', 'bless', EST(3000)) }] });
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await until(async () => (await count(page, 'buffer')) === 1, 5000, 'the blessed card');
  eq(JSON.stringify([await attr(page, 3, 'Time'), await attr(page, 2, 'Time'), await attr(page, 4, 'Time')]), '["40 min","2 h 35 min","2 d 2 h"]', 'times');
  const head = await page.$eval('[data-queue="waiting"] > summary', (s) => s.innerText.replace(/\s+/g, ' ').trim());
  eq(head, 'Waiting for you 2', 'its name and its count');
  eq((await page.$eval('[data-queue="buffer"] > summary', (s) => s.innerText.replace(/\s+/g, ' ').trim())), 'Buffer 1 0 done in the last hour', 'no building n of m');
  assert(!/about/.test(await page.textContent('#view-queues')), 'no "about"');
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
  eq(JSON.stringify(await items(page, 'problem')), '[1,2,3]', 'three problems');
  for (const n of [1, 2, 3]) assert((await attr(page, n, 'Problem')).includes('has no estimate_min'), 'named: ' + n);
  eq(JSON.stringify(await items(page, 'buffer')), '[4]', 'only the item with an estimate in a queue');
  eq(await count(page, 'waiting'), 0, 'the input without an estimate is not offered');
  assert(!fake.log.some((r) => /\/issues\/(5|6)\//.test(r.path)), 'nothing read about accepted or done items');
});

test('T47 writer check: check.cjs runs the page\'s own item checks on one issue; a failing write is refused', async (b, fake) => {
  const fs2 = require('fs');
  const os = require('os');
  const dir = tmp();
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
  const pageBad = new Set(await items(page, 'problem'));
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
  // Unchanged polls are 304 and cost no rate, once the look at the setup is over too.
  await until(() => fake.log.slice(-4).every((r) => r.status === 304), 5000, 'only polls are left');
  const rate0 = fake.rateUsed;
  const n0 = fake.log.length;
  await until(() => polled(fake.log.slice(n0)).length >= 4, 5000, 'list polls');
  assert(polled(fake.log.slice(n0)).every((r) => r.inm && r.status === 304), 'list polls with If-None-Match, 304');
  eq(fake.rateUsed, rate0, 'rate unchanged');
  // A link that goes away while the page is closed shows after a reload.
  const site = page.url().split('#')[0];
  await page.goto('about:blank');
  fake.issues.get(5).blockedBy = [];
  await page.goto(site + hashOf(fake) + '&poll=60000&list=300&view=queues');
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
  await until(async () => (await attr(page, 6, 'Time')) === '30 min', 5000, 'factor from the file: ' + await attr(page, 6, 'Time'));
  eq(fake.eventReads || 0, 0, 'no build measured from events');
  eq(await page.evaluate(() => localStorage.getItem('se-flow.builds')), null, 'no calibration in the browser');
  // Below three entries: factor 1.
  fake.files.set('acme/proj@:.se/calibration.yaml', cal([[30, 60]]));
  await page.click('#menu > summary');
  await page.click('#menu [data-action="refresh"]');
  await until(async () => (await attr(page, 6, 'Time')) === '15 min', 5000, 'factor 1');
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
  assert(!(await page.textContent('#view-queues')).includes('Accepted by the integrator'), 'the words do not show');
  for (const n of [1, 2, 3]) eq(await page.$('[data-item="' + n + '"]'), null, '#' + n + ' not in a queue');
  eq(JSON.stringify(await items(page, 'buffer')), '[4]', 'only the open work');
  eq(await count(page, 'waiting'), 0, 'nothing waits');
  eq(await count(page, 'problem'), 0, 'no problem');
  assert(!fake.log.some((r) => r.path.endsWith('/issues/comments')), 'no read of comments for accepted items');
  await openPlan(page);
  eq(JSON.stringify(await planRows(page)), '[4]', 'the plan shows no done item');
  assert(/· 1 issue$/.test((await page.textContent('#plan .plan-repo h3')).trim()), 'the plan counts no done item: ' + await page.textContent('#plan .plan-repo h3'));
  assert(!/Done/.test(await page.innerText('main')), 'no Done count on the screen');
});

const planRow = (n) => '#plan [data-plan-item="' + n + '"]';
async function inBacklog(b, fake, o) {
  fake.add({ number: 1, title: 'Dropped', labels: ['se:package', 'se:iter-2', 'se:backlog'], body: INPUT_BODY });
  fake.add({ number: 2, title: 'Ready one' });
  const r = await open(b, fake, Object.assign({ view: 'plan' }, o));
  await r.page.$eval('#plan-all', (d) => { d.open = true; });
  await ready(r.page);
  return r;
}

test('T56 Blocked and Problems: a header with a count, folded until the person opens it, and a row per card (CP1.4)', async (b, fake) => {
  seedStates(fake);
  fake.add({ number: 13, title: 'Two states', labels: ['se:package', 'se:iter-2', 'se:design', 'se:build'] });
  fake.add({ number: 14, title: 'Also blocked', blocked_by: 2 });
  const { page } = await open(b, fake, { poll: 150 });
  await ready(page);
  await until(async () => (await count(page, 'blocked')) === 2, 5000, 'blocked count 2');
  eq(await count(page, 'problem'), 1, 'problems count');
  const isOpen = (q) => page.$eval('[data-queue="' + q + '"]', (d) => d.open);
  for (const [q, n] of [['blocked', 2], ['problem', 13]]) {
    eq(await isOpen(q), false, q + ' starts folded');
    eq(await page.isVisible('[data-item="' + n + '"]'), false, 'its rows are hidden');
    await page.click('[data-queue="' + q + '"] > summary');
    await page.waitForSelector('[data-item="' + n + '"]', { state: 'visible' });
  }
  eq(JSON.stringify(await items(page, 'blocked')), '[2,14]', 'the blocked items, in plan order');
  eq(await page.textContent('[data-item="2"] .title'), 'Blocked one', 'a row names its item');
  eq(await attr(page, 2, 'State'), 'blocked (1 open)', 'its open blockers');
  eq(await page.getAttribute('[data-item="2"] > .attrs a.num', 'href'), 'https://github.com/acme/proj/issues/2', 'its link');
  eq(await attr(page, 13, 'Problem'), 'two state labels: design, build; remedy: keep one state label', 'what is wrong');
  const p0 = await polls(page);
  await until(async () => (await polls(page)) >= p0 + 2, 5000, 'polls');
  for (const q of ['blocked', 'problem']) eq(await isOpen(q), true, 'a poll keeps it open: ' + q);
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
  const { page } = await open(b, fake, { hash: hashOf(fake) + '&poll=60000&src=acme/proj@night' });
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
  const { page } = await open(b, fake, { hash: hashOf(fake) + '&poll=60000&src=acme/proj@night' });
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
  eq(JSON.stringify(await parkedIn(page)), '[4]', 'parked from the saved state');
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
  // Park folds the row and marks it.
  await page.click('[data-item="3"] > summary button[data-act="park"]');
  await until(async () => JSON.stringify(await parkedIn(page)) === '[3]', 3000, 'parked');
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
test('T62 every header of the list folds and opens on a click (CP1.6)', async (b, fake) => {
  seedStates(fake);
  const { page } = await open(b, fake);
  await ready(page);
  for (const [q, n] of [['waiting', 4], ['working', 3], ['buffer', 1]]) {
    const g = '[data-queue="' + q + '"]';
    eq(await page.$eval(g, (d) => d.open), true, q + ' open at the start');
    await page.click(g + ' > summary');
    eq(await page.$eval(g, (d) => d.open), false, q + ': a click folds it');
    assert(!(await page.isVisible('[data-item="' + n + '"]')), q + ': its rows hide');
  }
  // A poll keeps a folded header folded.
  const p0 = await polls(page);
  await until(async () => (await polls(page)) >= p0 + 2, 3000, 'two polls');
  const g = '[data-queue="waiting"]';
  eq(await page.$eval(g, (d) => d.open), false, 'a poll keeps it folded');
  await page.focus(g + ' > summary');
  await page.keyboard.press('Enter');
  eq(await page.$eval(g, (d) => d.open), true, 'Enter opens it');
  assert(await page.isVisible('[data-item="4"]'), 'its rows show again');
  // The Plan: each repository heading folds too.
  await openPlan(page);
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
  if (!putDir) putDir = tmp();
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
  await openPlan(page);
  await page.click('#tabs [data-tab="queues"]');
  const words = await pageWords(page);
  assert(words.includes('design output'), 'the words of the opened row are there');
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

test('R5.d: the page says issue, never card, item, ticket or package: its views, the help, the steps of a repository and what it answers', async (b, fake) => {
  fake.add({ number: 1, title: 'TPL1.1 One', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: WI_BODY.replace(/\b(card|package)\b/g, 'issue') }); // its own text is not the page's
  fake.issuesOf('acme/empty');
  const { page, ctx } = await open(b, fake, { view: null, poll: 60000, storage: { 'se-flow.repos': 'acme/proj\nacme/empty' } });
  await ready(page);
  await page.waitForSelector('#sw-body .chapter');
  const said = [];
  const look = async () => { said.push(...await page.evaluate(() => {
    const c = document.body.cloneNode(true);
    c.querySelectorAll('script, style').forEach((x) => x.remove());
    // The words, and what a reader of the screen hears.
    return [c.textContent, ...[...c.querySelectorAll('[aria-label], [title], [placeholder]')].flatMap((x) => ['aria-label', 'title', 'placeholder'].map((a) => x.getAttribute(a) || ''))].flatMap((t) => t
      // A label, a file, a template by its name, and items that are no issue.
      .replace(/se:package|[\w-]*work-item[\w.-]*|work item template|is a work item;|guidance items|items of each|<item>|package\.json/gi, '').match(/.{0,40}\b(cards?|items?|tickets?|packages?)\b.{0,40}/gi) || []);
  })); };
  await look();
  await page.evaluate(() => { for (const d of document.querySelectorAll('#sw-body details')) d.open = true; });
  await page.click('#where > summary');
  assert((await page.textContent('#where')).includes('It has no issue of the flow'), 'the empty repository says so');
  await look();
  await page.click('#where [data-act="add"]');
  await page.fill('#a-repo', 'acme/proj');
  await page.click('#a-add');
  await page.waitForSelector('#a-steps li');
  await look();
  await page.click('#adding [data-action="close"]');
  for (const v of ['queues', 'plan']) { await page.click('[data-tab="' + v + '"]'); await look(); }
  await page.click('[data-tab="mvp"]');
  fake.change(1, (i) => { i.labels = ['se:package', 'se:iter-2', 'se:build']; });
  await page.evaluate(() => { for (const x of document.querySelectorAll('#sw-body .ln .row-acts [data-act="bless"]')) x.click(); });
  await page.waitForSelector('#sw-acts [data-act="bless"]:not([aria-disabled])');
  await page.evaluate(() => document.querySelector('#sw-acts [data-act="bless"]').click());
  await until(() => page.isVisible('#lost'), 5000, 'the issue changed: it says so');
  await look();
  eq(JSON.stringify([...new Set(said)]), '[]', 'no card');
  await ctx.close();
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
  eq(await count(page, 'problem'), 0, 'no problem');
  await openPlan(page);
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

test('T67 the time of a card is its estimate times the calibration, rounded to 5 minutes, and follows a Refresh (CP1.9)', async (b, fake) => {
  blessed(fake, 1, 30); blessed(fake, 2, 60); blessed(fake, 3, 32); blessed(fake, 4, 33);
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  const times = async () => JSON.stringify([await attr(page, 1, 'Time'), await attr(page, 2, 'Time'), await attr(page, 3, 'Time'), await attr(page, 4, 'Time')]);
  eq(await times(), '["30 min","1 h","30 min","35 min"]', 'factor 1');
  // The page reads the file at each start and Refresh, as before (CP1.x).
  fake.files.set('acme/proj@:.se/calibration.yaml', CAL([[30, 60], [20, 40], [10, 20]]));
  await page.click('#menu > summary');
  await page.click('#menu [data-action="refresh"]');
  await until(async () => (await page.$('[data-item="1"]')) && (await times()) === '["1 h","2 h","1 h 5 min","1 h 5 min"]', 5000, 'factor 2');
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
  await until(() => page.$(PROBLEM + '[data-item="2"]'), 5000, 'the untraced card is a problem');
  assert((await attr(page, 2, 'Problem')).includes('serves DEC-U81'), 'its reason');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

// The way of Q5: a use case and a story, and no value that anybody names.
const CHAIN = {
  facets: { Q5: 'Test: every stop carries all four', 'Q5.a': 'x', Q6: 'x' }, levels: ['requirement', 'use case', 'story', 'value'],
  items: {
    Q5: { kind: 'requirement', text: 'SE shall say `why` it stops.', why: 'Nobody guesses.', path: 'plan/my work.md', up: ['UC1', 'R1'], way: ['UC1', 'Story 1', null] },
    'Q5.a': { title: 'Cause', text: 'the reason.', up: ['Q5'], way: ['UC1', 'Story 1', null] },
    R1: { kind: 'risk', text: 'It grows.', up: [] },
    UC1: { kind: 'use case', title: 'Start', text: 'Start it.', up: ['Story 1'] },
    'Story 1': { kind: 'story', title: 'first run', text: 'As a user, I want to start.', up: [] },
  },
};
const boxes = (page, n) => page.$$eval('[data-item="' + n + '"] .trace .t-box', (bs) => bs.map((b) => (b.matches('.t-none') ? '[' + b.getAttribute('aria-label') + ']' : b.textContent)));
const openOverview = async (page, n) => { await openItem(page, n); await page.$eval('[data-item="' + n + '"] details[data-chapter="Overview"]', (d) => { d.open = true; }); };

// The text of a gate, as SE writes it (test/fixtures/step.md).
const STEP_BODY = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'step.md'), 'utf8');
test('T72t a step to do shows on a phone what it asks for, and that it is for the person; in the review of its result that stands folded (R2.e, R3.b)', async (b, fake) => {
  fake.add({ number: 1, title: '3.1 Write the stories', labels: ['se:package', 'se:with-person'], body: '---\ntemplate: step\nstep: 3.1\nestimate_min: 10\n---\n# 3.1 Write the stories\n\n## Work\n\nWrite one story for each person.\n' });
  fake.add({ number: 2, title: '5.2 Done', labels: ['se:package', 'se:wait-output'], body: '---\ntemplate: step\nstep: 5.2\nestimate_min: 10\n---\n# 5.2 Done\n\n## Work\n\nWrite it well.\n\n## Result\n\nOutcome: x.\n\n| ID | Question | Met | ! | Evidence |\n|---|---|---|---|---|\n| S1 | What is the result? | yes | | a |\n| S2 | Does the step pass its checks? | yes | | b |\n\nBottom line: c.\n' });
  const { page, errors } = await open(b, fake, { poll: 60000, viewport: { width: 390, height: 844 }, touch: true });
  await ready(page);
  await openItem(page, 1);
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/step.png', fullPage: true });
  await page.click('[data-item="1"] [data-section="Work"] > summary');
  eq(await page.isVisible('[data-item="1"] >> text=Write one story for each person.'), true, 'its work');
  await openItem(page, 2);
  eq(await page.$eval('[data-item="2"] [data-chapter="Work"]', (d) => d.open + ' ' + d.textContent.includes('Write it well.')), 'false true', 'the work of a result');
  assert((await page.textContent('[data-item="1"] .attrs')).includes('for a session or you'), 'who it is for');
  eq(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no sideways scroll');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

// A text that opens for the person (src/template/reader.js): `lists` in place of the points of its Design.
const OPENING = (name, body) => body.replace('## ' + name + '\n', '## ' + name + '\n\n**What it is.** The log of SE.\n\n**What changes for you.**\n\n- Each error has a number.\n- Not yet: a search; it comes next.\n\n**What you decide.** Your yes counts.\n');
const TABLE_OF = (name, head, rows) => '### ' + name + '\n\n| ' + head.join(' | ') + ' |\n|' + head.map(() => '---').join('|') + '|\n' + rows.map((r) => '| ' + r.join(' | ') + ' |\n').join('') + '\n';
const ONE_ASK = TABLE_OF('Open points', ['ID', 'Point', 'Problem', 'Needs', 'Why not you', 'Proposal', 'Disposition'], [['OP1', 'How long do numbers stay?', 'Today nothing stays. [See both](https://example.org/both).', 'decision', '`a week` or `a year`', 'A week.', '']]);
const ONE_CHOICE = TABLE_OF('Choices', ['ID', 'Choice', 'Instead of', 'Why'], [['CH1', 'Numbers in English', 'In your language', 'The log is English since #12 and o/other#7, not a/b#c.']]);
const DESIGN_OF = (lists) => { const cut = WI_BODY.replace('trivial? | no | ! |', 'trivial? | no | |').slice(0, WI_BODY.indexOf('## Implementation')), at = cut.indexOf('### ', cut.indexOf('## Design')); return cut.slice(0, at) + '### For the builder\n\n- One merge, instead of several.\n\n' + lists + 'Bottom line: one table of IDs.\n'; };
const SMALL = { poll: 60000, viewport: { width: 360, height: 780 }, touch: true };
const inSight = (page, n) => page.$eval('[data-item="' + n + '"] .work-item', (t) => t.innerText.replace(/\s+/g, ' '));
test('R5.j: a design that opens for the person shows that first at 360 px, then its question with the options in sight; the rest is one folded line; Bless waits for the question and is then written', async (b, fake) => {
  fake.add({ number: 1, title: 'ER1.4 Error IDs', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: OPENING('Overview', DESIGN_OF(ONE_CHOICE + ONE_ASK)) });
  const { page, errors } = await open(b, fake, SMALL);
  await ready(page);
  await openItem(page, 1);
  const seen = await inSight(page, 1);
  assert(/^What it is\. The log of SE\. What changes for you\. .*What you decide\. Your yes counts\./.test(seen), 'the opening first: ' + seen);
  assert(/How long do numbers stay\?.*Today nothing stays\. See both\. You can say: a week or a year Bless takes this: A week\./.test(seen), 'the question whole: ' + seen);
  assert(seen.includes('Numbers in English') && !/One merge|green|Is it one thing|disposition|`/.test(seen), 'and nothing of the builder: ' + seen);
  eq(await page.getAttribute('[data-item="1"] .lines a', 'href'), 'https://example.org/both', 'a picture of the options is one tap away');
  eq(await page.$$eval('[data-item="1"] [data-line="CH1"] .detail a', (as) => as.map((x) => x.textContent + ' ' + x.getAttribute('href')).join()), '#12 https://github.com/acme/proj/issues/12,o/other#7 https://github.com/o/other/issues/7', 'an issue that a text names is a link');
  eq(await page.$eval('[data-item="1"] .for-builder', (d) => d.open + ' ' + d.querySelectorAll('details.chapter').length), 'false 5', 'the chapters are there, folded');
  eq(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'nothing scrolls to the side');
  assert(await page.isDisabled(rowBless(1)), 'Bless waits for the question');
  await page.click('[data-item="1"] .for-builder > summary');
  assert((await inSight(page, 1)).includes('% green'), 'a tap shows the rest');
  await page.tap(lineBtn(1, 'OP1', 'bless'));
  await page.tap(rowBless(1));
  const said = await until(() => (fake.issues.get(1).comments || []).find((c) => /se:answer/.test(c.body)), 5000, 'the answer');
  const m = marker(said);
  eq(JSON.stringify([m.act, m.tab, m.lines.OP1, m.lines.CH1]), '["bless","input","bless","bless"]', 'a bless of the design, its question and its choice');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});
test('R5.j: a design with nothing to answer shows its opening alone, and Bless is ready; Send back with a word is written', async (b, fake) => {
  for (const n of [1, 2]) fake.add({ number: n, title: 'ER1.' + n + ' Error IDs', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: OPENING('Overview', DESIGN_OF('')) });
  const { page, errors } = await open(b, fake, SMALL);
  await ready(page);
  await openItem(page, 1);
  const seen = await inSight(page, 1);
  assert(/Your yes counts\. For the builder: design, checks, versions$/.test(seen), 'the opening, then one line: ' + seen);
  await page.tap(rowBless(1));
  await until(() => (fake.issues.get(1).comments || []).some((c) => /"act":"bless"/.test(c.body)), 5000, 'the bless');
  await openItem(page, 2);
  await page.tap('[data-item="2"] > summary [data-act="comment"]');
  await page.fill('[data-item="2"] > summary textarea, [data-item="2"] .bubble textarea', 'Shorter, please.');
  await page.tap('[data-item="2"] > summary [data-act="send-back"]');
  const said = await until(() => (fake.issues.get(2).comments || []).find((c) => /"act":"send-back"/.test(c.body)), 5000, 'the send-back');
  assert(said.body.includes('Shorter, please.'), 'with its word');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});
test('R5.j: a result shows how its Implementation opens and never the opening of its design; without one, and in an old issue, all looks as before', async (b, fake) => {
  const out = ['se:package', 'se:iter-2', 'se:wait-output'];
  fake.add({ number: 1, title: 'ER1.4 Both', labels: out, body: OPENING('Implementation', OPENING('Overview', WI_BODY).replace('The log of SE.', 'The plan of the log.')) });
  fake.add({ number: 4, title: 'ER1.7 Points away', labels: out, body: OPENING('Implementation', OPENING('Overview', WI_BODY).replace('Your yes counts.', 'Do not press Bless.')).replace('Your yes counts.', 'Only what the Overview asks.') });
  fake.add({ number: 2, title: 'ER1.5 The design alone', labels: out, body: OPENING('Overview', WI_BODY) });
  fake.add({ number: 3, title: 'ER1.6 Old', labels: out, body: WI_BODY });
  const { page, errors } = await open(b, fake, SMALL);
  await ready(page);
  await openItem(page, 1);
  assert((await inSight(page, 1)).startsWith('What it is. The log of SE.'), 'the opening of the result');
  assert(!(await inSight(page, 1)).includes('The plan of the log.'), 'and not that of its design');
  await openItem(page, 4);
  assert(/Do not press Bless\. .*Only what the Overview asks\./.test(await inSight(page, 4)), 'one that points to the Overview shows that too: ' + await inSight(page, 4));
  for (const n of [2, 3]) {
    await openItem(page, n);
    eq(await page.$$eval('[data-item="' + n + '"] .opening, [data-item="' + n + '"] .for-builder', (x) => x.length), 0, '#' + n + ' is as before');
    assert((await inSight(page, n)).includes('Bottom line'), '#' + n + ' opens on its Bottom line');
  }
  eq(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'nothing scrolls to the side');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T72s a step is read and blessed on a phone: its result, its choice, and its question, which Bless waits for (R2.e)', async (b, fake) => {
  fake.add({ number: 1, title: 'gate-1 The gate of the chapter', labels: ['se:package', 'se:wait-output'], body: STEP_BODY });
  const { page, errors } = await open(b, fake, { poll: 60000, viewport: { width: 390, height: 844 }, touch: true });
  await ready(page);
  eq(JSON.stringify(await items(page, 'waiting')), '[1]', 'it waits for the person, and is no problem');
  await openItem(page, 1);
  eq(JSON.stringify(await lineIds(page, 1)), '["OP1:r","CH1:y"]', 'the question first, then the choice');
  eq(JSON.stringify(await page.$$eval('[data-item="1"] details.chapter', (ds) => ds.map((d) => d.dataset.chapter))), '["Bottom line","Result"]', 'the bottom line of the page, and one chapter');
  assert(await page.isDisabled(rowBless(1)), 'Bless waits for the question');
  assert((await page.innerText('[data-item="1"] .bottom-line')).includes('bless with the line "forward to #12: the fix"'), 'it says how a fix goes to a later issue');
  const shot = process.env.FLOW_SHOTS && process.env.FLOW_SHOTS + '/step-phone.png';
  if (shot) await page.screenshot({ path: shot, fullPage: true });
  eq(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'nothing scrolls to the side');
  await page.click(lineBtn(1, 'OP1', 'bless'));
  await page.click(rowBless(1));
  const said = await until(() => (fake.issues.get(1).comments || []).find((c) => /se:answer/.test(c.body)), 5000, 'the answer');
  eq(JSON.stringify([marker(said).act, marker(said).tab, marker(said).lines]), '["bless","output",{"OP1":"bless","CH1":"bless"}]', 'a bless of the output, and of each line');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T72d the Overview draws what the card is for, beside the metadata, with an empty box for a missing step; hover, focus and Escape work the details (R5.u)', async (b, fake) => {
  fake.files.set('acme/proj@:se.yaml', 'components:\n  flow:\n    trace: plan/trace.json\n');
  fake.files.set('acme/proj@:plan/trace.json', JSON.stringify(CHAIN));
  fake.add({ number: 1, title: 'ER1.4 Error IDs', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: WI_BODY });
  const { page, errors } = await open(b, fake, { poll: 60000, viewport: { width: 1280, height: 900 } });
  await ready(page);
  await openOverview(page, 1);
  await page.waitForSelector('[data-item="1"] .trace', { timeout: 5000 });
  eq(JSON.stringify(await boxes(page, 1)), '["[no value]","Story 1 first run","UC1 Start","Q5 say `why` it stops.","ER1.4 Error IDs"]', 'top to bottom');
  eq(await page.$$eval('[data-item="1"] .t-plot path', (ps) => ps.length + ' ' + ps.filter((p) => p.matches('.t-none')).length), '4 1', 'a line between each two, dashed to the gap');
  eq(JSON.stringify(await page.$$eval('[data-item="1"] .t-level', (ls) => ls.map((l) => l.textContent))), '["value","story","use case","requirement"]', 'the labels');
  const [dl, tr] = await Promise.all(['dl.meta-list', '.trace'].map(async (s) => (await page.$('[data-item="1"] ' + s)).boundingBox()));
  assert(tr.x >= dl.x + dl.width && tr.width <= 400, 'to the right of the table, and small');
  const tip = '[data-item="1"] .t-tip';
  eq(await page.$(tip), null, 'no text before it is asked for');
  await page.hover('[data-item="1"] .t-box[data-box="0:Q5"]');
  await page.waitForSelector(tip);
  eq(JSON.stringify(await page.$$eval(tip + ' p', (ps) => ps.map((p) => p.textContent.trim()))), '["Q5","SE shall say why it stops.","Nobody guesses.","R1 risk: It grows.","my work.md"]', 'the full requirement, why, and where it is from');
  eq(await page.getAttribute(tip + ' a', 'href'), 'https://github.com/acme/proj/blob/HEAD/plan/my%20work.md', 'the link to the file');
  await page.hover(tip + ' a');
  await page.waitForTimeout(350);
  assert(await page.$(tip), 'the mouse can go to the link');
  await page.mouse.move(2, 2);
  await until(async () => !(await page.$(tip)), 2000, 'the details go with the mouse');
  await page.focus('[data-item="1"] .chapter[data-chapter="Overview"] > summary');
  for (let n = 0; n < 9 && !(await page.$('.t-box:focus')); n++) await page.keyboard.press('Tab');
  await until(async () => (await page.textContent(tip)).includes('As a user, I want to start.'), 2000, 'the focus shows them');
  await page.keyboard.press('Escape');
  eq(await page.$(tip), null, 'Escape closes them');
  assert(await page.$('[data-item="1"] .t-box:focus'), 'and the focus stays');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T72e on a phone the diagram stands under the metadata, in the width of the card, and a tap opens and closes the details (R5.u)', async (b, fake) => {
  fake.files.set('acme/proj@:flow.yaml', 'trace: t.json\n');
  fake.files.set('acme/proj@:t.json', JSON.stringify(CHAIN));
  fake.add({ number: 1, title: 'ER1.4 Error IDs', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: wiEdit(WI_BODY, 'serves: [Q5]', 'serves: [Q5.a]').replace(/\(Q5\)/g, '(Q5.a)') });
  const { page, errors } = await open(b, fake, { poll: 60000, viewport: { width: 390, height: 844 }, touch: true });
  await ready(page);
  await openOverview(page, 1);
  await page.waitForSelector('[data-item="1"] .trace', { timeout: 5000 });
  const [dl, tr, card] = await Promise.all(['dl.meta-list', '.trace', '.ticket'].map(async (s) => (await page.$('[data-item="1"] ' + s)).boundingBox()));
  assert(tr.y >= dl.y + dl.height && tr.x + tr.width <= card.x + card.width, 'under the table, inside the card');
  eq((await boxes(page, 1))[3], 'Q5.a Cause', 'one part speaks for itself');
  const box = await page.$('[data-item="1"] .t-box[data-box="0:Q5"]');
  await box.tap();
  const tip = '[data-item="1"] .t-tip';
  assert((await page.textContent(tip)).startsWith('Q5Q5.a Cause: the reason.SE shall say why it stops.'), 'the part, then its requirement: ' + await page.textContent(tip));
  await box.tap();
  eq(await page.$(tip), null, 'a second tap closes them');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T72f a trace that states no way, and no trace at all, draw nothing: the Overview is as before (R5.u)', async (b, fake) => {
  fake.files.set('acme/proj@:flow.yaml', 'trace: t.json\n');
  fake.files.set('acme/proj@:t.json', JSON.stringify({ facets: CHAIN.facets }));
  fake.add({ number: 1, title: 'ER1.4 Error IDs', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: WI_BODY });
  // The file as it was before it stated the way: a chain of `up`, which gave a crowded picture.
  fake.files.set('acme/old@:flow.yaml', 'trace: t.json\n');
  fake.files.set('acme/old@:t.json', JSON.stringify({ ...CHAIN, items: Object.fromEntries(Object.entries(CHAIN.items).map(([id, { way, ...x }]) => [id, x])) }));
  fake.add({ repo: 'acme/old', number: 3, title: 'ER1.6 Old', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: WI_BODY });
  fake.add({ repo: 'acme/bare', number: 2, title: 'ER1.5 Bare', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: WI_BODY });
  const { page } = await open(b, fake, { poll: 60000, viewport: { width: 1280, height: 900 }, storage: { 'se-flow.repos': 'acme/proj\nacme/bare\nacme/old' } });
  await ready(page);
  for (const n of [1, 2, 3]) {
    await openOverview(page, n);
    await page.waitForTimeout(300);
    eq(await page.$('[data-item="' + n + '"] .trace'), null, 'no diagram on ' + n);
    const [dl, box] = await Promise.all(['dl.meta-list', '.meta-box'].map(async (s) => (await page.$('[data-item="' + n + '"] ' + s)).boundingBox()));
    eq(dl.width, box.width, 'the metadata keeps the whole width');
  }
});

// A page with the Overview of one card open, which serves `serves`; `change` works on the items. Q5 and Q6 lead the same way,
// A design with the list ### Records, in a project that names its records.
const RECORDS_FILE = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'records.md'), 'utf8');
const RECORD_ROWS = '### Records\n\n| ID | Record | Kept or replaced | Why |\n|---|---|---|---|\n| RC1 | DEC-1a, DEC-U3 | kept | The design changes neither. |\n| RC2 | DEC-U1 | replaced | One program starts faster. |\n\n### Open points';
const designOf = (number, body) => ({ number, title: 'ER1.' + number + ' Error IDs', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body });

test('R4.i a kept record is grey, a replaced one yellow and one that the list leaves out red; a line opens to the text of the record, and Bless waits for the red one', async (b, fake) => {
  fake.files.set('acme/proj@:flow.yaml', 'records: docs/records.md\n');
  fake.files.set('acme/proj@:docs/records.md', RECORDS_FILE);
  fake.add(designOf(1, WI_BODY.replace('### Open points', RECORD_ROWS)));
  fake.add(designOf(2, WI_BODY));
  const { page, errors } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await openItem(page, 1);
  const line = (id) => '[data-item="1"] .ln[data-line="' + id + '"]';
  await page.waitForSelector(line('DEC-U7'), { timeout: 5000 });
  eq(JSON.stringify(await page.$$eval('[data-item="1"] .ln', (ls) => ls.filter((l) => /^(RC|DEC)/.test(l.dataset.line)).map((l) => [l.dataset.line, l.dataset.colour]))), '[["DEC-U7","r"],["RC2","y"],["RC1","n"]]', 'the colours, the red one first');
  assert((await page.textContent(line('DEC-U7'))).includes('Written in a hurry: this record applies, and the list does not name it'), 'what is wrong');
  await page.click(line('RC2') + ' .fold-btn');
  const text = await page.textContent(line('RC2') + ' .detail');
  assert(text.includes('Why:One program starts faster.') && text.includes('DEC-U1 One program per module') && text.includes('Decision: Each module is a program of its own.') && text.includes('every element package.'), 'the why, then the record: ' + text);
  assert(!text.includes('DEC-U7'), 'and no other record');
  const bless = '[data-item="1"] .row-acts [data-act="bless"]';
  assert((await page.getAttribute(bless, 'title')).includes('DEC-U7'), 'Bless waits for the red one');
  await page.click(line('DEC-U7') + ' .row-acts [data-act="bless"]');
  eq((await page.getAttribute(bless, 'title') || '').includes('DEC-U7'), false, 'and no more after your word on it');
  // A design that was handed in before the rule.
  await openItem(page, 2);
  eq(await page.$$eval('[data-item="2"] .ln', (ls) => ls.filter((l) => /^(RC|DEC)/.test(l.dataset.line)).length), 0, 'no list, no line');
  if (process.env.SHOTS) {
    for (const [name, width] of [['desktop', 1280], ['phone', 390]]) {
      await page.setViewportSize({ width, height: 900 });
      await page.locator('[data-item="1"] .bottom-line').first().screenshot({ path: process.env.SHOTS + '/2866-' + name + '.png' });
    }
  }
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R4.i a file of records that is not there makes the repository yellow with the remedy, and the page goes on', async (b, fake) => {
  fake.files.set('acme/proj@:flow.yaml', 'records: docs/gone.md\n');
  fake.add(designOf(1, WI_BODY.replace('### Open points', RECORD_ROWS)));
  const { page, errors } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await until(async () => (await page.textContent('#where .conn[data-repo="acme/proj"]')).includes('docs/gone.md, which the setting records names, is not there. Remedy:'), 5000, 'why it is yellow');
  await openItem(page, 1);
  eq(await page.$$eval('[data-item="1"] .ln', (ls) => ls.filter((l) => /^DEC/.test(l.dataset.line)).length), 0, 'no red line is guessed');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});
// Q7 leads another, and Q8 holds for every card.
async function openTrace(b, fake, { serves = 'Q5, Q6', change = () => {}, viewport = { width: 1280, height: 900 }, touch } = {}) {
  const { levels, items } = JSON.parse(JSON.stringify(CHAIN));
  const add = (kind, id, title, text, up, more) => { items[id] = { kind, title, text, up, ...more }; };
  items.Q5.way = ['UC1', 'Story 1', 'Fast'];
  items['Story 1'].up = ['Fast'];
  add('requirement', 'Q6', 'Wait', 'SE shall wait.', ['UC1'], { way: ['UC1', 'Story 1', 'Fast'] });
  add('requirement', 'Q7', 'Stop', 'SE shall stop.', ['UC2'], { way: ['UC2', 'Story 2', 'Safe'] });
  add('requirement', 'Q8', 'Log', 'SE shall log.', ['UC1'], { way: ['UC1', 'Story 1', 'Fast'], every: true });
  add('use case', 'UC2', 'End', 'End it.', ['Story 2']);
  add('story', 'Story 2', 'last run', 'I want to end.', []);
  add('value', 'Fast', '', 'It takes no time.', []);
  add('value', 'Safe', '', 'It breaks nothing.', []);
  change(items);
  fake.files.set('acme/proj@:flow.yaml', 'trace: t.json\n');
  fake.files.set('acme/proj@:t.json', JSON.stringify({ facets: Object.fromEntries(Object.keys(items).map((id) => [id, 'x'])), levels, items }));
  fake.add({ number: 1, title: 'ER1.4 Error IDs', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: wiEdit(WI_BODY, 'serves: [Q5]', 'serves: [' + serves + ']').replace(/\(Q5\)/g, '(' + serves + ')') });
  const { page, errors } = await open(b, fake, { poll: 60000, viewport, touch });
  await ready(page);
  await openOverview(page, 1);
  await page.waitForSelector('[data-item="1"] .trace', { timeout: 5000 });
  const tip = '[data-item="1"] .t-tip', box = (key) => '[data-item="1"] .t-box[data-box="' + key + '"]';
  // The details of a box, one text per paragraph.
  const details = async (key) => { await page.click(box(key)); const all = await page.$$eval(tip + ' p', (ps) => ps.map((p) => p.textContent.trim())); await page.keyboard.press('Escape'); return JSON.stringify(all); };
  return { page, errors, tip, box, details };
}

test('T72g hover on a box lights each way through it, up to the value and down to the card (R5.u)', async (b, fake) => {
  const { page, tip, box } = await openTrace(b, fake);
  const lit = async (key) => { await page.hover(box(key)); await page.waitForFunction((q) => document.querySelector(q).matches('.on'), box(key)); return page.$$eval('[data-item="1"] .t-plot path', (ps) => ps.filter((p) => p.matches('.on')).length + ' of ' + ps.length); };
  eq(await lit('0:Q6'), '4 of 6', 'card, Q6, UC1, Story 1, Fast');
  await page.mouse.move(2, 2);
  await until(async () => !(await page.$(tip)), 2000, 'the details go with the mouse');
  eq(await lit('3:Fast'), '6 of 6', 'Fast, Story 1, UC1, both requirements, card');
});

test('T72h a requirement on another way is not in the picture, and the table still names it; one that holds for every card stands in the details of the card (R5.u)', async (b, fake) => {
  const { page, details } = await openTrace(b, fake, { serves: 'Q5, Q7, Q8', change: (items) => { items['Story 1'].up = []; items.Q5.quality = 'Interaction: operability'; items.Q8.quality = 'Security: accountability'; } });
  eq(JSON.stringify(await boxes(page, 1)), '["Fast","Story 1 first run","UC1 Start","Q5 say `why` it stops.","ER1.4 Error IDs"]', 'one way, top to bottom');
  assert((await page.textContent('[data-item="1"] dl.meta-list')).includes('Q5, Q7, Q8'), 'the table names all');
  eq(await details('card'), '["ER1.4 Error IDs","As every issue, it also keeps:","Q8 Log: SE shall log.","Security: accountability"]', 'what holds for every card');
  eq(await details('0:Q5'), '["Q5","Interaction: operability","SE shall say why it stops.","Nobody guesses.","R1 risk: It grows.","my work.md"]', 'the quality of its own box');
  eq(await details('3:Fast'), '["Fast","It takes no time.","Story 1 does not name it."]', 'why its line is dashed');
  eq(await page.$$eval('[data-item="1"] .t-plot path.t-none', (ps) => ps.length), 1, 'the one dashed line');
});

test('T72h2 many requirements on the way stand in rows, three side by side, two on a phone; no box lies on another, and no word is cut (R5.u)', async (b, fake) => {
  for (const [width, side] of [[1280, 3], [390, 2], [360, 2]]) {
    const { page } = await openTrace(b, fake, { serves: 'Q5, Q6, Q9, Q10', viewport: { width, height: 844 }, touch: width < 600, change: (items) => {
      items.Q9 = { ...items.Q6, title: 'Operating system' };
      items.Q10 = { ...items.Q6, title: 'Several package managers' };
      items.Q5.title = 'Number of workers';
      items.Q6.title = 'Three timed budgets';
      items['Story 1'].title = 'build your product on two fronts';
    } });
    const all = await page.$$eval('[data-item="1"] .t-box', (es) => es.map((e) => { const r = e.getBoundingClientRect(), t = e.firstChild; return { key: e.dataset.box, x: r.x, y: r.y, r: r.right, b: r.bottom, cut: t.scrollWidth > t.clientWidth || t.scrollHeight > t.clientHeight }; }));
    const needs = all.filter((e) => e.key.startsWith('0:'));
    eq(needs.filter((e) => e.y === needs.find((q) => q.key === '0:Q5').y).length + ' of ' + needs.length, side + ' of 4', 'side by side at ' + width + ' px');
    eq(all.filter((e) => e.cut).map((e) => e.key).join(), '', 'cut at ' + width + ' px');
    for (const p of all) for (const q of all) assert(p === q || p.r <= q.x || q.r <= p.x || p.b <= q.y || q.b <= p.y, p.key + ' lies on ' + q.key + ' at ' + width + ' px');
  }
});

test('T72i the mouse crosses another box on its way to the details, and they stay (R5.u)', async (b, fake) => {
  const { page, tip, box } = await openTrace(b, fake);
  await page.hover(box('0:Q6'));
  await page.waitForSelector(tip);
  // The page's own clock moves the mouse, so a slow machine changes nothing.
  const cross = (stay) => page.$eval(box('0:Q5'), async (e, ms) => {
    const go = (type) => e.dispatchEvent(new PointerEvent(type, { pointerType: 'mouse' })), wait = (t) => new Promise((r) => setTimeout(r, t));
    go('pointerenter');
    await wait(ms);
    if (ms < 300) go('pointerleave');
    await wait(300);
    return document.querySelector('.t-tip b').textContent;
  }, stay);
  eq(await cross(180), 'Q6', 'the details of the first box');
  eq(await cross(300), 'Q5', 'a box the mouse rests on shows its own');
});

test('T72j between a phone and a wide page the diagram stands under the metadata, in the middle, and the details stay on the page (R5.u)', async (b, fake) => {
  const { page, tip, box } = await openTrace(b, fake, { viewport: { width: 900, height: 900 } });
  const at = async (s) => (await page.$(s)).boundingBox(), mid = (r) => r.x + r.width / 2;
  const [dl, tr, all, card] = await Promise.all(['dl.meta-list', '.trace', '.meta-box', '.t-card'].map((s) => at('[data-item="1"] ' + s)));
  assert(tr.y >= dl.y + dl.height && dl.width === all.width, 'the table keeps the whole width');
  assert(Math.abs(mid(card) - mid(all)) < 1, 'the diagram is in the middle: ' + mid(card) + ' of ' + mid(all));
  await page.hover(box('0:Q5'));
  await page.waitForSelector(tip);
  const t = await at(tip);
  assert(t.x >= 0 && t.x + t.width <= 900, 'the details are on the page: ' + JSON.stringify(t));
});

test('T72k a wrong value in the trace file and a very long word break neither the card nor the page (R5.u)', async (b, fake) => {
  const { page, errors, tip, box } = await openTrace(b, fake, { serves: 'Q5', change: (items) => { Object.assign(items.Q5, { up: 'UC1', path: 7, title: 'W'.repeat(400), way: ['UC1', 7] }); } });
  eq((await boxes(page, 1)).slice(0, 3).join(), '[no value],[no story],UC1 Start', 'a wrong value counts as none');
  await page.hover(box('0:Q5'));
  await page.waitForSelector(tip);
  assert((await page.textContent(tip)).includes('Nobody guesses.') && !(await page.$(tip + ' a')), 'the details, with no link');
  eq(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no sideways scroll');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T72l on a phone the metadata table of the Overview is readable: a long label wraps, and the values keep their room (R5.u)', async (b, fake) => {
  for (const width of [360, 390]) {
    const { page } = await openTrace(b, fake, { viewport: { width, height: 844 }, touch: true });
    const [dl, dd] = await Promise.all(['', ' dd'].map(async (s) => (await page.$('[data-item="1"] dl.meta-list' + s)).boundingBox()));
    assert(dd.width >= 120 && dd.x + dd.width <= dl.x + dl.width + 1, 'at ' + width + ' px: ' + JSON.stringify([dl, dd]));
  }
});

test('T72m on a phone no table of a card scrolls to the side or is cut: the rows of many columns stand as blocks, and a sentence has the whole width; a wide page keeps the table (R5.d)', async (b, fake) => {
  const word = 'se/internal/a/very/long/path/WithATestNameThatHasNoSpace';
  const rows = (cell, all) => all.map((r) => '<tr>' + r.map((c) => '<' + cell + '>' + c + '</' + cell + '>').join('') + '</tr>').join('');
  const tableOf = (head, ...body) => '<table><thead>' + rows('th', [head]) + '</thead><tbody>' + rows('td', body) + '</tbody></table>';
  const wide = tableOf(['ID', 'Point', 'Problem', 'Needs', 'Why not you', 'Proposal', 'Disposition'], ['OP1', 'Which way?', 'It has <code>' + word + '</code>.', 'decision', '<code>' + word + '</code>', 'The first way, for it needs no new file and no new test.', '']);
  const run = tableOf(['#', 'At', 'Share', 'Step', 'For'], ['1', '3 %', '&lt;1 %', '<code>Bash: go test ' + word + '</code>', 'Run the tests of the hub, for the change of its door'], ['2', '40 %', '18 %', '<code>Read: ' + word + '</code>', '']), two = tableOf(['Path', 'What'], [word, 'a file']), small = tableOf(['A', 'B'], ['1', '2']);
  const rowsOf = tableOf(['ID', 'Question', 'Met', '!', 'Evidence'], ['O1', 'Is it one thing?', 'yes', '', 'It is.'], ['O2', 'Which checks show it is done?', 'partly', '', 'the check <code>' + word + '</code> passes, and ' + word]);
  fake.add({ number: 1, title: 'CP9 Tables', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: BODY_X, body_html: H(2, 'For the person') + '<ol><li>One.</li></ol>' + H(2, 'Decisions') + rowsOf + wide + run + two + small });
  for (const view of ['queues', 'mvp']) {
    const { page, ctx } = await open(b, fake, { poll: 60000, view, viewport: { width: 1280, height: 900 } });
    await ready(page);
    if (view === 'queues') await openItem(page, 1);
    else await page.waitForSelector('#sw-body .ticket', { timeout: 5000 });
    await page.evaluate(() => { for (const d of document.querySelectorAll('main details')) d.open = true; });
    const look = async (width) => {
      await page.setViewportSize({ width, height: 900 });
      await drawn(page);
      return page.$$eval('.table-wrap', (ws) => ws.filter((w) => w.clientWidth).map((w) => {
        const cells = [...w.querySelectorAll('td')].filter((c) => c.getClientRects().length), last = cells.filter((c) => /^(Evidence|Proposal)$/.test(c.dataset.head)).pop();
        return { cols: w.querySelector('tr').children.length, line: cells.filter((c) => c.parentElement === cells[0].parentElement).map((c) => (getComputedStyle(c, '::before').content !== 'none' ? c.dataset.head + ': ' : '') + c.textContent).join(' '), text: w.textContent.slice(0, 20), stacked: w.matches('.stacked'), font: cells.map((c) => getComputedStyle(c).fontSize).join(),
          cut: [w, ...cells].some((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline'), share: last ? last.getBoundingClientRect().width / w.clientWidth : 1 };
      }));
    };
    const desk = await look(1280);
    eq(desk.map((t) => t.stacked).join(), 'false,false,false,false,false', view + ': a wide page keeps each table');
    for (const width of [360, 390, 430]) {
      const got = await look(width);
      eq(got.length, desk.length, view + ' at ' + width + ' px');
      for (const [k, t] of got.entries()) {
        assert(!t.cut && t.share > 0.85, view + ' at ' + width + ' px, cut or narrow: ' + JSON.stringify(t));
        eq(t.stacked, t.cols > 2, view + ' at ' + width + ' px, ' + t.text);
        eq(t.font.split(',')[0], desk[k].font.split(',')[0], 'the size of the text');
        if (t.text.startsWith('IDQuestion')) eq(t.line, 'O1 Is it one thing? Met: yes Evidence: It is.', view + ' at ' + width + ' px: the first row, with no empty cell');
      }
    }
    await ctx.close();
  }
});

test('T72c the page says when the trace could not be read, and why; a project that names no trace is not asked for one (R8.c)', async (b, fake) => {
  const said = async (repo) => (await page.textContent('#where .conn[data-repo="' + repo + '"] .why').catch(() => '')) || '';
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
  await until(async () => (await said('acme/broken')).includes('not checked against the trace. broken.json could not be read'), 5000, 'broken JSON');
  await until(async () => (await said('acme/odd')).includes('names the setting "dept"'), 5000, 'broken settings');
  await until(async () => (await said('acme/shut')).includes('lacks a right of the token to read its files'), 5000, 'a refused read');
  // Each repository is read by itself, so each has its own moment.
  assert(!(await said('acme/none')).includes('trace'), 'no trace is named');
  eq((await page.textContent('#repo-errors')).trim(), '', 'no red line over the cards: the list of repositories says it');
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
  await until(() => page.$eval('[data-item="1"] details.chapter[data-chapter="Design"] > summary', (s) => { const y = s.getBoundingClientRect().top - document.querySelector('.list-head').getBoundingClientRect().bottom; return y >= -1 && y < 60; }), 3000, 'the link scrolls to the Design header, in sight under the fixed heads');
  await page.setViewportSize({ width: 1280, height: 720 });
  // The item's number links to the issue on GitHub; no separate link to the full text.
  eq(await page.getAttribute('[data-item="1"] > .attrs a.num', 'href'), 'https://github.com/acme/proj/issues/1', 'the number links to the issue');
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

test('T72h the tests of a design are closed, and what stands after them is not (R4.e)', async (b, fake) => {
  const code = '### Tests\n\n```js test/x.test.js\n# no heading\nlong code\n```\n\nBottom line: 14 errors';
  fake.add({ number: 1, title: 'ER1.4 Error IDs', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: wiEdit(WI_BODY, 'Bottom line: 14 errors', code) });
  const { page, errors } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await openItem(page, 1);
  await page.$eval('[data-item="1"] details[data-chapter="Design"]', (d) => { d.open = true; });
  const at = '[data-item="1"] details[data-chapter="Design"] details[data-section="Tests"]';
  eq(await page.$eval(at, (d) => d.open), false, 'closed');
  eq(await page.textContent(at + ' > summary'), 'Tests', 'its name');
  assert((await page.textContent(at)).includes('long code'), 'the code stands in it');
  assert(!(await page.textContent(at)).includes('Bottom line:'), 'the bottom line does not');
  assert((await page.textContent('[data-item="1"] details[data-chapter="Design"]')).includes('Bottom line: 14 errors'), 'it stands after it');
  await page.click(at + ' > summary');
  await until(() => page.$eval(at, (d) => d.open), 2000, 'a tap opens it');
  await phoneCheck(page, 'a design with tests');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T72c the open points come by how much they matter: red before yellow; inside a colour what states its criticality, impact or likelihood, the highest first; then the order of the card (R5.j)', async (b, fake) => {
  const row = (id, point, disp, needs = 'mechanism') => '| ' + [id, point, 'It breaks.', needs, needs === 'decision' ? '`auto` or an opt-in: which the person wants is a product choice' : '`src/x.js` must change: it is outside `where`', 'Take it.', disp].join(' | ') + ' |\n';
  const old = /\| OP1 \| Old error texts in the help stay\. .*\n/;
  assert(old.test(WI_BODY), 'the fixture has its open point');
  const many = WI_BODY.replace(old, row('OP1', 'No word of its weight.', '') + row('OP12', 'Impact low, likelihood high.', '') + row('OP13', 'With an issue. Criticality: high.', '#2772')
    + row('OP14', 'Criticality: high.', '') + row('OP15', 'With an issue.', '#2772') + row('OP16', 'A choice for you.', '', 'decision'));
  fake.add({ number: 1, title: 'ER1.4 Error IDs', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: many });
  const { page, errors } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await openItem(page, 1);
  eq((await lineIds(page, 1)).filter((x) => x.startsWith('OP')).join(), 'OP14:r,OP12:r,OP16:r,OP1:r,OP13:y,OP15:y', 'by weight, then what the person decides, then as written');
  eq((await lineIds(page, 1)).map((x) => x.split(':')[1]).join('').replace(/r+y+/, ''), '', 'every red line before every yellow one');
  assert(await page.isVisible('[data-item="1"] details.ln[data-line="OP14"]'), 'in sight when the card opens');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('T72d an older card, and a point beside its table: each open point is in sight at the top of the card (R5.j)', async (b, fake) => {
  const html = VERSIONS + H(2, 'For the person') + '<ol><li>Summary line.</li></ol>' + H(2, 'Open') + '<ol><li><strong>The first question.</strong> More of it.</li><li>One that #12 takes.</li><li>Criticality: high. The third.</li></ol><hr><p><em>Generated by <a href="https://claude.ai/code">Claude Code</a></em></p>';
  fake.add({ number: 70, title: 'AB7 Older', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: BODY_X, body_html: html });
  const beside = WI_BODY.replace(/\n\| ID \| Point \| Problem/, '\n- Delete the user data, or keep it?\n\n| ID | Point | Problem');
  fake.add({ number: 1, title: 'ER1.4 Error IDs', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: beside });
  const { page, errors } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await openItem(page, 70);
  const points = (n) => page.$$eval('[data-item="' + n + '"] [data-open-point]', (ds) => ds.map((d) => d.dataset.colour + ':' + d.querySelector('.ltext').textContent));
  eq(JSON.stringify(await points(70)), '["r:Criticality: high.","r:The first question.","y:One that #12 takes."]', 'red first, the critical one before the others, no footer');
  assert(await page.isVisible('[data-item="70"] [data-open-point]'), 'in sight');
  assert(await page.$eval('[data-item="70"] .ticket', (t) => t.querySelector('.open-points').getBoundingClientRect().top < t.querySelector('details.fold, details.group, .summary').getBoundingClientRect().top), 'over the text of the card');
  await openItem(page, 1);
  eq(JSON.stringify(await points(1)), '["r:Delete the user data, or keep it?"]', 'the point beside the table');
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

// ---------- CP1.12: the waiting items of most value first ----------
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

test('T75 the waiting items of most value first, inputs and outputs mixed; ties to the shorter estimate, then the longer wait; the parked ones last (CP1.12, F56.a)', async (b, fake) => {
  seedValues(fake);
  const { page } = await open(b, fake, { poll: 60000, storage: { 'se-flow.repo': 'acme/proj', 'se-flow.mvps': '2' } });
  await ready(page);
  // The number of MVPs that an earlier page kept: nothing reads it.
  eq(JSON.stringify(await items(page, 'waiting')), '[12,3,11,10,6,2,1,4,7,8,9,5,13]', 'the order: 5 waits for a card, 13 is parked, whatever its value');
  eq(await count(page, 'waiting'), 13, 'the count is every waiting item');
  const help = await page.textContent('#help [data-chapter-body="queues"]');
  assert(help.includes('GitHub') && help.includes('estimate_min') && help.includes('longer wait'), 'the help states the formula');
  assert(!help.includes('MVPs') && !(await page.textContent('#settings')).includes('MVP'), 'no number of MVPs');
  await page.click('[data-item="12"] > summary button[data-act="bless"]');
  await until(async () => JSON.stringify(await items(page, 'waiting')) === '[3,11,10,6,2,1,4,7,8,9,5,13]', 3000, 'the rest keeps its order');
  await until(() => fake.issues.get(12).labels.includes('se:output-blessed'), 3000, 'the bless is written');
});

test('T78 output rows are white like the others, not green (CP1.12)', async (b, fake) => {
  seedValues(fake);
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  const colour = (sel) => page.$eval(sel, (e) => getComputedStyle(e).color + '|' + getComputedStyle(e).backgroundColor);
  const ok = await page.evaluate(() => { const s = document.createElement('span'); s.style.color = 'var(--ok)'; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; });
  eq(await colour('[data-item="2"] > summary'), await colour('[data-item="1"] > summary'), 'an output row looks like an input row');
  assert(!(await colour('[data-item="2"] .title')).startsWith(ok + '|'), 'nothing green');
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
  eq(JSON.stringify(await page.$$eval('#tabs [data-tab]', (bs) => bs.map((x) => x.dataset.tab + ':' + x.getAttribute('aria-selected')))), '["mvp:true","queues:false","plan:false","statistics:false"]', 'MVP is the first tab, and open; no Groups');
  eq(JSON.stringify(await page.$$eval('#tabs [data-tab]', (bs) => bs.map((x) => x.textContent))), '["MVP","List","Plan","Statistics"]', 'its name says what it is');
  eq(await page.$('#q-mode'), null, 'no List or Swipe mode');
  eq(await page.isVisible('#view-queues'), false, 'the list is behind its tab');
  eq(await page.$$eval('#sw-card', (c) => c.length), 1, 'one card');
  eq(await swCard(page), 12, 'the card of most value first');
  eq(await swDeck(page), '12,3,11,10,6,2,1,4,7,8,9,5,13', 'every waiting card by value, the parked one last');
  eq(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no sideways scroll at 390 px');
  eq(errors.length, 0, 'page errors ' + errors.join(' '));
  await phoneCheck(page, 'mvp');
  // A wide screen opens on MVP too, also after a reload from the list: nothing to choose.
  const { page: wide } = await open(b, fake, { poll: 60000, viewport: { width: 1280, height: 800 }, view: null });
  await ready(wide);
  eq(await wide.getAttribute('#tabs [data-tab="mvp"]', 'aria-selected'), 'true', 'a wide screen opens on MVP');
  await wide.click('#tabs [data-tab="queues"]');
  eq(await wide.isVisible('#view-queues'), true, 'List shows it');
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
  // Only parked cards are left; Park on a parked card moves it to the end and writes nothing.
  await until(async () => (await page.textContent('#sw-meta')).endsWith('· parked'), 3000, 'the parked ones come');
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
  // The list reads the rest when it opens.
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
  await swipeTouch(page, 250, 0, '#sw-meta');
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
  // A tap on a page that still coasts only stops it: the browser sends no click.
  await scrollRests(page);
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
  eq(await page.$$eval('#f-repo, #a-repo, #f-token', (fs) => fs.filter((x) => x.parentElement.querySelector(':scope > .dictate')).length), 0, 'no bubble on repository and token fields');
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
const queuesNow = (page) => page.evaluate(() => ({ waiting: [...document.querySelectorAll('[data-queue="waiting"] [data-item]')].map((e) => Number(e.dataset.item)).sort(), problems: [...document.querySelectorAll('[data-queue="problem"] [data-item]')].map((e) => Number(e.dataset.item)).sort() }));
// The requests that are no ETag ask: a read that costs rate.
const unconditional = (fake, n0) => fake.log.slice(n0).filter((r) => r.method === 'GET' && !r.inm && r.path !== '/user' && !r.path.endsWith('/rate_limit'));
const savedState = (page) => page.evaluate(() => new Promise((ok) => {
  const r = indexedDB.open('se-flow-state', 1);
  r.onerror = () => ok(null);
  // One record per card, beside the record of the page itself: here as one object, the cards in .issues.
  r.onsuccess = () => {
    const st = r.result.transaction('state').objectStore('state');
    const snap = st.get('snap'), cards = st.getAll(IDBKeyRange.bound('card ', 'card!'));
    cards.onsuccess = () => { ok(snap.result ? Object.assign(snap.result, { issues: cards.result.map((c) => c.issue), links: cards.result.filter((c) => c.dep || c.out).length }) : null); r.result.close(); };
    cards.onerror = () => ok(null);
  };
}));
test('T96 a saved state written by another page version is used as it is: the same queues as a fresh read, and only ETag asks (CP1.17, F56.a)', async (b, fake) => {
  seedCards(fake);
  const site = await hosted({ noWorker: true });
  const { page, errors } = await open(b, fake, { poll: 60000, site });
  await ready(page);
  await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'saved');
  const fresh = await queuesNow(page);
  eq(JSON.stringify(fresh), '{"waiting":[1,2],"problems":[3]}', 'a fresh read: two waiting, one real problem');
  const n0 = fake.log.length;
  const go = fake.hold();
  site.html = site.html.replace('<title>se-flow</title>', '<title>se-flow</title><!-- another page version -->');
  await page.goto(site.url + '?new' + hashOf(fake) + '&poll=60000&view=queues');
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
  const url = await inStore(page, async (s) => {
    const cut = (b) => { const m = /^---\s*\n[\s\S]*?\n---/.exec(b || ''); return m ? m[0] : ''; };
    s.v = 'cp1-17'; delete s.shape;
    for (const i of s.issues) i.body = cut(i.body);
    s.ccache = [];
    localStorage.setItem('se-flow.cache', JSON.stringify(s));
    await new Promise((ok, fail) => { const r = indexedDB.deleteDatabase('se-flow-state'); r.onsuccess = () => ok(); r.onerror = r.onblocked = () => fail(new Error('the saved state is not deleted')); });
  }, await savedState(page));
  const n0 = fake.log.length;
  const go = fake.hold();
  await page.goto(url);
  await page.waitForSelector('body[data-ready="1"]');
  const early = await queuesNow(page);
  eq(JSON.stringify(early.problems), '[]', 'no card is a problem from a cut body: ' + JSON.stringify(early));
  assert(!early.waiting.includes(1) && !early.waiting.includes(2), 'the cut cards are not read yet');
  if (!early.waiting.length) assert((await page.textContent('#sw-empty')) !== 'Nothing waits for you.', 'and nobody says that nothing waits');
  go();
  await until(async () => JSON.stringify(await queuesNow(page)) === JSON.stringify(fresh), 8000, 'read in full: the same queues as the fresh read');
  const lists = unconditional(fake, n0).filter((r) => r.path.endsWith('/issues'));
  assert(lists.length >= 1 && lists.length <= 2, 'migrated by a list read, not a full read: ' + lists.length);
  await until(async () => (await savedState(page)) !== null, 5000, 'saved in the new shape');
  eq(await page.evaluate(() => localStorage.getItem('se-flow.cache')), null, 'the old saved state is gone');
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
  // Also what a poll brings that was already on its way at the change.
  const sent = [];
  fake.onList = (rec, list) => { sent.push(...list.map((i) => i.number)); };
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
  await until(async () => (await savedState(page)).issues.find((i) => i.number === 3).title === 'AA1.3 New', 5000, 'saved again');
  eq(JSON.stringify([...new Set(await page.evaluate(() => window.__puts))].sort()), '["card acme/proj#3","snap"]', 'one card and the page\'s own record');
});

test('R5.i: where another tab emptied the saved state, the next save writes every card again', async (b, fake) => {
  for (let n = 1; n <= 5; n++) fake.add({ number: n, title: 'AA1.' + n + ' Card', body: EST(10) });
  const { page, ctx } = await open(b, fake, { poll: 100 });
  await ready(page);
  await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'saved');
  const two = await ctx.newPage();
  await two.goto(page.url());
  await inStore(two, () => new Promise((ok, fail) => {
    const r = indexedDB.open('se-flow-state', 1);
    r.onsuccess = () => { const t = r.result.transaction('state', 'readwrite'); t.objectStore('state').clear(); t.oncomplete = () => { r.result.close(); ok(); }; t.onabort = fail; };
  }));
  fake.change(3, (i) => { i.title = 'AA1.3 New'; });
  await until(async () => ((await savedState(page)) || { issues: [] }).issues.some((i) => i.title === 'AA1.3 New'), 5000, 'saved again');
  eq((await savedState(page)).issues.map((i) => i.number).sort().join(), '1,2,3,4,5', 'every card');
});

test('R5.i: a saved state with every card in one record is taken over with no read', async (b, fake) => {
  seedCards(fake);
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'saved');
  const fresh = await queuesNow(page);
  const url = await inStore(page, (s) => new Promise((ok) => {
    const r = indexedDB.open('se-flow-state', 1);
    r.onsuccess = () => { const t = r.result.transaction('state', 'readwrite'), st = t.objectStore('state'); st.clear(); st.put(Object.assign(s, { shape: 2, ccache: [], deps: [] }), 'snap'); t.oncomplete = () => { r.result.close(); ok(); }; };
  }), await savedState(page));
  const n0 = fake.log.length;
  await page.goto(url);
  await page.waitForSelector('body[data-conn="live"]', { timeout: 5000 });
  eq(JSON.stringify(await queuesNow(page)), JSON.stringify(fresh), 'the same queues');
  eq(unconditional(fake, n0).filter((r) => r.path.endsWith('/issues')).length, 0, 'no list read again');
});

// ---------- What the person answered stays theirs (SPEC R5.g) ----------
const CALM = WI_BODY.replace('| no | ! | OP1 is open. |', '| no | | OP1 is open. |');  // a design with no line to answer
const ASKS = WI_BODY.replace('| #2772 |', '| |');                                       // OP1 and D4 wait for the person
const WAITS = ['se:package', 'se:iter-2', 'se:wait-input'];
const card = (n, body = CALM, comments) => ({ number: n, title: 'TPL1.' + n + ' Card', labels: WAITS, body, comments });
const act = (n, a) => '[data-item="' + n + '"] > summary button[data-act="' + a + '"]';
// Three cards in the list; the rows of `read` are open, so an answer needs no more read.
async function inList(b, fake, o = {}, read = []) {
  for (const n of [1, 2, 3]) fake.add(card(n, n === 3 ? ASKS : CALM));
  const r = await open(b, fake, Object.assign({ poll: 60000 }, o));
  await ready(r.page);
  for (const n of read) await openItem(r.page, n);
  return r;
}
const writes = (fake) => fake.log.filter((r) => r.method !== 'GET');

// The question of a card with another text under its ID; a card's lines on the screen, with the answer pressed.
const otherOP1 = (x) => x.replace(/\| OP1 \| .*/, '| OP1 | Delete the user data on upgrade. | Old data blocks it. | decision | Delete it or keep it. | Delete it. | |');

test('R5.g: a yes is for the text it was given to: a question that changed has no answer, in any view', async (b, fake) => {
  const { page } = await inList(b, fake, { poll: 200 }, [3]);
  for (const id of ['OP1', 'D4']) await page.click(lineBtn(3, id, 'bless'));
  const pressed = () => page.$$eval('[data-item="3"] .ln [aria-pressed="true"]', (xs) => xs.map((x) => x.closest('.ln').dataset.line).join());
  eq((await pressed()).split(',').sort().join(), 'D4,OP1', 'both have a yes');
  fake.change(3, (i) => { i.body = otherOP1(i.body); });
  const at = await polls(page);
  await until(async () => (await polls(page)) > at + 1, 5000, 'a poll');
  for (let k = 0; k < 2; k++) await page.click('[data-item="3"] .fold-btn');
  await page.click('#tabs [data-tab="mvp"]');
  await page.click('#tabs [data-tab="queues"]');
  // MVP has shown the new text, so the row shows it too, and its button knows already that a question is open.
  eq(await page.getAttribute(rowBless(3), 'aria-disabled'), 'true', 'Bless waits for it');
  await until(async () => (await pressed()) === 'D4', 5000, 'the row that stayed has its own: ' + await pressed());
  eq(writes(fake).length, 0, 'nothing is written');
});

test('R5.g: Park in MVP keeps the typed comment for the card, and gives it to no other', async (b, fake) => {
  for (const n of [1, 2]) fake.add(card(n));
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
  const { page } = await inList(b, fake, {}, [1]);
  await comment(page, 1, 'My note.');
  fake.failWrite = { status: 422, body: { message: 'boom' } };
  await page.click(act(1, 'bless'));
  await until(async () => (await page.textContent('[data-item="1"] .msg')).includes('Not written: boom'), 5000, 'the reason');
  eq(await page.inputValue('[data-item="1"] .answer-text'), 'My note.', 'the note stays');
  await page.click(act(1, 'bless'));
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed'), 5000, 'the second try');
});

test('R5.g: a card whose labels GitHub refuses holds back no other card, and the page goes on reading', async (b, fake) => {
  const { page } = await inList(b, fake, { poll: 200 });
  let refuse = true;
  fake.failFn = (r) => (refuse && r.method === 'POST' && /issues\/2\/labels$/.test(r.path) ? { status: 403, body: { message: 'Issue is locked' } } : null);
  for (const n of [2, 1]) await page.click(act(n, 'bless'));
  await until(() => [1].every((n) => fake.issues.get(n).labels.includes('se:input-blessed')), 5000, 'the other is blessed');
  await until(async () => /TPL1\.2.*the label change failed/.test(await page.textContent('#banner')), 5000, 'the one says so');
  fake.add(card(9));
  await page.waitForSelector('[data-item="9"]', { timeout: 5000 });
  eq(fake.issues.get(2).comments.length, 1, 'one record, however often the page tries');
  refuse = false;
  await until(() => !fake.issues.get(2).labels.includes('se:wait-input'), 5000, 'it follows');
});

// ---------- A holiday with the cockpit on a phone (SPEC R5.k and on) ----------
const FOOT = '\n\n\n---\n_Generated by [Claude Code](https://claude.ai/code)_';
const byTool = (body) => ({ body: body + FOOT, user: { login: 'pat-person', type: 'User' } });
const sentBack = (why) => ({ body: answer('input', 'send-back', 'x') + '\n\n' + why });

test('R5.k: only an agent\'s answer to a note of the person shows, folded, under the words of the note; a message of the tool or of a bot never does', async (b, fake) => {
  const bot = (body) => ({ body, user: { login: 'github-actions[bot]', type: 'Bot' } });
  const said = [
    [sentBack('Why do we need this?'), byTool('Claimed by agent (design).\n\n<!-- flow:claim {"owner":"session:x"} -->'), byTool('The release check reads it.'), byTool('Handed in (wait-input).')],
    [sentBack('Smaller, please.'), byTool('Heartbeat of the cloud runner: https://example.com/1'), byTool('Handed in (wait-input).\n\nThis hand-in changes the text the person blessed.'), bot('Waits for you: There is no branch work/CK1.3 to merge: close the card if its work is in main, or send it back.'), byTool('Waits for you: Bless it once more.')],
    [{ body: answer('input', 'bless', 'x') }, byTool('A remark.')],
  ];
  said.forEach((comments, k) => fake.add(card(k + 1, CALM, comments)));
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  for (const n of [1, 2, 3]) await openItem(page, n);
  eq(JSON.stringify(await page.$$eval('.replies', (es) => es.map((e) => e.closest('[data-item]').dataset.item + (e.open ? ' open ' : ' folded ') + e.querySelector('summary').textContent + ' > ' + [...e.querySelectorAll('.reply-body')].map((x) => x.textContent.trim()).join('/')))),
    '["1 folded Answer to: Why do we need this? > The release check reads it."]', 'one answer, with no footer; a bless with no note has none');
  await page.click('#tabs [data-tab="mvp"]');
  await until(async () => (await page.textContent('#sw-body')).includes('Answer to: Why do we need this?'), 3000, 'in MVP too');
});

test('R5.h: a find since the last hand-in stands over the card, headed by its first sentence, before the person answers; an older one does not', async (b, fake) => {
  const find = (text, more = '') => { const c = byTool(ANSWERS.FIND + 'agent:\n\n' + text); return Object.assign(c, { body_html: renderMarkdown(c.body) + more }); };
  fake.add(card(1, CALM, [find('An old remark. The hand-in took it in.'), byTool('Handed in (wait-input).\n\n<!-- flow:tool -->'),
    find('This text replaces the design above: there is no server. A bless holds for this text.\n\nOne file.', '<pre>where: [' + 'se/internal/pages/forms/read.go, '.repeat(9) + ']</pre><table><tbody><tr><td>D1</td><td>' + 'NoRoomToBreakThisName'.repeat(6) + '</td></tr></tbody></table>'),
    Object.assign(find('A stranger wrote this.'), { author_association: 'NONE' }), find('**OP1, corrected.** The answer is no.')]));
  const { page } = await inSwipe(b, fake, { viewport: PHONE, touch: true });
  const folds = (box) => page.$$eval(box + ' .replies', (es) => es.map((e) => (e.open ? 'open ' : 'folded ') + e.querySelector('summary').textContent));
  const both = JSON.stringify(['folded OP1, corrected.', 'folded This text replaces the design above: there is no server.']);
  await until(async () => JSON.stringify(await folds('#sw-body')) === both, 5000, 'both finds, the newest first');
  const top = async (s) => (await page.locator(s).first().boundingBox()).y;
  assert(await top('#sw-body .replies') < await top('#sw-body .ticket'), 'over the card');
  eq(await page.textContent('#sw-body .newer'), 'A comment replaces this text. Bless does not cover it.', 'what a yes is not for');
  assert(await top('#sw-body .newer') < await top('#sw-body .ticket'), 'before the text that it is for');
  await page.tap('#sw-body .replies:nth-of-type(2) > summary');
  assert((await page.innerText('#sw-body .replies:nth-of-type(2)')).includes('One file.'), 'a tap opens the whole text');
  await until(async () => (await page.evaluate(() => document.documentElement.scrollWidth)) <= PHONE.width, 3000, 'and nothing scrolls to the side');
  await page.click('#tabs [data-tab="queues"]');
  await openItem(page, 1);
  eq(JSON.stringify(await folds('[data-item="1"]')), both, 'in the list too');
  eq(await page.locator('[data-item="1"] .newer').count(), 1, 'and what the yes is not for');
});

test('R5.h: a row opened before the page has read the comments of all cards waits for its own, so its find shows', async (b, fake) => {
  for (let n = 1; n <= 8; n++) fake.add(card(n, CALM, [byTool(ANSWERS.FIND + 'agent:\n\nThis text replaces the design above.')]));
  fake.add(card(9, CALM, [byTool(ANSWERS.FIND + 'agent:\n\nThis text replaces the design above.'), byTool('Handed in (wait-input).\n\n<!-- flow:tool -->')]));
  // The first five fill the reads that go at once.
  let go;
  const held = new Promise((ok) => { go = ok; });
  fake.delayFn = (r) => (/issues\/[1-5]\/comments$/.test(r.path) ? held : 0);
  const { page } = await open(b, fake, { show: 100 });
  await page.waitForSelector('[data-item="8"]');
  await openItem(page, 8);
  eq(await page.textContent('[data-item="8"] .replies > summary'), 'This text replaces the design above.', 'the find of the opened row');
  go();
  await openItem(page, 9);
  await until(() => fake.log.some((r) => /issues\/9\/comments$/.test(r.path) && r.status), 5000, 'its comments');
  eq(await page.locator('.newer').count(), 1, 'the hand-in of the other one took the newer text in');
});

test('R3.e: a design for a human says so on its card and comes last, in MVP and in the list, and can be blessed; a result does not', async (b, fake) => {
  const mark = (i) => Object.assign(i, { labels: i.labels.concat('se:with-person') });
  fake.add(mark(card(1))); fake.add(card(2));
  fake.add(mark(Object.assign(card(3, OUTPUT_BODY), { labels: ['se:package', 'se:iter-2', 'se:wait-output'] })));
  const { page } = await inSwipe(b, fake, { viewport: PHONE, touch: true });
  const words = 'for a human: in a session', meta = () => page.textContent('#sw-meta');
  await until(async () => (await page.getAttribute('#swipe', 'data-deck')).endsWith(',1'), 3000, 'the last one');
  for (let n = 0; n < 2; n++) {
    assert(!(await meta()).includes(words), 'neither the result nor the other design: ' + await meta());
    const was = await meta();
    await page.click('#sw-acts [data-act="bless"]');
    await until(async () => (await meta()) !== was, 3000, 'the next card');
  }
  eq(await meta(), 'acme/proj #1 · Design: bless the plan · ' + words, 'the card says it');
  await page.click('#tabs [data-tab="queues"]');
  assert((await attr(page, 1, 'State')).includes(words), 'the row says it');
  await page.click('#tabs [data-tab="mvp"]');
  await page.click('#sw-acts [data-act="bless"]');
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed'), 3000, 'blessed');
});

test('R5.l: the top of the page says no more that an answer is not written once it is', async (b, fake) => {
  fake.add(card(1)); fake.add(card(2));
  let refuse = true;
  fake.failFn = (r) => (refuse && r.method === 'POST' ? { status: 422, body: { message: 'Bad Gateway' } } : null);
  const { page } = await inSwipe(b, fake, { viewport: PHONE, touch: true });
  await page.tap('#sw-acts [data-act="bless"]');
  await until(async () => /Not written: Bad Gateway/.test(await page.textContent('#banner')), 5000, 'the page says it');
  refuse = false;
  for (const n of [1, 2]) {
    await page.tap('#sw-acts [data-act="bless"]');
    await until(async () => [1, 2].filter((k) => fake.issues.get(k).labels.includes('se:input-blessed')).length === n, 5000, n + ' blessed');
  }
  await until(async () => (await page.textContent('#banner')) === '', 3000, 'the message goes');
});

test('R5.k: a token that GitHub refuses asks for a new one, in one short dialog, and the page goes on where it was', async (b, fake) => {
  fake.add(card(1));
  const { page } = await inSwipe(b, fake, { viewport: PHONE, touch: true, poll: 200 });
  await page.click('#sw-acts [data-act="comment"]');
  await page.fill('#sw-text', 'Keep my words.');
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
  eq(await page.inputValue('#sw-text'), 'Keep my words.', 'the note is still there');
  eq(await page.evaluate(() => localStorage.getItem('se-flow.tokens')), '["tok-new"]', 'the refused token is gone');
});

const stored = (page, k) => page.evaluate((x) => JSON.parse(localStorage.getItem(x) || '[]'), k);

test('R5.l: with no network the answers wait on the phone, also over a restart, and go out once when it is back', async (b, fake) => {
  for (const n of [1, 2, 3]) fake.add(card(n));
  const site = await hosted();                         // its service worker opens the page with no network
  const { page, ctx, errors } = await inSwipe(b, fake, { touch: true, poll: 300, site });
  await until(() => kept(page), 5000, 'the page is kept');
  const saved = async () => { await until(async () => (await savedState(page)).opened.length === 2, 5000, 'the two cards are saved'); };
  await saved();
  await ctx.setOffline(true);
  await page.click('#sw-acts [data-act="bless"]');
  await until(async () => (await swCard(page)) === 2, 3000, 'the next card');
  await page.click('#sw-acts [data-act="comment"]');
  await page.fill('#sw-text', 'Why do we need this?');
  await page.click('#sw-acts [data-act="send-back"]');
  await until(async () => (await swCard(page)) === 3, 3000, 'the third');
  await until(async () => (await page.textContent('#banner')).includes('No connection to GitHub'), 5000, 'the reason');
  assert(await page.$('#sw-body .ticket'), 'its text is the one of the list: ' + await page.textContent('#sw-body'));
  if (!(await page.isVisible('#sw-text'))) await page.click('#sw-acts [data-act="comment"]');
  await page.fill('#sw-text', 'Half a thought');
  eq((await stored(page, 'se-flow.outbox')).length, 2, 'kept');
  // The phone drops the page, and the owner opens it again with no network.
  await page.reload();
  await ready(page);
  eq(await swDeck(page), '3', 'the answered cards do not wait again');
  eq(await page.inputValue('#sw-text'), 'Half a thought', 'what was typed is still there');
  eq(writes(fake).length, 0, 'nothing went out');
  await ctx.setOffline(false);
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed') && fake.issues.get(2).labels.includes('se:sent-back') && !fake.issues.get(2).labels.includes('se:wait-input'), 8000, 'both go out');
  await page.waitForTimeout(500);
  eq(fake.issues.get(1).comments.length + ' ' + fake.issues.get(2).comments.length, '1 1', 'once each');
  eq((await stored(page, 'se-flow.outbox')).length, 0, 'nothing waits any more');
  eq((await page.textContent('#banner')).trim(), '', 'the notice goes');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

for (const [how, again] of [['a fault of GitHub, and a restart', true], ['a fault of GitHub', false]]) {
  test('R5.l, R5.m: the text of a card that could not be read comes by itself once GitHub answers again: ' + how, async (b, fake) => {
    for (const n of [1, 2, 3, 4]) fake.add(card(n));
    const { page, errors } = await inSwipe(b, fake, { poll: 200 });
    await until(async () => (await savedState(page)).opened.length === 2, 5000, 'two cards are read');
    fake.failFn = (r) => (/\/issues\/3$/.test(r.path) && r.method === 'GET' ? { status: 502, body: { message: 'boom' } } : null);
    for (const n of [1, 2]) { eq(await swCard(page), n, 'the card'); await page.evaluate(() => document.querySelector('#sw-acts [data-act="park"]').click()); await until(async () => (await swCard(page)) !== n, 5000, 'the next one'); }
    eq(await swCard(page) + ' ' + await page.$$eval('#sw-body .ticket', (l) => l.length), '3 0', 'its text is not there');
    await page.waitForTimeout(500);
    if (again) { await page.reload(); await ready(page); }
    fake.failFn = null;
    await until(async () => (await swCard(page)) === 3 && !!(await page.$('#sw-body .ticket')), 6000, 'the text comes: ' + await page.textContent('#sw-body'));
    eq(JSON.stringify(errors), '[]', 'no page errors');
  });
}

// A design whose every chapter names its card, and a plain package: that one is no work item, so the list brings no summary of it.
const NAMED = (n) => CALM.replace('One table of IDs per package', 'Card ' + n + ': one table of IDs per package').replace('Bottom line: 14 errors', 'Bottom line: card ' + n + ', 14 errors')
  + '\n## Versions\n\n| Version | Date | Event | By | What changed |\n|---|---|---|---|---|\n| 1.0 | 2026-01-01 | created | worker | Card ' + n + ' is new. |\n';
const BLESS = '#sw-acts [data-act="bless"]', UNSEEN = 'Its text is not here yet: bless it once you see it.';
const greyed = async (page, sel) => (await page.getAttribute(sel, 'aria-disabled')) === 'true';
// Taps each fold of the chapters open, and gives what the person then reads.
const chaptersOf = async (page, at) => { for (const x of await page.$$(at + ' .chapter:not([open]) > summary')) await x.click(); return page.innerText(at); };

for (const [how, viewport] of [['no network', PHONE], ['no network', { width: 360, height: 740 }], ['GitHub asks the page to wait', PHONE]]) {
  test('R5.l, R5.m: in a tunnel MVP shows each card with the whole text of the list, and each Bless goes out once: ' + how + ', ' + viewport.width + ' wide', async (b, fake) => {
    const all = [1, 2, 3, 4, 5, 6];
    for (const n of all) fake.add(card(n, NAMED(n)));
    const { page, ctx, errors } = await inSwipe(b, fake, { viewport, touch: true, poll: 200 });
    await until(async () => (await savedState(page)).opened.length === 2, 5000, 'two cards are read');
    const wait = how !== 'no network', n0 = fake.log.length;
    if (wait) fake.failFn = () => ({ status: 429, body: { message: 'Too many requests' }, headers: { 'Retry-After': '4' } });
    else await ctx.setOffline(true);
    for (const n of all.slice(0, 5)) {
      await until(async () => (await swCard(page)) === n, 5000, 'card ' + n);
      await until(() => page.$('#sw-body .ticket'), 3000, 'the text of card ' + n + ': ' + await page.textContent('#sw-body'));
      const text = await chaptersOf(page, '#sw-body');
      for (const says of ['card ' + n + ', 14 errors', 'Card ' + n + ': one table of IDs per package', 'a person who sees an error of notes', ...(n > 2 ? ['Card ' + n + ' is new'] : [])]) assert(text.includes(says), 'card ' + n + ' shows "' + says + '": ' + text);
      assert(!/Not yet\.|<!--|Reading…|Not read yet/.test(text), 'and claims no gap: ' + text);
      eq(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no sideways scroll');
      eq(await greyed(page, BLESS), false, 'Bless is there');
      await page.tap(BLESS);
    }
    eq(await swCard(page), 6, 'the last one stays');
    await until(() => page.$('#sw-body .ticket'), 3000, 'with its text');
    eq((await stored(page, 'se-flow.outbox')).length, 5, 'five answers are kept');
    eq(writes(fake).length, 0, 'nothing went out');
    if (wait) assert(fake.log.length - n0 <= 3, 'the page asks no more while it waits: ' + fake.log.slice(n0).map((r) => r.path).join());
    // The network comes back slowly: the text that stands on the screen stays, and so does what the person opened.
    await chaptersOf(page, '#sw-body');
    await page.evaluate(() => {
      window.scrollTo(0, 200);
      window.gone = 0;
      new MutationObserver(() => { window.gone += 1; }).observe(document.querySelector('#sw-body'), { childList: true });
    });
    let go;
    const held = new Promise((ok) => { go = ok; });
    fake.delayFn = (r) => (/\/issues\/6$/.test(r.path) ? held : 0);
    fake.failFn = null;
    await ctx.setOffline(false);
    await until(() => all.slice(0, 5).every((n) => fake.issues.get(n).labels.includes('se:input-blessed')), 15000, 'all go out');
    await until(() => fake.log.some((r) => /\/issues\/6$/.test(r.path)), 8000, 'the last card is asked for');
    await page.waitForTimeout(500);
    eq(await page.evaluate(() => window.gone), 0, 'its text stays while it is read');
    eq(await greyed(page, BLESS), false, 'and so does Bless');
    go();
    await until(async () => ((await savedState(page)).opened.find(([k]) => k.endsWith('#6')) || [0, {}])[1].etag, 8000, 'it is read in full');
    await page.waitForTimeout(300);
    eq(await page.evaluate(() => window.gone + ' ' + window.scrollY), '0 200', 'nothing moves under the eyes');
    eq(all.slice(0, 5).map((n) => fake.issues.get(n).comments.length).join(), '1,1,1,1,1', 'one record each');
    eq((await stored(page, 'se-flow.outbox')).length, 0, 'nothing waits any more');
    eq(JSON.stringify(errors), '[]', 'no page errors');
  });
}

test('R5.m: with no network, a card whose text the list does not bring says so, and is not blessed', async (b, fake) => {
  for (const n of [1, 2, 3]) fake.add(card(n, INPUT_BODY));
  const { page, ctx } = await inSwipe(b, fake, { viewport: PHONE, touch: true, poll: 200 });
  await until(async () => (await savedState(page)).opened.length === 2, 5000, 'two cards are read');
  await ctx.setOffline(true);
  for (const n of [1, 2]) { await until(async () => (await swCard(page)) === n, 5000, 'card ' + n); await page.tap(BLESS); }
  await until(async () => (await page.textContent('#sw-body')).trim() === 'Not read yet', 5000, 'the third has no text');
  eq(await greyed(page, BLESS), true, 'Bless is grey');
  await page.tap(BLESS, { force: true });
  eq(await page.textContent('#sw-msg'), UNSEEN, 'and says why');
  eq((await stored(page, 'se-flow.outbox')).length, 2, 'no answer to it');
  await ctx.setOffline(false);
  await until(async () => /one thing/.test(await page.textContent('#sw-body')) && !(await greyed(page, BLESS)), 8000, 'the text comes, and Bless with it');
  eq(await page.textContent('#sw-msg'), '', 'the line goes');
});

test('R5.l: a fault of GitHub keeps the answer: it goes out by itself, once, also where the fault came after the record; and it holds back no other', async (b, fake) => {
  for (const n of [1, 2, 3]) fake.add(card(n));
  const { page, errors } = await inSwipe(b, fake, { poll: 200 });
  const banner = async () => (await page.textContent('#banner')).trim(), said = (n) => fake.issues.get(n).comments.filter((c) => /se:answer/.test(c.body)).length;
  // The record of #1 is written, and its reply is a 502; no look at #1 works after that.
  let down = true, wrote = false;
  fake.failFn = (r) => {
    if (!down || !r.path.includes('/issues/1')) return null;
    if (r.method === 'POST' && r.path.endsWith('/issues/1/comments')) { wrote = true; return { status: 502, body: { message: 'Bad Gateway' }, after: true }; }
    return wrote ? { status: 502, body: { message: 'Bad Gateway' } } : null;
  };
  await swBless(page);
  await until(async () => (await banner()) === 'TPL1.1 Card: GitHub answered 502, so your answer is kept, and goes out by itself.', 5000, 'the page says it');
  eq(said(1), 1, 'GitHub had taken the record');
  await until(async () => (await swCard(page)) === 2, 5000, 'the next card');
  await until(() => page.$('#sw-body .ticket'), 5000, 'its text');
  await swBless(page);
  await until(() => fake.issues.get(2).labels.includes('se:input-blessed'), 5000, 'the other one goes out');
  await until(async () => (await swCard(page)) === 3 && (await stored(page, 'se-flow.outbox')).length === 1, 5000, 'only the first one is on its way');
  const n0 = await polls(page);
  await until(async () => (await polls(page)) > n0 + 6, 8000, 'the page has kept what it knows');
  await page.reload();
  await ready(page);
  eq((await stored(page, 'se-flow.outbox')).length, 1, 'kept over a restart');
  await until(async () => (await swCard(page)) === 3, 5000, 'its card stays away');
  down = false;
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed'), 8000, 'it goes out by itself');
  await until(async () => (await banner()) === '', 5000, 'the notice goes');
  await page.waitForTimeout(600);
  eq([1, 2].map(said).join(), '1,1', 'one record each');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R5.m: Bless waits until the text of the card is there', async (b, fake) => {
  for (const n of [1, 2]) fake.add(card(n));
  let go;
  const held = new Promise((r) => { go = r; });
  fake.delayFn = (r) => (/\/issues\/2$/.test(r.path) ? held : 0);
  const { page } = await inSwipe(b, fake, { viewport: PHONE });
  await swBless(page);
  await until(async () => (await swCard(page)) === 2, 5000, 'the next card');
  eq((await page.textContent('#sw-body')).trim(), 'Reading…', 'its text is on its way');
  eq(await greyed(page, BLESS), true, 'Bless is grey');
  await page.click(BLESS, { force: true });
  eq(await page.textContent('#sw-msg'), UNSEEN, 'and says why');
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(400);
  eq((await swCard(page)) + ' ' + writes(fake).filter((r) => r.path.includes('/issues/2')).length, '2 0', 'nothing goes out');
  go();
  await until(async () => !(await greyed(page, BLESS)), 5000, 'Bless is back');
  assert(await page.$('#sw-body .ticket'), 'with the text');
  await swBless(page);
  await until(() => fake.issues.get(2).labels.includes('se:input-blessed'), 5000, 'blessed');
});

test('R5.m: a row of the list opened with no network, or while GitHub asks the page to wait, shows the text of the list, and Bless of an opened row waits for its text', async (b, fake) => {
  for (const n of [1, 2, 3]) fake.add(card(n, NAMED(n)));
  fake.add({ number: 4, title: 'TPL1.4 Card', labels: WAITS, body: INPUT_BODY });
  const { page, ctx, errors } = await open(b, fake, { viewport: PHONE, touch: true });
  await ready(page);
  const row = (n) => '[data-item="' + n + '"]', fold = (n) => page.tap(row(n) + ' > summary > .fold-btn');
  // On its way: grey, with its one line; folded again, the row answers as each folded row does.
  let go;
  const held = new Promise((r) => { go = r; });
  fake.delayFn = (r) => (/\/issues\/4$/.test(r.path) ? held : 0);
  await fold(4);
  await until(() => greyed(page, act(4, 'bless')), 3000, 'grey while it loads');
  await page.tap(act(4, 'bless'), { force: true });
  eq(await page.textContent(row(4) + ' .msg'), UNSEEN, 'and says why');
  await fold(4);
  await until(async () => !(await greyed(page, act(4, 'bless'))), 3000, 'a folded row can be blessed');
  await fold(4);
  go();
  await until(async () => (await page.textContent(row(4) + ' .msg')) === '', 3000, 'the text is there, and the line goes');
  eq(await greyed(page, act(4, 'bless')), false, 'Bless is back');
  await fold(4);
  const shows = async (n) => {
    await fold(n);
    await until(() => page.$(row(n) + ' .panel .ticket'), 3000, 'the text of row ' + n + ': ' + await page.textContent(row(n) + ' .panel'));
    const text = await chaptersOf(page, row(n) + ' .panel');
    assert(text.includes('Card ' + n + ': one table of IDs per package') && !text.includes('Not yet.'), 'the whole text of row ' + n + ': ' + text);
    eq(await greyed(page, act(n, 'bless')), false, 'and Bless');
    eq(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no sideways scroll');
  };
  await ctx.setOffline(true);
  await shows(1);
  await page.tap(act(1, 'bless'));
  await until(async () => (await stored(page, 'se-flow.outbox')).length === 1, 3000, 'the answer is kept');
  await ctx.setOffline(false);
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed'), 8000, 'it goes out');
  await until(async () => (await page.getAttribute('body', 'data-conn')) === 'live', 5000, 'the network is back');
  fake.failFn = () => ({ status: 429, body: { message: 'Too many requests' }, headers: { 'Retry-After': '3' } });
  await until(async () => (await page.getAttribute('body', 'data-conn')) === 'paused', 5000, 'GitHub asks the page to wait');
  const n0 = fake.log.length;
  await shows(2);
  eq(fake.log.length, n0, 'nothing is asked meanwhile');
  fake.failFn = null;
  await until(async () => (await page.getAttribute('body', 'data-conn')) === 'live', 8000, 'the wait is over');
  // Opened again, the row reads the card in full, as before.
  await fold(2);
  await fold(2);
  await until(() => page.$(row(2) + ' .panel .versions'), 5000, 'drawn by GitHub');
  // A fault is no tunnel: no text, no yes to it.
  fake.failFn = (r) => (/\/issues\/3$/.test(r.path) ? { status: 502, body: { message: 'boom' } } : null);
  await fold(3);
  await until(async () => /Could not read the issue: boom/.test(await page.textContent(row(3) + ' .panel')), 3000, 'it says so');
  eq(await greyed(page, act(3, 'bless')), true, 'Bless is grey');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R5.l, R5.m: out of the tunnel on a slow network, an answer on MVP is for the text on the screen, also when the page has read a newer one', async (b, fake) => {
  for (const n of [1, 2, 3]) fake.add(card(n, NAMED(n), [{ body: 'A plain word.' }]));
  const { page, ctx, errors } = await inSwipe(b, fake, { viewport: PHONE, touch: true });
  await until(async () => (await savedState(page)).opened.length === 2, 5000, 'two cards are read');
  await ctx.setOffline(true);
  await page.tap('#sw-acts [data-act="park"]');
  await until(async () => (await page.getAttribute('body', 'data-conn')) === 'offline', 5000, 'the page knows');
  eq(await swCard(page), 2, 'the second');
  fake.change(3, (i) => { i.body = i.body.replace('Card 3: one table', 'Card 3: two tables'); });
  let go;
  const held = new Promise((r) => { go = r; });
  fake.delayFn = (r) => (/\/issues\/3$/.test(r.path) ? 0 : held);
  await ctx.setOffline(false);
  await page.tap('#sw-acts [data-act="park"]');
  await until(() => fake.log.some((r) => /\/issues\/3\/comments/.test(r.path)), 5000, 'the new text is read, its comments are on their way');
  eq((await swCard(page)) + ' ' + /Card 3: one table/.test(await chaptersOf(page, '#sw-body')), '3 true', 'the text of the list is on the screen');
  await page.tap(BLESS);
  go();
  await until(async () => !(await stored(page, 'se-flow.outbox')).length, 8000, 'the answers are settled');
  eq(writes(fake).filter((r) => /\/issues\/3\//.test(r.path)).length, 0, 'nothing is written on the text nobody saw');
  await until(async () => /your answer was not sent/.test(await page.textContent('#lost ul') + await page.textContent('#sw-msg')), 3000, 'it says that the text changed');
  if ((await swCard(page)) !== 3) await page.tap('#sw-acts [data-act="park"]');
  await until(async () => (await swCard(page)) === 3 && /Card 3: two tables/.test(await page.textContent('#sw-body')), 5000, 'it waits again, with the new text');
  await page.tap(BLESS);
  await until(() => fake.issues.get(3).labels.includes('se:input-blessed'), 8000, 'seen, it is blessed');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R5.l, R5.m: a row left open in the list, whose card MVP has read anew: its answer is for the text it shows, and opened again it shows the new one', async (b, fake) => {
  for (const n of [1, 2]) fake.add(card(n, NAMED(n)));
  const { page } = await open(b, fake, { viewport: PHONE, poll: 200 });
  await ready(page);
  for (const n of [1, 2]) await openItem(page, n);
  const says = async (n) => /two tables of IDs/.test(await page.textContent('[data-item="' + n + '"] .panel')) ? 'new' : 'old';
  for (const n of [1, 2]) fake.change(n, (i) => { i.body = i.body.replace('one table', 'two tables'); i.body_html = undefined; });
  await page.waitForTimeout(600);
  await page.click('#tabs [data-tab="mvp"]');
  await until(async () => (await savedState(page)).opened.filter(([, o]) => /two tables/.test(o.issue.body)).length === 2, 5000, 'MVP reads both');
  await page.click('#tabs [data-tab="queues"]');
  eq((await says(1)) + ' ' + (await says(2)), 'old old', 'the rows the person reads stay');
  await page.click(act(1, 'bless'));
  await until(async () => !(await stored(page, 'se-flow.outbox')).length, 5000, 'the answer is settled');
  eq(writes(fake).length, 0, 'nothing is written on the text the row did not show');
  await until(async () => /your answer was not sent/.test(await page.textContent('[data-item="1"] .msg')) && (await says(1)) === 'new', 3000, 'it says that the text changed, and shows it');
  for (let n = 0; n < 2; n += 1) await page.click('[data-item="2"] > summary > .fold-btn');
  await until(async () => (await says(2)) === 'new', 5000, 'opened again, the new text');
});

for (const [how, after] of [['a fault of GitHub', 'se:package,se:iter-2,se:input-blessed'], ['a new text', WAITS.join()]]) {
  test('R5.l: the reply to a record gets lost, then ' + how + ': the page does not say that the answer is not written, and writes it once', async (b, fake) => {
    const { page, ctx } = await inList(b, fake, { poll: 200 }, [1]);
    await ctx.route('**/issues/1/comments', async (r) => { if (r.request().method() !== 'POST') return r.continue(); await r.fetch(); await ctx.setOffline(true); await r.abort(); });
    const said = [];
    await ctx.exposeBinding('says', (_, x) => { said.push(x); });
    await page.evaluate(() => new MutationObserver(() => window.says(document.body.innerText)).observe(document.body, { childList: true, subtree: true, characterData: true }));
    await page.click(act(1, 'bless'));
    await until(async () => fake.issues.get(1).comments.length === 1 && (await page.textContent('#banner')).includes('No connection'), 5000, 'GitHub has it, the page does not know');
    await ctx.unroute('**/issues/1/comments');
    let faults = 0;
    if (how === 'a new text') fake.change(1, (i) => { i.body = i.body.replace('14 errors get', '15 errors get'); });
    else fake.failFn = (r) => (/\/issues\/1$/.test(r.path) && faults++ < 2 ? { status: 502, body: { message: 'boom' } } : null);
    await ctx.setOffline(false);
    await until(async () => !(await stored(page, 'se-flow.outbox')).length, 8000, 'settled');
    await page.waitForTimeout(500);
    eq(said.filter((x) => /Not written|not sent/.test(x)).length, 0, 'no such word');
    eq(fake.issues.get(1).comments.length + ' ' + fake.issues.get(1).labels.join(), '1 ' + after, 'one record');
    eq((await items(page, 'waiting')).includes(1), how === 'a new text', 'a new text waits for its own answer');
  });
}

test('R5.m: a new title, and the mark that a card is for a human, show on the MVP card on screen, and an open chapter stays open', async (b, fake) => {
  fake.add(card(1));
  const { page } = await inSwipe(b, fake, { poll: 200 });
  await page.click('#sw-body .chapter:not([open]) > summary');
  const folds = await page.$$eval('#sw-body .chapter[open]', (l) => l.length);
  fake.change(1, (i) => { i.title = 'TPL1.1 New name'; });
  await until(async () => (await page.textContent('#sw-title')) === 'TPL1.1 New name', 4000, 'the new title: ' + await page.textContent('#sw-title'));
  fake.change(1, (i) => { i.labels = WAITS.concat('se:with-person'); });
  await until(async () => (await page.textContent('#sw-meta')).includes('for a human'), 4000, 'for a human: ' + await page.textContent('#sw-meta'));
  eq(await page.$$eval('#sw-body .chapter[open]', (l) => l.length), folds, 'the chapter stays open');
});

test('R5.m: out of the tunnel, the drawn text takes the place of the text as written while no chapter is open', async (b, fake) => {
  for (const n of [1, 2, 3]) fake.add(card(n, NAMED(n)));
  const { page, ctx } = await inSwipe(b, fake, { poll: 200 });
  await until(async () => (await savedState(page)).opened.length === 2, 5000, 'two cards are read');
  await ctx.setOffline(true);
  for (const n of [1, 2]) { await until(async () => (await swCard(page)) === n, 5000, 'card ' + n); await swBless(page); }
  const raw = () => page.$$eval('#sw-body .section-body > pre', (l) => l.length);
  await until(async () => (await swCard(page)) === 3 && (await raw()) > 0, 5000, 'the third, as written');
  let go;
  const held = new Promise((r) => { go = r; });
  fake.delayFn = (r) => (/\/issues\/3$/.test(r.path) ? held : 0);
  await ctx.setOffline(false);
  await until(async () => (await page.getAttribute('body', 'data-conn')) === 'live' && !(await page.isVisible('#banner')), 8000, 'the network is back');
  const at = () => page.$eval('#sw-body .bottom-line', (x) => x.getBoundingClientRect().top), was = await at();
  go();
  await until(async () => (await raw()) === 0 && !!(await page.$('#sw-body .versions')), 8000, 'drawn');
  // The browser scrolls by whole pixels.
  const moved = Math.abs((await at()) - was);
  assert(moved <= 1, 'the lines stay under the eyes: moved by ' + moved);
  eq(await swCard(page), 3, 'the same card');
});

test('R5.l: the network goes after the record and before the label: the label follows', async (b, fake) => {
  const { page, ctx } = await inList(b, fake, {}, [1]);
  fake.failFn = (r) => { if (r.method === 'POST' && r.path.endsWith('/issues/1/comments')) { ctx.setOffline(true); } return null; };
  await page.click(act(1, 'bless'));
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
  const { page, ctx } = await inList(b, fake, {}, [1]);
  // The last request reaches GitHub, and its answer does not reach the page.
  await ctx.route('**/issues/1/labels/**', async (r) => { await r.fetch(); await r.abort(); });
  await page.click(act(1, 'bless'));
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

test('R5.l: a card that changed somewhere else gets nothing written: the answer is thrown away, and one short sentence says so, once', async (b, fake) => {
  const { page, ctx } = await inList(b, fake, {}, [1, 3]);
  // Another tab, or a worker, was first: once with the state, once with the text.
  await ctx.setOffline(true);
  await comment(page, 3, 'Why do we need this?');
  await page.click(act(3, 'send-back'));
  await page.click(act(1, 'bless'));
  await page.waitForTimeout(300);
  fake.change(3, (i) => { i.labels = ['se:package', 'se:iter-2', 'se:build']; });
  fake.change(1, (i) => { i.body = i.body.replace('14 errors get', '15 errors get'); });
  await ctx.setOffline(false);
  const SAYS = 'This issue changed somewhere else, your answer was not sent. Reload.';
  // The card that is gone from the screen is named at the top; the other one says it in its place, with its new text.
  await until(async () => (await page.textContent('#lost ul')) === 'TPL1.3 Card ' + SAYS, 8000, 'the one that is gone: ' + await page.textContent('#lost ul'));
  await until(async () => (await page.textContent('[data-item="1"] .msg')) === SAYS, 8000, 'the one that waits');
  assert((await page.textContent('[data-item="1"] .panel')).includes('15 errors get'), 'its new text');
  eq(writes(fake).length, 0, 'nothing written');
  eq((await stored(page, 'se-flow.outbox')).length, 0, 'thrown away');
  eq(fake.issues.get(3).labels.join(), 'se:package,se:iter-2,se:build', 'the worker keeps the card');
  await page.click('#lost > button');
  await ready(page);
  eq(await page.isVisible('#lost'), false, 'gone after the reload');
});

test('R5.l: an answer that another tab has sent is not sent again, and a card that waits again shows in both tabs', async (b, fake) => {
  const { page, ctx } = await inList(b, fake, { poll: 200 }, [1]);
  await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'saved');
  await ctx.setOffline(true);
  await page.click(act(1, 'bless'));
  await page.waitForTimeout(300);
  const two = await ctx.newPage();
  await ctx.setOffline(false);
  await until(() => !fake.issues.get(1).labels.includes('se:wait-input'), 10000, 'it is out');
  await two.goto(page.url());
  await ready(two);
  await page.waitForTimeout(500);
  eq(fake.issues.get(1).comments.length, 1, 'one record');
  fake.change(1, (i) => { i.labels = WAITS.slice(); });
  for (const p of [page, two]) {
    await until(async () => (await items(p, 'waiting')).sort().join() === '1,2,3', 5000, 'it waits again in each tab').catch(async (e) => {
      const saw = async (x) => ({ waiting: await items(x, 'waiting'), buffer: await items(x, 'buffer'), ...await x.evaluate(() => ({ body: { ...document.body.dataset }, banner: document.querySelector('#banner').textContent, outbox: localStorage.getItem('se-flow.outbox') })) });
      throw new Error(e.message + '; the first tab saw ' + JSON.stringify(await saw(page)) + '; the second ' + JSON.stringify(await saw(two))
        + '; GitHub has ' + fake.issues.get(1).labels.join() + '; the last requests: ' + fake.log.slice(-15).map((r) => r.t % 100000 + ' ' + r.method + ' ' + r.path + ' ' + r.status).join(', '));
    });
  }
});

test('R5.l: a second tab that looks while an answer goes out sends it no second time, and says nothing of it', async (b, fake) => {
  const { page, ctx } = await inList(b, fake, { poll: 60000 }, [1, 2]);
  const two = await ctx.newPage();
  await two.goto(page.url());
  await ready(two);
  // Once with the record on its way, once with the label.
  for (const [n, end] of [[1, '/comments'], [2, '/labels']]) {
    let go;
    const late = new Promise((r) => { go = r; });
    fake.delayFn = (r) => (r.method === 'POST' && r.path.endsWith(end) ? late : 0);
    await page.click(act(n, 'bless'));
    await until(() => fake.log.some((r) => r.method === 'POST' && r.path.endsWith(n + end)), 5000, 'on its way');
    const n0 = fake.log.length;
    await two.evaluate(() => window.dispatchEvent(new Event('online')));
    await until(() => fake.log.slice(n0).some((r) => isListPoll(r) && r.status), 5000, 'the other tab has asked');
    await two.waitForTimeout(500);
    go();
    await until(async () => !(await stored(page, 'se-flow.outbox')).length, 5000, 'it is out');
    await two.waitForTimeout(500);
    eq(fake.issues.get(n).comments.length, 1, 'one record');
  }
  for (const p of [page, two]) eq(await p.isVisible('#lost'), false, 'no tab says that an answer was not sent');
});

// Two tabs of one browser on the list; the first one has blessed card 1 with no network, and only the second one has it back.
async function twoTabs(b, fake, text) {
  const { page: one, ctx } = await inList(b, fake, { poll: 60000 }, [1]);
  const two = await ctx.newPage();
  await two.goto(one.url());
  await ready(two);
  await one.route('**/repos/**', (r) => r.abort());
  if (text) await comment(one, 1, text);
  await one.click(act(1, 'bless'));
  await until(async () => (await stored(one, 'se-flow.outbox')).length === 1 && !(await items(one, 'waiting')).includes(1), 5000, 'it waits in the first tab');
  const look = (p) => p.evaluate(() => window.dispatchEvent(new Event('online')));
  return { one, two, ctx, look, url: one.url() };
}

test('R5.l: an answer that another tab sends and GitHub refuses comes back in each tab, with the reason, and after a reload', async (b, fake) => {
  for (const status of [422, 403]) {
    fake.issues.clear(); fake.failFn = null;
    const says = status === 403 ? 'Not written: ' : 'No comment today';  // for a 403 the page speaks of the token
    const { one, two, ctx, look, url } = await twoTabs(b, fake, 'Use the short name.');
    fake.failFn = (r) => (r.method === 'POST' ? { status, body: { message: 'No comment today' } } : null);
    await look(two);
    await until(async () => !(await stored(two, 'se-flow.outbox')).length, 5000, status + ': it is over');
    await until(async () => (await items(one, 'waiting')).includes(1), 5000, status + ': it waits again in the tab that gave it');
    await until(async () => (await one.textContent('[data-item="1"] .msg')).includes(says), 5000, status + ': with the reason: ' + await one.textContent('[data-item="1"] .msg'));
    eq(await one.inputValue('[data-item="1"] .answer-text'), 'Use the short name.', status + ': and the words');
    eq((await items(two, 'waiting')).includes(1), true, status + ': and in the other one');
    assert((await two.textContent('#banner')).includes(says), status + ': the reason there');
    await one.waitForTimeout(500);
    for (const p of [one, two]) await p.close();
    const three = await ctx.newPage();
    await three.goto(url);
    await ready(three);
    eq((await items(three, 'waiting')).includes(1), true, status + ': a tab that opens later has it too');
    await ctx.close();
  }
});

test('R5.l: a refusal that no eye has seen is said when the page opens', async (b, fake) => {
  const { one, two, ctx, look, url } = await twoTabs(b, fake);
  await one.close();
  await two.evaluate(() => Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' }));
  fake.failFn = (r) => (r.method === 'POST' ? { status: 422, body: { message: 'No comment today' } } : null);
  await look(two);
  await until(async () => !(await stored(two, 'se-flow.outbox')).length, 5000, 'it is over');
  await two.close();
  for (const [n, said] of [[1, true], [2, false]]) {
    const p = await ctx.newPage();
    await p.goto(url);
    await ready(p);
    await p.waitForTimeout(300);
    eq((await p.textContent('#banner')).includes('No comment today'), said, 'opened ' + n + ' times: ' + await p.textContent('#banner'));
    eq((await items(p, 'waiting')).includes(1), true, 'and it waits');
    await p.close();
  }
});

// Tabs of one browser on MVP; the first one has sent issue 1 back with words and no network, and is closed. `meanwhile` acts in the second one first.
async function refusedOnMvp(b, fake, words, meanwhile) {
  const { page: one, ctx } = await inSwipe(b, fake);
  const [three, two] = [await ctx.newPage(), await ctx.newPage()];
  for (const p of [three, two]) { await p.goto(one.url()); await ready(p); }
  await until(async () => (await swCard(two)) === 1 && !(await greyed(two, BLESS)), 5000, 'the second tab has the issue on MVP');
  await one.route('**/repos/**', (r) => r.abort());
  await one.click('#sw-acts [data-act="comment"]');
  await one.fill(swText, words);
  await one.click('#sw-acts [data-act="send-back"]');
  await until(async () => (await stored(one, 'se-flow.outbox')).length === 1, 5000, 'it waits');
  await one.close();
  fake.failFn = (r) => (r.method === 'POST' && r.path.endsWith('/comments') ? { status: 422, body: { message: 'No comment today' } } : null);
  if (meanwhile) await meanwhile(two);
  await two.evaluate(() => window.dispatchEvent(new Event('online')));
  await until(async () => !(await stored(two, 'se-flow.outbox')).length, 5000, 'refused');
  return { two, three, ctx };
}
const typeOnMvp = async (p, text) => { await p.click('#sw-acts [data-act="comment"]'); await p.fill(swText, text); };
for (const [how, mine, want] of [['nothing typed there', '', 'The scope is wrong.'], ['other words typed there', 'And so is the name.', 'The scope is wrong. And so is the name.'], ['words typed there that begin alike', 'The scope', 'The scope is wrong. The scope']]) {
  test('R5.l: two tabs, the one that gave the answer is closed, and GitHub refuses it while the other has the issue on MVP: the words of both stand in its box, also after a reload: ' + how, async (b, fake) => {
    for (const n of [1, 2]) fake.add(card(n));
    const { two, ctx } = await refusedOnMvp(b, fake, 'The scope is wrong.', mine && ((p) => typeOnMvp(p, mine)));
    eq(await swCard(two) + ' ' + await two.inputValue(swText), '1 ' + want, 'the words of both');
    eq(await two.isVisible(swText), true, 'in sight');
    eq(await two.textContent('#sw-msg'), 'Not written: No comment today.', 'the reason stands with them');
    assert((await two.textContent('#banner')).includes('Your words are kept in the comment of this issue on MVP.'), 'the top says where they are: ' + await two.textContent('#banner'));
    // The phone may stop the page at any moment: they are kept already.
    eq(JSON.stringify((await two.evaluate(() => JSON.parse(localStorage.getItem('se-flow.typed')))).notes), JSON.stringify([['acme/proj#1', want]]), 'kept at once');
    await two.reload();
    await ready(two);
    await until(async () => (await swCard(two)) === 1, 5000, 'the issue again');
    eq(await two.inputValue(swText), want, 'after a reload, once');
    fake.failFn = null;
    await two.click('#sw-acts [data-act="send-back"]');
    await until(() => fake.issues.get(1).labels.includes('se:sent-back'), 5000, 'the next tap sends them');
    assert(fake.issues.get(1).comments[0].body.includes(want), 'all of them: ' + fake.issues.get(1).comments[0].body);
    await ctx.close();
  });
}

test('R5.l: two tabs, a refused answer comes back to an issue that the other tab has parked with words of its own: both are kept beside it', async (b, fake) => {
  for (const n of [1, 2]) fake.add(card(n));
  const { two } = await refusedOnMvp(b, fake, 'The scope is wrong.', async (p) => { await typeOnMvp(p, 'And so is the name.'); await p.click('#sw-acts [data-act="park"]'); await until(async () => (await swCard(p)) === 2, 5000, 'the next one'); });
  await until(() => fake.issues.get(1).labels.includes('se:parked'), 5000, 'parked');
  eq(await two.inputValue(swText), '', 'the one on screen has none of it');
  await two.click('#sw-acts [data-act="park"]');
  await until(async () => (await swCard(two)) === 1, 5000, 'the first again');
  eq(await two.inputValue(swText) + ' ' + await two.textContent('#sw-msg'), 'The scope is wrong. And so is the name. Not written: No comment today.', 'the words of both, and why');
});

test('R5.l: three tabs, a refused answer whose words one of them holds: the others, which have none, do not take them away when the browser closes', async (b, fake) => {
  for (const n of [1, 2]) fake.add(card(n));
  const { two, three, ctx } = await refusedOnMvp(b, fake, 'The scope is wrong.');
  const url = two.url();
  await two.close({ runBeforeUnload: true });
  await until(() => two.isClosed(), 5000, 'closed');
  await three.goto('about:blank');
  const again = await ctx.newPage();
  await again.goto(url);
  await ready(again);
  await until(async () => (await swCard(again)) === 1, 5000, 'the issue');
  eq(await again.inputValue(swText), 'The scope is wrong.', 'the words, once');
});

test('R5.l: two tabs, a refused answer with a note on a line: the note comes back too, in the tab that did not give the answer', async (b, fake) => {
  const { page: one, ctx } = await inList(b, fake, {}, [3]);
  const two = await ctx.newPage();
  await two.goto(one.url());
  await ready(two);
  await one.route('**/repos/**', (r) => r.abort());
  await one.click(lineBtn(3, 'OP1', 'send-back'));
  if (!(await one.isVisible('[data-item="3"] .ln[data-line="OP1"] .answer-text'))) await one.click(lineBtn(3, 'OP1', 'comment'));
  await one.fill('[data-item="3"] .ln[data-line="OP1"] .answer-text', 'Keep the data.');
  await comment(one, 3, 'Not yet.');
  await one.click(act(3, 'send-back'));
  await until(async () => (await stored(one, 'se-flow.outbox')).length === 1, 5000, 'it waits');
  await one.close();
  fake.failFn = (r) => (r.method === 'POST' ? { status: 422, body: { message: 'No comment today' } } : null);
  await two.evaluate(() => window.dispatchEvent(new Event('online')));
  await until(async () => !(await stored(two, 'se-flow.outbox')).length, 5000, 'it is over');
  eq((await two.evaluate(() => JSON.parse(localStorage.getItem('se-flow.typed')))).notes.map((x) => x.join(' ')).join(), 'acme/proj#3 Not yet. OP1: Keep the data.', 'all words');
});

test('R5.l: a browser with no room left loses no answer: it goes out from memory, and one sentence says that the page must stay open', async (b, fake) => {
  const { page } = await inList(b, fake, { poll: 60000 }, [1, 2]);
  await page.evaluate(() => {
    const { setItem } = Storage.prototype;
    window.full = true;
    Storage.prototype.setItem = function (k, v) { if (window.full && String(v).length > (this.getItem(k) || '').length) throw new DOMException('full', 'QuotaExceededError'); return setItem.call(this, k, v); };
  });
  await page.route('**/repos/**', (r) => r.abort());
  await page.click(act(1, 'bless'));
  await page.waitForTimeout(700);
  await page.click(act(2, 'bless'));
  await until(async () => (await page.textContent('#banner')).includes('no room'), 5000, 'it says so: ' + await page.textContent('#banner'));
  await page.unroute('**/repos/**');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await until(() => [1, 2].every((n) => fake.issues.get(n).labels.includes('se:input-blessed') && !fake.issues.get(n).labels.includes('se:wait-input')), 8000, 'both are out');
  await until(async () => !(await page.textContent('#banner')).trim(), 5000, 'and the sentence goes');
  eq(fake.issues.get(1).comments.length + ' ' + fake.issues.get(2).comments.length, '1 1', 'once each');
});

test('R5.l: answers of two tabs in the same moment all go out, once, and none is called unsent', async (b, fake) => {
  for (const n of [1, 2, 3, 4, 5, 6]) fake.add(card(n));
  const { page: one, ctx } = await open(b, fake, { poll: 60000 });
  await ready(one);
  const two = await ctx.newPage();
  await two.goto(one.url());
  await ready(two);
  fake.delayMs = 10;
  for (const [n, m] of [[1, 2], [3, 4], [5, 6]]) {
    const tap = (p, x) => p.evaluate((q) => document.querySelector(q).click(), act(x, 'bless'));
    await Promise.all([tap(one, n), one.waitForTimeout(20).then(() => tap(two, m))]);
    await until(() => [n, m].every((x) => !fake.issues.get(x).labels.includes('se:wait-input')), 8000, n + ' and ' + m + ' are out');
  }
  await one.waitForTimeout(800);
  for (const n of [1, 2, 3, 4, 5, 6]) eq(fake.issues.get(n).comments.length, 1, 'one record on ' + n);
  for (const p of [one, two]) eq(await p.isVisible('#lost'), false, 'no tab says that an answer was not sent: ' + await p.textContent('#lost'));
});

test('R5.l: a comment that GitHub took, and whose reply got lost, is not written again', async (b, fake) => {
  const { page, ctx } = await inList(b, fake, { poll: 60000 }, [1]);
  await ctx.route('**/issues/1/comments', async (r) => { if (r.request().method() !== 'POST') return r.continue(); await r.fetch(); await r.abort(); });
  await page.click(act(1, 'bless'));
  await until(() => fake.issues.get(1).comments.length === 1, 5000, 'GitHub has it');
  await until(async () => (await page.textContent('#banner')).includes('No connection'), 5000, 'the page does not know');
  await ctx.unroute('**/issues/1/comments');
  await page.reload();
  await until(() => !fake.issues.get(1).labels.includes('se:wait-input'), 8000, 'the labels follow');
  eq(fake.issues.get(1).comments.length, 1, 'one record');
});

test('R5.l: a record of an earlier yes is not taken for the one whose way to GitHub failed', async (b, fake) => {
  const { page, ctx } = await inList(b, fake, { poll: 60000 }, [1]);
  await page.click(act(1, 'bless'));
  await until(async () => !fake.issues.get(1).labels.includes('se:wait-input') && !(await stored(page, 'se-flow.outbox')).length, 5000, 'the first yes');
  // The tool sends it back, and it waits again with the same text.
  fake.change(1, (i) => { i.comments.push(fake.mkComment({ body: 'Sent back by the tool.' })); i.labels = WAITS.slice(); });
  await page.reload();
  await ready(page);
  await until(async () => (await items(page, 'waiting')).includes(1), 5000, 'it waits again');
  await ctx.route('**/issues/1/comments', (r) => (r.request().method() === 'POST' ? r.abort() : r.continue()));
  await page.click(act(1, 'bless'));
  await until(async () => (await page.textContent('#banner')).includes('No connection'), 5000, 'the second yes does not get there');
  fake.change(1, (i) => { i.comments.push(fake.mkComment({ body: 'A word of somebody else.' })); });
  await ctx.unroute('**/issues/1/comments');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await until(() => !fake.issues.get(1).labels.includes('se:wait-input'), 8000, 'the labels');
  const said = fake.issues.get(1).comments.map((c) => (/se:answer/.test(c.body) ? 'yes' : 'word'));
  eq(said.join(), 'yes,word,word,yes', 'the second yes has its own record');
});

test('R5.s: whatever filter the device remembers, the page opens', async (b, fake) => {
  for (const n of [1, 2]) fake.add(card(n));
  const deep = '('.repeat(2000) + 'a' + ')'.repeat(2000), nots = 'not '.repeat(5000) + 'a';
  for (const list of [{ words: deep, good: deep }, { words: nots, good: nots }, { words: '(', good: '(' }, { words: 7, good: {} }, { picked: { gone: ['x'], group: 'TPL1' } }]) {
    const { page, ctx, errors } = await open(b, fake, { poll: 60000, storage: { 'se-flow.list': JSON.stringify(list) } });
    await ready(page);
    const what = JSON.stringify(list).slice(0, 40);
    eq((await items(page, 'waiting')).sort().join(), '1,2', what);
    eq(errors.join(), '', what);
    await page.evaluate((x) => { const f = document.querySelector('.list-find'); f.value = x; f.dispatchEvent(new Event('input')); }, deep);
    assert((await page.textContent('.list-why')).includes('cannot read'), 'typed, it says why: ' + await page.textContent('.list-why'));
    await ctx.close();
  }
});

test('R5.s: no text in the filter can lock the page, also one that an earlier version kept; a title with a colon is found', async (b, fake) => {
  const bad = '/^(\\w+\\s?)*$/', stars = '*a'.repeat(40) + 'b';
  for (const n of [1, 2]) fake.add(Object.assign(card(n), { title: 'TPL1.' + n + ' ' + (n === 1 ? 'a'.repeat(200) : 'R5.d: the page says issue') }));
  const { page } = await open(b, fake, { poll: 60000, storage: { 'se-flow.list': JSON.stringify({ words: bad, good: bad }) } });
  await ready(page);
  const find = async (words) => { await page.evaluate((x) => { const f = document.querySelector('.list-find'); f.value = x; f.dispatchEvent(new Event('input')); }, words); return (await items(page, 'waiting')).join(); };
  for (const x of [bad, stars]) { const t = Date.now(); await find(x); assert(Date.now() - t < 2000, x + ' took ' + (Date.now() - t) + ' ms'); }
  eq(await find('R5.d: the page says issue'), '2', 'a pasted title');
  eq(await find('page nosuch: says'), '', 'each word counts');
  eq(await find('issue: r5.d'), '2', 'a column still is one');
});

test('R5.l: a card that was just answered does not wait again when the page opens before its next look, with and without a network', async (b, fake) => {
  for (const n of [1, 2, 3]) fake.add(card(n));
  const site = await hosted();
  const { page, ctx } = await inSwipe(b, fake, { poll: 60000, site });
  await until(() => kept(page), 5000, 'the page is kept');
  await until(async () => (await savedState(page)).opened.length === 2, 5000, 'the cards are saved');
  const out = (n) => until(async () => !(await stored(page, 'se-flow.outbox')).length && !fake.issues.get(n).labels.includes('se:wait-input'), 5000, 'the answer is out').then(() => until(async () => (await savedState(page)).moved.some(([k]) => k.endsWith('#' + n)), 5000, 'and saved'));
  await page.click('#sw-acts [data-act="bless"]');
  await out(1);
  await ctx.setOffline(true);
  await page.reload();
  await ready(page);
  eq(await swDeck(page), '2,3', 'without a network');
  // One that is still on its way is no problem either.
  await page.click('#sw-acts [data-act="bless"]');
  await page.reload();
  await ready(page);
  await page.click('[data-tab="queues"]');
  eq((await items(page, 'problem')).join(), '', 'no answered card is a problem');
  eq((await items(page, 'buffer')).sort().join(), '1,2', 'both are answered');
  await page.click('[data-tab="mvp"]');
  await ctx.setOffline(false);
  await out(2);
  await page.reload();
  await ready(page);
  eq(await swCard(page), 3, 'with a network');
  await until(async () => (await page.getAttribute('body', 'data-conn')) === 'live', 5000, 'live');
  eq(await swCard(page), 3, 'and it stays');
});

test('R5.l: a token that runs out in the middle loses no answer', async (b, fake) => {
  const { page } = await inList(b, fake, {}, [1]);
  const old = fake.tokens[TOKEN];
  delete fake.tokens[TOKEN];
  await page.click(act(1, 'bless'));
  await page.waitForSelector('#renew[open]', { timeout: 5000 });
  fake.tokens['tok-new'] = old;
  await page.fill('#r-token', 'tok-new');
  await page.click('#r-save');
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed'), 5000, 'it goes out with the new token');
  eq(fake.issues.get(1).comments.length, 1, 'once');
});

// ---------- A move that was cut short (SPEC R5.l), and a card that waits again (R5.m) ----------
// Cuts one call of an answer in this tab: `window.cut = { method, path, how }`, each time until it is null. The ways a
// network goes: 'before': the call never leaves; 'after': GitHub has it, and its reply is lost; 'body': the reply ends in the
// middle; 'hang': GitHub has it, and nothing more is ever heard; 'silence': the same, and GitHub never got it, as in a train.
const IS_BLESSED = 'se:package,se:iter-2,se:input-blessed';
const cutter = () => {
  const { fetch } = window;
  window.cutBy = 0;
  window.fetch = async (url, o = {}) => {
    const c = window.cut, hit = c && (o.method || 'GET') === c.method && new RegExp(c.path).test(new URL(url).pathname) && (c.method !== 'GET' || /full/.test(o.headers.Accept));
    if (!hit) return fetch(url, o);
    window.cutBy += 1;
    if (c.how === 'before') throw new TypeError('Failed to fetch');
    const silent = () => new Promise((ok, no) => { if (o.signal) o.signal.addEventListener('abort', () => no(o.signal.reason)); });
    if (c.how === 'silence') return silent();
    const r = await fetch(url, o);
    if (c.how === 'after') throw new TypeError('Failed to fetch');
    if (c.how === 'body') return new Response(new ReadableStream({ start(s) { s.error(new TypeError('network error')); } }), { status: r.status, headers: r.headers });
    return silent();
  };
};
const CALLS_OF_ANSWER = { 'the read': { method: 'GET', path: '/issues/1$' }, 'the record': { method: 'POST', path: '/issues/1/comments$' }, 'the new label': { method: 'POST', path: '/issues/1/labels$' }, 'the old label': { method: 'DELETE', path: '/issues/1/labels/' } };
const KEPT = 'Your answer is kept, and goes out by itself.';
const GIVE_UP = '&giveup=400';
for (const how of ['before', 'after', 'body', 'hang', 'silence']) {
  for (const back of ['the network', 'a reload', 'the second tab', 'the return to the tab']) {
    test('R5.l: an answer is cut at each of its calls (' + how + '), and ' + back + ' ends it, once', async (b, fake) => {
      for (const [name, c] of Object.entries(CALLS_OF_ANSWER)) {
        fake.issues.clear();
        const { page, ctx } = await inList(b, fake, { init: cutter, hash: hashOf(fake, 0) + GIVE_UP + '&poll=60000&show=60000&view=queues' }, [1]);
        const two = back === 'the second tab' && await ctx.newPage();
        if (two) { await two.goto(page.url()); await ready(two); }
        const said = [];
        await ctx.exposeBinding('says', (_, x) => { said.push(x); });
        await page.evaluate((x) => { window.cut = x; new MutationObserver(() => window.says(document.body.innerText)).observe(document.body, { childList: true, subtree: true, characterData: true }); }, { ...c, how });
        await page.click(act(1, 'bless'));
        await until(() => page.evaluate(() => window.cutBy > 0), 5000, name + ': the cut');
        await until(async () => (await page.textContent('#banner')).includes(KEPT), 5000, name + ': the top says that it is not saved yet');
        await until(async () => (await page.textContent('[data-item="1"] .msg')) === KEPT, 3000, name + ': and the card: ' + await page.textContent('[data-item="1"] .msg'));
        eq((await stored(page, 'se-flow.outbox')).length, 1, name + ': the page keeps it');
        eq((await items(page, 'waiting')).includes(1), false, name + ': it does not wait again');
        if (back === 'the network') await page.evaluate(() => { window.cut = null; window.dispatchEvent(new Event('online')); });
        else if (back === 'the return to the tab') await page.evaluate(() => { window.cut = null; document.dispatchEvent(new Event('visibilitychange')); });
        else if (back === 'a reload') await page.reload();
        else { await page.close(); await two.evaluate(() => window.dispatchEvent(new Event('online'))); }
        const now = two || page;
        await until(() => fake.issues.get(1).labels.join() === IS_BLESSED, 5000, name + ': the move is whole').catch((e) => { throw new Error(e.message + ': ' + fake.issues.get(1).labels.join()); });
        await until(async () => !(await stored(now, 'se-flow.outbox')).length, 5000, name + ': nothing waits any more');
        eq(fake.issues.get(1).comments.length, 1, name + ': one record');
        eq(said.filter((x) => /Not written|not sent/.test(x)).length, 0, name + ': nobody said that it is lost');
        await until(async () => (await now.textContent('[data-item="1"] .msg')) === '' && !(await now.textContent('#banner')).trim(), 5000, name + ': the signs go');
        await ctx.close();
      }
    });
  }
}

// Two tabs and one answer (SPEC R5.l). CLAIM: how long a tab that gives no sign keeps the answer that it sends, here in ms.
const CLAIM = 900, CLAIMS = (fake) => hashOf(fake, 0) + '&claim=' + CLAIM + '&giveup=2500&poll=60000&show=60000&view=queues';
const noLocks = () => Object.defineProperty(Navigator.prototype, 'locks', { get: () => undefined });
const HOW = [['with locks', cutter], ['without locks, as a page from the disk', '(' + cutter + ')(); (' + noLocks + ')();']];
const lookNow = (p) => p.evaluate(() => window.dispatchEvent(new Event('online')));
async function claimTabs(b, fake, init, more = 1) {
  const { page: one, ctx } = await inList(b, fake, { init: typeof init === 'string' ? { content: init } : init, hash: CLAIMS(fake) }, [1, 2]);
  const rest = [];
  for (let n = 0; n < more; n += 1) { const p = await ctx.newPage(); await p.goto(one.url()); await ready(p); rest.push(p); }
  return { one, ctx, two: rest[0], three: rest[1], all: [one, ...rest] };
}
const recordsOn = (fake, n) => fake.issues.get(n).comments.filter((c) => /se:answer/.test(c.body)).length;
const posts = (fake, n) => fake.log.filter((r) => r.method === 'POST' && r.path.endsWith('/issues/' + n + '/comments')).length;
// The move is whole, with one record that was sent once, and no tab says anything of it.
async function sentOnce(fake, tabs, n = 1) {
  await until(() => fake.issues.get(n).labels.join() === IS_BLESSED, 8000, 'the move is whole').catch((e) => { throw new Error(e.message + ': ' + fake.issues.get(n).labels.join()); });
  await until(async () => !(await stored(tabs[0], 'se-flow.outbox')).length, 8000, 'nothing waits any more');
  await tabs[0].waitForTimeout(600);
  eq(posts(fake, n) + ' ' + recordsOn(fake, n), '1 1', 'one record, sent once');
  for (const p of tabs) { eq(await p.isVisible('#lost'), false, 'no tab says that it was not sent'); eq((await stored(p, 'se-flow.outbox')).length, 0, 'and it stays out'); }
}
for (const [how, init] of HOW) {
  test('R5.l: two tabs, and the one that sends is slow, for longer than a dead tab keeps an answer: the others leave it alone: ' + how, async (b, fake) => {
    const { one, two, three, all } = await claimTabs(b, fake, init, 2);
    // Its read, its record and its label are slow.
    fake.delayFn = (r) => (/\/issues\/1(\/comments|\/labels)?$/.test(r.path) ? CLAIM * 1.6 : 0);
    await one.click(act(1, 'bless'));
    for (const p of [two, three]) await lookNow(p);
    await sentOnce(fake, all);
  });

  test('R5.l: two tabs, and the one that sends is closed while its record is on its way: another one ends the answer: ' + how, async (b, fake) => {
    for (const cut of ['silence', 'hang']) {        // GitHub never got the record; GitHub has it
      fake.issues.clear(); fake.log.length = 0;
      const { one, two, three, ctx } = await claimTabs(b, fake, init, 2);
      await one.evaluate((x) => { window.cut = x; }, { ...CALLS_OF_ANSWER['the record'], how: cut });
      await one.click(act(1, 'bless'));
      await until(() => one.evaluate(() => window.cutBy > 0), 5000, cut + ': on its way');
      if (cut === 'hang') await until(() => recordsOn(fake, 1) === 1, 5000, 'GitHub has it');
      const t = Date.now();
      await Promise.all([one.close(), lookNow(two), lookNow(three)]);
      await sentOnce(fake, [two, three]);
      assert(Date.now() - t < CLAIM + 3000, cut + ': it took ' + (Date.now() - t));
      await ctx.close();
    }
  });

  test('R5.l: two tabs, and the one that sends is loaded again in the middle, at each of its calls: the answer goes out once: ' + how, async (b, fake) => {
    for (const [name, c] of Object.entries(CALLS_OF_ANSWER)) {
      fake.issues.clear(); fake.log.length = 0;
      const { one, all, ctx } = await claimTabs(b, fake, init);
      await one.evaluate((x) => { window.cut = x; }, { ...c, how: 'hang' });
      await one.click(act(1, 'bless'));
      await until(() => one.evaluate(() => window.cutBy > 0), 5000, name + ': on its way');
      if (name === 'the record') await until(() => recordsOn(fake, 1) === 1, 5000, 'GitHub has it');
      await one.reload();
      await sentOnce(fake, all);
      await ctx.close();
    }
  });

  test('R5.l: two tabs, and the phone stops the one that sends: another one ends the answer, and the first one, back again, writes nothing more: ' + how, async (b, fake) => {
    for (const [name, c] of Object.entries(CALLS_OF_ANSWER)) {
      fake.issues.clear(); fake.log.length = 0;
      const { one, two, ctx } = await claimTabs(b, fake, init);
      // The browser stops the first tab at this call, in the middle of its work: it holds what it holds.
      const cdp = await ctx.newCDPSession(one);
      await cdp.send('Debugger.enable');
      await one.evaluate((x) => { const { fetch } = window; let once = true; window.fetch = (u, o = {}) => { if (once && (o.method || 'GET') === x.method && new RegExp(x.path).test(new URL(u).pathname) && (x.method !== 'GET' || /full/.test(o.headers.Accept))) { once = false; debugger; } return fetch(u, o); }; }, c); // eslint-disable-line no-debugger
      const stopped = new Promise((ok) => cdp.once('Debugger.paused', ok));
      one.click(act(1, 'bless')).catch(() => {});
      await stopped;
      const before = posts(fake, 1);
      await lookNow(two);
      await until(() => fake.issues.get(1).labels.join() === IS_BLESSED, 8000, name + ': the other tab ends it');
      await until(async () => !(await stored(two, 'se-flow.outbox')).length, 5000, name + ': it is over');
      eq(posts(fake, 1), 1, name + ': one record, ' + before + ' of them from the first tab');
      // The worker has the issue since.
      fake.change(1, (i) => { i.labels = ['se:package', 'se:iter-2', 'se:build']; });
      // The next answer does not wait for the stopped tab again.
      await two.click(act(2, 'bless'));
      await until(() => fake.issues.get(2).labels.join() === IS_BLESSED, CLAIM + 3000, name + ': the next answer');
      await cdp.send('Debugger.resume');
      await cdp.send('Debugger.disable');
      await one.waitForTimeout(600);
      await lookNow(one);
      await until(async () => !(await items(one, 'waiting')).includes(1), 5000, name + ': the first tab knows it');
      await one.waitForTimeout(300);
      // The call at which it was stopped was asked for already: only that one may still go out.
      eq(posts(fake, 1), name === 'the record' ? 2 : 1, name + ': the first tab writes no record of its own');
      eq(fake.issues.get(1).labels.join(), name === 'the new label' ? 'se:package,se:iter-2,se:build,se:input-blessed' : 'se:package,se:iter-2,se:build', name + ': nor a label');
      eq(await one.isVisible('#lost'), false, name + ': and says nothing');
      eq((await stored(one, 'se-flow.outbox')).length, 0, name + ': nothing waits');
      await ctx.close();
    }
  });

  test('R5.l: two tabs, the network of the one that sends goes after the record and before the label, and it stays open: the other one ends the move: ' + how, async (b, fake) => {
    const { one, two, all } = await claimTabs(b, fake, init);
    await one.evaluate((x) => { window.cut = x; }, { method: '(GET|POST)', path: '/labels$', how: 'before' });
    await one.evaluate(() => { const { fetch } = window; let off = false; window.fetch = (u, o = {}) => { off = off || (o.method === 'POST' && /labels$/.test(u)); return off && !window.back ? Promise.reject(new TypeError('Failed to fetch')) : fetch(u, o); }; });
    await one.click(act(1, 'bless'));
    await until(async () => recordsOn(fake, 1) === 1 && (await one.textContent('#banner')).includes('No connection'), 5000, 'half way');
    await Promise.all([lookNow(two), lookNow(one)]);
    await until(() => fake.issues.get(1).labels.join() === IS_BLESSED, 8000, 'the move is whole');
    await one.evaluate(() => { window.back = true; window.cut = null; });
    await lookNow(one);
    await sentOnce(fake, all);
  });
}

test('R5.l: two tabs without locks that look in the same moment: each answer goes out once, and none waits for a tab that is gone for long', async (b, fake) => {
  const { one, two, three, all, ctx } = await claimTabs(b, fake, HOW[1][1], 2);
  await ctx.setOffline(true);
  await one.click(act(1, 'bless'));
  await two.evaluate((q) => document.querySelector(q).click(), act(2, 'bless')).catch(() => {});
  await until(async () => (await stored(one, 'se-flow.outbox')).length > 0, 5000, 'kept');
  fake.delayMs = 40;
  await ctx.setOffline(false);
  await Promise.all([one, two, three].map(lookNow));
  await sentOnce(fake, all);
  eq(posts(fake, 2), recordsOn(fake, 2), 'none twice');
});

test('R5.l: two tabs, and a browser that refuses its locks or its database: the answer goes out, once, and soon', async (b, fake) => {
  const noDb = () => { indexedDB.open = () => { throw new DOMException('no', 'InvalidStateError'); }; };
  const noLock = () => { navigator.locks.request = () => Promise.reject(new DOMException('no', 'SecurityError')); };
  for (const [name, off] of [['no lock', [noLock]], ['no database', [noDb]], ['neither', [noLock, noDb]]]) {
    fake.issues.clear(); fake.log.length = 0;
    const { one, two, all, ctx } = await claimTabs(b, fake, off.map((f) => '(' + f + ')();').join(' '));
    const t = Date.now();
    await one.click(act(1, 'bless'));
    await until(() => fake.issues.get(1).labels.join() === IS_BLESSED, 5000, name + ': it is out');
    assert(Date.now() - t < CLAIM + 1000, name + ': it took ' + (Date.now() - t));
    await lookNow(two);
    await sentOnce(fake, all);
    await ctx.close();
  }
});

// The database of the browser never answers (window.mute = 'never'), or later than the page waits for it ('late'). The limit is 200 ms here.
const muteDb = () => {
  const { open } = IDBFactory.prototype, { fetch } = window;
  IDBFactory.prototype.open = function (...x) {
    if (!window.mute) return open.apply(this, x);
    const r = {};
    if (window.mute === 'late') setTimeout(() => { const q = open.apply(this, x); q.onupgradeneeded = () => { r.result = q.result; r.onupgradeneeded(); }; q.onsuccess = () => { r.result = q.result; r.onsuccess(); }; }, 500);
    return r;
  };
  window.fetch = async (u, o = {}) => { const r = await fetch(u, o); if (window.muteAt && o.method === 'POST' && /\/comments$/.test(u)) window.mute = window.muteAt; return r; };
};
for (const [how, locks] of [['with locks', ''], ['without locks', '(' + noLocks + ')();']]) {
  for (const [when, first, then] of [['from the start', 'window.mute = "never";', null], ['once the page is open', '', () => { window.mute = 'never'; }], ['between the record and the label', '', () => { window.muteAt = 'never'; }], ['in time, but late each time', '', () => { window.mute = 'late'; }], ['until the answer has begun', '', () => { window.mute = 'never'; const { fetch } = window; window.fetch = (u, o = {}) => { if (/full/.test((o.headers || {}).Accept)) window.mute = null; return fetch(u, o); }; }]]) {
    test('R5.l: the database of the browser does not answer, ' + when + ': one tab sends its answer, and the next one, once and soon, and goes on reading: ' + how, async (b, fake) => {
      const { page } = await inList(b, fake, { init: { content: '(' + muteDb + ')();' + first + locks }, hash: hashOf(fake, 0) + '&db=200&poll=60000&show=60000&view=queues' }, [1, 2]);
      if (then) await page.evaluate(then);
      for (const n of [1, 2]) {
        const t = Date.now();
        await page.click(act(n, 'bless'));
        await until(() => fake.issues.get(n).labels.join() === IS_BLESSED, 5000, n + ': the move is whole').catch((e) => { throw new Error(e.message + ': ' + fake.issues.get(n).labels.join()); });
        assert(Date.now() - t < 3000, n + ': it took ' + (Date.now() - t));
        await sentOnce(fake, [page], n);
      }
      fake.change(3, (i) => { i.labels = ['se:package', 'se:iter-2', 'se:build']; });
      await lookNow(page);
      await until(async () => !(await items(page, 'waiting')).includes(3), 5000, 'the page still reads');
    });
  }
}

test('R5.l: two tabs, and the phone stops the one that sends while it asks the database: back again, it still learns that the other one has taken over', async (b, fake) => {
  // Its question before the record is asked, and the answer to it comes a moment after the tab is back.
  const slow = () => { const { open } = IDBFactory.prototype; IDBFactory.prototype.open = function (...x) {
    if (!window.stopAt) return open.apply(this, x);
    window.stopAt = false;
    const r = {};
    setTimeout(() => { const q = open.apply(this, x); q.onsuccess = () => { r.result = q.result; r.onsuccess(); }; }, 150);
    setTimeout(() => { debugger; }, 0); // eslint-disable-line no-debugger
    return r;
  }; };
  const { page: one, ctx } = await inList(b, fake, { init: slow, hash: CLAIMS(fake) + '&db=300' }, [1]);
  const two = await ctx.newPage();
  await two.goto(one.url());
  await ready(two);
  const cdp = await ctx.newCDPSession(one);
  await cdp.send('Debugger.enable');
  await one.evaluate(() => { const { fetch } = window; window.fetch = async (u, o = {}) => { const r = await fetch(u, o); if (/issues\/1$/.test(u) && /full/.test(o.headers.Accept)) window.stopAt = true; return r; }; });
  const stopped = new Promise((ok) => cdp.once('Debugger.paused', ok));
  one.click(act(1, 'bless')).catch(() => {});
  await stopped;
  await lookNow(two);
  await until(() => fake.issues.get(1).labels.join() === IS_BLESSED, 8000, 'the other tab ends it');
  await cdp.send('Debugger.resume');
  await cdp.send('Debugger.disable');
  await one.waitForTimeout(800);
  await lookNow(one);
  await sentOnce(fake, [one, two]);
});

test('R5.l: a kept answer goes out at the next start of the page, also where the database of the browser does not answer', async (b, fake) => {
  const { page, ctx } = await inList(b, fake, { init: { content: '(' + muteDb + ')(); window.mute = sessionStorage.getItem("mute");' }, hash: hashOf(fake, 0) + '&db=200&poll=60000&show=60000&view=queues' }, [1]);
  await ctx.route('**/issues/1', (r) => r.abort());
  await page.click(act(1, 'bless'));
  await until(async () => (await page.textContent('#banner')).includes(KEPT), 5000, 'kept');
  await ctx.unroute('**/issues/1');
  await page.evaluate(() => sessionStorage.setItem('mute', 'never'));
  await page.reload();
  await sentOnce(fake, [page]);
});

test('R5.l: before a tab writes the record it looks whether the same person has given it already since: by its text and who wrote it', async (b, fake) => {
  for (const [name, by, more, want] of [['the same person', 'pat-person', '', 1], ['somebody else', 'someone', '', 2], ['other words', 'pat-person', ' And more.', 2]]) {
    fake.issues.clear(); fake.log.length = 0;
    const { one, ctx } = await claimTabs(b, fake, cutter, 0);
    let words = null;
    await one.route('**/issues/1/comments', (r) => { if (r.request().method() !== 'POST') return r.continue(); words = words || r.request().postDataJSON().body; return r.abort(); });
    await one.click(act(1, 'bless'));
    await until(async () => words && (await one.textContent('#banner')).includes('No connection'), 5000, name + ': kept');
    // What the first try told the outbox is lost: another tab had read the entry before.
    const url = await inStore(one, () => localStorage.setItem('se-flow.outbox', JSON.stringify(JSON.parse(localStorage.getItem('se-flow.outbox')).map(({ words: w, had, seen, sent, held, ...e }) => e))));
    await one.unroute('**/issues/1/comments');
    fake.change(1, (i) => { i.comments.push(fake.mkComment({ body: words + more, user: { login: by, type: 'User' } })); });
    await one.goto(url);
    await until(() => fake.issues.get(1).labels.join() === IS_BLESSED, 8000, name + ': the move is whole');
    await until(async () => !(await stored(one, 'se-flow.outbox')).length, 5000, name + ': over');
    eq(recordsOn(fake, 1), want, name);
    await ctx.close();
  }
});

test('R5.l: a call that hangs holds up the answer behind it only for a moment, with no word from the browser', async (b, fake) => {
  const { page } = await inList(b, fake, { init: cutter, hash: hashOf(fake, 0) + GIVE_UP + '&poll=200&show=60000&view=queues' }, [1, 2]);
  await page.evaluate((x) => { window.cut = x; }, { ...CALLS_OF_ANSWER['the old label'], how: 'hang' });
  await page.click(act(1, 'bless'));
  await page.click(act(2, 'bless'));
  await until(() => fake.issues.get(2).labels.join() === IS_BLESSED, 8000, 'the second one is out');
  eq(fake.issues.get(1).comments.length + ' ' + fake.issues.get(1).labels.join(), '1 ' + IS_BLESSED, 'and the first');
});

test('R5.l: a parked issue that is answered, cut before each of its two old labels goes, with a note of an agent meanwhile: the move ends', async (b, fake) => {
  for (const label of ['parked', 'wait-input']) {
    fake.issues.clear();
    const { page, ctx } = await open(b, fake, { init: cutter, poll: 60000, view: 'mvp' }, fake.add({ ...card(1), labels: WAITS.concat('se:parked') }));
    await ready(page);
    await until(() => page.$('#sw-body .ticket'), 5000, 'the card is read');
    await page.evaluate((x) => { window.cut = x; }, { method: 'DELETE', path: label + '$', how: 'before' });
    await page.click('#sw-acts [data-act="bless"]');
    await until(async () => (await page.textContent('#banner')).includes(KEPT), 5000, label + ': MVP says that it is not saved yet');
    fake.change(1, (i) => { i.comments.push(fake.mkComment({ body: 'A point of another issue.\n\n<!-- flow:tool -->' })); });
    await page.evaluate(() => { window.cut = null; window.dispatchEvent(new Event('online')); });
    await until(() => fake.issues.get(1).labels.join() === IS_BLESSED, 5000, label + ': whole').catch((e) => { throw new Error(e.message + ': ' + fake.issues.get(1).labels.join()); });
    await ctx.close();
  }
});

// The flow asks the same once more, as the merge does where commits came to the branch (src/merge.js, "merge waits").
const asksAgain = (fake, n) => fake.change(n, (i) => {
  i.comments.push(fake.mkComment({ user: { login: 'github-actions[bot]', type: 'Bot' }, author_association: 'NONE', body: 'Waits for you: Look at its branch and bless it once more.\n\n<!-- flow:head {"sha":"5d13d96"} -->' }));
  i.labels = WAITS.concat('se:with-person');
});
for (const how of ['the page stays open', 'the page is closed meanwhile', 'a second tab is open']) {
  test('R5.m: an issue that the person answered and that the flow puts back to them is there again, with the same text: ' + how, async (b, fake) => {
    const { page, ctx } = await inList(b, fake, { poll: 200, init: cutter }, [1]);
    const two = how.startsWith('a second') && await ctx.newPage();
    if (two) { await two.goto(page.url()); await ready(two); }
    await page.click(act(1, 'bless'));
    await until(async () => fake.issues.get(1).labels.join() === IS_BLESSED && !(await stored(page, 'se-flow.outbox')).length, 5000, 'answered');
    await until(async () => ((await savedState(page)).moved || []).length || (await savedState(page)).issues.some((i) => i.number === 1 && i.labels.some((l) => l.name === 'se:input-blessed')), 5000, 'saved');
    const url = page.url();
    if (how.includes('closed')) await page.goto('about:blank');
    asksAgain(fake, 1);
    if (how.includes('closed')) { await page.goto(url); await ready(page); }
    for (const p of [page, two].filter(Boolean)) {
      await until(async () => (await items(p, 'waiting')).includes(1), 5000, 'the list has it');
      await p.click('[data-tab="mvp"]');
      await until(async () => (await swDeck(p)).split(',').includes('1'), 3000, 'and MVP: ' + await swDeck(p));
    }
  });
}

test('R5.l, R5.m: the last reply to an answer got lost, and the flow has asked again since: the old yes answers nothing new, and the issue waits', async (b, fake) => {
  for (const half of [false, true]) {
    fake.issues.clear();
    const { page, ctx } = await inList(b, fake, { init: cutter }, [1]);
    await page.evaluate((x) => { window.cut = x; }, { ...CALLS_OF_ANSWER['the old label'], how: 'after' });
    await page.click(act(1, 'bless'));
    await until(() => fake.issues.get(1).labels.join() === IS_BLESSED, 5000, 'GitHub has it all');
    await until(async () => (await page.textContent('#banner')).includes('No connection'), 5000, 'and the page does not know');
    asksAgain(fake, 1);
    // The tool writes its new label first, and takes the old one off a moment later.
    if (half) fake.change(1, (i) => { i.labels = i.labels.concat('se:input-blessed'); });
    await page.reload();
    await until(async () => !(await stored(page, 'se-flow.outbox')).length, 8000, 'settled');
    eq(fake.issues.get(1).labels.includes('se:wait-input'), true, 'the question stands: ' + fake.issues.get(1).labels.join());
    eq(fake.issues.get(1).labels.includes('se:input-blessed'), half, 'no second yes');
    if (half) fake.change(1, (i) => { i.labels = i.labels.filter((l) => l !== 'se:input-blessed'); });
    // The start sets its own time for the next look: an event before its end would bring none.
    await page.waitForSelector('body[data-ready="1"][data-conn="live"]');
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await until(async () => (await items(page, 'waiting')).includes(1), 5000, 'and it is seen');
    await ctx.close();
  }
});

for (const during of ['the start', 'the start with no saved copy', 'a poll', 'the last call of the start']) {
  test('R5.l, R5.m: the network is back while ' + during + ' still reads, and what it reads is old: the page asks again at once, and the issue that waits is seen', async (b, fake) => {
    // Holds what GitHub has said to the question for changes, on its way to the page, once.
    const slow = () => {
      const { fetch } = window;
      if (sessionStorage.getItem('hold')) window.hold = true;
      window.fetch = async (url, o) => {
        const r = await fetch(url, o);
        const q = new URL(url).searchParams;
        if (window.hold && /\/issues$/.test(new URL(url).pathname) && (sessionStorage.getItem('hold') === 'last' ? q.get('labels') === 'se:milestone' : q.has('since'))) { window.hold = false; sessionStorage.removeItem('hold'); await new Promise((ok) => { window.letGo = ok; }); }
        return r;
      };
    };
    fake.add({ ...card(1), labels: IS_BLESSED.split(',').concat('se:wait-input') });
    const { page } = await open(b, fake, { init: slow, poll: 60000 });
    await ready(page);
    await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'saved');
    if (during === 'a poll') await page.evaluate(() => { window.hold = true; window.dispatchEvent(new Event('online')); });
    else {
      await page.evaluate((x) => sessionStorage.setItem('hold', x), during.includes('last') ? 'last' : 'first');
      if (during.includes('no saved')) await page.goto(await inStore(page, () => new Promise((ok) => { indexedDB.deleteDatabase('se-flow-state').onsuccess = ok; })));
      else await page.reload();
    }
    await page.waitForFunction(() => window.letGo);
    fake.change(1, (i) => { i.labels = WAITS.slice(); });
    // At the last call: in the very moment in which the start ends.
    if (during.includes('last')) await page.evaluate(() => { window.dispatchEvent(new Event('online')); window.letGo(); });
    else {
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await page.waitForTimeout(300);
      await page.evaluate(() => window.letGo());
    }
    await until(async () => (await items(page, 'waiting')).includes(1), 3000, 'it is seen');
  });
}

test('R5.i, R5.m: a tab that the phone stopped saves an old copy late: the issue that waits again is there at the next start', async (b, fake) => {
  const { page: one, ctx } = await inList(b, fake, { poll: 60000 });
  const two = await ctx.newPage();
  await two.goto(one.url());
  await ready(two);
  const look = async (p) => { const n = Number(await polls(p)); await p.evaluate(() => window.dispatchEvent(new Event('online'))); await until(async () => (await polls(p)) > n, 5000, 'it has asked'); };
  const savedAs = (n, l) => until(async () => (await savedState(two)).issues.find((i) => i.number === n).labels.some((x) => x.name === l), 5000, '#' + n + ' is saved as ' + l);
  await two.waitForTimeout(500);
  // The second tab reads the answer, and stops before it has saved.
  await two.evaluate(() => { const { setTimeout } = window; window.late = []; window.setTimeout = (f, ms, ...x) => (ms === 200 ? (window.late.push(f), 0) : setTimeout(f, ms, ...x)); });
  fake.change(1, (i) => { i.labels = IS_BLESSED.split(','); i.comments.push(fake.mkComment({ body: answer('input', 'bless', i.body) })); });
  await look(two);
  asksAgain(fake, 1);
  await look(one);
  await savedAs(1, 'se:with-person');
  await one.waitForTimeout(500);
  await two.evaluate(() => window.late.forEach((f) => f()));
  await savedAs(1, 'se:input-blessed');
  fake.change(2, (i) => { i.title = 'TPL1.2 New'; });
  await look(one);
  await until(async () => (await savedState(one)).issues.some((i) => i.title === 'TPL1.2 New'), 5000, 'the first tab saves again');
  await two.close();
  await one.reload();
  await ready(one);
  await one.waitForSelector('body[data-conn="live"]');
  await until(async () => (await items(one, 'waiting')).includes(1), 5000, 'it waits');
});

test('R5.l: an answer that never left the phone, and the same question asked again since: the old yes answers nothing, and comes back to the person', async (b, fake) => {
  for (const [what, old] of [['of this page', false], ['of an earlier page, which kept no time', true]]) for (const [a, words] of [['bless', ''], ['send-back', 'Shorter.'], ['park', '']]) {
    const name = a + ' ' + what;
    fake.issues.clear();
    const { page, ctx } = await inList(b, fake, { init: cutter }, [1]);
    await page.evaluate((x) => { window.cut = x; }, { ...CALLS_OF_ANSWER['the read'], how: 'before' });
    if (words) await comment(page, 1, words);
    await page.click(act(1, a));
    await until(async () => (await page.textContent('#banner')).includes(KEPT), 5000, name + ': it waits');
    // Blessed elsewhere, and asked again with the same text.
    fake.change(1, (i) => { i.events = [{ event: 'labeled', label: 'se:wait-input', at: '2026-01-01T00:00:00Z' }]; i.labels = IS_BLESSED.split(','); i.comments.push(fake.mkComment({ body: answer('input', 'bless', i.body) })); });
    asksAgain(fake, 1);
    const was = fake.issues.get(1).labels.join(), n0 = writes(fake).length;
    if (old) await page.evaluate(() => localStorage.setItem('se-flow.outbox', JSON.stringify(JSON.parse(localStorage.getItem('se-flow.outbox')).map(({ given, ...e }) => e))));
    await page.reload();
    await until(async () => !(await stored(page, 'se-flow.outbox')).length, 8000, name + ': settled');
    await ready(page);
    eq(writes(fake).length - n0, 0, name + ': nothing is written');
    eq(fake.issues.get(1).labels.join(), was, name + ': the question stands');
    await until(async () => (await items(page, 'waiting')).includes(1), 5000, name + ': it waits');
    assert((await page.textContent('#lost ul')).includes('your answer was not sent'), name + ': and the page says so');
    // The page that got the answer is gone, so the words wait on the card in MVP.
    if (words) { await page.evaluate(() => window.dispatchEvent(new Event('pagehide'))); assert((await page.evaluate(() => localStorage.getItem('se-flow.typed'))).includes(words), name + ': with the words'); }
    await ctx.close();
  }
});

test('R5.l: an answer to an issue that has not changed asks GitHub for no events; a word of somebody else in between does not stop it', async (b, fake) => {
  const { page } = await inList(b, fake, { init: cutter }, [1, 2]);
  await page.click(act(2, 'bless'));
  await until(() => fake.issues.get(2).labels.join() === IS_BLESSED, 5000, 'the first is out');
  eq(fake.log.filter((r) => r.path.endsWith('/events')).length, 0, 'no question about events');
  await page.evaluate((x) => { window.cut = x; }, { ...CALLS_OF_ANSWER['the read'], how: 'before' });
  await page.click(act(1, 'bless'));
  await until(async () => (await page.textContent('#banner')).includes(KEPT), 5000, 'it waits');
  fake.change(1, (i) => { i.comments.push(fake.mkComment({ body: 'A word.' })); });
  await page.evaluate(() => { window.cut = null; window.dispatchEvent(new Event('online')); });
  await until(() => fake.issues.get(1).labels.join() === IS_BLESSED, 5000, 'it goes out');
  eq(fake.log.filter((r) => r.path.endsWith('/events')).length, 1, 'one question');
});

test('R5.l: a browser without AbortSignal.timeout (iOS before 16) reads, answers, and ends a call that hangs; no clock of a call that is over runs on', async (b, fake) => {
  const older = `delete AbortSignal.timeout; window.clocks = new Set();
    { const { setTimeout, clearTimeout } = window;
      window.setTimeout = (f, ms, ...x) => { const id = setTimeout((...y) => { window.clocks.delete(id); f(...y); }, ms, ...x); if ([1777, 5331, 30000].includes(ms)) window.clocks.add(id); return id; };
      window.clearTimeout = (id) => { window.clocks.delete(id); clearTimeout(id); }; }
    (${cutter})();`;
  const { page } = await inList(b, fake, { init: older, hash: hashOf(fake, 0) + '&giveup=1777&poll=60000&show=60000&view=queues' }, [1, 2]);
  await page.click(act(2, 'bless'));
  await until(() => fake.issues.get(2).labels.join() === IS_BLESSED, 5000, 'an answer goes out');
  await page.evaluate((x) => { window.cut = x; }, { ...CALLS_OF_ANSWER['the old label'], how: 'silence' });
  await page.click(act(1, 'bless'));
  await until(async () => (await page.textContent('#banner')).includes(KEPT), 5000, 'the silent call ends');
  await page.evaluate(() => { window.cut = null; window.dispatchEvent(new Event('online')); });
  await until(() => fake.issues.get(1).labels.join() === IS_BLESSED, 5000, 'and it goes on');
  await until(() => page.evaluate(() => window.clocks.size === 0), 1500, 'no clock is left');
});

test('R5.i, R5.m: another tab that saves while this one starts takes no issue out of its copy', async (b, fake) => {
  const { page } = await inList(b, fake);
  await until(async () => ((await savedState(page)) || { issues: [] }).issues.length === 3, 5000, 'saved');
  await page.context().addInitScript(() => {
    const { get } = IDBObjectStore.prototype;
    // Right behind the read of the page's record, another tab writes.
    IDBObjectStore.prototype.get = function (k) {
      if (k === 'snap' && this.transaction.mode === 'readonly' && !window.wrote) {
        window.wrote = true;
        const { db } = this.transaction;
        this.transaction.addEventListener('complete', () => db.transaction('state', 'readwrite').objectStore('state').delete('card acme/proj#1'));
      }
      return get.call(this, k);
    };
  });
  await page.reload();
  await ready(page);
  await page.waitForSelector('body[data-conn="live"]');
  eq(await page.evaluate(() => window.wrote), true, 'the other tab has saved');
  eq((await items(page, 'waiting')).sort().join(), '1,2,3', 'each issue is there');
});

test('R5.i: with two tabs open, a save writes the cards that changed and no other', async (b, fake) => {
  const { page: one, ctx } = await inList(b, fake);
  const has = (p, t) => until(async () => ((await savedState(p)) || { issues: [] }).issues.some((i) => i.title === t), 5000, 'saved: ' + t);
  await has(one, 'TPL1.3 Card');
  const two = await ctx.newPage();
  await two.goto(one.url());
  await ready(two);
  await two.waitForTimeout(500);
  for (const p of [one, two]) await p.evaluate(() => { const { put } = IDBObjectStore.prototype; window.puts = []; IDBObjectStore.prototype.put = function (v, k) { window.puts.push(k); return put.call(this, v, k); }; });
  for (const [n, page] of [one, two, one, two].entries()) {
    fake.change(1, (i) => { i.title = 'TPL1.1 New ' + n; });
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await has(page, 'TPL1.1 New ' + n);
  }
  for (const p of [one, two]) eq((await p.evaluate(() => [...new Set(window.puts.filter((k) => k.startsWith('card ')))])).join(), 'card acme/proj#1', 'the changed card alone');
});

// ---------- GitHub asks the page to wait (SPEC R5.l, R5.s) ----------
// The secondary limit comes with calls left in the hour, and at times with no header at all.
const WAITS_A_BIT = [{ status: 403, headers: { 'Retry-After': '2', 'X-RateLimit-Remaining': '4321' }, body: { message: 'You have exceeded a secondary rate limit' } }, { status: 403, headers: { 'X-RateLimit-Remaining': '4321' }, body: { message: 'You have exceeded a secondary rate limit' } }];
const cellOf = (page, n, col) => page.textContent('[data-item="' + n + '"] .cell[data-col="' + col + '"]');

test('R5.s: a number that is not read yet shows as "?", never as 0: in the list, the opened row and the plan; it fills in by itself, and the next start reads no link again', async (b, fake) => {
  const add = (n, blockedBy) => fake.add(Object.assign(card(n), { blockedBy }));
  add(1); add(2, [1]); add(3, [1]); add(4, [1, 3]); add(5);
  fake.failFn = (r) => (/\/dependencies\//.test(r.path) ? WAITS_A_BIT[0] : null);
  // As on a phone: MVP first, which asks for no link; the list asks when it opens.
  const { page, errors } = await open(b, fake, { poll: 200, view: 'mvp' });
  await ready(page);
  eq(await page.textContent('#banner'), '', 'MVP needs no link');
  await page.click('#tabs [data-tab="queues"]');
  await until(async () => (await page.textContent('#banner')).includes('paused'), 8000, 'GitHub refuses the links');
  for (const c of ['buffer', 'depends']) await pill(page, 'Properties', c);
  await menuShut(page);
  const all = async () => JSON.stringify(await Promise.all([1, 2, 3, 5].map(async (n) => (await cellOf(page, n, 'buffer')) + ' ' + (await cellOf(page, n, 'depends')))));
  eq(await all(), '["? ?","0 0","? ?","0 0"]', 'the cells: 0 where GitHub counts none');
  eq((await attr(page, 1, 'Buffer')) + (await attr(page, 1, 'Dependencies')) + (await attr(page, 5, 'Buffer')), '??0', 'the opened row');
  for (const dir of ['ascending', 'descending']) {
    await page.click('[data-sort="buffer"]');
    eq((await items(page, 'waiting')).slice(-2).sort().join(), '1,3', dir + ': the unknown last');
  }
  await openPlan(page);
  eq((await page.textContent('#plan [data-item="1"], #plan [data-key="acme/proj#1"] .flow')).replace(/\s+/g, ' ').trim().replace(/^.*(BUF)/, '$1'), 'BUF? DEP?', 'the plan');
  await page.click('#tabs [data-tab="queues"]');
  fake.failFn = null;
  await until(async () => (await all()) === '["2 3","0 0","0 1","0 0"]', 15000, 'it fills in: ' + await all());
  await until(async () => (await savedState(page)).links > 0, 5000, 'the links are saved');
  const n0 = fake.log.length;
  await page.reload();
  await ready(page);
  await until(async () => (await all()) === '["2 3","0 0","0 1","0 0"]', 5000, 'after a reload');
  eq(fake.log.slice(n0).filter((r) => /\/dependencies\//.test(r.path)).length, 0, 'and no link is read again');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R5.s: GitHub stops the read of the list: each count says that there are more, the plan and the filter too', async (b, fake) => {
  for (let n = 1; n <= 40; n++) fake.add({ number: n, title: 'GR' + (n % 2 + 1) + '.' + n + ' Ready' });
  let stop = true;
  fake.failFn = (r) => (stop && r.path.endsWith('/issues') && r.query.page === '2' ? WAITS_A_BIT[0] : null);
  const { page } = await open(b, fake, { poll: 200 });
  await until(async () => (await page.textContent('#banner')).includes('paused'), 8000, 'GitHub refuses the second page');
  eq(await page.textContent('[data-queue="buffer"] .count'), '25+', 'the header');
  await menuOpen(page, 'Filter');
  assert(/^\d+\+$/.test(await page.textContent('[data-field="group"] small')), 'the filter');
  await menuShut(page);
  await openPlan(page);
  assert((await page.textContent('#plan-list h3')).includes('25+ issues'), 'the plan: ' + await page.textContent('#plan-list h3'));
  eq(await emptyText(page) === 'Nothing waits for you.', false, 'MVP does not say that nothing waits');
  stop = false;
  await until(async () => (await page.textContent('#plan-list h3')).includes('40 issues'), 15000, 'all of them');
  eq(await page.textContent('[data-queue="buffer"] .count'), '40', 'and no sign any more');
});

test('R5.l: GitHub asks the page to wait, with calls left in the hour: each answer stays on the device, the page says so, and it goes out by itself, once', async (b, fake) => {
  for (const no of WAITS_A_BIT) {
    const { page, ctx, errors } = await inList(b, fake, { poll: 200 });
    fake.failFn = () => no;
    // The first one finds out that GitHub refuses, the second one is given while the page waits. Neither row was read.
    for (const n of [1, 2]) {
      await page.click(act(n, 'bless'));
      await until(async () => (await stored(page, 'se-flow.outbox')).length === n, 5000, n + ' kept');
      eq((await items(page, 'waiting')).includes(n), false, 'the card has its answer');
    }
    const said = await page.textContent('#banner');
    assert(said.includes('Your 2 answers are kept, and go out by themselves.'), said);
    eq(await page.getAttribute('body', 'data-conn'), 'paused', 'a wait, no fault of the token');
    eq(await page.isVisible('#renew'), false, 'and no new token is asked for');
    eq([1, 2].map((n) => fake.issues.get(n).comments.length).join(), '0,0', 'nothing is out');
    // It goes on, and refuses once more between the record and the label of the first.
    let mid = 0;
    fake.failFn = (r) => (r.method === 'POST' && /\/labels$/.test(r.path) && !mid++ ? no : null);
    // With no header the wait is a minute, too long for a test.
    if (!no.headers['Retry-After']) { await ctx.close(); continue; }
    await until(async () => !(await stored(page, 'se-flow.outbox')).length, 15000, 'they go out');
    for (const n of [1, 2]) { assert(fake.issues.get(n).labels.includes('se:input-blessed'), n + ' blessed'); eq(fake.issues.get(n).comments.length, 1, 'once'); }
    eq((await page.textContent('#banner')).trim(), '', 'the notice goes');
    eq(JSON.stringify(errors), '[]', 'no page errors');
    await ctx.close();
  }
});

// ---------- The front (SPEC R5.m) ----------
test('R5.m: MVP and the list show the cards with no open blocker first, those that open most before the others, and no text says so', async (b, fake) => {
  const add = (n, title, blockedBy, labels = WAITS) => fake.add({ number: n, title, labels, body: CALM.replace('blocked_by: ["#2773"]', 'blocked_by: ["#1"]'), blockedBy });
  add(1, 'TPL1.1 Opens nothing'); add(2, 'TPL1.2 Opens two'); add(3, 'TPL1.3 Behind', [2]); add(4, 'TPL1.4 Opens one');
  add(5, 'TPL1.5 Behind too', [2, 4], ['se:package', 'se:iter-2']);
  const { page } = await inSwipe(b, fake, { poll: 200, list: 5000 });
  eq(await swDeck(page), '2,4,1,3', 'by GitHub\'s links, whatever the text of a card says');
  assert(!/front|later|waits for|unlock/i.test(await page.innerText('body')), 'no word of it: ' + await page.innerText('body'));
  await page.click('#tabs [data-tab="queues"]');
  eq(JSON.stringify(await items(page, 'waiting')), '[2,4,1,3]', 'the same order in the list');
  assert(!/front|later/i.test(await page.innerText('#queues')), 'and no word of it');
});

test('R3.e: an urgent card and every open card on its path come first, in MVP and in the list', async (b, fake) => {
  const add = (n, title, blockedBy, labels = WAITS) => fake.add({ number: n, title, labels, body: CALM, blockedBy });
  add(1, 'TPL1.1 Opens two'); add(2, 'TPL1.2 Behind', [1]); add(3, 'TPL1.3 Behind too', [1]);
  // 7 waits for 6, and 6 for 5: the page reads the links of each, one after the other.
  add(5, 'TPL1.5 First on the path'); add(6, 'TPL1.6 On the path', [5]); add(7, 'TPL1.7 Urgent', [6], WAITS.concat('se:urgent'));
  const { page } = await inSwipe(b, fake, { poll: 200, list: 5000 });
  await until(async () => (await swDeck(page)) === '5,6,7,1,2,3', 5000, 'the path first').catch(async (e) => { throw new Error(e.message + ': ' + await swDeck(page)); });
  assert(!fake.log.some((r) => /issues\/[23]\/dependencies/.test(r.path)), 'MVP reads no other links');
  await page.click('#tabs [data-tab="queues"]');
  await until(async () => JSON.stringify(await items(page, 'waiting')) === '[5,6,7,1,2,3]', 5000, 'the same order in the list').catch(async (e) => { throw new Error(e.message + ': ' + JSON.stringify(await items(page, 'waiting'))); });
});

// ---------- The card on screen (SPEC R5.m): the sentences in quotes are the person's ----------
const swText = '#sw-text';
// 7 is urgent and waits for 5, and 5 waits for 4: the order is known once the links of both are read.
function urgentChain(fake) {
  for (const n of [1, 2, 3, 4]) fake.add(card(n));
  fake.add(Object.assign(card(5), { blockedBy: [4] }));
  fake.add(Object.assign(card(7), { blockedBy: [5], labels: WAITS.concat('se:urgent') }));
}
const inMvp = (b, fake, o) => open(b, fake, Object.assign({ poll: 60000, view: 'mvp' }, o));
const swBless = (page) => page.click('#sw-acts [data-act="bless"]');

test('R5.m: "you\'re not taking away something I\'m looking at under me. Even if the order changes, I can still finish the thing I\'m looking at currently"; "when the next card shows up, it\'s going to be the most important one"', async (b, fake) => {
  for (const n of [1, 2, 3]) fake.add(card(n));
  const { page } = await inSwipe(b, fake, { poll: 150 });
  eq(await swCard(page), 1, 'the first of the order');
  await page.click('#sw-acts [data-act="comment"]');
  await page.fill(swText, 'I am still at it.');
  fake.change(3, (i) => { i.labels = WAITS.concat('se:urgent'); });
  await until(async () => (await swDeck(page)) === '3,1,2', 5000, 'the order changes');
  // A filter of the list: another iteration leaves it out.
  fake.change(1, (i) => { i.labels = ['se:package', 'se:iter-1', 'se:wait-input']; });
  fake.add(Object.assign(card(4), { labels: WAITS.concat('se:urgent') }));
  await until(async () => /^3,4,/.test(await swDeck(page)), 5000, 'and again');
  eq(await swCard(page), 1, 'the card stays');
  eq(await page.inputValue(swText), 'I am still at it.', 'with the words');
  await swBless(page);
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed'), 5000, 'it is finished');
  assert(fake.issues.get(1).comments[0].body.includes('I am still at it.'), 'with the words');
  eq(await swCard(page), 3, 'the next one is the first of the order now');
  eq(await page.inputValue(swText), '', 'and has no words of another card');
});

test('R5.m: "if I\'m already on that page, you don\'t remove the card": one that is answered or closed elsewhere stays, and an answer to it says that it changed', async (b, fake) => {
  for (const how of [(i) => { i.labels = ['se:package', 'se:iter-2', 'se:input-blessed']; }, (i) => { i.state = 'closed'; }]) {
    for (const n of [1, 2]) fake.add(card(n));
    const { page, ctx, errors } = await inSwipe(b, fake, { poll: 150 });
    const text = await page.innerText('#sw-body');
    fake.change(1, how);
    await until(async () => (await swDeck(page)) === '2', 5000, 'it waits no more');
    const p0 = await polls(page);
    await until(async () => (await polls(page)) > p0 + 2, 5000, 'more polls');
    for (const tab of ['queues', 'mvp']) await page.click('#tabs [data-tab="' + tab + '"]');
    eq(await swCard(page), 1, 'the card stays');
    eq(await page.innerText('#sw-body'), text, 'as it was');
    await swBless(page);
    await until(async () => (await page.textContent('#lost ul')) === 'TPL1.1 Card This issue changed somewhere else, your answer was not sent. Reload.', 5000, 'the page says it');
    eq(writes(fake).length, 0, 'nothing is written');
    eq(await swCard(page), 2, 'then the next one');
    eq(JSON.stringify(errors), '[]', 'no page errors');
    await ctx.close();
  }
});

test('R5.m, R3.e: on a start the first card is chosen when the order is known: the open card at the start of the path to an urgent one', async (b, fake) => {
  urgentChain(fake);
  const go = [];
  fake.delayFn = (r) => (/\/issues\/7\/dependencies/.test(r.path) ? new Promise((ok) => go.push(ok)) : 0);
  const { page } = await inMvp(b, fake);
  await until(() => go.length, 5000, 'the links are asked');
  eq(await page.isVisible('#sw-card'), false, 'no card yet');
  eq(await page.textContent('#sw-empty'), 'Reading…', 'and no word that nothing waits');
  go.forEach((f) => f());
  await ready(page);
  eq(await swDeck(page), '4,5,7,1,2,3', 'the order');
  eq(await swCard(page), 4, 'the first of it');
});

test('R5.m, R5.g: on a start whose order takes long a card shows after a short moment; from then on it stays, and what is typed stays with it', async (b, fake) => {
  urgentChain(fake);
  const go = [];
  fake.delayFn = (r) => (/\/dependencies/.test(r.path) ? new Promise((ok) => go.push(ok)) : 0);
  const { page } = await inMvp(b, fake, { show: 1500 });
  await page.waitForSelector('#sw-body .ticket', { timeout: 10000 });
  eq(await page.getAttribute('body', 'data-ready'), null, 'the order is not known yet');
  eq(await swCard(page), 7, 'the first of what is known, with its text');
  await page.click('#sw-acts [data-act="comment"]');
  await page.fill(swText, 'Send this back: the scope is wrong.');
  fake.delayFn = null;
  go.forEach((f) => f());
  await ready(page);
  eq(await swDeck(page), '4,5,7,1,2,3', 'the order');
  eq(await swCard(page), 7, 'the card stays');
  eq(await page.inputValue(swText), 'Send this back: the scope is wrong.', 'with the words');
  eq(await page.isVisible('#sw-reason'), true, 'in sight');
});

test('R5.m, R5.g: an answer that could not be written takes away neither the next card nor what is typed on it; it comes back with its words and the reason', async (b, fake) => {
  for (const n of [1, 2]) fake.add(card(n));
  const { page } = await inSwipe(b, fake);
  await page.click('#sw-acts [data-act="comment"]');
  await page.fill(swText, 'Words of one.');
  let go;
  const held = new Promise((r) => { go = r; });
  fake.delayFn = (r) => (r.method === 'POST' ? held : 0);
  fake.failFn = (r) => (r.method === 'POST' ? { status: 422, body: { message: 'boom' } } : null);
  await swBless(page);
  await until(async () => (await swCard(page)) === 2, 5000, 'the next card');
  await page.click('#sw-acts [data-act="comment"]');
  await page.fill(swText, 'Words of two.');
  go();
  await until(async () => (await page.textContent('#banner')) === 'TPL1.1 Card: Not written: boom.', 5000, 'the page says it');
  eq(await swCard(page) + ' ' + await page.inputValue(swText), '2 Words of two.', 'the card on screen stays, with its words');
  fake.failFn = null;
  await swBless(page);
  await until(async () => (await swCard(page)) === 1, 5000, 'the first one again');
  eq(await page.inputValue(swText), 'Words of one.', 'with its words');
  eq(await page.textContent('#sw-msg'), 'Not written: boom.', 'and the reason');
});

// ---------- The path to an urgent card (SPEC R3.e) ----------
// The order of the commands, from the same GitHub.
async function commandsOrder(fake) {
  const github = require('../../src/node/github.js');
  const { plan } = await github.read('acme/proj', github.restApi(TOKEN, { fetch: (u, o) => fetch(u.replace('https://api.github.com', fake.url), o) }));
  return require('../../src/pull.js').order({ plan, role: 'person', settings: require('../../src/settings.js').defaults() }).order.map((x) => x.card.number).join();
}
// 7 is urgent and waits for 5, by the issue `by` or at once. 2 and 3 wait for 1.
function urgentBy(fake, by) {
  fake.add(card(1)); fake.add(Object.assign(card(2), { blockedBy: [1] })); fake.add(Object.assign(card(3), { blockedBy: [1] })); fake.add(card(5));
  if (by) fake.add(Object.assign({ blockedBy: [{ repo: 'acme/proj', number: 5 }], body: 'x' }, by));
  fake.add(Object.assign(card(7), { blockedBy: [by ? { repo: by.repo || 'acme/proj', number: by.number } : 5], labels: WAITS.concat('se:urgent') }));
}
const VIAS = {
  'a card at once': null,
  'a milestone': { number: 20, title: 'A milestone', labels: ['se:milestone'] },
  'a card of a repository that is not on the list': { repo: 'acme/other', number: 30, title: 'OT1 Elsewhere', labels: ['se:package'] },
};
for (const [name, by] of Object.entries(VIAS)) {
  test('R3.e: the page, MVP and list, has the order of the commands where the path to an urgent card runs by ' + name, async (b, fake) => {
    urgentBy(fake, by);
    const want = await commandsOrder(fake);
    eq(want, '5,7,1,2,3', 'the commands');
    const { page, errors } = await inMvp(b, fake);
    await ready(page);
    eq(await swDeck(page), want, 'MVP');
    eq(await swCard(page), 5, 'the card on screen');
    await page.click('#tabs [data-tab="queues"]');
    await until(async () => (await items(page, 'waiting')).join() === want, 5000, 'the list');
    if (by) {
      await openItem(page, 5);
      eq(await attr(page, 5, 'Dependencies'), '0', 'its count is of the cards alone, as before');
    }
    // A start with no answer yet has the order of the last read.
    await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'saved');
    const go = fake.hold();
    await page.reload();
    await ready(page);
    eq((await items(page, 'waiting')).join(), want, 'from the saved state');
    go();
    eq(JSON.stringify(errors), '[]', 'no page errors');
  });
}

test('R3.e: a repository typed in another case than GitHub writes it has the same order', async (b, fake) => {
  urgentBy(fake);
  fake.caseBlind = true;
  const { page } = await inMvp(b, fake, { storage: { 'se-flow.repo': 'Acme/Proj' } });
  await ready(page);
  eq(await swDeck(page), '5,7,1,2,3', 'the order');
  assert((await page.textContent('#sw-meta')).startsWith('Acme/Proj #5'), 'the name on the page stays as it was typed');
});

test('R3.e: what an earlier page kept under the name as it was typed is found again: the cards, the words and the answers on their way', async (b, fake) => {
  fake.caseBlind = true;
  for (const n of [1, 2]) fake.add(card(n));
  const { page, ctx } = await inMvp(b, fake, { storage: { 'se-flow.repo': 'Acme/Proj' } });
  await ready(page);
  await until(async () => ((await savedState(page)) || { opened: [] }).opened.length === 2, 5000, 'saved');
  await ctx.addInitScript(() => {
    if (sessionStorage.getItem('old')) return;
    sessionStorage.setItem('old', '1');
    localStorage.setItem('se-flow.typed', JSON.stringify({ notes: [['Acme/Proj#2', 'Old words.']], lines: [] }));
    localStorage.setItem('se-flow.outbox', JSON.stringify([{ id: 'x', k: 'Acme/Proj#1', repo: 'Acme/Proj', number: 1, act: 'later', tab: 'input', sha: 'other', title: 'TPL1.1 Card' }]));
  });
  const url = await inStore(page, () => new Promise((ok) => {
    const old = (k) => k.replace('acme/proj', 'Acme/Proj');
    const r = indexedDB.open('se-flow-state', 1);
    r.onsuccess = () => {
      const t = r.result.transaction('state', 'readwrite'), st = t.objectStore('state');
      const keys = st.getAllKeys(), all = st.getAll();
      all.onsuccess = () => keys.result.forEach((k, n) => {
        const x = all.result[n];
        if (k === 'snap') { x.opened = x.opened.map(([a, v]) => [old(a), v]); for (const [, v] of x.repoState) for (const p of v.pages || []) p.keys = p.keys.map(old); } else { x.issue._key = old(x.issue._key); st.delete(k); }
        st.put(x, old(k));
      });
      t.oncomplete = () => { r.result.close(); ok(); };
    };
  }));
  fake.change(2, (i) => { i.title = 'TPL1.2 New title'; });
  const go = fake.hold();
  await page.goto(url);
  await ready(page);
  eq(await swDeck(page) + ' ' + await swCard(page), '2,1 2', 'the parked card comes last');
  eq(await page.inputValue(swText), 'Old words.', 'the words');
  await page.waitForSelector('#sw-body .ticket');
  go();
  await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'saved again');
  const kept = await savedState(page);
  eq(kept.issues.map((i) => i._key).sort().join(), 'acme/proj#1,acme/proj#2', 'each card once');
});

test('R3.e: GitHub does not give a link on the path to an urgent card: the page is as it would be without the link, and asks again after a fault', async (b, fake) => {
  for (const status of [500, 404]) {
    urgentBy(fake, VIAS['a milestone']);
    for (const at of [/\/issues\/20\/dependencies/, /\/issues\/7\/dependencies/]) {
      fake.failFn = (r) => (at.test(r.path) ? { status, body: { message: 'boom' } } : null);
      const { page, ctx } = await inSwipe(b, fake, { poll: 150 });
      eq(await swDeck(page), '7,1,5,2,3', status + ': the order without it');
      assert((await page.innerText('#sw-body')).length > 100, 'the card has its text');
      eq((await page.textContent('#banner')).trim(), '', 'no word of it');
      fake.failFn = null;
      if (status === 500) await until(async () => (await swDeck(page)) === '5,7,1,2,3', 5000, 'once GitHub gives it');
      eq(await swCard(page), 7, 'the card on screen stays');
      await ctx.close();
    }
  }
});

test('R5.d: MVP shows one card and nothing around it but the tabs, the drop-down, the menu and the buttons', async (b, fake) => {
  const table = '## Versions\n\n| Version | Date | Event | By | What changed |\n|---|---|---|---|---|\n| v1 | 2026-12-01 | Design | worker-a | The Design is written. |\n\n## Overview';
  for (const n of [1, 2, 3]) fake.add(card(n, (n === 1 ? ASKS : CALM).replace('## Overview', table), n === 1 ? [{ body: answer('input', 'bless', 'x') }, byTool('Handed in (wait-input).')] : []));
  fake.add({ number: 8, title: 'ZZ1 Behind', body: EST(10), blockedBy: [1] });
  fake.add({ number: 9, title: 'ZZ2 In a session', labels: ['se:package', 'se:iter-2', 'se:build'] });
  for (const viewport of [PHONE, { width: 1280, height: 800 }]) {
    const { page, ctx } = await inSwipe(b, fake, { viewport });
    const words = await page.evaluate(() => {
      const out = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) { const e = walk.currentNode.parentElement; if (walk.currentNode.data.trim() && e.checkVisibility() && !e.closest('#sw-card, script, style')) out.push(walk.currentNode.data.trim()); }
      return out;
    });
    eq(words.slice(1).join('|').replace(/^\?\|/, ''), '1 repo|●|Menu|MVP|List|Plan|Statistics|Send back|Park|Comment|Bless', 'the page around the card');
    eq((await page.$$('#sw-card')).length, 1, 'one card');
    const t = await page.innerText('#sw-card');
    assert(t.startsWith('acme/proj #1 · Design: bless the plan\n') && !/blessed it before|newest version:|the plan:|you get/i.test(t), 'the card has its head and its text only: ' + t.slice(0, 300));
    const tops = await page.$$eval('#sw-body .versions, #sw-body .bottom-line, #sw-body details.chapter[data-chapter="Overview"]', (es) => es.map((e) => e.className.split(' ')[0]));
    eq(tops.length, 3, 'versions, Bottom line, chapters: ' + tops);
    eq(tops[0], 'versions', 'the versions first');
    await ctx.close();
  }
});

test('R5.d: the settings hold the repositories, one per line, and no worker limit', async (b, fake) => {
  twoFine(fake);
  const { page } = await open(b, fake, { poll: 60000, storage: TWO });
  await ready(page);
  await page.click('#menu > summary');
  await page.click('#menu [data-action="settings"]');
  eq(await page.inputValue('#s-repo'), 'acme/proj\nacme/obs', 'both');
  await page.fill('#s-repo', 'acme');
  await page.click('#s-save');
  assert((await page.textContent('#s-err')).includes('not: acme'), 'a name that is none');
  await page.fill('#s-repo', 'acme/obs');
  await page.click('#s-save');
  await until(async () => (await repoRows(page)).join() === 'acme/obs ok', 5000, 'one is left');
  eq(await page.evaluate(() => localStorage.getItem('se-flow.workers')), null, 'nothing kept of a worker limit');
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
  for (const n of [1, 2]) fake.add(card(n));
  const ctx = await b.newContext();
  await ctx.addInitScript((p) => { for (const k in p) if (!localStorage.getItem(k)) localStorage.setItem(k, p[k]); }, { 'se-flow.token': TOKEN, 'se-flow.repo': fake.owner + '/' + fake.repo });
  const page = await ctx.newPage();
  await page.goto(site.url + hashOf(fake) + '&poll=60000');
  await ready(page);
  return page;
}

test('R5.n: a card whose text comes after the page has saved is saved too: it opens with no network', async (b, fake) => {
  const site = await hosted();
  try {
    let go;
    const late = new Promise((r) => { go = r; });
    fake.delayFn = (r) => (/\/issues\/[12]$/.test(r.path) ? late : 0);
    const page = await visit(b, fake, site);
    await until(() => kept(page), 5000, 'the page is kept');
    await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'the page has saved');
    eq((await savedState(page)).opened.length, 0, 'no text is there yet');
    go();
    await until(async () => (await savedState(page)).opened.length === 2, 5000, 'the texts are saved');
    await site.down();
    await page.reload();
    await ready(page);
    await page.waitForSelector('#sw-body .ticket');
  } finally { await site.down().catch(() => {}); }
});

test('R5.n: a page that was open once opens with no network, with its cards; with the network it is always the newest one', async (b, fake) => {
  const site = await hosted();
  try {
    const page = await visit(b, fake, site);
    await until(() => kept(page), 5000, 'the page is kept');
    await until(async () => (await savedState(page)).opened.length === 2, 5000, 'the cards are saved');
    await site.down();
    await page.reload();
    await ready(page);
    await page.waitForSelector('#sw-body .ticket');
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
    await page.waitForSelector('#sw-body .ticket');
    await page.click('#sw-acts [data-act="comment"]');
    await page.fill('#sw-text', 'Half a thought');
    site.hang = null; go();
    await until(async () => (await page.title()) === 'newer', 8000, 'the newer one takes its place');
    await page.waitForSelector('#sw-body .ticket');
    eq(await page.inputValue('#sw-text'), 'Half a thought', 'what was typed stays');
  } finally { await site.down().catch(() => {}); }
});

test('R5.n: the page works as before where the host has no such file, and from the disk', async (b, fake) => {
  const site = await hosted({ noWorker: true });
  try {
    const page = await visit(b, fake, site);
    await page.waitForSelector('#sw-body .ticket');
    eq(await page.evaluate(() => navigator.serviceWorker.getRegistrations().then((r) => r.length)), 0, 'nothing registered');
    eq((await page.textContent('#banner')).trim(), '', 'and nothing said');
  } finally { await site.down(); }
});

// ---------- The link names the repositories (se-flow, PLAN.md "Hosting") ----------
test('T101 R5.q: a link with #repos= adds its repositories to the list, and names an entry that is none', async (b, fake) => {
  fake.add({ number: 1, title: 'AA1 Waits', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: IN_EST(30) });
  fake.add({ repo: 'acme/other', number: 2, title: 'BB1 Waits', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: IN_EST(30) });
  const { page, errors } = await open(b, fake, { storage: { 'se-flow.repos': 'acme/other', 'se-flow.repo': null }, hash: hashOf(fake) + '&poll=60000&view=queues&repos=acme/proj,not-a-repo' });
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
  // Something that is missing turns it yellow, a repository that cannot be read red. A card in a session turns nothing.
  fake.add({ number: 3, title: 'AA3 In a session', labels: ['se:package', 'se:iter-2', 'se:build'] });
  fake.files.set('acme/proj@:flow.yaml', 'depth: 2\ntrace: gone.json\n');
  await page.reload();
  await ready(page);
  await until(async () => (await count(page, 'working')) === 1, 5000, 'the card in a session, once GitHub has answered: the reload draws the saved state first');
  await until(async () => (await closed(page)) === '2 repositories: 1 green, 1 yellow | warn ▲ 1', 3000, 'a yellow light');
  fake.forbidden.add('acme/obs');
  await until(async () => (await closed(page)) === '2 repositories: 1 yellow, 1 red | warn ▲ 1, error ■ 1', 3000, 'a yellow and a red light');
  eq(await page.isVisible('#where .conn'), false, 'closed at first');
  await page.click('#where > summary');
  eq(JSON.stringify(await repoRows(page)), '["acme/proj warn","acme/obs error"]', 'a row for each');
  const obs = '#where .conn[data-repo="acme/obs"]';
  assert((await page.textContent(obs)).includes('GitHub refused the access'), 'why it is red: ' + await page.textContent(obs));
  eq(await page.getAttribute(obs + ' a', 'href'), 'https://github.com/settings/personal-access-tokens', 'the link that repairs it');
  assert((await page.textContent('#where .conn[data-repo="acme/proj"]')).includes('gone.json, which the setting trace names, is not there'), 'why it is yellow');
});

test('R5.q: a red run on main turns the light yellow, and its row says which workflow, how long, why, and what only the owner can repair', async (b, fake) => {
  twoFine(fake);
  const ago = (h) => new Date(Date.now() - h * 3600000).toISOString();
  const bad = (h, ...says) => ({ conclusion: 'failure', at: ago(h), says });
  fake.actions['acme/proj'] = { workflows: [{ id: 1, name: 'pages', file: 'pages.yml' }, { id: 2, name: 'check', file: 'check.yml' }, { id: 3, name: 'cleanup', file: 'cleanup.yml' }, { id: 4, name: 'old', file: 'old.yml', gone: true }, { id: 5, name: 'side', file: 'side.yml' }],
    runs: { 1: [bad(1, 'Process completed with exit code 1.', 'Error: No artifact was found'), { conclusion: 'cancelled', at: ago(20) }, bad(30), bad(50), { conclusion: 'success', at: ago(60) }], 2: [{ conclusion: 'success', at: ago(1) }, bad(5)],
      3: [bad(0.75, 'HTTP 403: Resource not accessible by integration')], 4: [bad(3)], 5: [{ ...bad(1), branch: 'work/x' }] } };
  const { page, errors } = await open(b, fake, { storage: TWO, viewport: { width: 390, height: 844 } });
  await ready(page);
  await until(async () => (await closed(page)) === '2 repositories: 1 green, 1 yellow | warn ▲ 1', 5000, 'yellow: ' + await closed(page));
  await page.click('#where > summary');
  const row = '#where .conn[data-repo="acme/proj"]';
  eq(await page.textContent(row + ' .why'), 'A run on main is red.', 'the sentence');
  eq(JSON.stringify(await page.$$eval(row + ' .run', (l) => l.map((x) => x.textContent))), JSON.stringify(['pages: red for 2 d, 3 runs in a row. No artifact was found.',
    'cleanup: red for 45 min, 1 run. HTTP 403: Resource not accessible by integration. Give this workflow the right it lacks: in its permissions block, or in its secret. Then run it again.']), 'a line for each');
  eq(await page.getAttribute(row + ' .run a', 'href'), 'https://github.com/acme/proj/actions/runs/100', 'the name opens the run');
  eq(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no sideways scroll');
  const asks = () => fake.requests((r) => /\/(actions|check-runs)\//.test(r.path)).length;
  const n = asks();
  await page.reload();
  await ready(page);
  await until(async () => (await closed(page)).startsWith('2 repositories: 1 green, 1 yellow'), 5000, 'it stands after a reload');
  const p = await polls(page);
  await until(async () => (await polls(page)) >= p + 2, 8000, 'two polls');
  eq(asks(), n, 'within five minutes nothing is asked again');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R5.q: runs that the token may not read are said and never green, and the cards load; a hidden reason is said too', async (b, fake) => {
  twoFine(fake);
  fake.actions['acme/proj'] = { refused: true };
  fake.actions['acme/obs'] = { mute: 'all', workflows: [{ id: 1, name: 'pages', file: 'pages.yml' }], runs: { 1: [{ conclusion: 'timed_out', at: new Date(Date.now() - 7200000).toISOString(), says: ['x'] }] } };
  const { page } = await open(b, fake, { storage: TWO });
  await ready(page);
  await until(async () => (await closed(page)) === '2 repositories: 2 yellow | warn ▲ 2', 5000, await closed(page));
  await page.click('#where > summary');
  eq(await page.textContent('#where .conn[data-repo="acme/proj"] .why'), 'The runs on main were not read. The token needs "Actions: Read-only".', 'not read');
  eq(await page.textContent('#where .conn[data-repo="acme/obs"] .run'), 'pages: red for 2 h, 1 run. Reason not read.', 'no reason');
  eq(await count(page, 'buffer') >= 1, true, 'the cards are there');
});

test('R5.q: remove takes a repository off the list and keeps its token; the link does not bring it back, the plus does', async (b, fake) => {
  twoRepos(fake);
  const hash = hashOf(fake) + '&poll=150&view=queues&repos=acme/proj,acme/obs';
  const { page, errors } = await open(b, fake, { storage: twoStore(['tok-a', 'tok-b']), hash });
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
  assert((await page.textContent('#where .conn[data-repo="acme/new"]')).includes('Its setup lacks 4 of 4 workflows.'), await page.textContent('#where .conn[data-repo="acme/new"]'));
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
  const { page } = await inList(b, fake, { poll: 150 }, [1]);
  fake.failFn = (r) => (r.method === 'POST' ? { status: 403, body: { message: 'Resource not accessible by personal access token' } } : null);
  await page.click(act(1, 'bless'));
  await until(async () => (await page.textContent('#where .conn')).includes('The token may read it, not write.'), 5000, 'the reason: ' + await page.textContent('#where .conn'));
  eq(await page.getAttribute('#where .conn', 'data-state'), 'error', 'red');
  fake.failFn = null;
  await page.click(act(1, 'bless'));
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
const twoStore = (list) => ({ 'se-flow.token': '', 'se-flow.tokens': JSON.stringify(list), 'se-flow.repos': 'acme/proj\nacme/obs' });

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
  eq((await page.textContent('#banner')).trim(), 'Paste the token', 'a small link, and no second line');
  for (const tab of ['mvp', 'queues', 'plan']) {
    await page.click('[data-tab="' + tab + '"]');
    const t = await page.innerText('main');
    assert(!/nothing (else )?wait|no card|\b0\b/i.test(t), tab + ': ' + t);
    assert(/not read yet|–/i.test(t), tab + ' says it is not read: ' + t);
  }
  eq(await page.getAttribute('#where .conn', 'data-state'), 'checking', 'no green light');
  assert((await page.textContent('#where .conn')).includes('Not read yet.'), 'and why');
  eq(await emptyText(page), 'Not read yet', 'MVP');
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
    await page.goto(PAGE_URL + hashOf(fake) + '&repos=acme/proj');
    await page.waitForSelector('#first[open]', { timeout: 5000 });
    eq(await page.isVisible('#t-app'), app, ua);
    eq(await page.isVisible('#t-store'), false, 'storage works');
    await ctx.close();
  }
  // Blocked storage: said, and the token still works until the page closes.
  const ctx = await b.newContext();
  await ctx.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }));
  const page = await ctx.newPage();
  await page.goto(PAGE_URL + hashOf(fake) + '&view=queues&repos=acme/proj');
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
  await page.click('#help [data-action="close"]');
  eq((await page.innerText('#queues')).replace(/\s+/g, ' ').trim(), 'Rank↑ Issue % Group Answer ☷ Not read yet', 'no header of what is gone, and no word that nothing waits');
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

test('R5.k: with no token the saved copy shows; the answer waits, and goes out with the token', async (b, fake) => {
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
  eq((await page.textContent('#banner')).trim(), 'Paste the token', 'one small link');
  await page.click('[data-item="7"] button[data-act="park"]');
  await page.waitForTimeout(300);
  eq(await page.$('dialog[open]'), null, 'no box comes back');
  eq(fake.log.length, n, 'GitHub is not asked');
  await page.click('#banner button');
  await page.fill('#t-token', TOKEN);
  await page.click('#t-save');
  await until(() => fake.issues.get(7).labels.includes('se:parked'), 5000, 'the answer goes out');
});

test('R5.k: "Nothing waits for you" needs a read of every repository; until then the page says that it reads, or that nothing is read', async (b, fake) => {
  fake.add({ number: 1, title: 'Ready one' });
  const at = { storage: { 'se-flow.token': '', 'se-flow.tokens': JSON.stringify(['tok-person']), 'se-flow.repos': 'acme/proj' }, view: 'mvp' };
  // While the read runs.
  let go; const held = new Promise((r) => { go = r; });
  fake.delayFn = (r) => (r.path.endsWith('/issues') && r.query.per_page !== '1' ? held : 0);
  const { page, ctx } = await open(b, fake, at);
  await page.waitForSelector('body[data-conn="live"]');
  eq(await emptyText(page), 'Reading…', 'while it reads');
  go(); fake.delayFn = null;
  await until(async () => (await emptyText(page)) === 'Nothing waits for you.', 5000, 'once it is read');
  // The network goes: the saved copy was read.
  await until(async () => (await page.getAttribute('body', 'data-cache')) === 'saved', 5000, 'saved');
  await ctx.route(fake.url + '/**', (r) => r.abort('internetdisconnected'));
  await until(async () => (await page.getAttribute('body', 'data-conn')) === 'offline', 5000, 'offline');
  await page.reload();
  await until(async () => (await emptyText(page)) === 'Nothing waits for you.', 5000, 'offline from the copy');
  await ctx.unroute(fake.url + '/**');
  await until(async () => (await emptyText(page)) === 'Nothing waits for you.', 5000, 'back');
  await ctx.close();
  // No first read at all: refused, or offline.
  const { page: p2 } = await open(b, fake, Object.assign({}, at, { storage: Object.assign({}, at.storage, { 'se-flow.tokens': '["wrong"]' }) }));
  await p2.waitForSelector('#renew[open]');
  eq(await emptyText(p2), 'Not read yet', 'refused');
  // One of two repositories cannot be read.
  const { page: p3 } = await open(b, fake, Object.assign({}, at, { storage: Object.assign({}, at.storage, { 'se-flow.repos': 'acme/proj\nacme/gone' }) }));
  await until(async () => (await emptyText(p3)) === 'Not read yet', 5000, 'one is not read');
});

// ---------- The docs view (se-flow, SPEC R1.d) ----------
const FLOW = require('../../flow.json');
const DAGRE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/dagre/0.8.5/dagre.min.js';
// The flow page, with dagre from cdnjs when this machine reaches it, and with none when `dagre` is false.
let dagreText;
async function openDocs(b, viewport, dagre = true, device = {}) {
  if (dagreText === undefined) { try { const r = await fetch(DAGRE_URL); dagreText = r.ok ? await r.text() : null; } catch (e) { dagreText = null; } }
  const ctx = await b.newContext({ viewport, ...device });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route(DAGRE_URL, (route) => (dagre && dagreText ? route.fulfill({ status: 200, contentType: 'text/javascript', body: dagreText }) : route.abort()));
  await page.goto(PAGE_URL + '#docs');
  await page.waitForSelector('body[data-docs]', { timeout: 10000 });
  return { ctx, page, errors };
}
test('R1.d: the drawn flow says issue too; the names that programs read stay', async (b) => {
  const { page } = await openDocs(b, { width: 1280, height: 900 });
  const said = await page.$eval('#docs', (d) => [d.textContent, ...[...d.querySelectorAll('[aria-label]')].map((x) => x.getAttribute('aria-label'))].join('\n')
    .replace(/se:package|--card\b|the\s*inputs\s*card\s*and\s*ask|"card"/g, '').match(/.{0,40}\b(cards?|items?|tickets?|packages?)\b.{0,40}/gi) || []);
  eq(JSON.stringify(said), '[]', 'no other word for an issue');
  eq(FLOW.github.card, 'se:package', 'the label');
});

test('T100 R1.d: #docs draws the flow from flow.json: one node per state, every setting and command', async (b) => {
  const { page, errors } = await openDocs(b, { width: 390, height: 844 });
  eq(await page.isVisible('#view-queues'), false, 'the queues are hidden');
  const settings = await page.$$eval('#t-settings tbody tr code', (cs) => cs.map((c) => c.textContent));
  eq(JSON.stringify(settings), JSON.stringify(FLOW.settings.map((x) => x.id)), 'every setting of flow.json');
  const cmds = await page.$$eval('#t-cmds tbody tr code', (cs) => cs.map((c) => c.textContent));
  eq(JSON.stringify(cmds), JSON.stringify(FLOW.commands.map((c) => 'node flow.html ' + c.cmd)), 'every command of flow.json');
  eq(JSON.parse(await page.textContent('#src')).version, FLOW.version, 'the definition as it is');
  // Back to the queues: the page starts afresh, without the docs.
  await page.click('#docs-back');
  await page.waitForFunction(() => !document.querySelector('#docs'), null, { timeout: 5000 });
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

// ---------- The list is a table (SPEC R5.s), a test per sentence of the owner's words of 22 Dec ----------
// Five waiting cards of three groups, one card in work, one ready, one blocked.
function seedTable(fake) {
  const w = (n, title, body, more) => fake.add(Object.assign({ number: n, title, labels: ['se:package', 'se:iter-2', 'se:wait-input'], body }, more));
  w(1, 'TPL2 Second', INPUT_BODY.replace('id: CP9', 'id: TPL2'));
  w(2, 'ER1.4 Error IDs', WI_BODY, { labels: ['se:package', 'se:iter-2', 'se:wait-output'] });
  w(3, 'TPL10 Tenth', INPUT_BODY.replace('id: CP9', 'id: TPL10\ngroup: Forms'));
  w(4, 'No id at all', INPUT_BODY.replace('id: CP9\n', ''));
  w(5, 'TPL2.1 Below the second', INPUT_BODY.replace('id: CP9', 'id: TPL2.1'));
  fake.add({ number: 6, title: 'ER1.6 In work', labels: ['se:package', 'se:iter-2', 'se:build'], assignee: 'worker-a' });
  fake.add({ number: 7, title: 'ER1.7 Ready' });
  fake.add({ number: 8, title: 'ER1.8 Behind', blockedBy: [2] });
}
const inTable = async (b, fake, o) => { seedTable(fake); const r = await open(b, fake, Object.assign({ poll: 60000 }, o)); await ready(r.page); await until(async () => (await r.page.textContent('[data-item="2"] .flow')).trim(), 5000, 'the shares'); return r; };
const listed = async (page, q = 'waiting') => JSON.stringify(await items(page, q));
// The options menu (SPEC R5.s): one of its panels; the values of one field in the panel Filter; a pill of Group / Sort or Properties.
const menuOpen = async (page, name) => {
  if (!(await page.isVisible('.list-menu'))) await page.click('.list-options');
  const tab = page.locator('.list-menu > .pills > .pill', { hasText: name });
  if (await tab.getAttribute('aria-expanded') !== 'true') await tab.click();
};
const menuShut = async (page) => { if (await page.isVisible('.list-menu')) await page.click('.list-options'); };
const valuesOf = async (page, field) => { await menuOpen(page, 'Filter'); if (!(await page.isVisible('.filter-values'))) await page.click('[data-field="' + field + '"]'); return page.$$eval('.filter-values button', (bs) => bs.filter((x) => x.checkVisibility()).map((x) => [...x.children].map((c) => c.textContent).join(' '))); };
const pickIn = async (page, field, v) => { await valuesOf(page, field); await page.click('.filter-values:popover-open [data-value="' + v + '"]'); await page.keyboard.press('Escape'); };
const pill = async (page, panel, id) => { await menuOpen(page, panel); await page.click('.list-menu [data-pill="' + id + '"]'); };
const headers = (page) => page.$$eval('.queue > summary', (l) => l.filter((x) => x.checkVisibility()).map((x) => x.innerText.replace(/\s+/g, ' ').trim()));
const rows = (page) => page.$$eval('#queues .item:not([hidden])', (l) => l.map((x) => Number(x.dataset.item)).join());
const ranks = (page) => page.$$eval('#queues .item', (l) => l.map((x) => [Number(x.querySelector('[data-col="rank"]').textContent), x.dataset.item]).sort((x, y) => x[0] - y[0]));

test('R5.s: "the list becomes tables with collapsible headers": one line of column heads, and each header folds its rows', async (b, fake) => {
  const { page } = await inTable(b, fake);
  eq((await page.$$('#queues .list-head')).length, 1, 'one line of heads');
  eq((await page.innerText('.list-head')).replace(/\s+/g, ' ').trim(), 'Rank↑ Issue % Group Answer ☷', 'the columns');
  eq(JSON.stringify(await page.$$eval('#queues details:not(.item)', (l) => l.filter((x) => x.checkVisibility()).map((x) => x.querySelector('.name').textContent))), '["Waiting for you","Being worked on","Buffer","Blocked"]', 'one level of headers, by state; one with no card is not there');
  eq(await page.isVisible('#queues > .unread'), false, 'all is read');
  for (const [head, n] of [['[data-queue="working"]', 6], ['[data-queue="waiting"]', 2]]) {
    await page.click(head + ' > summary');
    eq(await page.isVisible('[data-item="' + n + '"]'), false, head + ' folds');
    await page.click(head + ' > summary');
    eq(await page.isVisible('[data-item="' + n + '"]'), true, head + ' opens');
  }
  // The cells of a row stand under their heads.
  const left = (sel) => page.$eval(sel, (e) => Math.round(e.getBoundingClientRect().left));
  for (const [col, cell] of [['title', '.title'], ['shares', '.flow'], ['group', '.group'], ['last', '.row-acts']]) eq(await left('[data-item="2"] ' + cell), await left('.list-col[data-col="' + col + '"]'), col);
});

test('R5.s: "one of the columns is going to be groups", "groups are attributes of the tickets": from the front matter, else from the ID', async (b, fake) => {
  const { page } = await inTable(b, fake);
  const group = (n) => page.textContent('[data-item="' + n + '"] .group');
  eq(JSON.stringify([await group(1), await group(2), await group(3), await group(4), await group(5), await group(8)]), '["TPL2","ER1","Forms","","TPL2","ER1"]', 'the groups');
});

test('R5.s: a written group stands whole, dots and all; "tf" and "TF" are one group', async (b, fake) => {
  const g = (n, name) => fake.add({ number: n, title: 'AA' + n + '.1 Card', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY.replace('id: CP9', 'group: ' + name) });
  g(1, 'v1.9 release'); g(2, 'tf'); g(3, 'v1.2 release'); g(4, 'TF');
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  eq(JSON.stringify(await valuesOf(page, 'group')), '["tf 2","v1.2 release 1","v1.9 release 1"]', 'the groups');
  await pickIn(page, 'group', 'tf');
  eq(await listed(page), '[2,4]', 'both spellings');
  await pickIn(page, 'group', 'tf');
  await menuShut(page);
  await page.click('[data-sort="group"]');
  eq(await listed(page), '[2,4,3,1]', 'and side by side when sorted');
});

test('R5.s: "we can sort in it by a column": a tap on a head goes up, the next one down; equal ones keep the rank', async (b, fake) => {
  fake.add({ number: 9, title: 'AB1 All green', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: CALM });
  const { page } = await inTable(b, fake);
  const tap = async (key, o) => { await page.click('[data-sort="' + key + '"]', o); return listed(page); };
  const groups = () => page.$$eval('[data-queue="waiting"] .item .group', (l) => l.map((x) => x.textContent).join());
  const own = await listed(page);
  await tap('group');
  eq(await groups(), 'AB1,ER1,Forms,TPL2,TPL2,', 'up: each group together, whatever the state; no group comes last');
  eq(await page.getAttribute('[data-sort="group"]', 'aria-label'), 'Group, sorted ascending', 'said to a reader of the screen');
  await tap('group');
  eq(await groups(), 'TPL2,TPL2,Forms,ER1,AB1,', 'down; no group still last');
  await tap('group');
  eq(await groups(), 'AB1,ER1,Forms,TPL2,TPL2,', 'and up again');
  eq(await tap('title'), '[9,2,4,1,5,3]', 'the titles up, TPL2 before TPL10');
  eq(await tap('title'), '[3,5,1,4,2,9]', 'the titles down');
  eq(await tap('rank'), own, 'by rank again');
  eq(await tap('rank'), JSON.stringify(JSON.parse(own).reverse()), 'the least important first');
  await tap('group');
  eq(await tap('title', { modifiers: ['Shift'] }), '[9,2,3,1,5,4]', 'with Shift, a second column');
  eq(await tap('title', { modifiers: ['Shift'] }), '[9,2,3,5,1,4]', 'and down: the groups stay up');
});

test('R5.s: "for the percentages we would sort for green, and then invert"', async (b, fake) => {
  const w = (n, body) => fake.add({ number: n, title: 'AA' + n + ' Card', labels: ['se:package', 'se:iter-2', body === CALM ? 'se:wait-input' : 'se:wait-output'], body });
  w(1, CALM); w(2, WI_BODY); w(3, CALM); w(4, WI_BODY);
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await until(async () => (await page.$$eval('.flow', (l) => l.filter((x) => x.textContent.trim()).length)) === 4, 5000, 'the shares');
  await page.click('[data-sort="shares"]');
  eq(await listed(page), '[2,4,1,3]', 'the least green first, equal ones by rank');
  await page.click('[data-sort="shares"]');
  eq(await listed(page), '[1,3,2,4]', 'the most green first, equal ones by rank');
});

test('R5.s: the rank: first what waits, in the order of MVP; what workers can start, in their order; in work; blocked; parked last', async (b, fake) => {
  const mk = (n, state, more) => fake.add(Object.assign({ number: n, title: 'AA' + n + ' Card', labels: ['se:package', 'se:iter-2'].concat(state || []), body: INPUT_BODY }, more));
  mk(1, 'se:wait-input'); mk(2, 'se:wait-input'); mk(3, 'se:wait-input', { labels: ['se:package', 'se:iter-2', 'se:wait-input', 'se:parked'] });
  mk(4); mk(5); mk(6, 'se:build', { assignee: 'worker-a' }); mk(7, [], { blockedBy: [2] });
  mk(8);
  fake.add({ number: 20, title: 'M1 Milestone', labels: ['se:milestone'], blockedBy: [8] });
  const { page } = await open(b, fake, { poll: 150 });
  await ready(page);
  const want = JSON.stringify([2, 1, 8, 4, 5, 6, 7, 3].map((n, x) => [x + 1, String(n)]));
  await until(async () => JSON.stringify(await ranks(page)) === want, 5000, 'the ranks').catch(async () => eq(JSON.stringify(await ranks(page)), want, 'the ranks: 8 is on the way to the milestone'));
  eq(await attr(page, 8, 'State'), 'ready · next', 'the first one a worker gets says so');
  eq(await page.$('[data-item="20"]'), null, 'the milestone is no row');
  await page.click('#tabs [data-tab="mvp"]');
  await until(async () => (await swDeck(page)) === '2,1,3', 5000, 'the same order in MVP');
  // An answer gives the other cards their new rank.
  await page.click('#tabs [data-tab="queues"]');
  await page.click('[data-item="2"] > summary button[data-act="bless"]');
  await until(async () => (await page.textContent('[data-item="1"] [data-col="rank"]')) === '1', 5000, 'the next one is the first');
});

test('R5.s: "we group by something": by group, step, repository or nothing, each header with its count, the rows by rank', async (b, fake) => {
  fake.add({ repo: 'acme/obs', number: 1, title: 'OB1 Other', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  const { page } = await inTable(b, fake, { storage: { 'se-flow.repos': 'acme/proj\nacme/obs' } });
  await pill(page, 'Group / Sort', 'group-group');
  eq(JSON.stringify(await headers(page)), '["Group: ER1 4","Group: Forms 1","Group: OB1 1","Group: TPL2 2","Group: none 1"]', 'by group');
  const by = await page.$eval('[data-queue="group:er1"]', (d) => [...d.querySelectorAll('.item [data-col="rank"]')].map((x) => Number(x.textContent)));
  eq(by.join(), [...by].sort((x, y) => x - y).join(), 'by rank inside');
  await pill(page, 'Group / Sort', 'group-turn-group');
  eq((await headers(page))[0], 'Group: TPL2 2', 'turned');
  await pill(page, 'Group / Sort', 'group-step');
  eq((await headers(page)).join(), 'Step: design input 7,Step: design output 2', 'by step');
  await pill(page, 'Group / Sort', 'group-repo');
  eq((await headers(page)).join(), 'Repository: acme/obs 1,Repository: acme/proj 8', 'by repository');
  await pill(page, 'Group / Sort', 'group-off-repo');
  eq((await headers(page)).join(), '', 'no header');
  eq((await page.$$eval('#queues .item:not([hidden]) [data-col="rank"]', (l) => l.map((x) => x.textContent))).join(), '1,2,3,4,5,6,7,8,9', 'one list by rank');
  await pill(page, 'Group / Sort', 'group-status');
  eq((await headers(page))[0], 'Waiting for you 6', 'as before');
});

test('R5.s: a row waits for an answer under whatever header: its buttons work, and the focus goes to the next one', async (b, fake) => {
  const { page, errors } = await inTable(b, fake);
  await pill(page, 'Group / Sort', 'group-group');
  await menuShut(page);
  await openItem(page, 2);
  eq(await page.$('[data-item="2"] .panel .ticket') !== null, true, 'the ticket to answer');
  await page.click('[data-item="1"] > summary button[data-act="bless"]');
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed'), 5000, 'written');
  await until(async () => !(await page.$('[data-item="1"] .row-acts button')), 5000, 'its buttons go');
  eq(await page.$eval('[data-item="1"]', (d) => d.closest('[data-queue]').dataset.queue), 'group:tpl2', 'it stays in its group');
  eq(await page.evaluate(() => (document.activeElement.closest('.item') || { dataset: {} }).dataset.inQueue), 'waiting', 'the focus is on a card that waits');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R5.s: "the filters that are in a small menu": the values of each field with their counts; one of each field must fit', async (b, fake) => {
  const { page } = await inTable(b, fake);
  const own = await listed(page);
  eq(JSON.stringify(await valuesOf(page, 'group')), '["ER1 4","Forms 1","TPL2 2"]', 'the groups');
  eq((await page.$$eval('[data-field]', (l) => l.map((x) => x.textContent))).join(), 'Group3,Status4,Step2', 'a field with one value or none is not offered');
  await pickIn(page, 'group', 'TPL2');
  eq(JSON.stringify((await items(page, 'waiting')).sort()), '[1,5]', 'only the group');
  eq((await headers(page)).join(), 'Waiting for you 2', 'a header with no card to show is not there, and the count is of what shows');
  await pickIn(page, 'group', 'ER1');
  eq(await listed(page, 'working') + await listed(page, 'buffer') + await listed(page, 'blocked'), '[6][7][8]', 'a second value of the field joins');
  await pickIn(page, 'status', 'Buffer');
  eq(await rows(page), '7', 'another field narrows');
  await pickIn(page, 'status', 'Buffer');
  await page.fill('.list-find', 'below tpl2');
  eq(await rows(page), '5', 'the words narrow too');
  await page.keyboard.press('Escape');
  eq(await page.isVisible('.list-menu'), false, 'Escape closes the menu');
  await page.click('.list-clear');
  eq(await listed(page), own, 'all again');
  eq(await page.isVisible('.list-clear'), false, 'nothing left to clear');
});

test('R5.s: "Filter table" reads the filter language; a text that cannot be read keeps the last filter and says why', async (b, fake) => {
  const { page, errors } = await inTable(b, fake, { viewport: { width: 360, height: 780 } });
  fake.change(5, (i) => { i.labels.push('se:parked'); });
  await page.reload();
  await until(async () => (await parkedIn(page)).includes(5), 5000, 'the mark is read: the reload draws the saved state first');
  await page.click('[data-item="2"] > summary button[data-act="comment"]');
  await page.fill('[data-item="2"] .bubble textarea', 'My words');
  await menuOpen(page, 'Filter');
  const type = (text) => page.fill('.list-find', text);
  const why = async () => [await page.isVisible('.list-why'), await page.textContent('.list-why'), await page.getAttribute('.list-find', 'aria-invalid')].join('|');
  await type('group: tpl2');
  eq(await rows(page), '1,5', 'a column by its name');
  eq(await why(), 'false||', 'nothing to explain');
  await type('group: tpl2 and not parked');
  eq(await rows(page), '1', 'and, not, a mark');
  await type('group: tpl2 and not "below the"');
  eq(await rows(page), '1', 'a phrase');
  await type('group: tpl2 and not "below the" or group:');
  eq(await rows(page), '1', 'a text on its way keeps the last filter');
  eq(await why(), 'true|the value after "group:" is missing|true', 'the reason');
  eq(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no sideways scroll');
  const box = async (sel) => page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return [r.top, r.bottom, r.right]; });
  const [field, line] = [await box('.list-find'), await box('.list-why')];
  eq(line[0] >= field[1] && line[2] <= 360, true, 'it stands below the field, in the menu');
  await page.reload();
  await ready(page);
  eq(await rows(page), '1', 'the device keeps the last filter too');
  await menuOpen(page, 'Filter');
  eq(await page.inputValue('.list-find'), 'group: tpl2 and not "below the" or group:', 'and the text');
  await type('state: waiting tenth');
  eq(await rows(page), '3', 'the state, and a word anywhere');
  await type('');
  eq(await why(), 'false||', 'an empty field shows all');
  eq(await page.inputValue('[data-item="2"] .bubble textarea'), 'My words', 'the typed comment is there');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R5.s: the column of the titles is Issue, the one of the numbers Number; the filter finds an issue by both, and by the old name', async (b, fake) => {
  const { page } = await inList(b, fake);
  for (const words of ['issue: 2', 'issue: TPL1.2', 'number: 2', 'ticket: TPL1.2']) {
    await page.evaluate((x) => { const f = document.querySelector('.list-find'); f.value = x; f.dispatchEvent(new Event('input')); }, words);
    eq((await items(page, 'waiting')).join(), '2', words);
  }
  await page.evaluate(() => document.querySelector('.list-menu [aria-label="Properties"] [data-pill="issue"]').click());
  await page.click('[data-sort="issue"]');
  eq(await page.$eval('[data-sort="issue"]', (x) => x.scrollWidth <= x.clientWidth), true, 'its head has room for the arrow');
});

test('R5.s: the menu shows and hides the columns; the title stays', async (b, fake) => {
  const { page } = await inTable(b, fake);
  const cols = () => page.$$eval('.list-col', (l) => l.filter((x) => x.checkVisibility()).map((x) => x.dataset.col).join());
  await pill(page, 'Properties', 'issue');
  eq(await cols(), 'rank,title,shares,group,issue,last', 'a further column');
  eq(await page.textContent('[data-item="2"] [data-col="issue"]'), '#2', 'its cell');
  await pill(page, 'Properties', 'rank');
  await pill(page, 'Properties', 'group');
  eq(await cols(), 'title,shares,issue,last', 'two less');
  eq(await page.isDisabled('[data-pill="title"]'), true, 'the title stays');
  await page.reload();
  await ready(page);
  eq(await cols(), 'title,shares,issue,last', 'kept on the device');
});

test('R5.s: a poll that brings another card keeps the open list of values, the focus in it and the row that is typed in', async (b, fake) => {
  const { page } = await inTable(b, fake, { poll: 150 });
  await valuesOf(page, 'group');
  await page.focus('.filter-values:popover-open [data-value="Forms"]');
  fake.add({ number: 30, title: 'ZZ1.1 New one', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: CALM.replace(/^id: .*$/m, 'id: ZZ1.1') });
  await until(async () => (await page.textContent('[data-field="group"] small')) === '4', 5000, 'the new group');
  eq(await page.evaluate(() => document.activeElement.dataset.value), 'Forms', 'the focus');
  eq(await page.isVisible('.filter-values'), true, 'the open list');
  await page.keyboard.press('Escape');
  await menuShut(page);
  await comment(page, 5, 'Half a sen');
  const same = await page.evaluateHandle(() => document.activeElement);
  for (const n of [1, 5]) fake.change(n, (i) => { i.labels = [...i.labels, 'se:urgent']; });
  await until(async () => (await page.textContent('[data-item="5"] [data-col="rank"]')) === '3', 5000, 'its new rank');
  eq((await listed(page)).slice(0, 7), '[2,1,5,', 'and its new place, after the one that asks the person');
  eq(await page.evaluate((x) => document.activeElement === x && x.value, same), 'Half a sen', 'the focus and the text');
});

test('R5.s: "when we don\'t expand it, we only show the buttons and the percentages and the group"', async (b, fake) => {
  const { page } = await inTable(b, fake);
  const text = (n) => page.$eval('[data-item="' + n + '"]', (d) => d.innerText.replace(/\s+/g, ' ').trim());
  eq(await text(2), '1 ER1.4 Error IDs 0% 50% 50% ER1 Bless Send back Park Comment', 'a card that waits');
  eq(await text(6), '7 ER1.6 In work ER1', 'a card in work');
});

test('R5.s: "we would show all the attributes when we expand it"', async (b, fake) => {
  const { page } = await inTable(b, fake);
  await openItem(page, 2);
  eq(JSON.stringify(await page.$$eval('[data-item="2"] > .attrs dt', (l) => l.map((x) => x.textContent))), '["State","Issue","Repository","Time","Buffer","Dependencies","Last change"]', 'the attributes');
  eq(await attr(page, 2, 'Buffer') + await attr(page, 2, 'Dependencies'), '11', 'what waits on it');
  eq(await attr(page, 6, 'Held by'), 'worker-a', 'who holds it');
});

test('R5.s: a poll draws the attributes of an opened row again, and takes the focus from none', async (b, fake) => {
  const { page } = await inTable(b, fake, { poll: 150 });
  await openItem(page, 2);
  await page.click('[data-item="6"] .fold-btn');
  await page.waitForSelector('[data-item="6"] .attrs dd');  // the row draws them a moment after the tap
  await page.focus('[data-item="2"] .attrs a.num');
  const state = () => page.$eval('[data-item="6"] .attrs dd', (x) => x.textContent);
  eq(await state(), 'building', 'its state');
  fake.change(6, (i) => { i.labels = ['se:package', 'se:iter-2', 'se:design']; });
  await until(async () => (await state()) === 'designing', 5000, 'the new state in the opened row');
  eq(await page.evaluate(() => document.activeElement.className), 'num', 'the focus stays on the link of the other row');
});

// The filter hides a row and never drops it. pick: one group on or off, by the menu.
const pick = async (page, v) => { await pickIn(page, 'group', v); await menuShut(page); };

test('R5.d: a tap on the name of a chapter shows its head, not under what floats at the top: in MVP and in the list, on a phone and wide', async (b, fake) => {
  const long = CALM.replace(/\n## Overview\n/, (x) => x + '\n' + 'A line of the overview.\n\n'.repeat(60));
  assert(long !== CALM, 'a long chapter');
  fake.add(card(1, long));
  for (const viewport of [{ width: 390, height: 700 }, { width: 1280, height: 700 }]) for (const view of ['mvp', 'queues']) {
    const { page, ctx } = await open(b, fake, { viewport, view, poll: 60000 });
    await ready(page);
    if (view === 'queues') await openItem(page, 1);
    const box = view === 'mvp' ? '#sw-body' : '[data-item="1"] .panel';
    await page.waitForSelector(box + ' .chapter');
    await page.click(box + ' .bls a');
    await scrollRests(page);
    const [top, under] = await page.evaluate(([q, bar]) => [document.querySelector(q).getBoundingClientRect().top, document.querySelector(bar).getBoundingClientRect().bottom], [box + ' [data-chapter="Overview"] > summary', view === 'mvp' ? '#sw-bar' : '.list-head']);
    assert(top >= under - 1 && top < under + 60, view + ' at ' + viewport.width + ': the head at ' + top + ', the bar ends at ' + under);
    await ctx.close();
  }
});

test('R5.d: on a phone each text field has 16 px: an iPhone zooms the page for a smaller one, and then it scrolls to the side', async (b, fake) => {
  const { page } = await inList(b, fake, { touch: true, viewport: { width: 390, height: 844 } }, [3]);
  const small = await page.$$eval('textarea, select, input:not([type=checkbox])', (l) => l.map((x) => [x.id || x.className, parseFloat(getComputedStyle(x).fontSize)]).filter(([, px]) => px < 16));
  eq(JSON.stringify(small), '[]', 'fields under 16 px');
});

test('R5.s: each fold of an opened row shows that it folds, as in MVP', async (b, fake) => {
  const { page } = await inList(b, fake, {}, [3]);
  const signs = (box) => page.$$eval(box + ' :is(.chapter, .grey-lines) > summary', (l) => l.map((x) => x.textContent + ': ' + getComputedStyle(x).listStyleType));
  const row = await signs('[data-item="3"] .panel');
  assert(row.length >= 5 && row.every((x) => /: disclosure-(open|closed)$/.test(x)), 'in the row: ' + row.join(', '));
  eq(await page.$eval('[data-item="3"] > summary', (x) => getComputedStyle(x).listStyleType), 'none', 'the row has its own sign');
  eq(await page.$eval('[data-queue="waiting"] > summary', (x) => getComputedStyle(x).listStyleType), 'none', 'and so has a header');
});

test('R5.s: MVP shows its card, whatever the filter of the list', async (b, fake) => {
  seedTable(fake);
  const { page } = await open(b, fake, { poll: 60000, view: 'mvp', storage: { 'se-flow.list': JSON.stringify({ picked: { group: ['Forms'] } }) } });
  await ready(page);
  eq(await page.$eval('#sw-card', (x) => x.dataset.card), '2', 'a card that the kept filter hides');
  await until(async () => (await page.innerText('#sw-body')).includes('Bottom line'), 5000, 'its text');
  await page.click('#tabs [data-tab="queues"]');
  await pick(page, 'TPL2');
  await page.click('#tabs [data-tab="mvp"]');
  await until(async () => (await page.innerText('#sw-body')).includes('Bottom line'), 5000, 'its text after another pick');
});

test('R5.s: an answer goes out though a filter hides its card meanwhile', async (b, fake) => {
  const { page, errors } = await inTable(b, fake);
  const go = fake.hold();
  await page.click('[data-item="1"] > summary button[data-act="bless"]');
  await pick(page, 'Forms');
  go();
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed'), 5000, 'written');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R5.s: a filter keeps what the person typed, also when the write fails meanwhile', async (b, fake) => {
  const { page } = await inTable(b, fake);
  const text = () => page.inputValue('[data-item="1"] .answer-text');
  await comment(page, 1, 'My typed words.');
  await pick(page, 'Forms');
  eq(await page.isVisible('[data-item="1"]'), false, 'hidden');
  await pick(page, 'Forms');
  eq(await text(), 'My typed words.', 'after a filter');
  eq(await page.isVisible('[data-item="1"] .bubble'), true, 'and its box is open as before');
  await openItem(page, 1);
  const go = fake.hold();
  fake.failFn = (r) => (r.method === 'POST' ? { status: 422, body: { message: 'nope' } } : null);
  await page.click('[data-item="1"] > summary button[data-act="send-back"]');
  await pick(page, 'Forms');
  go();
  await until(async () => (await page.textContent('[data-item="1"] .msg')).includes('Not written: nope'), 5000, 'the reason in the row');
  await pick(page, 'Forms');
  eq(await text(), 'My typed words.', 'after a refusal');
});

test('R5.s: the first tap beside the open menu only closes it; the next one counts', async (b, fake) => {
  const { page } = await inTable(b, fake, { viewport: PHONE, touch: true });
  const bless = '[data-item="5"] > summary button[data-act="bless"]';
  await openItem(page, 5);
  await page.tap('[data-item="5"] .fold-btn');
  const beside = async (sel) => {
    await page.tap('.list-options');
    eq(await page.isVisible('.list-menu'), true, 'open');
    await page.tap(sel);
    eq(await page.isVisible('.list-menu'), false, 'closed by the tap on ' + sel);
  };
  await beside(bless);
  await beside('[data-item="5"] .fold-btn');
  await page.waitForTimeout(300);
  eq(await page.$eval('[data-item="5"]', (d) => d.open), false, 'no row opened');
  eq((await listed(page)).includes('5') && writes(fake).length === 0, true, 'nothing answered');
  await page.tap(bless);
  await until(() => fake.issues.get(5).labels.includes('se:input-blessed'), 5000, 'the next tap counts');
  // By the keyboard: the focus that leaves the menu closes it.
  await page.click('.list-options');
  await page.focus('.list-menu .pill');
  await page.focus('[data-sort="title"]');
  eq(await page.isVisible('.list-menu'), false, 'closed when the focus leaves');
});

test('R5.s: no pick moves the open menu; it stays under its button and follows the page', async (b, fake) => {
  for (let n = 11; n <= 40; n++) fake.add({ number: n, title: 'ER1.' + n + ' More' });
  const { page } = await inTable(b, fake, { viewport: PHONE, touch: true });
  const at = () => page.evaluate(() => { const t = document.querySelector('.list-options').getBoundingClientRect(); return [t.top, document.querySelector('.list-menu').getBoundingClientRect().top - t.bottom].map(Math.round).join(); });
  await page.tap('.list-options');
  let before = await at();
  eq(before.split(',')[1], '4', 'under its button');
  await pickIn(page, 'group', 'ER1');
  eq(await at(), before, 'no pick moves anything');
  eq(await page.isVisible('.list-options .funnel'), true, 'the button says that a filter is on');
  await menuShut(page);
  await until(() => page.isVisible('.list-clear'), 3000, 'the sign of the filter shows');
  await page.tap('.list-options');
  before = await at();
  eq(before.split(',')[1], '4', 'under its button again');
  await page.evaluate(() => window.scrollTo(0, 400));
  await until(async () => { const [top, gap] = (await at()).split(','); return top !== before.split(',')[0] && gap === '4'; }, 3000, 'under its button after a scroll');
});

test('R5.s: one comment box at a time; the other one keeps its text', async (b, fake) => {
  const { page } = await inTable(b, fake);
  await comment(page, 1, 'For the first.');
  await comment(page, 3, 'For the third.');
  eq(await page.$$eval('.item', (l) => l.filter((x) => !x.querySelector('.bubble').hidden).map((x) => x.dataset.item).join()), '3', 'one box');
  await page.click('[data-item="1"] > summary button[data-act="comment"]');
  eq(await page.inputValue('[data-item="1"] .answer-text') + await page.inputValue('[data-item="3"] .answer-text'), 'For the first.For the third.', 'both texts');
});

test('R5.s: from 390 to 900 px and above, a title has room, and no cell covers another', async (b, fake) => {
  const { page } = await inTable(b, fake);
  // Three shares of two digits are the widest ones.
  await page.$eval('[data-item="2"] .shares', (x) => { for (const [n, k] of [...x.children].entries()) k.textContent = [57, 29, 14][n] + '%'; });
  for (const width of [360, 390, 480, 600, 601, 700, 768, 900, 901, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const [title, over, side] = await page.$eval('[data-item="2"]', (d) => {
      const box = (s) => d.querySelector(s).getBoundingClientRect();
      return [Math.round(box('.title').width), box('.title').right > box('.flow').left + 1 || box('.shares').right > box('.group').left, document.documentElement.scrollWidth > window.innerWidth];
    });
    eq(JSON.stringify([title >= (width < 390 ? 105 : 135), over, side]), '[true,false,false]', width + ' px: the title has ' + title);
  }
});

test('R5.s: "the dependencies and buffer size are built into the order": with no sort, the card that others wait for comes first', async (b, fake) => {
  const mk = (n, more) => fake.add(Object.assign({ number: n, title: 'AA' + n + ' Card', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY }, more));
  mk(1); mk(2); mk(3);
  fake.add({ number: 4, title: 'AA4 Behind', blockedBy: [3] });
  fake.add({ number: 5, title: 'AA5 Behind', blockedBy: [3] });
  fake.add({ number: 6, title: 'AA6 Behind', blockedBy: [2] });
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  await until(async () => (await listed(page)) === '[3,2,1]', 5000, 'the order');
  assert(!/BUF|DEP/.test(await page.innerText('#queues')), 'and no text says so');
});

test('R5.s: "the time and the repo are not really relevant": no folded row and no header shows them', async (b, fake) => {
  fake.add({ repo: 'acme/obs', number: 1, title: 'OB1 Other', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY });
  const { page } = await inTable(b, fake, { storage: { 'se-flow.repos': 'acme/proj\nacme/obs' } });
  const t = await page.innerText('#queues');
  assert(!/acme|\d ?(min|h)\b/.test(t), 'neither a repository nor a time: ' + t);
});

test('R5.s: "we don\'t want queues and groups": the tabs are MVP, List, Plan and Statistics', async (b, fake) => {
  const { page } = await inTable(b, fake);
  eq(JSON.stringify(await page.$$eval('#tabs [data-tab]', (l) => l.map((x) => x.textContent))), '["MVP","List","Plan","Statistics"]', 'the tabs');
});

test('R5.s: the device keeps the folds, the sort and the filter; a poll changes none of them', async (b, fake) => {
  const { page } = await inTable(b, fake, { poll: 150 });
  await page.click('[data-queue="buffer"] > summary');
  await page.click('[data-queue="blocked"] > summary');
  await page.click('[data-sort="group"]');
  await pickIn(page, 'group', 'ER1');
  await pickIn(page, 'group', 'Forms');
  await menuShut(page);
  const now = () => page.evaluate(() => JSON.stringify([...document.querySelectorAll('#queues > details.queue')].map((d) => [d.dataset.queue, d.open, [...d.querySelectorAll('[data-item]:not([hidden])')].map((x) => x.dataset.item).join()]).concat(document.querySelector('[data-sort="group"]').dataset.dir)));
  const before = await now();
  eq(before, '[["waiting",true,"2,3"],["working",true,"6"],["buffer",false,"7"],["blocked",true,"8"],["problem",false,""],"asc"]', 'what was picked');
  const p0 = await polls(page);
  await until(async () => (await polls(page)) >= p0 + 2, 5000, 'polls');
  eq(await now(), before, 'after two polls');
  await page.reload();
  await ready(page);
  await until(async () => (await now()) === before, 5000, 'after a reload: ' + await now());
});

test('R5.s: with 250 cards on a phone the list has no sideways scroll, and a thumb hits each head and button', async (b, fake) => {
  for (let n = 1; n <= 250; n++) fake.add({ number: n, title: 'GR' + (n % 40) + '.' + n + ' A card with a title that is long enough for a second line on a phone', labels: ['se:package', 'se:iter-2'].concat(n % 5 ? ['se:wait-input'] : []), body: n % 2 ? WI_BODY : INPUT_BODY });
  const { page, errors } = await open(b, fake, { poll: 60000, viewport: PHONE, touch: true });
  await page.waitForSelector('body[data-ready="1"]', { timeout: 20000 });
  await phoneCheck(page, 'the list');
  eq((await page.$$eval('#queues .cell[data-col="rank"]', (l) => l.filter((x) => x.checkVisibility() && x.scrollWidth > x.clientWidth).map((x) => x.textContent))).join(), '', 'no rank is cut, 200 and more neither');
  const small = () => page.$$eval('#queues button, #queues summary', (l) => l.filter((x) => x.checkVisibility()).map((x) => [x.className || x.dataset.sort || x.tagName, x.textContent.slice(0, 20), Math.round(x.getBoundingClientRect().height)]).filter((x) => x[2] < 44).slice(0, 5));
  eq(JSON.stringify(await small()), '[]', 'at least 44 px high');
  const [w, h, gap] = await page.evaluate(() => { const f = document.querySelector('.list-options').getBoundingClientRect(); return [f.width, f.height, f.left - document.querySelector('[data-sort="group"]').getBoundingClientRect().right]; });
  assert(w >= 44 && h >= 44 && gap >= 0, 'the options are a full target of its own beside the sort: ' + [w, h, gap]);
  for (const panel of ['Properties', 'Group / Sort', 'Filter']) {
    await menuOpen(page, panel);
    await phoneCheck(page, panel);
    eq(JSON.stringify(await small()), '[]', panel + ' too');
  }
  await valuesOf(page, 'group');
  eq(JSON.stringify(await small()), '[]', 'the values too');
  await pick(page, 'GR7');
  eq((await items(page, 'waiting')).sort((x, y) => x - y).join(), '7,47,87,127,167,207,247', 'the filter');
  // Every column at once, on the two phones: under the title, and still nothing sideways.
  for (const c of ['status', 'step', 'repo', 'held', 'issue', 'time', 'buffer', 'depends', 'changed']) await pill(page, 'Properties', c);
  await menuShut(page);
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 780 });
    await phoneCheck(page, 'all columns at ' + width);
    assert((await page.innerText('[data-item="7"] .more')).includes('#7'), 'the further columns: ' + await page.innerText('[data-item="7"] .more'));
  }
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

// ---------- Nothing scrolls to the side (SPEC R5.d) ----------
const WIDTHS = [360, 390, 768, 1280, 1848];
// What must be in each drawing, from flow.json: the steps, and the moves as "from to".
const moves = (list) => list.map(([x, y]) => x + ' ' + y).sort();
const GIT = FLOW.transitions.filter((t) => t.git).length;
const DRAWN = {
  'f-life': { nodes: ['new', ...FLOW.states.map((s) => s.id)], edges: moves(FLOW.transitions.flatMap((t) => [].concat(t.from).map((f) => [f, t.to]))) },
  'f-overview': FLOW.procedures.overview, 'f-put': FLOW.procedures.put, 'f-loop': FLOW.procedures.dispatcher, 'f-runner': FLOW.procedures.runner,
  // pull: its role, the four steps of the review, a question for the state and for each filter, and the five ends of the work.
  'f-pull': { count: [2 + 3 + 1 + FLOW.pull.work.filters.length + 4, 4 + 2 * (1 + FLOW.pull.work.filters.length) + 3] },
  'f-git': { count: [2 + 2 * GIT, 1 + 2 * GIT] },
};
// The fonts it is drawn with: a text that just fits in one is too wide in the next. The machine's own; the one of GitHub's
// page job, which has no Inter (DejaVu Sans; Verdana is as wide, where that is missing); and that one, 8 % wider.
const FONTS = { 'its own font': '', 'DejaVu Sans': '100%', 'DejaVu Sans, 8 % wider': '108%' };
test('R1.d: each drawing of the flow page fits every width, stands in the middle, is readable, and holds every step and move; with no dagre too', async (b) => {
  assert(!require('../../src/page/draw.js').wrap('lease ends · tool', 12).some((l) => l.startsWith('·')), 'the dot stays with the part before it');
  // Every fault of every drawing is named at once.
  const faults = [];
  const holds = (c, msg) => { if (!c) faults.push(msg); };
  const same = (x, y, msg) => holds(x === y, msg + ': got ' + JSON.stringify(x) + ', want ' + JSON.stringify(y));
  for (const [font, size] of Object.entries(FONTS)) for (const dagre of [true, false]) {
    // It opens at another width, so that the first width of the list draws anew, with the font.
    const { page, ctx, errors } = await openDocs(b, { width: WIDTHS[0] + 50, height: 900 }, dagre);
    if (size) {
      await page.addStyleTag({ content: '@font-face { font-family: Inter; src: local("DejaVu Sans"), local("Verdana"); size-adjust: ' + size + ' }' });
      assert(await page.evaluate(async () => (await document.fonts.load('13px Inter')).length), 'the font DejaVu Sans or Verdana is not on this machine; expected one; remedy: install fonts-dejavu-core');
    }
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const got = await page.$$eval('#docs svg', (all) => all.map((svg) => {
        const box = svg.getBoundingClientRect(), panel = svg.closest('.panel').getBoundingClientRect();
        const scale = box.width / svg.viewBox.baseVal.width, seen = svg.getBBox();
        const boxes = [...svg.querySelectorAll('.n')].map((n) => ({ id: n.dataset.node, r: n.getBoundingClientRect() }))
          .concat([...svg.querySelectorAll('.lab')].map((n) => ({ id: 'the label ' + n.parentNode.textContent, r: n.getBoundingClientRect() })));
        const over = (p, q) => Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1;
        return {
          id: svg.id, left: box.left - panel.left, right: panel.right - box.right, out: seen.x < -1 || seen.y < -1 || seen.x + seen.width > svg.viewBox.baseVal.width + 1 || seen.y + seen.height > svg.viewBox.baseVal.height + 1,
          small: Math.min(...[...svg.querySelectorAll('text')].map((t) => parseFloat(getComputedStyle(t).fontSize) * scale)),
          nodes: [...svg.querySelectorAll('.n')].map((n) => n.dataset.node), edges: [...svg.querySelectorAll('.e[data-move]')].map((e) => e.dataset.move).sort(),
          // In a tree, a line leaves and reaches a decision on its outline, not in the air beside a tip.
          loose: svg.dataset.by !== 'tree' ? [] : [...svg.querySelectorAll('.e[data-move]')].flatMap((e) => {
            const path = e.querySelector('path'), ends = [path.getPointAtLength(0), path.getPointAtLength(path.getTotalLength())];
            return e.dataset.move.split(' ').filter((id, i) => {
              const tip = svg.querySelector('[data-node="' + id + '"] polygon');
              if (!tip) return false;
              const o = tip.getBBox(), at = Math.abs(ends[i].x - o.x - o.width / 2) / (o.width / 2) + Math.abs(ends[i].y - o.y - o.height / 2) / (o.height / 2);
              return Math.abs(at - 1) > 0.03;
            }).map((id) => e.dataset.move + ' at ' + id);
          }),
          // A word that stands alone in a line of a long text, and a label whose line starts with the dot. From 390 px up a box
          // has the width for its text; only a word as long as the line itself may stand alone.
          alone: [...svg.querySelectorAll('.n')].concat([...svg.querySelectorAll('.lab')].map((l) => l.parentNode)).flatMap((n) => {
            const lines = [...n.querySelectorAll('text:not(.sub)')].map((t) => t.textContent), longest = Math.max(...lines.map((l) => l.length));
            return lines.filter((l) => l.startsWith('·') || (n.dataset.node && lines.length > 2 && !l.includes(' ') && l.length < longest)).map((l) => l + ' in ' + (n.dataset.node || lines.join(' / ')));
          }),
          over: boxes.flatMap((p, i) => boxes.slice(i + 1).filter((q) => over(p.r, q.r)).map((q) => p.id + ' and ' + q.id)),
        };
      }));
      same(got.map((d) => d.id).sort().join(), Object.keys(DRAWN).sort().join(), 'the drawings');
      for (const d of got) {
        const where = d.id + ' at ' + width + ' px in ' + font + (dagre ? '' : ' without dagre') + ': ', want = DRAWN[d.id];
        holds(d.left >= 0 && Math.abs(d.left - d.right) <= 2, where + 'not in the middle: ' + d.left + ' left, ' + d.right + ' right');
        holds(d.small >= 11 - 0.01, where + 'text of ' + d.small + ' px');
        holds(!d.out, where + 'something lies outside the drawing');
        same(d.over.join('; '), '', where + 'boxes or labels that lie over each other');
        same(d.loose.join('; '), '', where + 'lines that miss the outline of a decision');
        if (width >= 390) same(d.alone.join('; '), '', where + 'words that stand alone');
        if (want.count) same(d.nodes.length + ' ' + d.edges.length, want.count.join(' '), where + 'its steps and moves');
        else {
          same(d.nodes.slice().sort().join(), want.nodes.map((n) => n.id || n).sort().join(), where + 'its steps');
          same(d.edges.join(), typeof want.edges[0] === 'string' ? want.edges.join() : moves(want.edges).join(), where + 'its moves');
        }
      }
    }
    same(JSON.stringify(errors), '[]', 'no page errors');
    await ctx.close();
  }
  assert(!faults.length, faults.length + ' faults:\n' + faults.join('\n'));
});

// ---------- Statistics (SPEC R5.e) ----------
const STATS = require('../../src/statistics.js');
const daysAgo = (n) => STATS.dayOf(Date.now() - n * 86400000);
const idOf = (x) => crypto.createHash('sha1').update(x).digest('hex');
// A repository with a commit for each of these: { path: text }, the last one today, or `last` days ago. A path in a folder of one level.
function inGit(fake, commits, last = 0) {
  const texts = new Map(), folders = new Map();
  const list = commits.map((files, i) => {
    const by = { '': [] };
    for (const [path_, text] of Object.entries(files)) {
      const oid = text === '' ? STATS.EMPTY : idOf(text), dir = path_.includes('/') ? path_.split('/')[0] : '';
      texts.set(oid, Buffer.from(text));
      (by[dir] = by[dir] || []).push({ name: path_.split('/').pop(), oid, text: Buffer.from(text) });
    }
    const add = (all) => { const oid = idOf('tree ' + JSON.stringify(all.map((x) => [x.name, x.oid]))); folders.set(oid, all); return oid; };
    for (const dir of Object.keys(by)) if (dir) by[''].push({ name: dir, oid: add(by[dir]), text: null });
    return { sha: idOf('commit ' + i + JSON.stringify(files)), top: add(by['']) };
  });
  fake.git = { commits: list.map(({ sha, top }, i) => ({ sha, top, date: new Date(Date.now() - (commits.length - 1 - i + last) * 86400000).toISOString(), parents: i ? [list[i - 1].sha] : [] })).reverse(), folder: (oid) => folders.get(oid) || null, text: (oid) => texts.get(oid) || null, disk: 47000 };
}
// `days` days: each one line of code and one test more.
const growing = (days) => Array.from({ length: days }, (_, i) => ({ 'src/a.js': 'x\n'.repeat(i + 1), 'test/a.js': "test('x', f);\n".repeat(i + 1), 'README.md': 'r\n' }));
const UPDATE = '#statistics [data-act="update-statistics"]';
const updated = async (page) => { await page.click(UPDATE); await page.waitForSelector(UPDATE + ':not([disabled])'); };
// The numbers that the tab shows: the burn-down, then the charts behind the rows of the lines and the tests, or the number of a row that opens nothing.
const chartsOf = async (page) => {
  const said = (f) => f.textContent.replace(/\s+/g, ' ').trim();
  const burn = await page.$('#statistics .charts > .chart .chart-read'), out = burn ? ['Burn-down: ' + (await burn.$$eval('span', (l) => l.map((x) => x.textContent))).join(' ')] : [];
  for (const name of ['Lines of code', 'Tests']) {
    const row = page.locator('#statistics .row', { has: page.locator('span', { hasText: new RegExp('^' + name + '$') }) });
    if (!await row.count()) continue;
    if (await row.evaluate((x) => x.tagName) !== 'SUMMARY') { out.push(name + ': ' + await row.locator('b').textContent()); continue; }
    if (!await row.evaluate((x) => x.parentNode.open)) await row.click();
    const read = row.locator('xpath=..').locator('.chart-read span').first();
    await read.waitFor();
    out.push(name + ': ' + await read.locator('xpath=..').evaluate(said));
    await row.click();
  }
  return out;
};
const whenOf = (page) => page.textContent('#statistics .when');
// What an update asked, in short.
const askedBy = (r) => (r.path === '/graphql' ? /\{(?:diskUsage )?(?:last:)?issues\(/.test(r.query.graphql) ? 'issues' : /history/.test(r.query.graphql) ? 'commits' : /on (Commit|Tree)/.test(r.query.graphql) ? 'lines' : 'texts' : /\/git\/blobs\//.test(r.path) ? 'blobs' : /\/git\/trees\//.test(r.path) ? 'whole list' : /\/actions\/(.*\/)?runs$/.test(r.path) ? 'runs' : /\/jobs$/.test(r.path) ? 'jobs' : r.query.sort === 'created' && r.query.state === 'all' ? 'whole issues' : '');
const ofStatistics = (fake, from = 0) => fake.log.slice(from).map(askedBy).filter(Boolean);
const DAY = (n = 0) => { const [y, m, d] = daysAgo(n).split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-US', { day: 'numeric', month: 'short' }); };

test('R5.e: Statistics asks GitHub only on the click, shows the last numbers at once after a restart, and then asks only for what is new', async (b, fake) => {
  seedStates(fake);
  fake.change(10, (i) => { i.closed_at = new Date().toISOString(); });
  inGit(fake, growing(3));
  const { page, errors } = await open(b, fake, { poll: 100, view: 'mvp', viewport: PHONE });
  await ready(page);
  const p0 = await polls(page);
  await page.click('#tabs [data-tab="statistics"]');
  await until(async () => (await polls(page)) > p0 + 2, 5000, 'polls go on beside it');
  eq(ofStatistics(fake).length, 0, 'nothing is asked');
  eq(await whenOf(page), 'Not updated yet', 'and it says so');
  await updated(page);
  eq(ofStatistics(fake).join(), 'issues,commits,lines,lines,texts,texts,runs', 'the folders at the top, those below, the tests of today, and some code that tells how GitHub counts');
  const open1 = [...fake.issues.values()].filter((i) => i.state === 'open' && i.labels.includes('se:package')).length;
  eq(JSON.stringify(await chartsOf(page)), JSON.stringify(['Burn-down: Open' + open1 + ' New0 Finished0 Dropped1', 'Lines of code: Code 3Tests 3' + DAY(), 'Tests: 3']), 'the numbers of today');
  assert(/^Last updated /.test(await whenOf(page)), 'when');
  let n0 = fake.log.length;
  await page.reload();
  await ready(page);
  await page.click('#tabs [data-tab="statistics"]');
  await until(async () => (await chartsOf(page)).length === 3, 5000, 'the saved numbers');
  eq(ofStatistics(fake, n0).length, 0, 'with no question');
  await updated(page);
  eq(ofStatistics(fake, n0).join(), 'issues,commits,runs', 'where nothing is new');
  // A new day: a new text of code, and the tests as they were.
  n0 = fake.log.length;
  const old = fake.git, days = growing(3);
  inGit(fake, [...days, { ...days[2], 'src/b.js': 'y\ny\n' }]);
  fake.git.commits.slice(1).forEach((c, i) => { c.sha = old.commits[i].sha; c.parents = old.commits[i].parents; });
  fake.git.commits[0].parents = [old.commits[0].sha];
  await updated(page);
  eq(ofStatistics(fake, n0).join(), 'issues,commits,lines,lines,runs', 'the new day alone, and no text: the tests are as they were');
  const sent = fake.log.slice(n0).filter((r) => askedBy(r) === 'lines').map((r) => (r.query.graphql.match(/object/g) || []).length).join();
  eq(sent, '1,1', 'only the folder that changed');
  eq((await chartsOf(page)).slice(1).join(), 'Lines of code: Code 5Tests 3' + DAY() + ',Tests: 3', 'the new lines');
  eq(fake.log.filter((r) => r.method !== 'GET' && r.path !== '/graphql').length + JSON.stringify(errors), '0[]', 'nothing written, no page errors');
});

test('R5.e: what GraphQL leaves out is asked in smaller parts, then one by one, and a text that is too big comes by itself', async (b, fake) => {
  const files = {};
  for (let i = 0; i < 30; i++) { files['src/a' + i + '.js'] = 'x\n'.repeat(i + 2); files['test/t' + i + '.js'] = "test('" + i + "', f);\n"; }
  files['test/big.js'] = "test('big', f);\n" + 'x'.repeat(600000) + "\ntest('end', f);";
  files['src/blind.js'] = 'q\nq\nq';
  files['src/odd.test.js'] = "test('odd', f);\n";
  const lines = 30 * 2 + 29 * 15 + 3;
  // With the extra line GitHub's count says of the last line without an end that it is none (SPEC R5.e): one less.
  for (const [what, graph, less = 0] of [
    ['no more than four at once', { part: (oid, n, kind) => kind === 'Tree' || n <= 4 }, 1],
    ['a refusal of the whole question', { says: (r) => ((r.query.graphql.match(/object/g) || []).length > 8 ? { data: null, errors: [{ type: 'RESOURCE_LIMITS_EXCEEDED', message: 'Resource limits for this query exceeded.' }] } : null) }, 1],
    ['no lineCount for one', { count: (oid, n) => (oid === idOf('q\nq\nq') ? null : n) }],
    ['no line in one text of code, and a wrong count for one', { count: (oid, n) => (oid === idOf('q\nq\nq') ? 0 : oid === idOf(files['src/odd.test.js']) ? 9 : n) }],
    ['a lineCount without the extra line', { extra: 0 }],
  ]) {
    fake.graph = graph;
    inGit(fake, [files]);
    const { page, ctx } = await open(b, fake, { poll: 60000, view: 'statistics' });
    await ready(page);
    await updated(page);
    assert(/^Last updated /.test(await whenOf(page)), what + ': ' + await whenOf(page));
    eq((await chartsOf(page)).slice(-2).join(), 'Lines of code: Code ' + (lines - less) + 'Tests 34' + DAY() + ',Tests: 33', what);
    await ctx.close();
  }
});

test('R5.e: a click asks no more than 50 texts one by one, says so also after a restart, and the next click goes on', async (b, fake) => {
  inGit(fake, [Object.fromEntries(Array.from({ length: 80 }, (_, i) => ['test/t' + i + '.js', "test('" + i + "', f);\n"]))]);
  fake.graph = { count: () => null };
  const { page } = await open(b, fake, { poll: 60000, view: 'statistics' });
  await ready(page);
  await updated(page);
  eq(await whenOf(page), 'Lines and tests not updated: GitHub does not say how many lines 80 of the files have.', 'that would be too much to read');
  eq(ofStatistics(fake).filter((x) => x === 'texts').length, 0, 'no text is read');
  fake.graph = { part: (oid, n, kind) => kind !== 'Blob' };
  await updated(page);
  const blobs = (from) => ofStatistics(fake, from).filter((x) => x === 'blobs').length;
  const why = 'Lines and tests not updated: more than 50 of the texts did not come; the next click goes on.';
  eq(await whenOf(page) + blobs(0), why + 50, 'it stops');
  assert(ofStatistics(fake).filter((x) => x === 'texts').length < 65, 'and asks GraphQL no more either');
  await page.reload();
  await ready(page);
  await until(async () => (await whenOf(page)) === why, 5000, 'the reason stands after a restart');
  const n0 = fake.log.length;
  await updated(page);
  eq(blobs(n0) + (await chartsOf(page)).pop(), '30Tests: 80', 'the rest');
  assert(/^Last updated /.test(await whenOf(page)), 'and the reason is gone');
});
test('R5.e: a click that sees no text does not guess how GitHub counts; one that gets the objects one by one asks no more than 400 times', async (b, fake) => {
  inGit(fake, [{ 'README.md': 'r\n' }]);
  const { page } = await open(b, fake, { poll: 60000, view: 'statistics' });
  await ready(page);
  await updated(page);
  const next = (files) => {
    const was = fake.git;
    inGit(fake, [files]);
    const { commits: [c], folder } = fake.git;
    fake.git.commits = [{ ...c, parents: [was.commits[0].sha] }, ...was.commits];
    fake.git.folder = (oid) => folder(oid) || was.folder(oid);
  };
  next({ 'README.md': 'r\n', 'src/a.js': 'x\nx\n' });
  await updated(page);
  eq((await chartsOf(page))[0], 'Lines of code: Code 2Tests 0' + DAY(), 'no line too much');
  // 500 texts, never two at once.
  next(Object.fromEntries(Array.from({ length: 500 }, (_, i) => ['test/t' + i + '.js', "test('" + i + "', f);\n"])));
  fake.graph = { part: (oid, n) => n === 1 };
  const n0 = fake.log.length;
  await updated(page);
  eq(await whenOf(page) + ofStatistics(fake, n0).length, 'Lines and tests not updated: this click asked 400 questions, and there are more.401', 'it ends, and the check is asked still');
  await updated(page);
  assert(/^Last updated /.test(await whenOf(page)), 'the next click goes on: ' + await whenOf(page));
  eq((await chartsOf(page)).pop(), 'Tests: 500', 'to the end');
});
test('R5.e: when GraphQL fails, the burn-down stands, one line says why, the old lines and tests end at their day, and the next click goes on', async (b, fake) => {
  seedStates(fake);
  // More code than the page reads as a text.
  inGit(fake, growing(3).map((f, d) => Object.assign(f, ...Array.from({ length: 12 }, (_, i) => ({ ['src/c' + i + '.js']: 'c' + d + '\n'.repeat(i + 1) })))), 2);
  const { page } = await open(b, fake, { poll: 60000, view: 'statistics' });
  await ready(page);
  const why = async (graph, text) => { fake.graph = graph; await updated(page); eq(await whenOf(page), 'Lines and tests not updated: ' + text, 'why'); assert((await chartsOf(page))[0].startsWith('Burn-down: Open'), 'the burn-down stands'); };
  const says = (type, message, on = /./) => ({ says: (r) => (on.test(r.query.graphql) ? { data: { repository: null }, errors: [{ type, message }] } : null) });
  await why(says('FORBIDDEN', 'Resource not accessible by personal access token'), 'the token may not read Contents.');
  eq((await chartsOf(page)).slice(1).join(), 'Lines of code: –,Tests: –', 'nothing was counted');
  await why(says('RATE_LIMITED', 'API rate limit exceeded'), 'GitHub takes no more questions for now (API rate limit exceeded).');
  await why(says('SOMETHING_NEW', "Field 'lineCount' doesn't exist on type 'TreeEntry'", /on Tree/), "GitHub refused the question about the lines (Field 'lineCount' doesn't exist on type 'TreeEntry').");
  await why({ says: (r) => (/history/.test(r.query.graphql) ? { data: { repository: { defaultBranchRef: { target: null } } } } : null) }, 'the main branch came without its history.');
  fake.graph = { count: (oid, n) => n * 3 };
  await updated(page);
  assert(/^Lines and tests not updated: GitHub counts lines in another way \(\d.* more than there are\)\.$/.test(await whenOf(page)), await whenOf(page));
  const n0 = fake.log.length;
  fake.graph = { says: (r) => (/history/.test(r.query.graphql) ? null : { data: null, errors: [{ message: 'Something went wrong while executing your query.' }] }) };
  await updated(page);
  assert(/^Lines and tests not updated: GitHub could not answer the question about the (lines|texts) \(Something went wrong while executing your query\)\.$/.test(await whenOf(page)), await whenOf(page));
  assert(ofStatistics(fake, n0).length < 25, 'it does not ask for ever: ' + ofStatistics(fake, n0).length);
  // What was read stays read.
  fake.graph = {};
  fake.failFn = (r) => (r.path === '/graphql' ? { status: 401, body: { message: 'Bad credentials..' } } : null);
  await updated(page);
  eq(await whenOf(page), 'Lines and tests not updated: GitHub lets no token in (Bad credentials).', 'one full stop');
  fake.failFn = null;
  await updated(page);
  eq((await chartsOf(page))[1], 'Lines of code: Code 81Tests 3' + DAY(), 'then all is there');
  // Later it fails again: the old numbers stay, and say of which day they are.
  await why(says('FORBIDDEN', 'x'), 'the token may not read Contents.');
  eq((await chartsOf(page)).slice(1).join(), 'Lines of code: Code 81Tests 3Last updated ' + DAY(2) + ',Tests: 3', 'the last known day');
  // An issue that lost its label leaves the burn-down; one that cannot be read changes nothing.
  const at = Number(/Open(\d+)/.exec((await chartsOf(page))[0])[1]);
  fake.graph = {};
  fake.change(1, (i) => { i.labels = ['other']; });
  await updated(page);
  assert((await chartsOf(page))[0].includes('Open' + (at - 1) + ' '), 'one less than ' + at + ': ' + (await chartsOf(page))[0]);
  fake.graph = { says: (r) => (/issues\(/.test(r.query.graphql) ? { data: { repository: { issues: { pageInfo: { hasNextPage: false }, nodes: [null] } } } } : null) };
  await updated(page);
  eq(await whenOf(page), 'All is updated, but the issues came the slow way: one of the issues came empty.', 'in words');
  // While GraphQL does not give the issues, REST does.
  fake.graph = says('SOMETHING_NEW', 'no issues', /issues\(/);
  fake.change(2, (i) => { i.labels = ['other']; });
  await updated(page);
  eq(await whenOf(page), 'All is updated, but the issues came the slow way: GitHub refused the question about the issues (no issues).', 'and the page says so');
  assert((await chartsOf(page))[0].includes('Open' + (at - 2) + ' '), 'the numbers are right: ' + (await chartsOf(page))[0]);
  fake.failFn = (r) => (r.query.sort === 'created' ? { status: 502, body: { message: 'boom' } } : null);
  await updated(page);
  eq(await whenOf(page), 'No chart updated: GitHub could not answer the question about the issues (boom).', 'the issues');
});

test('R5.e: a history that was written anew is counted from its start; a repository with no commit has no lines', async (b, fake) => {
  fake.add({ number: 1, title: 'AA1 Mine', created_at: new Date().toISOString() });
  inGit(fake, growing(3));
  const { page } = await open(b, fake, { poll: 60000, view: 'statistics' });
  await ready(page);
  await updated(page);
  const n0 = fake.log.length;
  inGit(fake, growing(2).map((f) => ({ ...f, 'z.js': 'z\n' })));
  await updated(page);
  eq((await chartsOf(page))[1], 'Lines of code: Code 3Tests 2' + DAY(), 'two lines and one, of a file at the top');
  eq(ofStatistics(fake, n0).filter((x) => x === 'lines').length, 2, 'the days, then the folders below that are new');
  eq(await page.$eval('.chart:nth-child(2) path', (x) => (x.getAttribute('d').match(/[ML]/g) || []).length), 2, 'two days');
  fake.git.commits = [];
  const { page: other } = await open(b, fake, { poll: 60000, view: 'statistics' });
  await ready(other);
  await updated(other);
  eq((await chartsOf(other)).slice(1).join(), 'Lines of code: –,Tests: –', 'none');
});

test('R5.e, R5.a: Update never changes which token writes an answer, and says which right a token lacks', async (b, fake) => {
  fake.add(card(1));
  inGit(fake, growing(3));
  fake.tokens['tok-b'] = 'other-person';
  fake.tokens['tok-a'] = 'person';
  const inside = (r) => /graphql|\/git\//.test(r.path);
  const no = { status: 403, body: { message: 'Resource not accessible by personal access token' } };
  fake.failFn = (r) => (inside(r) && /tok-a/.test(r.auth || '') ? no : null);
  const { page } = await open(b, fake, { poll: 60000, view: 'statistics', storage: { 'se-flow.token': '', 'se-flow.tokens': '["tok-a","tok-b"]' } });
  await ready(page);
  const serves = () => page.evaluate(() => localStorage.getItem('se-flow.token-for'));
  const was = await serves();
  assert(/tok-a/.test(was), 'the first one serves: ' + was);
  await updated(page);
  eq((await chartsOf(page))[1], 'Lines of code: Code 3Tests 3' + DAY(), 'the second token reads Git');
  eq(await serves(), was, 'and serves nothing else');
  // GraphQL says it in an answer with the status 200, too.
  fake.failFn = null;
  let asked = 0;
  fake.graph = { says: (r) => { asked += 1; return /tok-a/.test(r.auth) ? { data: { repository: null }, errors: [{ type: 'NOT_FOUND', message: 'Could not resolve to a Repository' }] } : null; } };
  await updated(page);
  assert(/^Last updated/.test(await whenOf(page)) && asked >= 2, 'the next token is asked: ' + await whenOf(page));
  eq(await serves(), was, 'and still serves nothing else');
  fake.graph = {};
  fake.failFn = (r) => (inside(r) ? no : null);
  await updated(page);
  eq(await whenOf(page), 'Lines and tests not updated: the token may not read Contents.', 'which right');
  await page.click('#tabs [data-tab="queues"]');
  await page.click(act(1, 'bless'));
  await until(() => fake.issues.get(1).comments.length === 1, 5000, 'the answer');
  eq(writes(fake).filter((r) => r.path !== '/graphql').every((r) => /tok-a/.test(r.auth)), true, 'with the first token');
});

test('R5.e: Clear cache during an update brings nothing back; another repository shows its own state; a removed one goes', async (b, fake) => {
  fake.add({ repo: 'acme/obs', number: 5, title: 'AA5 Theirs' });
  fake.add({ number: 1, title: 'AA1 Mine' });
  inGit(fake, growing(3));
  const { page } = await open(b, fake, { poll: 60000, view: 'statistics', storage: { 'se-flow.repo': 'acme/proj\nacme/obs' } });
  await ready(page);
  let go; const held = new Promise((r) => { go = r; });
  fake.delayFn = (r) => (r.path === '/graphql' ? held : 0);
  await page.click(UPDATE);
  await until(() => fake.log.some((r) => r.path === '/graphql'), 5000, 'on its way');
  await page.click('#statistics .names button:nth-child(2)');
  eq(await whenOf(page), 'Not updated yet', 'the other one is not read');
  await page.click('#statistics .names button:nth-child(1)');
  assert(/^Reading 0 of \d/.test(await whenOf(page)), 'this one is: ' + await whenOf(page));
  await page.evaluate(() => document.getElementById('s-clear').click());
  go();
  await page.waitForSelector(UPDATE + ':not([disabled])');
  eq((await chartsOf(page)).length + ' ' + await whenOf(page), '0 Not updated yet', 'nothing came back');
  await page.click('#where > summary');
  await page.click('#where [data-remove="acme/proj"]');
  await until(async () => await page.isHidden('#statistics .names'), 5000, 'one repository is left');
  const n0 = fake.log.length;
  await updated(page);
  assert(fake.log.slice(n0).find((r) => askedBy(r) === 'issues').query.graphql.includes('owner:"acme",name:"obs"'), 'and it is the one that is asked');
});

test('R5.e: each repository has its own numbers; a finger on a chart shows its day; Clear cache takes them away', async (b, fake) => {
  const created_at = new Date().toISOString();
  fake.add({ repo: 'acme/obs', number: 5, title: 'AA5 Theirs', created_at });
  fake.add({ number: 1, title: 'AA1 Mine', created_at });
  inGit(fake, growing(5));
  for (const viewport of [PHONE, { width: 360, height: 740 }]) {
    const { page, ctx } = await open(b, fake, { poll: 60000, view: 'statistics', viewport, touch: true, storage: { 'se-flow.repo': 'acme/proj\nacme/obs' } });
    await ready(page);
    await updated(page);
    eq((await chartsOf(page)).length, 3, 'the first one');
    const [tabs, wide] = await page.evaluate(() => [[...document.querySelectorAll('#tabs button')].map((x) => x.getBoundingClientRect().top), document.documentElement.scrollWidth <= innerWidth]);
    eq(new Set(tabs).size + ' ' + wide, '1 true', 'the tabs in one line, no sideways scroll');
    const off = await page.$$eval('.chart svg', (l) => l.map((s) => { const r = s.getBoundingClientRect(); return Math.round(r.left - (innerWidth - r.right)); }));
    eq(off.every((x) => Math.abs(x) <= 1), true, 'in the middle: ' + off);
    const inChart = '#statistics details[open] .chart';
    await page.click('#statistics .row:has-text("Lines of code")');
    await drawn(page);
    const at = await page.$eval(inChart + ' svg', (x) => { x.scrollIntoView({ block: 'center' }); const now = x.getBoundingClientRect(); return [now.left + 50, now.top + 60]; });
    await page.touchscreen.tap(...at);
    eq(await page.textContent(inChart + ' .chart-read'), 'Code 1Tests 1' + DAY(4), 'the first day');
    await page.click('#statistics .names button:nth-child(2)');
    eq((await chartsOf(page)).length + ' ' + await whenOf(page), '0 Not updated yet', 'the other one has none');
    await page.click('#statistics .names button:nth-child(1)');
    await until(async () => ((await chartsOf(page))[1] || '').startsWith('Lines of code: Code 5'), 5000, 'back');
    await page.evaluate(() => document.getElementById('s-clear').click());
    await until(async () => !(await page.$('#statistics .charts > *')), 5000, 'gone');
    await ctx.close();
  }
});

const saved = (page) => page.evaluate(() => new Promise((ok) => { const r = indexedDB.open('se-flow-statistics', 1); r.onsuccess = () => { const q = r.result.transaction('state').objectStore('state').get('acme/proj'); q.onsuccess = () => ok(q.result || null); }; }));
// Git with folders in folders: put({ path: text }) gives the ID of the folder at the top; the rest is what fake.git asks.
function nested() {
  const texts = new Map(), folders = new Map();
  const put = (files) => {
    const kids = new Map(), below = new Map();
    for (const [p, s] of Object.entries(files)) {
      const at = p.indexOf('/'), name = at < 0 ? p : p.slice(0, at);
      if (at >= 0) { if (!below.has(name)) below.set(name, {}); below.get(name)[p.slice(at + 1)] = s; continue; }
      const oid = s === '' ? STATS.EMPTY : idOf('text ' + s);
      if (!texts.has(oid)) texts.set(oid, Buffer.from(s));
      kids.set(name, { name, oid, text: texts.get(oid) });
    }
    for (const [name, inner] of below) kids.set(name, { name, oid: put(inner), text: null });
    const all = [...kids.values()], oid = idOf('tree ' + JSON.stringify(all.map((x) => [x.name, x.oid]).sort()));
    folders.set(oid, all);
    return oid;
  };
  return { put, folder: (oid) => folders.get(oid) || null, text: (oid) => texts.get(oid) || null };
}
// The files of a repository change at random, and clicks fall in between: each day counts as the texts do. RANDOM_HISTORIES: how many.
test('R5.e: random histories, with clicks in between, count as the texts do', async (b, fake) => {
  seedStates(fake);
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const paths = ['a.go', 'a_test.go', 'src/a.go', 'src/a_test.go', 'src/x/a.go', 'src/x/a_test.go', 'lib/x/a.go', 'lib/x/a_test.go', 'test/a.go', 'test/x/a.go', 'src/vendor/a.go', 'src/x/y/b.js', 'test/x/y/b.js', 'README.md', 'src/data.cue', 'test/data.cue', 'spec/x/a.go'];
  const some = (n, make) => Array.from({ length: n }, make).join('');
  const textOf = () => some(rnd(4), () => 'x' + rnd(2) + '\n') + some(rnd(3), () => (rnd(2) ? 'func TestA(t *testing.T) {}\n' : "test('x', f);\n"));
  const begins = { go: /^func Test/, js: /^test\(/ };
  const countOf = (files) => {
    const sum = { lines: 0, testLines: 0, tests: 0 };
    for (const [p, s] of Object.entries(files)) {
      if (/\.md$|(^|\/)vendor\//.test(p)) continue;
      const lines = s.split('\n').slice(0, -1), isTest = /(^|\/)(test|spec)\/|_test\.go$/.test(p), begin = begins[p.split('.').pop()];
      sum[isTest ? 'testLines' : 'lines'] += lines.length;
      if (isTest && begin) sum.tests += lines.filter((l) => begin.test(l)).length;
    }
    return sum;
  };
  const { put, folder, text } = nested();
  const { page } = await open(b, fake, { poll: 60000, view: 'statistics' });
  await ready(page);
  const wrong = [], DAYS = 6;
  let checked = 0;
  for (let h = 0; h < Number(process.env.RANDOM_HISTORIES || 20); h++) {
    await page.evaluate(() => document.getElementById('s-clear').click());
    await page.waitForFunction(() => !document.querySelector('.chart'));
    let files = {};
    const commits = [], want = {};
    for (let d = 0; d < DAYS; d++) for (let k = 0, n = 1 + rnd(2); k < n; k++) {
      files = { ...files };
      for (let i = 0, m = 1 + rnd(3); i < m; i++) {
        const p = paths[rnd(paths.length)], act = rnd(6), there = Object.keys(files);
        if (act === 0) delete files[p]; else if (act === 1 && there.length) files[p] = files[there[rnd(there.length)]]; else files[p] = textOf();
      }
      const date = new Date(Date.now() - (DAYS - 1 - d) * 86400000 - (k ? 0 : 1000)).toISOString();
      commits.unshift({ sha: idOf(h + ' ' + commits.length + JSON.stringify(files)), top: put(files), date, parents: commits.length ? [commits[0].sha] : [] });
      want[STATS.dayOf(date)] = countOf(files);
      if (rnd(3) !== 0 && d < DAYS - 1) continue;
      fake.git = { commits: commits.slice(), folder, text };
      await updated(page);
      const { points } = await saved(page);
      for (const p of points) {
        const x = want[p.day];
        checked += 1;
        if (p.lines !== x.lines || p.testLines !== x.testLines || (p.tests != null && p.tests !== x.tests)) wrong.push(`history ${h}: ${JSON.stringify(p)}, want ${JSON.stringify(x)}`);
      }
    }
  }
  eq(wrong.slice(0, 3).join('; '), '', `each of ${checked} days`);
  assert(checked > 50, 'days were checked: ' + checked);
});

// Runs of a check on the main branch, newest first: [days ago, minutes, conclusion], each at 6 in the morning.
const runsOf = (list, workflow = 9) => list.map(([ago, minutes, conclusion = 'success'], i) => {
  const start = Date.parse(daysAgo(ago)) + 6 * 3600000 - i * 1000, time = (m) => new Date(start + m * 60000).toISOString();
  return { id: workflow * 1000 + i, workflow_id: workflow, event: 'push', status: 'completed', conclusion, created_at: time(0), run_started_at: time(0), updated_at: time(minutes),
    jobs: [['tests on a machine', minutes], ['build', minutes / 2], ['say so', 0.2]].map(([name, m]) => ({ name, started_at: time(0), completed_at: time(m), html_url: 'https://github.com/acme/proj/actions/runs/' + i + '/job/' + name.length })) };
});
// A plan of 14 days: 40 issues at first, and each day one new and three with their yes; and what waits for whom today.
function seedPace(fake) {
  const time = (ago) => new Date(Date.parse(daysAgo(ago)) + 3 * 3600000).toISOString();
  let n = 100;
  const add = (from, to, labels = []) => fake.add({ number: n += 1, title: 'AA' + n + ' One', state: to == null ? 'open' : 'closed', labels: ['se:package', ...labels], created_at: time(from), closed_at: to == null ? null : time(to), state_reason: to == null ? null : 'completed' });
  for (let i = 0; i < 36; i += 1) add(13, 12 - Math.floor(i / 3), ['se:output-blessed']);
  for (let d = 12; d > 0; d -= 1) add(d, null);
  add(5, 2); add(13, null, ['se:wait-input']); add(13, null, ['se:wait-output', 'se:parked']); add(13, null, ['se:build']); add(13, null, ['se:with-person']);
  add(1, null, ['se:backlog']); add(1, null, ['se:backlog']);
}
const rowsOf = (page) => page.$$eval('#statistics .stats .row', (l) => l.map((x) => x.querySelector('span').textContent + ' ' + x.querySelector('b').textContent).join('; '));

test('R5.e: the tab says when we arrive, whose turn it is and when to clean up; a tap on a row opens its chart and asks nothing', async (b, fake) => {
  seedPace(fake);
  inGit(fake, growing(6));
  fake.runs = [...runsOf([[0, 32], [0, 9, 'failure'], [1, 21], [2, 3, 'cancelled'], [3, 3], [5, 2], [6, 2], [7, 2]]), ...runsOf([[0, 1], [1, 1]], 8)];
  const { page, errors } = await open(b, fake, { poll: 60000, view: 'statistics', viewport: PHONE });
  await ready(page);
  await updated(page);
  assert(/^Last updated /.test(await whenOf(page)), await whenOf(page));
  const head = await page.textContent('.arrive');
  eq(head, DAY(-6) + ' to ' + DAY(-8), '16 at 3 a day, and at 2');
  eq(await page.$$eval('.pace span', (l) => l.map((x) => x.textContent).join()), '16Open,1New a day,3Finished a day', 'and the pace');
  eq(await rowsOf(page), 'Waiting for you 2; Ready for agents 12; Backlog 2; Check time 32 min; Lines of code 6; Size 46 MB; Tests 6', 'the rows');
  eq(ofStatistics(fake).filter((x) => /runs|jobs/.test(x)).join(), 'runs,runs,jobs', 'the workflow that takes the longest, its runs, the jobs of its newest green one');
  let n0 = fake.log.length;
  await page.click('#statistics .due');
  const row = '#statistics details[open]';
  await page.waitForSelector(row + ' svg.spark + b');
  await drawn(page);
  eq(await page.$$eval(row + ' li', (l) => l.map((x) => x.textContent).join()), 'tests on a machine32 min,build16 min,Red runs1 of the last 7', 'the sign opens the check: its jobs, and the red runs');
  assert(/^Minutes 32/.test(await page.textContent(row + ' .chart-read')), 'and its chart');
  await page.click('#statistics .row:has-text("Lines of code")');
  await drawn(page);
  eq(await page.$$eval('#statistics details[open] summary span', (l) => l.map((x) => x.textContent).join()), 'Lines of code', 'one row is open at a time');
  eq(await page.getAttribute(row + ' li a', 'href'), 'https://github.com/acme/proj/blob/HEAD/src/a.js', 'the biggest file');
  eq(ofStatistics(fake, n0).length, 0, 'no tap asks');
  await updated(page);
  eq(await page.textContent(row + ' summary span'), 'Lines of code', 'the open row stays open');
  eq(ofStatistics(fake, n0).join(), 'issues,commits,runs', 'within the hour');
  eq(await page.getAttribute('#statistics a.row', 'href'), 'https://github.com/acme/proj/issues?q=' + encodeURIComponent('is:issue is:open label:se:package label:se:backlog'), 'the backlog at GitHub');
  await page.click('#statistics .row:has-text("Waiting for you")');
  eq(await page.isVisible('#view-queues') + ' ' + await page.isVisible('#statistics'), 'true false', 'the list');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R5.e: Size is what GitHub says the repository takes; its row asks once for the largest folders and files of a commit, and a click asks nothing more for it', async (b, fake) => {
  const files = { 'src/a.js': 'x\n'.repeat(3 * 1024 * 1024), 'src/b.js': 'y\n', 'docs/pic.png': 'z'.repeat(1258291), 'README.md': 'r\n' };
  inGit(fake, [files]);
  const { page } = await open(b, fake, { poll: 60000, view: 'statistics', viewport: PHONE });
  await ready(page);
  await updated(page);
  eq(ofStatistics(fake).includes('whole list'), false, 'a click asks for no list');
  const row = page.locator('#statistics details', { hasText: 'Size' }), items = () => row.locator('li').evaluateAll((l) => l.map((x) => [...x.children].map((y) => y.textContent).join(' ')).join());
  eq(await row.locator('summary b').textContent(), '46 MB', 'the number of GitHub');
  // GitHub does not answer: the number stays, and the next tap asks again.
  fake.failFn = (r) => (/git\/trees/.test(r.path) ? { status: 403, body: { message: 'Resource not accessible by personal access token' } } : null);
  const was = await page.evaluate(() => localStorage.getItem('se-flow.token-for'));
  await row.locator('summary').click();
  await until(() => ofStatistics(fake).includes('whole list'), 5000, 'it is asked');
  await drawn(page);
  eq(await items() + (await page.evaluate(() => localStorage.getItem('se-flow.token-for')) === was), 'Files on main –true', 'and the token keeps its place');
  fake.failFn = null;
  await row.locator('summary').click();
  await row.locator('summary').click();
  const all = 'Files on main 7.2 MB,src 6 MB,docs 1.2 MB,a.js 6 MB,pic.png 1.2 MB,README.md 1 KB,b.js 1 KB';
  await until(async () => (await items()).split(',').sort().join() === all.split(',').sort().join(), 5000, 'the list: ' + await items());
  eq(await row.locator('li a').first().getAttribute('href'), 'https://github.com/acme/proj/tree/HEAD/src', 'with a link');
  const n0 = fake.log.length;
  await page.reload();
  await ready(page);
  await row.locator('summary').click();
  await until(async () => (await items()).startsWith('Files on main 7.2 MB'), 5000, 'kept on the device');
  eq(ofStatistics(fake, n0).length, 0, 'and not asked again');
  // Where GraphQL gives no issues, REST gives the size with them.
  fake.git.disk = 700;
  fake.graph = { says: (r) => (/issues\(/.test(r.query.graphql) ? { data: { repository: null }, errors: [{ message: 'x' }] } : null) };
  await updated(page);
  eq(await row.locator('summary b').textContent(), '700 KB', 'the number of today');
});

test('R5.e: a tap on "Waiting for you" opens the list as its tab does, and the list reads what its rows need', async (b, fake) => {
  fake.add({ number: 1, title: 'AA1 First' });
  fake.add({ number: 2, title: 'AA2 Blessed', labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: INPUT_BODY, blockedBy: [1], comments: [{ body: answer('input', 'bless', INPUT_BODY) }] });
  inGit(fake, growing(1));
  const { page } = await open(b, fake, { poll: 60000, view: 'statistics' });
  await ready(page);
  await updated(page);
  const reads = () => fake.log.map((r) => r.path.split('/issues/')[1]).filter(Boolean).join();
  eq(reads(), '', 'nothing is read beside Statistics');
  await page.click('#statistics .row:has-text("Waiting for you")');
  await until(() => /2\/comments/.test(reads()) && /2\/dependencies/.test(reads()), 5000, 'the comments and the blockers');
});

test('R5.e: the runs of a public repository come without the token where it may not read them; a list of files that is cut off is asked once', async (b, fake) => {
  seedPace(fake);
  inGit(fake, growing(2));
  fake.runs = runsOf([[0, 4], [1, 3]]);
  fake.open = true;
  fake.graph = { main: 'a-very-long-name-of-a-branch-without-a-place-to-break-it-anywhere' };
  fake.failFn = (r) => (/actions/.test(r.path) && r.auth ? { status: 403, body: { message: 'Resource not accessible by personal access token' } } : null);
  const { page } = await open(b, fake, { poll: 60000, view: 'statistics', viewport: { width: 320, height: 740 } });
  await ready(page);
  await updated(page);
  assert(/^Last updated/.test(await whenOf(page)), await whenOf(page));
  assert((await rowsOf(page)).includes('Check time 4 min'), await rowsOf(page));
  fake.cut = true;
  const size = page.locator('#statistics summary', { hasText: 'Size' }), lists = () => ofStatistics(fake).filter((x) => x === 'whole list').length;
  let go; const held = new Promise((ok) => { go = ok; });
  fake.delayFn = (r) => (/git\/trees/.test(r.path) ? held : 0);
  await size.click();
  await until(() => lists() === 1, 5000, 'it is asked');
  await updated(page);
  go();
  await drawn(page);
  eq(JSON.stringify(await sideways(page)), '[]', 'a long name of the branch breaks');
  await until(() => page.evaluate(() => new Promise((ok) => { const r = indexedDB.open('se-flow-statistics', 1); r.onsuccess = () => { const q = r.result.transaction('state').objectStore('state').get('acme/proj'); q.onsuccess = () => ok(!!(q.result.heavy || {}).cut); }; })), 5000, 'kept for the commit, also where an update ended first');
  for (let i = 0; i < 2; i += 1) { await size.click(); await drawn(page); }
  eq(lists() + ' ' + await page.locator('#statistics details[open] li').count(), '1 1', 'and not again');
});

test('R5.e, R5.a: a token that may not read Actions keeps its place and all other numbers; the old check time stays, and one that is found anew comes back', async (b, fake) => {
  seedPace(fake);
  inGit(fake, growing(2));
  fake.runs = runsOf([[0, 4], [1, 3]]);
  const { page } = await open(b, fake, { poll: 60000, view: 'statistics' });
  await ready(page);
  const serves = () => page.evaluate(() => localStorage.getItem('se-flow.token-for'));
  const was = await serves();
  fake.failFn = (r) => (/actions/.test(r.path) ? { status: 403, body: { message: 'Resource not accessible by personal access token' } } : null);
  await updated(page);
  eq(await whenOf(page), 'Check time not updated: the token may not read Actions.', 'why');
  assert(was && await serves() === was, 'the token serves the repository still');
  eq(await rowsOf(page), 'Waiting for you 2; Ready for agents 12; Backlog 2; Lines of code 2; Size 46 MB; Tests 2', 'all but the check');
  fake.failFn = null;
  await updated(page);
  assert((await rowsOf(page)).includes('Check time 4 min'), await rowsOf(page));
  eq(await page.$('#statistics .due'), null, 'nothing is due, and nothing says so');
  // Everything fails but the issues: one line, each cause with what it holds up, and the numbers of before.
  fake.failFn = (r) => (/actions|\/repos\/acme\/proj$/.test(r.path) ? { status: 502, body: { message: 'boom' } } : null);
  fake.graph = { says: (r) => (/history/.test(r.query.graphql) ? { data: { repository: null }, errors: [{ type: 'FORBIDDEN', message: 'x' }] } : null) };
  await updated(page);
  eq(await whenOf(page), 'Lines and tests not updated: the token may not read Contents. Check time not updated: GitHub could not answer the question about the check (boom).', 'one line');
  assert((await rowsOf(page)).includes('Check time 4 min; Lines of code 2'), await rowsOf(page));
  // The workflow is gone: the one that took its place is found. It has no green run yet.
  fake.failFn = null;
  fake.graph = {};
  fake.runs = runsOf([[0, 7, 'failure']], 5);
  await updated(page);
  assert((await rowsOf(page)).includes('Check time –'), await whenOf(page) + ': ' + await rowsOf(page));
  await page.click('#statistics .row:has-text("Check time")');
  eq(await page.textContent('#statistics details[open] ul'), 'Red runs1 of the last 1', 'only the red one');
});

test('R5.e: Statistics fits a phone of 320 px with each row open, in light and dark; the burn-down keeps to its last 42 days, and old numbers are grey', async (b, fake) => {
  seedPace(fake);
  fake.add({ number: 90, title: 'AA90 Old', labels: ['se:package'], created_at: new Date(Date.now() - 80 * 86400000).toISOString() });
  inGit(fake, growing(6));
  fake.runs = runsOf([[0, 32], [1, 21], [3, 3], [5, 2], [6, 2], [7, 2]]);
  const { page } = await open(b, fake, { poll: 60000, view: 'statistics' });
  await ready(page);
  await updated(page);
  for (const scheme of ['light', 'dark']) for (const width of [320, 360]) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width, height: 740 });
    for (const name of ['Check time', 'Lines of code', 'Size', 'Tests', 'Tests']) {
      const s = page.locator('#statistics summary.row', { hasText: name });
      if (await s.count()) await s.click();
      await drawn(page);
      eq(JSON.stringify(await sideways(page)), '[]', scheme + ' ' + width + ' ' + name);
    }
  }
  eq(await page.$eval('#statistics .charts > .chart path', (x) => x.getAttribute('d').match(/[ML]/g).length), 42, 'days');
  assert(await page.$eval('.arrive', (x) => !x.classList.contains('old')), 'fresh');
  await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 8 * 86400000; document.querySelector('#tabs [data-tab="plan"]').click(); document.querySelector('#tabs [data-tab="statistics"]').click(); });
  await until(() => page.$eval('.arrive', (x) => x.classList.contains('old')), 5000, 'older than a week');
});

// A repository of SE's size on 27 December 2026: 435 issues in the plan, 144 of them open; 1240 commits on main on 16 days; 249 folders, 1510
// files, of them 600 tests with 4.9 MB, one of these 1.3 MB; and pictures, which have no number of lines.
const PICTURE = 'P\0NG';
let seGit = null;
function seedSE(fake) {
  for (let i = 0; i < 435; i += 1) {
    const shut = i < 291, time = (ago) => new Date(Date.parse(daysAgo(ago)) + 3600000 + i * 1000).toISOString();
    fake.add({ number: i + 1, title: 'AA' + (i + 1) + ' One', state: shut ? 'closed' : 'open', labels: ['se:package', shut ? 'se:output-blessed' : 'se:build'], created_at: time(16 - (i % 5)), closed_at: shut ? time(1 + (i % 10)) : null, state_reason: shut ? 'completed' : null });
  }
  seGit = seGit || (() => {
    const git = nested(), files = {}, commits = [], line = "test('x', f);\n";
    const dirs = Array.from({ length: 248 }, (_, i) => (i < 8 ? (i < 4 ? 'src/m' : 'test/m') + i : (i % 2 ? 'src/m' : 'test/m') + (i % 2 ? i % 4 : 4 + (i % 4)) + '/d' + i));
    const of = (kind) => dirs.filter((d) => d.startsWith(kind));
    for (let i = 0; i < 599; i += 1) files[of('test')[i % of('test').length] + '/t' + i + '.js'] = '// ' + i + '\n' + line.repeat(430);
    files['test/m4/big.js'] = line.repeat(Math.ceil(1.3e6 / line.length));
    for (let i = 0; i < 890; i += 1) files[of('src')[i % of('src').length] + '/a' + i + '.js'] = 'x' + i + '\n'.repeat(1 + (i % 90));
    for (let i = 0; i < 20; i += 1) files['src/m0/p' + i + '.png'] = PICTURE + i;
    for (let d = 0; d < 16; d += 1) {
      files['src/m1/a1.js'] = 'day\n'.repeat(d + 1);
      const top = git.put(files);
      for (let k = 0; k < (d < 15 ? 77 : 85); k += 1) commits.unshift({ sha: idOf(d + ' commit ' + k), top, date: new Date(Date.parse(daysAgo(15 - d)) + k * 1000).toISOString(), parents: commits.length ? [commits[0].sha] : [] });
    }
    const tests = Object.entries(files).filter(([p]) => STATS.hasTests(p)), count = (oid) => { const l = git.folder(oid); return l.filter((x) => x.text == null).reduce((n, x) => n + count(x.oid), 1); };
    eq([commits.length, Object.keys(files).length, tests.length, count(commits[0].top), Math.round(tests.reduce((n, [, s]) => n + s.length, 0) / 1e5) / 10].join(), '1240,1510,600,251,4.9', 'the size of SE, with src and test');
    return { commits, folder: git.folder, text: git.text, disk: 90000 };
  })();
  fake.git = { ...seGit };
}
const noLines = (oid, n) => (seGit.text(oid).includes(0) ? null : n);
// The burn-down stands on the screen and in the store, while the click still reads.
async function burnStands(page, open_, what) {
  await until(async () => (await chartsOf(page))[0].startsWith('Burn-down: Open' + open_ + ' '), 8000, what + ': on the screen');
  const s = await until(async () => { const x = await saved(page); return x && STATS.burnDown(x.issues, STATS.dayOf(x.at)).pop().open === open_ && x; }, 5000, what + ': in the store');
  assert(/^Reading \d+ of \d+$/.test(await whenOf(page)), what + ': the click still reads: ' + await whenOf(page));
  return s;
}
const plain = (text) => assert(!/GraphQL|network|undefined|null/.test(text), 'in plain words: ' + text);
const held = () => { let go; const until_ = new Promise((ok) => { go = ok; }); return { until: until_, go }; };

for (const [name, graph, slow, last] of [
  ['refuses every question', { says: () => ({ data: null, errors: [{ message: 'Something went wrong while executing your query.' }] }) }, (r) => r.path === '/repos/acme/proj' || /actions/.test(r.path), /^Lines and tests not updated: GitHub could not answer the question about the commits \(Something went wrong while executing your query\)\.$/],
  ['answers in part', { part: (oid, n, kind) => kind === 'Commit' || n <= 8 }, (r) => /git\/blobs/.test(r.path), /^Last updated /],
]) {
  test('R5.e: a repository of the size of SE, and a GraphQL that ' + name + ': the burn-down is on the screen and in the store before the parts after the issues, and a page that closes keeps it', async (b, fake) => {
    seedSE(fake);
    fake.graph = { ...graph, count: noLines };
    fake.runs = runsOf([[0, 4], [1, 3]]);
    let wait = held();
    fake.delayFn = (r) => (slow(r) ? wait.until : 0);
    const { page, errors } = await open(b, fake, { poll: 600000, view: 'statistics' });
    await ready(page);
    await page.click(UPDATE);
    const first = await burnStands(page, 144, 'the first click');
    eq(first.last + ' ' + first.points.length + ' ' + first.check.at, 'undefined 0 undefined', 'and what is not read is not said to be');
    // The page closes in the middle.
    await page.reload();
    await ready(page);
    await until(async () => (await chartsOf(page))[0].startsWith('Burn-down: Open144 '), 5000, 'after a restart');
    assert(/ines, tests and check time not updated: the last update did not end\.$/.test(await whenOf(page)), 'and why the others are not there: ' + await whenOf(page));
    wait.go();
    wait = { until: 0 };
    fake.change(435, (i) => { i.state = 'closed'; i.closed_at = new Date().toISOString(); i.state_reason = 'completed'; });
    await page.click(UPDATE);
    await page.waitForSelector(UPDATE + ':not([disabled])', { timeout: 30000 });
    assert(last.test(await whenOf(page)), 'at the end: ' + await whenOf(page));
    plain(await whenOf(page));
    await page.setViewportSize({ width: 320, height: 740 });
    await drawn(page);
    eq(JSON.stringify(await sideways(page)) + (await page.$eval(UPDATE, (x) => x.getBoundingClientRect().height) < 45), '[]true', 'a long line leaves the button whole');
    assert((await chartsOf(page))[0].startsWith('Burn-down: Open143 '), 'the next click reads what changed');
    const s = await saved(page);
    eq(s.points.length + ' ' + s.check.runs.length, (name === 'answers in part' ? 16 : 0) + ' 2', 'and all that was left out');
    if (name === 'answers in part') eq(s.points[15].tests + ' ' + s.last, 599 * 430 + Math.ceil(1.3e6 / 14) + ' ' + fake.git.commits[0].sha, 'each test, to the newest commit');
    eq(JSON.stringify(errors), '[]', 'no page errors');
  });
}

test('R5.e: a repository of the size of SE, and a GraphQL that never answers: the burn-down is on the screen and in the store, also where it does not even give the issues', async (b, fake) => {
  seedSE(fake);
  fake.runs = runsOf([[0, 4], [1, 3]]);
  const never = held();
  for (const all of [false, true]) {
    fake.graph = { says: (r) => (all || askedBy(r) !== 'issues' ? never.until : null) };
    // The minute that the page waits lasts until the test ends it.
    const { page, ctx } = await open(b, fake, { poll: 600000, view: 'statistics', init: () => { const { setTimeout } = window; window.late = []; window.setTimeout = (fn, ms, ...x) => (ms === 60000 ? (window.late.push(fn), setTimeout(() => {}, 0)) : setTimeout(fn, ms, ...x)); } });
    const minute = () => page.evaluate(() => window.late.splice(0).forEach((f) => f()));
    await ready(page);
    const asked = (what) => until(() => ofStatistics(fake, n0).includes(what), 5000, what);
    const n0 = fake.log.length;
    await page.click(UPDATE);
    if (all) { await asked('issues'); await minute(); }
    await asked('commits');
    await burnStands(page, 144, all ? 'by REST' : 'by GraphQL');
    await minute();
    await page.waitForSelector(UPDATE + ':not([disabled])');
    eq(await whenOf(page), 'Lines and tests not updated: GitHub gave no answer in a minute.', 'what is old, and why');
    assert((await chartsOf(page))[0].startsWith('Burn-down: Open144 ') && (await rowsOf(page)).includes('Check time 4 min'), 'the burn-down and the check stand');
    await ctx.close();
  }
  never.go();
});

test('R5.e: a click that is cut off after the issues changes no other number, and the next one reads on from the last whole one', async (b, fake) => {
  seedPace(fake);
  inGit(fake, growing(3), 1);
  fake.runs = runsOf([[1, 4], [2, 3]]);
  const { page } = await open(b, fake, { poll: 600000, view: 'statistics' });
  await ready(page);
  await updated(page);
  const was = await saved(page), old = fake.git;
  inGit(fake, [...growing(3), growing(4)[3]]);
  fake.git.commits.slice(1).forEach((c, i) => { c.sha = old.commits[i].sha; c.parents = old.commits[i].parents; });
  fake.git.commits[0].parents = [old.commits[0].sha];
  fake.add({ number: 300, title: 'AA300 New', created_at: new Date().toISOString() });
  let wait = held();
  fake.graph = { says: (r) => (askedBy(r) === 'commits' ? wait.until : null) };
  await page.click(UPDATE);
  const mid = await burnStands(page, 17, 'the second click');
  const of = (s) => JSON.stringify([s.points, s.last, s.folders, s.tests, s.check, s.anew]);
  eq(of(mid), of(was), 'the lines, the tests, the check and the day of the whole read are as they were');
  assert(mid.since > was.since, 'the issues are newer');
  // The list of Size comes while the click reads: it stays.
  await page.click('#statistics summary:has-text("Size")');
  await until(async () => (await saved(page)).heavy, 5000, 'the list of the files');
  wait.go();
  await page.waitForSelector(UPDATE + ':not([disabled])');
  eq((await saved(page)).points.length, 4, 'the new day');
  // The check never ends: the lines are kept, too.
  wait = held();
  fake.graph = {};
  fake.delayFn = (r) => (/actions/.test(r.path) ? wait.until : 0);
  fake.change(300, (i) => { i.labels = ['other']; });
  await page.click(UPDATE);
  await burnStands(page, 16, 'the third click');
  await until(() => ofStatistics(fake).filter((x) => x === 'runs').length > 3, 5000, 'the runs are asked');
  await page.reload();
  await ready(page);
  await until(async () => (await whenOf(page)) === 'Check time not updated: the last update did not end.', 5000, 'the check alone is old');
  const s = await saved(page);
  eq(s.points.length + ' ' + !!s.heavy, '4 true', 'the lines and the list stand');
  wait.go();
});

test('R5.e: Clear cache after the burn-down stands takes it away for good; another repository that is looked at meanwhile keeps its own state', async (b, fake) => {
  fake.add({ repo: 'acme/obs', number: 5, title: 'AA5 Theirs' });
  fake.add({ number: 1, title: 'AA1 Mine' });
  inGit(fake, growing(3));
  const { page } = await open(b, fake, { poll: 600000, view: 'statistics', storage: { 'se-flow.repo': 'acme/proj\nacme/obs' } });
  await ready(page);
  for (const clear of [false, true]) {
    const issues = held(), rest_ = held(), n0 = fake.log.length;
    fake.graph = { says: (r) => (askedBy(r) === 'issues' ? issues.until : rest_.until) };
    await page.click(UPDATE);
    await until(() => ofStatistics(fake, n0).includes('issues'), 5000, 'on its way');
    await page.click('#statistics .names button:nth-child(2)');
    issues.go();
    await until(() => ofStatistics(fake, n0).includes('commits'), 5000, 'the issues are there');
    eq((await chartsOf(page)).length + ' ' + await whenOf(page), '0 Not updated yet', 'the other one shows nothing of it');
    await page.click('#statistics .names button:nth-child(1)');
    await burnStands(page, 1, 'back at the first one');
    if (clear) {
      await page.evaluate(() => document.getElementById('s-clear').click());
      await until(async () => !(await page.$('#statistics .charts > *')), 5000, 'gone');
    }
    rest_.go();
    await page.waitForSelector(UPDATE + ':not([disabled])');
    if (!clear) { eq((await chartsOf(page)).length, 3, 'all is there'); continue; }
    eq((await chartsOf(page)).length + ' ' + await whenOf(page) + ' ' + JSON.stringify(await saved(page)), '0 Not updated yet null', 'nothing came back, on the screen or in the store');
  }
});

// Every place on the page that needs a sideways scroll, or that is cut or lies outside at the side.
const sideways = (page) => page.evaluate(() => {
  const name = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + [...e.classList].map((c) => '.' + c).join('');
  const out = [], named = [], root = document.documentElement;
  const say = (e, text) => { named.push(e); out.push(text); };
  if (root.scrollWidth > root.clientWidth) out.push('the page: ' + root.scrollWidth + ' px');
  for (const e of document.body.querySelectorAll('*')) {
    if (e.closest('svg') !== null && e.tagName !== 'svg') continue;
    // A place is named once: what lies inside it follows from it.
    if (named.some((n) => n.contains(e))) continue;
    if (!e.checkVisibility({ visibilityProperty: true })) continue;
    const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    if (!r.width || !r.height) continue;
    const where = (e.parentElement.closest('[id],[class]') ? name(e.parentElement.closest('[id],[class]')) + ' > ' : '') + name(e);
    if (e.scrollWidth > e.clientWidth + 1 && cs.overflowX !== 'visible' && cs.textOverflow !== 'ellipsis') say(e, where + ': ' + e.scrollWidth + ' px in ' + e.clientWidth);
    else if ((r.right > root.clientWidth + 1 || r.left < -1) && !e.closest('.version-row, .stacked tr:not([data-open])')) say(e, where + ': from ' + Math.round(r.left) + ' to ' + Math.round(r.right));
  }
  return out;
});
// A phone whose text is set to 150 %.
const BIG_TEXT = { content: 'html { -webkit-text-size-adjust: 150% !important; text-size-adjust: 150% !important }' };
const WORD = 'averyveryverylongwordwithoutspaces'.repeat(3), LONG_PATH = 'packages/some-product/src/node/runner/a-folder-with-a-long-name/another-folder/file.with.a.long.name.test.js';
const row = (cell, cells) => '<tr>' + cells.map((c) => '<' + cell + '>' + c + '</' + cell + '>').join('') + '</tr>';
const WIDE = '<table><thead>' + row('th', ['#', 'Requirement', 'Criticality', 'Responsible', 'Description', 'Verification', 'Location', 'Consequence']) + '</thead><tbody>' +
  row('td', ['1', 'The importer refuses a broken file', 'high', 'the integrator', 'It names every problem of the file at once, with the line.', '<code>npm run test:importer -- --watch=false</code>', LONG_PATH, 'unrecoverable']) + row('td', ['2', WORD, 'low', 'person', 'short', 'none', '<code>' + LONG_PATH + '</code>', '-']) + '</tbody></table>';
const WIDE_BODY = H(1, 'CP9 ' + WORD) + H(2, 'For the person') + '<ol><li>One thing in <code>' + LONG_PATH + '</code>.</li></ol>' + H(2, 'Bottom line') + '<p>' + LONG_PATH + ' ' + WORD + '</p>' +
  H(2, 'Decisions') + WIDE + '<table><tbody>' + row('td', ['Path', LONG_PATH]) + row('td', ['Word', WORD]) + '</tbody></table>' +
  H(2, 'Tests') + '<pre><code>node flow.html push 123 ./a-file-with-a-long-name.md --repo owner/a-repository-with-a-long-name --as agent --by session_0123456789abcdef\n    ' + WORD + '</code></pre>';
test('no view of the tool needs a sideways scroll, in the page or in any part of it, from 360 to 1848 px', async (b, fake) => {
  const found = [];
  const look = async (page, view, widths = WIDTHS) => {
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => { for (const d of document.querySelectorAll('main details, #docs details, dialog[open] details')) d.open = true; });
      await drawn(page);
      for (const f of await sideways(page)) found.push(view + ' at ' + width + ' px: ' + f);
    }
  };
  seedPlan(fake, 100);
  fake.add({ number: 1, title: 'CP1 A long title with ' + LONG_PATH, body: '---\nestimate_min: 10\n---\nx', body_html: WIDE_BODY, labels: ['se:package', 'se:iter-2', 'se:wait-input'], comments: [{ body: 'A comment with ' + LONG_PATH + ' and ' + WORD }] });
  fake.add({ number: 2, title: 'CP2 ' + WORD, labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: OUTPUT_BODY });
  fake.add({ number: 3, title: 'CP3 A work item', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: WI_BODY });
  const { page, ctx } = await open(b, fake, { view: 'mvp', poll: 60000 });
  await ready(page);
  await until(() => page.$('#sw-body .ticket'), 5000, 'the card is read');
  await look(page, 'MVP');
  const unfold = () => page.evaluate(() => { for (const x of document.querySelectorAll('.row-sign[aria-expanded="false"]')) x.click(); });
  await unfold();
  await look(page, 'MVP with each row open');
  await page.click('#sw-acts [data-act="comment"]');
  await look(page, 'MVP with the comment open');
  await page.click('#tabs [data-tab="queues"]');
  for (const n of [1, 2, 3]) {
    if (!(await page.isVisible('#panel-' + n))) await page.click('[data-item="' + n + '"] > summary');
    await page.waitForSelector('#panel-' + n + '[data-loaded="1"]', { timeout: 5000 });
  }
  await look(page, 'List with open issues');
  await unfold();
  await look(page, 'List with each row open');
  // The same table with every column, grouped, filtered and sorted, and each panel of its menu.
  for (const key of ['step', 'repo', 'held', 'issue', 'time', 'buffer', 'depends', 'changed', 'status']) await pill(page, 'Properties', key);
  await pill(page, 'Group / Sort', 'group-repo');
  await menuOpen(page, 'Filter');
  await page.fill('.list-find', 'CP');
  await menuShut(page);
  await page.click('[data-sort="group"]');
  await look(page, 'List with every column');
  for (const name of ['Filter', 'Group / Sort', 'Properties']) { await menuOpen(page, name); await look(page, 'the options of the list, ' + name); }
  await menuShut(page);
  await openPlan(page);
  await look(page, 'Plan');
  await page.click('.rd-line', { position: { x: 20, y: 10 } });
  await page.click('.rd-sheet .rd-item[data-road-item] .rd-row');
  await look(page, 'Plan with its sheet');
  inGit(fake, growing(3));
  await page.click('#tabs [data-tab="statistics"]');
  await updated(page);
  await look(page, 'Statistics');
  await page.click('#where > summary');
  await look(page, 'the list of repositories');
  await page.click('#where [data-act="add"]');
  await look(page, 'the form for a repository');
  await page.keyboard.press('Escape');
  for (const [act, box] of [['help', '#help'], ['settings', '#settings']]) {
    await page.evaluate(() => { document.getElementById('menu').open = true; });
    if (act === 'help') await look(page, 'the menu');
    await page.click('#menu [data-action="' + act + '"]');
    await page.waitForSelector(box + '[open]');
    for (const c of act === 'help' ? await page.$$('#help [data-chapter]') : [null]) {
      if (c) await c.click();
      await look(page, act + (c ? ', ' + await c.textContent() : ''));
    }
    await page.keyboard.press('Escape');
  }
  await ctx.close();
  const first = await open(b, fake, { fresh: true });
  await first.page.waitForSelector('#first[open]');
  await look(first.page, 'the token form');
  await first.ctx.close();
  const docs = await openDocs(b, { width: 360, height: 900 });
  await look(docs.page, 'the flow page');
  const phone = await openDocs(b, { width: 360, height: 900 }, true, { isMobile: true, hasTouch: true });
  await phone.page.addStyleTag(BIG_TEXT);
  assert(await phone.page.$eval('#t-sample td', (td) => parseFloat(getComputedStyle(td).lineHeight) > 0 && td.getBoundingClientRect().height > 40), 'the text is larger');
  await look(phone.page, 'the flow page with text at 150 %', [360, 390]);
  // On a tablet and wider, the name of a setting and of a command stands in one line, and the tables still fit.
  for (const width of [701, 768, 1280]) {
    await docs.page.setViewportSize({ width, height: 900 });
    eq(await docs.page.$$eval('#docs table[data-stack] td:first-child code', (all) => all.filter((c) => c.getClientRects().length > 1).map((c) => c.textContent).join('; ')), '', 'names that break at ' + width + ' px');
    for (const f of await sideways(docs.page)) found.push('the flow page at ' + width + ' px: ' + f);
  }
  assert(!found.length, 'places that need a sideways scroll:\n' + [...new Set(found)].join('\n'));
});
// The rows of the tables in an opened issue: their height, whether they can be unfolded, whether they are, and whether something shows.
const tableRows = (page) => page.$$eval('.ticket .table-wrap', (ws) => ws.filter((w) => w.clientWidth).flatMap((w) => [...w.querySelectorAll('tr')].filter((r) => r.querySelector('td')).map((r) => {
  const all = document.createRange(); all.selectNodeContents(r);
  return { h: Math.round(r.getBoundingClientRect().height), sign: !!r.querySelector('.row-sign'), open: 'open' in r.dataset, text: r.textContent, wide: w.scrollWidth > w.clientWidth, end: Math.max(...[...all.getClientRects()].map((x) => x.bottom)) <= r.getBoundingClientRect().bottom + 1 };
})));
for (const [name, viewport] of [['a phone of 390 px', { width: 390, height: 844 }], ['a phone of 412 px', { width: 412, height: 915 }], ['a wide page', { width: 1280, height: 900 }]]) {
  test('R5.f: each row of a table is one line, a tap shows its whole text and a second one folds it, on ' + name, async (b, fake) => {
    const long = 'It has a sentence that goes on for a while, and then <code>se/internal/a/very/long/path/WithATestNameThatHasNoSpace</code>, <a href="https://example.com/x">a link</a><br>and a second line that says the rest of it, up to its last word.';
    const table = '<table><thead>' + row('th', ['ID', 'Question', 'Met', '!', 'Evidence']) + '</thead><tbody>' + row('td', ['O1', 'Short?', 'yes', '', 'It is.']) + row('td', ['O2', 'Which checks show it is done?', 'partly', '', long]) + row('td', ['O3', 'Do the flags follow?', 'yes', '', long]) + '</tbody></table>';
    fake.add({ number: 1, title: 'CP9 Tables', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: BODY_X, body_html: H(2, 'For the person') + '<p>One.</p>' + H(2, 'Decisions') + table });
    const { page, errors } = await open(b, fake, { poll: 60000, viewport, touch: viewport.width < 500 });
    await ready(page);
    await openItem(page, 1);
    // Its chapter is folded: the table is measured when it opens.
    eq(await page.$$eval('.row-sign', (all) => all.length), 0, 'nothing is measured before');
    await page.click('[data-section="Decisions"] > summary');
    await page.waitForSelector('.row-sign');
    const [one, two, three] = await tableRows(page);
    assert([one, two, three].every((r) => r.h <= 40), 'one line each: ' + JSON.stringify([one, two, three]));
    eq([one, two, three].map((r) => r.sign).join(), 'false,true,true', 'only a row that is cut unfolds');
    eq(await page.$$eval('.ticket td:first-child .cell-box', (all) => all.some((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).display !== 'contents')), false, 'the ID is whole');
    await page.click('.ticket tr:has-text("O2") td:nth-child(2)');
    const open2 = (await tableRows(page))[1];
    assert(open2.open && open2.h > 60 && open2.end && !open2.wide, 'the whole text: ' + JSON.stringify(open2));
    eq(await page.getAttribute('.ticket tr:has-text("O2") .row-sign', 'aria-expanded'), 'true', 'a reader of the screen hears it');
    eq((await tableRows(page))[2].h, three.h, 'the others stay');
    await page.click('.ticket tr:has-text("O2") td:nth-child(2)');
    eq((await tableRows(page))[1].h, two.h, 'folded again');
    // By the keyboard too.
    await page.focus('.ticket tr:has-text("O3") .row-sign');
    await page.keyboard.press('Enter');
    eq((await tableRows(page))[2].open, true, 'Enter unfolds');
    eq(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no sideways scroll');
    eq(JSON.stringify(errors), '[]', 'no page errors');
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/tables-' + viewport.width + '.png' });
  });
}

test('R5.e: a table of a card that fits stays as it was, also with a path in it, and so do the names of the metadata', async (b, fake) => {
  const table = '<table><thead>' + row('th', ['File', 'Lines', 'Change']) + '</thead><tbody>' + row('td', ['src/page/cockpit.js', '120', 'Reads the list once']) + row('td', ['test/page/run.cjs', '88', 'Two tests']) + '</tbody></table>';
  fake.add({ number: 1, title: 'CP1 A table', body: '---\nestimate_min: 10\n---\nx', body_html: H(2, 'Decisions') + table, labels: ['se:package', 'se:iter-2', 'se:wait-input'] });
  fake.add({ number: 2, title: 'CP2 A work item', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: WI_BODY });
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  for (const n of [1, 2]) await openItem(page, n);
  for (const width of [390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => { for (const d of document.querySelectorAll('main details')) d.open = true; });
    await drawn(page);
    // On a phone the path takes two lines, and the row shows one (R5.f).
    if (width === 390) { eq((await tableRows(page)).slice(0, 2).map((r) => r.h).join(), '32,32', 'one line each'); continue; }
    // Beside it, the same table as it came, in the same box: that is how it looked before.
    const [now, plain] = await page.$eval('#panel-1 .table-wrap', (wrap, html) => {
      const box = document.createElement('div');
      box.className = 'table-wrap'; box.innerHTML = html;
      wrap.after(box);
      const cells = (w) => [...w.querySelectorAll('th, td')].map((c) => { const r = c.getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height); }).join(' ');
      const both = [cells(wrap), box.scrollWidth > box.clientWidth ? 'does not fit' : cells(box)];
      box.remove();
      return both;
    }, table);
    eq(now, plain, 'the table at ' + width + ' px');
  }
  // The names of the metadata stand in one line each wherever 9em are left for the values.
  await page.setViewportSize({ width: 600, height: 900 });
  const names = await page.$$eval('#panel-2 dl.meta-list dt', (all) => all.map((dt) => {
    const lines = document.createRange(); lines.selectNodeContents(dt);
    return lines.getClientRects().length > 1 ? dt.textContent : '';
  }));
  assert(names.length > 3, 'the metadata is read');
  eq(names.filter(Boolean).join('; '), '', 'names that break at 600 px');
});

test('R1.d: the blue head of the flow page scrolls away with the page, and nothing of the cockpit stands over it', async (b) => {
  for (const width of [390, 1280]) {
    const { page, ctx } = await openDocs(b, { width, height: 844 }, true, width === 390 ? { isMobile: true, hasTouch: true } : {});
    eq(await page.evaluate(() => [...document.querySelectorAll('body > header, #tabs, body > main')].filter((x) => x.checkVisibility()).length), 0, 'no head and no tabs of the cockpit at ' + width + ' px');
    eq(await page.$eval('#docs header', (x) => Math.round(x.getBoundingClientRect().top)), 0, 'the head is the top of the page');
    await page.evaluate(() => window.scrollTo(0, 1500));
    assert(await page.$eval('#docs header', (x) => x.getBoundingClientRect().bottom) < 0, 'it is gone after a scroll');
    eq(await page.evaluate(() => [...Array(8)].map((_, k) => document.elementFromPoint(innerWidth / 2, 20 + k * 100)).filter((x) => x && x.closest('header')).length), 0, 'and covers nothing');
    await ctx.close();
  }
});

// ---------- A tap goes to the card the finger aimed at (SPEC R5.t) ----------
// What a tap may answer is told by the page's own points, not by its rule: `aims` holds, for each tap, the button that stood
// under the finger 300 ms before it came down; `lines` the answers to single lines that changed.
const watchTaps = (page) => page.evaluate(() => {
  const name = (t) => {
    const x = t && t.closest('main [data-act]');
    if (!x) return '';
    const ln = x.closest('[data-line]'), act = x.dataset.act;
    return [x.closest('#swipe') ? document.querySelector('#sw-card').dataset.card : x.closest('.item').dataset.item, ln ? ln.dataset.line : /park/.test(act) ? act : 'answer'].join(' ');
  };
  const w = window.taps = { at: null, seen: [], aims: [], lines: [], under: () => name(document.elementFromPoint(...w.at)) };
  setInterval(() => { if (w.at) w.seen.push([performance.now(), w.under()]); }, 10);
  window.addEventListener('pointerdown', (e) => { w.aims.push((w.seen.filter(([t]) => t <= e.timeStamp - 300).pop() || [0, ''])[1]); }, true);
  new MutationObserver((l) => { for (const m of l) if (name(m.target)) w.lines.push(name(m.target)); }).observe(document.querySelector('main'), { subtree: true, attributeFilter: ['aria-pressed'] });
});
// What a list of requests answered: the card, and whether by an answer or by its park label.
const wrote = (log) => log.filter((r) => /\/issues\/\d+\/(comments|labels)/.test(r.path) && r.method !== 'GET').map((r) => {
  const n = /issues\/(\d+)/.exec(r.path)[1], one = log.filter((x) => x.path.includes('/issues/' + n + '/') && x.method !== 'GET');
  return n + ' ' + (one.some((x) => x.path.endsWith('/comments')) ? 'answer' : r.method === 'POST' ? 'park' : 'unpark');
});
// Taps at one place of the page, while polls, banners, sorts, groupings, filters and answers move it. Gives the answers that went where the
// finger did not aim, and the taps on a page that stood which did nothing.
async function randomTaps(b, place, viewport, still, seed) {
  const fake = createFake({ owner: 'acme', repo: 'proj' });
  await fake.start();
  try {
    let next = 1, x = seed;
    const rnd = (n) => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor(x / 65536) % n; };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const add = () => { fake.add(Object.assign(card(next, (place === 'lines' ? ASKS : CALM).replace('id: ER1.4', 'id: G' + rnd(4) + '.1')), { title: 'TPL' + rnd(90) + '.' + next })); next += 1; };
    while (next <= 24) add();
    const phone = viewport === PHONE;
    const { page } = await open(b, fake, { poll: 150, still, viewport, touch: phone, view: place === 'mvp' ? 'mvp' : 'queues' });
    await ready(page);
    await watchTaps(page);
    // A browser on an iPhone does not hold the place when a row above goes.
    if (phone) await page.addStyleTag({ content: 'html { overflow-anchor: none; }' });
    const wrong = [], lost = [];
    const waiting = () => page.$$eval('.item[data-in-queue="waiting"]:not([hidden])', (l) => l.map((x) => x.dataset.item));
    const EVENTS = { list: ['again', 'poll', 'banner', 'sort', 'group', 'filter'], lines: ['poll', 'sort', 'group'], mvp: ['again', 'banner', 'again'] }[place];
    const words = (w) => page.$eval('.list-find', (x, v) => { x.value = v; x.dispatchEvent(new Event('input')); }, w);
    const rowOf = (n) => '[data-item="' + n + '"]';
    for (let k = 0; k < 12; k++) {
      await page.evaluate(() => { document.querySelector('#banner').textContent = ''; window.scrollTo(0, 0); });
      if (place === 'list') await words('');
      const event = EVENTS[k % EVENTS.length];
      let sel;
      if (place === 'mvp') { await page.waitForSelector('#sw-body .ticket'); sel = '#sw-acts [data-act="' + ['bless', 'park'][rnd(2)] + '"]'; }
      else {
        const n = (await waiting())[2 + rnd(5)];
        if (place === 'lines') {
          await page.$$eval('.item[data-in-queue="waiting"]', (l) => l.slice(0, 8).forEach((d) => { d.open = true; }));
          await page.waitForSelector(rowOf(n) + ' .ln [data-act]', { state: 'attached' });
          // A tap of an earlier round may have folded its chapter.
          await page.$eval(rowOf(n) + ' .bottom-line', (d) => { d.open = true; });
          sel = rowOf(n) + ' .ln[data-line="OP1"] [data-act="' + ['bless', 'send-back'][rnd(2)] + '"]';
        } else sel = rowOf(n) + ' > summary [data-act$="' + ['bless', 'park'][rnd(2)] + '"]';
      }
      await page.$eval(sel, (e) => e.scrollIntoView({ block: 'center' }));
      const from = fake.log.length;
      await page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); Object.assign(window.taps, { at: [r.left + r.width / 2, r.top + r.height / 2], seen: [], aims: [], lines: [] }); });
      await wait(750);
      const [px, py] = await page.evaluate(() => window.taps.at);
      const tap = () => (phone ? page.touchscreen.tap(px, py) : page.mouse.click(px, py));
      const under = await page.evaluate(() => window.taps.under());
      const until2 = async () => { for (let i = 0; i < 20 && (await page.evaluate(() => window.taps.under())) === under; i++) await wait(20); };
      if (event === 'again') await tap();
      if (event === 'banner') { fake.failFn = (r) => (r.method === 'POST' ? { status: 422, body: { message: 'nope' } } : null); await tap(); await until2(); }
      if (event === 'sort') await page.$eval('[data-sort="title"]', (e) => e.click());
      if (event === 'group') await page.$eval('[data-pill="group-group"]', (e) => e.click());
      if (event === 'filter') await words(String(rnd(5) + 1));
      if (event === 'poll') { for (const m of (await waiting()).slice(0, 1 + rnd(2))) fake.change(Number(m), (i) => { i.labels = ['se:package', 'se:iter-2', 'se:build']; }); await until2(); }
      await wait(rnd(180));
      await tap();
      // A folded row is read before its answer goes out: until then the outbox is empty.
      if (event === 'again' || event === 'banner') await until(() => wrote(fake.log.slice(from)).includes(under), 3000).catch(() => {});
      await wait(250);
      await until(async () => !(JSON.parse(await page.evaluate(() => localStorage.getItem('se-flow.outbox')) || '[]')).length, 5000, 'all is written');
      fake.failFn = null;
      const { aims, lines } = await page.evaluate(() => window.taps);
      const did = place === 'lines' ? lines : wrote(fake.log.slice(from));
      if ((event === 'again' || event === 'banner') && !did.includes(under)) lost.push([event, under, 'did', ...did].join(' '));
      for (const d of new Set(did)) if (!aims.includes(d)) wrong.push([event, d, 'aimed at', ...aims].join(' '));
      const p0 = await polls(page);
      add(); add();
      await until(async () => (await polls(page)) >= p0 + 3, 5000, 'the new cards are read');
    }
    return { wrong, lost };
  } finally { await fake.stop(); }
}
const DESKTOP = { width: 1280, height: 900 };
for (const [place, name] of [['list', 'the rows of the list'], ['lines', 'the single lines of an opened row'], ['mvp', 'MVP']]) {
  test('R5.t: whatever moves the page, a tap answers the card that stood under the finger, or none: ' + name, async (b) => {
    const [phone, desk, off] = await Promise.all([randomTaps(b, place, PHONE, 500, 7), randomTaps(b, place, DESKTOP, 500, 8), randomTaps(b, place, PHONE, 0, 7)]);
    eq(JSON.stringify(phone.wrong), '[]', 'on a phone');
    eq(JSON.stringify(desk.wrong), '[]', 'on a desktop');
    eq(JSON.stringify([phone.lost, desk.lost]), '[[],[]]', 'the first tap, on a page that stands, counts');
    assert(off.wrong.length > 0, 'without the rule the same taps go wrong');
  });
}

test('R5.t: in MVP, a line of the next card that comes under the finger takes no answer', async (b, fake) => {
  for (const n of [1, 2]) fake.add(card(n, ASKS));
  const { page } = await open(b, fake, { poll: 60000, still: 500, view: 'mvp' });
  await ready(page);
  await page.waitForSelector('#sw-body .ln[data-line="OP1"]');
  // The card is sent back by its key; the next one has its line at the same place.
  await page.evaluate(() => { document.querySelector('#sw-text').value = 'Why?'; });
  const line = '#sw-body .ln[data-line="OP1"] > summary [data-act="bless"]';
  const tap = (first) => page.evaluate(async ([sel, go]) => {
    const no = document.querySelector('#sw-card').dataset.card;
    if (go) { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); for (let k = 0; k < 500 && (document.querySelector('#sw-card').dataset.card === no || !document.querySelector(sel)); k++) await new Promise((r) => setTimeout(r, 0)); }
    const r = document.querySelector(sel).getBoundingClientRect();
    document.elementFromPoint(r.left + 9, r.top + 9).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: r.left + 9, clientY: r.top + 9 }));
    return document.querySelector(sel).getAttribute('aria-pressed');
  }, [line, first]);
  eq(await tap(true), 'false', 'at once: nothing');
  await rest(page);
  eq(await tap(false), 'true', 'when it stands: the answer');
});

test('R5.t: a second tap on the close button of a dialog answers no card that stood under it', async (b, fake) => {
  const { page } = await inTable(b, fake, { still: 500, viewport: { width: 1280, height: 900 } });
  await page.click('#menu > summary');
  await page.click('#menu [data-action="help"]');
  const [x, y] = await page.evaluate(() => {
    const mid = (sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
    const [to, from] = [mid('[data-item="3"] [data-act="park"]'), mid('#help [data-action="close"]')];
    document.querySelector('#help').style.transform = 'translate(' + (to[0] - from[0]) + 'px, ' + (to[1] - from[1]) + 'px)';
    return to;
  });
  await rest(page);
  await page.mouse.dblclick(x, y);
  await rest(page);
  eq(await page.isVisible('#help') + JSON.stringify(await parkedIn(page)), 'false[]', 'the dialog is closed, and nothing is parked');
  await page.mouse.click(x, y);
  await until(async () => (await parkedIn(page)).join() === '3', 3000, 'a tap that means it counts');
});

test('R5.t: the keyboard answers at once, also on a row that has just moved', async (b, fake) => {
  const { page } = await inTable(b, fake, { still: 500 });
  await page.focus(act(3, 'park'));
  await page.evaluate(() => document.querySelector('[data-sort="title"]').click());
  await page.keyboard.press('Enter');
  await until(async () => (await parkedIn(page)).join() === '3', 5000, 'the key counts');
});

test('R5.t: a row or a header that comes under the finger does not fold', async (b, fake) => {
  const { page } = await inTable(b, fake, { still: 500 });
  await rest(page);
  const [opened, stood, header] = await page.evaluate(() => {
    const top = (x) => Math.round(x.getBoundingClientRect().top), rows = [...document.querySelectorAll('[data-queue="waiting"] .item')], was = new Map(rows.map((d) => [d, top(d)]));
    const tap = (x) => { const r = x.getBoundingClientRect(); x.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: r.left + 5, clientY: r.top + 5 })); };
    const names = (l) => l.map((d) => d.dataset.item).join();
    document.querySelector('[data-sort="title"]').click();
    const stood = rows.filter((d) => top(d) === was.get(d));
    // From the last one up: a row that opens moves only those below it.
    for (const d of [...rows].sort((x, y) => top(y) - top(x))) tap(d.querySelector('.title'));
    const header = document.querySelector('[data-queue="working"]');
    tap(header.querySelector('.name'));
    return [names(rows.filter((d) => d.open)), names(stood), header.open];
  });
  assert(stood && stood.split(',').length < 5, 'some rows moved: ' + stood);
  eq(opened, stood, 'only a row that stood opens');
  eq(header, true, 'a header that moved stays as it is');
});

// ---------- The place on the page, and what the rows keep ----------
const manyCards = async (b, fake, viewport) => {
  for (let n = 1; n <= 60; n++) fake.add(Object.assign(card(n, n % 3 ? CALM : ASKS), { title: 'TPL' + (n * 37 % 61) + '.1 Card' }));
  const { page } = await open(b, fake, { poll: 60000, viewport, touch: viewport === PHONE });
  await ready(page);
  await until(() => page.$$eval('.item .flow', (l) => l.every((x) => x.textContent)), 5000, 'the shares');
  return page;
};
const scrolled = async (page, y, go) => {
  await page.evaluate((to) => window.scrollTo(0, to), y);
  await page.waitForTimeout(100);
  eq(await page.evaluate(() => Math.round(window.scrollY)), y, 'the place before');
  await page.evaluate(go);
  await page.waitForTimeout(400);
  return page.evaluate(() => Math.round(window.scrollY));
};
for (const [name, viewport] of [['a phone', PHONE], ['a desktop', DESKTOP]]) {
  test('R5.s: Park, a sort and a new grouping leave the page where it is, on ' + name, async (b, fake) => {
    const page = await manyCards(b, fake, viewport);
    eq(await scrolled(page, 300, () => [...document.querySelectorAll('.item [data-act="park"]')].find((x) => x.getBoundingClientRect().top > 200).click()), 300, 'after Park');
    for (const key of ['shares', 'shares', 'title', 'group']) eq(await scrolled(page, 900, 'document.querySelector(\'[data-sort="' + key + '"]\').click()'), 900, 'after a sort by ' + key);
    for (const by of ['group', 'step']) eq(await scrolled(page, 900, 'document.querySelector(\'[data-pill="group-' + by + '"]\').click()'), 900, 'after a grouping by ' + by);
  });
}

test('R5.s: after an answer the next row that shows takes the place of the answered one, and the focus', async (b, fake) => {
  const page = await manyCards(b, fake, DESKTOP);
  const rows = () => page.$$eval('[data-queue="waiting"] .item:not([hidden])', (l) => l.map((x) => x.dataset.item));
  const all = await rows(), l = all.slice(all.findIndex((n, k) => k > 19 && n % 3) - 20);
  await openItem(page, l[20]);
  await page.$eval('[data-item="' + l[20] + '"]', (x) => window.scrollBy(0, x.getBoundingClientRect().bottom - 300));
  const top = await page.$eval('[data-item="' + l[20] + '"]', (x) => x.getBoundingClientRect().top);
  assert(top < 0, 'the head of the opened row is out of sight: ' + top);
  await page.$eval('[data-item="' + l[20] + '"] .ln .fold-btn', (x) => x.focus({ preventScroll: true }));
  await page.evaluate((n) => document.querySelector('[data-item="' + n + '"] > summary [data-act="bless"]').click(), l[20]);
  await until(async () => !(await rows()).includes(l[20]), 5000, 'answered');
  const at = await page.$eval('[data-item="' + l[21] + '"]', (x) => Math.round(x.getBoundingClientRect().top));
  assert(Math.abs(at) <= 1, 'the next row is at the top, to the pixel a browser scrolls by: ' + at);
  eq(await page.evaluate(() => document.activeElement.closest('.item').dataset.item), l[21], 'with the focus');
});

test('R5.s: after an answer the focus goes to a row the filter shows', async (b, fake) => {
  const { page } = await inTable(b, fake);
  await pick(page, 'ER1');
  await pick(page, 'Forms');
  const l = await items(page, 'waiting');
  const all = await page.$$eval('[data-queue="waiting"] .item', (x) => x.map((d) => Number(d.dataset.item)));
  assert(all[all.indexOf(l[0]) + 1] !== l[1] || all.length > l.length, 'hidden rows are among them: ' + all);
  await page.focus(act(l[0], 'send-back'));
  await page.$eval('[data-item="' + l[0] + '"] .answer-text', (x) => { x.value = 'Why?'; });
  await page.keyboard.press('Enter');
  await until(async () => !(await items(page, 'waiting')).includes(l[0]), 5000, 'answered');
  eq(await page.evaluate(() => { const d = document.activeElement.closest('.item'); return d ? d.dataset.item + d.hidden : document.activeElement.tagName; }), l[1] + 'false', 'on the next one that shows');
});

test('R5.s: a picked group whose last card has gone stays in the menu, to take it back', async (b, fake) => {
  const { page } = await inTable(b, fake, { poll: 150 });
  await pick(page, 'Forms');
  fake.change(3, (i) => { i.state = 'closed'; });
  await until(async () => (await valuesOf(page, 'group')).includes('Forms 0'), 5000, 'with 0');
  await page.keyboard.press('Escape');
  await pick(page, 'Forms');
  eq((await items(page, 'waiting')).sort().join(), '1,2,4,5', 'every row again');
});

test('R5.l: a comment typed in a row survives a reload, and its box stands as it was', async (b, fake) => {
  const { page } = await inTable(b, fake);
  await comment(page, 1, 'For the first.');
  await comment(page, 3, 'For the third.');
  for (let k = 0; k < 2; k++) {
    await page.reload();
    await ready(page);
    eq(await page.inputValue('[data-item="1"] .answer-text') + await page.inputValue('[data-item="3"] .answer-text'), 'For the first.For the third.', 'both texts');
    eq(await page.$$eval('.item', (l) => l.filter((x) => !x.querySelector('.bubble').hidden).map((x) => x.dataset.item).join()), '3', 'the open box');
  }
  eq(await page.getAttribute(act(3, 'comment'), 'aria-expanded'), 'true', 'its button says so');
  await page.click(act(1, 'bless'));
  await until(() => fake.issues.get(1).comments.length, 5000, 'written');
  assert(fake.issues.get(1).comments[0].body.includes('For the first.'), 'with the comment');
  await page.reload();
  await ready(page);
  await until(() => page.evaluate(() => !(localStorage.getItem('se-flow.typed') || '').includes('For the first')), 3000, 'what was sent is not kept');
});

test('R5.l: a refused answer on a card that is not in sight names its card: Bless and Park, behind a filter and in MVP', async (b, fake) => {
  const { page } = await inTable(b, fake);
  fake.failFn = (r) => (r.method === 'POST' ? { status: 422, body: { message: 'nope' } } : null);
  const says = (what) => until(async () => (await page.textContent('#banner')) === what, 5000, what);
  const hide = async (n, a) => {
    const go = fake.hold();
    await page.click(act(n, a));
    await pick(page, 'Forms');
    go();
  };
  await hide(1, 'bless');
  await says('TPL2 Second: Not written: nope.');
  await pick(page, 'Forms');
  await hide(5, 'park');
  await says('TPL2.1 Below the second: Not written: nope.');
  await page.click('#tabs [data-tab="mvp"]');
  await page.waitForSelector('#sw-body .ticket');
  const n = await swCard(page);
  await page.click('#sw-acts [data-act="park"]');
  await says(fake.issues.get(n).title + ': Not written: nope.');
  assert((await swCard(page)) !== n, 'the next card stays');
  eq(await page.textContent('#sw-msg'), '', 'and says nothing of the other one');
});

test('R5.s: no sort arrow touches what stands beside its head', async (b, fake) => {
  const { page } = await inTable(b, fake);
  for (const key of ['title', 'shares', 'group']) {
    await page.click('[data-sort="' + key + '"]');
    for (const width of [360, 390, 412, 480, 600, 601, 768, 900, 901, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(50);
      const near = await page.evaluate((k) => {
        const range = document.createRange(), arrow = document.querySelector('[data-sort="' + k + '"] .dir');
        range.selectNodeContents(arrow);
        const a = range.getBoundingClientRect(), y = (a.top + a.bottom) / 2;
        return [...document.querySelectorAll('.list-head [data-sort], .list-head .list-options .sign')].filter((x) => !x.contains(arrow) && x.checkVisibility()).map((x) => x.getBoundingClientRect()).filter((r) => r.top < y && r.bottom > y && r.left < a.right + 3 && r.right > a.left).length;
      }, key);
      eq(near, 0, 'heads the arrow of ' + key + ' lies on, at ' + width + ' px');
    }
  }
});

test('R5.s: an opened row of the buffer shows its ticket once, and a poll takes no focus from it', async (b, fake) => {
  fake.add({ number: 1, title: 'BB1 Ready', body: INPUT_BODY });
  fake.add({ number: 2, title: 'BB2 Back', labels: ['se:package', 'se:iter-2', 'se:sent-back'], body: INPUT_BODY + '\n[A link](https://example.com/)\n', comments: [{ body: answer('input', 'send-back', INPUT_BODY) + '\n\nWhy?' }] });
  const { page } = await open(b, fake, { poll: 150 });
  await ready(page);
  const go = fake.hold();
  await page.click('[data-item="2"] .fold-btn');
  for (let k = 0; k < 3; k++) await page.evaluate(() => document.querySelector('[data-sort="group"]').click());
  go();
  await page.waitForSelector('[data-item="2"] .panel .ticket');
  await page.waitForTimeout(400);
  eq(await page.$$eval('[data-item="2"] .panel > *', (l) => l.map((x) => x.className).join()), 'your-answer,ticket', 'the answer and the ticket, once');
  await page.focus('[data-item="2"] .panel summary');
  fake.change(1, (i) => { i.title = 'BB1 New'; });
  await until(async () => (await page.textContent('[data-item="1"] .title')) === 'BB1 New', 5000, 'a poll with a change');
  eq(await page.evaluate(() => !!document.activeElement.closest('.panel')), true, 'the focus stays');
  fake.change(2, (i) => { i.body = i.body.replace('one thing', 'two things'); });
  await until(async () => (await page.textContent('[data-item="2"] .panel')).includes('two things'), 5000, 'a change of its own text shows');
  eq((await page.$$('[data-item="2"] .ticket')).length, 1, 'once');
});

test('R5.s: a blessed card under Blocked says how many open blockers it has', async (b, fake) => {
  fake.add({ number: 1, title: 'BB1' });
  fake.add({ number: 2, title: 'BB2' });
  const blessed = (n, blockedBy) => fake.add({ number: n, title: 'BB' + n, labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: INPUT_BODY, blockedBy, comments: [{ body: answer('input', 'bless', INPUT_BODY) }] });
  blessed(3, [1, 2]);
  blessed(4, [1]);
  const { page } = await open(b, fake, { poll: 60000 });
  await ready(page);
  eq(await attr(page, 3, 'State'), 'blessed · 2 open blockers', 'two');
  eq(await attr(page, 4, 'State'), 'blessed · 1 open blocker', 'one');
});

test('R5.s: two taps on Bless while the card is still read are one answer, and nothing false is said', async (b, fake) => {
  const { page } = await inTable(b, fake);
  const go = fake.hold();
  await page.click(act(1, 'bless'));
  await page.click(act(1, 'bless'));
  await page.click(act(1, 'park'));
  go();
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed'), 5000, 'blessed');
  await page.waitForTimeout(500);
  eq(await page.isVisible('#lost'), false, 'no "changed somewhere else"');
  eq(await page.textContent('#banner'), '', 'no banner');
  eq(fake.issues.get(1).comments.length + ' ' + fake.issues.get(1).labels.includes('se:parked'), '1 false', 'one record');
});

// ---------- What is typed while the issue is read (SPEC R5.l, R5.g) ----------
// Every read of issue n waits until the test lets it go; then it fails where `f` says so.
const slowRead = (fake, n, f = null) => {
  let go;
  const held = new Promise((r) => { go = r; }), its = (r) => r.method === 'GET' && r.path.endsWith('/issues/' + n);
  fake.delayFn = (r) => (its(r) ? held : 0);
  fake.failFn = (r) => (its(r) ? f : null);
  return () => { fake.delayFn = null; go(); };
};
const askedFor = (fake, n) => until(() => fake.log.some((r) => r.method === 'GET' && r.path.endsWith('/issues/' + n) && !r.status), 5000, 'the read is on its way');
const WENT_ON = (label) => 'Nothing was sent: you went on with your answer while the issue was read. Press ' + label + ' again when it is done.';
const typedOf = async (page) => { await page.evaluate(() => window.dispatchEvent(new Event('pagehide'))); return page.evaluate(() => localStorage.getItem('se-flow.typed') || ''); };
const recordOf = (fake, n) => fake.issues.get(n).comments.map((c) => c.body).join('\n');

for (const [a, label, to] of [['bless', 'Bless', 'se:input-blessed'], ['send-back', 'Send back', 'se:sent-back']]) {
  test('R5.l: words typed in a row while its issue is read are not lost, and no half of them is sent: ' + label, async (b, fake) => {
    const { page, errors } = await inTable(b, fake, { viewport: PHONE, touch: true });
    const text = '[data-item="1"] .answer-text', msg = '[data-item="1"] .msg';
    await comment(page, 1, 'Rename the');
    const go = slowRead(fake, 1);
    await page.tap(act(1, a));
    await askedFor(fake, 1);
    await page.focus(text);
    await page.keyboard.type(' button to Go');
    go();
    await until(async () => (await page.textContent(msg)) === WENT_ON(label), 5000, 'the row says that nothing was sent');
    eq(await page.inputValue(text), 'Rename the button to Go', 'all words are in the box');
    eq(await page.isVisible(text), true, 'and on the screen');
    eq(await page.evaluate(() => document.activeElement.className), 'answer-text', 'the cursor stays in the box');
    assert((await typedOf(page)).includes('Rename the button to Go'), 'and the page keeps them');
    eq(writes(fake).length, 0, 'nothing was sent');
    await page.tap(act(1, a));
    await until(() => fake.issues.get(1).labels.includes(to), 5000, 'the next tap sends it');
    eq(fake.issues.get(1).comments.length, 1, 'once');
    assert(recordOf(fake, 1).includes('Rename the button to Go'), 'with all words: ' + recordOf(fake, 1));
    assert(!(await typedOf(page)).includes('Rename'), 'what was sent is kept no more');
    eq(JSON.stringify(errors), '[]', 'no page errors');
  });

  test('R5.l: words typed in a row while its read fails, or meets no network, stay: ' + label, async (b, fake) => {
    const { page } = await inTable(b, fake, { viewport: PHONE, touch: true });
    const text = (n) => '[data-item="' + n + '"] .answer-text', msg = (n) => page.textContent('[data-item="' + n + '"] .msg');
    const stay = async (n, words) => {
      eq(await page.inputValue(text(n)) + ' ' + await page.isVisible(text(n)), words + ' true', 'the words of #' + n);
      assert((await typedOf(page)).includes(words), 'the page keeps them');
      eq(writes(fake).length + ' ' + (await stored(page, 'se-flow.outbox')).length, '0 0', 'nothing is sent, and nothing waits');
    };
    await comment(page, 1, 'First');
    const go = slowRead(fake, 1, { status: 502, body: { message: 'boom' } });
    await page.tap(act(1, a));
    await askedFor(fake, 1);
    await page.type(text(1), ' and more');
    go();
    await until(async () => (await msg(1)).includes('Could not read the issue'), 5000, 'the reason');
    await stay(1, 'First and more');
    fake.failFn = null;
    // The network goes in the middle of the read. The text of #1 is not at hand; the one of #2 is, from the list.
    for (const [n, says] of [[1, 'Could not read the issue'], [2, WENT_ON(label)]]) {
      let cut;
      const held = new Promise((r) => { cut = r; }), one = (u) => u.pathname.endsWith('/issues/' + n);
      let asked = false;
      await page.route(one, async (r) => { asked = true; await held; await r.abort('internetdisconnected'); });
      await comment(page, n, 'Before');
      await page.tap(act(n, a));
      await until(() => asked, 5000, 'the read is on its way');
      await page.type(text(n), ' and after');
      cut();
      await until(async () => (await msg(n)).includes(says), 5000, 'the reason of #' + n);
      await stay(n, 'Before and after');
      await page.unroute(one);
    }
  });
}

test('R5.l, R5.g: Bless without a word, and a word begun while the issue is read: it goes out neither with half the word nor without it', async (b, fake) => {
  const { page } = await inTable(b, fake, { viewport: PHONE, touch: true });
  const says = (n) => until(async () => (await page.textContent('[data-item="' + n + '"] .msg')) === WENT_ON('Bless'), 5000, 'the row says so');
  let go = slowRead(fake, 1);
  await page.tap(act(1, 'bless'));
  await askedFor(fake, 1);
  await page.tap(act(1, 'comment'));
  await page.keyboard.type('Ren');
  go();
  await says(1);
  eq(await page.inputValue('[data-item="1"] .answer-text'), 'Ren', 'the half word stays');
  // The box is open, and its first letter is still to come.
  go = slowRead(fake, 3);
  await page.tap(act(3, 'bless'));
  await askedFor(fake, 3);
  await page.tap(act(3, 'comment'));
  go();
  await says(3);
  await page.keyboard.type('Late');
  eq(await page.inputValue('[data-item="3"] .answer-text'), 'Late', 'the word has its place');
  eq(writes(fake).length, 0, 'nothing was sent');
  // The box of another row closes this one: nothing was added here, and the answer goes out as it was given.
  await comment(page, 5, 'Whole.');
  go = slowRead(fake, 5);
  await page.tap(act(5, 'bless'));
  await askedFor(fake, 5);
  await page.tap(act(4, 'comment'));
  await page.keyboard.type('For the fourth');
  go();
  await until(() => fake.issues.get(5).labels.includes('se:input-blessed'), 5000, 'blessed');
  assert(recordOf(fake, 5).includes('Whole.') && !recordOf(fake, 5).includes('fourth'), 'with its own words');
  eq(await page.inputValue('[data-item="4"] .answer-text'), 'For the fourth', 'the other row keeps its own');
});

test('R5.l, R5.g: a note on a line, typed while the answer of its issue waits for the read, is not sent half', async (b, fake) => {
  const { page } = await inTable(b, fake, { viewport: { width: 1280, height: 800 } });
  // The first read of #2 waits: the one of the tap on the folded row. The row is opened meanwhile, and its own read is quick.
  let go, n = 0;
  const held = new Promise((r) => { go = r; });
  fake.delayFn = (r) => (r.method === 'GET' && r.path.endsWith('/issues/2') && n++ === 0 ? held : 0);
  await comment(page, 2, 'All of it.');
  await page.click(act(2, 'send-back'));
  await until(() => n === 1, 5000, 'the read is on its way');
  await openItem(page, 2);
  await page.click(lineBtn(2, 'M1', 'comment'));
  await page.keyboard.type('Half a no');
  go();
  await until(async () => (await page.textContent('[data-item="2"] .msg')) === WENT_ON('Send back'), 5000, 'the row says so');
  eq(writes(fake).length, 0, 'nothing was sent');
  await page.keyboard.type('te');
  await page.click(act(2, 'send-back'));
  await until(() => fake.issues.get(2).labels.includes('se:sent-back'), 5000, 'sent back');
  eq(JSON.stringify(marker(fake.issues.get(2).comments[0]).notes), '{"M1":"Half a note"}', 'the whole note');
});

test('R5.l, R5.g: words typed on MVP while the issue is read are not lost; those of the next issue are not touched', async (b, fake) => {
  for (const n of [1, 2]) fake.add(card(n, INPUT_BODY));
  let go = slowRead(fake, 1);
  const { page, errors } = await open(b, fake, { poll: 60000, viewport: PHONE, touch: true, view: null });
  await ready(page);
  await until(async () => (await swCard(page)) === 1, 5000, 'the first');
  const back = '#sw-acts [data-act="send-back"]', text = '#sw-text';
  await page.tap('#sw-acts [data-act="comment"]');
  await page.fill(text, 'Too');
  // Bless waits for the text of the issue: nothing goes out, and the words stay.
  await page.tap(BLESS, { force: true });
  eq(await page.textContent('#sw-msg') + await page.inputValue(text), UNSEEN + 'Too', 'Bless');
  await page.tap(back);
  await page.focus(text);
  await page.keyboard.type(' long');
  go();
  await until(async () => (await page.textContent('#sw-msg')) === WENT_ON('Send back'), 5000, 'it says that nothing was sent');
  eq((await swCard(page)) + await page.inputValue(text) + await page.isVisible(text), '1Too longtrue', 'the issue and its words stay');
  assert((await typedOf(page)).includes('Too long'), 'the page keeps them');
  eq(writes(fake).length, 0, 'nothing was sent');
  await page.tap(back);
  await until(() => fake.issues.get(1).labels.includes('se:sent-back'), 5000, 'the next tap sends it');
  assert(recordOf(fake, 1).includes('Too long'), 'all words');
  await until(async () => (await swCard(page)) === 2 && !(await greyed(page, BLESS)), 5000, 'the second, with its text');
  // With its text on the screen a tap reads nothing first, so what is typed after it belongs to the next issue.
  fake.add(card(3, INPUT_BODY));
  await page.tap('#sw-acts [data-act="comment"]');
  await page.fill(text, 'Fine, but');
  const post = fake.hold();
  await page.tap(BLESS);
  eq((await stored(page, 'se-flow.outbox')).map((e) => e.text).join(), 'Fine, but', 'on its way with its words');
  eq(await page.inputValue(text), '', 'the box is empty');
  post();
  await until(() => fake.issues.get(2).labels.includes('se:input-blessed'), 5000, 'blessed');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R5.l, R5.g: the person goes to another issue on MVP while the first is read: the answer goes out, and the words typed on the other stay', async (b, fake) => {
  for (const n of [1, 2]) fake.add(card(n, INPUT_BODY));
  const go = slowRead(fake, 1);
  const { page } = await open(b, fake, { poll: 60000, viewport: PHONE, touch: true, view: null });
  await ready(page);
  await until(async () => (await swCard(page)) === 1, 5000, 'the first');
  await page.tap('#sw-acts [data-act="comment"]');
  await page.fill('#sw-text', 'Too long');
  await page.tap('#sw-acts [data-act="send-back"]');
  await page.tap('#tabs [data-tab="plan"]');
  await page.tap('[data-set="you"]');
  await page.tap('.rd-sheet [data-road-item="acme/proj#2"] .rd-row');
  await page.tap('.rd-sheet .rd-answer');
  eq(await swCard(page), 2, 'the second');
  eq(await page.inputValue('#sw-text'), '', 'its own box');
  await page.tap('#sw-acts [data-act="comment"]');
  await page.keyboard.type('Second tho');
  go();
  await until(() => fake.issues.get(1).labels.includes('se:sent-back'), 5000, 'the first is sent back');
  assert(recordOf(fake, 1).includes('Too long') && !recordOf(fake, 1).includes('Second'), 'with its own words');
  eq((await swCard(page)) + await page.inputValue('#sw-text'), '2Second tho', 'the words of the second');
  assert(!(await typedOf(page)).includes('Too long'), 'what was sent is kept no more');
});

test('R5.l: the person types on while the issue is read, and then looks at something else: the top of the page says that nothing was sent, and the words wait with their issue', async (b, fake) => {
  for (const n of [1, 2, 3]) fake.add(card(n, INPUT_BODY));
  let go = slowRead(fake, 1);
  const { page } = await open(b, fake, { poll: 60000, viewport: PHONE, touch: true, view: null });
  await ready(page);
  await until(async () => (await swCard(page)) === 1, 5000, 'the first');
  const top = (n, label) => until(async () => (await page.textContent('#banner')) === 'TPL1.' + n + ' Card: ' + WENT_ON(label), 5000, 'the top of the page');
  await page.tap('#sw-acts [data-act="comment"]');
  await page.fill('#sw-text', 'Too');
  await page.tap('#sw-acts [data-act="send-back"]');
  await page.type('#sw-text', ' long');
  const to = async (n) => { await page.tap('#tabs [data-tab="plan"]'); if (!(await page.isVisible('.rd-sheet'))) await page.tap('[data-set="you"]'); await page.tap('.rd-sheet [data-road-item="acme/proj#' + n + '"] .rd-row'); await page.tap('.rd-sheet .rd-answer'); };
  await to(2);
  go();
  await top(1, 'Send back');
  eq((await swCard(page)) + await page.inputValue('#sw-text') + await page.textContent('#sw-msg'), '2', 'the second issue is as it was');
  await to(1);
  eq((await swCard(page)) + await page.inputValue('#sw-text') + await page.textContent('#sw-msg'), '1Too long' + WENT_ON('Send back'), 'the first has its words and the reason');
  eq(writes(fake).length, 0, 'nothing was sent');
  // The same from a row of the list, with the list out of sight.
  await page.reload();
  await ready(page);
  go = slowRead(fake, 3);
  await page.tap('#tabs [data-tab="queues"]');
  await page.evaluate(() => { document.querySelector('#banner').textContent = ''; });
  await comment(page, 3, 'In');
  await page.tap(act(3, 'bless'));
  await page.type('[data-item="3"] .answer-text', ' the row');
  await page.tap('#tabs [data-tab="plan"]');
  go();
  await top(3, 'Bless');
  await page.tap('#tabs [data-tab="queues"]');
  eq(await page.inputValue('[data-item="3"] .answer-text') + writes(fake).length, 'In the row0', 'the row has its words');
});

// ---------- Spoken words that come after the tap (SPEC R5.l) ----------
// The speech service says that it has ended only when the test does (window.__end), or never.
async function listening(page, ctx) {
  await ctx.addInitScript(fakeSpeech);
  await ctx.addInitScript(() => { window.SpeechRecognition.prototype.stop = () => { window.__stops = (window.__stops || 0) + 1; }; });
  await page.reload();
  await ready(page);
}
const speakIn = async (page, field) => { await page.$eval(field, (f) => f.parentElement.querySelector(':scope > .dictate').click()); await until(() => page.evaluate(() => !!window.__sr), 2000, 'it listens'); };
const sayNow = (page, words, final = true) => page.evaluate(([w, f]) => window.__say(w, f), [words, final]);
const CAME = (label) => 'Nothing was sent: your last words came after the tap. Read them, then press ' + label + ' again.';
const NOT_YET = (words, label) => 'Nothing was sent: your last spoken words have not come yet: “' + words + '”. Wait for them or type them, then press ' + label + ' again.';
const LATE = (title, words) => title + ' Your last spoken words came late, and were not sent: “' + words + '”. They are kept in the comment of this issue on MVP.';
const waitsForWords = (page, msg) => until(async () => (await page.textContent(msg)) === 'Waiting for your last spoken words…', 1500, 'the tap waits');

for (const [a, label, to] of [['bless', 'Bless', 'se:input-blessed'], ['send-back', 'Send back', 'se:sent-back']]) {
  test('R5.l: words spoken in a row that come after the tap stand in its box, and the next tap sends them: ' + label, async (b, fake) => {
    const { page, ctx, errors } = await inTable(b, fake);
    await listening(page, ctx);
    const text = '[data-item="1"] .answer-text', msg = '[data-item="1"] .msg';
    await page.click(act(1, 'comment'));
    await speakIn(page, text);
    // With no word in the box yet, Send back asks for no reason: it is on its way.
    await page.click(act(1, a));
    await waitsForWords(page, msg);
    await page.click(act(1, a));
    await sayNow(page, 'Rename the button');
    await page.evaluate(() => window.__end());
    await until(async () => (await page.textContent(msg)) === CAME(label), 1500, 'the row says so');
    eq((await page.inputValue(text)) + ' ' + (await page.isVisible(text)) + ' ' + writes(fake).length, 'Rename the button true 0', 'the words are on the screen, and nothing was sent');
    await page.click(act(1, a));
    await until(() => fake.issues.get(1).labels.includes(to), 5000, 'the next tap sends it');
    assert(recordOf(fake, 1).includes('Rename the button'), 'with the words');
    eq(fake.issues.get(1).comments.length + JSON.stringify(errors), '1[]', 'once, and no page errors');
  });
}

test('R5.l: a note spoken on a line that comes after the tap stands in the note, also where the line was drawn anew meanwhile', async (b, fake) => {
  const { page, ctx } = await inTable(b, fake);
  await listening(page, ctx);
  await openItem(page, 2);
  await comment(page, 2, 'All of it.');
  await page.click(lineBtn(2, 'M1', 'comment'));
  const note = '[data-item="2"] details.ln[data-line="M1"] .answer-text';
  await page.fill(note, 'One');
  await speakIn(page, note);
  await page.click(act(2, 'send-back'));
  await waitsForWords(page, '[data-item="2"] .msg');
  await page.evaluate(() => { const p = document.querySelector('[data-item="2"] .panel .ln[data-line="M1"] .answer-text'); const c = p.cloneNode(); c.value = p.value; p.replaceWith(c); });
  await sayNow(page, 'and two');
  await page.evaluate(() => window.__end());
  await until(async () => (await page.textContent('[data-item="2"] .msg')) === CAME('Send back'), 1500, 'the row says so');
  eq((await page.inputValue(note)) + ' ' + writes(fake).length + ' ' + await page.isVisible('#lost'), 'One and two 0 false', 'the note has them');
  await page.click(act(2, 'send-back'));
  await until(() => fake.issues.get(2).labels.includes('se:sent-back'), 5000, 'sent back');
  eq(marker(fake.issues.get(2).comments[0]).notes.M1, 'One and two', 'the whole note');
});

test('R5.l, R5.g: words spoken on MVP that come after the tap stay with their issue; the next one is not touched', async (b, fake) => {
  for (const n of [1, 2]) fake.add(card(n, INPUT_BODY));
  const { page, ctx } = await inSwipe(b, fake);
  await listening(page, ctx);
  await until(async () => !(await greyed(page, BLESS)), 5000, 'the text');
  await page.click('#sw-acts [data-act="comment"]');
  await page.fill('#sw-text', 'First half');
  await speakIn(page, '#sw-text');
  await page.click(BLESS);
  await waitsForWords(page, '#sw-msg');
  await sayNow(page, 'second half');
  await page.evaluate(() => window.__end());
  await until(async () => (await page.textContent('#sw-msg')) === CAME('Bless'), 1500, 'it says so');
  eq((await swCard(page)) + await page.inputValue('#sw-text') + writes(fake).length, '1First half second half0', 'the issue has them');
  await page.click(BLESS);
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed'), 5000, 'blessed');
  assert(recordOf(fake, 1).includes('First half second half'), 'all words');
  await until(async () => (await swCard(page)) === 2, 5000, 'the next one');
  eq(await page.inputValue('#sw-text'), '', 'its box is empty');
});

test('R5.l, R5.g: a speech service that never ends holds Bless up for a moment only; a word after that is kept with its issue and shown, on MVP, in a row and on a line', async (b, fake) => {
  for (const x of [1, 3, 4, 5]) fake.add(card(x, INPUT_BODY));
  fake.add({ number: 2, title: 'ER1.4 Error IDs', labels: ['se:package', 'se:iter-2', 'se:wait-output', 'se:parked'], body: WI_BODY });
  const { page, ctx, errors } = await open(b, fake, { poll: 60000, view: 'mvp' });
  await listening(page, ctx);
  await until(async () => !(await greyed(page, BLESS)), 5000, 'the text');
  const n = await swCard(page), title = fake.issues.get(n).title;
  const lost = () => page.$$eval('#lost li', (l) => l.map((x) => x.textContent));
  await page.click('#sw-acts [data-act="comment"]');
  await page.fill('#sw-text', 'First half');
  await speakIn(page, '#sw-text');
  await page.click(BLESS);
  await until(() => fake.issues.get(n).comments.length, 5000, 'it goes out after the limit');
  const next = await swCard(page);
  assert(next !== n, 'the next one is on the screen');
  await sayNow(page, 'second half');
  eq(JSON.stringify(await lost()), JSON.stringify([LATE(title, 'second half')]), 'the top of the page has the words');
  eq((await page.inputValue('#sw-text')) + await page.isVisible('#sw-text'), 'false', 'the box of the next one is as it was');
  assert(!recordOf(fake, n).includes('second half'), 'they were not sent');
  assert(JSON.parse(await typedOf(page)).notes.some(([k, t]) => k === 'acme/proj#' + n && t === 'second half'), 'kept with their issue');
  // The same from the list.
  await page.click('#tabs [data-tab="queues"]');
  await page.evaluate(() => { window.__sr = null; });
  const row = [1, 3, 4, 5].find((x) => x !== n && x !== next);
  await comment(page, row, 'In the row');
  await speakIn(page, '[data-item="' + row + '"] .answer-text');
  await page.click(act(row, 'bless'));
  await until(() => fake.issues.get(row).comments.length, 5000, 'the row goes out');
  await sayNow(page, 'too late');
  eq((await lost())[1], LATE(fake.issues.get(row).title, 'too late'), 'the row');
  await page.evaluate(() => { window.__sr = null; });
  await openItem(page, 2);
  await comment(page, 2, 'Why.');
  await page.click(lineBtn(2, 'M1', 'comment'));
  await speakIn(page, '[data-item="2"] details.ln[data-line="M1"] .answer-text');
  await page.click(act(2, 'send-back'));
  await until(() => fake.issues.get(2).labels.includes('se:sent-back'), 5000, 'the issue goes out');
  await sayNow(page, 'on the line');
  eq((await lost())[2], LATE(fake.issues.get(2).title, 'on the line'), 'the line');
  assert((await typedOf(page)).includes('M1: on the line'), 'kept, with the name of its line');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R5.l: words that were heard and never came: the first tap sends nothing and names them, the next one goes out at once', async (b, fake) => {
  const { page, ctx } = await inTable(b, fake);
  await listening(page, ctx);
  const text = '[data-item="1"] .answer-text', msg = '[data-item="1"] .msg';
  await comment(page, 1, 'Good, but');
  await speakIn(page, text);
  await sayNow(page, 'rename it', false);
  await page.click(act(1, 'bless'));
  await until(async () => (await page.textContent(msg)) === NOT_YET('rename it', 'Bless'), 4000, 'the row names them');
  eq(writes(fake).length, 0, 'nothing was sent');
  // They come after all: into the box, which still stands there.
  await sayNow(page, 'rename it');
  eq(await page.inputValue(text), 'Good, but rename it', 'in the box');
  await page.click(act(1, 'bless'));
  await until(() => fake.issues.get(1).labels.includes('se:input-blessed'), 1500, 'no second wait');
  assert(recordOf(fake, 1).includes('Good, but rename it'), 'all words');
});

test('R5.l: an error of the speech service, or no network, while the person dictates does not hold Bless up', async (b, fake) => {
  const { page, ctx, errors } = await inTable(b, fake);
  await listening(page, ctx);
  for (const [n, error] of [[1, 'network'], [3, 'audio-capture'], [4, 'aborted'], [5, 'no-speech']]) {
    await page.evaluate(() => { window.__sr = null; });
    await openItem(page, n);
    await comment(page, n, 'Fine.');
    await speakIn(page, '[data-item="' + n + '"] .answer-text');
    if (n === 1) await ctx.setOffline(true);
    await page.click(act(n, 'bless'));
    await waitsForWords(page, '[data-item="' + n + '"] .msg');
    await page.evaluate((e) => window.__fail(e), error);
    if (n === 1) {
      await until(async () => (await stored(page, 'se-flow.outbox')).length === 1, 1500, 'the answer waits for the network');
      await ctx.setOffline(false);
    }
    await until(() => fake.issues.get(n).labels.includes('se:input-blessed'), 8000, 'blessed after ' + error);
    assert(recordOf(fake, n).includes('Fine.'), 'with its words');
  }
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R5.l, R5.g: the person speaks on MVP and goes to another issue, or parks this one: the last words stay with the first; a refused answer comes back with them', async (b, fake) => {
  for (const n of [1, 2, 3]) fake.add(card(n, INPUT_BODY));
  const { page, ctx } = await open(b, fake, { poll: 60000, viewport: PHONE, touch: true, view: null });
  await listening(page, ctx);
  await until(async () => (await swCard(page)) === 1 && !(await greyed(page, BLESS)), 5000, 'the first');
  const to = async (n) => { await page.tap('#tabs [data-tab="plan"]'); if (!(await page.isVisible('.rd-sheet'))) await page.tap('[data-set="you"]'); const it = '.rd-sheet [data-road-item="acme/proj#' + n + '"] '; if (!(await page.isVisible(it + '.rd-answer'))) await page.tap(it + '.rd-row'); await page.tap(it + '.rd-answer', { timeout: 5000 }); };
  const speak = async () => { await page.evaluate(() => { window.__sr = null; }); if (!(await page.isVisible('#sw-text'))) await page.tap('#sw-acts [data-act="comment"]'); await speakIn(page, '#sw-text'); };
  await speak();
  await to(2);
  await sayNow(page, 'for the first');
  await page.evaluate(() => window.__end());
  eq((await swCard(page)) + await page.inputValue('#sw-text'), '2', 'the second has no word of it');
  await to(1);
  eq((await swCard(page)) + await page.inputValue('#sw-text') + await page.isVisible('#sw-text'), '1for the firsttrue', 'the first has them');
  await speak();
  await page.tap('#sw-acts [data-act="park"]');
  await until(async () => (await swCard(page)) !== 1, 5000, 'parked');
  await sayNow(page, 'and more');
  await page.evaluate(() => window.__end());
  eq(await page.inputValue('#sw-text'), '', 'the next one has none');
  await to(1);
  eq(await page.inputValue('#sw-text'), 'for the first and more', 'the parked one has all');
  // A word comes after the limit, and GitHub refuses the answer.
  await until(async () => !(await greyed(page, BLESS)), 5000, 'its text');
  await speak();
  fake.failFn = (r) => (r.method === 'POST' ? { status: 422, body: { message: 'nope' } } : null);
  const go = fake.hold();
  await page.tap(BLESS);
  await until(async () => (await swCard(page)) !== 1, 5000, 'the next one, after the limit');
  await sayNow(page, 'at last');
  go();
  await until(async () => /Not written: nope/.test(await page.textContent('#banner')), 5000, 'refused');
  await to(1);
  eq(await page.inputValue('#sw-text'), 'for the first and more at last', 'the words of the answer, and the late ones');
});

test('R5.s, R5.i: the rank that goes by a milestone comes from the saved copy too, with no network; a quiet poll asks for no milestone', async (b, fake) => {
  for (const n of [1, 2, 3]) fake.add({ number: n, title: 'AA' + n, body: INPUT_BODY });
  fake.add({ number: 20, title: 'M1 Milestone', labels: ['se:milestone'], blockedBy: [3] });
  const site = await hosted();                         // its service worker opens the page with no network
  const { page, ctx } = await open(b, fake, { poll: 150, site });
  await ready(page);
  await until(() => kept(page), 5000, 'the page is kept');
  const order = async () => (await ranks(page)).map((x) => x[1]).join();
  await until(async () => (await order()) === '3,1,2', 5000, 'the one a milestone waits for comes first');
  await until(async () => ((await savedState(page)).miles || []).length, 5000, 'saved');
  const from = fake.log.length, p0 = await polls(page);
  await until(async () => (await polls(page)) >= p0 + 4, 5000, 'four polls');
  eq(fake.log.slice(from).filter((r) => r.query.labels === 'se:milestone' || /\/20(\/|$)/.test(r.path)).length, 0, 'nothing asked');
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForSelector('[data-item="3"]');
  eq(await order(), '3,1,2', 'the same with no network');
});

// ---------- How many issues the agents finished in the last hour (SPEC R5.s) ----------
const DONE = '[data-queue="buffer"] > summary > .done';
const doneText = (page) => page.$eval(DONE, (x) => (x.checkVisibility() ? x.innerText : ''));
const minAgo = (min) => new Date(Date.now() - min * 60000).toISOString();
const handedIn = (min, to = 'wait-input') => ({ body: 'Handed in (' + to + ').\n\n<!-- flow:tool -->', created_at: minAgo(min) });
const repoComments = (r) => r.path.endsWith('/issues/comments');
// Two hand-ins, one that is too old, a merge, and three acts of the person: 3 issues.
function lastHour(fake) {
  fake.base = Date.now() - 10 * 60000;
  fake.add({ number: 1, title: 'AA1 Ready' });
  fake.add({ number: 2, title: 'AA2 Design', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY, comments: [handedIn(50), handedIn(20)] });
  fake.add({ number: 3, title: 'AA3 Blessed', labels: ['se:package', 'se:iter-2', 'se:input-blessed'], body: INPUT_BODY, comments: [handedIn(70), { body: answer('input', 'bless', INPUT_BODY), created_at: minAgo(5) }] });
  fake.add({ number: 4, title: 'AA4 Output', labels: ['se:package', 'se:iter-2', 'se:wait-output'], body: OUTPUT_BODY, comments: [handedIn(59.5, 'wait-output')] });
  fake.add({ number: 5, title: 'AA5 Merged', state: 'closed', state_reason: 'completed', closed_at: minAgo(30) });
  fake.add({ number: 6, title: 'AA6 Dropped', state: 'closed', state_reason: 'not_planned', closed_at: minAgo(30) });
}

test('R5.s: "how many items were done in the last hour": the header of the buffer says it, and nothing else on the page does', async (b, fake) => {
  lastHour(fake);
  for (const width of [360, 1280]) {
    const { page, ctx } = await open(b, fake, { poll: 150, viewport: { width, height: 800 } });
    await ready(page);
    await until(async () => (await doneText(page)) === '3 done in the last hour', 5000, 'the number at ' + width);
    eq(await page.$eval('[data-queue="buffer"] > summary', (s) => s.innerText.replace(/\s+/g, ' ').trim()), 'Buffer 2 3 done in the last hour', 'beside the count');
    eq(await page.$$eval('.done', (l) => l.length), 1, 'once');
    eq(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'nothing scrolls to the side');
    const fits = await page.$eval(DONE, (x) => { const a = x.getBoundingClientRect(), s = x.parentNode.getBoundingClientRect(), c = x.previousElementSibling.getBoundingClientRect(); return a.right <= s.right && a.left >= c.right && a.height < 30 && s.height < 60; });
    eq(fits, true, 'on one line beside the count');
    await ctx.close();
  }
});

test('R5.s: 0 done in the last hour stands there too; a hand-in and a merge raise it with the poll that brings them', async (b, fake) => {
  lastHour(fake);
  for (const n of [2, 4, 5]) fake.issues.delete(n);
  const { page } = await open(b, fake, { poll: 150 });
  await ready(page);
  await until(async () => (await doneText(page)) === '0 done in the last hour', 5000, 'none');
  fake.change(3, (i) => { i.comments.push(fake.mkComment({ ...handedIn(0, 'wait-output') })); i.labels = ['se:package', 'se:iter-2', 'se:wait-output']; });
  await until(async () => (await doneText(page)) === '1 done in the last hour', 5000, 'a result came in');
  fake.add({ number: 7, title: 'AA7 Ready' });
  fake.change(3, (i) => { i.state = 'closed'; i.state_reason = 'completed'; i.closed_at = minAgo(0); });
  await until(async () => (await items(page, 'buffer')).includes(7) && !(await items(page, 'waiting')).length, 5000, 'it is merged');
  eq(await doneText(page), '1 done in the last hour', 'the same issue, once');
});

test('R5.s, R5.i: the number of the last hour goes down with no read; a quiet poll asks nothing for it, and a change asks once', async (b, fake) => {
  lastHour(fake);
  const { page } = await open(b, fake, { poll: 150, init: () => { const now = Date.now; window.later = 0; Date.now = () => now() + window.later; } });
  await ready(page);
  await until(async () => (await doneText(page)) === '3 done in the last hour', 5000, 'three');
  eq(fake.log.filter(repoComments).length, 1, 'one read at the start');
  const p0 = await polls(page);
  await until(async () => (await polls(page)) >= p0 + 4, 5000, 'four polls');
  eq(fake.log.filter(repoComments).length, 1, 'none for quiet polls');
  fake.change(1, (i) => { i.title = 'AA1 New'; });
  await until(async () => (await page.textContent('[data-item="1"] .title')) === 'AA1 New', 5000, 'a change');
  await until(() => fake.log.filter(repoComments).length === 2, 5000, 'its read');
  const p1 = await polls(page);
  await until(async () => (await polls(page)) >= p1 + 2, 5000, 'two polls');
  eq(fake.log.filter(repoComments).length, 2, 'one for the change');
  const go = fake.hold();
  await page.evaluate(() => { window.later = 40000; });
  await until(async () => (await doneText(page)) === '2 done in the last hour', 8000, 'an hour is over for one');
  go();
});

test('R5.s: with an empty buffer its header stands with 0 and the number of the last hour, and has nothing to unfold; no other empty group does', async (b, fake) => {
  lastHour(fake);
  for (const n of [1, 3]) fake.issues.delete(n);
  const { page } = await open(b, fake, { poll: 150, viewport: { width: 360, height: 800 } });
  await ready(page);
  await until(async () => (await doneText(page)) === '3 done in the last hour', 5000, 'the number');
  const heads = () => page.$$eval('#queues .queue', (l) => l.filter((x) => x.checkVisibility()).map((x) => x.querySelector('.name').textContent + ' ' + x.querySelector('.count').textContent).join());
  eq(await heads(), 'Waiting for you 2,Buffer 0', 'the buffer alone stands empty');
  const head = '[data-queue="buffer"] > summary', isOpen = () => page.$eval('[data-queue="buffer"]', (d) => d.open), was = await isOpen();
  eq(await page.$eval(head, (s) => getComputedStyle(s, '::before').visibility), 'hidden', 'no sign of a fold');
  await page.click(head);
  eq(await isOpen(), was, 'a tap folds nothing');
  eq(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'nothing scrolls to the side');
  await pill(page, 'Group / Sort', 'group-step');
  eq((await heads()).includes('Buffer'), false, 'not in another grouping');
  await pill(page, 'Group / Sort', 'group-status');
  await menuShut(page);
  fake.add({ number: 7, title: 'AA7 Ready' });
  await until(async () => (await heads()) === 'Waiting for you 2,Buffer 1', 5000, 'a card comes');
  await page.click(head);
  eq(await isOpen(), !was, 'and it folds again');
});

test('R5.s: a repository where nothing changed in the last hour costs no read for its 0', async (b, fake) => {
  seedStates(fake);
  const { page } = await open(b, fake, { poll: 150 });
  await ready(page);
  await until(async () => (await doneText(page)) === '0 done in the last hour', 5000, 'none');
  eq(fake.log.filter(repoComments).length, 0, 'no read');
});

test('R5.s: no number of the last hour from the saved copy, with no network, or where its read fails; the next start takes up what it kept', async (b, fake) => {
  lastHour(fake);
  const site = await hosted();                         // its service worker opens the page with no network
  const { page, ctx } = await open(b, fake, { poll: 150, site });
  await ready(page);
  await until(() => kept(page), 5000, 'the page is kept');
  await until(async () => (await doneText(page)) === '3 done in the last hour', 5000, 'three');
  await page.waitForSelector('body[data-cache="saved"]');
  await ctx.setOffline(true);
  await until(async () => (await doneText(page)) === '', 5000, 'the network is gone');
  await page.reload();
  await page.waitForSelector('[data-item="1"]');
  await page.waitForTimeout(300);
  eq(await page.$$eval(DONE, (l) => l.map((x) => x.textContent).join()), '', 'the saved copy says none');
  await ctx.setOffline(false);
  await until(async () => (await doneText(page)) === '3 done in the last hour', 8000, 'back');
  eq(fake.log.filter(repoComments).length, 1, 'with no read of its own');
  fake.failFn = (r) => (repoComments(r) ? { status: 502 } : null);
  fake.change(1, (i) => { i.title = 'AA1 New'; });
  await until(async () => (await doneText(page)) === '', 5000, 'its read fails');
  eq(await page.textContent('[data-item="1"] .title'), 'AA1 New', 'the rest of the page goes on');
  fake.failFn = null;
  await until(async () => (await doneText(page)) === '3 done in the last hour', 5000, 'and again');
});

test('R5.s: with two repositories the number is of both, and there is none while one of them cannot be read', async (b, fake) => {
  lastHour(fake);
  fake.add({ repo: 'acme/other', number: 2, title: 'BB2 Design', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: INPUT_BODY, comments: [handedIn(20)] });
  const { page } = await open(b, fake, { poll: 150, storage: { 'se-flow.repos': 'acme/proj\nacme/other' } });
  await ready(page);
  await until(async () => (await doneText(page)) === '4 done in the last hour', 5000, 'of both');
  fake.forbidden.add('acme/other');
  await until(async () => (await doneText(page)) === '', 5000, 'one is not read');
});

// ---------- The progress map (SPEC R5.v) ----------
const MAP = '#plan [data-plan-repo="acme/proj"] .stream-map';
const dayIn = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, '0')).join('-'); };
const ago = (n) => new Date(Date.now() - n * 86400000).toISOString();
// The map asks from a day on, the road (R5.x) for all of them, or from a moment on.
const isDone = (r) => r.method === 'GET' && r.path.endsWith('/issues') && r.query.state === 'closed' && /^\d{4}-\d\d-\d\d$/.test(r.query.since);
// It stands in the list of all issues.
const openAll = (page) => page.$eval('#plan-all', (d) => { d.open = true; });
const onMap = async (...a) => { const r = await open(...a); await openAll(r.page); return r; };
const STREAM_FILE = `streams:
  S1: { title: Checks, elements: [Checks] }
  S2: { title: Pages, elements: [Pages] }
  S3: { title: Flow, elements: [Work] }
points:
  - { name: Story 12 runs, needs: [CK1, CK2] }
  - { name: Story 11 runs, needs: [ZZ9] }
`;
// Three streams: Checks with an issue in each state, Pages with one that waits for Checks, Flow with nothing. Fourteen issues were
// finished in 14 days: with one worker an issue takes a day.
function seedStreams(fake, { deadline, file = STREAM_FILE, done = 14 } = {}) {
  fake.base = Date.now() - 3600000;
  const body = (id, element) => `---\nid: ${id}\nelement: ${element}\nestimate_min: 10\n---\n`;
  const add = (number, id, element, over = {}) => fake.add({ number, title: `${id} Issue ${number}`, body: body(id, element), ...over, labels: ['se:package', 'se:iter-2', ...(over.labels || [])] });
  add(1, 'CK1', 'Checks', { labels: ['se:build'] });
  add(2, 'CK2', 'Checks', { labels: ['se:wait-input'] });
  add(3, 'CK3', 'Checks');
  add(4, 'CK4', 'Checks', { blockedBy: [3] });
  add(5, 'PG1', 'Pages', { blockedBy: [4] });
  for (let i = 0; i < done; i++) add(100 + i, `CK${50 + i}`, 'Checks', { state: 'closed', state_reason: 'completed', created_at: ago(30), closed_at: ago(2), updated_at: ago(2) });
  if (file) fake.files.set('acme/proj@:plan/streams.yaml', file);
  fake.files.set('acme/proj@:flow.yaml', `streams: plan/streams.yaml\nmax_workers: 1\n${deadline ? `deadline: ${deadline}\n` : ''}`);
}
const mapHead = async (page) => (await page.textContent(MAP + ' > summary .sm-head')).trim();
const mapSays = (page, text) => until(async () => { const t = await mapHead(page); if (t === text) return true; throw new Error('it says "' + t + '"'); }, 5000, 'the map says "' + text + '"');
const cells = (page, stream) => page.$$eval(`${MAP} [data-stream="${stream}"] > summary .sm-row > span`, (l) => l.map((x) => x.textContent));
const openMap = async (page) => { await page.click(MAP + ' > summary'); await page.waitForSelector(MAP + ' .sm-names', { state: 'attached' }); };
const short = (day) => { const [y, m, d] = day.split('-').map(Number); return `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]}${y === new Date().getFullYear() ? '' : ' ' + y}`; };

test('R5.v: the map shows for each stream what is left, when it ends and whether that is in time; it opens to its issues in their order (F58.b)', async (b, fake) => {
  const until4 = dayIn(4);
  seedStreams(fake, { deadline: until4 });
  const { page, errors, outside } = await onMap(b, fake, { view: 'plan' });
  await ready(page);
  await mapSays(page, `1 of 2 streams ends after ${short(until4)}`);
  eq(await page.$eval(MAP, (d) => d.open), false, 'folded at first');
  await openMap(page);
  eq(JSON.stringify(await cells(page, 'S1')), JSON.stringify(['Checks', '4', short(dayIn(4)), '0 d']), 'Checks');
  eq(JSON.stringify(await cells(page, 'S2')), JSON.stringify(['Pages', '1', short(dayIn(5)), '1 d late']), 'Pages');
  eq(JSON.stringify(await cells(page, 'S3')), JSON.stringify(['Flow', '0', '', '']), 'Flow has nothing left');
  eq(await page.$$eval(MAP + ' [data-stream="S1"] .sm-fill > span', (l) => l.map((x) => x.dataset.part).join()), 'working,waiting,ready,blocked', 'the parts of the bar');
  eq(await page.$$eval(MAP + ' .sm-until', (l) => l.length), 2, 'the line of the deadline in each bar');
  await page.click(MAP + ' [data-stream="S1"] > summary');
  await page.waitForSelector(MAP + ' [data-stream="S1"] .sm-words');
  eq((await page.textContent(MAP + ' [data-stream="S1"] .sm-words')).trim(), '1 in work, 1 waits for you, 1 ready, 1 blocked, 14 finished in 14 days', 'the bar in words');
  eq(await page.$$eval(MAP + ' [data-stream="S1"] .plan-row', (l) => l.map((x) => x.dataset.planItem)[0]), '1', 'what is in work comes first');
  assert((await page.textContent(MAP + ' [data-stream="S1"] [data-plan-item="1"] .state')).includes(`building · about ${short(dayIn(1))}`), 'its state and its day');
  await page.click(MAP + ' [data-stream="S2"] > summary');
  await page.waitForSelector(MAP + ' [data-stream="S2"] .state');
  assert((await page.textContent(MAP + ' [data-stream="S2"] .state')).endsWith('waits for #4 of Checks'), 'it names the other stream: ' + await page.textContent(MAP + ' [data-stream="S2"] .state'));
  // A new draw keeps what is open.
  fake.change(3, (i) => { i.labels.push('se:design'); });
  await until(async () => { const t = await page.textContent(MAP + ' [data-stream="S1"] .sm-words'); if (t.startsWith('2 in work')) return true; throw new Error(t); }, 5000, 'the map follows the poll');
  eq(await page.$eval(MAP + ' [data-stream="S2"]', (d) => d.open), true, 'the other stream is still open');
  eq(JSON.stringify(await page.$$eval('#plan .plan-repo > .plan-list [data-plan-item]', (l) => l.map((x) => Number(x.dataset.planItem)))), '[1,2,3,4,5]', 'the list below keeps its order');
  eq(errors.join() + outside.join(), '', 'no error, no other host');
});

test('R5.v: without a deadline the map says when the last stream ends; with too few finished issues it gives no day (F58.b)', async (b, fake) => {
  seedStreams(fake);
  const { page, ctx } = await onMap(b, fake, { view: 'plan' });
  await ready(page);
  await mapSays(page, `The last stream ends about ${short(dayIn(5))}`);
  await openMap(page);
  eq(await page.$(MAP + ' .sm-until'), null, 'no line');
  eq((await cells(page, 'S1'))[3], '', 'nothing to spare');
  await ctx.close();
  for (const i of [...fake.issues.values()]) if (i.state === 'closed' && i.number > 101) fake.issues.delete(i.number);
  const two = await onMap(b, fake, { view: 'plan' });
  await ready(two.page);
  await mapSays(two.page, '2 streams, no date yet');
  await openMap(two.page);
  eq((await two.page.textContent(MAP + ' .sm-note')).trim(), 'Too few finished issues for a date: 2 of 3.', 'why');
});

test('R5.v: an issue behind an open gate stands apart with its reason, and in no stream (F58.a)', async (b, fake) => {
  seedStreams(fake);
  fake.add({ number: 40, title: 'Gate 7', labels: ['se:milestone'], blockedBy: [1] });
  fake.add({ number: 6, title: 'PG2 Later', body: '---\nid: PG2\nelement: Pages\nestimate_min: 10\n---\n', blockedBy: [40] });
  const { page } = await onMap(b, fake, { view: 'plan' });
  await ready(page);
  await mapSays(page, `The last stream ends about ${short(dayIn(5))}`);
  await openMap(page);
  const said = await page.textContent(MAP + ' [data-refused="acme/proj#6"]');
  for (const w of ['#6 PG2 Later', '#6 waits for the open gate #40 Gate 7', 'expected', 'remedy']) assert(said.includes(w), 'refused says ' + w + ': ' + said);
  eq((await cells(page, 'S2'))[1], '1', 'the stream goes on without it');
});

test('R5.v: a green point is not reached while an issue is open; then the check of main colours it (F58.b)', async (b, fake) => {
  seedStreams(fake);
  fake.actions['acme/proj'] = { workflows: [{ id: 7, name: 'check', file: 'check.yml' }], runs: { 7: [{ conclusion: 'success', at: ago(1), says: [] }] } };
  const { page, ctx } = await onMap(b, fake, { view: 'plan' });
  await ready(page);
  await mapSays(page, `The last stream ends about ${short(dayIn(5))}`);
  await openMap(page);
  const point = (p, n) => p.$$eval(`${MAP} [data-point="${n}"] > summary .sm-row > span`, (l) => l.map((x) => x.textContent).join('|'));
  eq((await point(page, 'Story 12 runs')).replace(/\|\d+ [^|]*\|/, '|day|'), 'Story 12 runs|2|day|not reached', 'two are open');
  await until(async () => (await point(page, 'Story 11 runs')) === 'Story 11 runs|0||green', 5000, 'reached and green');
  await page.click(MAP + ' [data-point="Story 12 runs"] > summary');
  await page.waitForSelector(MAP + ' [data-point="Story 12 runs"] li');
  eq(await page.$$eval(MAP + ' [data-point="Story 12 runs"] li a', (l) => l.map((x) => x.href).join()), 'https://github.com/acme/proj/issues/1,https://github.com/acme/proj/issues/2', 'what it needs');
  await page.click(MAP + ' [data-point="Story 11 runs"] > summary');
  assert((await page.textContent(MAP + ' [data-point="Story 11 runs"] li')).includes('ZZ9 · no open issue'), 'an ID that nobody has shows');
  await ctx.close();
  fake.actions['acme/proj'].runs[7].unshift({ conclusion: 'failure', at: ago(0), says: ['x'] });
  const two = await onMap(b, fake, { view: 'plan' });
  await ready(two.page);
  await until(async () => two.page.$(MAP), 5000, 'the map');
  await openMap(two.page);
  await until(async () => (await point(two.page, 'Story 11 runs')) === 'Story 11 runs|0||red', 5000, 'red');
});

test('R5.v: the finished issues are asked only while the list of all issues is open, and no measured time is stored or sent (F58.b)', async (b, fake) => {
  seedStreams(fake);
  const { page } = await open(b, fake);
  await ready(page);
  const n = await polls(page);
  await until(async () => (await polls(page)) > n + 3, 5000, 'some polls');
  eq(fake.log.filter(isDone).length, 0, 'the list asks for none');
  await page.click('#tabs [data-tab="plan"]');
  const more = await polls(page);
  await until(async () => (await polls(page)) > more + 3, 5000, 'some polls');
  eq(fake.log.filter(isDone).length, 0, 'the road asks for none of them');
  await openAll(page);
  await mapSays(page, `The last stream ends about ${short(dayIn(5))}`);
  await page.click('#tabs [data-tab="queues"]');
  await page.click('#tabs [data-tab="plan"]');
  await page.waitForSelector(MAP);
  await openMap(page);
  await page.click(MAP + ' [data-stream="S1"] > summary');
  eq(fake.log.filter(isDone).length, 1, 'a second look within five minutes asks nothing');
  eq(fake.log.filter((r) => r.method !== 'GET').length, 0, 'only reads');
  const asked = fake.log.filter(isDone)[0].query;
  eq(JSON.stringify(Object.keys(asked).sort()), '["labels","per_page","since","state"]', 'what the address holds');
  await page.waitForTimeout(1200);
  const kept = await page.evaluate(async () => {
    const out = [JSON.stringify(localStorage)];
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise((ok, no) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = no; });
      for (const s of db.objectStoreNames) out.push(JSON.stringify(await new Promise((ok) => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => ok(r.result); })));
      db.close();
    }
    return out.join('\n');
  });
  assert(!/closed_at":"|"each"|"spare"/.test(kept), 'nothing measured is kept: ' + (/.{40}(closed_at":"|"each"|"spare").{40}/.exec(kept) || [''])[0]);
});

test('R5.v: with no streams file the groups are the streams; a file that is not there or has another form gives the reason, and the list stays (F58.b)', async (b, fake) => {
  seedStreams(fake);
  fake.files.set('acme/proj@:flow.yaml', 'max_workers: 1\n');
  let r = await onMap(b, fake, { view: 'plan' });
  await ready(r.page);
  await mapSays(r.page, `The last stream ends about ${short(dayIn(5))}`);
  await openMap(r.page);
  eq(await r.page.$$eval(MAP + ' .sm-stream', (l) => l.map((x) => x.dataset.stream).join()), 'CK1,CK2,CK3,CK4,PG1', 'the groups');
  await r.ctx.close();
  for (const [text, says] of [[null, 'plan/streams.yaml is not there'], ['streams: [1, 2]\n', 'has no map "streams"'], ['points: 3\nstreams: {}\n', 'points in another form']]) {
    fake.files.delete('acme/proj@:plan/streams.yaml');
    seedFile(fake, text);
    r = await onMap(b, fake, { view: 'plan' });
    await ready(r.page);
    await until(async () => (await mapHead(r.page)).includes(says), 5000, says);
    eq((await planRows(r.page)).length, 5, 'the list stays');
    await r.ctx.close();
  }
});
function seedFile(fake, text) {
  fake.files.set('acme/proj@:flow.yaml', 'streams: plan/streams.yaml\nmax_workers: 1\n');
  if (text != null) fake.files.set('acme/proj@:plan/streams.yaml', text);
}

test('R5.v: nothing scrolls to the side at 360, 412 and 1280 px, folded and open, with and without a deadline; without a token the map says so (F58.b)', async (b, fake) => {
  seedStreams(fake, { deadline: dayIn(400) });
  fake.add({ number: 7, title: 'CK7 ' + 'A_very_long_name_without_a_space'.repeat(4), body: '---\nid: CK7\nelement: Checks\nestimate_min: 10\n---\n', labels: ['se:package', 'se:iter-2', 'se:build', 'se:wait-input'] });
  for (const deadline of [true, false]) {
    if (!deadline) fake.files.set('acme/proj@:flow.yaml', 'streams: plan/streams.yaml\nmax_workers: 1\n');
    for (const width of [360, 412, 1280]) {
      const { page, ctx } = await onMap(b, fake, { view: 'plan', viewport: { width, height: 800 }, touch: width < 1000 });
      await ready(page);
      await until(async () => /^(The last|2 streams in time)/.test(await mapHead(page)), 5000, 'the map');
      await phoneCheck(page, `${width} folded`);
      await openMap(page);
      for (const s of await page.$$(MAP + ' .sm-stream > summary')) await s.click();
      await phoneCheck(page, `${width} open`);
      if (process.env.FLOW_SHOTS) await page.screenshot({ path: `${process.env.FLOW_SHOTS}/map-${width}-${deadline}.png`, fullPage: true });
      await ctx.close();
    }
  }
  const { page } = await onMap(b, fake, { view: 'plan', storage: { 'se-flow.token': '' } });
  await until(async () => page.$(MAP), 5000, 'a map with no token');
  eq(await mapHead(page), 'Not read yet', 'no token');
});

// ---------- The road of the Plan (SPEC R5.x) ----------
const P = ['se:package', 'se:iter-2'];
const AT = { built: { labels: [...P, 'se:wait-output'], body: OUTPUT_BODY }, provisional: { labels: [...P, 'se:wait-output', 'se:provisional'], body: OUTPUT_BODY }, blessed: { labels: [...P, 'se:build'] }, design: { labels: [...P, 'se:wait-input'], body: INPUT_BODY }, none: { labels: P } };
const onRoad = (fake, number, title, at, more) => fake.add({ number, title, ...AT[at], ...more });
// A branch of `n` issues, from the number `from` on.
const branch = (fake, name, from, n, at, more) => { for (let k = 0; k < n; k += 1) onRoad(fake, from + k, name + (k + 1) + ' Issue', typeof at === 'function' ? at(k) : at, more); };
const isClosedRead = (r) => r.method === 'GET' && r.path.endsWith('/issues') && r.query.state === 'closed';
const THUMB = { width: 412, height: 780 };
async function onPlan(b, fake, o) {
  const r = await open(b, fake, { view: 'plan', viewport: THUMB, touch: true, ...o });
  await ready(r.page);
  await r.page.waitForSelector('.rd-left button, #plan-unread:not([hidden])');
  return r;
}
// Everything is read: the lists, the links and the done ones.
const wholePlan = (page) => until(() => page.evaluate(() => !!document.querySelector('.rd-map .line-done') && !/[?+]/.test(document.querySelector('.rd-left').textContent)), 10000, 'all of the Plan');
const inSet = async (page, id) => { const b = await page.$('[data-set="' + id + '"]'); return b ? parseInt(await b.textContent(), 10) : null; };
const linesOf = (page) => page.$$eval('.rd-line', (l) => l.map((x) => x.dataset.line).join(' '));
const sheetRows = (page) => page.$$eval('.rd-sheet .rd-body > .rd-list > li', (l) => l.map((x) => (x.dataset.roadItem ? x.dataset.roadItem.split('#')[1] : x.textContent)).join(' '));
// The heights of the two borders on the screen, at the left of the map.
const bandOf = (page) => page.evaluate(() => { const y = (c) => { const r = document.querySelector('.rd-map .' + c).getBoundingClientRect(); return [r.top, r.bottom]; }, [a] = y('e-built'), [, z] = y('e-design'); return { top: a, low: z, head: document.querySelector('header').getBoundingClientRect().bottom, scroll: scrollY }; });

test('R5.x: the Plan has a line for each branch, the borders, and the goals; a tap shows the issues, and a poll moves them', async (b, fake) => {
  onRoad(fake, 1, 'AB1.1 One', 'built');
  onRoad(fake, 2, 'AB1.2 Two', 'provisional', { blockedBy: [1] });
  onRoad(fake, 3, 'AB1.3 Three', 'design', { blockedBy: [1] });
  onRoad(fake, 4, 'AB1 The goal', 'none', { blockedBy: [2, 3], body: '---\nkind: milestone\nestimate_min: 10\n---\n' });
  onRoad(fake, 5, 'AB1.0 Done', 'none', { state: 'closed', state_reason: 'completed' });
  const { page, errors } = await onPlan(b, fake);
  await wholePlan(page);
  eq((await page.textContent('.rd-totals')).trim(), '1 done3 wait for you3 blocked', 'the totals: the goal is blocked too');
  eq(await page.$$eval('.rd-marks button', (l) => l.map((x) => x.textContent).join()), '1built,1provisional,1designed,1no design', 'the marks: the goal is counted too');
  eq(await page.textContent('.rd-map .line-done'), '1/4', 'done of all under the name');
  await until(async () => (await page.textContent('.rd-rest')).startsWith('Waiting for you, blocks mostAB1.1 Oneresult waits for youblocks 3'), 5000, 'what the person can free: ' + await page.textContent('.rd-rest'));
  await page.tap('[data-line="AB"]', { position: { x: 20, y: 10 } });
  eq(await sheetRows(page), '1 doneAB1.0 Done 1 built 2 3 designed', 'the line, with its borders');
  await page.tap('.rd-sheet [data-road-item="acme/proj#3"] .rd-row');
  assert((await page.textContent('.rd-sheet [data-road-item="acme/proj#3"] .rd-more')).startsWith('blocked byAB1.1blocksAB1'), 'what it waits for, and what waits for it');
  eq(await page.getAttribute('.rd-sheet .rd-acts a', 'href'), 'https://github.com/acme/proj/issues/3', 'the way to the issue');
  await page.tap('.rd-sheet .rd-chips button >> text=AB1.1');
  eq(await page.getAttribute('.rd-sheet [data-road-item="acme/proj#1"] .rd-row', 'aria-expanded'), 'true', 'a blocker opens on its line');
  await page.tap('.rd-sheet .rd-chips button >> text=AB1.2');
  await page.tap('.rd-sheet .rd-chips >> text=AB1 >> nth=-1');
  eq(await page.textContent('.rd-sheet h3'), 'AB1 3 to go', 'the goal');
  eq(await sheetRows(page), '1 2 3 4', 'its way, the goal last');
  await page.tap('.rd-sheet [aria-label="Close"]');
  assert(!(await page.isVisible('.rd-sheet')), 'closed');
  fake.change(1, (i) => { i.state = 'closed'; i.state_reason = 'completed'; });
  await until(async () => (await inSet(page, 'done')) === 2, 5000, 'a poll brings the new done one');
  eq(await inSet(page, 'built'), null, 'and a mark with 0 goes');
  eq(fake.log.filter(isClosedRead).length, 1, 'with no read of the done ones');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R5.x: the Plan opens on the band between the borders; a scroll of the person before it wins', async (b, fake) => {
  branch(fake, 'AB', 1, 90, (k) => (k < 50 ? 'built' : k < 80 ? 'design' : 'none'));
  for (const viewport of [THUMB, { width: 360, height: 740 }, { width: 1280, height: 600 }]) {
    const { page, ctx } = await onPlan(b, fake, { viewport, touch: viewport.width < 900 });
    // The list came in page by page: the band is in sight, wherever the first map put it.
    await wholePlan(page);
    await scrollRests(page);
    const first = await bandOf(page);
    assert(first.scroll > 0 && first.top >= first.head && first.low <= viewport.height, viewport.width + ' px: in sight: ' + JSON.stringify(first));
    // With all of it on the device it opens in the middle.
    await page.click('#tabs [data-tab="queues"]');
    await page.evaluate(() => scrollTo(0, 0));
    await page.click('#tabs [data-tab="plan"]');
    const middle = async () => { const at = await bandOf(page); return (at.top + at.low) / 2 - (at.head + viewport.height) / 2; };
    await until(async () => Math.abs(await middle()) < 30, 5000, viewport.width + ' px: the band in the middle');
    await ctx.close();
  }
  const { page } = await onPlan(b, fake, { init: () => { const t = setInterval(() => { dispatchEvent(new Event('wheel')); if (document.body && document.body.dataset.ready) clearInterval(t); }, 5); } });
  await until(async () => (await page.$$('.rd-map .stop')).length === 90, 5000, 'all drawn');
  eq((await bandOf(page)).scroll, 0, 'the person moved it: no jump');
  // Where the band is in sight from the top, nothing moves.
  const few = createFake({ owner: 'acme', repo: 'proj' });
  branch(few, 'AB', 1, 6, 'design', { body: INPUT_BODY });
  await few.start();
  try { const r = await onPlan(b, few); await r.page.waitForSelector('.rd-map .stop'); eq((await bandOf(r.page)).scroll, 0, 'it stays at the top'); await r.ctx.close(); } finally { await few.stop(); }
});

test('R5.x: a map that fits the screen only until the done issues are read opens on the band too', async (b, fake) => {
  branch(fake, 'AB', 1, 40, 'design');
  for (let n = 101; n <= 130; n += 1) onRoad(fake, n, 'AB' + n + ' Done', 'none', { state: 'closed', state_reason: 'completed' });
  const low = async (height) => { const r = await onPlan(b, fake, { viewport: { width: 412, height } }); await until(async () => (await inSet(r.page, 'done')) === 30, 5000, 'the done ones'); await scrollRests(r.page); const at = await bandOf(r.page); await r.ctx.close(); return at; };
  const whole = await low(1400);
  eq(whole.scroll, 0, 'in sight from the top');
  const cut = await low(Math.floor(whole.low) - 10);
  assert(cut.scroll > 0 && cut.low < whole.low - 10, 'all of the band is in sight: ' + JSON.stringify(cut));
});

test('R5.x: a tap on a line opens the nearest stop in the sheet, and the stop stays in sight above it; closed, the page is where it was', async (b, fake) => {
  branch(fake, 'AB', 1, 70, 'design');
  branch(fake, 'CD', 101, 4, 'none');
  const { page, errors } = await onPlan(b, fake);
  await wholePlan(page);
  await page.evaluate(() => scrollTo(0, 60));
  await scrollRests(page);
  const stops = await page.$$eval('.rd-map .stop > circle:first-child', (l) => l.map((c) => { const r = c.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }));
  // Low on the screen, where the sheet will stand, and 9 px beside the stop.
  const [x, y] = stops.filter(([sx, sy]) => sx < 206 && sy < 700).pop();
  await page.touchscreen.tap(x + 9, y + 3);
  const it = '.rd-sheet .rd-item:has([aria-expanded="true"])';
  await page.waitForSelector(it);
  eq(await page.textContent('.rd-sheet h3'), 'AB 70 open', 'its line');
  const [sheet, on, item, body] = await page.evaluate((q) => { const box = (e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; }; return [box(document.querySelector('.rd-sheet')), [...document.querySelectorAll('.rd-map .stop.on')].map(box), box(document.querySelector(q)), box(document.querySelector('.rd-body'))]; }, it);
  eq(on.length, 1, 'one stop stands out');
  assert(on[0].bottom <= sheet.top && on[0].top > 52, 'above the sheet: ' + JSON.stringify([on, sheet]));
  assert(item.top >= body.top - 1 && item.top < body.bottom, 'its row is in sight');
  assert(sheet.bottom - sheet.top <= 780 * 0.55 + 1 && sheet.bottom === 780, 'at the bottom, at most 55 %');
  await page.keyboard.press('Escape');
  assert(!(await page.isVisible('.rd-sheet')), 'Escape closes it');
  eq(await page.evaluate(() => scrollY), 60, 'where it was');
  // The lit thing again closes too, and so does another view.
  for (const sel of ['[data-set="design"]', '[data-line="CD"]']) {
    const o = sel.includes('line') ? { position: { x: 20, y: 10 } } : {};
    await page.tap(sel, o);
    assert(await page.isVisible('.rd-sheet'), sel);
    await page.tap(sel, o);
    assert(!(await page.isVisible('.rd-sheet')), sel + ' again');
  }
  await page.tap('[data-set="none"]');
  await page.tap('#tabs [data-tab="queues"]');
  await page.tap('#tabs [data-tab="plan"]');
  assert(!(await page.isVisible('.rd-sheet')), 'opened new');
  // The keyboard has no point: Enter opens the line, and the focus stays.
  await page.focus('[data-line="CD"]');
  await page.keyboard.press('Enter');
  eq(await page.textContent('.rd-sheet h3'), 'CD 4 open', 'by key');
  eq(await page.evaluate(() => document.activeElement.dataset.line), 'CD', 'the focus');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R5.x: Answer opens MVP on that issue and keeps the text typed there', async (b, fake) => {
  branch(fake, 'AB', 1, 4, 'design');
  const { page } = await open(b, fake, { view: 'mvp', viewport: THUMB, touch: true });
  await ready(page);
  await until(async () => (await page.textContent('#sw-title')).includes('AB'), 5000, 'a first one');
  const first = await page.getAttribute('#sw-card', 'data-card'), other = first === '3' ? '2' : '3';
  await page.tap('#sw-acts [data-act="comment"]');
  await page.fill('#sw-text', 'half a sentence');
  await page.tap('#tabs [data-tab="plan"]');
  await page.tap('[data-set="you"]');
  await page.tap('.rd-sheet [data-road-item="acme/proj#' + other + '"] .rd-row');
  await page.tap('.rd-sheet .rd-answer');
  eq(await page.getAttribute('#sw-card', 'data-card'), other, 'that issue is on screen');
  assert(await page.isVisible('#swipe') && !(await page.isVisible('#plan')), 'in MVP');
  eq(await page.inputValue('#sw-text'), '', 'with its own text');
  await page.tap('#tabs [data-tab="plan"]');
  eq(await page.textContent('.rd-sheet h3'), 'Waiting for you 4', 'back in the list they came from');
  await page.tap('.rd-sheet [data-road-item="acme/proj#' + first + '"] .rd-row');
  await page.tap('.rd-sheet .rd-answer');
  eq(await page.inputValue('#sw-text'), 'half a sentence', 'the text of the first one');
  assert(!fake.log.some((r) => r.method !== 'GET'), 'nothing is written');
});

test('R5.x: "wait for you" is the number MVP has, and its list has the order of MVP', async (b, fake) => {
  onRoad(fake, 1, 'AB1 One', 'design', { labels: [...AT.design.labels, 'se:parked'] });
  onRoad(fake, 2, 'AB2 Two', 'design', { blockedBy: [4] });
  onRoad(fake, 3, 'AB3 Three', 'built');
  onRoad(fake, 4, 'AB4 Four', 'design');
  onRoad(fake, 5, 'AB5 Five', 'design', { labels: [...AT.design.labels, 'se:urgent'] });
  onRoad(fake, 6, 'AB6 No design in it', 'built', { body: '---\nid: AB6\n---\nNothing.' });
  const { page } = await open(b, fake, { view: 'mvp', viewport: THUMB, touch: true });
  await ready(page);
  const deck = await page.getAttribute('#swipe', 'data-deck');
  await page.tap('#tabs [data-tab="plan"]');
  await page.waitForSelector('[data-set="you"]');
  eq(await inSet(page, 'you'), deck.split(',').length, 'the number');
  await page.tap('[data-set="you"]');
  eq((await sheetRows(page)).replace(/ /g, ','), deck, 'the order');
});

test('R5.x: provisional has its own mark, stands under the built border and is in no number of built or done', async (b, fake) => {
  branch(fake, 'AB', 1, 6, (k) => (k < 2 ? 'built' : k < 5 ? 'provisional' : 'design'));
  onRoad(fake, 9, 'AB9 Built ahead, its design waits', 'design', { labels: [...AT.design.labels, 'se:provisional'] });
  onRoad(fake, 10, 'AB10 Done', 'none', { state: 'closed', state_reason: 'completed' });
  const { page } = await onPlan(b, fake);
  await until(async () => (await inSet(page, 'done')) === 1, 5000, 'the done one');
  eq([await inSet(page, 'built'), await inSet(page, 'provisional'), await inSet(page, 'design')].join(), '2,4,1', 'the label decides');
  const ys = await page.evaluate(() => { const mid = (e) => { const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2; }, all = (q) => [...document.querySelectorAll('.rd-map ' + q)].map(mid); return { built: all('.p-built'), ahead: all('.p-provisional'), edge: all('.e-built')[0], strokes: document.querySelectorAll('.rd-map .p-provisional .hatch').length }; });
  assert(Math.max(...ys.built) < ys.edge && Math.min(...ys.ahead) > ys.edge, 'under the border: ' + JSON.stringify(ys));
  eq(ys.strokes, 4, 'strokes, which show without colour');
  await page.tap('[data-set="provisional"]');
  assert((await page.textContent('.rd-sheet .rd-sub')).startsWith('provisional \u00b7 '), 'the row says it');
});

test('R5.x: without the label nothing says provisional', async (b, fake) => {
  branch(fake, 'AB', 1, 6, (k) => (k < 3 ? 'built' : 'design'));
  const { page } = await onPlan(b, fake);
  await page.tap('[data-line="AB"]', { position: { x: 20, y: 10 } });
  assert(!/provisional/i.test(await page.innerText('#plan')), 'no word');
  eq((await page.$$('#plan .p-provisional, #plan .hatch')).length, 0, 'no mark');
});

test('R5.x: the done issues are read once, with the Plan open, then with since; MVP and List never ask', async (b, fake) => {
  branch(fake, 'AB', 1, 3, 'design');
  for (let n = 101; n <= 230; n += 1) onRoad(fake, n, 'AB' + n + ' Done', 'none', { state: 'closed', state_reason: 'completed' });
  const { page } = await open(b, fake, { viewport: THUMB });
  await ready(page);
  await page.click('#tabs [data-tab="mvp"]');
  await page.click('#tabs [data-tab="queues"]');
  const p1 = await polls(page);
  await until(async () => (await polls(page)) >= p1 + 3, 5000, 'polls');
  eq(fake.log.filter(isClosedRead).length, 0, 'the List and MVP ask nothing');
  await page.click('#tabs [data-tab="plan"]');
  await until(async () => (await inSet(page, 'done')) === 130, 5000, 'all of them');
  const whole = fake.log.filter(isClosedRead);
  eq(whole.map((r) => (r.query.since || 'all') + ' ' + (r.query.page || 1)).join(), 'all 1,all 2', 'both pages');
  await page.click('#tabs [data-tab="queues"]');
  await page.click('#tabs [data-tab="plan"]');
  await page.waitForSelector('[data-set="done"]');
  eq(fake.log.filter(isClosedRead).length, 2, 'opened again in the same visit: none');
  await page.reload();
  await ready(page);
  eq(fake.log.filter(isClosedRead).length, 2, 'the next visit, in the List: none');
  await page.click('#tabs [data-tab="plan"]');
  await until(() => fake.log.filter(isClosedRead).length === 3, 5000, 'one more');
  assert(/^\d{4}-/.test(fake.log.filter(isClosedRead)[2].query.since), 'only what has changed since');
  eq(await inSet(page, 'done'), 130, 'and the number stands');
  // Forget token takes them from the device.
  assert((await page.evaluate(() => localStorage.getItem('se-flow.plan-done'))).includes('AB101 Done'), 'kept');
  await page.click('#menu > summary');
  await page.click('#menu [data-action="forget"]');
  await until(() => page.evaluate(() => localStorage.getItem('se-flow.plan-done') === null), 5000, 'gone');
});

test('R5.x: a dropped issue is not done; a reopened one is open again', async (b, fake) => {
  branch(fake, 'AB', 1, 3, 'design');
  onRoad(fake, 11, 'AB11 Done', 'none', { state: 'closed', state_reason: 'completed' });
  onRoad(fake, 12, 'AB12 Dropped', 'none', { state: 'closed', state_reason: 'not_planned' });
  const { page } = await onPlan(b, fake);
  await until(async () => (await inSet(page, 'done')) === 1, 5000, 'one is done');
  fake.change(1, (i) => { i.state = 'closed'; i.state_reason = 'not_planned'; });
  await until(async () => (await inSet(page, 'design')) === 2, 5000, 'the one dropped now is gone');
  eq(await inSet(page, 'done'), 1, 'and not done');
  fake.change(11, (i) => { i.state = 'open'; i.state_reason = 'reopened'; });
  await until(async () => (await inSet(page, 'none')) === 1, 5000, 'open again');
  eq(await inSet(page, 'done'), null, 'nothing is done');
});

test('R5.x: a repository that fails holds neither the jump nor the done ones of the others', async (b, fake) => {
  branch(fake, 'AB', 1, 90, (k) => (k < 50 ? 'built' : 'design'));
  onRoad(fake, 101, 'AB101 Done', 'none', { state: 'closed', state_reason: 'completed' });
  fake.forbidden.add('acme/locked');
  const { page } = await onPlan(b, fake, { storage: { 'se-flow.repos': 'acme/proj\nacme/locked' } });
  await until(async () => (await bandOf(page)).scroll > 0, 5000, 'the jump');
  await until(async () => (await inSet(page, 'done')) === 1, 5000, 'the done one');
  assert(!(await page.textContent('.rd-left')).includes('+'), 'no number is open for ever');
  assert(await page.isVisible('#repo-errors [data-repo="acme/locked"]'), 'its message');
});

test('R5.x: a poll that brings nothing new draws nothing; one that does keeps the order of the lines, the scroll and the sheet', async (b, fake) => {
  branch(fake, 'AB', 1, 60, (k) => (k < 10 ? 'built' : 'design'));
  branch(fake, 'CD', 101, 40, 'design');
  onRoad(fake, 201, 'CD41 Being built', 'blessed');
  const { page } = await onPlan(b, fake);
  await until(async () => (await bandOf(page)).scroll > 0, 5000, 'the jump');
  await wholePlan(page);
  eq(await linesOf(page), 'AB CD', 'the longest way first');
  await page.evaluate(() => { document.querySelector('.rd-map svg').id = 'was'; });
  // A change that no part of the road shows: the list is drawn again, the map is not.
  fake.change(201, (i) => { i.assignee = 'worker-a'; });
  const p1 = await polls(page);
  await until(async () => (await polls(page)) >= p1 + 5, 5000, 'polls');
  assert(await page.$('svg#was'), 'the same drawing');
  // 25 issues of AB close: CD has the longer way now, and the map gets lower. What stands in the middle of the screen stays there.
  await page.evaluate(() => scrollBy(0, 40));
  await scrollRests(page);
  const seen = () => page.evaluate(() => { const r = document.querySelectorAll('.rd-map .stop'); const l = [...document.querySelectorAll('.rd-map .p-design')]; return { n: r.length, last: l[l.length - 1].getBoundingClientRect().top }; });
  const was = await seen();
  for (let n = 11; n <= 35; n += 1) fake.change(n, (i) => { i.state = 'closed'; i.state_reason = 'completed'; });
  await until(async () => (await seen()).n === 76, 5000, 'they left');
  eq(await linesOf(page), 'AB CD', 'the lines keep their places');
  assert(Math.abs((await seen()).last - was.last) < 3, 'nothing moved under the eye: ' + JSON.stringify([was, await seen()]));
  // The list of a sheet stands still too, with the row that is opened in it.
  await page.tap('[data-set="design"]');
  await page.tap('.rd-sheet .rd-all');
  await page.$eval('.rd-sheet [data-road-item="acme/proj#120"] .rd-row', (x) => x.click());
  await page.$eval('.rd-sheet [data-road-item="acme/proj#120"]', (x) => { x.closest('.rd-body').scrollTop = x.offsetTop - 60; });
  const top = () => page.$eval('.rd-sheet [data-road-item="acme/proj#120"]', (x) => [Math.round(x.getBoundingClientRect().top), x.querySelector('.rd-row').getAttribute('aria-expanded')].join());
  const before = await top();
  for (let n = 101; n <= 105; n += 1) fake.change(n, (i) => { i.state = 'closed'; i.state_reason = 'completed'; });
  await until(async () => (await inSet(page, 'design')) === 60, 5000, 'five more left');
  eq(await top(), before, 'the opened row');
  // Opened again, the order is new.
  await page.tap('.rd-sheet [aria-label="Close"]');
  await page.click('#tabs [data-tab="queues"]');
  await page.click('#tabs [data-tab="plan"]');
  eq(await linesOf(page), 'CD AB', 'opened again');
});

test('R5.x: a blocker in another repository is a link to GitHub', async (b, fake) => {
  fake.add({ repo: 'acme/other', number: 7, title: 'Elsewhere', labels: ['bug'] });
  onRoad(fake, 1, 'AB1 One', 'design', { blockedBy: [{ repo: 'acme/other', number: 7 }] });
  onRoad(fake, 2, 'AB2 The goal', 'none', { blockedBy: [1], body: '---\nkind: milestone\nestimate_min: 10\n---\n' });
  const { page } = await onPlan(b, fake);
  await until(async () => (await page.textContent('.rd-goal')).includes('2 to go'), 5000, 'it counts on the way');
  eq((await page.$$('.rd-map .stop')).length, 1, 'and has no stop');
  await page.tap('.rd-goal');
  await page.tap('.rd-sheet [data-road-item="acme/proj#1"] .rd-row');
  eq(await page.$eval('.rd-sheet .rd-chips a', (a) => a.textContent + ' ' + a.href), 'acme/other#7 https://github.com/acme/other/issues/7', 'the link');
});

test('R5.x: no issue, one issue', async (b, fake) => {
  onRoad(fake, 5, 'AB5 Done', 'none', { state: 'closed', state_reason: 'completed' });
  const { page, errors } = await onPlan(b, fake);
  await until(async () => (await inSet(page, 'done')) === 1, 5000, 'the done one');
  eq((await page.innerText('#road')).trim(), '1 done', 'no map, no marks, no goals');
  assert(await page.isVisible('#plan-all > summary'), 'All issues');
  onRoad(fake, 1, 'AB1 One', 'none');
  await until(async () => (await page.$$('.rd-map .stop')).length === 1, 5000, 'one stop');
  eq(await linesOf(page), 'AB', 'its own name');
  eq((await page.innerText('#road')).replace(/\s+/g, ' ').trim(), '1 done 1 no design AB 1/2 built designed', 'both borders, no 0, no other word');
  fake.change(1, (i) => { i.body = '---\nkind: milestone\nestimate_min: 10\n---\n'; });
  await until(async () => (await page.$$('.rd-goal')).length === 1, 5000, 'nothing but a goal');
  await page.click('#tabs [data-tab="queues"]');
  await page.click('#tabs [data-tab="plan"]');
  eq((await page.innerText('#road')).replace(/\s+/g, ' ').trim(), '1 done 1 no design AB1 0 to go One', 'no empty map');
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R5.x: map and "All issues" show the same issues', async (b, fake) => {
  seedPlan(fake);
  onRoad(fake, 20, 'AB20 In no iteration', 'none', { labels: ['se:package'] });
  onRoad(fake, 21, 'AB21 In the backlog', 'none', { labels: ['se:package', 'se:backlog'] });
  onRoad(fake, 22, 'AB22 Of the iteration before', 'none', { labels: ['se:package', 'se:iter-1'] });
  const { page } = await open(b, fake);
  await ready(page);
  await openPlan(page);
  const both = async () => { const n = (await planRows(page)).sort((x, y) => x - y).join(), sum = await page.$$eval('.rd-marks b, .rd-marks .rd-n', (l) => l.reduce((m, x) => m + parseInt(x.textContent, 10), 0)); eq(sum, n.split(',').length, 'as many in the map'); return n; };
  eq(await both(), '1,2,3,5,6,7,20,21', 'those of no iteration too, not those of another one');
  await page.evaluate(() => localStorage.setItem('se-flow.iter', '2'));
  await page.reload();
  await ready(page);
  await openPlan(page);
  eq(await both(), '1,2,3,5,6,7', 'the person set the iteration');
});

// What the Plan said at any moment: its numbers, the places of the goals, and where the band stood on the screen.
const watchPlan = () => {
  window.said = [];
  const look = () => {
    const q = (s) => [...document.querySelectorAll(s)], t = (s) => q(s).map((x) => x.textContent);
    if (q('.rd-map .e-built').length && !document.querySelector('#plan').hidden) {
      const now = { blocked: (t('[data-set="blocked"] b')[0] || 'none'), goals: t('.rd-goal').map((x) => x.replace(/^(\S+?\d) ?([\d?+]+) to go.*$/, '$1 $2')).join(', '), done: q('.rd-line').map((l, n) => l.dataset.line + ' ' + (t('.line-done')[n] || '')).join(', '), held: t('.rd-held b').join(),
        mid: Math.round((q('.rd-map .e-built')[0].getBoundingClientRect().top + q('.rd-map .e-design')[0].getBoundingClientRect().bottom) / 2), low: Math.round(q('.rd-map .e-design')[0].getBoundingClientRect().bottom), y: Math.round(scrollY) };
      if (JSON.stringify(now) !== JSON.stringify(said[said.length - 1])) said.push(now);
    }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
};
const isLink = (r) => /\/dependencies\//.test(r.path);

test('R5.x: until the links and the done issues are read each number says that there may be more, and the goals keep their places', async (b, fake) => {
  onRoad(fake, 1, 'AB1 First', 'built');
  for (let n = 2; n <= 7; n += 1) onRoad(fake, n, 'AB' + n + ' Next', 'design', { blockedBy: [n - 1] });
  const goal = { body: '---\nkind: milestone\nestimate_min: 10\n---\n' };
  onRoad(fake, 20, 'GO1 Leads on', 'none', { ...goal, blockedBy: [3] });
  onRoad(fake, 21, 'GO2 The end', 'none', { ...goal, blockedBy: [7, 20] });
  onRoad(fake, 22, 'GO3 Alone', 'none', { ...goal, blockedBy: [7] });
  onRoad(fake, 40, 'AB40 Done', 'none', { state: 'closed', state_reason: 'completed' });
  for (let n = 1; n <= 4; n += 1) onRoad(fake, n, 'AB9' + n + ' Done there', 'none', { repo: 'acme/other', state: 'closed', state_reason: 'completed' });
  onRoad(fake, 9, 'CD1 Elsewhere', 'design', { repo: 'acme/other' });
  let stop = true;
  fake.delayFn = (r) => (isLink(r) ? 120 : isClosedRead(r) && r.path.includes('/other/') ? 700 : 0);
  // GitHub says no to the links at first, as it does where the page has asked too much.
  fake.failFn = (r) => (stop && isLink(r) ? { status: 500, body: { message: 'no' } } : null);
  const { page } = await open(b, fake, { view: 'mvp', viewport: THUMB, touch: true, poll: 300, storage: { 'se-flow.repos': 'acme/proj\nacme/other' }, init: watchPlan });
  await ready(page);
  await page.tap('#tabs [data-tab="plan"]');
  await page.waitForSelector('.rd-goal');
  eq(await page.textContent('[data-set="blocked"]'), '? blocked', 'nothing is known yet');
  assert((await page.$$eval('.rd-left-over', (l) => l.map((x) => x.textContent))).every((x) => /^(\?|\d+\+) to go$/.test(x)), 'the goals: ' + await page.textContent('.rd-goals'));
  // By script: the answers that come in draw the page again and again.
  const press = (sel) => page.$eval(sel, (x) => x.click());
  await press('.rd-goal');
  assert(/(\?|\+) to go$/.test(await page.textContent('.rd-sheet h3')), 'its list: ' + await page.textContent('.rd-sheet h3'));
  await press('.rd-sheet [aria-label="Close"]');
  await press('[data-set="blocked"]');
  eq(await page.textContent('.rd-sheet h3'), 'Blocked ?', 'the list of the blocked');
  await press('.rd-sheet [aria-label="Close"]');
  stop = false;
  await wholePlan(page);
  // It is written down once in each frame, so the last state stands there one frame later.
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
  const said = await page.evaluate(() => window.said), last = said[said.length - 1];
  eq(last.blocked, '9', 'the blocked');
  eq(await page.$$eval('.rd-goal-col', (l) => l.map((x) => [...x.querySelectorAll('.rd-goal-name')].map((g) => g.textContent).join(' ')).join(' | ')), 'GO13 to go GO28 to go | GO37 to go', 'the goals: one that leads into another above it');
  eq(last.done, 'AB 5/12, CD 0/1', 'done of all');
  const bad = said.filter((x) => (!/[?+]/.test(x.blocked) && x.blocked !== '9') || x.goals.split(', ').some((g) => !/[?+]/.test(g) && !last.goals.includes(g)) || x.done.split(', ').some((d) => /\/\d/.test(d) && !last.done.includes(d)));
  eq(JSON.stringify(bad), '[]', 'no number that is firm and wrong');
  const places = said.map((x) => x.goals.replace(/ [\d?+]+/g, '')).filter((x, n, all) => x !== all[n - 1]);
  assert(places.length <= 2, 'the goals changed places: ' + places.join(' | '));
});

test('R5.x: the Plan opens on the band with the first map, and the band stands still while the rest is read', async (b, fake) => {
  branch(fake, 'AB', 1, 34, (k) => (k < 6 ? 'built' : 'design'), { blockedBy: [90] });
  onRoad(fake, 90, 'CD1 Before all', 'built');
  for (let n = 101; n <= 130; n += 1) onRoad(fake, n, 'AB' + n + ' Done', 'none', { state: 'closed', state_reason: 'completed' });
  const opened = async (viewport, slow) => {
    fake.delayFn = (r) => (slow && isClosedRead(r) ? slow : slow && isLink(r) ? 300 : 0);
    const { page, ctx } = await open(b, fake, { view: 'mvp', viewport, touch: true, init: watchPlan });
    await ready(page);
    await page.tap('#tabs [data-tab="plan"]');
    await wholePlan(page);
    await scrollRests(page);
    const said = await page.evaluate(() => window.said);
    await ctx.close();
    return said;
  };
  const tall = await opened({ width: 360, height: 1400 }, 0), whole = tall[tall.length - 1];
  assert(whole.y === 0 && whole.low < 1300, 'in sight from the top: ' + JSON.stringify(whole));
  // On this screen the first map fits, and the whole one does not. A slow network: the done ones come after more than 5 s.
  const height = whole.low - 40, said = await opened({ width: 360, height }, 5600), end = said[said.length - 1];
  assert(said[0].y === 0 && said[0].low < height && end.y > 0, 'the case: ' + JSON.stringify([said[0], end]));
  for (const x of said) assert(x.low <= height && Math.abs(x.mid - said[0].mid) <= 50, 'the band is in sight, where it was: ' + JSON.stringify(said));
  // On this one not even the first does: the page is there at once, and nothing moves later.
  const low = 420, small = await opened({ width: 360, height: low }, 600);
  assert(small[0].y > 0, 'at once: ' + JSON.stringify(small[0]));
  for (const x of small) assert(Math.abs(x.mid - (53 + low) / 2) < 30, 'and it stays: ' + JSON.stringify(small));
});

test('R5.x: a repository that comes or goes while the Plan is open orders the lines anew', async (b, fake) => {
  for (const [k, name] of ['CK', 'MO', 'PG', 'PS', 'RD', 'SE', 'TP', 'UX', 'WW', 'ZZ'].entries()) for (let n = 0; n < 3 + k; n += 1) onRoad(fake, 100 * k + n + 1, name + (n + 1) + ' Issue', 'design', { repo: 'acme/other' });
  branch(fake, 'AB', 1, 6, 'design');
  const { page } = await onPlan(b, fake, { storage: { 'se-flow.repos': 'acme/proj\nacme/other' } });
  await wholePlan(page);
  const all = 'ZZ WW UX TP SE RD AB PS others';
  eq(await linesOf(page), all, 'the longest way first');
  await page.click('#where > summary');
  await page.click('#where [data-remove="acme/other"]');
  await until(async () => (await linesOf(page)) === 'AB', 5000, 'no line that has nothing');
  eq(await page.textContent('.rd-map .line-done'), '0/6', 'its numbers');
  await page.click('#where [data-act="add"]');
  await page.fill('#a-repo', 'acme/other');
  await page.click('#a-add');
  await until(async () => (await linesOf(page)) === all, 10000, 'the same as before');
});

test('R5.x: what a number or a branch name marks stands above the sheet', async (b, fake) => {
  branch(fake, 'TPL', 1, 30, 'design');
  branch(fake, 'PS', 101, 20, (k) => (k < 8 ? 'built' : k < 14 ? 'design' : 'none'));
  for (let n = 201; n <= 240; n += 1) onRoad(fake, n, 'PS' + n + ' Done', 'none', { state: 'closed', state_reason: 'completed' });
  for (const viewport of [THUMB, { width: 360, height: 740 }]) {
    const { page, ctx } = await onPlan(b, fake, { viewport });
    await wholePlan(page);
    const lit = () => page.evaluate(() => { const [top] = [document.querySelector('.rd-sheet').getBoundingClientRect().top], head = document.querySelector('header').getBoundingClientRect().bottom, l = [...document.querySelectorAll('.rd-map .stop.on')].map((e) => e.getBoundingClientRect()); return [l.filter((r) => r.top >= head && r.bottom <= top).length, l.length]; });
    for (const [sel, least] of [['[data-set="built"]', 1], ['[data-set="design"]', 0.8], ['[data-set="none"]', 1], ['[data-line="TPL"]', 0.9], ['[data-line="PS"]', 0.8]]) {
      const o = sel.includes('line') ? { position: { x: 20, y: 10 } } : {};
      await page.evaluate(() => scrollTo(0, 0));
      const y = await page.evaluate(() => scrollY);
      await page.tap(sel, o);
      const [seen, of] = await lit();
      assert(of > 5 && seen >= of * least, sel + ' at ' + viewport.width + ': ' + seen + ' of ' + of);
      await page.tap('.rd-sheet [aria-label="Close"]');
      eq(await page.evaluate(() => scrollY), y, 'closed, the page is where it was');
    }
    await ctx.close();
  }
});

test('R5.x: an opened row shows its buttons, and the list of the page behind the sheet stays as it was', async (b, fake) => {
  for (let n = 1; n <= 12; n += 1) onRoad(fake, n, 'AB' + n + ' Waits', 'design');
  for (let n = 1; n <= 12; n += 1) onRoad(fake, 100 + n, 'CD' + n + ' Is held', 'none', { blockedBy: [n] });
  const { page } = await onPlan(b, fake);
  await wholePlan(page);
  const behind = () => page.$$eval('.rd-rest .rd-item', (l) => l.length + ' ' + l.filter((x) => x.querySelector('[aria-expanded="true"]')).length);
  await until(async () => (await behind()) === '7 0', 5000, 'six, and the rest');
  const inSight = (box) => page.evaluate((q) => { const r = document.querySelector(q + ' .rd-answer').getBoundingClientRect(); return r.top > 53 && r.bottom <= innerHeight; }, box);
  await page.tap('[data-set="you"]');
  const last = await page.evaluate(() => { const end = document.querySelector('.rd-body').getBoundingClientRect().bottom, l = [...document.querySelectorAll('.rd-sheet .rd-row')].filter((r) => r.getBoundingClientRect().bottom <= end); return l[l.length - 1].closest('[data-road-item]').dataset.roadItem; });
  await page.tap('.rd-sheet [data-road-item="' + last + '"] .rd-row');
  assert(await inSight('.rd-sheet'), 'Answer in the sheet');
  eq(await behind(), '7 0', 'the page behind it');
  // Answer, and back: the same list at the same place.
  const at = () => page.$eval('.rd-sheet [data-road-item="' + last + '"]', (x) => [Math.round(x.getBoundingClientRect().top), x.querySelector('.rd-row').getAttribute('aria-expanded'), document.querySelector('.rd-sheet h3').textContent].join());
  const was = await at();
  await page.tap('.rd-sheet .rd-answer');
  await page.tap('#tabs [data-tab="plan"]');
  eq(await at(), was, 'back from Answer');
  // From another view the Plan opens new.
  await page.tap('#tabs [data-tab="queues"]');
  await page.tap('#tabs [data-tab="plan"]');
  assert(!(await page.isVisible('.rd-sheet')), 'no sheet');
  // In the list of the page too.
  const row = await page.$('.rd-rest .rd-item:nth-child(6) .rd-row');
  await page.evaluate(() => scrollTo(0, 0));
  await row.evaluate((e) => { scrollBy(0, e.getBoundingClientRect().bottom - innerHeight); });
  await row.tap();
  assert(await inSight('.rd-rest'), 'Answer in the list of the page');
});

test('R5.x: a milestone is a goal, and in no number of the issues', async (b, fake) => {
  branch(fake, 'AB', 1, 4, 'none');
  fake.add({ number: 50, title: 'First release', labels: ['se:milestone'], body: '---\nkind: milestone\n---\n', blockedBy: [1, 2, 3] });
  onRoad(fake, 9, 'AB9 After it', 'none', { blockedBy: [50] });
  const { page } = await onPlan(b, fake);
  await wholePlan(page);
  eq((await page.textContent('.rd-goal')).trim(), '#503 to goFirst release', 'the goal');
  eq(await page.textContent('.rd-marks'), '5no design', 'the numbers');
  await page.tap('.rd-goal');
  eq(await sheetRows(page), '1 2 3 50', 'its way');
  await page.tap('.rd-sheet [data-road-item="acme/proj#50"] .rd-row');
  await page.tap('.rd-sheet .rd-chips button >> text=AB9');
  eq(await page.textContent('.rd-sheet h3'), 'AB 5 open', 'what waits for it');
  await page.tap('.rd-sheet .rd-chips button >> text=#50');
  eq(await page.textContent('.rd-sheet h3'), '#50 3 to go', 'and back');
});

test('R5.x: while GitHub wants the page to wait the Plan asks nothing, and then it reads', async (b, fake) => {
  branch(fake, 'AB', 1, 4, 'none', { blockedBy: [9] });
  onRoad(fake, 9, 'AB9 Before them', 'none');
  onRoad(fake, 10, 'AB10 Done', 'none', { state: 'closed', state_reason: 'completed' });
  // Its minute is short.
  const init = () => { const { setTimeout } = window; window.setTimeout = (fn, ms, ...x) => setTimeout(fn, ms === 60000 ? 300 : ms, ...x); };
  for (const view of ['queues', 'mvp']) {
    const { page, ctx } = await open(b, fake, { view, poll: 300, viewport: THUMB, init });
    await ready(page);
    fake.failFn = () => ({ status: 403, headers: { 'Retry-After': '3' }, body: { message: 'You have exceeded a secondary rate limit.' } });
    await until(() => page.evaluate(() => document.querySelector('#banner').dataset.kind === 'paused'), 5000, 'the pause');
    const n = fake.log.length;
    await page.click('#tabs [data-tab="plan"]');
    await page.waitForTimeout(1500);
    eq(fake.log.slice(n).map((r) => r.path).join(), '', 'from ' + view + ': nothing is asked');
    fake.failFn = null;
    await wholePlan(page);
    eq(await inSet(page, 'done'), 1, 'and all is read after it');
    await ctx.close();
  }
});

test('R5.x: a map without width is not drawn and is no error; it draws once it has one, with what came meanwhile', async (b, fake) => {
  onRoad(fake, 1, 'AB1.1 One', 'built');
  const { page, errors } = await onPlan(b, fake);
  await wholePlan(page).catch(() => {});
  await page.evaluate(() => { document.querySelector('main').style.display = 'none'; });
  onRoad(fake, 2, 'CD1.1 Two', 'design');
  const n = await polls(page);
  await until(async () => (await polls(page)) > n + 3, 5000, 'polls while it is off the screen');
  eq(await linesOf(page), 'AB', 'nothing is drawn');
  await page.evaluate(() => { document.querySelector('main').style.display = ''; });
  await until(async () => (await linesOf(page)) === 'AB CD', 5000, 'the new line');
  eq(await page.$$eval('.rd-map .edge-word', (l) => l.map((x) => x.textContent).join()), 'built,designed', 'and the words of the borders');
  // A start on the Plan, with the page off the screen.
  const next = await open(b, fake, { view: 'plan', viewport: THUMB, touch: true, init: () => document.addEventListener('DOMContentLoaded', () => { document.querySelector('main').style.display = 'none'; }) });
  await ready(next.page);
  await until(async () => (await polls(next.page)) > 2, 5000, 'polls off the screen');
  await next.page.evaluate(() => { document.querySelector('main').style.display = ''; });
  await until(async () => (await next.page.$$('.rd-map .edge-word')).length === 2, 5000, 'the map after such a start');
  errors.push(...next.errors);
  eq(JSON.stringify(errors), '[]', 'no page errors');
});

test('R5.x: a done issue stays on its line, also where the ID stands only in its text', async (b, fake) => {
  for (let n = 1; n <= 6; n += 1) onRoad(fake, n, 'Write part ' + n, 'none', { body: '---\nid: AB' + n + '\nestimate_min: 10\n---\n' });
  branch(fake, 'CD', 11, 4, 'none');
  onRoad(fake, 21, 'Closed before', 'none', { body: '---\nid: AB21\nestimate_min: 10\n---\n', state: 'closed', state_reason: 'completed' });
  const { page } = await onPlan(b, fake);
  await wholePlan(page);
  for (const n of [1, 2]) fake.change(n, (i) => { i.state = 'closed'; i.state_reason = 'completed'; });
  await until(async () => (await inSet(page, 'done')) === 3, 5000, 'they are done');
  eq(await page.$$eval('.rd-line', (l) => l.map((x, n) => x.dataset.line + ' ' + document.querySelectorAll('.line-done')[n].textContent).join()), 'AB 3/7,CD 0/4', 'on the line of their ID');
});

test('R5.x: a record of the done issues in another shape is read anew, and stops nothing', async (b, fake) => {
  branch(fake, 'AB', 1, 3, 'none');
  onRoad(fake, 9, 'AB9 Done', 'none', { state: 'closed', state_reason: 'completed' });
  for (const kept of ['null', '[]', '7', 'no json', '{"acme/proj":[1]}', '{"acme/proj":null}', '{"acme/proj":{"at":"2026-01-01T00:00:00Z","list":[7]}}', '{"acme/proj":{"at":"","list":{}}}']) {
    const { page, ctx, errors } = await open(b, fake, { view: 'plan', viewport: THUMB, storage: { 'se-flow.plan-done': kept } });
    await ready(page);
    await until(async () => (await inSet(page, 'done')) === 1, 5000, kept);
    eq(JSON.stringify(errors), '[]', kept);
    await ctx.close();
  }
});

test('R5.x: the words "built" and "designed" lie on no stop and on no thick line', async (b, fake) => {
  const free = async (o) => {
    const { page, ctx } = await onPlan(b, fake, o);
    await wholePlan(page);
    const hit = await page.evaluate(() => {
      const box = (e) => e.getBoundingClientRect(), bad = [], words = [...document.querySelectorAll('.rd-map .edge-word')];
      const over = (a, z) => a.left < z.right && a.right > z.left && a.top + 3 < z.bottom && a.bottom - 3 > z.top;
      for (const w of words) {
        const a = box(w);
        for (const s of document.querySelectorAll('.rd-map .stop')) if (over(a, box(s))) bad.push(w.textContent + ' on a stop');
        for (const p of document.querySelectorAll('.rd-map .join.many')) { const from = box(p.ownerSVGElement); for (let n = 0; n <= p.getTotalLength(); n += 3) { const c = p.getPointAtLength(n), at = { left: from.left + c.x, right: from.left + c.x, top: from.top + c.y, bottom: from.top + c.y }; if (over(a, at)) { bad.push(w.textContent + ' on a thick line'); break; } } }
        if (a.left < 0 || a.right > innerWidth) bad.push(w.textContent + ' outside');
      }
      if (words.length !== 2 || over(box(words[0]), box(words[1]))) bad.push('one on the other');
      return bad.join();
    });
    eq(hit, '', JSON.stringify(o));
    await ctx.close();
  };
  branch(fake, 'AB', 1, 6, (k) => (k ? 'none' : 'design'));
  await free({});
  for (const [k, name] of ['TPL', 'PS', 'SE', 'RD', 'CK', 'PG', 'MOD', 'LN', 'QA'].entries()) branch(fake, name, 100 * (k + 1), 14 - k, (n) => (n < k ? 'built' : n < (k ? 9 : 99) ? 'design' : 'none'));
  onRoad(fake, 2000, 'GO1 The goal', 'none', { body: '---\nkind: milestone\nestimate_min: 10\n---\n', blockedBy: Array.from({ length: 14 }, (_, n) => 100 + n).concat([800, 801, 802]) });
  await free({});
  await free({ viewport: { width: 360, height: 740 } });
  await free({ viewport: { width: 1280, height: 900 }, touch: false });
});

test('R5.x: 400 issues draw in under 100 ms, on 9 lines at 412 px and 8 at 360 px, each 44 px wide or more', async (b, fake) => {
  for (let k = 0; k < 400; k += 1) onRoad(fake, k + 1, 'ABCDEFGHIJKLMN'[k % 14] + 'X' + k + ' Issue', ['none', 'blessed', 'none', 'none'][k % 4], { blockedBy: k > 20 ? [1 + (k * 7) % 20] : [] });
  for (const [width, n] of [[412, 9], [360, 8]]) {
    const { page, ctx } = await onPlan(b, fake, { viewport: { width, height: 780 }, init: () => { window.ms = []; addEventListener('DOMContentLoaded', () => new MutationObserver(() => window.ms.push(Number(document.querySelector('#road').dataset.ms))).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-ms'] })); } });
    await until(async () => (await page.$$('.rd-map .stop')).length === 400, 15000, 'all of them');
    const wide = await page.$$eval('.rd-line', (l) => l.map((x) => x.getBoundingClientRect().width));
    eq(wide.length, n, 'lines at ' + width);
    assert(Math.min(...wide) >= 44, 'the least: ' + Math.min(...wide));
    // The best of some draws: the machine of the tests has other work too.
    const ms = await page.evaluate(() => { const b0 = '[data-line="others"]', all = []; for (let k = 0; k < 8; k += 1) { const t = performance.now(); document.querySelector(b0).click(); document.body.offsetHeight; all.push(performance.now() - t); } return Math.min(...all); });
    assert(ms < 100, 'a draw took ' + ms + ' ms');
    await page.evaluate(() => { window.ms = []; });
    for (let k = 1; k <= 6; k += 1) { fake.change(k, (i) => { i.title += '!'; }); await until(() => page.evaluate((j) => window.ms.length >= j, k), 15000, 'draw ' + k); }
    const data = await page.evaluate(() => window.ms);
    assert(Math.min(...data) < 100, 'a draw of new data took ' + data);
    await ctx.close();
  }
});

test('R5.x: each button of the Plan is 44 px or more, nothing scrolls to the side, and the words can be read, on a phone and a computer, light and dark', async (b, fake) => {
  branch(fake, 'AB', 1, 14, (k) => ['built', 'provisional', 'blessed', 'design', 'none'][k % 5], { });
  branch(fake, 'MOD', 101, 12, 'design', { blockedBy: [1] });
  branch(fake, 'TPL', 201, 9, 'none', { blockedBy: [101] });
  onRoad(fake, 301, 'MOD1 ' + WORD, 'none', { blockedBy: [101, 201], body: '---\nkind: milestone\nestimate_min: 10\n---\n' });
  onRoad(fake, 302, 'Q1 One', 'none');
  onRoad(fake, 303, 'R1 Two', 'none', { blockedBy: [301] });
  for (let n = 401; n <= 520; n += 1) onRoad(fake, n, 'Q' + n + ' Done', 'none', { state: 'closed', state_reason: 'completed' });
  for (const [width, scheme] of [[360, 'light'], [412, 'dark'], [1280, 'light'], [1280, 'dark']]) {
    const { page, ctx } = await onPlan(b, fake, { viewport: { width, height: 780 }, touch: width < 900, poll: 60000 });
    await page.emulateMedia({ colorScheme: scheme });
    await until(async () => (await inSet(page, 'done')) === 120, 5000, 'the done ones');
    const look = async (what) => {
      const where = what + ' at ' + width + ' px, ' + scheme;
      await drawn(page);
      eq((await sideways(page)).join('; '), '', where);
      await phoneCheck(page, where);
      const found = await page.evaluate(() => {
        const rgb = (c) => c.match(/[\d.]+/g).slice(0, 3).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
        const light = (c) => { const [r, g, bl] = rgb(c); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; };
        const ground = (e) => { for (let x = e; x; x = x.parentElement) { const c = getComputedStyle(x).backgroundColor; if (!/, 0\)$/.test(c)) return c; } return 'rgb(255,255,255)'; };
        const bad = [];
        for (const e of document.querySelectorAll('#road button, #road a, #road summary, #plan-all summary, #plan-all label, #plan-all a')) { const r = e.getBoundingClientRect(); if (r.width && (r.width < 44 || r.height < 44)) bad.push(e.outerHTML.slice(0, 80) + ' ' + r.width + 'x' + r.height); }
        for (const e of document.querySelectorAll('#road *')) {
          if (![...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim()) || !e.getClientRects().length || e.closest('.stop')) continue;
          const c = getComputedStyle(e), [x, y] = [light(e.closest('svg') ? c.fill : c.color), light(ground(e))].sort((a, z) => z - a);
          if ((x + 0.05) / (y + 0.05) < 4.5) bad.push('"' + e.textContent + '" ' + ((x + 0.05) / (y + 0.05)).toFixed(1));
        }
        // The frame of a pressed mark does not touch its word, and each fold shows that it opens.
        for (const x of document.querySelectorAll('.rd-marks button')) { const w = document.createRange(); w.selectNodeContents(x.lastChild); const [i, o] = [w.getBoundingClientRect(), x.getBoundingClientRect()]; if (i.left - o.left < 3 || o.right - i.right < 3) bad.push('the frame of ' + x.textContent); }
        for (const x of document.querySelectorAll('.rd-done > summary, #plan-all > summary')) if (!/^"[\u25b8\u25be]"/.test(getComputedStyle(x, '::after').content)) bad.push('no triangle: ' + x.textContent);
        // No name touches the next one.
        const names = [...document.querySelectorAll('.rd-map .line-name, .rd-map .line-done')].map((t) => t.getBoundingClientRect());
        for (const a of names) for (const z of names) if (a !== z && Math.abs(a.top - z.top) < 2 && a.left < z.left && a.right > z.left) bad.push('two names touch');
        return bad;
      });
      eq(found.join('\n'), '', where);
    };
    const tap = (sel, o = {}) => (width < 900 ? page.tap(sel, o) : page.click(sel, o));
    await look('the map');
    await tap('[data-line="MOD"]', { position: { x: 20, y: 10 } });
    await tap('.rd-sheet .rd-item[data-road-item] .rd-row');
    await look('a line');
    await tap('.rd-goal');
    await tap('.rd-sheet .rd-item:last-child .rd-row');
    await look('a goal');
    await tap('[data-set="done"]');
    await tap('.rd-sheet summary');
    await look('the done ones');
    await tap('.rd-sheet [aria-label="Close"]');
    await tap('#plan-all > summary');
    await look('All issues');
    await ctx.close();
  }
});

// The look (SPEC R5.d): every word of the page can be read, in light and dark, also on a button that is off. A word in the map stands on the
// mark before it; while a line is picked, the marks of the others are dim, and that is how it shows.
const faint = (page) => page.evaluate(() => {
  const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (c) => { g.clearRect(0, 0, 1, 1); g.fillStyle = c; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const light = (c) => { const [r, gr, bl] = c.slice(0, 3).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * gr + 0.0722 * bl; };
  const up = (e) => { const l = []; for (let x = e; x; x = x.parentElement) l.push(getComputedStyle(x)); return l; };
  const out = [];
  let seen = 0;
  for (const e of document.querySelectorAll('body *')) {
    if (e.closest('script, style, .picked .stop:not(.on)') || !e.checkVisibility({ visibilityProperty: true }) || ![...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim())) continue;
    seen += 1;
    const mark = e.closest('.stop') && [...e.closest('.stop').querySelectorAll('rect, circle')].map((x) => getComputedStyle(x).fill).filter((f) => f !== 'none').pop();
    const way = up(e), ground = way.map((c) => rgba(c.backgroundColor)).reverse().concat(mark ? [rgba(mark)] : []).reduce((b, a) => over(a, b), rgba('Canvas'));
    const ink = rgba(e.closest('svg') ? way[0].fill : way[0].color);
    ink[3] *= way.reduce((n, c) => n * c.opacity, 1);
    const [x, y] = [light(over(ink, ground)), light(ground)].sort((a, b) => b - a), ratio = (x + 0.05) / (y + 0.05);
    if (ratio < 4.5) out.push(e.tagName + ' "' + e.textContent.trim().slice(0, 30) + '" ' + ratio.toFixed(2));
  }
  return seen ? [...new Set(out)] : ['no word was measured'];
});
test('R5.d: each tab can be read in light and dark: the contrast of each word is 4.5 to 1 or more; the page asks no other host', async (b, fake) => {
  seedTable(fake);
  // An output that holds up many has its number on a filled mark.
  for (let n = 30; n < 42; n += 1) fake.add({ number: n, title: 'MOD' + n + ' Behind', blockedBy: [2] });
  inGit(fake, growing(6));
  for (const scheme of ['light', 'dark']) {
    const { page, ctx, outside } = await inTable(b, { ...fake, add: () => {} }, { viewport: { width: 360, height: 780 } });
    await page.emulateMedia({ colorScheme: scheme });
    const look = async (what) => { await drawn(page); eq((await faint(page)).join('; '), '', what + ', ' + scheme); };
    await look('List');
    await page.click('[data-item="2"] [data-act="comment"]');
    await look('a comment');
    await pickIn(page, 'group', 'ER1');
    await menuShut(page);
    await look('the filtered list');
    await openItem(page, 2);
    await look('an open issue');
    for (const tab of ['mvp', 'plan', 'statistics']) {
      await page.click('#tabs [data-tab="' + tab + '"]');
      if (tab === 'mvp') await page.waitForSelector('#sw-body .ticket');
      if (tab === 'plan') { await page.waitForSelector('.p-built text'); await look('the map'); await page.click('.rd-line', { position: { x: 20, y: 10 } }); await look('a line of the plan'); await page.click('.rd-sheet [aria-label="Close"]'); await page.click('#plan-all > summary'); }
      if (tab === 'statistics') await updated(page);
      await look(tab);
    }
    await page.click('#menu > summary');
    await look('the menu');
    await page.click('#menu [data-action="settings"]');
    await look('the settings');
    eq(outside.join(), '', 'no other host');
    await ctx.close();
  }
});

test('R4.g, R5.a: the opened row of a blessed design, and of a result that was sent back, opens the design again with one tap', async (b, fake) => {
  const said = (tab, act) => ({ body: require('../../src/template/bless.js').record({ tab, act, body: WI_BODY, text: act === 'send-back' ? 'The design is wrong.' : '' }) });
  const state = (l) => ({ labels: ['se:package', 'se:iter-2', l], body: WI_BODY });
  fake.add({ number: 5, title: 'AB5 Blessed', ...state('se:input-blessed'), comments: [said('input', 'bless')] });
  fake.add({ number: 6, title: 'AB6 Sent back', ...state('se:sent-back'), comments: [said('input', 'bless'), said('output', 'send-back')] });
  fake.add({ number: 7, title: 'AB7 Design sent back', ...state('se:sent-back'), comments: [said('input', 'send-back')] });
  const { page } = await open(b, fake, { viewport: { width: 360, height: 800 } });
  await ready(page);
  const unfold = async (n) => { await page.click(`[data-item="${n}"] > summary`); await page.waitForSelector(`[data-item="${n}"] .panel[data-loaded="1"]`, { timeout: 5000 }); };
  await unfold(7);
  eq((await page.$$('[data-item="7"] [data-take-back]')).length, 0, 'its design is open already');
  for (const n of [5, 6]) {
    await unfold(n);
    const at = `[data-item="${n}"] [data-take-back]`;
    eq(JSON.stringify(await sideways(page)), '[]', 'no sideways scroll at 360 px');
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/open-${n}.png` });
    await page.click(at + ' button');
    await until(async () => (await items(page, 'waiting')).includes(n), 5000, 'its row waits for the person');
    const comments = fake.issues.get(n).comments, word = marker(comments[comments.length - 1]);
    assert(word.act === 'take-back' && word.tab === 'input' && !word.by, JSON.stringify(word));
    eq(fake.issues.get(n).body, WI_BODY, 'its text stays');
  }
});

test('R5.ah: what is done on the provisional branch is a list to look through: no Bless, no number that waits, and a dislike goes to the issue as a comment', async (b, fake) => {
  const say = (head, more = '') => `Provisional ${head}\n\nWhat the person sees: the list has a filter.\n\nProvisional decisions:\n- OP1: the word is \`count\`; instead of \`tally\`; why: it is shorter; if no: one line changes\n${more}`;
  // The newest first. A merge brings the commits of its branch: those are no pieces, whatever they say.
  const sha = (n) => String(n).padStart(40, 'c'), inner = Array.from({ length: 120 }, (x, i) => ({ sha: sha(100 + i), message: say('AB99 #99'), parents: [sha(101 + i)] }));
  fake.shared = { name: 'provisional/all', commits: [
    { sha: sha(1), message: 'A page about it', parents: [sha(2)] }, { sha: sha(2), message: 'Provisional GUARD1: a warning in place of a wall', parents: [sha(3), sha(100)] },
    { sha: sha(3), message: say('AB6 #6: the old name goes', '- The old name goes; instead of keeping it; why: nobody uses it.\n'), parents: [sha(4), sha(101)] }, ...inner,
    { sha: sha(4), message: say('AB5 #5'), parents: [sha(5), sha(102)] }, { sha: sha(5), message: 'Work of before', parents: [] }] };
  for (const [n, title] of [[5, 'AB5 The first piece, with a name that is longer than one line of a phone'], [6, 'AB6 Second'], [8, 'AB8 It waits']]) fake.add({ number: n, title, labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: WI_BODY });
  const { page } = await open(b, fake, { viewport: { width: 360, height: 800 } });
  await ready(page);
  await until(async () => (await page.$$('.piece')).length === 3, 5000, 'three pieces');
  eq((await items(page, 'waiting')).join(), '8', 'a piece is in no other list');
  await page.click('[data-tab="mvp"]');
  eq(await page.getAttribute('#swipe', 'data-deck'), '8', 'and MVP asks nothing for it');
  await page.click('#to-pieces');
  eq((await page.$$eval('.piece .name', (l) => l.map((x) => x.textContent))).join(' | '), 'A warning in place of a wall | The old name goes | The list has a filter', 'the newest first, each in one sentence');
  assert(/^Done without you \(3 new\)$/.test(await page.textContent('#pieces > summary .name')), await page.textContent('#pieces > summary'));
  await page.click('.piece[data-piece$="#6"] > summary');
  await page.waitForSelector('.piece[data-piece$="#6"] .piece-body');
  const text = (await page.innerText('#pieces')).replace(/\s+/g, ' ');
  for (const x of ['The list has a filter.', 'The word is count. Instead of: Tally. Why: It is shorter. If you don\'t like it: One line changes.', 'From the branch provisional/all.', 'The old name goes. Instead of: Keeping it.']) assert(text.includes(x), x + ' in ' + text);
  eq((await page.$$('#pieces [data-act="bless"], #pieces [data-act="send-back"]')).length, 0, 'nothing asks for a yes');
  assert(/\(2 new\)/.test(await page.textContent('#pieces > summary')), 'it says how many are new');
  eq(JSON.stringify(await sideways(page)), '[]', 'no sideways scroll at 360 px');
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/pieces.png' });
  const at = '.piece[data-piece$="#6"] .decision:nth-of-type(2) ';
  await page.click(at + '[data-dislike]');
  await page.click(at + '[data-send]');
  assert(/Write a word first/.test(await page.textContent(at + '.msg')), 'no words, no comment');
  await page.fill(at + 'textarea', 'Keep the old name.');
  fake.failWrite = { status: 500, body: { message: 'broken' } };
  await page.click(at + '[data-send]');
  await until(async () => /Not sent/.test(await page.textContent(at + '.msg')), 5000, 'it says that it was not sent');
  eq(await page.inputValue(at + 'textarea'), 'Keep the old name.', 'the words stay');
  await page.click(at + '[data-send]');
  await until(async () => /^Sent/.test(await page.textContent(at + '.msg')), 5000, 'sent');
  const { comments, labels } = fake.issues.get(6);
  eq(comments.map((c) => c.body).join('\n--\n'), 'About the provisional work `ccccccc` on `provisional/all`, the decision "The old name goes": I don\'t like this.\n\nKeep the old name.');
  assert(labels.includes('se:wait-input') && !labels.includes('se:sent-back'), 'no label moves');
  await page.click('.piece[data-piece$="#6"] [data-next]');
  eq(await page.$$eval('.piece[open]', (l) => l.map((x) => x.dataset.piece.split('#')[1]).join()), '5', 'Next opens the next one');
  await page.waitForSelector('.piece.seen[data-piece$="#5"]');
  assert(await page.$eval('.piece[data-piece$="#6"]', (d) => !!d.closest('.looked') && !d.closest('.looked').open), 'what they looked at is out of sight once it is closed');
  assert(await page.$eval('.piece[data-piece$="#5"]', (d) => !d.closest('.looked')), 'and one that is open stays where it is');
  fake.issues.get(6).comments.push(fake.mkComment({ body: 'The old name is back.\n\n---\n_Generated by [Claude Code](https://claude.ai/code)_' }));
  await page.reload();
  await ready(page);
  eq((await page.$$eval('#pieces > .piece, .looked > summary', (l) => l.map((x) => x.textContent.slice(0, 13)))).join(), 'A warning in ,Looked at (2)', 'the new one first');
  await page.click('.looked > summary');
  await page.click('.piece[data-piece$="#6"] > summary');
  await until(async () => /You: Keep the old name\.\s*An agent: The old name is back\./.test(await page.innerText('.piece[data-piece$="#6"] .said')), 5000, 'their word and the answer to it');
  assert(await page.$eval('.piece[data-piece$="#5"]', (d) => d.classList.contains('seen')), 'what they looked at is marked');
  eq(fake.requests((r) => /\/commits$/.test(r.path)).length, 2, 'the commits are read once for each state of the branch');
  // A piece that no issue is of: their first word makes one, and the next word goes there.
  const lone = '.piece[data-piece$=" GUARD1"] ';
  await page.click(lone + '> summary');
  for (const word of ['Too loud.', 'And too long.']) {
    await page.click(lone + '[data-dislike]');
    await page.fill(lone + 'textarea', word);
    await page.click(lone + '[data-send]');
    await until(async () => (await page.innerText(lone + '.said')).includes(word), 5000, 'sent: ' + word);
  }
  const made = fake.issues.get(9);
  eq([made.title, made.labels.length, made.comments.length, fake.issues.has(10)].join(), 'About GUARD1: A warning in place of a wall,0,1,false');
  assert(/Too loud\.$/.test(made.body) && /And too long\.$/.test(made.comments[0].body), made.body);
  fake.shared = null;
});

test('R5.ah: a word whose reply is lost stands on the issue once, also where it makes the issue', async (b, fake) => {
  const sha = (n) => String(n).padStart(40, 'e');
  fake.shared = { name: 'provisional/all', commits: [{ sha: sha(1), message: 'Provisional A6 #6: the list has a name', parents: [sha(2)] }, { sha: sha(2), message: 'Provisional GUARD2: a warning', parents: [sha(3)] }, { sha: sha(3), message: 'Before', parents: [] }] };
  fake.add({ number: 6, title: 'A6 A list', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: WI_BODY });
  const { page } = await open(b, fake, {});
  await ready(page);
  // GitHub has the write, and the page never hears of it.
  await page.evaluate(() => {
    const { fetch } = window;
    window.fetch = async (url, o = {}) => { const r = await fetch(url, o); if (o.method === 'POST' && window.lose) { window.lose = false; throw new TypeError('Failed to fetch'); } return r; };
  });
  for (const [key, first, then] of [['#6', 'Too big.', 'Too big.'], [' GUARD2', 'Too loud.', 'Too loud.'], ['#6', 'Too red.', 'Too red and too big.']]) {
    const at = `.piece[data-piece$="${key}"] `;
    if (!await page.$(at + '[data-dislike]')) await page.click(at + '> summary');
    await page.click(at + '[data-dislike]');
    await page.fill(at + 'textarea', first);
    await page.evaluate(() => { window.lose = true; });
    await page.click(at + '[data-send]');
    await until(async () => /Not sent/.test(await page.innerText(at + '.word')), 5000, 'the reply is lost');
    await page.fill(at + 'textarea', then);
    await page.click(at + '[data-send]');
    await until(async () => /Sent, and kept on GitHub/.test(await page.innerText(at + '.word')), 5000, 'it says that it is sent');
  }
  const ends = (l) => l.map((c) => c.body.split('\n').pop()).join('|');
  eq(ends(fake.issues.get(6).comments), 'Too big.|Too red.|Too red and too big.', 'the same words once, and other words are new ones');
  eq([ends([fake.issues.get(7)]), fake.issues.get(7).comments.length, fake.issues.has(8)].join(), 'Too loud.,0,false', 'one issue');
  fake.shared = null;
});

test('R5.ah: the list reads on to the line that says where it begins, also past commits without a word and over more than one read', async (b, fake) => {
  const sha = (n) => String(n).padStart(40, 'f'), said = { 1: 'Provisional A3 #3: the third', 2: 'The page of the walk', 3: 'Provisional A2 #2: the second', 150: 'Provisional A1 #1: the first\n\nProvisional list starts here', 151: 'Provisional A0 #9: before' };
  fake.shared = { name: 'provisional/all', commits: Array.from({ length: 160 }, (x, i) => ({ sha: sha(i + 1), message: said[i + 1] || `Work ${i + 1}`, parents: i < 159 ? [sha(i + 2)] : [] })) };
  const { page } = await open(b, fake, {});
  await ready(page);
  await until(async () => /\(3 new\)/.test(await page.textContent('#pieces > summary').catch(() => '')), 5000, 'all three');
  eq(fake.requests((r) => /\/commits$/.test(r.path)).length, 2, 'and no further');
  fake.shared = null;
});

test('R5.e, R5.ah, R5.s: the page says what the three numbers of an issue mean, what an empty Statistics waits for, and that only its own list waits for nothing', async (b, fake) => {
  fake.shared = { name: 'provisional/all', commits: [{ sha: 'a'.repeat(40), message: 'Provisional A1 #1', parents: [] }] };
  fake.add({ number: 6, title: 'A6 A list', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: WI_BODY });
  const { page } = await open(b, fake, { viewport: { width: 360, height: 800 } });
  await ready(page);
  await page.click('[data-tab="queues"]');
  await until(async () => /Nothing in this list waits for you\./.test(await page.innerText('#pieces').catch(() => '')), 5000, 'the list of pieces');
  eq((await page.innerText('#shares-key')).replace(/\s+/g, ' '), '%: the lines of an issue that are fine, that are a choice or partly done, and that need your answer.');
  eq(await page.$$eval('#shares-key span', (l) => l.map((x) => x.className).join()), 'g,y,r', 'in the colours of the numbers');
  assert(/^All that you do here is kept on GitHub\. Agents go on with it while a session of Claude runs/.test(await page.innerText('#goes-on')), 'what a session is needed for');
  eq(JSON.stringify(await sideways(page)), '[]', 'no sideways scroll at 360 px');
  await page.click('[data-tab="statistics"]');
  assert(/^Tap Update to count: /.test(await page.innerText('#statistics .empty')), 'why it is empty');
  fake.issues.delete(6);
  await page.reload();
  await ready(page);
  assert(await page.$eval('#shares-key', (x) => x.hidden), 'with no such numbers it is not there');
  fake.shared = null;
});

// A branch as people and agents join work on it: each commit of its own line is a merge that brings nine others, so a read of 100 holds ten of the line.
const joined = (n, said) => Array.from({ length: n }, (x, i) => i).flatMap((i) => {
  const at = (k, m = 0) => `${String(k).padStart(20, '0')}${String(m).padStart(20, '7')}`, below = i < n - 1 ? [at(i + 1)] : [];
  return [{ sha: at(i), message: said(i), parents: [...below, at(i, 1)] }, ...Array.from({ length: 9 }, (y, m) => ({ sha: at(i, m + 1), message: `Work ${i}.${m}`, parents: m < 8 ? [at(i, m + 2)] : below }))];
});
test('R5.ah: a branch of 1800 commits with merges shows each piece; the one that GitHub gives in part is not kept as whole', async (b, fake) => {
  const said = (i) => (i === 170 ? 'Provisional A170 #170: the oldest\n\nProvisional list starts here' : i % 5 ? `Join ${i}` : `Provisional A${i} #${i + 1000}: piece ${i}`);
  const whole = { name: 'provisional/all', commits: joined(180, said) };
  fake.shared = whole;
  const { page } = await open(b, fake, {});
  await ready(page);
  await until(async () => /\(35 new\)/.test(await page.textContent('#pieces > summary').catch(() => '')), 15000, 'all 35');
  assert(!/may not be shown/.test(await page.innerText('#pieces')), 'nothing is missing');
  // The branch moves, and a read answers without the commit that was asked for: the list of before stays, and the next look reads it whole.
  fake.shared = { name: 'provisional/all', commits: [{ sha: 'a'.repeat(40), message: 'Provisional B1 #1: the newest', parents: [whole.commits[0].sha] }, ...whole.commits] };
  let part = 1;
  await page.route(/\/commits\?sha=0+/, (r) => (part ? (part = 0, r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '[]' })) : r.continue()));
  await page.reload();
  await ready(page);
  await until(() => part === 0, 5000, 'the part');
  await page.waitForTimeout(300);
  assert(/\((35|36) new\)/.test(await page.textContent('#pieces > summary')), await page.textContent('#pieces > summary'));
  await page.reload();
  await ready(page);
  await until(async () => /\(36 new\)/.test(await page.textContent('#pieces > summary').catch(() => '')), 15000, 'all 36');
  fake.shared = null;
});
test('R5.ah: where the page stops reading a very long branch, it says so', async (b, fake) => {
  fake.shared = { name: 'provisional/all', commits: joined(420, (i) => (i % 5 ? `Join ${i}` : `Provisional A${i} #${i + 1000}: piece ${i}`) + (i === 415 ? '\n\nProvisional list starts here' : '')) };
  const { page } = await open(b, fake, {});
  await ready(page);
  await until(async () => /The page read the newest 400 steps of the branch\. Older pieces may not be shown\./.test(await page.innerText('#pieces').catch(() => '')), 25000, 'it says so');
  fake.shared = null;
});

test('R5.ah: sixty pieces stay a short list: themes fold, Next walks through them, and a piece that changed is new again', async (b, fake) => {
  const sha = (n) => String(n).padStart(40, 'd'), many = (from) => Array.from({ length: 60 }, (x, i) => ({ sha: sha(from + i), message: `Provisional AB${60 - i} #${60 - i}: piece ${60 - i}`, parents: [sha(from + i + 1)] }));
  const themes = `Themes of the list\n\nTheme Safety: ${Array.from({ length: 30 }, (x, i) => `AB${i + 1}`).join(', ')}\nTheme Speed: ${Array.from({ length: 29 }, (x, i) => `#${i + 31}`).join(', ')}`;
  fake.shared = { name: 'provisional/all', commits: [{ sha: sha(1), message: themes, parents: [sha(100)] }, ...many(100), { sha: sha(160), message: 'Before', parents: [] }] };
  // The words of a real commit (SE, #3030): one long sentence, a second paragraph, and nine decisions.
  const real = 'What the person sees: Git itself judges a commit, a merge and a push of an agent, where they happen, so a forbidden one does not slip through in another form, and a harmless line is no longer refused for its words.\n\nIt brings the repairs that this work was built on too: a text that you wrote outlives each writer of SE; a chat setting stays after a restart.\n\nProvisional decisions:\n' + Array.from({ length: 9 }, (x, i) => `- choice ${i}; instead of the other; why: a reason.`).join('\n');
  fake.shared.commits[1].message = 'Provisional AB60 #60\n\n' + real;
  fake.add({ number: 100, title: 'AB100 It waits', labels: ['se:package', 'se:iter-2', 'se:wait-input'], body: WI_BODY });
  const { page } = await open(b, fake, { viewport: { width: 360, height: 800 } });
  await ready(page);
  const top = () => page.$$eval('#pieces > details', (l) => l.map((x) => x.querySelector('.name').textContent).join(' | '));
  await until(async () => (await top()) .replace(/^Git itself .* its words/, 'Git') === 'Git | Speed (29) | Safety (30)', 5000, 'one without a theme, and two themes');
  const row = '.piece[data-piece$="#60"] > summary .name', high = await page.$eval(row, (x) => x.getBoundingClientRect().height / parseFloat(getComputedStyle(x).lineHeight));
  assert(high <= 3.05, `a closed row has three lines at most, and this has ${high}`);
  eq(JSON.stringify(await sideways(page)), '[]', 'no sideways scroll at 360 px');
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/themes.png' });
  await page.click('.piece[data-piece$="#60"] > summary');
  await page.waitForSelector('.piece[data-piece$="#60"] .piece-body');
  const opened = (await page.innerText('.piece[data-piece$="#60"]')).replace(/\s+/g, ' ');
  assert(/its words\. It brings the repairs .* after a restart\. Decided for you/.test(opened) && opened.split('Instead of:').length === 10, opened.slice(0, 600));
  await page.click('.piece[data-piece$="#60"] [data-next]');
  await until(async () => (await page.$$eval('.piece[open]', (l) => l.map((x) => x.dataset.piece.split('#')[1]).join())) === '59', 5000, 'Next opens the theme and its newest piece');
  await until(async () => (await top()) === 'Speed (29) | Safety (30) | Looked at (1)', 5000, 'the one that they left is out of sight');
  await page.click('.piece[data-piece$="#59"] [data-dislike]');
  await page.fill('.piece[data-piece$="#59"] textarea', 'half a word');
  await page.click('.piece[data-piece$="#59"] > summary');
  await until(async () => (await page.$$('.piece[open]')).length === 0, 5000, 'closed');
  await page.waitForTimeout(200);
  eq(await top(), 'Speed (29) | Safety (30) | Looked at (1)', 'one with words that are not sent stays in sight');
  await page.click('.piece[data-piece$="#59"] > summary');
  await page.fill('.piece[data-piece$="#59"] textarea', '');
  await page.click('.piece[data-piece$="#59"] > summary');
  await until(async () => (await top()) === 'Speed (28) | Safety (30) | Looked at (2)', 5000, 'closed by hand, it goes too');
  fake.shared.commits.unshift({ sha: sha(2), message: 'Provisional AB60 #60: piece 60, repaired', parents: [sha(1)] });
  await page.reload();
  await ready(page);
  await until(async () => (await top()) === 'Piece 60, repaired | Speed (28) | Safety (30) | Looked at (1)', 5000, 'a piece that changed is new again');
  eq(await page.textContent('#pieces > summary .name'), 'Done without you (59 new)');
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
