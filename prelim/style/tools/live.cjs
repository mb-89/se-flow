// live.cjs: the real pages, with their scripts, with the sheets in them. openLive(folder, name, device, mode) gives the page in the state of the rig.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const { chromium } = require('playwright');
const src = fs.readFileSync(path.join(ROOT, 'snap.cjs'), 'utf8');
const DEVICES = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 900 } };
const file = (f) => f;
const PAGES = eval('({' + src.slice(src.indexOf('const PAGES = {') + 15, src.indexOf('\n};\n// Runs in the page') + 1) + '})');
const css = (folder, kind) => ['tokens.css', kind + '.css'].map((f) => { const p = path.join(ROOT, folder, f); return fs.existsSync(p) ? '<style>' + fs.readFileSync(p, 'utf8') + '</style>' : ''; }).join('');
function dress(html, folder, kind) { const s = css(folder, kind); const h = html.indexOf('</head>'); html = html.slice(0, h) + s + html.slice(h); const b = html.lastIndexOf('</body>'); return html.slice(0, b) + s + html.slice(b); }
let fake, at, browser, now = 'empty';
async function site() {
  const html = fs.readFileSync(path.join(ROOT, 'src-se-flow/flow.html'), 'utf8');
  const server = require('http').createServer((q, r) => { if (q.url.split('?')[0] !== '/dev/') { r.writeHead(404); return r.end('no'); } r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); r.end(dress(html, now, 'cockpit')); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}/dev/`, stop: () => { server.closeAllConnections(); server.close(); } };
}
async function start() { const { world } = require('../world.cjs'); fake = await world(); at = await site(); browser = await chromium.launch(); return browser; }
async function stop() { await browser.close(); at.stop(); await fake.stop(); }
async function openLive(folder, name, device, mode, { scale = 1, act = true } = {}) {
  const spec = PAGES[name], ctx = await browser.newContext({ viewport: DEVICES[device], deviceScaleFactor: scale, colorScheme: mode, hasTouch: device === 'phone', isMobile: device === 'phone', reducedMotion: 'reduce' });
  const page = await ctx.newPage(), said = []; page.setDefaultTimeout(15000); page.on('pageerror', (e) => said.push(e.message));
  if (spec.view) {
now = folder;
    await ctx.addInitScript((r) => { localStorage.setItem('se-flow.token', 'tok-person'); localStorage.setItem('se-flow.repo', r); }, 'acme/proj');
    await page.goto(`${at.url}#api=${fake.url}&still=0&poll=600000&show=60000&view=${spec.view}`); await page.waitForSelector('body[data-ready="1"]');
  } else {
    const [f, hash] = spec.url.split('#'), html = dress(fs.readFileSync(path.join(ROOT, f), 'utf8'), folder, 'documents');
const tmp = path.join(__dirname, `tmp-${process.pid}-${folder}-${f}`); fs.writeFileSync(tmp, html); await page.goto('file://' + tmp + (hash ? '#' + hash : '')); fs.rmSync(tmp);
  }
  await page.waitForTimeout(spec.url ? 2500 : 800);
  if (act && spec.do) await spec.do(page);
  await page.mouse.move(0, 0);
  return { page, said, close: () => ctx.close() };
}
module.exports = { start, stop, openLive, PAGES, DEVICES };
