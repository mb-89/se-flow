// A keeper (src/store/store.js) in a folder: one text file for each issue, <number>.md, which any program can read (SPEC R10.b).
//
// Several programs may use the folder at once: the program of the page, and each command. So
//   - one at a time reads or writes, by the file `lock`. It names its owner; where that one has died, the next one takes it away;
//   - a write of several issues goes into the file `write.json` first, and from then on it counts. Where the program dies before
//     all files have their new text, the next one ends it.
// A person may edit a file with any editor. The tool sees the new text at its next read, and an older read then writes nothing.
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const FILE = /^([1-9]\d*)\.md$/;
const LOCK_MS = 10000;
const LOOK_MS = 400;

const sleep = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const textOf = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };

// Windows refuses a new name for a moment while another program has the file open.
function put(file, text, rename = fs.renameSync) {
  const next = `${file}.${process.pid}.new`;
  const fd = fs.openSync(next, 'w', 0o600);
  try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  for (let n = 1; ; n += 1) {
    try { return rename(next, file); } catch (e) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code) || n === 50) { fs.rmSync(next, { force: true }); throw e; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}

// ---------- the lock ----------

// A process number says something only on its own machine, and there only among the processes that see each other: a container has numbers of its own.
const HOST = [os.hostname().replace(/\s/g, '-'), process.platform, (() => { try { return fs.readlinkSync('/proc/self/ns/pid'); } catch (e) { return ''; } })()].filter(Boolean).join('/');
// When a process began, where the system says it: a number is given again to another one.
const began = (pid) => { try { return fs.readFileSync(`/proc/${pid}/stat`, 'utf8').replace(/^.*\) /s, '').split(' ')[19]; } catch (e) { return '-'; } };
const mine = new Set();
// Whether the owner that a lock names has died. Of another machine nobody can say it.
function dead(owner) {
  const [host, pid, id, since] = String(owner).split(' ');
  if (host !== HOST || !since) return false;
  // This process, and none of its locks: one that had the same number before.
  if (Number(pid) === process.pid) return !mine.has(id);
  try { process.kill(Number(pid), 0); } catch (e) { return e.code === 'ESRCH'; }
  return since !== '-' && began(pid) !== '-' && began(pid) !== since;
}

// Makes the lock with its owner in it, in one step; false where it is there. Some disks know no second name for a file: there it takes two.
function make(file, owner, id) {
  const own = `${file}.${id}.own`;
  fs.writeFileSync(own, owner, { mode: 0o600 });
  try { fs.linkSync(own, file); return true; } catch (e) {
    // ENOENT: another one took the name away, whose clock says that it is old. The next try has a new one.
    if (['EEXIST', 'ENOENT'].includes(e.code)) return false;
    if (!['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EINVAL', 'EACCES', 'EMLINK'].includes(e.code)) throw e;
  } finally { fs.rmSync(own, { force: true }); }
  try { fs.writeFileSync(file, owner, { flag: 'wx', mode: 0o600 }); return true; } catch (e) {
    // Windows says EPERM of a file that is just going away.
    if (['EEXIST', 'EPERM', 'EBUSY'].includes(e.code)) return false;
    throw e;
  }
}
const reads = (file) => { try { return textOf(file); } catch (e) { return null; } };

// Takes the lock, and gives the function that ends it; null while somebody has it.
function take(file) {
  const id = crypto.randomUUID();
  mine.add(id);
  let got = false;
  try { got = make(file, `${HOST} ${process.pid} ${id} ${began(process.pid)}`, id); } finally { if (!got) mine.delete(id); }
  // Where the file does not go, its owner is no longer one of this process, so the next one takes it away.
  if (got) return () => { mine.delete(id); fs.rmSync(file, { force: true }); };
  const held = reads(file);
  if (held && dead(held)) {
    // Two may see the same dead owner. Only one of them takes its lock away, and only while it is still that one's.
    const end = take(`${file}.${held.split(' ')[2]}`);
    if (end) try { if (reads(file) === held) { if (path.basename(file) === 'lock') sweep(path.dirname(file)); fs.rmSync(file, { force: true }); } } finally { end(); }
  }
  return null;
}
// What dead programs left. Who calls it has the lock, or takes that of a dead one: so nobody else writes, and each half text is of no one.
const OLD_MS = 60000;
function sweep(dir) {
  for (const f of fs.readdirSync(dir)) {
    const file = path.join(dir, f);
    // One that died in the moment before it had the lock left its name, or an empty file.
    const left = () => { const owner = reads(file); return owner ? dead(owner) : owner === '' && Date.now() - fs.statSync(file).mtimeMs > OLD_MS; };
    try { if (/\.new$/.test(f) || (/^lock\./.test(f) && left())) fs.rmSync(file, { force: true }); } catch (e) { /* another one took it away, or has it open */ }
  }
}

// ---------- the keeper ----------

function folder(dir, { wait = LOCK_MS, every = LOOK_MS } = {}) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const lock = path.join(dir, 'lock'), begun = path.join(dir, 'write.json');
  const at = (n) => path.join(dir, `${n}.md`);

  // Runs f while nobody else reads or writes here. f does not wait for anything, so two of one program never meet either.
  let swept = false;
  async function alone(f) {
    const until = Date.now() + wait;
    for (;;) {
      const end = take(lock);
      if (end) {
        try {
          if (!swept) { swept = true; sweep(dir); }
          const half = textOf(begun);
          if (half != null) finish(JSON.parse(half));
          return f();
        } finally { end(); }
      }
      if (Date.now() > until) throw new Error(`the folder of the issues is in use since ${Math.round(wait / 1000)} s (its lock names ${reads(lock) || 'it names nobody'}); expected it free within moments; remedy: see whether a flow program still runs, here or on that machine, and where none does, delete the file ${lock}`);
      await sleep(5 + Math.random() * 20);
    }
  }
  function finish(list) {
    for (const { n, was, text } of list) {
      const now = read(n);
      // Somebody changed the file by hand after the program died: their words stay beside it.
      if (now !== was && now !== text && now != null) put(path.join(dir, `${n}.by-hand-${Date.now()}.txt`), now);
      put(at(n), text);
    }
    fs.rmSync(begun, { force: true });
  }
  // A folder with the name of an issue has no text: the store names it as broken.
  const read = (n) => { try { return textOf(at(n)); } catch (e) { if (e.code === 'EISDIR') return ''; throw e; } };
  const numbers = () => fs.readdirSync(dir).map((f) => FILE.exec(f)).filter(Boolean).map((m) => Number(m[1]));
  // What a look sees without reading a text: the names, the times and the sizes.
  const sign = () => numbers().map((n) => { try { const s = fs.statSync(at(n)); return `${n} ${s.mtimeMs} ${s.size} ${s.ino}`; } catch (e) { return `${n}`; } }).sort().join('\n');

  return {
    all: () => alone(() => numbers().map((n) => [n, read(n)]).filter(([, t]) => t != null)),
    one: (n) => alone(() => read(n)),
    swap: (list) => alone(() => {
      if (list.some(({ n, was }) => read(n) !== was)) return false;
      if (list.length === 1) { put(at(list[0].n), list[0].text); return true; }
      put(begun, JSON.stringify(list));
      // From here on the write counts: what a disk refuses now, the next one that reads here ends.
      try { finish(list); } catch (e) { /* write.json stands */ }
      return true;
    }),
    // A look at the names, for no system tells of every change in a folder.
    async watch(tick) {
      let was = sign();
      const timer = setInterval(() => { let now; try { now = sign(); } catch (e) { return; } if (now !== was) { was = now; tick(); } }, every);
      return () => clearInterval(timer);
    },
  };
}

module.exports = { folder, put };
