// What the person reads of an issue, and how to write it (SPEC R4.a): the one text on it, for the worker, for whoever writes a new issue and for the second
// reader. The template names its parts (work-item.js `opening`, `builder`). Shared: runs in node and in the browser.
//   TEXT              the chapter of the worker's text
//   openingOf(body)   what stands before the line Outcome of the Overview, with the questions and choices: all that the person needs to decide
//   warnings(body)    what makes that hard to read, for the agent alone (the setting voice): it refuses nothing
'use strict';
const B = require('../body.js');
const { opening: [IS, CHANGES, DECIDE], builder: NOTES } = require('./work-item.js');

const TEXT = `## What the person reads

One person reads this on a phone. They did not follow the work, and they decide from these words alone: the title, the opening of the
Overview, each question under \`### Open points\` and each row of \`### Choices\`. Write these last, and for them. All the rest is
for agents, the tables of questions (O1, D1, M1) too: what the person must know of a row stands in the opening as well.

The Overview opens with three short paragraphs, before the line \`Outcome:\`:

- \`**${IS}**\` The thing, and what it is good for, as you would tell it to somebody who never heard of it.
- \`**${CHANGES}**\` What they will see, do or lose that is not so today, as a list. First where it does less than they
  asked for, or something else. Then what they meet on a usual day. More than five points are a sign of rare cases: those are for the builder.
- \`**${DECIDE}**\` What their yes does: it starts the build, puts the result in, or closes the issue. Then how many questions and choices follow, and which
  one matters most, but not what they say: they stand right below, and nobody reads a thing twice. A question waits for its own answer; a choice is
  accepted with the yes, or sent back on its line. None? "Nothing else to decide." Is the yes itself the only question, such as to close the issue? Then
  it is no row.

Then:

- Ask only what they alone can judge: what they want, what they would notice, what they pay or risk. The rest you decide. A question whose answer changes nothing yet
  is asked later. A price is money or time, no count of tokens.
- A question or a row is understood with nothing else open: what happens today, and what each option brings them, in their life and not in the code. Where a
  cell must name a file ("Why not you"), the other cells say it in their words.
- A row of \`### Choices\` stands there only where they would notice the difference, or could want the other option. Would they say
  "What does this mean?" or "I do not care"? Then it is no row: write it as a point of the list \`### ${NOTES}\` in the same
  chapter, with the other option and why. The builder and the second reader read it there. Two rows on one matter are one row,
  and more than three rows are a sign that some are not theirs.
- What they answered already is settled: do it, ask it no more, and make no row of it. A question of the issue as you got it that is settled, or was
  never theirs to judge, goes to \`### ${NOTES}\`. You do less than they asked for, or had to guess what a short answer means? That is a
  row: what they said, and what they get now.
- A point that somebody else must act on (\`mechanism\`, \`access\`, \`design\`) stays an open point: the integrator finds it there.
- You want something of them, or name a risk? Say what they do, when, and how long it takes; or what happens then, and where they see it.
  Never ask them to remember or to watch something: that is work for an agent. A number that costs them stands there, such as how often they are asked.
- None of this in what they read: commits, branches, files, names in the code, tests; the number of another issue without what it is; what was
  tried, who said yes when, and how careful you were. It goes under \`### ${NOTES}\`, or away.
- Say each fact once. Short sentences, everyday words, and no "it" where two things could be meant. A word that only this project knows
  gets its meaning, or goes.

A row that failed: "Merge one fixed commit, 8430be4f: b8cdf1c99 with the two repairs for Windows". The person asked: "What does
this mean?" It is a point under \`### ${NOTES}\`. A row from the same issue that they can judge: "For now you say yes to a release in a terminal
that you opened yourself, and not in the chat" instead of "A yes in the chat, as you asked", because "today a version with red tests could
get out that way".

In a build the Implementation opens the same way, with the result: what is there now, where it differs from what they said yes to, and what
they decide.

`;

// The text of a chapter before its first table, heading or fixed line.
function openOf(body, name) {
  const lines = B.lines(B.withoutFooter(body)), out = [];
  let on = false;
  for (const l of lines) {
    if (l.level === 2) { if (on) break; on = B.same(l.name, name); continue; }
    if (!on) continue;
    if (l.level || l.row || /^(?:Outcome|Bottom line):/.test(l.text.trim())) break;
    out.push(l.text);
  }
  return out.join('\n').trim();
}

// A row as the person sees it: [what it is called, its text].
function rowsOf(body) {
  const { workItem } = require('./checks.js');
  return Object.values(workItem(body).chapters).flatMap((c) => c.points)
    .filter((p) => p.shape === 'choices' || (p.shape === 'open points' && p.needs === 'decision'))
    .map((p) => [`${p.shape === 'choices' ? 'choice' : 'question'} ${p.id}`, (p.shape === 'choices' ? [p.text, p.instead, p.why] : [p.text, p.problem, p.whyNot, p.proposal]).filter(Boolean)]);
}

const openingOf = (body) => [openOf(body, 'Overview'), ...rowsOf(body).map(([name, cells]) => `${name}: ${cells.join(' | ')}`)].filter(Boolean).join('\n\n');

const HASH = /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/;
const PATH = /`[^`\s]*\/[^`\s]*`|(?:[\w.-]+\/)+[\w-]+\.[a-z]\w{0,4}\b|(?:\.?[\w-]+\/){2,}/;
// The number of the prose rules of SE.
const LONG = 25;
const plain = (t) => t.replace(/https?:\/\/\S+/g, '');
const sentences = (t) => t.replace(/\*\*/g, '').split(/(?<=[.!?:])\s+|\n\s*(?:[-*]|\d+\.)\s+|\n{2,}/).map((s) => s.trim()).filter(Boolean);

function warnings(body) {
  const { workItem, isWorkItem } = require('./checks.js');
  if (!isWorkItem(body)) return [];
  const { chapters } = workItem(body), out = [];
  const at = chapters.Implementation ? ['Overview', 'Implementation'] : ['Overview'];
  const parts = at.filter((n) => chapters[n]).map((n) => [`the opening of ${n}`, [openOf(body, n)]]);
  for (const [where, [text]] of parts) {
    const none = [IS, CHANGES, DECIDE].filter((x) => !text.includes(`**${x}**`));
    if (none.length) out.push(`${where} lacks ${none.map((x) => `"**${x}**"`).join(', ')}: the person reads these first`);
  }
  for (const [where, cells] of [...parts, ...rowsOf(body)]) {
    const text = plain(cells.join('\n\n'));
    const found = [[HASH, 'a commit'], [PATH, 'a path or a branch']].map(([re, is]) => [re.exec(text), is]).filter(([m]) => m).map(([m, is]) => `${is} (${m[0].replace(/`/g, '')})`);
    if (found.length) out.push(`${where} names ${found.join(' and ')}: the person can do nothing with it; remedy: say what it means for them, or write it under ### ${NOTES}`);
    const long = sentences(text).filter((s) => s.split(/\s+/).length > LONG);
    if (long.length) out.push(`${where} has ${long.length} sentence(s) of more than ${LONG} words, the first is "${long[0].split(/\s+/).slice(0, 8).join(' ')} ..."; remedy: split it`);
  }
  return out;
}

module.exports = { TEXT, openingOf, warnings };
