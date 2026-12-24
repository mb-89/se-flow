// SPEC R5.r: what the page sees of a repository's setup, and the steps it names, in order.
const test = require('node:test');
const assert = require('node:assert');
const { look, missing, steps, tokenUrl } = require('../src/page/repo-setup.js');
const parts = require('../src/parts.js');

const files = Object.values(parts.WORKFLOWS).map((w) => w.file);
const err = (status) => Object.assign(new Error('no'), { status });
// GitHub's answers: path below the repository -> data, or a status it refuses with.
const github = (over = {}) => {
  const all = Object.assign({
    '': { private: false, has_issues: true, default_branch: 'main' },
    '/contents/.github/workflows': files.concat('check.yml').map((name) => ({ name })),
    '/contents/.flow': [{ name: 'flow.html' }],
    '/labels?per_page=100': parts.labelsOf().map((l) => ({ name: l.name })),
    '/rules/branches/main': [{ type: 'pull_request' }, { type: 'required_status_checks' }],
  }, over);
  return async (path) => { const v = all[path]; if (v === undefined) throw err(404); if (typeof v === 'number') throw err(v); return v; };
};
const of = async (over, know) => { const f = await look(github(over)); return { f, s: Object.fromEntries(steps('acme/new', f, know).map((x) => [x.id, x])) }; };

test('R5.r: a repository that has everything: each step the page can see is done, the others are named as not seen', async () => {
  const { f, s } = await of();
  assert.deepStrictEqual(missing(f), []);
  assert.deepStrictEqual(Object.values(s).map((x) => x.id + ' ' + x.done), ['name true', 'token null', 'files true', 'labels true', 'actions null', 'secret null', 'rule true']);
  assert.match(s.secret.says.join(' '), /ANTHROPIC_API_KEY/);
  assert.strictEqual(s.secret.links[0].href, 'https://github.com/acme/new/settings/secrets/actions/new');
  assert.strictEqual(s.actions.links[0].href, 'https://github.com/acme/new/settings/actions');
});

test('R5.r: what is missing is named: workflows, the tool, labels; a rule is no part of it, for it may be left out', async () => {
  const { f, s } = await of({ '/contents/.github/workflows': files.slice(0, 2).map((name) => ({ name })), '/contents/.flow': 404, '/labels?per_page=100': [{ name: 'SE:Package' }], '/rules/branches/main': [] });
  // The mark of provisional work counts for nothing: with the setting off nobody needs it, and GitHub makes it at its first use.
  const n = parts.labelsOf().length - 2;
  assert.deepStrictEqual(missing(f), ['2 of 4 workflows', 'the file .flow/flow.html', n + ' labels']);
  assert.deepStrictEqual([s.files.done, s.labels.done, s.rule.done], [false, false, false]);
  assert.strictEqual(f.labels.length, n, 'GitHub sees no difference between capital and small letters in a label');
  assert.match(s.files.copy, /setup --write --repo acme\/new/);
  assert.ok(s.files.copy.includes(parts.DEV_URL));
});

test('R5.r, R9.h: a project that names the tool is as complete as one that holds it; half of that form is not', async () => {
  const tool = async (...all) => missing((await of({ '/contents/.flow': all.map((name) => ({ name })) })).f);
  assert.deepStrictEqual(await tool('setup.json', 'take.cjs', '.gitignore'), []);
  for (const half of [['setup.json'], ['take.cjs']]) assert.deepStrictEqual(await tool(...half), ['the file .flow/flow.html']);
});

test('R5.r: a project with more than a hundred labels is read to the end', async () => {
  const many = Array.from({ length: 100 }, (_, i) => ({ name: 'own ' + i }));
  const { f } = await of({ '/labels?per_page=100': many, '/labels?per_page=100&page=2': parts.labelsOf() });
  assert.deepStrictEqual(f.labels, []);
});

test('R5.r: a token that may not read the files: not seen is not missing, and it is said', async () => {
  const { f, s } = await of({ '': { private: true, has_issues: true, default_branch: 'main' }, '/contents/.github/workflows': 403, '/contents/.flow': 403, '/rules/branches/main': 403 }, { token: '…abcd' });
  assert.deepStrictEqual(missing(f), ['a right of the token to read its files']);
  assert.deepStrictEqual([s.token.done, s.files.done, s.rule.done], [true, null, null]);
  assert.match(s.token.says.join(' '), /…abcd/);
});

test('R5.r: a repository that no token reaches: the name and the token are to do, and nothing after them is judged', async () => {
  const { f, s } = await of({ '': 404 });
  assert.deepStrictEqual(Object.values(s).map((x) => x.done), [false, false, null, null, null, null, null]);
  assert.match(s.name.says.join(' '), /private.*token/);
  assert.deepStrictEqual(missing(f), []);
  await assert.rejects(of({ '': -1 }), (e) => e.status === -1, 'no network is no answer');
});

test('R5.r: issues that are switched off are a fault of the first step', async () => {
  const { f, s } = await of({ '': { private: false, has_issues: false, default_branch: 'main' } });
  assert.strictEqual(s.name.done, false);
  assert.strictEqual(s.name.links[0].href, 'https://github.com/acme/new/settings');
  assert.deepStrictEqual(missing(f)[0], 'the issues, which are off');
});

test('R5.r: the page for a new token is filled in with the rights the page needs and no more', () => {
  const q = (u) => Object.fromEntries(new URL(u).searchParams);
  const open = q(tokenUrl('acme/new', false)), hidden = q(tokenUrl('acme/new', true));
  assert.deepStrictEqual([open.target_name, open.issues, open.contents, open.expires_in], ['acme', 'write', undefined, '90']);
  assert.strictEqual(hidden.contents, 'read', 'a private repository shows its files only to a token with this right');
  assert.deepStrictEqual([open.actions, hidden.actions], [undefined, 'read'], 'R5.r: and its runs');
  assert.ok(q(tokenUrl('acme/' + 'n'.repeat(60), false)).name.length <= 40);
});

test('R5.r: a 403 that asks to wait is no missing right: the look ends with it', async () => {
  const waits = (e) => e.status === 403;
  for (const path of ['', '/labels?per_page=100']) await assert.rejects(look(github({ [path]: 403 }), waits), (e) => e.status === 403, path);
});
