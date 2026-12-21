// The settings (SPEC R9.c, R8.a): the defaults of flow.json, overridden by the project's own section. The section
// is `components.flow` of `se.yaml`, else the whole of `flow.yaml`, else none (src/node/project.js reads them).
// Shared: runs in node and in the browser.
const def = require('./definition.js');
const yaml = require('./yaml.js');

// The default weights: the `order` setting is "the weights in section 4", the terms of flow.json's order.
function defaultWeights() {
  const out = {};
  for (const queue of Object.keys(def.pull)) {
    out[queue] = {};
    for (const t of def.order[def.pull[queue].order].terms) out[queue][t.id] = t.weight;
  }
  return out;
}

function defaults() {
  const out = {};
  for (const s of def.settings) out[s.id] = s.id === 'order' ? defaultWeights() : s.value;
  return out;
}

// A duration like "1 h", "30 min" or a number of hours, in minutes.
function minutes(value) {
  if (typeof value === 'number') return value * 60;
  const m = /^\s*(\d+(?:\.\d+)?)\s*(h|hours?|min|minutes?|m|d|days?)\s*$/.exec(String(value));
  if (!m) throw new Error(`the duration "${value}" is not understood; expected a number and h, min or d; remedy: write it like "1 h"`);
  const n = Number(m[1]);
  return m[2].startsWith('h') ? n * 60 : m[2].startsWith('d') ? n * 1440 : n;
}

function check(id, value, dflt) {
  if (id === 'order') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error(`the setting order is ${JSON.stringify(value)}; expected a map of queues to term weights; remedy: write order: { work: { behind: 3 } }`);
    }
    const out = JSON.parse(JSON.stringify(dflt));
    for (const [queue, terms] of Object.entries(value)) {
      if (!out[queue]) throw new Error(`the setting order names the queue "${queue}"; expected one of ${Object.keys(out).join(', ')}; remedy: name a queue of flow.json's pull`);
      for (const [term, w] of Object.entries(terms || {})) {
        if (!(term in out[queue])) throw new Error(`the setting order.${queue} names the term "${term}"; expected one of ${Object.keys(out[queue]).join(', ')}; remedy: a new term is a change to the tool, not a setting`);
        if (typeof w !== 'number' || w < 0) throw new Error(`the weight order.${queue}.${term} is ${JSON.stringify(w)}; expected a number of 0 or more; remedy: write a number`);
        out[queue][term] = w;
      }
    }
    return out;
  }
  if (typeof dflt === 'number' && (typeof value !== 'number' || value < 0)) {
    throw new Error(`the setting ${id} is ${JSON.stringify(value)}; expected a number like the default ${dflt}; remedy: write a number`);
  }
  if (id === 'lease' || id === 'fallback_start') {
    if (id === 'lease') minutes(value);
    return value;
  }
  if (typeof dflt === 'string' && typeof value !== 'string') {
    throw new Error(`the setting ${id} is ${JSON.stringify(value)}; expected text like the default "${dflt}"; remedy: write text`);
  }
  return value;
}

// The settings, from the project's section (a map, or null for none). `from` names where the section is.
// Answers { values, source: { id: 'default' | from } }.
function resolve(section, from) {
  const dflt = defaults();
  const values = Object.assign({}, dflt);
  const source = {};
  for (const id of Object.keys(dflt)) source[id] = 'default';
  if (section == null) return { values, source, from: null };
  if (typeof section !== 'object' || Array.isArray(section)) {
    throw new Error(`the settings in ${from} are no map; expected key: value lines; remedy: write the settings as a map`);
  }
  for (const [id, v] of Object.entries(section)) {
    if (!(id in dflt)) {
      throw new Error(`${from} names the setting "${id}"; expected one of ${Object.keys(dflt).join(', ')}; remedy: remove it or fix its name (node flow.html settings)`);
    }
    values[id] = check(id, v, dflt[id]);
    source[id] = from;
  }
  return { values, source, from };
}

// The project's section from the texts of its files: se.yaml's `components.flow`, else flow.yaml, else none.
function fromFiles(files) {
  if (files['se.yaml'] != null) {
    const doc = yaml.parse(files['se.yaml']);
    const sec = doc && doc.components && doc.components.flow;
    if (sec != null) {
      // SE pins the release in the same section (PLAN.md, B2): source, version and sha256 are no settings.
      const own = Object.assign({}, sec);
      for (const k of ['source', 'version', 'sha256']) delete own[k];
      const inner = own.settings && typeof own.settings === 'object' ? own.settings : own;
      return resolve(inner, 'se.yaml components.flow');
    }
  }
  if (files['flow.yaml'] != null) return resolve(yaml.parse(files['flow.yaml']), 'flow.yaml');
  return resolve(null, null);
}

module.exports = { defaults, resolve, fromFiles, minutes };
