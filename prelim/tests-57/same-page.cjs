// Whether two builds of the page show the person the same while an answer goes out (SPEC R5.l): each step that the person can see, in its
// order, with the writes between them. A step: the banner, the box "changed somewhere else", the rows with their place, their message, their
// box and what is typed in it, the card of MVP with its message, and what has the focus. Not a test of `npm test`: it needs two built files.
//
//   node prelim/tests-57/same-page.cjs <reference.html> <new.html> [filter]
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const { createFake } = require('../../test/page/fake-github.cjs');
const { CALM, IN, L, until, kept, cutter, plain } = require('./old-and-new.cjs');

const no = (status, headers) => ({ status, body: { message: 'No comment today' }, headers });
const post = (how) => (r) => (r.method === 'POST' && r.path.includes('/issues/1/') ? how : null);
const wake = (p) => p.evaluate(() => { window.cut = null; window.dispatchEvent(new Event('online')); });
// before: with the page open, before the tap; then: after the first try.
const SCENES = {
  'all goes well': {},
  'refused at the write: 403': { fail: post(no(403)) },
  'refused at the write: 404': { fail: post(no(404)) },
  'refused at the write: 422': { fail: post(no(422)) },
  'refused at the read: 404': { cut: { method: 'GET', path: '/issues/1$', how: 404 } },
  'the token is refused: 401': { cut: { method: 'GET', path: '/issues/1$', how: 401 } },
  'a fault, then GitHub is back': { fail: post(no(502)), then: async (p, fake) => { fake.failFn = null; await wake(p); } },
  'the label is refused, then it goes': { fail: (r) => (/labels/.test(r.path) && r.method !== 'GET' ? no(422) : null), then: async (p, fake) => { fake.failFn = null; await wake(p); } },
  'GitHub asks to wait a second': { fail: post(no(429, { 'Retry-After': '1' })), then: async (p, fake) => { fake.failFn = null; await p.waitForTimeout(1300); await wake(p); } },
  'no network, then it is back': { cut: { method: 'GET', path: '/issues/1$', how: 'before' }, then: (p) => wake(p) },
  'a lost reply to the record, then the network is back': { cut: { method: 'POST', path: '/issues/1/comments$', how: 'after' }, then: (p) => wake(p) },
  'another text since': { before: (p, fake) => fake.change(1, (i) => { i.body = i.body.replace('14 errors get', '15 errors get'); }) },
  'another state since': { before: (p, fake) => fake.change(1, (i) => { i.labels = L('se:build'); }) },
  'asked again since': { cut: { method: 'GET', path: '/issues/1$', how: 'before' }, then: async (p, fake) => { fake.change(1, (i) => { i.labels = L('se:build'); }); fake.change(1, (i) => { i.labels = IN.slice(); }); await wake(p); } },
  'no room in the browser': { before: (p) => p.evaluate(() => { const { setItem } = Storage.prototype; Storage.prototype.setItem = function (k, v) { if (k === 'se-flow.outbox' && v !== '[]') throw new DOMException('full', 'QuotaExceededError'); return setItem.call(this, k, v); }; }), cut: { method: 'GET', path: '/issues/1$', how: 'before' }, then: (p) => wake(p) },
  'the storage and the database are blocked': { before: (p) => p.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('blocked', 'SecurityError'); }; indexedDB.open = () => { throw new DOMException('blocked', 'SecurityError'); }; }), cut: { method: 'GET', path: '/issues/1$', how: 'before' }, then: (p) => wake(p) },
  'another tab sends it': { other: true },
  'another tab sends it and GitHub refuses': { other: true, fail: post(no(422)) },
};
const ROW = (x) => '[data-item="1"] > summary ' + x;
const GIVES = {
  list: { view: 'queues', bless: (p) => p.click(ROW('button[data-act="bless"]')), park: (p) => p.click(ROW('button[data-act="park"]')),
    type: async (p) => { await p.click(ROW('button[data-act="comment"]')); await p.fill(ROW('.bubble .answer-text'), 'Use the short name.'); }, 'send back': (p) => p.click(ROW('button[data-act="send-back"]')) },
  MVP: { view: 'mvp', bless: (p) => p.keyboard.press('ArrowRight'), park: (p) => p.click('#sw-acts [data-act="park"]'),
    type: async (p) => { await p.click('#sw-acts [data-act="comment"]'); await p.fill('#sw-text', 'Use the short name.'); }, 'send back': (p) => p.click('#sw-acts [data-act="send-back"]') },
};
const watch = () => {
  window.seen = [];
  const text = (e) => (e && !e.hidden && e.textContent.trim()) || '';
  const look = () => {
    const $ = (s) => document.querySelector(s), on = document.activeElement;
    const s = JSON.stringify({
      top: [$('#banner').dataset.kind, text($('#banner'))], lost: text($('#lost')),
      rows: [...document.querySelectorAll('#queues .item')].filter((d) => !d.hidden).map((d) => [d.dataset.item, d.dataset.inQueue, d.open, d.querySelector('.mark').textContent, d.querySelector('.msg').textContent, !d.querySelector('.bubble').hidden, d.querySelector('.answer-text').value]),
      mvp: $('#sw-card').hidden ? '' : [$('#sw-card').dataset.card, $('#sw-msg').textContent, $('#sw-text').value], renew: !!$('#renew[open]'),
      focus: on && on !== document.body ? on.tagName + ' ' + (on.dataset.act || on.className || on.id) + ' ' + ((on.closest('[data-item]') || { dataset: {} }).dataset.item || '') : '',
    });
    if (s !== window.last) { window.last = s; window.seen.push(s); }
  };
  new MutationObserver(look).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
  document.addEventListener('focusin', look);
  look();
  const { fetch } = window;
  window.fetch = (url, o = {}) => { if ((o.method || 'GET') !== 'GET') window.seen.push(o.method + ' ' + new URL(url).pathname); return fetch(url, o); };
};

async function play(browser, html, view, act, scene) {
  const fake = createFake();
  await fake.start();
  const server = http.createServer((q, res) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ctx = await browser.newContext(), errors = [];
  ctx.setDefaultTimeout(8000);
  try {
    for (const n of [1, 2, 3]) fake.add({ number: n, title: `ER1.${n} Issue`, labels: IN, body: CALM });
    await ctx.addInitScript(() => { if (!localStorage.getItem('se-flow.tokens')) { localStorage.setItem('se-flow.tokens', '["tok-person"]'); localStorage.setItem('se-flow.repos', 'acme/proj'); } });
    await ctx.addInitScript(cutter);
    const url = `http://127.0.0.1:${server.address().port}/#api=${fake.url}&still=0&poll=60000&show=60000&view=`;
    const start = async (v) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(String(e))); await p.goto(url + v); await p.waitForSelector('body[data-ready="1"][data-conn="live"]'); return p; };
    const page = await start(GIVES[view].view);
    if (view === 'list') { await page.click(ROW('.fold-btn')); await page.waitForSelector('[data-item="1"] .panel[data-loaded="1"]'); } else await page.waitForSelector('#sw-body .ticket');
    const two = scene.other && await start('queues');
    if (act === 'send back') await GIVES[view].type(page);
    await page.waitForTimeout(300);
    if (scene.before) await scene.before(page, fake);
    if (scene.fail) fake.failFn = scene.fail;
    if (scene.other) await page.route('**/repos/**', (r) => r.abort());
    await page.evaluate((c) => { window.cut = c || null; }, scene.cut);
    await page.evaluate(watch);
    const rests = async (p) => { let was = -1; await until(async () => { const n = await p.evaluate(() => window.seen.length); const same = n === was; was = n; await p.waitForTimeout(250); return same; }, 'the page rests'); };
    await GIVES[view][act](page);
    await rests(page);
    if (scene.then) { await scene.then(page, fake); await rests(page); }
    if (two) { await two.evaluate(watch); await wake(two); await until(async () => (await kept(two)) === '[]', 'the other tab sends it'); await rests(two); await rests(page); }
    const steps = async (p) => (await p.evaluate(() => window.seen)).map((x) => plain(x));
    return JSON.stringify({ steps: await steps(page), other: two ? await steps(two) : null, errors, kept: plain(await kept(page)), labels: fake.issues.get(1).labels, comments: fake.issues.get(1).comments.map((c) => c.body), writes: fake.log.filter((r) => r.method !== 'GET').map((r) => r.method + ' ' + r.path) }, null, 1);
  } finally { await ctx.close(); await fake.stop(); server.closeAllConnections(); server.close(); }
}

async function main([ref, now, filter = '']) {
  if (!now) throw new Error('same-page: two built files are needed; expected <reference.html> <new.html>; remedy: build each commit with node build.js');
  const [R, N] = [ref, now].map((f) => fs.readFileSync(f, 'utf8')), browser = await chromium.launch(), bad = [];
  const todo = Object.keys(GIVES).flatMap((v) => ['bless', 'send back', 'park'].flatMap((a) => Object.entries(SCENES).map(([s, x]) => [`${v}, ${a}: ${s}`, v, a, x]))).filter(([n]) => n.includes(filter));
  const total = todo.length;
  let steps = 0;
  const luck = [];
  const works = async () => {
    for (let x = todo.shift(); x; x = todo.shift()) {
      const [name, ...how] = x, file = process.env.KEEP && path.join(process.env.KEEP, `same-${name.replace(/\W+/g, '-')}.json`);
      try {
        const want = file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : await play(browser, R, ...how);
        if (file) fs.writeFileSync(file, want);
        const got = await play(browser, N, ...how);
        steps += JSON.parse(want).steps.length;
        // An answer and a poll that start together end in any order, in each build. The reference is the control: where it shows the same
        // steps too in one of a few more plays, the build is no other one.
        let same = got === want;
        for (let n = 0; !same && n < 12; n += 1) if ((await play(browser, R, ...how)) === got) { same = true; luck.push(name); }
        if (!same) { const [g, w] = [got.split('\n'), want.split('\n')], i = g.findIndex((l, n) => l !== w[n]); bad.push(`${name}:\n  got  ${g[i]}\n  want ${w[i]}`); }
      } catch (e) { bad.push(`${name}: ${e.message.split('\n')[0]}`); }
    }
  };
  await Promise.all(Array.from({ length: Number(process.env.WORKERS) || 6 }, works));
  await browser.close();
  console.log(bad.join('\n'));
  if (luck.length) console.log(`the order is luck, and the reference shows the same steps at times: ${luck.join('; ')}`);
  console.log(`${total} scenes, ${steps} steps in the reference, ${bad.length} differ`);
  process.exitCode = bad.length ? 1 : 0;
}
main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });
