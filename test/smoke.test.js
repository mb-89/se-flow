// The file runs in node, and the build keeps the polyglot rules (SPEC R9.a, R9.b).
const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const flow = (...args) => spawnSync(process.execPath, [path.join(root, 'flow.html'), ...args], { encoding: 'utf8' });

test('R9.a: node runs flow.html; help names every command of flow.json', () => {
  const r = flow('help');
  assert.strictEqual(r.status, 0, r.stderr);
  for (const c of require('../flow.json').commands) assert.match(r.stdout, new RegExp(c.cmd.split(' ')[0]));
});

test('R1.d: flow gives the definition as it is', () => {
  const r = flow('flow');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(JSON.parse(r.stdout), require('../flow.json'));
});

test('an unknown command is refused with the remedy', () => {
  const r = flow('nope');
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /remedy: node flow.html help/);
});

test('R9.a: the file is a page and a script at once', () => {
  const s = fs.readFileSync(path.join(root, 'flow.html'), 'utf8');
  assert.ok(s.startsWith('<!--\n/*-->\n<!doctype html>'));
  assert.ok(s.trimEnd().endsWith('//-->'));
  const page = s.slice(0, s.indexOf('<!--*/'));
  assert.ok(!page.slice(10).includes('*/'), 'the page holds no */');
});
