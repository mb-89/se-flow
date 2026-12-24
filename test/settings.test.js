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
  assert.ok(Object.values(s.source).every((v) => v === 'default'));
});

test('R9.c: the project section of se.yaml is components.flow; the pin is no setting', () => {
  const s = settings.fromFiles({ 'se.yaml': 'name: SE\ncomponents:\n  flow:\n    source: github:mb-89/se-flow\n    version: 0.2.0\n    depth: 2\n    order:\n      work: { build: 10 }\n      review: { output: 2 }\n', 'flow.yaml': 'depth: 9\n' });
  assert.strictEqual(s.values.depth, 2);
  assert.strictEqual(s.source.depth, 'se.yaml components.flow');
  assert.strictEqual(s.values.order.work.build, 10);
  assert.strictEqual(s.values.order.work.behind, 3);
  assert.deepStrictEqual([s.retired, s.values.order.review], [['order.review'], undefined], 'the order of the person\'s queue has no weights');
  assert.strictEqual(s.source.max_workers, 'default');
});

test('R9.c: an entry in se.yaml that only pins the tool hides no flow.yaml; one with a setting beside the pin is the section', () => {
  const pin = 'components:\n  flow:\n    source: github:mb-89/se-flow\n    version: 1.0.0\n    sha256: abc\n';
  const of = (se) => { const { values, from } = settings.fromFiles({ 'se.yaml': se, 'flow.yaml': 'depth: 3\nmax_workers: 4\n' }); return [values.depth, values.max_workers, from]; };
  const plain = settings.fromFiles({}).values;
  assert.deepStrictEqual(of(pin), [3, 4, 'flow.yaml']);
  assert.deepStrictEqual(of(`${pin}    depth: 2\n`), [2, plain.max_workers, 'se.yaml components.flow']);
  assert.strictEqual(settings.fromFiles({ 'se.yaml': pin }).from, null, 'the pin alone, and no flow.yaml');
});

test('R9.c: without a section in se.yaml, flow.yaml is the section', () => {
  const s = settings.fromFiles({ 'se.yaml': 'name: other\n', 'flow.yaml': '# ours\nmax_workers: 5\nlease: 30 min\n' });
  assert.deepStrictEqual([s.values.max_workers, s.source.max_workers, s.retired], [5, 'flow.yaml', ['lease']]);
});

test('R8.b: a setting that is unknown or of the wrong kind is refused with the remedy', () => {
  assert.throws(() => settings.fromFiles({ 'flow.yaml': 'dept: 2\n' }), /flow.yaml names the setting "dept"; expected one of .*depth.*; remedy:/);
  assert.throws(() => settings.fromFiles({ 'flow.yaml': 'depth: deep\n' }), /expected a number like the default 3; remedy:/);
  assert.throws(() => settings.fromFiles({ 'flow.yaml': 'order:\n  play: {}\n' }), /names the queue "play"/);
});

test('R8.b: a word that a setting does not know is refused with the words that it takes', () => {
  const read = (id, v) => settings.fromFiles({ 'flow.yaml': `${id}: "${v}"\n` }).values[id];
  for (const id of ['merge', 'red_tests', 'batch', 'bless_frees']) {
    assert.throws(() => read(id, 'maybe'), new RegExp(`the setting ${id} is "maybe"; expected on or off; remedy:`));
    assert.strictEqual(read(id, 'off'), 'off');
  }
  for (const id of ['by_rule', 'provisional']) {
    for (const v of ['maybe', 'src/ maybe', 'yes']) assert.throws(() => read(id, v), new RegExp(`the setting ${id} names "(maybe|yes)"; expected on, off, or paths and groups .*group:ER1.*; remedy:`));
    for (const v of ['on', 'off', '', '!src/api/ !group:ER1', 'docs/** README.md', 'group:ER1', '*.md']) assert.strictEqual(read(id, v), v);
  }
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

test('R2.f, R9.c: the deadline is that of the flow section, else SE\'s in each form it writes; the section in flow.yaml holds then too', () => {
  const se = (work) => `components:\n  se:\n    config:\n      work:\n${work}`;
  const read = (files) => { const s = settings.fromFiles(files); return [s.values.deadline, s.source.deadline, s.values.depth]; };
  const flow = 'depth: 7\n';
  for (const work of ['        plan.deadline: 2027-03-01\n', '        plan.deadline:\n          value: 2027-03-01\n          why: first delivery\n', '        plan:\n          deadline: "2027-03-01"\n', '        plan:\n          deadline:\n            value: 2027-03-01\n            why: x\n']) {
    assert.deepStrictEqual(read({ 'se.yaml': se(work), 'flow.yaml': flow }), ['2027-03-01', 'se.yaml plan.deadline', 7], work);
    assert.deepStrictEqual(read({ 'se.yaml': se(work), 'flow.yaml': `${flow}deadline: 2027-02-01\n` }), ['2027-02-01', 'flow.yaml', 7]);
  }
  assert.deepStrictEqual(read({ 'se.yaml': se('        plan.deadline: soon\n'), 'flow.yaml': flow }), ['soon', 'se.yaml plan.deadline', 7], 'only the projection speaks of it');
  assert.deepStrictEqual(read({ 'se.yaml': 'project:\n  name: x\n', 'flow.yaml': flow }), ['', 'default', 7]);
});
