// The tool reaches GitHub through the environment's proxy by itself (card #10): HTTPS_PROXY, NO_PROXY and the CA
// bundle it names. Runs a local CONNECT proxy and a local HTTPS server with a certificate made by openssl.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const { spawnSync } = require('node:child_process');
const flowHttps = require('../src/node/https.js');

test('R3.a: NO_PROXY names the hosts that go direct', () => {
  const env = { NO_PROXY: 'localhost,.internal,example.com' };
  assert.deepStrictEqual(['localhost', 'a.internal', 'example.com', 'api.example.com', 'api.github.com'].map((h) => flowHttps.direct(h, env)), [true, true, true, true, false]);
  assert.strictEqual(flowHttps.direct('x', { no_proxy: '*' }), true);
});

test('R8.b: a CA bundle that cannot be read is refused with the remedy', () => {
  assert.throws(() => flowHttps.cas({ SSL_CERT_FILE: '/nope/ca.crt' }), /SSL_CERT_FILE names \/nope\/ca.crt, which cannot be read.*remedy: fix SSL_CERT_FILE/);
});

const openssl = spawnSync('openssl', ['version']).status === 0;

test('R3.a: a request goes through HTTPS_PROXY with CONNECT, trusting the CA bundle SSL_CERT_FILE names', { skip: !openssl && 'no openssl' }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-https-'));
  const key = path.join(dir, 'k.pem');
  const cert = path.join(dir, 'c.pem');
  const made = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost', '-keyout', key, '-out', cert, '-days', '1'], { encoding: 'utf8' });
  assert.strictEqual(made.status, 0, made.stderr);
  const server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
    res.writeHead(200, { etag: '"x"' });
    res.end(JSON.stringify({ path: req.url, auth: req.headers.authorization }));
  });
  const tunnels = [];
  const proxy = http.createServer();
  proxy.on('connect', (req, socket) => {
    tunnels.push(req.url);
    const [host, port] = req.url.split(':');
    const up = net.connect(Number(port), host === 'localhost' ? '127.0.0.1' : host, () => {
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      up.pipe(socket);
      socket.pipe(up);
    });
    up.on('error', () => socket.destroy());
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); proxy.close(); });
  const target = `https://localhost:${server.address().port}/repos/o/r`;
  const env = { HTTPS_PROXY: `http://127.0.0.1:${proxy.address().port}`, SSL_CERT_FILE: cert };
  const fetch = flowHttps.make(env);
  const r = await fetch(target, { headers: { Authorization: 'Bearer proxy-injected' } });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(await r.json(), { path: '/repos/o/r', auth: 'Bearer proxy-injected' });
  assert.strictEqual(r.headers.get('ETag'), '"x"');
  await fetch(target);
  assert.deepStrictEqual(tunnels, [`localhost:${server.address().port}`], 'two requests, one kept-alive tunnel');
  const direct = flowHttps.make(Object.assign({ NO_PROXY: 'localhost' }, env));
  assert.strictEqual((await direct(target)).status, 200);
  assert.strictEqual(tunnels.length, 1, 'NO_PROXY goes direct');
  await assert.rejects(flowHttps.make({ HTTPS_PROXY: env.HTTPS_PROXY })(target), /self-signed|certificate/, 'without the bundle the certificate is not trusted');
});
