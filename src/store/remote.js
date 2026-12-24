// The page's way to a store that a program on this machine has open (src/node/local/program.js): the same functions as store.js, over
// local host. The program knows who writes, by the key in the address; nothing here says it. Shared: no node built-ins.
//
//   remote(address, { fetch, every, lost }) -> { from, list, read, write, watch }     address: http://127.0.0.1:<port>/#key=<key>
//     every: ms between two questions for changes; lost(error): the program has another key now, and a watch ends
'use strict';

function remote(address, { fetch: ask = fetch, every = 500, lost = () => {} } = {}) {
  const url = new URL(address);
  const key = new URLSearchParams(url.hash.slice(1)).get('key');
  if (!key) throw new Error('the address has no key; expected the whole address that the program printed, with #key=; remedy: open that address');
  // The key stands behind the #, which a browser sends nowhere.
  async function call(method, path, body, signal) {
    const r = await ask(`${url.origin}/store/${path}`, { method, signal, headers: { Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
    const answer = await r.json();
    if (!r.ok) throw Object.assign(new Error(answer.error), { status: r.status }, answer.changed ? { changed: true } : {});
    return answer;
  }
  // Short questions, one after the other: a browser holds few connections to one address, and all its tabs share them.
  async function watch(f) {
    const end = new AbortController();
    let { at } = await call('GET', 'changes', undefined, end.signal);
    (async () => {
      while (!end.signal.aborted) {
        await new Promise((ok) => { setTimeout(ok, every); });
        try {
          const got = await call('GET', `changes?since=${at}`, undefined, end.signal);
          if (got.numbers.length && !end.signal.aborted) await f(got.numbers);
          at = got.at;
        } catch (e) {
          // The program started again, with a new key: this address is no longer good.
          if (e.status === 401 && !end.signal.aborted) { end.abort(); lost(e); }
        }
      }
    })();
    return () => end.abort();
  }
  return { from: 'page', list: () => call('GET', 'issues'), read: (n) => call('GET', `issues/${n}`), write: (issues) => call('POST', 'issues', issues), watch };
}

module.exports = { remote };
