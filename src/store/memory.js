// A keeper (store.js) in the memory of one program: it goes with it. Shared: no node built-ins.
'use strict';

function memory() {
  const texts = new Map(), ticks = new Set();
  return {
    all: async () => [...texts],
    one: async (n) => (texts.has(n) ? texts.get(n) : null),
    async swap(list) {
      if (list.some(({ n, was }) => (texts.has(n) ? texts.get(n) : null) !== was)) return false;
      for (const { n, text } of list) texts.set(n, text);
      for (const t of ticks) Promise.resolve().then(t);
      return true;
    },
    async watch(tick) { ticks.add(tick); return () => { ticks.delete(tick); }; },
  };
}

module.exports = { memory };
