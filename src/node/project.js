// The project's settings files (node only, SPEC R9.c): se.yaml's `components.flow`, else flow.yaml. They are looked for in
// a folder (the given one, else FLOW_PROJECT, which the runner's workflow sets to the project's checkout, else the current
// one) and in the folders above it, up to the top of its Git tree. The nearest folder that has one is the project.
const fs = require('fs');
const path = require('path');
const settings = require('../settings.js');
const { FILE } = require('../manifest.js');
const yaml = require('../yaml.js');
const { recordsOf } = require('../template/records.js');

const NAMES = ['se.yaml', 'flow.yaml'];

// { from, top, root }: where the search began and ended, and the project's folder, or null.
function find(dir, env = process.env) {
  const from = path.resolve(dir || env.FLOW_PROJECT || process.cwd());
  const has = (d, ...names) => names.some((n) => fs.existsSync(path.join(d, n)));
  const up = [from];
  while (!has(up[0], '.git') && path.dirname(up[0]) !== up[0]) up.unshift(path.dirname(up[0]));
  // Outside a Git tree nothing says where the project ends: only the folder itself counts.
  const look = has(up[0], '.git') ? up.reverse() : [from];
  return { from, top: look[look.length - 1], root: look.find((d) => has(d, ...NAMES)) || null };
}

// The project of the file that runs, where the current folder is no project: a session that starts above several checkouts
// runs node <checkout>/.flow/flow.html from there. FLOW_PROJECT carries it, for that is what everything here asks first.
function ofFile(file = process.argv[1], env = process.env) {
  const at = path.resolve(file || '');
  if (env.FLOW_PROJECT || path.relative(path.resolve(path.dirname(at), '..'), at) !== path.normalize(FILE)) return;
  const { top, root } = find(undefined, env);
  if (!root && !fs.existsSync(path.join(top, '.git'))) env.FLOW_PROJECT = path.resolve(path.dirname(at), '..');
}

// A note for the caller, once, on standard error: an answer on standard output may be JSON. It goes past the console,
// which `serve` takes for the text of a refusal.
const said = new Set();
function say(text) {
  if (!said.has(text)) process.stderr.write(text + '\n');
  said.add(text);
}

const filesAt = (root) => Object.fromEntries((root ? NAMES : []).map((name) => [name, path.join(root, name)]).filter(([, p]) => fs.existsSync(p)).map(([name, p]) => [name, fs.readFileSync(p, 'utf8')]));
// The settings with no word about a project that has none: null there. Files that cannot be read are the matter of `load`, but for one that names another
// connection than GitHub, however it is written, for then nothing may ask GitHub.
const OTHER = /["']?connection["']?\s*:\s*(?!["']?github\b)/;
function settingsAt(root) {
  const files = filesAt(root);
  try { return settings.fromFiles(files); } catch (e) {
    const other = Object.values(files).some((t) => OTHER.test(t));
    throw other && !/remedy: /.test(e.message) ? Object.assign(new Error(`the settings in ${root} cannot be read: ${e.message}; expected lines like "connection: none"; remedy: write them so`), { other }) : Object.assign(e, { other });
  }
}
function quietly(dir, env) {
  const { root } = find(dir, env);
  try { return root && Object.assign(settingsAt(root), { root }); } catch (e) { if (e.other) throw e; return null; }
}

// The settings, as src/settings.js resolves them, and `root`, the folder that the setting `trace` starts from.
function load(dir) {
  // A worktree or a branch may be older than the settings of its project (here.js).
  const at = require('./local/here.js').here(dir);
  if (at) return at.settings;
  const { from, top, root } = find(dir);
  const s = settingsAt(root);
  if (!s.from) {
    const cause = root ? `the settings file in ${root} has no section for flow (se.yaml: components.flow)` : `no se.yaml or flow.yaml in ${from}${top === from ? '' : `, nor above it up to ${top}`}`;
    say(`flow: ${cause}: every setting is its default, and no card is checked against a trace; expected the project's settings; remedy: run it inside the project, name its folder in FLOW_PROJECT, or write flow.yaml`);
  }
  return Object.assign(s, { root: root || from });
}

// The values as the runner reads them: the section's, then a repository variable FLOW_<NAME> where one is set
// (src/node/runner/settings.js). Answers { values, source, from }; a variable's source is "variable FLOW_<NAME>".
function effective(dir, env = process.env) {
  const s = load(dir);
  // No workflow runs without GitHub, so no variable of one counts.
  if (s.values.connection === 'none') return { values: s.values, source: s.source, from: s.from, root: s.root };
  const runner = require('./runner/settings.js');
  const values = runner.load(env, s.values);
  const source = Object.assign({}, s.source);
  for (const id of Object.keys(values)) {
    const v = env[runner.envName(id)];
    if (id in source && id !== 'connection' && v !== undefined && String(v).trim() !== '') source[id] = `variable ${runner.envName(id)}`;
  }
  return { values, source, from: s.from, root: s.root };
}

// A file of the project that the setting `id` names, read again when it changed (a server lives long), or null where none is named. One
// that is not there, or that `parse` cannot read, is refused with the remedy.
const read = new Map();
function named(dir, id, parse, expected) {
  const s = load(dir);
  const rel = s.values[id];
  if (!rel) return null;
  const file = path.join(s.root, rel);
  let t;
  let mark;
  try {
    const is = fs.statSync(file);
    mark = `${is.mtimeMs} ${is.size} ${is.ino}`;
    if ((read.get(file) || {}).mark === mark) return read.get(file).t;
    t = parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`the ${id} ${rel} (the setting ${id}, ${s.source[id]}) cannot be read: ${e.message}; expected ${expected}; remedy: write the file, or fix the setting`);
  }
  read.set(file, { mark, t });
  return t;
}
// The project's trace: { facets }.
const trace = (dir) => named(dir, 'trace', JSON.parse, 'a JSON file with facets');
// The file of its streams: { streams }.
const streams = (dir) => named(dir, 'streams', yaml.parse, 'a YAML file with streams');

// The project's decision records (the setting `records`): { files, records } or null where none is named. A file that cannot be read is
// refused, as a trace is.
function records(dir) {
  const s = load(dir);
  const files = settings.filesOf(s.values.records);
  if (!files.length) return null;
  const read = (rel) => {
    try { return fs.readFileSync(path.join(s.root, rel), 'utf8'); } catch (e) {
      throw new Error(`the records ${rel} (the setting records, ${s.source.records}) cannot be read: ${e.message}; expected a Markdown file with a heading ### DEC-<id> for each record; remedy: write the file, or fix the setting`);
    }
  };
  return { files, records: files.flatMap((f) => recordsOf(read(f))) };
}

// Writes one setting into the project's section, as a line of its own, where the section does not name it yet: { file } or null.
// It writes nothing where the text with the line does not read as the same settings and this one more: then a person writes it.
function add(dir, id, value) {
  const { root } = find(dir);
  const texts = Object.fromEntries((root ? NAMES : []).filter((n) => fs.existsSync(path.join(root, n))).map((n) => [n, fs.readFileSync(path.join(root, n), 'utf8')]));
  const before = settings.fromFiles(texts);
  const file = before.from && before.from.startsWith('se.yaml') ? 'se.yaml' : 'flow.yaml';
  const text = texts[file] || '';
  const line = `${id}: ${JSON.stringify(value)}`;
  const at = /^( *)flow:[ \t]*(?:#.*)?\n((?:[ \t]*(?:#.*)?\n)*)( +)\S/m.exec(text);
  let next;
  if (file === 'flow.yaml') next = `${text}${text && !text.endsWith('\n') ? '\n' : ''}${line}\n`;
  else if (at) next = `${text.slice(0, at.index + at[0].length - at[3].length - 1)}${at[3]}${line}\n${text.slice(at.index + at[0].length - at[3].length - 1)}`;
  else return null;
  let after;
  try { after = settings.fromFiles({ ...texts, [file]: next }); } catch (e) { return null; }
  if (JSON.stringify(after.values) !== JSON.stringify({ ...before.values, [id]: value })) return null;
  fs.writeFileSync(path.join(root || path.resolve(dir), file), next);
  return { file };
}

module.exports = { ofFile, NAMES, quietly, add, find, load, effective, trace, streams, records };
