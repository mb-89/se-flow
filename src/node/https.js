// HTTPS for node, through the environment's proxy by itself (node only). Node's `fetch` ignores HTTPS_PROXY, and a
// cloud session's token is a placeholder its proxy replaces: without the proxy GitHub answers 401. So every request
// of the tool goes through `fetch` here:
// - HTTPS_PROXY (or https_proxy) names the proxy; NO_PROXY (or no_proxy) the hosts that go direct.
// - The CA bundles the environment names (NODE_EXTRA_CA_CERTS, SSL_CERT_FILE) are trusted next to node's own.
// - Connections stay open, so many requests share few tunnels.
// - A connection that gives no sign for `limitS` seconds (LIMIT_S where the call names none) ends with ETIMEDOUT.
// It answers like fetch: { status, ok, headers: { get }, text(), json() }.
const fs = require('fs');
const http = require('http');
const https = require('https');
const tls = require('tls');

const LIMIT_S = 120;
const silent = (s) => Object.assign(new Error(`no sign for ${s} s`), { code: 'ETIMEDOUT' });

function envOf(env, name) {
  return env[name] || env[name.toLowerCase()] || '';
}

// Whether a host goes direct: NO_PROXY lists hosts, `.suffix` domains and `*`.
function direct(host, env) {
  const list = envOf(env, 'NO_PROXY').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  host = host.toLowerCase();
  return list.some((n) => n === '*' || n === host || (n.startsWith('.') ? host.endsWith(n) : host.endsWith('.' + n)));
}

// The trusted CAs: node's own, and each bundle the environment names.
function cas(env) {
  const out = new Set(tls.rootCertificates);
  for (const name of ['NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE']) {
    const file = env[name];
    if (!file) continue;
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (e) {
      throw new Error(`${name} names ${file}, which cannot be read (${e.code}); expected a CA bundle; remedy: fix ${name} or unset it`);
    }
    for (const pem of text.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || []) out.add(pem + '\n');
  }
  return [...out];
}

// An agent that opens each connection through the proxy with CONNECT, then TLS inside the tunnel.
class TunnelAgent extends https.Agent {
  constructor(proxy, opts) {
    super(opts);
    this.proxy = proxy;
  }

  createConnection(opts, done) {
    const target = `${opts.host}:${opts.port || 443}`;
    const p = this.proxy;
    const headers = { host: target };
    if (p.username) headers['proxy-authorization'] = 'Basic ' + Buffer.from(`${decodeURIComponent(p.username)}:${decodeURIComponent(p.password)}`).toString('base64');
    const req = http.request({ host: p.hostname, port: p.port || 80, method: 'CONNECT', path: target, headers, timeout: LIMIT_S * 1000 });
    req.once('timeout', () => req.destroy(silent(LIMIT_S)));
    req.once('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        done(Object.assign(new Error(`the proxy ${p.host} refused a tunnel to ${target} (${res.statusCode}); expected 200; remedy: check HTTPS_PROXY and the environment's network rules`), { status: res.statusCode, unsent: true }));
        return;
      }
      done(null, tls.connect({ socket, servername: opts.servername || opts.host, ca: opts.ca }));
    });
    req.once('error', (e) => done(Object.assign(new Error(`the proxy ${p.host} cannot be reached (${e.message}); expected the proxy HTTPS_PROXY names; remedy: check HTTPS_PROXY`), { code: e.code, unsent: true })));
    req.end();
  }
}

// A fetch-like function for one environment (default: process.env). One agent per proxy, kept alive.
function make(env) {
  env = env || process.env;
  let ca = null;
  const agents = new Map();
  function agentFor(url) {
    const proxyText = envOf(env, 'HTTPS_PROXY');
    const key = proxyText && !direct(url.hostname, env) ? proxyText : '';
    if (!agents.has(key)) {
      ca = ca || cas(env);
      const opts = { keepAlive: true, maxSockets: 16, ca };
      agents.set(key, key ? new TunnelAgent(new URL(/^\w+:\/\//.test(key) ? key : 'http://' + key), opts) : new https.Agent(opts));
    }
    return agents.get(key);
  }
  return function fetch(target, init) {
    init = init || {};
    const url = new URL(target);
    const limitS = init.limitS || LIMIT_S;
    return new Promise((answer, fail) => {
      let timer = null;
      const resolve = (x) => { clearTimeout(timer); answer(x); };
      const reject = (e) => { clearTimeout(timer); fail(e); };
      const sign = () => {
        clearTimeout(timer);
        timer = setTimeout(() => { const e = silent(limitS); reject(e); req.destroy(e); }, limitS * 1000);
      };
      const req = https.request(url, { method: init.method || 'GET', headers: init.headers || {}, agent: agentFor(url) }, (res) => {
        const chunks = [];
        res.on('data', (c) => { chunks.push(c); sign(); });
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({
            status: res.statusCode,
            ok: res.statusCode >= 200 && res.statusCode < 300,
            headers: { get: (n) => res.headers[String(n).toLowerCase()] || null },
            text: async () => text,
            json: async () => JSON.parse(text),
          });
        });
        res.on('error', reject);
      });
      req.on('error', reject);
      sign();
      if (init.body != null) req.write(init.body);
      req.end();
    });
  };
}

let shared = null;
// The process's fetch, made once.
function fetch(target, init) {
  shared = shared || make(process.env);
  return shared(target, init);
}

module.exports = { fetch, make, direct, cas };
