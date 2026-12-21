// The project's settings files (node only, SPEC R9.c): se.yaml's `components.flow`, else flow.yaml, in a folder.
const fs = require('fs');
const path = require('path');
const settings = require('../settings.js');

function load(dir) {
  const files = {};
  for (const name of ['se.yaml', 'flow.yaml']) {
    const p = path.join(dir || process.cwd(), name);
    if (fs.existsSync(p)) files[name] = fs.readFileSync(p, 'utf8');
  }
  return settings.fromFiles(files);
}

module.exports = { load };
