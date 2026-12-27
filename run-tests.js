// `npm test`: the tests that the change reaches (touched.js; SPEC R10), with a temp folder of its own for the whole run. A test or a
// command that leaves a folder there fails the run, and the folder goes in any case. What a killed run left goes at the next run.
//   node run-tests.js [file or folder ...]   of these only; the change is what differs from the merge base with main, or with FLOW_TESTS_BASE
//   node run-tests.js --list [...]           names each test and each case, and runs none
//   node run-tests.js --case "part of a name"  the cases of the page's tests with this in their name, touched or not; more than one --case is fine
//   node run-tests.js --every                every test: only in a release
// Only a release starts more than a small share of the page's cases (MOST): any other run that chose more starts nothing.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { changeOf, releaseOf, select, named, shown, startsBy } = require('./touched.js');

// The share of the page's cases that one run may start: each takes more than a second, and all of them about 8 minutes.
const MOST = 0.1;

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

const count = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;

// Why the cases of the page's tests were chosen, equal reasons together.
function reasons(chosen) {
  const by = new Map();
  for (const r of chosen.flatMap((t) => (t.why || []).flat())) by.set(r, (by.get(r) || 0) + 1);
  return [...by].sort((a, b) => b[1] - a[1]).map(([r, n]) => `  ${count(n, 'case')}: ${r}`);
}

// What stops this choice, or null: it would start too many of the page's cases. Counted is what node starts by the names, not only what was chosen.
function brake(chosen) {
  const pages = chosen.filter((t) => t.cases);
  const all = pages.flatMap((t) => t.all).length, most = Math.max(1, Math.floor(all * MOST));
  const n = pages.flatMap((t) => t.all.filter((x) => t.cases.some((c) => startsBy(x, c)))).length;
  return n > most ? { what: `${n} of ${all} page cases would start`, most: `at most ${most} in one run (${MOST * 100} %)` } : null;
}
function refusal({ what, most }, chosen) {
  const others = chosen.filter((t) => !t.cases).map((t) => t.file);
  return [`tests: nothing was started: ${what}. Why they were chosen; one case can have more than one reason:`, ...reasons(chosen),
    `expected ${most}; remedy:`,
    '  node run-tests.js --list                      names each one, and starts none',
    '  node run-tests.js --case "part of its name"   runs single ones: take those that show what you changed',
    ...(others.length ? [`  node run-tests.js ${others.join(' ')}   runs the other tests that the change reaches`] : []),
    'All of them run in a release only.'].join('\n');
}

// The lines that say what runs, what does not, and why. all: with the name of each case of the page's tests.
function report({ run: chosen, left, loose }, { files }, ask, all, stop) {
  const names = (tests) => (all
    ? tests.flatMap((t) => (t.cases ? t.cases.map((c) => `  ${t.file}: ${shown(c)}`) : [`  ${t.file}`])).join('\n')
    : `  ${tests.map((t) => (t.cases ? `${t.file} (${t.cases.length} of ${t.of} cases)` : t.file)).join(', ')}`);
  const total = new Set([...chosen, ...left.flatMap((l) => l.tests)].map((t) => t.file)).size;
  const out = [`${chosen.length} of ${total} test files ${stop ? 'chosen' : 'run'} (asked: ${ask.join(', ') || 'all'}; ${count(files.length, 'changed file')})`];
  if (chosen.length) out.push(names(chosen));
  if (!stop && chosen.some((t) => t.cases)) out.push('Why these page cases; one can have more than one reason:', ...reasons(chosen));
  for (const l of left) out.push(`${l.tests.length} not run: ${l.reason}`, names(l.tests));
  if (loose.length) out.push(`${count(loose.length, 'changed file')} that no test is proven to reach: ${loose.join(', ')}`);
  if (left.length || loose.length) out.push('Every test runs in a release only.');
  return out.join('\n');
}

async function main(args) {
  const root = __dirname;
  const flags = [], ask = [], asked = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--case') asked.push(args[++i] || '');
    else if (args[i].startsWith('--case=')) asked.push(args[i].slice('--case='.length));
    else (args[i].startsWith('-') ? flags : ask).push(args[i]);
  }
  const strange = flags.find((f) => !['--list', '--every'].includes(f));
  if (strange) throw new Error(`tests: ${strange} is no option; expected --list, --case, --every or the names of tests; remedy: leave it out`);
  if (asked.length && (ask.length || flags.includes('--every'))) throw new Error(`tests: --case stands beside ${ask[0] || '--every'}; expected --case alone, or with --list: it runs only the cases that it names; remedy: start twice`);
  if (flags.includes('--every')) {
    const release = releaseOf(root);
    if (!release) throw new Error('tests: every test was asked for outside a release; expected the branch `release`, or a checkout of the tag vX.Y.Z of a release; remedy: node run-tests.js runs the tests that your change reaches. A release starts only when the person asks');
    console.log(`Every test runs, for the release ${release}.`);
    return run(ask); // of the named files, or of all
  }
  const list = flags.includes('--list');
  const change = asked.length ? null : changeOf(root, process.env.FLOW_TESTS_BASE);
  const chosen = change ? select(root, change, ask) : { run: named(root, asked) };
  const stop = brake(chosen.run);
  if (change) console.log(report(chosen, change, ask, list, stop));
  else for (const t of chosen.run) console.log([`${count(t.cases.length, 'case')} of ${t.of} in ${t.file} by name, touched or not; one in a loop counts once:`, ...t.cases.map((c) => `  ${shown(c)}`)].join('\n'));
  if (list) { if (stop) console.log(`Without --list nothing would start: ${stop.what}; expected ${stop.most}.`); return 0; }
  if (stop) throw new Error(refusal(stop, chosen.run));
  // A choice of cases is a filter for a whole start, so each file with one starts alone. With no file at all node would run every test.
  const starts = [chosen.run.filter((t) => !t.cases).map((t) => t.file), ...chosen.run.filter((t) => t.cases).map((t) => [...t.cases.map((c) => `--test-name-pattern=${c}$`), t.file])].filter((s) => s.length);
  let code = 0;
  for (const s of starts) code = (await run(s)) || code;
  return code;
}

module.exports = { run };
if (require.main === module) {
  require('./test/built.js'); // stops the run when flow.html is not built
  main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => { console.error(e.message); process.exitCode = 1; });
}
