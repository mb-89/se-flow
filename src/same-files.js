// The builds that meet in a file (SPEC R6.h): two issues whose design has its yes, or whose build runs, that both name it in
// `where`, and neither waits for the other. Only whole files count: a folder stands in most issues and says nothing.
// Shared: runs in node and in the browser.
//
//   sameFiles(plan, shared)  [{ file, repo, pair: [ref, ref] }], by file. shared: the files in which parts only register themselves
'use strict';
const { placeOf, placesOf } = require('./template/built.js');
const { reworkPhase } = require('./engine.js');

const isFile = (path) => /\.[^/.]+$/.test(path);
const builds = (c) => c.kind === 'card' && c.open && (['input-blessed', 'build'].includes(c.state) || (c.state === 'sent-back' && reworkPhase(c) === 'build'));

function sameFiles(plan, shared = []) {
  const by = new Map();
  const keyOf = ({ repo, path }) => `${repo || plan.home}\n${path}`;
  const free = new Set(shared.map((x) => keyOf(placeOf(x, plan.home))));
  for (const [ref, card] of plan.cards) {
    if (!builds(card)) continue;
    for (const key of new Set(placesOf(card).filter((p) => isFile(p.path)).map(keyOf))) if (!free.has(key)) by.set(key, [...(by.get(key) || []), ref]);
  }
  const waits = (a, b) => plan.upstream(a).has(b);
  return [...by].sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([key, refs]) => {
    const [repo, file] = key.split('\n');
    return refs.flatMap((a, i) => refs.slice(i + 1).filter((b) => !waits(a, b) && !waits(b, a)).map((b) => ({ file, repo, pair: [a, b] })));
  });
}

module.exports = { sameFiles };
