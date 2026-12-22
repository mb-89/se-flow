// The README names only what the tool has (SPEC R1.d, R8.a): its commands, settings, roles, workflows, labels and the
// secrets and variables the workflows read. A rename in the tool fails here, so the docs cannot drift.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const def = require('../flow.json');
const settings = require('../src/settings.js');
const workflows = require('../src/node/runner/workflows.js');
const setup = require('../src/node/runner/setup.js');
const parts = require('../src/parts.js');
const BUILT = require('./built.js');

const README = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
const codes = [...README.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]);

test('R8.a: every command the README runs is a command of the tool', () => {
  // The commands of the built file, from its manifest (the loader contract).
  const manifest = JSON.parse(require('node:child_process').execFileSync(process.execPath, [BUILT, 'manifest'], { encoding: 'utf8' }));
  const known = new Set(manifest.commands.map((c) => c.name).concat(['help']));
  const used = new Set();
  for (const m of README.matchAll(/node flow\.html ([a-z][a-z-]*)/g)) used.add(m[1]);
  // A command named on its own after a node flow.html one, as `send-back <card>`.
  for (const c of codes) { const m = /^([a-z][a-z-]*) <card>/.exec(c); if (m) used.add(m[1]); }
  assert.ok(used.size >= 10, 'the README runs the tool: ' + [...used]);
  for (const c of used) assert.ok(known.has(c), `the README names the command "${c}"; the tool has ${[...known].join(', ')}`);
});

test('R8.a: every setting, role and workflow the README names exists', () => {
  const ids = new Set(settings.all().map((s) => s.id));
  const named = codes.filter((c) => /^[a-z]+(_[a-z]+)+$/.test(c));
  assert.ok(named.length >= 5, 'settings named: ' + named);
  for (const id of named) assert.ok(ids.has(id), `the README names the setting "${id}"; node flow.html settings has no such one`);
  // The roles: those `how <role>` lists in the README, and each `how <role>` it runs.
  const roles = [...README.matchAll(/how ([a-z-]+)`/g)].map((m) => m[1]).concat(((/\(`person`[^)]*\)/.exec(README) || [''])[0].match(/`([a-z-]+)`/g) || []).map((x) => x.slice(1, -1)));
  assert.ok(roles.length >= 6, 'roles named: ' + roles);
  for (const r of roles) assert.ok(def.roles[r], `the README names the role ${r}; flow.json has no such role`);
  const files = new Set(Object.values(workflows.WORKFLOWS).flatMap((w) => [w.file, w.name]));
  for (const c of codes) {
    const w = /^(?:\.github\/workflows\/)?(flow-[a-z]+)(\.yml)?$/.exec(c);
    if (w) assert.ok(files.has(w[1] + (w[2] || '')) || files.has(w[1]), `the README names the workflow ${c}; setup writes ${[...files].join(', ')}`);
  }
  for (const f of setup.OLD_WORKFLOWS.slice(0, 1)) assert.ok(README.includes(f), 'the old workflows setup names: ' + f);
});

test('R8.a: every label, secret and variable the README names is one the tool uses', () => {
  const labels = new Set(parts.labelsOf().map((l) => l.name));
  for (const c of codes.filter((x) => /^se:[a-z-]+$/.test(x))) assert.ok(labels.has(c), `the README names the label ${c}; flow.json has no such one`);
  const texts = Object.keys(workflows.WORKFLOWS).map((k) => workflows[k]()).join('\n') + fs.readFileSync(path.join(__dirname, '..', 'src', 'node', 'runner', 'setup.js'), 'utf8');
  const secrets = codes.filter((c) => /^[A-Z][A-Z0-9_]{6,}$/.test(c));
  assert.ok(secrets.length >= 3, 'secrets named: ' + secrets);
  for (const s of secrets) assert.ok(texts.includes(s), `the README names ${s}; neither the workflows nor setup read it`);
});
