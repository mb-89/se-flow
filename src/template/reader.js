// What the person reads of an issue, and how to write it (SPEC R4.a): the one text on it, for the worker, for whoever writes a new issue and for the second
// reader. The template names its parts (work-item.js `opening`, `builder`). Shared: runs in node and in the browser.
//   TEXT              the chapter of the worker's text
//   openOf(body, name)  how a chapter opens: its text before the first table, heading or fixed line; IS: how the first part of it starts
//   openingOf(body)   what stands before the line Outcome of the Overview, with the questions and choices: all that the person needs to decide
//   warnings(body)    what makes that hard to read, for the agent alone (the setting voice): it refuses nothing
'use strict';
const B = require('../body.js');
const { opening: [IS, CHANGES, DECIDE], builder: NOTES } = require('./work-item.js');

// One screen of a phone.
const SCREEN = 120;
const TEXT = `## What the person reads

**All of it fits on one screen of a phone: 80 to ${SCREEN} words, questions and choices included.** One person reads it who did not
follow the work, and says yes or no from these words alone: the title, the opening of the Overview, each question under \`### Open points\`
and each row of \`### Choices\`. More words only where each further question is truly theirs. Write it last, then cut it. All the rest is for
agents, the tables of questions (O1, D1, M1) too, and may be as long as the builder needs. \`check\` counts every word of it, the three labels and the cells too.
In a rework the title may change where it says nothing to them; write that in your report, for the title on GitHub is changed apart.

The Overview opens with three short paragraphs, before the line \`Outcome:\`:

- \`**${IS}**\` One or two sentences: the thing, and what it is good for, as you would tell it to somebody who never heard of it.
- \`**${CHANGES}**\` At most three points, one line each: what they will meet on a usual day that is not so today. What they
  asked for and do not get yet is one of them: "Not yet: ...; it comes next." So is what would make them angry to learn only later: a loss, a price, a risk that stays.
- \`**${DECIDE}**\` What their yes does in this very issue: does it start a build, and does the result come to them again? Is all of it built, and the yes puts
  it in? Does it close the issue? Then "Nothing else to decide.", or how many questions follow below.

What gets a row of its own, for they must answer it:

- A question that only they can judge: what they want, what they pay or risk. One sentence for each cell: what happens today, what each answer brings
  them in their life and not in the code, and your proposal. Its options may link to a picture: \`[See all three](https://...)\`. Not: a question whose answer changes nothing yet, and not the yes itself, such as whether to close the issue.
- A choice of yours that they could well want otherwise. Few issues have one.
- No row: what they answered already, also in a short answer that you had to read in one way (do it); what comes later (a line of "${CHANGES}"); and
  each choice of which they would say "What does this mean?" or "I do not care". Such a choice, and a question of the old text that is settled or was
  never theirs, or that is asked later, is a point of the list \`### ${NOTES}\` in the same chapter, with the other option and why. The builder and the second reader read it there.
- A point that somebody else must act on (\`mechanism\`, \`access\`, \`design\`) stays an open point: the integrator finds it there. Only the cell "Why not you" names the file.

How it reads:

- Short is not smooth. Each sentence is true as it stands: a promise with an exception names the exception ("unless SE is down"), or promises less. You read
  their words in one way, and another way is possible? Half a line says so: "I read your answer as ...". A question that you leave for later is not
  settled: "Not yet: ...; you are asked then."
- One matter stands in one place. What a row says, the opening does not say.
- Short sentences and everyday words. A word that only this project knows gets its meaning, or goes. A price is money or time; where nobody
  knows how much, say what for: "each result costs one more agent that reads it".
- None of this: commits, branches, files, names in the code, tests, the number of another issue without what it is; what was tried, who said yes
  when, how careful you were; what they shall remember or watch: see that an agent or the tool does it. Can none, it is one of the three points, with what goes wrong else.

A row that failed: "Merge one fixed commit, 8430be4f: b8cdf1c99 with the two repairs for Windows". The person asked: "What does this mean?" It is a
point under \`### ${NOTES}\`. An opening that holds, of an issue on a page: "**${IS}** The list of your issues gets a search field. **${CHANGES}** You type a word
and see only the issues that have it. Not yet: a search over several projects; it comes next. **${DECIDE}** Your yes starts the build. Nothing else to decide."

In a build the Implementation opens the same way, with the result: what is there now, where it differs from what they said yes to, and what
their yes does. It says all of it itself: the page shows this opening and folds the Overview, so "as in the Overview" shows them nothing.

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
  return out.join('\n').replace(/<!--[^]*?--\>/g, '').trim();
}

// A row as the person sees it: [what it is called, its text].
function rowsOf(body) {
  const { workItem } = require('./checks.js');
  return Object.values(workItem(body).chapters).flatMap((c) => c.points)
    .filter((p) => p.shape === 'choices' || (p.shape === 'open points' && p.needs === 'decision'))
    .map((p) => [`${p.shape === 'choices' ? 'choice' : 'question'} ${p.id}`, (p.shape === 'choices' ? [p.text, p.instead, p.why] : [p.text, p.problem, p.whyNot, p.proposal]).filter(Boolean)]);
}

// Whether the opening of a result sends the person to another place for what they decide: the page folds that place.
const pointsAway = (text) => /\b(?:overview|above|opening)\b/i.test(text.split(`**${DECIDE}**`)[1] || '');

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
  if (parts[1] && pointsAway(parts[1][1][0])) out.push(`${parts[1][0]} sends the person to another place for what they decide, and the page folds that place; remedy: say it there itself`);
  for (const [where, cells] of [...parts, ...rowsOf(body)]) {
    const text = plain(cells.join('\n\n'));
    const found = [[HASH, 'a commit'], [PATH, 'a path or a branch']].map(([re, is]) => [re.exec(text), is]).filter(([m]) => m).map(([m, is]) => `${is} (${m[0].replace(/`/g, '')})`);
    if (found.length) out.push(`${where} names ${found.join(' and ')}: the person can do nothing with it; remedy: say what it means for them, or write it under ### ${NOTES}`);
    const long = sentences(text).filter((s) => s.split(/\s+/).length > LONG);
    if (long.length) out.push(`${where} has ${long.length} sentence(s) of more than ${LONG} words, the first is "${long[0].split(/\s+/).slice(0, 8).join(' ')} ..."; remedy: split it`);
  }
  const words = (openingOf(body).match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) || []).length;
  if (words > SCREEN) out.push(`the person reads ${words} words of it, questions and choices included; one screen of a phone holds ${SCREEN}; remedy: cut it, or take out each row that is not theirs to answer`);
  return out;
}

module.exports = { IS, TEXT, openOf, pointsAway, openingOf, warnings };
