// The saved copy of GitHub's answers (node only): one file per repository, each answer with its ETag. The reader
// asks again with If-None-Match, and GitHub answers "304 Not Modified" for what has not changed, which costs no
// request of the rate limit. The folder: FLOW_CACHE, else $XDG_CACHE_HOME/se-flow, else ~/.cache/se-flow.
// FLOW_CACHE=off keeps no copy. A copy that cannot be read or written is no error: the reader asks in full, and no function
// here throws. The time of the file is the time at which the last read of all cards began. A file is never replaced by an
// older one. The names of the files are in lower case, as GitHub's names are case-blind.
// The file `last-write` has the time of the last write of this machine to GitHub, to any repository: a copy holds cards of
// other repositories too. A read that began before it, or during it, may hold a card as it was.
// Beside the copy lies a small file for other programs, <owner>__<name>.waiting.json: the cards that wait for the
// person at that read (contract/flow.cue, #Waiting). SE shows their number from it, and never asks GitHub.
const fs = require('fs');
const os = require('os');
const path = require('path');

const DAY_MS = 86400000;

function folder(env) {
  env = env || process.env;
  if (env.FLOW_CACHE === 'off') return null;
  if (env.FLOW_CACHE) return env.FLOW_CACHE;
  // A user id without a name has no home folder, and so no copy.
  try { return path.join(env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'se-flow'); } catch (e) { return null; }
}

// The file of a repository, `<owner>__<name>.<what>`; null where no copy is kept.
function fileOf(repo, what, env) {
  const dir = folder(env);
  return dir && path.join(dir, `${repo.toLowerCase().replace('/', '__')}.${what}`);
}

// The time of a file in ms; 0 for none.
function timeOf(file) {
  try { return Math.round(fs.statSync(file).mtimeMs); } catch (e) { return 0; }
}

// The folder of a file here, for this user alone.
const makeFolder = (file) => fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });

// Writes the file whole with the time `at`, under a name of its own first: two commands may write at once. A newer one of
// another command stays. Only this user reads it: it holds the texts of private cards.
function write(file, text, at) {
  const there = timeOf(file);
  if (there > at && there <= Date.now()) return false;
  makeFolder(file);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.utimesSync(tmp, new Date(at), new Date(at));
  fs.renameSync(tmp, file);
  return true;
}

// An older version wrote the name in GitHub's case, for each user to read: such a file goes. Where the disk does not tell the
// cases apart, it is the copy itself.
function dropOlder(file) {
  const dir = path.dirname(file);
  const ino = (f) => { try { return fs.statSync(f).ino; } catch (e) { return null; } };
  for (const name of fs.readdirSync(dir)) {
    const other = path.join(dir, name);
    if (other !== file && name.toLowerCase() === path.basename(file) && ino(other) !== ino(file)) fs.rmSync(other, { force: true });
  }
}

// The copy of one repository: at, written, get(path), set(path, etag, data, mark), save(at). `at`: when all cards were read
// last, in ms; 0 for never. `written`: when this machine wrote to GitHub last. `mark`: the change of the card that the answer
// belongs to (github.js); while the card has it, the answer needs no request. Save drops an answer that no command used today
// or yesterday: each command uses its own ones. Its `at` names the read of all cards that ends here; without it the time stays.
function open(repo, env) {
  const file = fileOf(repo, 'json', env);
  let old = {};
  let at = 0;
  let written = 0;
  if (file) {
    // The folder is there before the first question goes out, so a write during the first read finds its place (`stale`).
    try {
      makeFolder(file);
      dropOlder(file);
    } catch (e) { /* no copy */ }
    written = timeOf(lastWrite(env));
    // The time first: a copy that another command puts there in between is newer than this says.
    const time = timeOf(file);
    try {
      // A file that another user put there is no copy of ours.
      const mine = !process.getuid || fs.statSync(file).uid === process.getuid();
      const all = mine && JSON.parse(fs.readFileSync(file, 'utf8'));
      if (all && typeof all === 'object') [old, at] = [all, time];
    } catch (e) { /* no copy */ }
  }
  const day = (ms) => new Date(ms).toISOString().slice(0, 10);
  const today = day(Date.now());
  const used = {};
  let changed = false;
  let size = Object.keys(old).length;
  return {
    file,
    at,
    written,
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
      const kept = Object.entries(old).filter(([p, e]) => !used[p] && (e.day || today) >= day(Date.now() - DAY_MS));
      const count = kept.length + Object.keys(used).length;
      const differs = changed || count !== size;
      if (!differs && now === at) return false;
      at = now;
      try {
        if (!write(file, JSON.stringify(Object.fromEntries([...kept, ...Object.entries(used).map(([p, e]) => [p, { ...e, day: today }])])), now)) return false;
      } catch (e) {
        return false;
      }
      [changed, size] = [false, count];
      return differs;
    },
  };
}

const lastWrite = (env) => path.join(folder(env), 'last-write');

// This machine writes to GitHub: the next command asks what changed, however new the copies are. The door says it before and
// after each write (door.js). Without a folder nobody reads. A `last-write` of another user cannot be set: a new one takes its
// place, and where that fails too, the copies go.
function stale(env) {
  if (!folder(env)) return;
  const now = new Date();
  const file = lastWrite(env);
  try { fs.utimesSync(file, now, now); } catch (e) {
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(tmp, '');
      fs.utimesSync(tmp, now, now);
      fs.renameSync(tmp, file);
    } catch (x) {
      try { for (const f of fs.readdirSync(folder(env))) if (/__.*(?<!\.waiting)\.json$/.test(f)) fs.rmSync(path.join(folder(env), f), { force: true }); } catch (y) { /* no copy */ }
    }
  }
}

// How many questions of GitHub's hour are used, as the last answers said: { used, reset } (reset in ms), or null when that hour
// is over. All that work with the sign-in of one person count together: their page and each session. The file is written
// again after some more, so that a read of many cards does not write it each time.
const STEP = 25;
const usageFile = (env) => { const dir = folder(env); return dir && path.join(dir, 'usage.json'); };
function usage(env) {
  try { const u = JSON.parse(fs.readFileSync(usageFile(env), 'utf8')); return u.reset > Date.now() && u.used >= 0 ? u : null; } catch (e) { return null; }
}
let last = { used: 0, reset: 0 };
function count(used, resetS, env) {
  const now = { used: Number(used), reset: Number(resetS) * 1000 };
  if (!(now.used > 0 && now.reset > 0) || !usageFile(env)) return;
  if (now.reset === last.reset && Math.abs(now.used - last.used) < STEP) return;
  last = now;
  try { const tmp = `${usageFile(env)}.${process.pid}.tmp`; makeFolder(tmp); fs.writeFileSync(tmp, JSON.stringify(now)); fs.renameSync(tmp, usageFile(env)); } catch (e) { /* nobody spares then */ }
}

// The cards that wait for the person, for other programs: [{ card: ref, state }], as they were at the time `at`.
function waiting(repo, at, cards, env) {
  const file = fileOf(repo, 'waiting.json', env);
  try { if (file) write(file, JSON.stringify({ repo: repo.toLowerCase(), read: new Date(at).toISOString(), waiting: cards }), at); } catch (e) { /* the readers see the time of the last one */ }
}

module.exports = { open, folder, fileOf, stale, waiting, usage, count };
