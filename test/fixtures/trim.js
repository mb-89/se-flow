// Trims a recording to the fields the reader uses, and gzips it.
// Run: node test/fixtures/trim.js <in.json> <out.json.gz>. Without arguments it does nothing: `node --test` runs every
// file under test/.
const fs = require('fs');
const zlib = require('zlib');

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
const user = (u) => (u ? { login: u.login } : u);
const ISSUE = ['number', 'repository_url', 'title', 'state', 'body', 'comments', 'author_association', 'updated_at', 'issue_dependencies_summary', 'pull_request'];

function trimAnswer(key, a) {
  if (!Array.isArray(a)) return a;
  if (/\/dependencies\//.test(key)) return a.map((b) => pick(b, ['number', 'state', 'repository_url']));
  if (/\/comments\?/.test(key)) return a.map((c) => Object.assign(pick(c, ['id', 'body', 'author_association', 'created_at']), { user: user(c.user) }));
  return a.map((i) => Object.assign(pick(i, ISSUE), { labels: (i.labels || []).map((l) => ({ name: l.name })), user: user(i.user) }));
}

const [from, to] = process.argv.slice(2);
if (from && to) {
  const fx = JSON.parse(fs.readFileSync(from, 'utf8'));
  const out = Object.assign({}, fx, { trimmed: 'to the fields src/node/github.js reads', responses: {} });
  for (const [k, v] of Object.entries(fx.responses)) out.responses[k] = trimAnswer(k, v);
  fs.writeFileSync(to, zlib.gzipSync(JSON.stringify(out)));
  console.log(`${to}: ${fs.statSync(to).size} bytes`);
}
