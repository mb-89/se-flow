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
    [SECRET, 'authorization: |dXNlcjpodW50ZXIy|'], [SECRET, 'sent Bearer |abc123def456ghi| to it'], [SECRET, 'password: |hunter22hunter|'], [SECRET, 'api_key=|hunter-two|'], [SECRET, 'deploy -token |hunter22abc|'],
    [SECRET, 'password=|Xk9(mQ2zz|'], [SECRET, 'token=|abc.def123xyz|'], [SECRET, 'secret=|/9jabc123+def|'],
    ...['ghp_', 'github_pat_', 'glpat-', 'xoxb-', 'npm_', 'hf_', 'sk-', 'sk-ant-api03-'].map((x) => [SECRET, `key |${x}${A1}|`]), [SECRET, `key |AK${'IA'}${'A1'.repeat(8)}|`], [SECRET, `key |AI${'za'}${A1}|`], [SECRET, `key |ey${'J'}${A1}.${A1}.${A1}|`], [SECRET, `|-----BEGIN PRIVATE ${'KEY-----'}\nabc\n-----END PRIVATE KEY-----|`],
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

// What stopped a hand-in for nothing: each is from a card or from the code of this repository.
test('R4.a: code, a regular expression, a word with a hyphen and the user of a machine that builds are no private data', () => {
  for (const text of [
    "sorts: [{ key: lead[0].key, dir: 'asc' }]", 'assert.ok(/ACTIONS_ID_TOKEN_REQUEST_TOKEN=/.test(said))', 'assert.match(got, /ANTHROPIC_API_KEY=fake[\\s\\S]*ANTHROPIC_API_KEY=fake/, 1)', 'token=os.environ.get("X")', 'token=process.env.TOKEN',
    'a 16-token request before the claim', 'https://x@github.com/mb-89/SE/', "{ Authorization: 'Bearer proxy-injected' }", "headers.authorization, 'Bearer sk-ant-oat01-1'", "{ access_token: 'sk-ant-oat01-x' }", 'cd /home/runner/work', 'HOME=/home/dev',
  ]) assert.deepStrictEqual(privateIn(text), [], text);
});

test('R4.a: no text of the recorded plan, about 290 real cards with their comments, is stopped', () => {
  const { gunzipSync } = require('node:zlib');
  const texts = [];
  JSON.parse(gunzipSync(require('node:fs').readFileSync(require('node:path').join(__dirname, 'fixtures', 'se-recorded.json.gz'))), (k, v) => { if (k === 'body' && v) texts.push(v); });
  assert.ok(texts.length > 290);
  assert.deepStrictEqual(texts.filter((t) => privateIn(t).length).map((t) => t.slice(0, 80)), []);
});

test('R4.a: a long line with no gap takes no long look', () => {
  const at = Date.now();
  for (const c of ['a', '-', '/', 'a.', 'key: ']) privateIn(c.repeat(65536 / c.length));
  assert.ok(Date.now() - at < 5000, `${Date.now() - at} ms`);
});
