// What is private data in a text (SPEC R4.a), with the cases of SE's test (se/internal/private/private_test.go). All of it is
// made up; what has the form of a token is put together here, so that no scanner takes it for one.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { privateIn, clean } = require('../src/private.js');

const A1 = 'a1'.repeat(18);
const [PATH, MAIL, SECRET] = ['home path', 'email address', 'secret'];

test('R4.a: each kind of private data is found, and the answer never holds it', () => {
  const cases = [
    [PATH, 'see C:\\Users\\|jroe|\\x.txt'], [PATH, 'see c:/users/|jroe|/x.txt'], [PATH, 'see /home/|jroe|/x'], [PATH, 'see /Users/|jroe|/y'],
    [PATH, 'ls /c/Users/|jroe|/x'], [PATH, 'ls /mnt/c/Users/|jroe|/x'], [PATH, 'PATH=/bin:/home/|jroe|/bin'],
    [PATH, 'cat ~/.claude/projects/-home-|jroe|-rig/x.jsonl'], [PATH, 'cat ~/.claude/projects/C--Users-|jroe|-rig/x.md'],
    [MAIL, 'mail |jane.roe' + '@mailbox.test| today'],
    [SECRET, "curl -H 'Authorization: Bearer |abc123def456ghi|'"], [SECRET, "curl -H 'X-Api-Key: |abc123def456ghi|'"],
    [SECRET, 'git clone https://x:|hunter22|@localhost/r.git'], [SECRET, 'curl -u jane:|hunter22| https://code.test'],
    [SECRET, 'deploy --token |hunter22abc|'], [SECRET, 'DB_PASSWORD=|hunter22| make'],
    [SECRET, `key |ghp_${A1}|`], [SECRET, `key |sk-${A1}|`], [SECRET, `|-----BEGIN PRIVATE ${'KEY-----'}\nabc\n-----END PRIVATE KEY-----|`],
  ];
  for (const [kind, marked] of cases) {
    const text = 'one\n' + marked.replace(/\|/g, '');
    assert.deepStrictEqual(privateIn(text), [{ line: 2, last: text.split('\n').length, kind }], text);
    assert.strictEqual(clean(text), 'one\n' + marked.replace(/\|[\s\S]*\|/, '…'));
    assert.deepStrictEqual(privateIn(clean(text)), [], 'a second look finds nothing: ' + clean(text));
  }
});

test('R4.a: placeholders, generic names, examples, services and versions are no private data', () => {
  for (const text of [
    'cd /home/user/SE', 'C:\\Users\\Public\\x', 'C:\\Users\\<name>\\x', '/home/$USER/x', '<name>@example.com', 'a@example.org', 'noreply@anthropic.com', 'noreply@some.host.test',
    'git@github.com:mb-89/SE.git', '12345+someone@users.noreply.github.com', 'see https://example.org/home/jroe/page', 'cat ~/.claude/projects/-home-user-SE/x.jsonl',
    "curl -H 'Authorization: Bearer $TOKEN'", 'deploy --token=${TOKEN}', 'docker run -u 1000:1000 x', 'A token names a session. The secret stays: it has a basic understanding.',
    'https://example.org:8080/a@b', 'item/raid@1.0.0', 'actions/checkout@v5', "require('@scope/name')", 'the finding settings.guard.why-missing@se.yaml#guard.shell', '',
  ]) assert.deepStrictEqual([privateIn(text), clean(text)], [[], text], text);
});

test('R4.a: a long line with no gap takes no long look', () => {
  const at = Date.now();
  for (const c of ['a', '-', '/', 'a.', 'key: ']) privateIn(c.repeat(65536 / c.length));
  assert.ok(Date.now() - at < 5000, `${Date.now() - at} ms`);
});
