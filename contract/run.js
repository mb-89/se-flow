// Runs the contract's examples against a built flow.html (PLAN.md "Contracts between repositories", point 1; card B1).
// Each example is a file `NN-name.json` in a folder: one request, sent through `serve`, and the answer it must get.
//   { "title", "request": { "cmd", "args", "stdin" } | "line": "a raw line", "ok": bool, "exit": n,
//     "answer": { ...the fields the answer must hold... }, "schema": "#Definition" }
// The answer matches when every field the example names is in it with the same value (objects by their fields,
// lists element by element and of the same length). With the cue binary, each answer is vetted against its
// definition in flow.cue, and every line of serve against #Answer. It also checks the loader clauses: the polyglot
// shape of the file and its manifest block.
// Run: node contract/run.js [--file flow.html] [--examples contract/examples] [--cue auto|required|off]
// Without arguments the module runs nothing when it is required (tests call run()).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const root = path.join(__dirname, '..');

// Where the cue binary is: CUE, else `cue` on the PATH, else ~/go/bin/cue; null when there is none.
function cueBinary(env) {
  env = env || process.env;
  for (const c of [env.CUE, 'cue', path.join(os.homedir(), 'go', 'bin', 'cue')].filter(Boolean)) {
    if (spawnSync(c, ['version'], { encoding: 'utf8' }).status === 0) return c;
  }
  return null;
}

// Every example of a folder, in the order of their names.
function examples(dir) {
  return fs.readdirSync(dir).filter((f) => /^\d+-.+\.json$/.test(f)).sort().map((f) => Object.assign({ file: f }, JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))));
}

// Where `got` differs from what `want` names, as "path: want ..., got ...", or [] when it holds all of it.
function differ(want, got, at) {
  at = at || 'answer';
  if (want === null || typeof want !== 'object') return Object.is(want, got) ? [] : [`${at}: want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`];
  if (Array.isArray(want)) {
    if (!Array.isArray(got) || got.length !== want.length) return [`${at}: want a list of ${want.length}, got ${JSON.stringify(got)}`.slice(0, 300)];
    return want.flatMap((w, i) => differ(w, got[i], `${at}[${i}]`));
  }
  if (!got || typeof got !== 'object' || Array.isArray(got)) return [`${at}: want an object, got ${JSON.stringify(got)}`.slice(0, 300)];
  return Object.keys(want).flatMap((k) => (k in got ? differ(want[k], got[k], `${at}.${k}`) : [`${at}.${k}: missing`]));
}

// Sends the lines to `node file serve` in `cwd` and answers its lines, one per request.
function serve(file, cwd, lines) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [file, 'serve'], { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => {
      const got = out.split('\n').filter(Boolean);
      if (got.length !== lines.length) reject(new Error(`serve answered ${got.length} lines to ${lines.length} requests (exit ${code}): ${err.slice(0, 500)}; expected one answer per request; remedy: fix serve`));
      else resolve(got);
    });
    p.stdin.end(lines.map((l) => l + '\n').join(''));
  });
}

// cue vet of one JSON value against a definition of the schema file: [] or the problems.
function vet(cue, schema, def, value) {
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-vet-')), 'v.json');
  fs.writeFileSync(tmp, JSON.stringify(value));
  const r = spawnSync(cue, ['vet', '-d', def, schema, tmp], { encoding: 'utf8' });
  fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
  return r.status === 0 ? [] : [`${def}: ${(r.stderr || r.stdout).trim().split('\n').slice(0, 6).join(' | ')}`];
}

// The loader clauses: the polyglot shape (build.js) and the manifest block, which equals `manifest`'s answer.
function loaderClauses(file, manifestAnswer) {
  const s = fs.readFileSync(file, 'utf8');
  const out = [];
  if (!s.startsWith('<!--\n/*-->\n<!doctype html>')) out.push('the file does not start as a page and a script at once (<!--, /*-->, <!doctype html>)');
  if (!s.trimEnd().endsWith('//-->')) out.push('the file does not end with //-->');
  const m = /<script type="application\/json" id="flow-manifest">([\s\S]*?)<\/script>/.exec(s);
  if (!m) out.push('the page has no manifest block <script type="application/json" id="flow-manifest">');
  else {
    let block = null;
    try {
      block = JSON.parse(m[1]);
    } catch (e) {
      out.push(`the manifest block is no JSON: ${e.message}`);
    }
    if (block && manifestAnswer) out.push(...differ(manifestAnswer, block, 'manifest block').concat(differ(block, manifestAnswer, 'manifest answer')));
  }
  return out;
}

// Runs every example of `dir` against `file`. Answers { results: [{ file, title, problems }], loader: [...], cue }.
async function run(opts) {
  opts = opts || {};
  const file = path.resolve(opts.file || path.join(root, 'flow.html'));
  const dir = path.resolve(opts.examples || path.join(root, 'contract', 'examples'));
  const schema = path.resolve(opts.schema || path.join(root, 'contract', 'flow.cue'));
  const mode = opts.cue || 'auto';
  const cue = mode === 'off' ? null : cueBinary();
  if (mode === 'required' && !cue) throw new Error('no cue binary; expected cue on the PATH, in CUE, or in ~/go/bin; remedy: go install cuelang.org/go/cmd/cue@v0.11.1');
  if (!fs.existsSync(file)) throw new Error(`${file} is not there; expected the built file; remedy: node build.js`);
  const list = examples(dir);
  const lines = list.map((e, i) => (e.line != null ? e.line : JSON.stringify(Object.assign({ id: i + 1 }, e.request))));
  // In a copy outside every project: the examples ask a tool that has no project's settings.
  const at = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-examples-'));
  let answers;
  try {
    fs.cpSync(dir, at, { recursive: true });
    answers = (await serve(file, at, lines)).map((l) => JSON.parse(l));
  } finally { fs.rmSync(at, { recursive: true, force: true }); }
  const results = list.map((e, i) => {
    const a = answers[i];
    const problems = [];
    if (e.line == null && a.id !== i + 1) problems.push(`the answer's id is ${JSON.stringify(a.id)}; want ${i + 1}`);
    if (e.ok != null && a.ok !== e.ok) problems.push(`ok: want ${e.ok}, got ${a.ok}${a.error ? ` (${a.error.slice(0, 200)})` : ''}`);
    if (e.exit != null && a.exit !== e.exit) problems.push(`exit: want ${e.exit}, got ${a.exit}`);
    if (e.answer) problems.push(...differ(e.answer, a.answer));
    if (cue) {
      problems.push(...vet(cue, schema, '#Answer', a));
      if (e.schema && a.answer !== undefined) problems.push(...vet(cue, schema, e.schema, a.answer));
    }
    return { file: e.file, title: e.title, problems, answer: a };
  });
  const manifestAt = list.findIndex((e) => e.request && e.request.cmd === 'manifest');
  const loader = loaderClauses(file, manifestAt >= 0 ? answers[manifestAt].answer : null);
  return { results, loader, cue: !!cue };
}

function report(r) {
  const lines = r.results.map((x) => `${x.problems.length ? 'FAIL' : 'ok  '} ${x.file}: ${x.title}${x.problems.map((p) => '\n       ' + p).join('')}`);
  lines.push(r.loader.length ? `FAIL the loader clauses${r.loader.map((p) => '\n       ' + p).join('')}` : 'ok   the loader clauses: the polyglot shape and the manifest block');
  if (!r.cue) lines.push('note: no cue binary, so no answer was vetted against flow.cue');
  return lines.join('\n');
}

const failed = (r) => r.loader.length > 0 || r.results.some((x) => x.problems.length);

if (require.main === module) {
  const a = process.argv.slice(2);
  const opt = (n) => { const i = a.indexOf('--' + n); return i >= 0 ? a[i + 1] : undefined; };
  run({ file: opt('file'), examples: opt('examples'), schema: opt('schema'), cue: opt('cue') }).then((r) => {
    console.log(report(r));
    process.exitCode = failed(r) ? 1 : 0;
  }, (e) => {
    console.error('contract: ' + e.message);
    process.exitCode = 1;
  });
}

module.exports = { run, report, failed, differ, examples, cueBinary, vet, loaderClauses };
