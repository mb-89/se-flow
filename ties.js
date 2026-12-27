// The ties of the page's tests (SPEC R10.d): which units (outline.js) of the sources each case ran, as Chromium said it at the last green run of
// the case. This is the one place that knows where they are kept: a folder outside Git, that of the clone, so they are in no commit. PROVISIONAL
// (#57, OP1): the person decides how a fresh machine gets them. Until then a fresh clone has none, and touched.js says so for each case.
//
//   openTies(root) -> { dir, read(), keep(name, files) }, or null where there is no Git and FLOW_TESTS_TIES names no folder
//     read()             -> [{ name, files: { file: { text, units, ran } } }]: a file is named by its path from the root
//     keep(name, files)  puts the ties of one case in the place of its old ones
//   text: the hash of the source that ran. units: its outline, so that a later version can be compared with it. ran: the places of units.
// Each case has a file of its own, and each outline too, written in one step: two runs at once do not hurt each other.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { sha } = require('./outline.js');

const FORM = 1; // a new form of the files, or of the outlines, has a new number: old ties are then not read
const SLIM = ['name', 'kind', 'up', 'hash', 'deep'];

function folderOf(root) {
  if (process.env.FLOW_TESTS_TIES) return path.resolve(process.env.FLOW_TESTS_TIES);
  const r = spawnSync('git', ['-C', root, 'rev-parse', '--git-common-dir'], { encoding: 'utf8' });
  return r.status === 0 ? path.join(path.resolve(root, r.stdout.trim()), 'flow-ties') : null;
}

function openTies(root) {
  const base = folderOf(root);
  if (!base) return null;
  const dir = path.join(base, String(FORM)), cases = path.join(dir, 'cases'), texts = path.join(dir, 'outlines');
  const put = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); const next = `${file}.${process.pid}`; fs.writeFileSync(next, JSON.stringify(value)); fs.renameSync(next, file); };
  const load = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
  const outline = (file, text) => path.join(texts, `${sha(file)}-${text}.json`);
  return {
    dir,
    read() {
      const known = new Map();
      const unitsOf = (file, text) => {
        const at = outline(file, text);
        if (!known.has(at)) { const l = load(at); known.set(at, l && l.map((u) => Object.fromEntries(SLIM.map((k, i) => [k, u[i]])))); }
        return known.get(at);
      };
      const all = fs.existsSync(cases) ? fs.readdirSync(cases).filter((f) => f.endsWith('.json')).sort().map((f) => load(path.join(cases, f))).filter(Boolean) : [];
      // A case whose outline is lost has no ties: half of them would say that it does not run the rest.
      return all.map(({ name, files }) => ({ name, files: Object.fromEntries(Object.entries(files).map(([f, [text, ran]]) => [f, { text, units: unitsOf(f, text), ran }])) })).filter((c) => Object.values(c.files).every((f) => f.units));
    },
    keep(name, files) {
      for (const [f, { text, units }] of Object.entries(files)) if (!fs.existsSync(outline(f, text))) put(outline(f, text), units.map((u) => SLIM.map((k) => u[k])));
      put(path.join(cases, `${sha(name)}.json`), { name, files: Object.fromEntries(Object.entries(files).map(([f, { text, ran }]) => [f, [text, [...ran].sort((a, b) => a - b)]])) });
    },
  };
}

module.exports = { openTies };
