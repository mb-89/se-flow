// The text of a hand-in with what the person reads first (SPEC R4.j): its story, and what follows from each answer to its questions. The
// fixtures of SE have neither: they are the issues from before.
'use strict';
const STORY = `## Story

- **Effect:** You find the cause of an error by its number.
- **Today:** an error of the notes says what went wrong, and nothing leads you to the cause.
- **After:** each such error has a number, and a search for it gives the cause and the repair.
`;
const FOLLOWS = ' Yes: it is made so. No: a worker takes the other way.';
// remarks: what the person wrote with their last answer.
const told = (body, ...remarks) => {
  const since = remarks.length ? `- **Since your answer:**\n${remarks.map((r) => `  - "${r.replace(/"/g, "'")}": it is done.\n`).join('')}` : '';
  const at = body.search(/^## (?:Overview|Design)\b/m);
  const text = /^## Story$/m.test(body) ? body.replace(/(^## Story\n[^]*?)(\n## )/m, `$1${since}$2`) : body.slice(0, at) + STORY + since + '\n' + body.slice(at);
  return text.replace(/^(\| OP\d+ \|.*\| decision \|[^|]*\|)([^|]*?)\s*\|(\s*)\|$/gm, (all, a, proposal, d) => (proposal.includes('Yes:') ? all : `${a}${proposal}${FOLLOWS} |${d}|`));
};
module.exports = told;

// What the agent of a run does in the tests, as a shell command: it writes the card of `in` back, with each remark of the person taken up.
told.CARD = `node '${__filename}' .flow-runner/in "$OUT/card.md"`;
// `node --test` starts each file of this folder, with no such words: then there is nothing to do.
if (require.main === module && process.argv.length > 2) {
  const fs = require('node:fs');
  const [from, to] = process.argv.slice(2);
  const { of, remarks } = require('../src/template/story.js');
  const body = fs.readFileSync(`${from}/card.md`, 'utf8');
  const had = (of(body) || { since: [] }).since.map((x) => x.quote);
  const left = remarks(JSON.parse(fs.readFileSync(`${from}/comments.json`, 'utf8'))).map((r) => r.replace(/"/g, "'")).filter((r) => !had.includes(r));
  fs.writeFileSync(to, left.length ? told(body, ...left) : body);
}
