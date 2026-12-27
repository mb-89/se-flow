// `npm test`: the tests that the change reaches (touched.js; SPEC R10), with a temp folder of its own for the whole run. A test or a
// command that leaves a folder there fails the run, and the folder goes in any case. What a killed run left goes at the next run.
//   node run-tests.js [file or folder ...]   of these only; the change is what differs from the merge base with main, or with FLOW_TESTS_BASE
//   node run-tests.js --list [...]           names each test and each case, and runs none
//   node run-tests.js --tie <text>           the page's cases with no ties yet whose name holds the text, so that they get some (SPEC R10.d)
//   node run-tests.js --every                every test: only in a release
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { changeOf, releaseOf, select, untied } = require('./touched.js');

const NAME = 'flow-tests-';
// What is left in the run's folder. The caches of node, npm and the browser are not ours.
const leftIn = (dir) => fs.readdirSync(dir).filter((f) => /^(flow|se|pages)-/.test(f)).sort();

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; }
}
function sweep(base) {
  for (const f of fs.readdirSync(base)) {
    const pid = Number((/^flow-tests-(\d+)-/.exec(f) || [])[1]);
    if (pid && !alive(pid)) fs.rmSync(path.join(base, f), { recursive: true, force: true });
  }
}

// Runs node's test runner with `args`, and gives the exit code.
async function run(args, { base = os.tmpdir(), stdio = 'inherit', env = process.env } = {}) {
  sweep(base);
  const dir = fs.mkdtempSync(path.join(base, `${NAME}${process.pid}-`));
  try {
    const child = spawn(process.execPath, ['--test', ...args], { stdio, env: { ...env, TMPDIR: dir } });
    const stop = (s) => child.kill(s);
    for (const s of ['SIGINT', 'SIGTERM']) process.on(s, stop);
    const code = await new Promise((ok, no) => { child.on('error', no); child.on('close', (c) => ok(c == null ? 1 : c)); });
    for (const s of ['SIGINT', 'SIGTERM']) process.off(s, stop);
    const left = leftIn(dir);
    if (left.length) console.error(`The tests left ${left.length} folder(s) behind: ${left.slice(0, 5).join(', ')}; expected none; remedy: take each from test/tmp.js, and let a command remove what it makes`);
    return code || (left.length ? 1 : 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// The lines that say what runs, what does not, and why. all: with the name of each case of the page's tests.
function report({ run: chosen, left, loose, ties }, { files }, ask, all) {
  const count = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
  const names = (tests) => (all
    ? tests.flatMap((t) => (t.cases ? t.cases.map((c) => `  ${t.file}: ${c.replace(/\\(.)/g, '$1')}`) : [`  ${t.file}`])).join('\n')
    : `  ${tests.map((t) => (t.cases ? `${t.file} (${t.cases.length} of ${t.of} cases)` : t.file)).join(', ')}`);
  const total = new Set([...chosen, ...left.flatMap((l) => l.tests)].map((t) => t.file)).size;
  const out = [`${chosen.length} of ${total} test files run (asked: ${ask.join(', ') || 'all'}; ${count(files.length, 'changed file')})`];
  if (chosen.length) out.push(names(chosen));
  if (ties && ties.changes.length) {
    const met = ties.changes.filter((c) => c.cases.size), line = (c) => `  ${c.file}: ${c.name} (${c.what})`;
    out.push(`${count(ties.size, 'page case')} ${ties.size === 1 ? 'has' : 'have'} ties. ${met.length ? 'What changed in the page, and how many of them run it:' : 'None of them runs what changed in the page.'}`);
    out.push(...met.map((c) => `${line(c)}: ${count(c.cases.size, 'case')}`));
    if (ties.alone.length) out.push(`${count(ties.alone.length, 'changed unit')} of the page ${ties.alone.length === 1 ? 'is' : 'are'} untested, for no case with ties runs ${ties.alone.length === 1 ? 'it' : 'them'}:`, ...ties.alone.map(line));
  }
  for (const l of left) out.push(`${l.tests.length} not run: ${l.reason}`, names(l.tests));
  if (loose.length) out.push(`${count(loose.length, 'changed file')} that no test is proven to reach: ${loose.join(', ')}`);
  if (left.length || loose.length) out.push('Every test runs in a release only.');
  return out.join('\n');
}

async function main(args) {
  const root = __dirname;
  const flags = args.filter((a) => a.startsWith('-')), ask = args.filter((a) => !a.startsWith('-'));
  const strange = flags.find((f) => !['--list', '--every', '--tie'].includes(f));
  if (strange) throw new Error(`tests: ${strange} is no option; expected --list, --every, --tie or the names of tests; remedy: leave it out`);
  if (flags.includes('--every')) {
    const release = releaseOf(root);
    if (!release) throw new Error('tests: every test was asked for outside a release; expected the branch `release`, or a checkout of the tag vX.Y.Z of a release; remedy: node run-tests.js runs the tests that your change reaches. A release starts only when the person asks');
    console.log(`Every test runs, for the release ${release}.`);
    return run(ask); // of the named files, or of all
  }
  if (flags.includes('--tie')) {
    if (!ask.length) throw new Error("tests: --tie names no case; expected a part of the names of the page's cases, for a run of all of them is a full run, which only the person asks for; remedy: node run-tests.js --tie 'Send back'");
    const starts = untied(root, ask.join(' ')).map((t) => byCase(t)); // one start for each file
    if (!starts.length) console.log('No case with that name is without ties: nothing runs.');
    return runAll(starts);
  }
  const change = changeOf(root, process.env.FLOW_TESTS_BASE);
  const chosen = select(root, change, ask);
  console.log(report(chosen, change, ask, flags.includes('--list')));
  if (flags.includes('--list')) return 0;
  // A choice of cases is a filter for a whole start, so each file with one starts alone. With no file at all node would run every test.
  return runAll([chosen.run.filter((t) => !t.cases).map((t) => t.file), ...chosen.run.filter((t) => t.cases).map(byCase)].filter((s) => s.length));
}
const byCase = (t) => [...t.cases.map((c) => `--test-name-pattern=${c}$`), t.file];
async function runAll(starts) {
  let code = 0;
  for (const s of starts) code = (await run(s)) || code;
  return code;
}

module.exports = { run };
if (require.main === module) {
  require('./test/built.js'); // stops the run when flow.html is not built
  main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => { console.error(e.message); process.exitCode = 1; });
}
