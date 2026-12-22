// The merge of a card's output with no integrator (SPEC R5.c, R5.k): what a merge needs before the tool makes it. The job
// itself is src/node/runner/merge.js.
//   - somebody said yes to the output: the person, or nobody has to (needsPerson);
//   - the branch is at the commit the yes was for (blessedHead);
//   - the check is green on the merge with the newest base. A conflict or a red check sends the card back for rework, at
//     most TRIES times; then it waits for the person, with one sentence (waitsFor).
// Shared: runs in node and in the browser.
'use strict';
const answers = require('./answers.js');
const bless = require('./template/bless.js');
const checks = require('./template/checks.js');
const def = require('./definition.js');
const B = require('./body.js');

// How often the tool sends an output back by itself before the person is asked.
const TRIES = 2;
// How a comment of the tool starts that asks the person for a word: one sentence follows, then the detail.
const WAITS = 'Waits for you: ';

const byTool = (r) => r.by === 'tool';
const ofPerson = (r) => !r.bad && !r.integrator && !byTool(r);
const saysYes = (r) => r.act === 'bless' || r.act === 'bless-with-changes';
const isBot = (c) => def.github.bots.includes((c.user || {}).login);

// Why the output of a card needs the person's yes, or ''. It needs none (SE's DEC-U32 and DEC-U76) where the person
// blessed the design with implementation_trivial: true in it, and the output went to plan: no line in it is a question, a
// choice, a deviation, an open point, or anything but green. `card` with its comments.
function needsPerson(card) {
  const fields = B.front(card.body).fields;
  if (String(fields.implementation_trivial).trim().toLowerCase() !== 'true') return 'its design is not marked implementation_trivial';
  if (['page', 'spike'].includes(String(fields.kind || '').toLowerCase())) return `it is a ${fields.kind}, which the person looks at`;
  if (card.marks.withPerson) return 'it has the mark with-person';
  const mine = answers.records(card.comments).filter(ofPerson);
  if (mine.some((r) => r.tab === 'output' && r.act === 'send-back')) return 'the person sent it back before';
  const design = mine.filter((r) => r.tab === 'input').pop();
  if (!design || !saysYes(design)) return 'no bless of the person covers its design';
  if (!bless.standsFor(card.body, design)) return 'its design has changed since the person blessed it';
  if (!checks.isWorkItem(card.body)) return 'it is no work item, so nothing says whether it went to plan';
  const { lines, loose } = checks.bottomLine(checks.workItem(card.body), 'implementation');
  const off = lines.map((l) => l.id).concat(loose.map((l) => `a text under ${l.list}`));
  return off.length ? `its output did not go to plan (${off.slice(0, 5).join(', ')})` : '';
}

// ---------- the commit ----------

const MARK = 'flow:head';
// Before and after the commit, so that a step of src/acts.js can put in the one GitHub answers.
const HEAD_OPEN = `\n\n<!-- ${MARK} {"sha":"`;
const HEAD_CLOSE = '"} --' + '>';
const headMark = (sha) => (sha ? HEAD_OPEN + sha + HEAD_CLOSE : '');
const HEAD = new RegExp(`<!-- ${MARK} \\{"sha":"([0-9a-f]{40})"\\} --` + '>');
// The runner's report names the branch and the start of the commit, after the words of the agent.
const REPORTED = /Branch `[^`\n]+` at `([0-9a-f]{7,40})`/g;

// The commit the newest yes to the output was for, or its first letters; '' where nothing names it.
function blessedHead(comments) {
  const all = (comments || []).filter(answers.trusted);
  const yes = answers.records(all).filter((r) => r.tab === 'output' && saysYes(r)).pop();
  const before = (yes ? all.slice(0, all.indexOf(yes.c) + 1) : []).map((c) => String(c.body || '')).reverse();
  const marked = before.map((t) => HEAD.exec(t)).find(Boolean);
  if (marked) return marked[1];
  // A hand-in of an earlier version has no mark.
  const old = before.filter((t) => t.startsWith('Handed in by the runner')).map((t) => [...t.matchAll(REPORTED)].pop()).find(Boolean);
  return old ? old[1] : '';
}

// ---------- what comes after a merge that did not go ----------

// How often the tool sent the output back since the person last wrote something other than a yes.
function tries(comments) {
  let n = 0;
  for (const c of (comments || []).filter(answers.trusted)) {
    const r = answers.parse(c);
    if (r && byTool(r)) n += r.act === 'send-back' ? 1 : 0;
    else if (!isBot(c) && !(r && r.act === 'bless') && !/^(Claimed by|Handed in|Released)/.test(c.body || '')) n = 0;
  }
  return n;
}

// The sentence the tool asks the person with, or '' where it asks nothing or somebody has written since.
function waitsFor(comments) {
  const all = (comments || []).filter(answers.trusted);
  const i = all.findLastIndex((c) => isBot(c) && String(c.body || '').startsWith(WAITS));
  if (i < 0 || all.slice(i + 1).some((c) => !isBot(c) || answers.parse(c))) return '';
  return all[i].body.slice(WAITS.length).split('\n')[0].trim();
}

module.exports = { TRIES, WAITS, needsPerson, headMark, HEAD_OPEN, HEAD_CLOSE, blessedHead, tries, waitsFor };
