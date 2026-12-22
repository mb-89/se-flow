// The release's version step (PLAN.md "Versions", "Contracts between repositories" point 5; card B1). A tag vX.Y.Z
// must name package.json's version, and its step from the last release must be at least the step the contract asks:
//   major: a command of the last release is gone or answers JSON no more, or an example of the last release fails
//          against this build or its answer no longer fits the last release's flow.cue (the contract accepts less);
//   minor: contract/ or the commands changed (the contract accepts more);
//   patch: nothing in the contract changed.
// Run: node contract/step.js --tag vX.Y.Z [--previous vA.B.C] [--file flow.html]
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const contract = require('./run.js');

const root = path.join(__dirname, '..');
const STEPS = ['patch', 'minor', 'major'];

function parse(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v || ''));
  if (!m) throw new Error(`"${v}" is no version; expected vX.Y.Z; remedy: tag like v0.2.0`);
  return m.slice(1).map(Number);
}

// The step from one version to the next: 'major', 'minor', 'patch', or null when it does not go up.
function stepOf(from, to) {
  const [a, b] = [parse(from), parse(to)];
  if (b[0] !== a[0]) return b[0] > a[0] ? 'major' : null;
  if (b[1] !== a[1]) return b[1] > a[1] ? 'minor' : null;
  return b[2] > a[2] ? 'patch' : null;
}

// The step the contract asks, and why: from the commands of both releases, the examples of the last one, and whether
// contract/ changed.
function required({ before, after, failed, changed }) {
  const why = [];
  const now = new Map(after.map((c) => [c.name, c]));
  for (const c of before) {
    const n = now.get(c.name);
    if (!n) why.push(`the command ${c.name} is gone`);
    else if (c.json && !n.json) why.push(`the command ${c.name} answers JSON no more`);
  }
  for (const f of failed) why.push(`the last release's example ${f}`);
  if (why.length) return { step: 'major', why };
  const added = after.filter((c) => !before.some((b) => b.name === c.name)).map((c) => c.name);
  if (added.length) why.push(`new commands: ${added.join(', ')}`);
  if (changed) why.push('contract/ changed');
  return { step: why.length ? 'minor' : 'patch', why };
}

const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();

// The commands of flow.json at a ref, as the manifest names them.
function commandsAt(ref) {
  const def = JSON.parse(ref ? git('show', `${ref}:flow.json`) : fs.readFileSync(path.join(root, 'flow.json'), 'utf8'));
  return def.commands.map((c) => ({ name: c.cmd.split(' ')[0], json: !!c.json }));
}

// The last release before `tag`: the highest tag vX.Y.Z below it.
function previousOf(tag) {
  const mine = parse(tag);
  const below = git('tag', '--list', 'v*').split('\n').filter((t) => /^v\d+\.\d+\.\d+$/.test(t))
    .map((t) => [t, parse(t)]).filter(([, v]) => v[0] < mine[0] || (v[0] === mine[0] && (v[1] < mine[1] || (v[1] === mine[1] && v[2] < mine[2]))))
    .sort((x, y) => y[1][0] - x[1][0] || y[1][1] - x[1][1] || y[1][2] - x[1][2]);
  return below.length ? below[0][0] : null;
}

// The last release's examples against this build, vetted against the last release's flow.cue: the ones that fail.
async function oldExamplesFailing(prev, file) {
  const has = git('ls-tree', '-r', '--name-only', prev, 'contract/').split('\n').filter(Boolean);
  if (!has.includes('contract/flow.cue')) return [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-prev-'));
  try {
    for (const f of has) {
      const to = path.join(dir, f);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, execFileSync('git', ['show', `${prev}:${f}`], { cwd: root }));
    }
    const r = await contract.run({ file, examples: path.join(dir, 'contract', 'examples'), schema: path.join(dir, 'contract', 'flow.cue'), cue: 'required' });
    return r.results.filter((x) => x.problems.length).map((x) => `${x.file} fails: ${x.problems.join('; ').slice(0, 300)}`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

async function check({ tag, previous, file }) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  if (parse(tag).join('.') !== pkg.version) {
    throw new Error(`the tag ${tag} is not package.json's version ${pkg.version}; expected the tag v${pkg.version}; remedy: set the version in package.json first, then tag it`);
  }
  const prev = previous || previousOf(tag);
  if (!prev) return { tag, previous: null, step: null, required: { step: 'patch', why: ['the first release'] }, ok: true };
  const step = stepOf(prev, tag);
  if (!step) throw new Error(`the tag ${tag} is not above the last release ${prev}; expected a higher version; remedy: tag a version above ${prev}`);
  const changed = git('diff', '--name-only', prev, 'HEAD', '--', 'contract/flow.cue', 'contract/examples').length > 0;
  const need = required({ before: commandsAt(prev), after: commandsAt(null), failed: await oldExamplesFailing(prev, file), changed });
  return { tag, previous: prev, step, required: need, ok: STEPS.indexOf(step) >= STEPS.indexOf(need.step) };
}

if (require.main === module) {
  const a = process.argv.slice(2);
  const opt = (n) => { const i = a.indexOf('--' + n); return i >= 0 ? a[i + 1] : undefined; };
  check({ tag: opt('tag'), previous: opt('previous'), file: path.resolve(opt('file') || path.join(root, 'flow.html')) }).then((r) => {
    const from = r.previous ? `from ${r.previous}, a ${r.step} step` : 'the first release';
    if (r.ok) console.log(`${r.tag}: ${from}; the contract asks a ${r.required.step} step (${r.required.why.join('; ') || 'nothing changed'}).`);
    else {
      console.error(`the tag ${r.tag} claims a ${r.step} step ${from.replace(/, a \w+ step$/, '')}, and the contract asks a ${r.required.step} step: ${r.required.why.join('; ')}; remedy: tag the next ${r.required.step} version instead`);
    }
    process.exitCode = r.ok ? 0 : 1;
  }, (e) => {
    console.error('step: ' + e.message);
    process.exitCode = 1;
  });
}

module.exports = { parse, stepOf, required, previousOf, check, STEPS };
