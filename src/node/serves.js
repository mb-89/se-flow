// Whether what a card serves exists in the project (SPEC R5.aa; node only): the trace where the project has one (the setting trace), else a file of
// requirements (the setting requirements, else SPEC.md or requirements.md at the project's root).
const fs = require('fs');
const path = require('path');
const project = require('./project.js');

const USUAL = ['SPEC.md', 'requirements.md', 'REQUIREMENTS.md'];

// (list) -> '' or why. An id like R4.a is there where the text names it, or names R4 and has the letter in its list below.
function unserved(dir) {
  const { root, values } = project.load(dir);
  const trace = project.trace(dir);
  if (trace && trace.facets) return (list) => { const not = list.filter((x) => !Object.prototype.hasOwnProperty.call(trace.facets, x)); return not.length ? `it serves ${not.join(', ')}, and the trace has no such requirement; remedy: name one that it has, or let the person add it` : ''; };
  const files = values.requirements ? [values.requirements] : USUAL;
  const file = files.find((f) => fs.existsSync(path.join(root, f)));
  if (!file) return () => 'nothing says which requirements the project has; remedy: name their file in the setting requirements, or the trace in the setting trace';
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  const word = (x) => new RegExp(`(^|[^\\w.])${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w])`, 'm');
  const has = (x) => {
    if (word(x).test(text)) return true;
    const m = /^(.+)\.([a-z])$/.exec(x);
    const at = m ? word(m[1]).exec(text) : null;
    if (!at) return false;
    const rest = text.slice(at.index + at[0].length);
    const next = rest.search(/^(#{1,3} |\*\*[A-Z]+\d)/m);
    return new RegExp(`^\\s*-? *${m[2]}\\. `, 'm').test(next < 0 ? rest : rest.slice(0, next));
  };
  return (list) => { const not = list.filter((x) => !has(x)); return not.length ? `it serves ${not.join(', ')}, and ${file} has no such requirement; remedy: name one that it has, or let the person add it` : ''; };
}

// Whether a folder of the project holds code.
function hasCode(dir) {
  const { root } = project.load(dir);
  const { CODE } = require('../merge.js');
  const look = (at, depth) => { try { return fs.readdirSync(at, { withFileTypes: true }).some((e) => (e.isDirectory() ? depth > 0 && look(path.join(at, e.name), depth - 1) : CODE.test(e.name))); } catch (e) { return false; } };
  return (folder) => look(path.join(root, folder), 6);
}

module.exports = { unserved, hasCode };
