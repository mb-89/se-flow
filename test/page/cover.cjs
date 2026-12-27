// What a case of the page's tests ran, as Chromium says it (SPEC R10.d): the units (outline.js) of the sources in flow.html. The runner of the
// page's tests hands that to ties.js after each green case, and touched.js reads it at the next change.
//
// That a function ran does not say that the case would see it break. What the case ran in a page that then loaded itself anew is lost, and
// so is what ran in a page that the page opened: Playwright reads a page only before it closes, or before the case loads it anew.
'use strict';
const { outlines, sha } = require('../../outline.js');
const { LOOK, MARKUP } = require('../../reached.js');

const MODULE = /^"([^"\n]+)": function \(module, exports, require\) \{\n/gm; // how build.js writes each source into the bundle
const fileOf = (id) => (id.startsWith('../') ? id.slice(3) : `src/${id.slice(2)}`);

// The sources in a script of the page, or [] where it is not the bundle: [{ file, at, text }].
function sourcesIn(script) {
  const heads = [...script.matchAll(MODULE)];
  return heads.map((m, k) => {
    const at = m.index + m[0].length;
    const end = k + 1 < heads.length ? heads[k + 1].index - 4 : script.lastIndexOf('\n}\n}'); // `\n},\n` stands between two
    const file = fileOf(m[1]), text = script.slice(at, end);
    return { file, at, text, hash: sha((file.endsWith('.json') ? text.replace(/^module\.exports = |;$/g, '') : text).trim()) };
  });
}

// The units that ran, as ties.js keeps them: { file: { text, units, ran } }. scripts, sheets: what Playwright's stopJSCoverage and
// stopCSSCoverage give. known: a Map for the outlines, which are made once.
function ranIn(scripts, sheets, known = new Map()) {
  const got = {};
  const outline = (sources) => {
    const fresh = sources.filter((s) => !known.has(s.file + s.hash));
    const made = outlines(Object.fromEntries(fresh.map((s) => [s.file, s.text])));
    for (const s of fresh) known.set(s.file + s.hash, made[s.file]);
  };
  const add = (file, text, units, k) => (got[file] || (got[file] = { text, units, ran: new Set() })).ran.add(k);
  for (const { source, functions } of scripts) {
    const all = sourcesIn(source || '');
    if (!all.length) continue;
    outline(all);
    add(MARKUP, '-', [{ name: '', kind: 'module', up: -1, hash: '', deep: '' }], 0); // the page that holds the bundle was read
    for (const { ranges: [whole] } of functions) {
      const s = whole.count && all.findLast((x) => x.at <= whole.endOffset);
      if (!s || whole.endOffset > s.at + s.text.length + 2) continue;
      const units = known.get(s.file + s.hash), from = whole.startOffset - s.at, to = whole.endOffset - s.at;
      if (from < 0 && to < s.text.length) continue; // the bundle's own loader
      if (from < 0) { add(s.file, s.hash, units, 0); continue; } // the function that build.js put around the source
      // Two functions may end at one place: `(a) => (b) => a`. The nearer start is the one.
      let k = -1;
      units.forEach((u, x) => { if (u.kind === 'function' && u.end === to && (k < 0 || Math.abs(u.start - from) < Math.abs(units[k].start - from))) k = x; });
      if (k >= 0) add(s.file, s.hash, units, k);
    }
  }
  if (!got[MARKUP]) return got;
  const looks = [...new Map(sheets.filter((s) => s.text).map((s) => [s.text, s])).values()], text = looks.map((s) => s.text).join('\n'), hash = sha(text.trim());
  outline([{ file: `${LOOK}.css`, text, hash }]);
  const units = known.get(`${LOOK}.css${hash}`);
  let at = 0;
  for (const s of looks) {
    for (const { ranges } of sheets.filter((x) => x.text === s.text)) for (const r of ranges) units.forEach((u, k) => { if (u.kind === 'rule' && u.start >= at + r.start && u.end <= at + r.end) add(LOOK, hash, units, k); });
    at += s.text.length + 1;
  }
  return got;
}

// Runs fn with a browser that writes down what its pages run, and gives that.
async function watch(browser, fn, known) {
  const scripts = [], sheets = [], open = new Set();
  const read = async (page) => { if (open.delete(page)) { scripts.push(...await page.coverage.stopJSCoverage()); sheets.push(...await page.coverage.stopCSSCoverage()); } };
  const start = async (page) => { await page.coverage.startJSCoverage({ resetOnNavigation: false, reportAnonymousScripts: true }); await page.coverage.startCSSCoverage({ resetOnNavigation: false }); open.add(page); };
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
  return ranIn(scripts, sheets, known);
}

module.exports = { watch, ranIn };
