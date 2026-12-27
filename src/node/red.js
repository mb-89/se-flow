// The red run (SPEC R4.e): the tests that a design brings, run before anything is built. It puts the code blocks of the Design
// into a worktree of the base, in the temp folder, runs their test files, and says how each test fails.
//
//   red(body, { dir, base, limit })  [{ test, file, class, line }]: class is a key of CLASSES (src/template/tests.js), line the
//                                    words that show it. [] where the Design brings no test
//   startOf(dir, name, tip)          the commit where the work at `tip` left the branch `name`
//   RUNS                             one row per language: which files it runs, how, and how its failures read
//   brief(rows)                      the rows as result.json holds them: what is wrong first, with a bound
//
// The blocks are code that an agent wrote: they run with no token of the job, with a time limit, and never in a job that may
// write on GitHub (run.js).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { git } = require('./runner/git.js');
const { agentEnv } = require('./runner/agent.js');
const T = require('../template/tests.js');

const LIMIT_MS = 10 * 60000;
const MOST = 16 * 1024 * 1024;

// ---------- the languages ----------

// One row for a test of several parts (subtests, parameters): red where a part fails at its own check, and no part fails otherwise.
function fold(parts) {
  const by = new Map();
  for (const p of parts) by.set(p.test, [...(by.get(p.test) || []), p]);
  return [...by.values()].map((all) => all.find((p) => !['check', 'pass', 'skip'].includes(p.class)) || ['check', 'pass', 'skip'].map((c) => all.find((p) => p.class === c)).find(Boolean));
}

function readGo(out, file) {
  const own = `${path.posix.basename(file)}:`;
  const [tests, build] = [new Map(), []];
  let broken = false;
  for (const line of out.split('\n')) {
    let e;
    try { e = JSON.parse(line); } catch (x) { e = { Output: `${line}\n` }; }
    if (!e || typeof e !== 'object') continue;
    if (/\[(build|setup) failed\]/.test(e.Output || '')) broken = true;
    if (e.Action === 'build-output' || !e.Action) build.push(e.Output || '');
    if (!e.Test) continue;
    const name = e.Test.split('/')[0];
    const t = tests.get(name) || { text: '', end: '' };
    tests.set(name, t);
    if (e.Action === 'output') t.text += e.Output;
    if (e.Test === name && ['pass', 'fail', 'skip'].includes(e.Action)) t.end = e.Action;
  }
  if (broken) return [{ test: '', class: 'build', line: build.join('').split('\n').find((l) => /\S/.test(l) && !l.startsWith('#')) }];
  return [...tests].map(([test, { text, end }]) => {
    const lines = text.split('\n').map((l) => l.trim());
    const has = (re) => lines.find((l) => re.test(l));
    if (end === 'pass' || end === 'skip') return { test, class: end };
    for (const [name, re] of [['timeout', /test timed out/], ['panic', /^panic:/], ['program', /executable file not found/], ['missing', /no such file|cannot find the (file|path)/]]) if (has(re)) return { test, class: name, line: has(re) };
    const at = lines.find((l) => l.startsWith(own));
    return at ? { test, class: 'check', line: at } : { test, class: end ? 'unknown' : 'panic', line: lines.filter(Boolean).pop() };
  });
}

// Node's TAP: the result of a test stands after those of its parts, which stand deeper; its details follow in a block.
function readNode(out, file) {
  const own = path.posix.basename(file);
  const lines = out.split('\n');
  const open = [];
  lines.forEach((l, i) => {
    const m = /^( *)(not )?ok \d+ - (.*)$/.exec(l);
    if (!m) return;
    const depth = m[1].length / 4;
    const [, name, , todo] = /^(.*?)((?<!\\) # (SKIP|TODO)\b.*)?$/.exec(m[3]);
    const end = lines.indexOf(`${m[1]}  ...`, i);
    const details = lines[i + 1] === `${m[1]}  ---` ? lines.slice(i + 2, end) : [];
    const at = (key) => { const k = details.findIndex((d) => d.trim().startsWith(`${key}: `)); if (k < 0) return ''; const v = details[k].trim().slice(key.length + 2); return (v.startsWith('|-') ? details[k + 1].trim() : v).replace(/^(['"])(.*)\1$/, '$2'); };
    (open[depth] = open[depth] || []).push({ name: name.replace(/\\(.)/g, '$1'), ok: !m[2], todo, at, details, parts: open[depth + 1] || [] });
    open[depth + 1] = [];
  });
  const why = (t) => {
    const code = t.at('code');
    const error = t.at('error');
    // The first line of the stack that stands in the test file.
    const place = t.details.slice(t.details.findIndex((d) => d.trim().startsWith('stack: '))).map((d) => d.split(`${own}:`)).find((p) => p.length > 1 && /[/\\(\s]$/.test(p[0]));
    const line = `${place ? `${own}:${parseInt(place[1], 10)}: ` : ''}${error}`;
    if (t.at('exitCode')) {
      const said = lines.filter((x) => x.startsWith('# ')).map((x) => x.slice(2)).find((x) => /^\w*(Error|Exception)\b/.test(x)) || error;
      return { class: /^SyntaxError|Cannot find (module|package)/.test(said) ? 'build' : 'panic', line: said };
    }
    if (t.at('failureType') === 'testTimeoutFailure') return { class: 'timeout', line };
    if (code === 'ERR_ASSERTION') return { class: 'check', line };
    if (/MODULE_NOT_FOUND$/.test(code) || t.at('name') === 'SyntaxError') return { class: 'build', line };
    if (['ENOENT', 'EACCES'].includes(code)) return { class: /^spawn/.test(error) ? 'program' : 'missing', line };
    return { class: t.at('failureType') === 'testCodeFailure' ? 'panic' : 'unknown', line };
  };
  const leaves = (t) => { const bad = t.parts.filter((p) => !p.ok && !p.todo).flatMap(leaves); return bad.length ? bad : [t]; };
  // A suite is no test: its parts are.
  const units = (t) => (t.at('type') === 'suite' && t.parts.length ? t.parts.flatMap(units) : [t]);
  return fold((open[0] || []).flatMap(units).flatMap((t) => (t.todo ? [{ test: t.name, class: 'skip' }] : t.ok ? [{ test: t.name, class: 'pass' }] : leaves(t).map((x) => ({ test: t.name, ...why(x) })))));
}

const plain = (x) => x.replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(Number(n))).replace(/&(lt|gt|quot|apos|amp);/g, (m, k) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[k]));
// The report of pytest in the form of JUnit; where there is none, what the program said.
function readPython(out) {
  if (!/<testsuite\b/.test(out)) return [/No module named '?pytest/.test(out) ? { test: '', class: 'program', line: 'No module named pytest' } : { test: '', class: 'unknown', line: out.trim().split('\n').pop() }];
  return fold([...out.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)].map(([, attributes, inner = '']) => {
    const attribute = (text, k) => plain((new RegExp(`\\b${k}="([^"]*)"`).exec(text) || [])[1] || '');
    const group = attribute(attributes, 'classname').split('.').filter((x) => /^Test/.test(x));
    const test = [...group, attribute(attributes, 'name').replace(/\[.*\]$/s, '')].join('.');
    const what = /^\s*<(failure|error|skipped)\b([^>]*)>?/.exec(inner);
    if (!what) return { test, class: 'pass' };
    if (what[1] === 'skipped') return { test, class: 'skip' };
    const text = plain(inner.replace(/<[^>]*>/g, ''));
    const end = /([^\n/\\]+:\d+): (\w+)\s*$/.exec(text) || [];
    const line = `${end[1] ? `${end[1]}: ` : ''}${attribute(what[2], 'message').split('\n')[0]}`;
    if (attribute(what[2], 'message') === 'collection failure') return { test: '', class: 'build', line: text.trim().split('\n').pop().replace(/^E\s+/, '') };
    if (what[1] === 'error') return { test, class: 'panic', line };
    if (['FileNotFoundError', 'PermissionError'].includes(end[2])) return { test, class: /\bsubprocess\.py/.test(text) ? 'program' : 'missing', line };
    return { test, class: end[2] === 'AssertionError' ? 'check' : end[2] === 'Failed' ? 'unknown' : 'panic', line };
  }));
}

// file: the test files of the language; run(at): [program, arguments, the folder it runs in]; read(out, file): its rows.
// at: { file, tree, text, report: a path for a report, seconds: the time that is left }.
const RUNS = {
  go: {
    file: /_test\.go$/,
    // The package runs, and only the tests of this file.
    run: ({ file, tree, text, seconds }) => ['go', ['test', '-json', '-count=1', `-timeout=${seconds}s`, '-run', `^(${[...text.matchAll(/^func (Test\w*)\(/gm)].map((m) => m[1]).join('|') || '-'})$`, '.'], path.join(tree, path.posix.dirname(file))],
    read: readGo,
  },
  node: { file: /\.test\.js$/, run: ({ file, tree }) => [process.execPath, ['--test', '--test-reporter=tap', file], tree], read: readNode },
  python: { file: /(^|\/)test_[^/]*\.py$/, run: ({ file, tree, report }) => ['python3', ['-m', 'pytest', '-q', '-p', 'no:cacheprovider', `--junitxml=${report}`, file], tree], read: readPython },
};

// ---------- the run ----------

// Runs a program to its end or to the end of its time, and what it left goes with it: { out, late, none, code }. `code`: null where a signal ended it.
function ended([program, args, cwd], { env, ms }) {
  const group = process.platform !== 'win32';
  return new Promise((resolve) => {
    const child = spawn(program, args, { cwd, env, detached: group, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let [out, err, late, waits, code] = ['', '', false, null, null];
    child.stdout.setEncoding('utf8').on('data', (d) => { if (out.length < MOST) out += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { err = (err + d).slice(-65536); });
    const kill = () => {
      if (group) try { process.kill(-child.pid, 'SIGKILL'); } catch (e) { /* gone */ }
      else spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    };
    const timer = setTimeout(() => { late = true; kill(); }, ms);
    const end = () => { clearTimeout(timer); clearTimeout(waits); child.stdout.destroy(); child.stderr.destroy(); resolve({ out: `${out}\n${err}`, late, code }); };
    child.on('error', (e) => { clearTimeout(timer); resolve({ out: '', late: false, none: e.message }); });
    child.on('close', end);
    // A program that the tests left may hold the output open.
    child.on('exit', (c) => { code = c; if (group) kill(); waits = setTimeout(end, 2000); });
  });
}

async function runFile(file, tree, top, until) {
  const language = Object.values(RUNS).find((r) => r.file.test(file));
  if (!language) return [{ test: '', file, class: 'language', line: '' }];
  const [report, own] = [path.join(top, 'report.xml'), path.join(top, 'tmp')];
  fs.rmSync(report, { force: true });
  fs.mkdirSync(own, { recursive: true });
  const env = { ...agentEnv(), TMPDIR: own, TEMP: own, TMP: own };
  // Node's test runner gives its tests this, and another runner in one of them would answer it and not us.
  delete env.NODE_TEST_CONTEXT;
  const ms = Math.max(1000, until - Date.now());
  const r = await ended(language.run({ file, tree, report, text: fs.readFileSync(path.join(tree, file), 'utf8'), seconds: Math.ceil(ms / 1000) }), { env, ms: ms + 5000 });
  if (r.none) return [{ test: '', file, class: 'program', line: r.none }];
  if (r.late) return [{ test: '', file, class: 'timeout', line: '' }];
  const rows = language.read(fs.existsSync(report) ? fs.readFileSync(report, 'utf8') : r.out, file);
  return (rows.length ? rows : [{ test: '', class: 'none' }]).map((x) => ({ test: x.test, file, class: x.class, line: x.line || '' }));
}

const inside = (file) => !/^\/|\\|^[a-z]:/i.test(file) && file.split('/').every((p) => p && p !== '.' && p !== '..' && !/^\.git$/i.test(p));
// Puts one block into the tree. Answers the row of what is wrong with it, or null.
function put(block, tree, top) {
  if (block.files) {
    const file = path.join(top, 'block.patch');
    fs.writeFileSync(file, block.patch);
    try { git(['-c', 'core.autocrlf=false', 'apply', file], { cwd: tree }); return null; } catch (e) {
      return { test: '', file: (block.files[0] || { path: 'the patch' }).path, class: 'patch', line: e.message.split('\n')[0].replace(/^git apply [^:]*: /, '') };
    }
  }
  const row = (name) => ({ test: '', file: block.path, class: name, line: '' });
  if (!inside(block.path)) return row('path');
  const at = path.join(tree, block.path);
  if (fs.lstatSync(at, { throwIfNoEntry: false })) return row('exists');
  // A link in the project may lead out of it.
  let up = path.dirname(at);
  while (!fs.existsSync(up)) up = path.dirname(up);
  if (!`${fs.realpathSync(up)}${path.sep}`.startsWith(`${fs.realpathSync(tree)}${path.sep}`)) return row('path');
  try { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, block.text); } catch (e) { return { ...row('path'), line: e.code || e.message }; }
  return null;
}

async function red(body, { dir = '.', base = 'HEAD', limit = LIMIT_MS } = {}) {
  const blocks = T.blocksOf(body);
  const files = [...new Set(T.testsOf(body).map((t) => t.path).filter(T.named))];
  if (!files.length) return [];
  const until = Date.now() + limit;
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-red-')));
  const tree = path.join(top, 'tree');
  // A crash leaves its worktree in the list of the checkout; its folder may be gone.
  const prune = () => git(['worktree', 'prune'], { cwd: dir });
  try {
    prune();
    git(['-c', 'core.hooksPath=/dev/null', '-c', 'core.autocrlf=false', 'worktree', 'add', '-q', '--detach', tree, base], { cwd: dir });
    // A file that a patch changes runs on the base first: what is the same after it says nothing of this design.
    const before = new Set();
    for (const f of files) if (inside(f) && !blocks.some((b) => b.path === f) && fs.existsSync(path.join(tree, f))) for (const r of await runFile(f, tree, top, until)) before.add(JSON.stringify([f, r.test, r.class]));
    const bad = blocks.map((b) => put(b, tree, top)).filter(Boolean);
    if (bad.length) return bad;
    const rows = [];
    for (const f of files) rows.push(...(fs.existsSync(path.join(tree, f)) ? await runFile(f, tree, top, until) : []));
    return rows.filter((r) => !before.has(JSON.stringify([r.file, r.test, r.class])));
  } finally {
    try { git(['worktree', 'remove', '--force', tree], { cwd: dir }); } catch (e) { /* not made */ }
    fs.rmSync(top, { recursive: true, force: true, maxRetries: 3 });
    try { prune(); } catch (e) { /* no repository */ }
  }
}

function startOf(dir, name, tip = 'HEAD') {
  const ask = (...args) => { try { return git(args, { cwd: dir }); } catch (e) { if (e.fault) throw e; return ''; } };
  const base = [`refs/remotes/origin/${name}`, `refs/heads/${name}`].map((r) => ask('rev-parse', '-q', '--verify', `${r}^{commit}`)).find(Boolean);
  return (base && (ask('merge-base', base, tip) || base)) || tip;
}

const brief = (rows) => [...rows].sort((a, b) => (a.class === 'check') - (b.class === 'check')).slice(0, 100).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, String(v).slice(0, 150)])));

module.exports = { red, ended, startOf, brief, RUNS };
