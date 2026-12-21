// The settings (SPEC R9.c) and the small YAML reader.
const test = require('node:test');
const assert = require('node:assert');
const def = require('../flow.json');
const settings = require('../src/settings.js');
const yaml = require('../src/yaml.js');

test('R9.c: the defaults come from flow.json; the order weights are its terms', () => {
  const s = settings.fromFiles({});
  for (const x of def.settings) if (x.id !== 'order') assert.strictEqual(s.values[x.id], x.value);
  assert.deepStrictEqual(s.values.order.work, { behind: 3, frontier: 6, build: 8, rework: 6 });
  assert.deepStrictEqual(s.values.order.review, { behind: 3, frontier: 6, output: 6 });
  assert.ok(Object.values(s.source).every((v) => v === 'default'));
});

test('R9.c: the project section of se.yaml is components.flow; the pin is no setting', () => {
  const s = settings.fromFiles({ 'se.yaml': 'name: SE\ncomponents:\n  flow:\n    source: github:mb-89/se-flow\n    version: 0.2.0\n    depth: 2\n    order:\n      work: { build: 10 }\n', 'flow.yaml': 'depth: 9\n' });
  assert.strictEqual(s.values.depth, 2);
  assert.strictEqual(s.source.depth, 'se.yaml components.flow');
  assert.strictEqual(s.values.order.work.build, 10);
  assert.strictEqual(s.values.order.work.behind, 3);
  assert.strictEqual(s.source.max_workers, 'default');
});

test('R9.c: without a section in se.yaml, flow.yaml is the section', () => {
  const s = settings.fromFiles({ 'se.yaml': 'name: other\n', 'flow.yaml': '# ours\nmax_workers: 5\nlease: 30 min\n' });
  assert.deepStrictEqual([s.values.max_workers, s.source.max_workers, s.values.lease], [5, 'flow.yaml', '30 min']);
  assert.strictEqual(settings.minutes(s.values.lease), 30);
  assert.strictEqual(settings.minutes('1 h'), 60);
});

test('R8.b: a setting that is unknown or of the wrong kind is refused with the remedy', () => {
  assert.throws(() => settings.fromFiles({ 'flow.yaml': 'dept: 2\n' }), /flow.yaml names the setting "dept"; expected one of .*depth.*; remedy:/);
  assert.throws(() => settings.fromFiles({ 'flow.yaml': 'depth: deep\n' }), /expected a number like the default 3; remedy:/);
  assert.throws(() => settings.fromFiles({ 'flow.yaml': 'lease: soon\n' }), /duration "soon" is not understood/);
  assert.throws(() => settings.fromFiles({ 'flow.yaml': 'order:\n  play: {}\n' }), /names the queue "play"/);
});

test('R9.c: the YAML reader reads maps, lists and scalars', () => {
  const doc = yaml.parse([
    'a: 1', 'b: "two # not a comment"', "c: 'it''s'", 'd: true', 'e: ~', 'f: [1, x, "y"]', 'g: {h: 1, i: [2]}',
    'list:', '  - one', '  - k: v', '    w: 2', '  - [3]', 'nested:', '  deeper:', '    leaf: 1.5  # comment', 'same:', '- x', '- y',
  ].join('\n'));
  assert.deepStrictEqual(doc, { a: 1, b: 'two # not a comment', c: "it's", d: true, e: null, f: [1, 'x', 'y'], g: { h: 1, i: [2] }, list: ['one', { k: 'v', w: 2 }, [3]], nested: { deeper: { leaf: 1.5 } }, same: ['x', 'y'] });
  assert.throws(() => yaml.parse('a: &x 1\n'), /anchor/);
  assert.throws(() => yaml.parse('a: 1\n    b: 2\n'), /indented more/);
});
