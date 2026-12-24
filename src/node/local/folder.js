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

const HOST = os.hostname().replace(/\s/g, '-');
const sleep = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const textOf = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };

// Windows refuses a new name for a moment while another program has the file open.
function put(file, text) {
  const next = `${file}.${process.pid}.new`;
  const fd = fs.openSync(next, 'w', 0o600);
  try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  for (let n = 1; ; n += 1) {
    try { return fs.renameSync(next, file); } catch (e) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code) || n === 50) { fs.rmSync(next, { force: true }); throw e; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}

// ---------- the lock ----------

const mine = new Set();
// Whether the owner that a lock names has died. Of another machine nobody can say it.
function dead(owner) {
  const [host, pid, id] = String(owner).split(' ');
  if (host !== HOST || !id) return false;
  // This process, and none of its locks: one that had the same number before.
  if (Number(pid) === process.pid) return !mine.has(id);
  try { process.kill(Number(pid), 0); return false; } catch (e) { return e.code === 'ESRCH'; }
}

// Takes the lock, and gives the function that ends it; null while somebody has it.
function take(file) {
  const id = crypto.randomUUID();
  const owner = `${HOST} ${process.pid} ${id}`;
  mine.add(id);
  try {
    fs.writeFileSync(file, owner, { flag: 'wx', mode: 0o600 });
    return () => { fs.rmSync(file, { force: true }); mine.delete(id); };
  } catch (e) {
    mine.delete(id);
    // Windows says EPERM of a file that is just going away.
    if (!['EEXIST', 'EPERM', 'EBUSY'].includes(e.code)) throw e;
  }
  const held = textOf(file);
  if (held && dead(held)) {
    // Two may see the same dead owner. Only one of them takes its lock away, and only while it is still that one's.
    const end = take(`${file}.${held.split(' ')[2]}`);
    if (end) try { if (textOf(file) === held) fs.rmSync(file, { force: true }); } finally { end(); }
  }
  return null;
}

// ---------- the keeper ----------

function folder(dir, { wait = LOCK_MS, every = LOOK_MS } = {}) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const lock = path.join(dir, 'lock'), begun = path.join(dir, 'write.json');
  const at = (n) => path.join(dir, `${n}.md`);

  // Runs f while nobody else reads or writes here. f does not wait for anything, so two of one program never meet either.
  async function alone(f) {
    const until = Date.now() + wait;
    for (;;) {
      const end = take(lock);
      if (end) {
        try {
          const half = textOf(begun);
          if (half != null) finish(JSON.parse(half));
          return f();
        } finally { end(); }
      }
      if (Date.now() > until) throw new Error(`the folder of the issues is in use since ${Math.round(wait / 1000)} s (${textOf(lock) || 'nobody is named'}); expected it free within moments; remedy: end that program, and where none runs, delete the file ${lock}`);
      await sleep(5 + Math.random() * 20);
    }
  }
  function finish(list) {
    for (const { n, text } of list) put(at(n), text);
    fs.rmSync(begun, { force: true });
  }
  const numbers = () => fs.readdirSync(dir).map((f) => FILE.exec(f)).filter(Boolean).map((m) => Number(m[1]));
  // What a look sees without reading a text: the names, the times and the sizes.
  const sign = () => numbers().map((n) => { try { const s = fs.statSync(at(n)); return `${n} ${s.mtimeMs} ${s.size} ${s.ino}`; } catch (e) { return `${n}`; } }).sort().join('\n');

  return {
    all: () => alone(() => numbers().map((n) => [n, textOf(at(n))]).filter(([, t]) => t != null)),
    one: (n) => alone(() => textOf(at(n))),
    swap: (list) => alone(() => {
      if (list.some(({ n, was }) => textOf(at(n)) !== was)) return false;
      if (list.length > 1) put(begun, JSON.stringify(list.map(({ n, text }) => ({ n, text }))));
      finish(list);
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
