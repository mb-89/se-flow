// The labels that the page reads and writes (SPEC R1.a, R3.h): they come from flow.json, and each has one meaning.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const F = require('../src/definition.js');
const L = require('../src/page/labels.js');

test('R1.a: the page writes the first label of each state, and reads an older name as the same state', () => {
  for (const s of F.states) {
    assert.strictEqual(L.LABEL[s.id], s.labels[0], s.id);
    for (const old of s.labels.slice(1)) assert.strictEqual(L.OLD_NAMES[old], L.LABEL[s.id], old);
  }
  const names = Object.values(L.LABEL);
  assert.strictEqual(new Set(names).size, names.length, 'no two states have one label');
  assert.ok(!Object.keys(L.OLD_NAMES).some((old) => names.includes(old)), 'an old name is never written');
});

test('R5.a: what waits for the person are the states that the definition gives to a person, and no other', () => {
  assert.deepStrictEqual(L.PERSONS, F.states.filter((s) => s.person).map((s) => L.LABEL[s.id]));
  assert.ok(L.PERSONS.length > 0);
});

test('R1.a: the marks have the labels of the definition, and none of them is a state', () => {
  assert.deepStrictEqual([L.PARKED, L.URGENT, L.WITH_PERSON, L.PROVISIONAL], ['parked', 'urgent', 'with-person', 'provisional'].map((m) => F.marks[m].label));
  assert.deepStrictEqual([L.PACKAGE, L.MILESTONE], [F.github.card, F.github.milestone]);
  const all = [L.PARKED, L.URGENT, L.WITH_PERSON, L.PROVISIONAL, L.PACKAGE, L.MILESTONE, ...Object.values(L.LABEL)];
  assert.strictEqual(new Set(all).size, all.length);
});
