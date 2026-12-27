// Counts what waits for the person by the draft what-comes-back.md: what would still come to them, what not, and what nobody can say
// before an agent has read it. It reads one JSON file and writes nothing: no file, no call to GitHub.
//   node prelim/person-judgement/count.cjs <issues.json> [<owner/name>] [--json]
// The file: an array of issues as GitHub's REST gives them (number, title, state, labels, body, updated_at), each with
// `comments_list`: its comments (user.login, created_at, body), oldest first. Run it in a checkout of se-flow: it asks the code of the
// tool, so that it reads an issue as the tool does.
'use strict';
const fs = require('fs');
const src = (f) => require(`../../src/${f}`);
const { fromIssue } = src('card.js');
const answers = src('answers.js');
const bless = src('template/bless.js');
const checks = src('template/checks.js');
const merge = src('merge.js');
const rule = src('design-rule.js');
const steps = src('steps.js');
const { gap: GAP } = src('template/work-item.js');

const [PERSON, NOT, OPEN, PARKED] = ['comes to the person', 'does not come', 'nobody can say yet', 'parked: they wake it themselves'];
const isQuestion = (l) => l.kind === 'point' && l.shape === 'open points' && merge.asks(l);
const isBlessed = (r) => r && /^bless/.test(r.act);
const ofPerson = (r) => !r.bad && !r.integrator && r.by !== 'tool';

// What the tool or a worker asked last, by the words that the code writes (src/node/runner/merge.js). The first that fits.
const ASKED = [
  [/^Merge its pull request yourself|names no check/, PERSON, 'R1 only their hand can do it (a rule of GitHub, or a setting)'],
  [/taken out again/, PERSON, 'R2 its work was taken out of the base: build it again, or close it'],
  [/not green|reworked \d+ times|fails its check|conflicts with/, NOT, 'R3 red or in conflict, also after a rework: a stronger worker, then the integrator'],
  [/says what stands in the way/, OPEN, 'R4 a worker says what stands in the way: is it theirs, or can a session do it?'],
  [/^Bless it again: /, OPEN, 'R5 the yes was for an older state: an agent says what changed'],
  [/did not say which commits|commits came to it after|Open a pull request|Read it once more|Read it again|Read its output again|its text has changed/, NOT, 'R6 the hand-in and the branch or the text do not fit: a worker hands it in again, an agent says what changed'],
  [/nobody but an integrator|a session wrote the yes|Bless it with its design/, OPEN, 'R7 no yes that counts: it is judged like one with none'],
];

function design(card, b) {
  const { lines, loose } = b;
  const checked = lines.filter((l) => l.kind !== 'point' && l.kind !== 'field' && !l.fact);
  const red = checked.filter((l) => !['yes', 'n/a', 'partly'].includes(l.met));
  if (red.length || loose.length) return [NOT, 'D1 a check of the design is red, or a text is no row: a worker'];
  if (lines.some(isQuestion)) return [PERSON, 'D2 it asks them to choose (at most: an agent first takes out what is answered already)'];
  if (answers.records(card.comments).some((r) => ofPerson(r) && r.act === 'send-back')) return [PERSON, 'D3 they sent it back before: their word is in it'];
  if (rule.claims(card.body)) return [NOT, 'D4 it asks nothing, and says that they would notice nothing: a second agent reads it'];
  return [OPEN, 'D5 it asks nothing, and they would notice it: does a word of theirs ask for this?'];
}

function result(card, b) {
  const { lines, loose } = b;
  const red = lines.filter((l) => l.kind !== 'point' && l.kind !== 'field' && !l.fact && l.met !== 'yes');
  const undone = red.filter((l) => !checks.inWay(l.evidence));
  if (undone.length || loose.length) return [NOT, 'E1 a check of the result is not green, or a text is no row: a worker'];
  if (red.length) return [OPEN, 'R4 a worker says what stands in the way: is it theirs, or can a session do it?'];
  if (lines.some(isQuestion)) return [PERSON, 'E2 it asks them to choose (at most: an agent first takes out what is answered already)'];
  if (card.marks.provisional || answers.ahead(card.comments)) return [PERSON, 'E3 provisional: they have said yes to nothing of it'];
  const said = answers.records(card.comments);
  if (said.some((r) => ofPerson(r) && r.tab === 'output' && r.act === 'send-back')) return [PERSON, 'E4 they sent the result back before: their word is in it'];
  if (steps.isStep(card.body)) return steps.needsNoBless(card.body) ? [NOT, 'E5 a step that needs no bless'] : [PERSON, 'E6 a step of the process whose result they bless'];
  const yes = said.filter((r) => !r.bad && r.tab === 'input').pop();
  if (!isBlessed(yes)) return [OPEN, 'E7 no yes to its design: it is judged as a design first'];
  if (!bless.standsFor(card.body, yes)) return [OPEN, 'E8 its design has changed since the yes: an agent says what changed'];
  // A session let the design start, with no word of the person about this issue: they may have seen neither the design nor the result.
  if (yes.by === 'session' && !answers.heard({ ...yes, tab: 'output' }, card.number)) return [PERSON, 'E11 a session said yes to its design, without a word of theirs about this issue: the result is the first they see'];
  const own = lines.filter((l) => l.shape === 'deviations' || (l.shape === 'choices' && String(l.text).startsWith(GAP)));
  if (own.length) return [OPEN, 'E9 green, the design blessed, and the worker departed from it or closed a gap: does that change what they said yes to?'];
  return [NOT, 'E10 built as the blessed design says, and green: a second agent reads it, and says where taste counts'];
}

// The first rule that fits. `asks`: it goes to an agent first, and has a question for the person too.
function judge(card) {
  if (card.marks.parked) return [PARKED, 'P1 parked'];
  const asked = merge.waitsFor(card.comments);
  if (asked && card.state === 'wait-input') return [PERSON, 'R8 a worker asked them something'];
  if (asked) { const [, to, why] = ASKED.find(([re]) => re.test(asked)) || [0, OPEN, 'R9 the tool asked something else']; return [to, why]; }
  if (!checks.isWorkItem(card.body) && !steps.isStep(card.body)) return [NOT, 'F1 its text has no form that the tool can read: a worker'];
  const read = (review) => checks.bottomLine(checks.workItem(card.body), review);
  const b = steps.isStep(card.body) ? { lines: [], loose: [] } : read(card.state === 'wait-input' ? 'design' : 'implementation');
  const got = (card.state === 'wait-input' ? design : result)(card, b);
  // Who set the mark, the label events say, and this file has none. Theirs holds; that of the tool says only how the work is done.
  if (card.marks.withPerson && got[0] !== PERSON && !/^[DE]1 /.test(got[1])) return [OPEN, `W1 the mark with-person and no question: did they set it, or the tool? Else ${got[1].split(' ')[0]}`];
  return [...got, got[0] === NOT && b.lines.some(isQuestion)];
}

function count(issues, repo) {
  const owner = repo.split('/')[0].toLowerCase();
  // A list that leaves the association out: only the owner of the repository and the bots of the tool count.
  const known = (c) => (c.author_association ? c : { ...c, author_association: String((c.user || {}).login).toLowerCase() === owner ? 'OWNER' : 'NONE' });
  const rows = new Map(), read = [];
  let points = 0;
  for (const i of issues.filter((x) => x.state !== 'closed' && !x.pull_request)) {
    const card = fromIssue(i, { repo, comments: (i.comments_list || []).map(known) });
    if (!['wait-input', 'wait-output'].includes(card.state)) continue;
    const [to, why, asks] = judge(card);
    if (to === PERSON && checks.isWorkItem(card.body)) points += checks.bottomLine(checks.workItem(card.body), card.state === 'wait-input' ? 'design' : 'implementation').lines.filter(isQuestion).length;
    const key = `${to}\t${card.state === 'wait-input' ? 'design' : 'result'}\t${why}`;
    rows.set(key, [...(rows.get(key) || []), `#${card.number}${asks ? '*' : ''}`]);
    read.push({ number: card.number, state: card.state, to, why });
  }
  return { repo, total: read.length, points, rows: [...rows].map(([k, numbers]) => { const [to, what, why] = k.split('\t'); return { to, what, why, numbers }; }), read };
}

function print({ repo, total, points, rows }) {
  const sum = (to) => rows.filter((r) => r.to === to).reduce((n, r) => n + r.numbers.length, 0);
  const out = [`${repo}: ${total} issues wait for the person today.`, ''];
  for (const to of [PERSON, NOT, OPEN, PARKED]) {
    out.push(`${sum(to)} ${to}`);
    for (const r of rows.filter((x) => x.to === to).sort((a, b) => (a.what + a.why).localeCompare(b.what + b.why, 'en', { numeric: true }))) out.push(`  ${String(r.numbers.length).padStart(3)}  ${r.what}  ${r.why}`, `       ${r.numbers.join(' ')}`);
    out.push('');
  }
  out.push(`${points} open points stand on those that come to the person.`, '* a worker has it first, and it asks the person something too.');
  return out.join('\n');
}

module.exports = { count, print };
if (require.main === module) {
  const args = process.argv.slice(2), [file, repo = 'mb-89/SE'] = args.filter((a) => a !== '--json');
  if (!file) { console.error('no file; expected the JSON of the issues; remedy: node prelim/person-judgement/count.cjs <issues.json> <owner/name>'); process.exit(1); }
  const got = count(JSON.parse(fs.readFileSync(file, 'utf8')), repo);
  console.log(args.includes('--json') ? JSON.stringify(got, null, 2) : print(got));
}
