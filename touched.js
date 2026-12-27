// Which tests a change reaches (SPEC R10; SE's rule, its package CK3.1). A test runs only where the change is PROVEN to reach it; in
// doubt it does not run, and it says so. Proof is one of three:
//   - the test file changed;
//   - it loads the changed file: require('./x') with its name written out, over any number of files;
//   - it names the changed file, or a folder that holds it: path.join(__dirname, 'fixtures', 'x.md'). Where the last part is a
//     variable, as in path.join(src, f), it names each file of that folder whose own name stands in quotes in the same file.
// No proof is a run of flow.html. All of src/ is in that one file, and nothing in a test says which part of it the test uses. So a
// test that only runs flow.html is left out, with that reason (UNPROVEN), and first runs in a release.
//
// The page's tests are one file with hundreds of cases (BY_CASE). There a test is one case: the file is cut into its parts, the
// statements that start at the left edge, and a case reaches what the parts reach whose names it uses. A part that has no name belongs to
// every case. A name in a text or a comment counts too: this errs to one case too many.
//
// A case of the page's tests has one proof more, its ties (SPEC R10.d): Chromium saw it run a unit of the sources that changed (reached.js).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { changesOf, isPart, LOOK, LOOKS } = require('./reached.js');
const { openTies } = require('./ties.js');

const BY_CASE = ['test/page/run.cjs'];
const BUILT = 'flow.html';
const isSource = (f) => /^(src\/|(flow|package)\.json$|build\.js$)/.test(f); // what build.js makes flow.html from
const isTest = (f) => /^test\/.*\.test\.js$/.test(f) || BY_CASE.includes(f);

const UNTOUCHED = 'the change is not proven to reach them';
const UNPROVEN = `they run ${BUILT}, and the change is in it, but nothing proves that they use the changed part`;
const UNTIED = 'they have no ties yet: no green run of them on this machine wrote down what they run';
const UNRUN = `they run ${BUILT}, but their ties name nothing that changed`;
const UNASKED = 'the change reaches them, but nobody asked for them';

// ---------- the change ----------

function git(root, args) {
  const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
  return r.status === 0 ? r.stdout : null;
}

// The files that differ from the merge base with `base`, also what is not committed. A renamed file counts with both names. before(f): the
// text of a file at the merge base, or null.
function changeOf(root, base) {
  const refs = base ? [base] : ['origin/main', 'main'];
  const from = refs.map((r) => git(root, ['merge-base', r, 'HEAD'])).find(Boolean);
  if (!from) throw new Error(`tests: Git finds no common commit of HEAD and ${refs.join(' or ')}; expected one, to know what the change is; remedy: git fetch --unshallow origin main, or name another base in FLOW_TESTS_BASE`);
  const list = (args) => {
    const out = git(root, args);
    if (out == null) throw new Error(`tests: git ${args[0]} failed; expected the list of the changed files; remedy: run it by hand in ${root} and read what it says`);
    return out.split('\0').filter(Boolean);
  };
  const at = from.trim();
  return {
    files: [...new Set([...list(['diff', '--name-only', '--no-renames', '-z', at]), ...list(['ls-files', '--others', '--exclude-standard', '-z'])])].sort(),
    before: (f) => git(root, ['show', `${at}:${f}`]),
  };
}

// The release that this checkout is, or null: the branch `release`, or the tag of a release with no branch checked out.
function releaseOf(root) {
  const branch = (git(root, ['symbolic-ref', '--short', '-q', 'HEAD']) || '').trim();
  if (branch) return branch === 'release' ? branch : null;
  return (git(root, ['tag', '--points-at', 'HEAD']) || '').split('\n').find((t) => /^v\d+\.\d+\.\d+$/.test(t)) || null;
}

// ---------- what a text of code loads and names ----------

// The arguments of the call whose bracket opens at `i`, one by one, as texts.
function* argsAt(code, i) {
  let depth = 0, from = i + 1, quote = '';
  for (let k = i; k < code.length; k++) {
    const c = code[k];
    if (c === '\\') k++;
    else if (quote) { if (c === quote) quote = ''; }
    else if ('\'"`'.includes(c)) quote = c;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c) ? --depth === 0 : c === ',' && depth === 1) {
      const arg = code.slice(from, k).trim();
      if (arg) yield arg;
      if (c !== ',') return;
      from = k + 1;
    }
  }
}

// The names that a text gives a meaning: name -> { times, value }. Two meanings under one name leave open which one a line means. A
// parameter counts too.
function namesIn(code) {
  const all = new Map();
  const add = (name, value) => { const n = all.get(name) || { times: 0 }; all.set(name, { times: n.times + 1, value }); };
  const words = (t) => { for (const m of t.matchAll(/[A-Za-z_$][\w$]*/g)) add(m[0]); };
  for (const m of code.matchAll(/\b(?:const|let|var)\s+([\w$]+)\s*=\s*/g)) add(m[1], code.slice(m.index + m[0].length));
  for (const m of code.matchAll(/\b(?:const|let|var)\s*([{[][^=]*[}\]])\s*=/g)) words(m[1]);
  for (const m of code.matchAll(/\(([^()]*)\)\s*=>|\bfunction\b[^(]*\(([^)]*)\)|([\w$]+)\s*=>/g)) words(m[1] || m[2] || m[3] || '');
  return all;
}

const quoted = (s) => (/^'([^'\\]*)'$|^"([^"\\]*)"$/.exec(s) || []).slice(1).find((x) => x != null);

// The files that `code` loads and names, from the root; `whole`: the text of its whole file, where its constants stand.
function refsOf(code, file, whole = code, known = namesIn(whole)) {
  const dir = path.posix.dirname(file);
  const loads = [...code.matchAll(/\brequire\(\s*(?:'(\.[^']*)'|"(\.[^"]*)")\s*\)/g)].map((m) => path.posix.join(dir, m[1] || m[2]));
  // The path that an expression begins with, or null where the text does not say it. open: its end is a variable.
  const valueOf = (x, depth = 0) => {
    if (/^__dirname\b/.test(x)) return { at: dir };
    if (/^path\.(?:join|resolve)\(/.test(x)) {
      const [first = '', ...rest] = argsAt(x, x.indexOf('('));
      const base = valueOf(first, depth);
      if (!base || base.open) return null;
      const parts = rest.map(quoted), n = parts.indexOf(undefined);
      return { at: path.posix.join(base.at, ...(n < 0 ? parts : parts.slice(0, n))), open: n >= 0 };
    }
    const name = known.get((/^[\w$]+$/.exec(x) || [])[0]);
    return name && name.times === 1 && name.value && depth < 9 ? valueOf(name.value, depth + 1) : null;
  };
  const names = [];
  for (const m of code.matchAll(/\bpath\.(?:join|resolve)\(/g)) {
    const v = valueOf(code.slice(m.index));
    if (v && !v.open) names.push(v.at);
    else if (v) for (const q of whole.matchAll(/'([\w.][\w./-]*)'|"([\w.][\w./-]*)"/g)) names.push(path.posix.join(v.at, q[1] || q[2]));
  }
  return { loads, names: names.filter((n) => n !== '.' && !n.startsWith('..')) };
}

// ---------- from a test to the changed files ----------

function graph(root, changed) {
  const gone = new Set(changed);
  const text = (f) => { try { return fs.readFileSync(path.join(root, f), 'utf8'); } catch { return null; } };
  const isFile = (f) => { try { return fs.statSync(path.join(root, f)).isFile(); } catch { return false; } };
  const memo = new Map();
  const refs = (f) => {
    if (!memo.has(f)) { const t = /\.c?js$/.test(f) ? text(f) : null; memo.set(f, t == null ? { loads: [], names: [] } : refsOf(t, f)); }
    return memo.get(f);
  };
  // As node finds it. A file that the change deleted is still found, where nothing else has its name.
  const find = (f) => { const all = [f, `${f}.js`, `${f}.json`, `${f}/index.js`]; return all.find(isFile) || all.find((x) => gone.has(x)); };
  // Each file that `first` ({ loads, names }) reaches. Only a loaded file leads on: a named one is read as a text.
  return (first) => {
    const seen = new Set(), named = new Set(), todo = [first];
    while (todo.length) {
      const r = todo.pop();
      for (const n of r.names) named.add(n);
      for (const l of r.loads) { const f = find(l); if (f && !seen.has(f)) { seen.add(f); todo.push(refs(f)); } }
    }
    return { hits: changed.filter((c) => seen.has(c) || named.has(c) || [...named].some((n) => c.startsWith(`${n}/`))), built: named.has(BUILT) || seen.has(BUILT) };
  };
}

// The parts of a file: { text, names, title }. title: the pattern of the name of its case, with `.*` for what is no plain text.
function partsOf(code) {
  const parts = [];
  for (const line of code.split('\n')) {
    if (parts.length && (line === '' || /^[\s})\]]/.test(line))) parts[parts.length - 1].text += `\n${line}`;
    else if (!/^\/\//.test(line)) parts.push({ text: line });
  }
  for (const p of parts) {
    const call = /(?:^|[\s{;])test\(/.exec(p.text);
    const isCase = call && /^(test\(|for\b)/.test(p.text);
    if (isCase) {
      const [name = ''] = argsAt(p.text, call.index + call[0].length - 1);
      const plain = (s) => s.replace(/\\(.)/g, '$1').replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
      p.title = (name.match(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|[^'"`]+/g) || [])
        .map((s) => (/^['"]/.test(s) ? plain(s.slice(1, -1)) : s[0] === '`' ? s.slice(1, -1).split(/\$\{[^}]*\}/).map(plain).join('.*') : /^[\s+]*$/.test(s) ? '' : '.*')).join('');
    }
    const head = /^(?:async\s+)?(?:const|let|var|function\*?|class)\s+([^=(]*)/.exec(p.text.replace(/^const (\{[^}]*\}) =/, (m, x) => `const ${x.replace(/=/g, '')} =`));
    p.names = isCase || !head ? [] : [...head[1].matchAll(/[\w$]+/g)].map((m) => m[0]);
    // `const A = 1, B = 2;`: each further name of the line too.
    if (p.names.length) for (const m of p.text.matchAll(/,\s*([\w$]+)\s*=(?![=>])/g)) p.names.push(m[1]);
    p.uses = new Set((p.text.match(/(?<![.\w$])[A-Za-z_$][\w$]*/g) || []));
  }
  return parts;
}

// Each case of `file`: { name, hit, built }.
function casesOf(root, file, changed, before, reach) {
  const code = fs.readFileSync(path.join(root, file), 'utf8');
  const parts = partsOf(code);
  const old = changed.includes(file) ? new Set(partsOf(before(file) || '').map((p) => p.text.trim())) : null;
  const by = new Map();
  for (const p of parts) for (const n of p.names) by.set(n, [...(by.get(n) || []), p]);
  const known = namesIn(code);
  const always = parts.filter((p) => !p.title && !p.names.length);
  const ofPart = new Map();
  const at = (p) => { if (!ofPart.has(p)) ofPart.set(p, { ...reach(refsOf(p.text, file, code, known)), own: !!old && !old.has(p.text.trim()) }); return ofPart.get(p); };
  return parts.filter((p) => p.title).map((c) => {
    const all = new Set([c, ...always]);
    for (const p of all) for (const u of p.uses) for (const x of by.get(u) || []) all.add(x);
    const got = [...all].map(at);
    return { name: c.title, hit: got.some((g) => g.own || g.hits.length), hits: [...new Set(got.flatMap((g) => g.hits))], built: got.some((g) => g.built) };
  });
}

const titled = (title) => new RegExp(`(?:^|: )(?:${title})$`); // the page's tests put `R5.d: ` before a name

// What the change does to the page, by the ties of its cases: { changes (reached.js), tied(title), hits(title): the changed files that reach it,
// alone: the changed units of the page that no case with ties runs }. A title is a pattern, for a loop gives one title to many cases.
function tiesFor(root, changed, before) {
  const text = (f) => { try { return fs.readFileSync(path.join(root, f), 'utf8'); } catch { return null; } };
  const parts = changed.filter(isPart), kept = openTies(root), cases = kept && parts.length ? kept.read() : [];
  const changes = cases.length ? changesOf({ files: parts, before, now: text, sources: filesUnder(root, 'src'), cases }) : [];
  const names = (title) => { const is = titled(title); return cases.map((c) => c.name).filter((n) => is.test(n)); };
  const onPage = new Set(cases.flatMap((c) => Object.keys(c.files)));
  return {
    changes,
    size: cases.length,
    tied: (title) => names(title).length > 0,
    hits: (title) => { const mine = names(title); return changes.filter((c) => mine.some((n) => c.cases.has(n))).flatMap((c) => (c.file === LOOK ? LOOKS : [c.file])).filter((f) => changed.includes(f)); },
    alone: changes.filter((c) => !c.cases.size && (onPage.has(c.file) || c.file.startsWith('src/page/'))),
  };
}

// The cases with no ties whose name holds the text: [{ file, cases }].
function untied(root, text) {
  const kept = openTies(root), names = kept ? kept.read().map((c) => c.name) : [];
  return BY_CASE.map((file) => ({ file, cases: casesOf(root, file, [], () => null, graph(root, [])).map((c) => c.name).filter((t) => t.replace(/\\(.)/g, '$1').includes(text) && !names.some((n) => titled(t).test(n))) })).filter((t) => t.cases.length);
}

function filesUnder(root, dir) {
  if (!fs.existsSync(path.join(root, dir))) return [];
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(root, `${dir}/${e.name}`) : [`${dir}/${e.name}`]));
}

// The tests that run: what the caller asks for AND the change reaches. ask: files or folders, or none for all.
// Gives { run: [{ file, cases }], left: [{ reason, tests: [{ file, cases }] }], loose }. cases: the names of the cases, or null for a whole
// file. loose: the changed files that no test is proven to reach. ties: what tiesFor gives, where the page's tests are asked for.
function select(root, { files: changed, before = () => null }, ask = []) {
  const tests = filesUnder(root, 'test').filter(isTest).sort();
  const names = ask.map((a) => path.relative(root, path.resolve(root, a)).split(path.sep).join('/'));
  const wants = (f) => !names.length || names.some((n) => f === n || f.startsWith(`${n}/`));
  names.forEach((n, i) => { if (!tests.some((t) => t === n || t.startsWith(`${n}/`))) throw new Error(`tests: ${ask[i]} is no test; expected a test file or a folder of them, like ${tests[0] || 'test/x.test.js'}; remedy: name one, or none for all that the change reaches`); });
  const reach = graph(root, changed);
  const run = [], left = new Map([UNTOUCHED, UNRUN, UNPROVEN, UNTIED, UNASKED].map((r) => [r, []])), met = new Set();
  let ties = null;
  const why = (built) => (built && changed.some(isSource) ? UNPROVEN : UNTOUCHED);
  for (const file of tests) {
    if (BY_CASE.includes(file)) {
      const cases = casesOf(root, file, changed, before, reach);
      const by = tiesFor(root, changed, before);
      if (wants(file)) ties = by;
      const inPage = changed.some(isPart), whole = changed.some((f) => isSource(f) && !isPart(f));
      for (const c of cases) {
        const more = by.hits(c.name);
        c.hits.push(...more);
        c.hit = c.hit || more.length > 0;
        c.why = !c.built || !changed.some(isSource) ? UNTOUCHED : inPage && !by.tied(c.name) ? UNTIED : whole ? UNPROVEN : UNRUN;
      }
      const hit = cases.filter((c) => c.hit);
      for (const c of hit) for (const h of [file, ...c.hits]) met.add(h);
      if (hit.length) { if (wants(file)) run.push({ file, cases: hit.map((c) => c.name), of: cases.length }); else left.get(UNASKED).push({ file, cases: hit.map((c) => c.name), of: cases.length }); }
      for (const r of [UNTOUCHED, UNRUN, UNPROVEN, UNTIED]) {
        const out = cases.filter((c) => !c.hit && c.why === r);
        if (out.length) left.get(r).push({ file, cases: out.map((c) => c.name), of: cases.length });
      }
      continue;
    }
    const got = reach({ loads: [file], names: [] });
    for (const h of got.hits) met.add(h);
    if (!got.hits.length) left.get(why(got.built)).push({ file, cases: null });
    else if (wants(file)) run.push({ file, cases: null });
    else left.get(UNASKED).push({ file, cases: null });
  }
  return { run, left: [...left].filter(([, t]) => t.length).map(([reason, t]) => ({ reason, tests: t })), loose: changed.filter((c) => !met.has(c)), ties };
}

module.exports = { changeOf, releaseOf, select, untied, partsOf, refsOf, UNTOUCHED, UNRUN, UNPROVEN, UNTIED, UNASKED };
