// The one rule by which a design starts without the bless of the person (SPEC R5.aa; the person, 22 Dec: "designs I would not notice. I
// guess yes ... Every design needs to serve something"). The rule of the output is its other half (src/merge.js judge): a build that
// changes something a person sees waits for them, whoever let its design start. The setting `by_rule` switches both off or narrows them.
// Shared: runs in node and in the browser.
'use strict';
const B = require('./body.js');
const answers = require('./answers.js');
const bless = require('./template/bless.js');
const checks = require('./template/checks.js');
const claimOwner = require('./owner.js');
const merge = require('./merge.js');
const { packageId } = require('./order.js');
const sha256 = require('./sha256.js');
const { unmarked } = require('./card.js');

const NOTHING = /^nothing\.?$/i;
const partOf = (body) => sha256(bless.blessedPart(body, 'input'));

// ---------- the second look ----------

// The word of a second agent on a design: { by: its session, part: the hash of the text it read, found, evidence }. Two questions, apart:
// would a person notice it, and would the build be right? The first is the person's, so in doubt it is seen; the second is a worker's.
// Every other design goes to the person: it is read for what overtook it and for gaps alone, and has the second words (the setting design_look).
const FOUND = {
  nothing: ['a person would notice nothing, and it is right', 'it fits what is there, and a builder has nothing to make up'],
  seen: ['a person would notice something', ''],
  fix: ['a person would notice nothing, and it is wrong or weak', 'something overtook it, it has a gap, or its text does not tell the person what they decide'],
};
const MARK = 'flow:look';
const LOOK = new RegExp(`^<!-- ${MARK} (\\{.*?\\}) --` + '>');
// The word on a finished output (the setting judgement) names its commit too, and the text of the whole issue: it counts for that one text and that one commit,
// and is never a yes of the person. `changed`: what the reader found changed, a line each, with its file or row.
const RESULT = {
  nothing: 'it is what the person said yes to, and nothing of it needs them',
  seen: 'one point of it is the person\'s to say',
  fix: 'it has a fault, so it goes back to a worker',
};
const CHANGED = '\n\nWhat changed:\n\n';
const wholeOf = (body) => sha256(['input', 'output'].map((tab) => bless.blessedPart(body, tab)).join('\n'));
const lookRecord = ({ by, body, found, evidence, head, changed }) => (head
  ? `<!-- ${MARK} ${JSON.stringify({ v: 1, by, head, part: wholeOf(body), found })} --` + `>\n**A second agent read the result** (${by}, at ${head.slice(0, 7)}): ${RESULT[found]}.\n\n${unmarked(String(evidence).trim())}${changed ? `${CHANGED}${unmarked(String(changed).trim())}` : ''}`
  : designRecord({ by, body, found, evidence }));
const designRecord = ({ by, body, found, evidence }) => `<!-- ${MARK} ${JSON.stringify({ v: 1, by, part: partOf(body), found })} --` + `>\n**A second look at the design** (${by}): ${FOUND[found][claims(body) ? 0 : 1]}.\n\n${unmarked(String(evidence).trim())}`;
function looks(card) {
  return (card.comments || []).filter(answers.trusted).flatMap((c) => {
    const m = LOOK.exec(String(c.body || ''));
    if (!m) return [];
    // A look of the first days said only whether it found nothing.
    const read = (r) => ({ ...r, found: FOUND[r.found] ? r.found : r.nothing ? 'nothing' : 'seen' });
    try { return [{ ...read(JSON.parse(m[1])), evidence: c.body.replace(/\r\n/g, '\n').split(CHANGED)[0].split('\n\n').slice(1).join('\n\n').replace(/<!-- flow:tool -{2}>\s*$/, '').trim(), c }]; } catch (e) { return []; }
  });
}
// What agents said of the output at the commit `head`: { word, fixes }, for src/merge.js. `word`: the newest question or fault, else the newest `nothing`,
// or null. A `nothing` takes no fault away, for that would be the easy way out; a question to the person does, for then they decide it knowingly. No worker
// of the issue may say that it is right, and each agent may say that it is broken. `fixes`: at how many commits a fault was found since the person last answered.
const resultLooks = (card) => looks(card).filter((l) => l.head && RESULT[l.found]);
function readerOf(card, head) {
  const all = resultLooks(card);
  const workers = claimOwner.ownersOf(card.comments);
  const at = head ? all.filter((l) => (l.head.startsWith(head) || head.startsWith(l.head)) && l.part === wholeOf(card.body) && (l.found === 'fix' || (l.by && !workers.includes(l.by)))) : [];
  const last = answers.records(card.comments).filter((r) => !r.bad && !r.integrator && r.by !== 'tool').pop();
  const since = last ? card.comments.indexOf(last.c) : -1;
  return { word: at.filter((l) => l.found !== 'nothing').pop() || at.pop() || null, fixes: new Set(all.filter((l) => l.found === 'fix' && card.comments.indexOf(l.c) > since).map((l) => l.head)).size };
}
// The look at the text as it stands, or null.
const lookAt = (card) => looks(card).filter((l) => !l.head && l.part === partOf(card.body)).pop() || null;
// How often a second agent's word sent the design back to a worker.
const fixes = (card) => answers.records(card.comments).filter((r) => !r.bad && r.by === 'tool' && r.tab === 'input' && r.act === 'send-back').length;
// Who wrote the design: the owner of the claim before its last hand-in, '' where nobody is named.
function authorOf(card) {
  const list = card.comments || [];
  const i = list.findLastIndex((c) => answers.trusted(c) && String(c.body || '').startsWith('Handed in (wait-input)'));
  return i < 0 ? '' : claimOwner.ownerOf(list.slice(0, i));
}

// ---------- what it names ----------

const front = (card) => B.front(card.body).fields;
// Whether a design says itself that a person would notice nothing of it.
const claims = (body) => NOTHING.test(String(front({ body }).noticed || '').trim());
const whereOf = (card) => checks.listOf(front(card).where || []).map(String);
const serves = (card) => checks.listOf(front(card).serves || []).map(String).filter(Boolean);
// The group of a card: the first part of its id, like ER1 of ER1.4; '' where it has none.
const groupOf = (card) => (packageId(card) || '').split('.')[0];

// Why the setting by_rule, or another one of its grammar (`name`), leaves this to the person, or ''. `on`, `off`, or paths and groups (`group:ER1`) separated by spaces; ! before
// one takes it out, and the last that fits counts. Where the first one has no !, only what the setting names goes by the rule.
function narrowed(setting, files, group, name = 'by_rule') {
  const s = String(setting == null ? 'on' : setting).trim();
  if (s === 'on') return '';
  if (s === 'off' || !s) return `the setting ${name} is off`;
  const rules = s.split(/\s+/).map((x) => { const no = x.startsWith('!'); const p = x.replace(/^!/, ''); return { yes: !no, group: /^group:(.+)$/.exec(p), p, re: merge.glob(p) }; });
  const ok = (file) => rules.reduce((was, r) => ((r.group ? r.group[1] === group : r.re.test(file) || (!r.yes && inside(r.p, file))) ? r.yes : was), !rules[0].yes);
  const not = (files.length ? files : ['']).find((f) => !ok(f));
  return not === undefined ? '' : `the setting ${name} leaves ${not || 'it'} to the person`;
}
// Whether a pattern names something inside a folder.
const inside = (p, folder) => folder.endsWith('/') && p.replace(/^\*\*\//, '').startsWith(folder);

// The files a design names that a person reads as such: documents, pages, texts of rules. Code may start; its build is judged by what it
// changes. A folder counts by what the setting says of it; `hasCode(folder)` says whether code stands in it.
function documents(files, visible, hasCode) {
  return files.filter((f) => {
    if (merge.CODE.test(f)) return false;
    const folder = f.endsWith('/') || !/\.[^/.]+$/.test(f);
    if (!folder) return merge.visible([{ file: f, text: '', whole: '' }], visible).length > 0;
    const at = f.endsWith('/') ? f : `${f}/`;
    const said = merge.rulesOf(visible).filter((r) => r.re.test(at) || r.re.test(`${at}x`)).pop();
    return !!said && said.seen && !hasCode(at);
  });
}

// ---------- the rule ----------

// A design that the person will read anyway: a second agent reads it before them, once for each text, and a gap goes back to a worker the first time. Then it is
// theirs, with the remark on it. It is no yes, so it hangs on nothing else.
function forGaps(card, ctx) {
  if (!ctx.each || card.marks.withPerson || card.marks.parked || !checks.isWorkItem(card.body) || checks.isStep(card.body)) return null;
  const look = card.comments && lookAt(card);
  if (!look) return card.comments && merge.waitsFor(card.comments) ? null : { to: 'look', why: 'no second agent has read it for gaps', gaps: true };
  return look.found === 'fix' && look.by !== authorOf(card) && !fixes(card) ? { to: 'fix', why: 'a second agent found a gap in it', by: look, gaps: true } : null;
}

// { to, why, by, gaps }:
//   pass   it starts by the rule; `by`: who looked, and what the look found
//   look   all but the second look is there; `gaps`: it is for the person all the same (forGaps)
//   fix    a second agent found it wrong or weak, and nobody would notice: a worker gets it back with the remark, and no person is asked
//   wait   the person decides, and why; `says`: the design says itself that nobody notices it, so the reason is worth a word
// `ctx`: { visible, byRule, unserved(list) -> why the requirements are none or '', group: what the person did to its group or '', hasCode, each: whether every design gets a look }.
// A card whose comments are not read yet is judged without them, so most cost no read.
const judge = (card, ctx = {}) => { const got = byRule(card, ctx); return (got.to === 'wait' && card.state === 'wait-input' && forGaps(card, ctx)) || got; };
function byRule(card, ctx) {
  const says = claims(card.body);
  const wait = (why) => ({ to: 'wait', why, says });
  if (card.state !== 'wait-input') return wait('it is no design that waits');
  if (!says) return wait('it does not say that a person would notice nothing (noticed: nothing)');
  const where = whereOf(card);
  const narrow = narrowed(ctx.byRule, where, groupOf(card));
  if (narrow) return wait(narrow);
  if (card.marks.withPerson || card.marks.parked) return wait('the person marked or parked it');
  if (ctx.group) return wait(ctx.group);
  if (!checks.isWorkItem(card.body)) return wait('it is no work item, so nothing says whether its checks are green');
  const form = checks.problems(card, null, null);
  if (form.length) return wait(`its form is broken: ${form[0]}`);
  const { lines, loose } = checks.bottomLine(checks.workItem(card.body), 'design');
  const red = lines.filter((l) => l.kind !== 'point' && l.kind !== 'field' && !l.fact && l.met !== 'yes' && l.met !== 'n/a');
  if (red.length) return wait(`${red.map((l) => l.id).join(', ')} is not green`);
  const asked = lines.filter(merge.asks).map((l) => l.id).concat(loose.map((l) => `a text under ${l.list}`));
  if (asked.length) return wait(`${asked.join(', ')} asks the person`);
  const to = serves(card);
  const none = !to.length ? 'it serves nothing; remedy: name the requirement it serves in serves, or drop it' : ctx.unserved ? ctx.unserved(to) : 'nobody can say whether what it serves exists';
  if (none) return wait(none);
  if (!String(ctx.visible || '').trim()) return wait('the project does not say what a person sees (the setting visible)');
  const read = documents(where, ctx.visible, ctx.hasCode || (() => false));
  if (read.length) return wait(`a person reads what it changes: ${read.join(', ')}`);
  if (!card.comments) return { to: 'look', why: 'its comments are not read', says: true };
  if (answers.records(card.comments).some((r) => !r.bad && !r.integrator && r.by !== 'tool' && answers.isNo(r))) return wait('the person sent it back before, or took their yes back');
  if (merge.waitsFor(card.comments)) return wait('the tool asked the person about it');
  const look = lookAt(card);
  if (!look) return { to: 'look', why: 'no second agent has looked at it', says: true };
  const author = authorOf(card);
  if (!author || !look.by || look.by === author) return wait('nothing says that the second look came from another agent than its author');
  if (look.found === 'seen') return wait(`a second agent found something that you would notice: ${look.evidence.replace(/\s+/g, ' ')}`);
  if (look.found === 'fix') return { to: 'fix', why: 'a second agent found it wrong or weak', by: look };
  return { to: 'pass', why: '', by: look, serves: to };
}

module.exports = { FOUND, claims, fixes, judge, narrowed, documents, lookRecord, lookAt, readerOf, resultLooks, RESULT, authorOf, groupOf, whereOf, serves, partOf };
