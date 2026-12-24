// The builds that meet in a file (SPEC R6.h): two issues whose design has its yes, or whose build runs, that both name it in
// `where`, and neither waits for the other. Only whole files count: a folder stands in most issues and says nothing.
// Shared: runs in node and in the browser.
//
//   filesOf(plan)  the files that the builds of the plan's own repository name: [{ path, since: when the card was made }], but for the
//                  files that a build will make: nothing was moved there
//   sameFiles(plan, shared, names)  [{ file, repo, pair: [ref, ref] }], by file. shared: the files in which parts only register themselves; names: a Map of a file
//                  of the plan's own repository that is not there any more -> its names today (src/moved.js)
'use strict';
const { placeOf, placesOf } = require('./template/built.js');
const { reworkPhase } = require('./engine.js');

const isFile = (path) => /\.[^/.]+$/.test(path);
const builds = (c) => c.kind === 'card' && c.open && (['input-blessed', 'build'].includes(c.state) || (c.state === 'sent-back' && reworkPhase(c) === 'build'));

const filesOf = (plan) => [...plan.cards.values()].filter(builds).flatMap((c) => placesOf(c).filter((p) => !p.made && isFile(p.path) && (p.repo || plan.home) === plan.home).map((p) => ({ path: p.path, since: c.createdAt })));

function sameFiles(plan, shared = [], names = new Map()) {
  const by = new Map();
  const keyOf = ({ repo, path }) => `${repo || plan.home}\n${path}`;
  const free = new Set(shared.map((x) => keyOf(placeOf(x, plan.home))));
  for (const [ref, card] of plan.cards) {
    if (!builds(card)) continue;
    for (const key of new Set(placesOf(card).filter((p) => isFile(p.path)).flatMap((p) => (((p.repo || plan.home) === plan.home && names.get(p.path)) || [p.path]).map((path) => keyOf({ repo: p.repo, path }))))) if (!free.has(key)) by.set(key, [...(by.get(key) || []), ref]);
  }
  const waits = (a, b) => plan.upstream(a).has(b);
  return [...by].sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([key, refs]) => {
    const [repo, file] = key.split('\n');
    return refs.flatMap((a, i) => refs.slice(i + 1).filter((b) => !waits(a, b) && !waits(b, a)).map((b) => ({ file, repo, pair: [a, b] })));
  });
}

module.exports = { sameFiles, filesOf };
