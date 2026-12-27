// The repositories at the top of the page (SPEC R5.q): what a person may type, and what the drop-down says of each one.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { page } = require('./page-el.js');
const { repoList, parseRepos, repoName } = require('../src/page/repo-list.js');

test('R5.q: a repository is owner/name, or an address on GitHub; anything else is none', () => {
  for (const t of ['acme/proj', ' acme/proj ', 'https://github.com/acme/proj', 'github.com/acme/proj.git', 'https://www.github.com/acme/proj/issues/3?x=1#y']) assert.strictEqual(repoName(t), 'acme/proj', t);
  for (const t of ['', null, 'proj', 'acme/', 'https://example.com/acme/proj', 'acme proj/x']) assert.strictEqual(repoName(t), '', String(t));
});

test('R5.q: the list has one repository for each line or comma, each once', () => {
  assert.deepStrictEqual(parseRepos('acme/proj\n acme/obs ,acme/proj\n\n'), ['acme/proj', 'acme/obs']);
  assert.deepStrictEqual(parseRepos(null), []);
});

// The drop-down over { repository: its status }. did: what the person set off.
function box(all) {
  const p = page(), did = [];
  p.document.body.append(p.el('details', { id: 'where' }, p.el('summary', {}), p.el('ul', { class: 'conns' }), p.el('p', { class: 'said' }), p.el('button', { 'data-act': 'add' })));
  const list = repoList({ $: p.$, el: p.el, repos: () => Object.keys(all), status: (r) => all[r], label: (r) => r + ' · all iterations', remove: (r) => { did.push('remove ' + r); delete all[r]; }, add: () => did.push('add'), opened: () => did.push('opened') });
  list.draw();
  const where = p.$('#where');
  return { ...p, did, list, where, head: () => where.tell('summary')[0], reads: () => p.$('#where summary').getAttribute('aria-label') };
}
const ok = { state: 'ok', why: 'Read a moment ago.' };

test('R5.q: closed it says how many there are, and one green light where all is well', () => {
  const b = box({ 'acme/proj': ok, 'acme/obs': ok });
  assert.strictEqual(b.head(), '2 repos●');
  assert.strictEqual(b.reads(), '2 repositories: 2 green');
  assert.strictEqual(box({ 'acme/proj': ok }).reads(), '1 repository: 1 green');
  assert.strictEqual(box({}).reads(), '0 repositories');
});

test('R5.q: what is not green shows closed too, with its shape, its number and its word', () => {
  const b = box({ 'acme/a': ok, 'acme/b': { state: 'warn', why: 'x' }, 'acme/c': { state: 'warn', why: 'x' }, 'acme/d': { state: 'error', why: 'x' } });
  assert.strictEqual(b.head(), '4 repos▲ 2■ 1', 'the green one says nothing beside them');
  assert.strictEqual(b.reads(), '4 repositories: 1 green, 2 yellow, 1 red');
  assert.deepStrictEqual(b.where.querySelectorAll('.conn .light').map((x) => x.getAttribute('aria-label')), ['green', 'yellow', 'yellow', 'red']);
});

test('R5.q: open, each row says why it is not green, names each red run with its link, and offers what repairs it', async () => {
  let ran = 0;
  const b = box({ 'acme/proj': { state: 'warn', why: 'A run on main is red.', runs: [{ name: 'pages', href: 'https://github.com/acme/proj/actions/runs/1', says: 'red for 2 d.', task: 'Run it again.' }], note: 'One more was not read.' },
    'acme/obs': { state: 'error', why: 'GitHub refused the access.', fix: { text: 'See the token', href: 'https://github.com/settings' } }, 'acme/new': { state: 'warn', why: 'It has no labels.', fix: { text: 'Set it up', run: () => { ran += 1; } } } });
  const row = (r) => b.$(`[data-repo="acme/${r}"]`);
  assert.deepStrictEqual(row('proj').tell('.why'), ['A run on main is red.']);
  assert.deepStrictEqual(row('proj').tell('.run'), ['pages: red for 2 d. Run it again.', 'One more was not read.']);
  assert.strictEqual(row('proj').querySelector('.run a').getAttribute('href'), 'https://github.com/acme/proj/actions/runs/1');
  assert.strictEqual(row('obs').querySelector('a').getAttribute('href'), 'https://github.com/settings');
  b.where.open = true;
  row('new').querySelector('[data-act="fix"]').click();
  assert.deepStrictEqual([ran, b.where.open], [1, false], 'the way to the repair closes the list');
});

test('R5.q: Remove takes a repository off the list and says that its token stays', () => {
  const b = box({ 'acme/proj': ok, 'acme/obs': ok });
  b.$('[data-remove="acme/obs"]').click();
  b.list.draw();
  assert.deepStrictEqual(b.did, ['remove acme/obs']);
  assert.strictEqual(b.head(), '1 repo●');
  assert.match(b.where.tell('.said')[0], /^acme\/obs is off the list\. Its token stays/);
});

test('R5.q: a draw with nothing new leaves the button under the finger; a tap beside the list closes it', async () => {
  const all = { 'acme/proj': ok }, b = box(all), was = b.$('[data-remove="acme/proj"]');
  b.list.draw();
  assert.strictEqual(b.$('[data-remove="acme/proj"]'), was);
  all['acme/proj'] = { state: 'error', why: 'No answer.' };
  b.list.draw();
  assert.strictEqual(b.head(), '1 repo■ 1');
  b.$('#where summary').click();
  await new Promise(setImmediate);
  assert.deepStrictEqual([b.where.open, b.did], [true, ['opened']], 'a tap on it opens it, and the page looks around');
  b.document.body.click();
  assert.strictEqual(b.where.open, false);
});
