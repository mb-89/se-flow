// What is private data in a text (SPEC R4.a), with the cases of SE's tests (se/internal/private/private_test.go and invented_test.go). All of it
// is made up; the signs of the tokens are random and nobody holds them. Each is put together here, so that no scanner takes it for a real one.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { gunzipSync } = require('node:zlib');
const fs = require('node:fs');
const path = require('node:path');
const { privateIn, clean } = require('../src/private.js');

const MIXED = 'q7Zt2LmXv9KcR4sWb1Ny' + 'E8uHd3PfJ6Ga5TkQ';
const HEX = '9f3c71e0b8a45d26' + 'c07e18fb5a92d364';
const [BEGIN, END] = ['BEGIN', 'END'].map((x) => `-----${x} RSA PRIVATE ` + 'KEY-----');
const AT = '@' + 'corp.net';

// |…| is what goes.
test('R4.a: each kind of private data is found, and the answer never holds it', () => {
  const cases = {
    'home path': ['see C:\\Users\\|jroe|\\x.txt', 'see c:/users/|jroe|/x.txt', 'see /home/|jroe|/x', 'see /Users/|jroe|/y', 'ls /c/Users/|jroe|/x', 'ls /mnt/c/Users/|jroe|/x', 'PATH=/bin:/home/|jroe|/bin',
      'cat ~/.claude/projects/-home-|jroe|-rig/x.jsonl', 'cat ~/.claude/projects/C--Users-|jroe|-rig/x.md'],
    'email address': [`mail |jane.roe${AT}| today`, 'ask |j.roe' + '@mail.firm.local|', 'ask |j.roe' + '@firm.corp|'],
    'company host': ['clone from |rotor.ghe.com|/team/rig', 'push to https://|code.rotor.ghe.com|/x'],
    machine: ['open \\\\|krwlab07|\\share\\x'],
    secret: [
      // By its form.
      ...['ghp_', 'ghs_', 'github_pat_11A', 'npm_', 'hf_', 'sk-', 'sk-ant-api03-'].map((x) => `key |${x}${MIXED}|`), `key |glpat-${MIXED.slice(0, 20)}|`, `key |xoxb-${'2718281828'}-${MIXED.slice(0, 24)}|`, `key |sk-${HEX}|`,
      ...['AK', 'AS'].map((x) => `key |${x}IA${'QZ7M2XW9KD4RTB6P'}|`), `key |AIza${MIXED.slice(0, 33)}_a|`, `key |AIzaa_${MIXED.slice(0, 33)}|`, `key |eyJ${'hbGciOiJIUzI1NiJ9'}.eyJ${'zdWIiOiI0MiJ9'}.Zk4Lw8TnQb1V-a|`, `|${BEGIN}\n${MIXED}${MIXED.slice(0, 20)}\n${END}|`,
      // By its place.
      `Authorization: Bearer |${MIXED}|`, `X-Api-Key: |${MIXED}|`, `TOKEN=|${MIXED}| make`, `x --token |${MIXED}|`, `token: |${HEX}|`, "curl -H 'Authorization: Bearer |abc123def456ghi|'", 'X-Api-Key: |abd123dff456gkk|',
      'DB_PASSWORD=|hunter22| make', 'password=|swordfish|', 'token=|abc.def123xyz|', 'deploy --token |hunter22abc|', 'x --password |hunter22|', 'git clone https://jroe:|hunter22|@git.corp.net/r', 'curl -u jroe:|hunter22| https://code.test',
    ],
  };
  for (const [kind, list] of Object.entries(cases)) for (const marked of list) {
    const text = 'one\n' + marked.replace(/\|/g, '');
    assert.deepStrictEqual(privateIn(text), [{ line: 2, last: text.split('\n').length, kind }], text);
    assert.strictEqual(clean(text), 'one\n' + marked.replace(/\|[\s\S]*\|/, '…'));
    assert.deepStrictEqual(privateIn(clean(text)), [], 'a second look finds nothing: ' + clean(text));
  }
});

// How a person or an agent writes a secret into a text: Markdown around it, a table, a sentence, German.
test('R4.a: a secret is found behind the marks of Markdown, in a table and in a sentence; and by each form that a service gives its keys', () => {
  const R = MIXED.slice(0, 32);
  const long = MIXED + MIXED.slice(3, 30);
  for (const text of [
    `token: \`${R}\``, `\`token\`: \`${R}\``, `**Token:** ${R}`, `Token: **${R}**`, `| token | ${R} |`, `| Token | \`${R}\` |`, `api_key = "${R}"`, `the token is ${R}`, `token ${R}`, `client_secret: ${R}`, `"client_secret": "${R}"`, `aws_secret_access_key = ${long}`,
    `key: \`${R}\``, `API key: ${R}`, `Authorization: \`Bearer ${R}\``,
    'password: Som' + 'mer2026!', 'password = Som' + 'mer2026!', 'password: "Som' + 'mer2026!"', '**Password:** Som' + 'mer2026!', '| password | Som' + 'mer2026! |', 'Pass' + 'wort: Som' + 'mer2026!', 'Das Passwort ist Som' + 'mer2026!', 'Kennwort: `hun' + 'ter22`', 'pw: Som' + 'mer2026!!', 'curl -u jroe:sword' + 'fish https://code.test',
    `sk_${'live'}_${R.slice(0, 24)}`, `rk_${'live'}_${R.slice(0, 24)}`, `SG.${R.slice(0, 22)}.${long.slice(0, 43)}`, `dckr_${'pat'}_${R.slice(0, 27)}`, `GOCSPX${'-'}${R.slice(0, 28)}`, `ya29${'.'}${long}`, `AccountKey=${long}==`, `https://x.blob.test/a?sv=2022&sig=${long}%3D`, `SharedAccessSignature sig=${long}`,
    `https://hooks.slack.com/${'services'}/T0AB12CD3/B0AB12CD3/${R.slice(0, 24)}`, `https://discord.com/api/${'webhooks'}/123456789012345678/${long}`, `12345678${'90'}:AAH${R}`, `-----${'BEGIN'} PGP PRIVATE KEY ${'BLOCK'}-----\n${long}`,
  ]) {
    assert.deepStrictEqual(privateIn(text).map((p) => p.kind), ['secret'], text);
    assert.ok(!clean(text).includes(R.slice(0, 20)) && !/mer2026|ter22|fish/.test(clean(text)), clean(text));
    assert.deepStrictEqual(privateIn(clean(text)), [], clean(text));
  }
  for (const [text, kind] of [['max@m\u00fcller.de', 'email address'], ['j\u00f6rg.m\u00fcller' + '@firma.de', 'email address'], ['ask m' + '@firma.de.', 'email address'], ['/home/m\u00fcller/x', 'home path']]) assert.deepStrictEqual(privateIn(text).map((p) => p.kind), [kind], text);
});

// A guard that stops for nothing teaches people to go around it.
test('R4.a: placeholders, generic names, services, invented values and code are no private data', () => {
  for (const text of [
    'cd /home/user/SE', 'C:\\Users\\Public\\x', 'C:\\Users\\<name>\\x', '/home/$USER/x', '<name>@example.com', 'a@example.org', 'noreply@anthropic.com', 'noreply@some.host.net', '\\\\localhost\\c$', 'cd /home/runner/work', 'HOME=/home/dev',
    'git@github.com:mb-89/SE.git', '12345+someone@users.noreply.github.com', 'see https://example.org/home/jroe/page', 'cat ~/.claude/projects/-home-user-SE/x.jsonl', 'cp a /home/p/x', 'C:\\Users\\u\\AppData', '/home/../etc/hosts', '/home/.se/modules',
    "curl -H 'Authorization: Bearer $TOKEN'", 'deploy --token=${TOKEN}', 'docker run -u 1000:1000 x', 'A token names a session. The secret stays: it has a basic understanding.', '',
    'mail jane.roe@mailbox.test or j@corp.invalid', 'jane@sub.example.net', 'git clone https://x@github.com/o/r', 'curl -d@body.json', '@slow\\n@pytest.mark.slow', 'the finding settings.guard.why-missing@se.yaml#guard.shell',
    'https://example.org:8080/a@b', 'item/raid@1.0.0', 'actions/checkout@v5', "require('@scope/name')",
    "sorts: [{ key: lead[0].key, dir: 'asc' }]", 'key: finding.tst-004', 'login(password=options.password)', 'get(url, token=access_token)', 'x(api_key=read_it(1))', 'Authorization: TPM2BData{', 'Secret: &oauth2.Token{', 'token=process.env.TOKEN',
    'assert.ok(/ACTIONS_ID_TOKEN_REQUEST_TOKEN=/.test(said))', 'token=/run/secrets/x', 'a single-token option', 'a 16-token request before the claim',
    `key: ${HEX}${HEX.slice(0, 8)}`, `the cache key: \`${HEX}${HEX}\``, 'cache key: node-22-linux-x64-abc', 'sort key: `rank2-then-number-asc`', 'key: `src/page/v2-list3.js`', 'Authorization: required', 'authorization: missing', 'token=undefined', 'token=missing', 'password=changeme', 'secret=inherit', 'secrets: inherit',
    'password: the value that the person types', 'the password is base64-encoded', 'the token is a 40-character text', '| secret | R4.a, R7.h |', '| password | PS2.11 |', "if (token === 'x1y2z3a4b5c6d7') x()", 'the token is missing', 'npm install --prefix "$TMP/pw" playwright@1.49.1', 'token `flow.tokens2026-list`',
    'docker run -u node:node x', 'chown --user root:wheel', '/home/ubuntu/x', '/home/claude/x', '/home/node/app', '/home/vscode/.cache', 'the page /home/settings', 'the route /home/dashboard shows it', 'GET /home/index.html', 'logo@2x.svg', 'icon@2x.png', 'support@github.com answers',
    'Authorization: Bearer ' + 'ab'.repeat(32), 'ghp_' + 'a1'.repeat(18), 'sk-' + 'x'.repeat(30) + '1', 'AKIA' + 'IOSFODNN7' + 'EXAMPLE', 'ghp_' + 'abcdefghijklmnopqrstuvwxyz0123456789', `${BEGIN}\nabc\n${END}`,
  ]) assert.deepStrictEqual([privateIn(text), clean(text)], [[], text], text);
});

test('R4.a: no text of the recorded plan, about 290 real cards with their comments, is stopped', () => {
  const texts = [];
  JSON.parse(gunzipSync(fs.readFileSync(path.join(__dirname, 'fixtures', 'se-recorded.json.gz'))), (k, v) => { if (k === 'body' && v) texts.push(v); });
  assert.ok(texts.length > 290);
  assert.deepStrictEqual(texts.filter((t) => privateIn(t).length).map((t) => t.slice(0, 80)), []);
});

test('R4.a: a long line with no gap takes no long look', () => {
  const at = Date.now();
  for (const c of ['a', '-', '/', 'a.', 'key: ', '\\\\', 'A1b', 'a-', 'key ', 'token `', 'password is ', '-u ', 'curl -u ', '|', ' ', '@', 'a@', '://:a', 'authorization: ', '-----BEGIN PRIVATE KEY-----']) privateIn(c.repeat(65536 / c.length));
  assert.ok(Date.now() - at < 5000, `${Date.now() - at} ms`);
});
