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
// every case. Only what stands at the top of the file is a name of it, and names.js says where such a name is used.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { read, bound, exprEnd } = require('./names.js');

const BY_CASE = ['test/page/run.cjs'];
const BUILT = 'flow.html';
const isSource = (f) => /^(src\/|(flow|package)\.json$|build\.js$)/.test(f); // what build.js makes flow.html from
const isTest = (f) => /^test\/.*\.test\.js$/.test(f) || BY_CASE.includes(f);

const UNTOUCHED = 'the change is not proven to reach them';
const UNPROVEN = `they run ${BUILT}, and the change is in it, but nothing proves that they use the changed part`;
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

const readFile = (code, file) => { try { return read(code); } catch (e) { throw new Error(`tests: ${file} cannot be read as JavaScript: ${e.message}; expected a file that node can load; remedy: node --check ${file}`); } };
// Those of `all`, which stand in the order of the text, that begin from `at` on and before `end`.
function within(all, at, end) {
  const first = (n) => { let lo = 0, hi = all.length; while (lo < hi) { const m = (lo + hi) >> 1; if (all[m].at < n) lo = m + 1; else hi = m; } return lo; };
  return all.slice(first(at), first(end));
}
const sign = (x, v) => !!x && x.t === 'p' && x.v === v;
// The arguments of a call, from the items in its brackets: [{ list, from, to }].
function argsOf({ kids: list }) {
  const out = [];
  for (let from = 0; from < list.length;) { const to = exprEnd(list, from); if (to > from) out.push({ list, from, to }); from = to + 1; }
  return out;
}
const quoted = (s) => (/^'([^'\\]*)'$|^"([^"\\]*)"$/.exec(s) || []).slice(1).find((x) => x != null);
const one = ({ list, from, to }) => (to - from === 1 ? list[from] : {});
const textOf = (arg) => { const x = one(arg); return x.t === 'text' ? quoted(x.v) : undefined; };

// The files that a read text of code loads and names, from the root. uses: of these uses of names only.
function refsOf(code, file, { uses, useAt, texts } = readFile(code, file), some = uses) {
  const dir = path.posix.dirname(file);
  const isPath = ({ name, list, i }) => name === 'path' && sign(list[i + 1], '.') && /^(join|resolve)$/.test((list[i + 2] || {}).v) && (list[i + 3] || {}).t === '(';
  // The path that an expression is, or null where the text does not say it. open: its end is a variable.
  const pathAt = ({ list, i }, depth) => {
    const [first, ...rest] = argsOf(list[i + 3]);
    const base = first ? valueOf(first, depth) : null;
    if (!base || base.open) return null;
    const parts = rest.map(textOf), n = parts.indexOf(undefined);
    return { at: path.posix.join(base.at, ...(n < 0 ? parts : parts.slice(0, n))), open: n >= 0 };
  };
  const valueOf = ({ list, from, to }, depth = 0) => {
    const use = useAt.get(list[from].at);
    if (!use || depth > 9) return null;
    if (isPath(use)) return to - from === 4 ? pathAt(use, depth) : null;
    if (to - from !== 1) return null;
    if (use.name === '__dirname') return { at: dir };
    const b = bound(use);
    return b && b.times === 1 && b.value ? valueOf(b.value, depth + 1) : null;
  };
  const loads = [], names = [];
  for (const u of some) {
    const next = u.list[u.i + 1];
    if (u.name === 'require' && next && next.t === '(') {
      const [arg] = argsOf(next), to = arg && textOf(arg);
      if (to && to.startsWith('.')) loads.push(path.posix.join(dir, to));
    }
    const v = isPath(u) && pathAt(u, 0);
    if (v && !v.open) names.push(v.at);
    else if (v) for (const q of texts.map(quoted)) if (q && /^[\w.][\w./-]*$/.test(q)) names.push(path.posix.join(v.at, q));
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

// The pattern of the name of a case, from its first argument: `.*` for what is no plain text.
function titleOf(arg) {
  const plain = (s) => s.replace(/\\(.)/g, '$1').replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  const items = arg ? arg.list.slice(arg.from, arg.to) : [];
  if (!items.length || items.some((x) => x.t === 'p' && !['+', '.', '?.'].includes(x.v))) return '.*';
  return items.map((x) => (x.t === 'text' ? plain(x.v.slice(1, -1)) : x.t === '`' ? x.kids.map((k) => (k.t === 'text' ? plain(k.v) : '.*')).join('') : sign(x, '+') ? '' : '.*')).join('').replace(/(?:\.\*)+/g, '.*');
}

// The parts of a file, the statements that start at the left edge: { line, names, title, uses, code, refs, rest }. title: of a case. A
// case in a loop is a part of its own, and `rest` is what of the loop stands around its cases. code: without comments and spaces.
function partsOf(code, file) {
  const all = readFile(code, file);
  const starts = all.list.filter((x) => (x.at === 0 || code[x.at - 1] === '\n') && !(x.t === 'p' && x.v !== ';')).map((x) => x.at);
  const parts = [];
  starts.forEach((at, n) => {
    const end = n + 1 < starts.length ? starts[n + 1] : code.length;
    const uses = within(all.uses, at, end), leaves = within(all.leaves, at, end);
    const make = (more, inIt) => {
      const mine = uses.filter(inIt);
      return { names: [], line: code.slice(0, at).split('\n').length, uses: new Set(mine.filter((u) => (bound(u) || { top: true }).top).map((u) => u.name)), code: leaves.filter(inIt).map((l) => l.v).join(' '), refs: refsOf(code, file, all, mine), ...more };
    };
    const names = within(all.own, at, end).map((o) => o.name);
    const calls = [];
    if (!names.length) for (const u of uses) {
      const call = u.name === 'test' && u.list[u.i + 1];
      if (call && call.t === '(' && !calls.some((c) => u.at < c.end)) calls.push({ at: u.at, end: call.end, title: titleOf(argsOf(call)[0]) });
    }
    const rest = make({ names }, (x) => !calls.some((c) => x.at >= c.at && x.at < c.end));
    if (!calls.length) { parts.push(rest); return; }
    for (const c of calls) parts.push(make({ title: c.title, rest, line: code.slice(0, c.at).split('\n').length }, (x) => x.at >= c.at && x.at < c.end));
  });
  return parts;
}

// Each case of `file`: { name, own, hits, why, built }. own: the change is in the file itself. why: each reason that the change reaches it.
function casesOf(root, file, changed, before, reach) {
  const parts = partsOf(fs.readFileSync(path.join(root, file), 'utf8'), file);
  const was = changed.includes(file) ? partsOf(before(file) || '', file) : null;
  const codes = (all) => new Set(all.flatMap((p) => (p.rest ? [p.code, p.rest.code] : [p.code])));
  const old = was && codes(was), now = was && codes(parts);
  const by = new Map();
  for (const p of parts) for (const n of p.names) by.set(n, [...(by.get(n) || []), p]);
  const isAlways = (p) => !p.title && !p.names.length;
  const always = parts.filter(isAlways);
  // What the change took away: a name that a case still uses, or a part that belonged to every case.
  const gone = new Set((was || []).flatMap((p) => p.names).filter((n) => !by.has(n)));
  const lost = (was || []).some((p) => isAlways(p) && !now.has(p.code));
  const memo = new Map();
  const at = (p) => { if (!memo.has(p)) memo.set(p, { ...reach(p.refs), own: !!old && !old.has(p.code) }); return memo.get(p); };
  return parts.filter((p) => p.title).map((c) => {
    const all = new Set([c, c.rest, ...always]), own = new Set(), hits = new Set();
    for (const p of all) for (const u of p.uses) {
      if (gone.has(u)) own.add(`it uses ${u}, which is gone`);
      for (const x of by.get(u) || []) all.add(x);
    }
    if (lost && !always.some((p) => at(p).own)) own.add('a part that belonged to every case changed or is gone');
    for (const p of all) {
      if (at(p).own && p.code !== ';') own.add(p === c ? 'its own text changed' : p === c.rest ? 'the loop around it changed' : p.names.length ? `it uses ${p.names.join(', ')}, which changed` : `line ${p.line} belongs to every case, and changed`);
      for (const h of at(p).hits) hits.add(h);
    }
    return { name: c.title, own: own.size > 0, hits: [...hits], why: [...own, ...[...hits].map((h) => `it reaches ${h}`)], built: [...all].some((p) => at(p).built) };
  });
}

function filesUnder(root, dir) {
  if (!fs.existsSync(path.join(root, dir))) return [];
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(root, `${dir}/${e.name}`) : [`${dir}/${e.name}`]));
}

// The tests that run: what the caller asks for AND the change reaches. ask: files or folders, or none for all.
// Gives { run: [{ file, cases, all, why }], left: [{ reason, tests: [{ file, cases }] }], loose }. cases: the names of the cases, or null for a whole
// file; all: of each case of the file; why: the reasons of each case that runs. loose: the changed files that no test is proven to reach.
function select(root, { files: changed, before = () => null }, ask = []) {
  const tests = filesUnder(root, 'test').filter(isTest).sort();
  const names = ask.map((a) => path.relative(root, path.resolve(root, a)).split(path.sep).join('/'));
  const wants = (f) => !names.length || names.some((n) => f === n || f.startsWith(`${n}/`));
  names.forEach((n, i) => { if (!tests.some((t) => t === n || t.startsWith(`${n}/`))) throw new Error(`tests: ${ask[i]} is no test; expected a test file or a folder of them, like ${tests[0] || 'test/x.test.js'}; remedy: name one, or none for all that the change reaches`); });
  const reach = graph(root, changed);
  const run = [], left = new Map([UNTOUCHED, UNPROVEN, UNASKED].map((r) => [r, []])), met = new Set();
  const why = (built) => (built && changed.some(isSource) ? UNPROVEN : UNTOUCHED);
  for (const file of tests) {
    if (BY_CASE.includes(file)) {
      const cases = casesOf(root, file, changed, before, reach);
      const hit = cases.filter((c) => c.why.length);
      for (const c of hit) for (const h of c.own ? [file, ...c.hits] : c.hits) met.add(h);
      if (hit.length) { if (wants(file)) run.push({ file, cases: hit.map((c) => c.name), of: cases.length, all: cases.map((c) => c.name), why: hit.map((c) => c.why) }); else left.get(UNASKED).push({ file, cases: hit.map((c) => c.name), of: cases.length }); }
      for (const r of [UNTOUCHED, UNPROVEN]) {
        const out = cases.filter((c) => !c.why.length && why(c.built) === r);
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
  return { run, left: [...left].filter(([, t]) => t.length).map(([reason, t]) => ({ reason, tests: t })), loose: changed.filter((c) => !met.has(c)) };
}

// The name of a case as --list shows it: `.*` stands where the text of the test does not say it.
const shown = (title) => title.replace(/\\(.)/g, '$1');
// Does the case that has this title start by this pattern of names?
const startsBy = (title, pattern) => new RegExp(`${pattern}$`).test(shown(title));

// The cases of the page's tests that the caller names, touched or not: [{ file, cases, of, all, why }], as `run` of select. Each of `asked`
// is a part of a name as --list shows it, or a whole name as a run shows it.
function named(root, asked) {
  const pages = BY_CASE.filter((f) => fs.existsSync(path.join(root, f))).map((file) => ({ file, all: partsOf(fs.readFileSync(path.join(root, file), 'utf8'), file).filter((p) => p.title).map((p) => p.title) }));
  const fits = (title, part) => shown(title).includes(part) || startsBy(part, title);
  const no = (part, what) => new Error(`tests: ${what}; expected a part of the name of a case of ${BY_CASE.join(', ')}; remedy: node run-tests.js --list ${BY_CASE.join(' ')} names each one, like --case "${part}"`);
  const like = shown((pages.flatMap((p) => p.all)[0]) || 'T1');
  for (const a of asked) {
    if (!a.trim()) throw no(like, '--case has no name');
    if (!pages.some((p) => p.all.some((t) => fits(t, a)))) throw no(like, `--case "${a}" fits no case`);
  }
  return pages.map(({ file, all }) => { const cases = all.filter((t) => asked.some((a) => fits(t, a))); return { file, cases, of: all.length, all, why: cases.map(() => ['you named it']) }; }).filter((t) => t.cases.length);
}

module.exports = { changeOf, releaseOf, select, named, shown, startsBy, refsOf, UNTOUCHED, UNPROVEN, UNASKED };
