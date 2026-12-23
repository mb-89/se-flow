// `npm test`: every test, with a temp folder of its own for the whole run. A test or a command that leaves a folder there fails
// the run, and the folder goes in any case. What a killed run left goes at the next run.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const NAME = 'flow-tests-';
// What is left in the run's folder. The caches of node, npm and the browser are not ours.
const leftIn = (dir) => fs.readdirSync(dir).filter((f) => /^(flow|se|pages)-/.test(f)).sort();

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; }
}
function sweep(base) {
  for (const f of fs.readdirSync(base)) {
    const pid = Number((/^flow-tests-(\d+)-/.exec(f) || [])[1]);
    if (pid && !alive(pid)) fs.rmSync(path.join(base, f), { recursive: true, force: true });
  }
}

// Runs node's test runner with `args`, and gives the exit code.
async function run(args, { base = os.tmpdir(), stdio = 'inherit', env = process.env } = {}) {
  sweep(base);
  const dir = fs.mkdtempSync(path.join(base, `${NAME}${process.pid}-`));
  try {
    const child = spawn(process.execPath, ['--test', ...args], { stdio, env: { ...env, TMPDIR: dir } });
    const stop = (s) => child.kill(s);
    for (const s of ['SIGINT', 'SIGTERM']) process.on(s, stop);
    const code = await new Promise((ok, no) => { child.on('error', no); child.on('close', (c) => ok(c == null ? 1 : c)); });
    for (const s of ['SIGINT', 'SIGTERM']) process.off(s, stop);
    const left = leftIn(dir);
    if (left.length) console.error(`The tests left ${left.length} folder(s) behind: ${left.slice(0, 5).join(', ')}; expected none; remedy: take each from test/tmp.js, and let a command remove what it makes`);
    return code || (left.length ? 1 : 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

module.exports = { run };
if (require.main === module) {
  require('./test/built.js'); // stops the run when flow.html is not built
  run(process.argv.slice(2)).then((c) => { process.exitCode = c; });
}
