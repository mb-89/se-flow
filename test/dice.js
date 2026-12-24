// mulberry32: the same numbers for the same seed, everywhere. For the tests that play a story in random order.
'use strict';
module.exports = (seed) => {
  let a = seed * 0x9E3779B1 | 0;
  const next = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { of: (list) => list[Math.floor(next() * list.length)], under: (p) => next() < p, int: (n) => Math.floor(next() * n) };
};
