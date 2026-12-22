// Records a repository's open cards as a fixture: every request github.js makes, with GitHub's answer.
// Run: GH_TOKEN=... node test/fixtures/record.js mb-89/SE test/fixtures/se.json
// Then SE's runner's first card on it: python3 test/fixtures/se_first.py <SE checkout>/tools test/fixtures/se.json
// Without a repository it does nothing: `node --test` runs every file under test/.
const fs = require('fs');
const github = require('../../src/node/github.js');

const [repo, out] = process.argv.slice(2);
if (repo && out) {
  const into = { repo, recorded: new Date().toISOString() };
  github.read(repo, github.recording(github.restApi(require('../../src/node/token.js').need()), into)).then(() => {
    fs.writeFileSync(out, JSON.stringify(into, null, 1) + '\n');
    console.log(`${out}: ${Object.keys(into.responses).length} answers`);
  }, (e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
