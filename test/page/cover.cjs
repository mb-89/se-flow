// The small set of the page's cases (SPEC R10.d): set.json names the page files that each case runs, and here Chromium says whether that is
// so. A case of the set fails where it names a file that it does not run.
//
// A file counts as run only when one of its functions ran that does not run by the mere opening of the page: loading the modules, reading
// the issues, and the first draw of MVP and of the list, with nobody touching anything. So a file whose every function runs at the opening
// is no case's. That a function ran does not say that the case would see it break.
'use strict';

const MODULE = /^"([^"\n]+)": function \(module, exports, require\) \{$/gm; // how build.js writes each source into the bundle
const PAGE = './page/';

// The functions that ran: file of src/page/ -> the places of its functions. entries: what Chromium says (Playwright's stopJSCoverage).
function ranIn(entries) {
  const ran = new Map();
  for (const { source, functions } of entries) {
    const mods = [...(source || '').matchAll(MODULE)].map((m) => ({ id: m[1], at: m.index }));
    if (!mods.length) continue;
    for (const { ranges: [whole] } of functions) {
      const mod = mods.filter((m) => m.at <= whole.startOffset).pop();
      if (!whole.count || !mod || !mod.id.startsWith(PAGE)) continue;
      const file = mod.id.slice(PAGE.length);
      ran.set(file, (ran.get(file) || new Set()).add(whole.startOffset - mod.at));
    }
  }
  return ran;
}

// Runs fn with a browser that writes down what its pages run, and gives that. A page is read before it closes or a case loads it anew, or at
// the end. Where the page loads itself anew, what ran before is lost: then a case runs more than is said here, never less.
async function watch(browser, fn) {
  const entries = [], open = new Set();
  const read = async (page) => { if (open.delete(page)) entries.push(...await page.coverage.stopJSCoverage()); };
  const start = async (page) => { await page.coverage.startJSCoverage({ resetOnNavigation: false, reportAnonymousScripts: true }); open.add(page); };
  const before = (o, name, act) => { const was = o[name].bind(o); o[name] = async (...a) => { await act(); return was(...a); }; };
  const watched = (ctx) => {
    const newPage = ctx.newPage.bind(ctx), mine = [];
    ctx.newPage = async () => {
      const page = await newPage();
      await start(page);
      mine.push(page);
      for (const go of ['goto', 'reload']) before(page, go, async () => { await read(page); await start(page); });
      before(page, 'close', () => read(page));
      return page;
    };
    before(ctx, 'close', async () => { for (const p of mine) await read(p); });
    return ctx;
  };
  const newContext = async (...a) => watched(await browser.newContext(...a));
  await fn({ newContext, newPage: async (...a) => (await newContext(...a)).newPage() });
  for (const p of open) await read(p);
  return ranIn(entries);
}

// Has each case of the set checked. tests: [{ name, fn(browser, fake) }]; set: { the end of a name: [files] }; opening(browser): opens the page
// as the person does, and touches nothing.
function covered(tests, set, opening) {
  let first = null; // once for all cases, and only where one runs
  for (const [name, files] of Object.entries(set)) {
    const t = tests.find((x) => x.name.endsWith(name));
    if (!t) throw new Error(`test/page/set.json names the case "${name}", which is not there; expected the name of a case; remedy: correct it`);
    const run = t.fn;
    t.fn = async (browser, fake) => {
      const opened = await (first = first || watch(browser, opening));
      const ran = await watch(browser, (b) => run(b, fake));
      const beyond = [...ran].filter(([f, all]) => [...all].some((x) => !(opened.get(f) || new Set()).has(x))).map(([f]) => f).sort();
      const wrong = files.filter((f) => !beyond.includes(f));
      if (wrong.length) throw new Error(`test/page/set.json says that this case runs ${wrong.join(', ')}, and Chromium says that no function there ran beyond the opening of the page; expected one; remedy: take the name out, or mend the case. It runs ${beyond.join(', ') || 'none'}`);
    };
  }
}

module.exports = { covered, ranIn };
