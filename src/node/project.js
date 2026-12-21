// The project's settings files (node only, SPEC R9.c): se.yaml's `components.flow`, else flow.yaml, in a folder:
// the given one, else FLOW_PROJECT (the runner's workflow sets it to the project's checkout), else the current one.
const fs = require('fs');
const path = require('path');
const settings = require('../settings.js');

const rootOf = (dir, env = process.env) => path.resolve(dir || env.FLOW_PROJECT || process.cwd());

function load(dir) {
  const files = {};
  for (const name of ['se.yaml', 'flow.yaml']) {
    const p = path.join(rootOf(dir), name);
    if (fs.existsSync(p)) files[name] = fs.readFileSync(p, 'utf8');
  }
  return settings.fromFiles(files);
}

// The values as the runner reads them: the section's, then a repository variable FLOW_<NAME> where one is set
// (src/node/runner/settings.js). Answers { values, source, from }; a variable's source is "variable FLOW_<NAME>".
function effective(dir, env = process.env) {
  const s = load(dir);
  const runner = require('./runner/settings.js');
  const values = Object.assign({}, s.values, runner.load(env, s.values));
  const source = Object.assign({}, s.source);
  for (const id of Object.keys(values)) {
    const v = env[runner.envName(id)];
    if (id in source && v !== undefined && String(v).trim() !== '') source[id] = `variable ${runner.envName(id)}`;
  }
  return { values, source, from: s.from };
}

// The project's trace (the setting `trace`), read once: { facets } or null where none is named. A trace the setting
// names that is not there, or is no JSON, is refused with the remedy.
const traces = new Map();
function trace(dir) {
  const s = load(dir);
  const rel = s.values.trace;
  if (!rel) return null;
  const file = path.join(rootOf(dir), rel);
  if (!traces.has(file)) {
    let t;
    try { t = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
      throw new Error(`the trace ${rel} (the setting trace, ${s.source.trace}) cannot be read: ${e.message}; expected a JSON file with facets; remedy: write the file, or fix the setting`);
    }
    traces.set(file, t);
  }
  return traces.get(file);
}

module.exports = { load, effective, trace, rootOf };
