// A keeper (store.js) in the memory of the browser: one IndexedDB database for each project. It outlives the tab, and all tabs of one address
// share it. It is gone when the person clears the data of that address.
'use strict';
const { open } = require('../page/store.js');

function browser(name) {
  const db = open(`flow-issues:${name}`), ticks = new Set();
  // A channel does not hear itself, so the stores of this page are told apart from the other tabs.
  const channel = new BroadcastChannel(`flow-issues:${name}`);
  const tell = () => { for (const t of ticks) t(); };
  channel.onmessage = tell;
  return {
    // Keys and texts of one transaction.
    all: () => db.stateDo('readonly', (s) => {
      const out = { result: [] }, keys = s.getAllKeys(), texts = s.getAll();
      texts.onsuccess = () => { out.result = keys.result.map((k, i) => [k, texts.result[i]]); };
      return out;
    }),
    one: async (n) => { const t = await db.stateDo('readonly', (s) => s.get(n)); return t === undefined ? null : t; },
    // It compares and writes in one transaction, and the browser lets one at a time write, whatever tab it is of.
    async swap(list) {
      const done = await db.stateDo('readwrite', (s) => {
        const out = { result: false };
        let left = list.length, same = true;
        for (const { n, was } of list) {
          const r = s.get(n);
          r.onsuccess = () => {
            if ((r.result === undefined ? null : r.result) !== was) same = false;
            left -= 1;
            if (left || !same) return;
            for (const x of list) s.put(x.text, x.n);
            out.result = true;
          };
        }
        return out;
      });
      if (done) { channel.postMessage('changed'); setTimeout(tell, 0); }
      return done;
    },
    async watch(tick) { ticks.add(tick); return () => { ticks.delete(tick); }; },
    close() { ticks.clear(); channel.close(); },
  };
}

module.exports = { browser };
