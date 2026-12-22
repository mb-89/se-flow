// The saved copy of GitHub's answers (node only): one file per repository, each answer with its ETag. The reader
// asks again with If-None-Match, and GitHub answers "304 Not Modified" for what has not changed, which costs no
// request of the rate limit. The folder: FLOW_CACHE, else $XDG_CACHE_HOME/se-flow, else ~/.cache/se-flow.
// FLOW_CACHE=off keeps no copy. A copy that cannot be read or written is no error: the reader asks in full.
// The time of the file is the time of the last read of all cards.
// Beside it lies a small file for other programs, <owner>__<name>.waiting.json in lower case: the cards that wait for the
// person at that read (contract/flow.cue, #Waiting). SE shows their number from it, and never asks GitHub.
const fs = require('fs');
const os = require('os');
const path = require('path');

const DAY_MS = 86400000;

function folder(env) {
  env = env || process.env;
  if (env.FLOW_CACHE === 'off') return null;
  if (env.FLOW_CACHE) return env.FLOW_CACHE;
  return path.join(env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'se-flow');
}

const fileOf = (dir, repo) => dir && path.join(dir, repo.replace('/', '__') + '.json');

// Writes the file whole, under a name of its own first: two commands may write at once.
function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

// The copy of one repository: at, get(path), set(path, etag, data, mark), save(at). `at`: when all cards were read last, in
// ms; 0 for never. `mark`: the change of the card that the answer belongs to (github.js); while the card has it, the
// answer needs no request. Save drops an answer that no command used today or yesterday: each command uses its own ones.
// Its `at` names the read of all cards that ends here; without it the time stays.
function open(repo, env) {
  const file = fileOf(folder(env), repo);
  let old = {};
  let at = 0;
  if (file) {
    try {
      old = JSON.parse(fs.readFileSync(file, 'utf8'));
      at = fs.statSync(file).mtimeMs;
    } catch (e) {
      old = {};
    }
  }
  const day = (ms) => new Date(ms).toISOString().slice(0, 10);
  const today = day(Date.now());
  const used = {};
  let changed = false;
  return {
    file,
    at,
    get(p) {
      if (!used[p] && old[p]) {
        const { day: last, ...e } = old[p];
        used[p] = e;
        changed = changed || last !== today;
      }
      return used[p] || null;
    },
    set(p, etag, data, mark) {
      used[p] = mark ? { etag, data, mark } : { etag, data };
      changed = true;
    },
    save(now = at) {
      if (!file) return false;
      at = now;
      const kept = Object.entries(old).filter(([p, e]) => !used[p] && (e.day || today) >= day(Date.now() - DAY_MS));
      const differs = changed || kept.length + Object.keys(used).length !== Object.keys(old).length;
      try {
        if (differs) write(file, JSON.stringify(Object.fromEntries([...kept, ...Object.entries(used).map(([p, e]) => [p, { ...e, day: today }])])));
        fs.utimesSync(file, new Date(now), new Date(now));
        return differs;
      } catch (e) {
        return false;
      }
    },
  };
}

// This machine changed a card of the repository: the next command asks GitHub what changed, however new the copy is.
function stale(repo, env) {
  const file = fileOf(folder(env), repo);
  try { if (file) fs.utimesSync(file, 0, 0); } catch (e) { /* no copy */ }
}

// The cards that wait for the person, for other programs: [{ card: ref, state }], as they were at the time `at`.
function waiting(repo, at, cards, env) {
  const file = fileOf(folder(env), `${repo.toLowerCase()}.waiting`);
  try { if (file) write(file, JSON.stringify({ repo: repo.toLowerCase(), read: new Date(at).toISOString(), waiting: cards })); } catch (e) { /* the readers see the time of the last one */ }
}

module.exports = { open, folder, stale, waiting };
