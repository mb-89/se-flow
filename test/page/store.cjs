// The cases of test/store-contract.js in a real browser (SPEC R10.a): the memory of the browser, and the page's way to a folder through the program.
// Playwright is no dependency of se-flow: where it is not installed, these tests are skipped, and FLOW_PAGE_TESTS=required makes them fail.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tmp } = require('../tmp.js');
const { cases } = require('../store-contract.js');
const store = require('../../src/store/store.js');
const { folder } = require('../../src/node/local/folder.js');
const { serve } = require('../../src/node/local/program.js');
let chromium = null;
try { ({ chromium } = require('playwright')); } catch (e) { chromium = null; }

// The modules that `names` need, as one script with a `load`, as the build makes them into the page.
function bundle(names) {
  const all = {};
  const add = (file) => {
    if (all[file]) return;
    const text = fs.readFileSync(file, 'utf8');
    all[file] = file.endsWith('.json') ? `module.exports = ${text}` : text;
    for (const [, to] of all[file].matchAll(/require\('(\.[^']+)'\)/g)) add(require.resolve(path.resolve(path.dirname(file), to)));
  };
  names.forEach(add);
  const id = (f) => path.relative(path.join(__dirname, '../..'), f);
  const table = Object.entries(all).map(([f, code]) => `${JSON.stringify(id(f))}: [{${[...code.matchAll(/require\('(\.[^']+)'\)/g)].map(([, to]) => `${JSON.stringify(to)}: ${JSON.stringify(id(require.resolve(path.resolve(path.dirname(f), to))))}`)}}, function (module, exports, require) {${code}\n}]`);
  return `(() => { const all = {${table.join(',\n')}}, had = {}; window.load = (n) => { if (!had[n]) { had[n] = { exports: {} }; all[n][1](had[n], had[n].exports, (x) => load(all[n][0][x])); } return had[n].exports; }; })();`;
}
const SCRIPT = bundle(['../store-contract.js', '../../src/store/store.js', '../../src/store/browser.js', '../../src/store/remote.js'].map((f) => path.join(__dirname, f)));

// A page of this address with the modules in it, and nothing else.
async function pageAt(context, url) {
  const page = await context.newPage();
  await page.route((u) => u.pathname === '/', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>x</title>' }));
  await page.goto(url);
  await page.evaluate(SCRIPT);
  return page;
}

if (!chromium) {
  test('R10.a: the stores of the page in a browser', { skip: process.env.FLOW_PAGE_TESTS !== 'required' && 'Playwright is not installed' }, () => assert.fail('Playwright is not installed; expected it here; remedy: install it, or leave FLOW_PAGE_TESTS out'));
} else {
  let going;
  const context = async () => { going = going || chromium.launch(); return (await going).newContext(); };
  test.after(async () => { if (going) await (await going).close(); });

  for (const [n, c] of cases.entries()) {
    test(`R10.a: the memory of the browser: ${c.name}`, async () => {
      const ctx = await context();
      try {
        const page = await pageAt(ctx, 'http://127.0.0.1:1/');
        await page.evaluate(async (k) => {
          const { browser } = load('src/store/browser.js'), S = load('src/store/store.js'), last = browser('x');
          await load('test/store-contract.js').cases[k].run({ open: async (from) => S.open(browser('x'), { from }), edit: async (i, text) => last.swap([{ n: i, was: await last.one(i), text }]) });
        }, n);
      } finally { await ctx.close(); }
    });

    test(`R10.a: a page in the browser, a folder behind the program: ${c.name}`, async () => {
      const dir = tmp(), at = (from) => store.open(folder(dir, { every: 30 }), { from });
      const program = await serve(at('page'));
      const ctx = await context();
      try {
        const page = await pageAt(ctx, program.address);
        // The commands beside the page: stores in this process, which the page reaches by name.
        const own = [];
        await page.exposeFunction('beside', async (k, what, x) => {
          try {
            if (what === 'open') return { got: own.push({ s: at(x), heard: [] }) - 1 };
            const o = own[k];
            if (what === 'edit') return { got: fs.writeFileSync(path.join(dir, `${x[0]}.md`), x[1]) };
            if (what === 'watch') { o.stop = await o.s.watch((l) => o.heard.push(...l)); return {}; }
            if (what === 'heard') return { got: o.heard.splice(0) };
            if (what === 'stop') return { got: await o.stop() };
            return { got: await o.s[what](x) };
          } catch (e) { return { error: e.message, changed: e.changed }; }
        });
        await page.evaluate(async (k) => {
          const call = async (...a) => { const r = await window.beside(...a); if (r.error) throw Object.assign(new Error(r.error), { changed: r.changed }); return r.got; };
          const open = async (from) => {
            if (from === 'page') return load('src/store/remote.js').remote(location.href, { every: 30 });
            const o = await call(0, 'open', from);
            return {
              from, list: () => call(o, 'list'), read: (i) => call(o, 'read', i), write: (l) => call(o, 'write', l),
              watch: async (f) => { await call(o, 'watch'); const t = setInterval(async () => { const l = await call(o, 'heard'); if (l.length) f(l); }, 30); return () => { clearInterval(t); return call(o, 'stop'); }; },
            };
          };
          await load('test/store-contract.js').cases[k].run({ open, edit: (i, text) => call(0, 'edit', [i, text]) });
        }, n);
      } finally { await ctx.close(); await program.close(); }
    });
  }

  test('R10.a: the memory of the browser is there after a restart of the page, and a second tab hears of a change', async () => {
    const ctx = await context();
    try {
      const [one, two] = [await pageAt(ctx, 'http://127.0.0.1:1/'), await pageAt(ctx, 'http://127.0.0.1:1/')];
      const start = (p) => p.evaluate(async () => { window.s = load('src/store/store.js').open(load('src/store/browser.js').browser('x'), { from: 'page' }); window.heard = []; await window.s.watch((l) => window.heard.push(...l)); });
      await Promise.all([start(one), start(two)]);
      await one.evaluate(() => window.s.write([{ number: 1, title: 'Kept', body: 'b', labels: [], state: 'open', blockedBy: [], comments: [], last: 0, version: null }]));
      await two.waitForFunction(() => window.heard.includes(1), null, { timeout: 8000 });
      await one.close();
      const again = await pageAt(ctx, 'http://127.0.0.1:1/');
      await start(again);
      assert.strictEqual(await again.evaluate(async () => (await window.s.read(1)).title), 'Kept');
    } finally { await ctx.close(); }
  });
}
