// The built flow.html, for every test that runs or reads it. `npm test` builds it first; a test file started alone does not.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const FILE = path.join(__dirname, '..', 'flow.html');
if (!fs.existsSync(FILE)) throw new Error('flow.html is not there; expected the built file, which node --test does not build; remedy: node build.js');

module.exports = FILE;
