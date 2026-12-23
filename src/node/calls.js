// What this machine asked GitHub (SPEC R3.g; node only): src/calls.js for each door here, in the file `calls` of the folder of the saved
// copy (cache.js). A process adds one line for each second in which it asked: { door, minutes, rates }. Many write at once, and
// a short line that is added is never torn. Without the folder nothing is kept, and no function here throws.
//   count(call, get, env)  one call of this process; get(header) of its answer, where there is one
//   lastHour(env)          { doors: { <door>: { asked, conditional, unchanged } }, rates: { core: { used, left, reset }, graphql } }
const fs = require('fs');
const path = require('path');
const { folder } = require('./cache.js');
const { add, sum, plus, rateOf } = require('../calls.js');

const MOST = 200000; // bytes: then the lines of the last hour are written anew
const fileOf = (env) => { const dir = folder(env); return dir && path.join(dir, 'calls'); };
// The door of this process; `mcp` names itself.
const self = { door: process.env.GITHUB_ACTIONS === 'true' ? 'job' : 'commands' };
const open = new Map(); // file -> what is not written yet

function flush() {
  for (const [file, x] of open) {
    open.delete(file);
    try {
      if (fs.existsSync(file) && fs.statSync(file).size > MOST) {
        const kept = read(file).filter((l) => sum(l.minutes).asked);
        fs.writeFileSync(`${file}.${process.pid}.tmp`, kept.map((l) => JSON.stringify(l) + '\n').join(''), { mode: 0o600 });
        fs.renameSync(`${file}.${process.pid}.tmp`, file);
      }
      fs.appendFileSync(file, JSON.stringify({ door: self.door, ...x }) + '\n', { mode: 0o600 });
    } catch (e) { /* no count */ }
  }
}

let ends = false;
function count(call, get, env) {
  const file = fileOf(env);
  if (!file) return;
  if (!ends) { ends = true; process.on('exit', flush); }
  if (!open.size) setTimeout(flush, 1000).unref();
  // The folder is made here: one that goes before the end of the process stays gone.
  try { fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 }); } catch (e) { /* no count */ }
  const x = open.get(file) || { minutes: [], rates: {} };
  x.minutes = add(x.minutes, call);
  const rate = get && rateOf(get);
  if (rate) x.rates[rate.of] = rate;
  open.set(file, x);
}

function read(file) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { /* none yet */ }
  return text.split('\n').flatMap((l) => { try { const x = JSON.parse(l); return x && Array.isArray(x.minutes) ? [x] : []; } catch (e) { return []; } });
}

function lastHour(env) {
  flush();
  const out = { doors: {}, rates: {} };
  for (const { door, minutes, rates = {} } of fileOf(env) ? read(fileOf(env)) : []) {
    const t = sum(minutes);
    if (t.asked) out.doors[door] = plus(out.doors[door] || {}, t);
    for (const [of, r] of Object.entries(rates)) if (r.reset > Date.now()) out.rates[of] = r;
  }
  return out;
}

module.exports = { count, lastHour, self };
