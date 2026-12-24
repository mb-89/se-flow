// The commands of card A3 through flow.html itself, and the acts with the real checks of card A1
// (src/template/checks.js). No test here reaches GitHub: each refuses or passes before the first request.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { tmp } = require('./tmp.js');
const BUILT = require('./built.js');

const root = path.join(__dirname, '..');
const hasChecks = fs.existsSync(path.join(root, 'src', 'template', 'checks.js'));
const needsChecks = hasChecks ? {} : { skip: 'src/template/checks.js (card A1) is not in yet' };
const BODY = fs.readFileSync(path.join(__dirname, 'fixtures', 'acts', 'card.md'), 'utf8');
const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !['CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_CHILD_SESSION', 'GITHUB_ACTIONS', 'GH_TOKEN', 'GITHUB_TOKEN'].includes(k)));
const flow = (args, env = {}) => spawnSync(process.execPath, [BUILT, ...args], { encoding: 'utf8', env: Object.assign({}, clean, env) });
function file(text) {
  const f = path.join(tmp(), 'card.md');
  fs.writeFileSync(f, text);
  return f;
}

test('R3.f, R4.b: the claim and the push of a session take the project\'s integration branch; --base names another', async () => {
  const act = require('../src/node/act.js');
  const kept = { run: act.run, project: process.env.FLOW_PROJECT, log: console.log };
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'flow.yaml'), 'runner_base: develop\n');
  const bases = [];
  try {
    act.run = async (n, name, o) => { bases.push(o.base); assert.strictEqual(typeof o.measured, name === 'push' ? 'function' : 'undefined', 'R4.h: the push of a session measures'); return { number: n, steps: [] }; };
    process.env.FLOW_PROJECT = dir;
    console.log = () => {};
    for (const more of [[], ['--base', 'other']]) {
      await require('../src/commands/claim.js').run(['7', '--as', 'agent', ...more]);
      await require('../src/commands/push.js').run(['7', file(BODY), '--as', 'agent', ...more]);
    }
  } finally {
    act.run = kept.run;
    console.log = kept.log;
    if (kept.project === undefined) delete process.env.FLOW_PROJECT; else process.env.FLOW_PROJECT = kept.project;
  }
  assert.deepStrictEqual(bases, ['develop', 'develop', 'other', 'other']);
});

test('R2.a: template <kind> prints the template; --json gives it as data; worker, or --worker, the worker\'s text', () => {
  const r = flow(['template', 'work-item']);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /^---\ntemplate: work-item/);
  assert.match(r.stdout, /\| F9 \| Anything else\? \|/);
  const j = flow(['template', 'work-item', '--json']);
  assert.strictEqual(JSON.parse(j.stdout).version, 2);
  assert.match(flow(['template', '--worker']).stdout, /node flow.html push <number> <file>/);
  assert.strictEqual(flow(['template', 'worker']).stdout, flow(['template', '--worker']).stdout, 'the kind that the tool names, on the command line too');
});

test('R8.b: template refuses an unknown kind and names the kinds', () => {
  const r = flow(['template', 'epic']);
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /no template "epic": the kinds are work-item, milestone, step; remedy: /);
});

test('R5.a: bless from an agent session is refused before anything is read or written', () => {
  const r = flow(['bless', '7', '--as', 'person', '--repo', 'o/r'], { CLAUDE_CODE_SESSION_ID: 'a' });
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /a person's acts are the person's.*remedy: /);
});

test('R2.a: new passes a body that fits its template (dry run: nothing written)', needsChecks, () => {
  const r = flow(['new', 'work-item', file(BODY), '--dry-run', '--repo', 'o/r', '--as', 'agent']);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /Passes; nothing written[\s\S]*POST issues/);
});

test('R2.a: new refuses with every missing field at once', needsChecks, () => {
  const broken = BODY.replace(/^kind: port\n/m, '').replace(/^guidance: .*\n/m, '').replace('| O1 | Is it one thing? | yes |', '| O1 | Is it one thing? | |');
  const r = flow(['new', 'work-item', file(broken), '--dry-run', '--repo', 'o/r', '--as', 'agent']);
  assert.strictEqual(r.status, 1);
  for (const w of ['metadata kind', 'metadata guidance', 'row O1 has no Met', 'remedy: ']) assert.ok(r.stderr.includes(w), w + ' in ' + r.stderr);
});

test('R2.a: new refuses a body whose template is another kind', () => {
  const r = flow(['new', 'milestone', file(BODY), '--dry-run', '--repo', 'o/r']);
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /names template work-item, not milestone.*remedy: node flow.html new work-item/);
});

test('R4.a: with the real checks, a design pushed without its Design chapter is refused by name', needsChecks, () => {
  const template = require('../src/template/index.js');
  const cut = BODY.slice(0, BODY.indexOf('## Design'));
  assert.deepStrictEqual(template.gaps(BODY, 'wait-output'), []);
  assert.ok(template.gaps(cut, 'wait-input').some((g) => g.includes('"Design" is missing')));
  assert.deepStrictEqual(template.gaps(cut, 'backlog'), []);
});
