// The way there and the way back of the outbox (SPEC R5.l): one build of the page writes an answer and is cut at a chosen call, another
// build opens in the same browser and sends it. What the browser keeps, the comments, the labels and the order of the writes are compared
// with those of the reference build doing both. Not a test of `npm test`: it needs the built files of other commits.
//
//   node prelim/tests-57/old-and-new.cjs <reference.html> <old.html> <new.html> [filter]
//   Each shape runs as reference -> reference, old -> new, new -> old and new -> new.
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const { createFake } = require('../../test/page/fake-github.cjs');

const BODY = fs.readFileSync(path.join(__dirname, '..', '..', 'test', 'fixtures', 'work-item.md'), 'utf8');
const CALM = BODY.replace('| no | ! | OP1 is open. |', '| no | | OP1 is open. |'), DESIGN = CALM.slice(0, CALM.indexOf('\n## Implementation'));
const L = (...more) => ['se:package', 'se:iter-2', ...more];
const IN = L('se:wait-input'), OUT = L('se:wait-output');
const MOVE = { from: { method: 'POST', path: '/issues/1/labels$' }, old: { method: 'DELETE', path: '/issues/1/labels/' } };

// ---------- the kinds of entry, and the ways in which it is cut ----------
const sel = (x) => '[data-item="1"] ' + x, press = (a) => (p) => p.$eval(sel(`> summary button[data-act="${a}"]`), (b) => b.click()); // also under the dialog that asks for a token
const words = async (p, t) => { await p.click(sel('> summary button[data-act="comment"]')); await p.fill(sel('.bubble .answer-text'), t); };
const line = (p, id, a) => p.click(sel(`details.ln[data-line="${id}"] > summary button[data-act="${a}"]`));
const reds = async (p) => { for (const id of ['OP3', 'F6']) await line(p, id, 'bless'); };
const KINDS = {
  'bless a design': { labels: IN, body: CALM, give: press('bless') },
  'bless with changes': { labels: IN, body: CALM, give: async (p) => { await words(p, 'Rename it: "ä" & <b>.\nSecond line.'); await press('bless')(p); } },
  'bless a parked design': { labels: L('se:wait-input', 'se:parked'), body: CALM, give: press('bless') },
  'bless a result, lines and a note': { labels: OUT, body: BODY, give: async (p) => { await reds(p); await line(p, 'OP3', 'comment'); await p.fill(sel('details.ln[data-line="OP3"] .answer-text'), 'Call it --fix.'); await press('bless')(p); } },
  'bless a provisional result': { labels: L('se:wait-output', 'se:provisional'), body: CALM, give: async (p) => { await reds(p); await press('bless')(p); } },
  'bless with a fix for a later issue': { labels: OUT, body: BODY, give: async (p) => { await reds(p); await words(p, 'Good.\nforward to #9: a search field'); await press('bless')(p); } },
  'send back a design': { labels: IN, body: CALM, give: async (p) => { await words(p, 'Too long.'); await press('send-back')(p); } },
  'send back a result, a line, and what is built on it': { labels: L('se:wait-output', 'se:provisional'), body: BODY, give: async (p) => { await line(p, 'M1', 'send-back'); await line(p, 'M1', 'comment'); await p.fill(sel('details.ln[data-line="M1"] .answer-text'), 'Reach it live.'); await press('send-back')(p); } },
  park: { labels: IN, body: CALM, give: press('park'), mark: MOVE.from },
  unpark: { labels: L('se:wait-input', 'se:parked'), body: CALM, give: press('unpark'), mark: MOVE.old },
  'park, then bless': { labels: IN, body: CALM, give: async (p, alone, held) => {
    await press('park')(p);
    await p.waitForSelector(sel('> summary button[data-act="unpark"]'));
    // The first one is over, or has met its cut: else it is a matter of luck which text the second one is for.
    await until(async () => (alone ? (await kept(p)) === '[]' : await p.evaluate(() => window.cutBy > 0) && (!held || /"held":true/.test(await kept(p)))), 'the first one');
    await press('bless')(p);
  }, two: true },
};
const READ = { method: 'GET', path: '/issues/1$' }, SAID = { method: 'POST', path: '/issues/1/comments$' };
const CUTS = {
  'no try yet': { cut: { ...READ, how: 'silence' }, held: false },
  'no network at the read': { cut: { ...READ, how: 'before' } },
  'GitHub asks to wait at the read': { cut: { ...READ, how: 429 } },
  'the token is refused at the read': { cut: { ...READ, how: 401 } },
  'a fault at the read': { cut: { ...READ, how: 502 } },
  'the record does not get there': { cut: { ...SAID, how: 'before' }, record: true },
  'the reply to the record is lost': { cut: { ...SAID, how: 'after' }, record: true },
  'a fault after the record': { cut: { ...SAID, how: 'after502' }, record: true },
  'the new label does not get there': { cut: { ...MOVE.from, how: 'before' }, label: 'from' },
  'the reply to the new label is lost': { cut: { ...MOVE.from, how: 'after' }, label: 'from' },
  'a fault at the new label': { cut: { ...MOVE.from, how: 502 }, label: 'from' },
  'the old label is not taken off': { cut: { ...MOVE.old, how: 'before' }, label: 'old' },
  'the reply to the old label is lost': { cut: { ...MOVE.old, how: 'after' }, label: 'old' },
};
const fits = (k, c) => !(k.mark && (c.record || (c.label && MOVE[c.label] !== k.mark)));

const cutter = () => {
  const { fetch } = window;
  window.cutBy = 0;
  window.fetch = async (url, o = {}) => {
    const c = window.cut, hit = c && (o.method || 'GET') === c.method && new RegExp(c.path).test(new URL(url).pathname);
    if (!hit) return fetch(url, o);
    window.cutBy += 1;
    if (c.how === 'before') throw new TypeError('Failed to fetch');
    if (c.how === 'silence') return new Promise((ok, no) => { o.signal.addEventListener('abort', () => no(o.signal.reason)); });
    const no = (status, headers = {}) => new Response(JSON.stringify({ message: 'boom' }), { status, headers });
    if (typeof c.how === 'number') return no(c.how, c.how === 429 ? { 'Retry-After': '60' } : {});
    await fetch(url, o);
    if (c.how === 'after502') return no(502);
    throw new TypeError('Failed to fetch');
  };
};

// ---------- one run ----------
async function until(f, what, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 25))) if (await f().catch(() => false)) return;
  throw new Error('waited for ' + what);
}
const plain = (t) => (t || '').replace(/\|\d{13}\|[a-z0-9]{1,5}/g, '|TIME|RANDOM').replace(/"at":\d{13}/g, '"at":TIME');
const kept = (p) => p.evaluate(() => localStorage.getItem('se-flow.outbox'));
const results = (p) => p.evaluate(() => new Promise((ok) => {
  const r = indexedDB.open('se-flow-state', 1);
  r.onsuccess = () => { const g = r.result.transaction('state').objectStore('state').get('answers'); g.onsuccess = () => { ok(JSON.stringify(g.result || null)); r.result.close(); }; };
}));

async function one(browser, first, then, kind, cut) {
  const fake = createFake();
  await fake.start();
  const site = { html: first };
  const server = http.createServer((q, res) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(q.url === '/blank' ? '<!doctype html>' : site.html); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ctx = await browser.newContext(), errors = [];
  ctx.setDefaultTimeout(8000);
  try {
    fake.add({ number: 1, title: 'ER1.4 Error IDs', labels: kind.labels, body: kind.body });
    fake.add({ number: 9, title: 'ER1.9 Later', labels: L('se:wait-input'), body: DESIGN.replace(/ER1\.4/g, 'ER1.9'), blockedBy: [1] });
    await ctx.addInitScript(() => { if (!localStorage.getItem('se-flow.tokens')) { localStorage.setItem('se-flow.tokens', '["tok-person"]'); localStorage.setItem('se-flow.repos', 'acme/proj'); } });
    await ctx.addInitScript(cutter);
    const url = `http://127.0.0.1:${server.address().port}/#api=${fake.url}&still=0&poll=60000&show=60000&view=queues`;
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(url);
    await page.waitForSelector('body[data-ready="1"]');
    await page.click(sel('> summary > .fold-btn'));
    await page.waitForSelector(sel('.panel[data-loaded="1"]'));
    await page.evaluate((c) => { window.cut = c; }, cut.cut);
    // Whether the first of two is over before the second one is given.
    const alone = !!cut.record || cut.label === 'old';
    await kind.give(page, alone, cut.held !== false);
    await page.waitForFunction(() => window.cutBy > 0, null, { timeout: 8000 });
    const n = kind.two && !alone ? 2 : 1;
    await until(async () => JSON.parse(await kept(page) || '[]').length === n && (cut.held === false || /"(held)":true/.test(await kept(page))), 'the entry that is kept');
    await page.waitForTimeout(150);
    const half = { store: plain(await kept(page)), results: plain(await results(page)), comments: fake.issues.get(1).comments.length, labels: fake.issues.get(1).labels.join() };
    // The first page is gone before the other one opens.
    await page.goto(new URL('/blank', url).href);
    const n0 = fake.log.length;
    site.html = then;
    await page.goto(url);
    await until(async () => (await kept(page)) === '[]', 'the entry that goes out: ' + await kept(page).catch(() => ''), 12000);
    await page.waitForSelector('body[data-ready="1"]');
    await page.waitForTimeout(150);
    // What the sending asks for: the page reads comments for its rows too, at a time of its own, and never since a time.
    const said = (r) => r.method + ' ' + r.path;
    return {
      half, errors,
      calls: fake.log.slice(n0).filter((r) => /\/issues\/[19](\/|$)/.test(r.path) && (r.method !== 'GET' || r.path.endsWith('/events') || r.query.since)).map(said).join('\n'),
      end: { store: await kept(page), results: plain(await results(page)), issues: [1, 9].map((i) => { const x = fake.issues.get(i); return { labels: x.labels, body: x.body, comments: x.comments.map((c) => [c.body, c.created_at]), at: x.updated_at }; }) },
      seen: await page.evaluate(() => [document.querySelector('#banner').textContent, document.querySelector('#lost').textContent, [...document.querySelectorAll('[data-item="1"]')].map((d) => [d.dataset.inQueue, d.querySelector('.mark').textContent, d.querySelector('.msg').textContent])]),
      writes: fake.log.filter((r) => r.method !== 'GET').map(said).join('\n'),
    };
  } finally { await ctx.close(); await fake.stop(); server.closeAllConnections(); server.close(); }
}

async function main([ref, old, now, filter = '']) {
  if (!now) throw new Error('old-and-new: three built files are needed; expected <reference.html> <old.html> <new.html>; remedy: build each commit with node build.js');
  const [R, O, N] = [ref, old, now].map((f) => fs.readFileSync(f, 'utf8'));
  const browser = await chromium.launch(), todo = [], bad = [];
  for (const [k, kind] of Object.entries(KINDS)) for (const [c, cut] of Object.entries(CUTS)) if (fits(kind, cut) && `${k}: ${c}`.includes(filter)) todo.push([`${k}: ${c}`, kind, cut]);
  // PART=1/3: one part of three, so that three processes share the work.
  const [at, of] = (process.env.PART || '1/1').split('/').map(Number);
  todo.splice(0, todo.length, ...todo.filter((x, n) => n % of === at - 1));
  const shapes = new Set(), total = todo.length;
  let runs = 0;
  const works = async () => {
    for (let x = todo.shift(); x; x = todo.shift()) {
      const [name, kind, cut] = x;
      try {
        // What the reference does stays the same: with KEEP=<folder> it runs once.
        const file = process.env.KEEP && path.join(process.env.KEEP, `${name.replace(/\W+/g, '-')}.json`);
        const had = file && fs.existsSync(file);
        if (!had) runs += 1;
        const text = had ? fs.readFileSync(file, 'utf8') : JSON.stringify(await one(browser, R, R, kind, cut), null, 1), want = JSON.parse(text);
        if (file && !had) fs.writeFileSync(file, text);
        shapes.add(want.half.store.replace(/"(sha|given|seen|words|text)":"(?:\\.|[^"\\])*"/g, '"$1":""'));
        if (process.env.SHOW) console.log(name, text);
        for (const [how, a, b] of [['old -> new', O, N], ['new -> old', N, O], ['new -> new', N, N]]) {
          runs += 1;
          const got = JSON.stringify(await one(browser, a, b, kind, cut), null, 1);
          if (got !== text) { const [g, w] = [got.split('\n'), text.split('\n')], i = g.findIndex((l, n) => l !== w[n]); bad.push(`${name}, ${how}:\n  got  ${g[i]}\n  want ${w[i]}`); }
        }
      } catch (e) { bad.push(`${name}: ${e.message.split('\n')[0]}`); }
    }
  };
  await Promise.all(Array.from({ length: Number(process.env.WORKERS) || 8 }, works));
  await browser.close();
  console.log(bad.join('\n'));
  console.log(`${total} cuts of ${Object.keys(KINDS).length} kinds, ${shapes.size} shapes of the storage, ${runs} runs, ${bad.length} differ`);
  process.exitCode = bad.length ? 1 : 0;
}
module.exports = { CALM, IN, L, until, kept, cutter, plain };
if (require.main === module) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });
