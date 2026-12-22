// A folder for one test, in one place: it goes when the test's process ends, also after a failure or a stop.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const made = new Set();
const drop = (dir) => { fs.rmSync(dir, { recursive: true, force: true }); made.delete(dir); };
process.on('exit', () => { for (const dir of made) drop(dir); });
// The test runner stops a file that takes too long with this signal, which alone ends no process with `exit`.
process.once('SIGTERM', () => process.exit(143));

function tmp() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-test-')));
  made.add(dir);
  return dir;
}

module.exports = { tmp, drop };
