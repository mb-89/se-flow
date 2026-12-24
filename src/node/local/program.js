// The small program between the page and a store (SPEC R10.d): it answers src/store/remote.js on this machine alone. Who has the key of the address
// writes as the page, so the program prints it for the person and gives it to nobody else.
//
//   serve(store, { port }) -> { address, close }     store: opened from 'page'
'use strict';
const crypto = require('crypto');
const http = require('http');

const HOST = '127.0.0.1';
// An issue has at most 65,536 letters on GitHub, and an answer writes a few issues.
const MOST = 16 * 1024 * 1024;

const same = (a, b) => { const [x, y] = [a, b].map((t) => crypto.createHash('sha256').update(String(t)).digest()); return crypto.timingSafeEqual(x, y); };
const no = (status, cause, expected, remedy) => Object.assign(new Error(`${cause}; expected ${expected}; remedy: ${remedy}`), { status });

function bodyOf(req) {
  return new Promise((ok, fail) => {
    const parts = [];
    let size = 0;
    req.on('data', (d) => {
      size += d.length;
      // The rest is read and dropped, so that the answer arrives.
      if (size > MOST) { parts.length = 0; fail(no(413, 'the text is too long', `at most ${MOST / 1024 / 1024} MB`, 'write less at once')); } else parts.push(d);
    });
    req.on('error', fail);
    req.on('end', () => { try { ok(JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch (e) { fail(no(400, 'the text is no JSON', 'a list of issues', 'send it as src/store/remote.js does')); } });
  });
}

async function serve(store, { port = 0 } = {}) {
  if (store.from !== 'page') throw new Error(`the program serves the page, and this store is open from the ${store.from}; expected one from the page; remedy: open it so`);
  const key = crypto.randomBytes(24).toString('base64url');
  // The changes since the start, each with its place.
  const log = [];
  const stop = await store.watch((numbers) => { log.push(numbers); });
  const changes = (since) => ({ at: log.length, numbers: since == null ? [] : [...new Set(log.slice(Number(since)).flat())] });

  let origin = '';
  const server = http.createServer(async (req, res) => {
    const say = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(body)); };
    try {
      // Another page of the browser may send a request here, and a name of another machine may lead here: neither gets an answer.
      if (`http://${req.headers.host}` !== origin || (req.headers.origin && req.headers.origin !== origin)) throw no(403, 'the question comes from another page', `one from ${origin}`, 'open the address that the program printed');
      if (!same(req.headers.authorization, `Bearer ${key}`)) throw no(401, 'the key is not the one of this program', 'the key of the address that it printed at this start', 'open that address');
      const url = new URL(req.url, origin), one = /^\/store\/issues\/([1-9]\d*)$/.exec(url.pathname);
      if (req.method === 'GET' && one) return say(200, await store.read(Number(one[1])));
      if (req.method === 'GET' && url.pathname === '/store/issues') return say(200, await store.list());
      if (req.method === 'GET' && url.pathname === '/store/changes') return say(200, changes(url.searchParams.get('since')));
      if (req.method === 'POST' && url.pathname === '/store/issues') return say(200, await store.write(await bodyOf(req)));
      throw no(404, `the program knows no ${req.method} ${url.pathname}`, 'a question of src/store/remote.js', 'take the page and the program from one flow.html');
    } catch (e) { return say(e.status || (e.changed ? 409 : 422), { error: e.message, ...(e.changed ? { changed: true } : {}) }); }
  });
  await new Promise((ok, fail) => {
    server.once('error', (e) => fail(e.code !== 'EADDRINUSE' ? e : new Error(`the port ${port} is in use; expected a free one; remedy: end the program that has it, or name another one with --port`)));
    server.listen(port, HOST, ok);
  });
  origin = `http://${HOST}:${server.address().port}`;
  return {
    address: `${origin}/#key=${key}`,
    async close() { await stop(); server.closeAllConnections(); await new Promise((ok) => { server.close(ok); }); },
  };
}

module.exports = { serve };
