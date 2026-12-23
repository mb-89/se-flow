// Provisional work (SPEC R5.x; the person, 22 Dec: "make decisions yourself and mark them as provisional. And then provisionals also end up
// for me to review. But you can continue to work"). A build that did not wait: its design has no yes of the person, or it stands on
// handed-in work that is not merged yet. It has the mark `provisional`, and with it nothing merges it and no rule accepts it. The bless of its
// output takes the design, the decisions and the result at once (src/acts.js), and takes the mark off. Its work joins the shared branch
// (src/node/shared.js). Shared: runs in node and in the browser.
//
//   off(card, setting)               why the setting builds nothing ahead for this card, or ''
//   onto(card, blockers, setting)    whether a build of the card may stand on its open blockers (cards)
//   gaps(body)                       the open points of the design that its worker left undecided
//   says(card, on, branch)           what the comment of the claim says, and what its worker reads first; on: the blockers it stands on
//   unblessed(card, yes)             whether the newest yes to an output leaves its design out
//   message(card, body)              the message of its commit on the shared branch, with its decisions
//   read(message), chapter(body, r)  the same decisions from a message, and the Implementation chapter that shows them
//   mark(first), firstOf(comments)   the issues that must go into the base before this one, in the newest comment that says so
'use strict';
const answers = require('./answers.js');
const B = require('./body.js');
const checks = require('./template/checks.js');
const { narrowed, whereOf, groupOf } = require('./design-rule.js');
const { forHuman } = require('./card.js');

function off(card, setting) {
  // One place reads the grammar of both settings (src/design-rule.js).
  const why = narrowed(setting == null ? 'off' : setting, whereOf(card), groupOf(card), 'provisional');
  if (why) return why;
  if (forHuman(card.labels)) return 'the person looks at this design in a session';
  return card.marks.parked ? 'the person parked it' : '';
}

const HANDED_IN = ['wait-output', 'done'];
const onto = (card, blockers, setting) => !narrowed(setting == null ? 'off' : setting, whereOf(card), groupOf(card), 'provisional')
  && blockers.every((b) => b && b.kind === 'card' && b.repo === card.repo && HANDED_IN.includes(b.state));

// ---------- the decisions ----------

const gaps = (body) => (checks.isWorkItem(body) ? checks.undecided(checks.workItem(body)) : [])
  .map((p) => `open point ${p.id} of the design ("${p.text}") waits for the person, and this build did not: decide it yourself, and they keep or change it; remedy: a row of ### Choices in the Implementation: | CH<n> | ${p.id}: <what you chose> | <the other option> | <why> |`);

function says(card, on, branch) {
  const design = card.state === 'input-blessed' ? '' : 'the person has not said yes to its design';
  return `Provisional: ${[design, on.length ? `it stands on ${on.join(', ')}, handed in and not merged yet` : ''].filter(Boolean).join(', and ') || 'it was built ahead before'}. Its branch starts from \`${branch}\`, which holds all provisional work. The person reviews design, decisions and result together; until then nothing of it goes further.`;
}
const TELL = 'This build is provisional. Leave the Design as it stands. Decide each of its open points yourself: a row of ### Choices in the Implementation, like "OP1: <what you chose>", with the other option and why. The person keeps or changes each row.';

const unblessed = (card, yes) => card.marks.provisional && !(yes && yes.design);

const HEAD = 'Provisional decisions:';
const SEES = 'What the person sees:';
const stop = (x) => String(x || '').trim().replace(/[.;\s]+$/, '');
const choicesOf = (w, chapter) => ((w.chapters[chapter] || {}).points || []).filter((p) => p.shape === 'choices');

function message(card, id, body) {
  const w = checks.isWorkItem(body) ? checks.workItem(body) : { chapters: {} };
  // The result: the Implementation, or the one chapter of a step.
  const { name } = (w.template || checks.TEMPLATE).chapters.find((c) => c.review === 'implementation');
  const rows = choicesOf(w, name);
  const sees = stop((w.chapters[name] || {}).bottom);
  return [`Provisional ${id} #${card.number}`, sees && `${SEES} ${sees}.`,
    rows.length && [HEAD, ...rows.map((r) => `- ${stop(r.text)}; instead of ${stop(r.instead)}; why: ${stop(r.why)}`)].join('\n')].filter(Boolean).join('\n\n');
}

// The decisions as people and agents write them: "- A; instead of B; why: C; if no: D", with stops or semicolons between the parts.
function read(text) {
  const lines = String(text).split('\n');
  const at = lines.findIndex((l) => l.trim() === HEAD);
  const items = [];
  for (const l of at < 0 ? [] : lines.slice(at + 1)) {
    if (/^\s*[-*] /.test(l)) items.push(l.replace(/^\s*[-*] /, ''));
    else if (l.trim() && items.length && /^\s+/.test(l)) items[items.length - 1] += ` ${l.trim()}`;
    else if (l.trim() || items.length) break;
  }
  const sees = /^What the (?:person|owner) sees: ([\s\S]*?)(?=\n\s*\n|$(?![\s\S]))/m.exec(String(text));
  const cut = (s, re) => { const m = re.exec(s); return m ? [s.slice(0, m.index), s.slice(m.index + m[0].length)] : [s, '']; };
  return {
    sees: sees ? stop(sees[1].replace(/\s+/g, ' ')) : '',
    decisions: items.map((x) => {
      const [most, no] = cut(x, /[.;]\s*(?:if no|with a no)[:,]?\s*/i);
      const [choice, rest] = cut(most, /[.;,]?\s*\binstead of:?\s+/i);
      const [instead, why] = cut(rest, /(?:;|\.(?=\s+["`A-Z]))\s*(?:[Ww]hy:\s*)?/);
      return { choice: stop(choice), instead: stop(instead) || 'not said', why: [stop(why), no && `If no: ${stop(no)}`].filter(Boolean).join('. ') || 'not said' };
    }),
  };
}

// The body of an issue that was built outside this tool, with the chapters that its hand-in would have brought: what its commit says, and
// where that says nothing, just that.
function chapter(body, { sees, decisions }, { commit, branch }) {
  const T = checks.TEMPLATE;
  const cell = (x) => String(x).replace(/\\?\|/g, '\\|');
  const table = (shape, rows) => [T.heads[shape], T.heads[shape].map(() => '---'), ...rows].map((r) => `| ${r.map(cell).join(' | ')} |`).join('\n');
  const of = (name) => T.chapters.find((c) => c.name === name);
  const at = `\`${commit.slice(0, 7)}\` on \`${branch}\``;
  const w = checks.workItem(body);
  let last = Math.max(0, ...choicesOf(w, 'Design').concat(choicesOf(w, 'Implementation')).map((p) => Number(p.id.replace(/\D+/, '')) || 0));
  const [met, missing] = T.partly;
  const rows = of('Implementation').questions.map((q) => [q.id, q.question, 'partly', '', `${met} the work is ${at}. ${missing} its commit names no run that shows it.`]);
  // A rework: the decisions that stand there stay, and its commit brings the new ones.
  const old = choicesOf(w, 'Implementation').map((p) => p.cells);
  const fresh = decisions.filter((d) => !old.some((c) => c[1] === d.choice)).map((d) => [`CH${last += 1}`, d.choice, d.instead, d.why]);
  const lines = B.lines(B.withoutFooter(body));
  const from = lines.findIndex((l) => l.level === 2 && B.same(l.name, 'Implementation'));
  const before = lines.slice(0, from < 0 ? undefined : from).map((l) => l.text).join('\n');
  const made = [['## Implementation', `The tool read this from the message of ${at}.`, table('checklist', rows),
    ...(old.length + fresh.length ? ['### Choices', table('choices', [...old, ...fresh])] : []),
    `Bottom line: ${sees || 'its commit does not say what the person sees'}.`],
  ['## Field report', table('field report', of('Field report').questions.map((q) => [q.id, q.question, '', 'Its commit does not say it.'])), 'Bottom line: none was written.']];
  return `${before.trimEnd()}\n\n${made.flat().join('\n\n')}\n`;
}

// ---------- what goes first ----------

const MARK = 'flow:first';
const mark = (first) => `\n\n<!-- ${MARK} ${JSON.stringify(first)} --` + '>';
const FIRST = new RegExp(`<!-- ${MARK} (\\[[\\d,]*\\]) --` + '>');
const firstOf = (comments) => (comments || []).filter(answers.trusted).map((c) => FIRST.exec(c.body || '')).filter(Boolean).map((m) => JSON.parse(m[1])).pop() || [];

module.exports = { off, onto, gaps, says, TELL, unblessed, message, read, chapter, mark, firstOf };
