// Where the files of a card are today (SPEC R5.o). A card names its files in `where`, and its text stays as the person blessed it. A file that was
// moved since then has another name, and Git knows it: GitHub names the old one beside the new one in the commit that moved it. So this
// needs no history here: the checkout of a cloud session has only the last commits.
// Shared: no node built-ins.
'use strict';

const HOPS = 5;                   // how often one file is followed
const MOST = 40;                  // the most places that one card asks for
const FILES = 300;                // the files that GitHub names of a commit at once
const plain = (path) => String(path).replace(/^\.\//, '').replace(/\/$/, '');

// What GitHub said of a commit, by the request function: a commit never changes, and the cards of one look ask for the same ones.
const said = new WeakMap();
function filesOf(request, sha, page) {
  if (!said.has(request)) said.set(request, new Map());
  const by = said.get(request), key = `commits/${sha}?page=${page}`;
  if (!by.has(key)) by.set(key, request('GET', key).then((c) => c.files || [], (e) => { by.delete(key); throw e; }));
  return by.get(key);
}

// The commit's moves out of `path`, a file or a folder: the new names.
async function outOf(request, sha, path) {
  const out = [];
  for (let page = 1; page <= 10; page += 1) {
    const files = await filesOf(request, sha, page);
    out.push(...files.filter((f) => f.status === 'renamed' && (f.previous_filename === path || f.previous_filename.startsWith(`${path}/`))).map((f) => f.filename));
    if (files.length < FILES) break;
  }
  return out;
}

// The new names of these places (files or folders) in `base`, moved after the time `since`; [] where nothing was moved. The newest commit that
// touched a name is the one that moved it away, or it was not moved. GitHub calls a file moved by its likeness, so a new file that looks like a deleted one counts too.
// there(path): whether the base has the file, where the caller knows it: such a name is not followed further.
async function moved(request, places, { base, since, there = () => false }) {
  const found = new Set(), asked = new Set();
  let next = places.map(plain);
  for (let hop = 0; hop < HOPS && next.length; hop += 1) {
    const now = [];
    for (const path of next) {
      if (!path || asked.has(path) || asked.size >= MOST) continue;
      asked.add(path);
      const [last] = await request('GET', `commits?sha=${encodeURIComponent(base)}&path=${encodeURIComponent(path)}&since=${encodeURIComponent(since)}&per_page=1`);
      if (last) now.push(...await outOf(request, last.sha, path));
    }
    for (const f of now) found.add(f);
    next = now.filter((f) => !there(f));
  }
  return [...found];
}

module.exports = { moved, plain };
