// The page's way to a store that a program on this machine has open (src/node/local/program.js): the same functions as store.js, over
// local host. The program knows who writes, by the key in the address; nothing here says it. Shared: no node built-ins.
//
//   remote(address, { fetch, by }) -> { from, list, read, write, watch }     address: http://127.0.0.1:<port>/#key=<key>
'use strict';

function remote(address, { fetch: ask = fetch } = {}) {
  const url = new URL(address);
  const key = new URLSearchParams(url.hash.slice(1)).get('key');
  if (!key) throw new Error('the address has no key; expected the whole address that the program printed, with #key=; remedy: open that address');
  // The key stands behind the #, which a browser sends nowhere.
  async function call(method, path, body, signal) {
    const r = await ask(`${url.origin}/store/${path}`, { method, signal, headers: { Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
    const answer = await r.json();
    if (!r.ok) throw Object.assign(new Error(answer.error), answer.changed ? { changed: true } : {});
    return answer;
  }
  async function watch(f) {
    const end = new AbortController();
    let { at } = await call('GET', 'changes', undefined, end.signal);
    (async () => {
      while (!end.signal.aborted) {
        try {
          const got = await call('GET', `changes?since=${encodeURIComponent(at)}`, undefined, end.signal);
          at = got.at;
          if (got.numbers.length && !end.signal.aborted) await f(got.numbers);
        } catch (e) { if (!end.signal.aborted) await new Promise((ok) => { setTimeout(ok, 1000); }); }
      }
    })();
    return () => end.abort();
  }
  return { from: 'page', list: () => call('GET', 'issues'), read: (n) => call('GET', `issues/${n}`), write: (issues) => call('POST', 'issues', issues), watch };
}

module.exports = { remote };
