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
module.exports = (body, ...remarks) => {
  const since = remarks.length ? `- **Since your answer:**\n${remarks.map((r) => `  - "${r.replace(/"/g, "'")}": it is done.\n`).join('')}` : '';
  const at = body.search(/^## (?:Overview|Design)\b/m);
  const text = /^## Story$/m.test(body) ? body.replace(/(^## Story\n[^]*?)(\n## )/m, `$1${since}$2`) : body.slice(0, at) + STORY + since + '\n' + body.slice(at);
  return text.replace(/^(\| OP\d+ \|.*\| decision \|[^|]*\|)([^|]*?)\s*\|(\s*)\|$/gm, (all, a, proposal, d) => (proposal.includes('Yes:') ? all : `${a}${proposal}${FOLLOWS} |${d}|`));
};
