// Whether the base holds the work of a card (src/node/runner/held.js), on real git: branches, packages that hold other merges, and
// work that a merge or a commit took out again. test/rehearsal.test.js runs the same through the whole tool.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const held = require('../src/node/runner/held.js');
const { tmp } = require('./tmp.js');

function repo() {
  const dir = tmp();
  const run = (args) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const tip = () => run(['rev-parse', 'HEAD']);
  // A commit that writes these files; a file with the text null goes.
  const commit = (says, files) => {
    for (const [f, text] of Object.entries(files)) {
      const at = path.join(dir, f);
      if (text === null) fs.rmSync(at); else { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, `${text}\n`); }
    }
    run(['add', '-A']);
    run(['commit', '-q', '-m', says]);
    return tip();
  };
  // A merge of `from` into the branch that is out; `without`: files that its author left out.
  const merge = (says, from, without = []) => {
    run(['merge', '-q', '--no-ff', '--no-commit', from]);
    if (without.length) run(['rm', '-q', '-f', ...without]);
    run(['commit', '-q', '-m', says]);
    return tip();
  };
  const on = (branch, from) => run(['checkout', '-q', ...(from ? ['-b', branch, from] : [branch])]);
  run(['init', '-q', '-b', 'main']);
  commit('Start', { 'src/old.js': 'old', 'README.md': 'x' });
  return { run, commit, merge, on };
}
const CARD = { number: 7, id: 'ER1.7', where: ['src/seven/', 'src/old.js'] };
const look = (r, card = CARD) => held.named(r.run, 'main', card);
// The card's branch, merged into main: two files of its `where`, a test outside it, and a change of an old file.
const FILES = { 'src/seven/a.js': 'a', 'src/seven/b.js': 'b', 'test/seven.test.js': 't', 'src/old.js': 'new' };
function built() {
  const r = repo();
  r.on('work', 'main');
  r.commit('ER1.7: it counts', FILES);
  r.on('main');
  r.merge('Merge ER1.7 into the package', 'work');
  return r;
}

test('R5.o: a branch that came in deep in a package, by a merge inside it, is held; taken out again it is not', () => {
  const r = repo();
  r.on('work', 'main');
  const done = r.commit('Count', { 'src/seven/a.js': 'a' });
  r.on('package', 'main');
  r.commit('Before', { 'x.js': 'x' });
  const inner = r.merge('Merge the count', 'work');
  r.commit('After', { 'y.js': 'y' });
  r.on('main');
  r.commit('Main goes on', { 'z.js': 'z' });
  r.merge('Merge the package', 'package');
  assert.deepStrictEqual(held.branch(r.run, 'main', done), { held: `its commit ${done.slice(0, 7)} is in it` });
  r.run(['revert', '--no-edit', '-m', '1', inner]);
  assert.match(held.branch(r.run, 'main', done).look, /it was taken out again: src\/seven\/a\.js is as it was before/);
});

test('R5.o: a commit that names the card is a proof while what the card added is in the base, also when it was changed since', () => {
  const r = built();
  assert.match(look(r).held, /^commit \w{7} names the card and changes /);
  r.commit('Tidy', { 'src/seven/a.js': 'a2', 'test/seven.test.js': 't2' });
  assert.match(look(r).held, /names the card/);
});

test('R5.o: a merge that left out what the card added is no purpose, also where that merge names the card: the tool says what is missing', () => {
  const r = built();
  r.on('other', 'main~1');
  r.commit('Another way', { 'src/other.js': 'o' });
  r.merge('Merge the other way\n\nThe counts of ER1.7 are not in it.', 'main', ['src/seven/a.js', 'test/seven.test.js']);
  r.on('main');
  r.run(['merge', '-q', '--ff-only', 'other']);
  assert.match(look(r).look, /^commit \w{7} names the card, and the base lacks what the card added: src\/seven\/a\.js, test\/seven\.test\.js \(left out by the merge \w{7}: "Merge the other way"\)$/);
  assert.strictEqual(look(r).out, true);
});

test('R5.o: a later commit that took one file of the card out on purpose leaves it held; one that took the card out does not', () => {
  const r = built();
  r.commit('The two counts are one', { 'src/seven/b.js': null, 'test/seven.test.js': null });
  assert.match(look(r).held, /names the card/);
  r.commit('Take ER1.7 out', { 'src/seven/a.js': null });
  assert.match(look(r).look, /the base lacks what the card added: src\/seven\/a\.js \(taken out by \w{7}: "Take ER1\.7 out"\)/);
  const all = built();
  all.commit('A new way', { 'src/seven/a.js': null, 'src/seven/b.js': null, 'test/seven.test.js': null, 'src/old.js': 'old' });
  assert.match(look(all).look, /it was taken out again: src\/old\.js is as it was before/);
});

test('R5.o: a merge of the base into the branch of the card brings the work of others, not of the card', () => {
  const r = repo();
  r.on('work', 'main');
  r.commit('ER1.7: it counts', { 'src/seven/a.js': 'a' });
  r.on('main');
  r.commit('Somebody else', { 'src/seven/c.js': 'c' });
  r.on('work');
  r.merge('Merge main into work/ER1.7', 'main');
  r.on('main');
  r.merge('A package', 'work');
  r.on('other', 'main');
  r.commit('Else', { 'e.js': 'e' });
  r.on('main');
  r.merge('Merge the other way', 'other', ['src/seven/c.js']);
  assert.match(look(r).held, /names the card and changes src\/seven\/a\.js$/);
});

test('R5.o: a file that the card took out first and put back later is none it added', () => {
  const r = repo();
  r.commit('ER1.7: move it', { 'src/old.js': null, 'src/seven/a.js': 'a' });
  r.commit('ER1.7: the old one stays', { 'src/old.js': 'old' });
  r.commit('Not needed any more', { 'src/old.js': null });
  assert.match(look(r).held, /names the card/);
});
