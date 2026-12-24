// The merge of a card's output with no integrator (SPEC R5.c, R5.o): what a merge needs before the tool makes it. The job
// itself is src/node/runner/merge.js.
//   - somebody said yes to the output: the person, or nobody has to (judge);
//   - the branch is at the commit the yes was for (blessedHead);
//   - the check is green on the merge with the newest base. A conflict or a red check sends the card back for rework, at
//     most TRIES times; then it waits for the person, with one sentence (waitsFor).
// Shared: runs in node and in the browser.
'use strict';
const answers = require('./answers.js');
const bless = require('./template/bless.js');
const checks = require('./template/checks.js');
const versions = require('./template/versions.js');
const { partly: PARTLY, in_base: IN_BASE } = require('./template/work-item.js');
const def = require('./definition.js');
const { TESTS } = require('./test-files.js');

// How often the tool sends an output back by itself before the person is asked.
const TRIES = 2;
// How a comment of the tool starts that asks the person for a word: one sentence follows, then the detail.
const WAITS = 'Waits for you: ';

const byTool = (r) => r.by === 'tool';
const ofPerson = (r) => !r.bad && !r.integrator && !byTool(r);
const saysYes = (r) => r.act === 'bless' || r.act === 'bless-with-changes';

// ---------- what a person sees ----------

const CODE = /\.(go|js|cjs|mjs|ts|py|sh)$/;
// A quoted text of two words or more. Names, paths and formats are no text.
const TEXT = /(["'`])(?:(?!\1)[^\\]|\\.)*?\p{L}{2,}[,.;:]? +(?:%\w|\p{L}{2,})(?:(?!\1)[^\\]|\\.)*?\1/u;
// A text that goes over several lines: whether a changed line stands in it, no line says.
const LONG = (whole) => /"""|'''/.test(whole) || whole.split('\n').some((l) => (l.match(/`/g) || []).length % 2);
const glob = (p) => new RegExp(`^${p.replace(/\/$/, '/**').split(/(\*\*\/|\*\*|\*)/).map((x) => ({ '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*' }[x] || x.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))).join('')}$`);

// What runs with the rights of the tool is seen always: its own file, and the workflows.
const GUARDED = ['.flow/', '.github/workflows/'];

// What the person may see of a change: a sentence for each file, [] where nothing. `files`: [{ file, text: its changed lines,
// whole: the file before and after }]. `setting` (visible): the paths a person sees, separated by spaces; one with ! before
// it names what nobody sees; the last that fits counts. A test is never seen, whatever a path says. Every other file is judged by its text; in doubt it is seen.
function rulesOf(setting) {
  return String(setting || '').split(/\s+/).filter(Boolean).concat(TESTS.map((p) => `!${p}`), GUARDED).map((p) => ({ seen: !p.startsWith('!'), re: glob(p.replace(/^!/, '')) }));
}
function visible(files, setting) {
  const rules = rulesOf(setting);
  return files.flatMap(({ file, text, whole }) => {
    const rule = rules.filter((r) => r.re.test(file)).pop();
    if (rule) return rule.seen ? [file] : [];
    if (!CODE.test(file)) return [`${file} (no code, and nothing says whether a person sees it)`];
    if (LONG(whole)) return [`${file} (it holds a text over several lines)`];
    return text.split('\n').some((l) => TEXT.test(l.slice(1))) ? [`${file} (a text in it changed)`] : [];
  });
}

// ---------- one rule ----------

const MARKED = def.marks['with-person'].label;
// Who set the mark with-person of a card: 'tool' or 'person'. `events`: the label events of the issue. The runner sets it
// with the token of a workflow. A tool that wrote with the token of a person says so in a comment of the same minute. In
// doubt it is the person's.
function markedBy(card, events) {
  const last = (events || []).filter((e) => e.event === 'labeled' && (e.label || {}).name === MARKED).pop();
  if (!last) return 'person';
  if (def.github.bots.includes((last.actor || {}).login)) return 'tool';
  const near = (c) => Math.abs(Date.parse(c.created_at) - Date.parse(last.created_at)) < 60000;
  return (card.comments || []).some((c) => answers.trusted(c) && near(c) && /^(Stopped|Released) by the/.test(c.body || '') && c.body.includes('with-person')) ? 'tool' : 'person';
}

const asks = (l) => l.kind === 'point' && !['deviations', 'choices'].includes(l.shape) && checks.colourOf(l) === 'r' && (l.shape !== 'open points' || l.needs === 'decision' || String(l.disp || '').trim().toLowerCase() === 'person');
const word = (l) => `${l.id}: ${String(l.text || l.answer || l.evidence || l.question || '').replace(/\s+/g, ' ').trim().slice(0, 200)}`;

// Why an output waits where nobody gave the difference.
// How the look says of an output that nobody builds it again; the round gathers these cards by it.
const HELD = 'the base holds its work already';
const UNPROVEN = 'not proven, look by hand';
const UNSEEN = 'only the merge looks at what it changes';

// What happens to an output that waits, by one rule: { to, why, notes }.
//   accept  its design has the yes of the person or of the rule (`design` says whose), each check of it is green, and nothing a person sees has changed
//   same    it changes no file, and the base has its work already (`stood`: the commit, in words): it is closed, and nobody is asked
//   back    a check that is not green, or no branch: a worker gets it back, once, for what it can do
//   ask     the same once more, or each such row says already what stands in the way (`stands`): the person gets it, with why
//   held    the base holds its work already (`held`: the proof): nobody builds it again
//   wait    it waits for the review of the person: a change they see, a question to them, their own mark with-person
// The worker does not say so: `files` is the difference of the build. `notes`: what the worker did on its own (choices,
// deviations, open points), a line each, for the record. `branch`: whether the card's branch is there. `marked`: markedBy.
// `byRule`: why the setting by_rule leaves it to the person, or ''.
function judge(card, { files = null, visible: setting = '', branch = true, marked = 'person', held = '', byRule = '', stood = '' } = {}) {
  const wait = (why) => ({ to: 'wait', why, notes: [] });
  if (card.marks.withPerson && marked !== 'tool') return wait('it has the mark with-person');
  if (waitsFor(card.comments)) return wait('the tool asked the person about it');
  if (held) return { to: 'held', why: held, notes: [] };
  if (!checks.isWorkItem(card.body)) return wait('it is no work item, so nothing says whether its checks are green');
  const { lines, loose } = checks.bottomLine(checks.workItem(card.body), 'implementation');
  const red = lines.filter((l) => l.kind !== 'point' && l.kind !== 'field' && !l.fact && l.met !== 'yes');
  // What is missing comes first: what is met would fill the line.
  const says = (l) => { const s = String(l.evidence || ''); return l.met === 'partly' && checks.partsOf(s) ? s.slice(s.indexOf(PARTLY[1])) : s; };
  const bad = (rows) => rows.map((l) => `${l.id} is not green (${l.met || 'no answer'}: ${says(l).slice(0, 200)})`).concat(branch ? [] : ['it has no branch, so there is nothing to merge']).join('; ');
  const undone = red.filter((l) => !checks.inWay(l.evidence));
  if ((undone.length || !branch) && !tries(card.comments)) return { to: 'back', why: bad(undone), notes: [] };
  if (red.length || !branch) return { to: 'ask', why: bad(red), notes: [], stands: undone.length || !branch ? [] : red.map((l) => `${l.id}: ${checks.inWay(l.evidence)}`) };
  const said = answers.records(card.comments);
  const mine = said.filter(ofPerson);
  if (mine.some((r) => r.tab === 'output' && r.act === 'send-back')) return wait('the person sent it back before');
  // The yes to the design: the person's, or the tool's by the rule (src/design-rule.js), whichever came last.
  const design = said.filter((r) => !r.bad && !r.integrator && r.tab === 'input').pop();
  if (!design || !saysYes(design)) return wait('neither the person nor the rule let its design start');
  if (!bless.standsFor(card.body, design)) return wait('its design has changed since its yes');
  const questions = lines.filter(asks).map((l) => l.id).concat(loose.map((l) => `a text under ${l.list}`));
  if (questions.length) return wait(`${questions.join(', ')} asks the person`);
  const whose = byTool(design) ? 'rule' : 'person';
  if (byRule) return wait(byRule);
  // Nothing to read, and nothing to say yes to: the base has the work, or a worker did not see that it has not.
  if (files && !files.length && stood) return { to: 'same', why: stood, notes: lines.map(word), design: whose };
  if (files && !files.length && !tries(card.comments)) return { to: 'back', why: `it changes nothing, and its Implementation names no commit that has its work: write "${IN_BASE} <commit>" there. The commit is newer than the issue, changed a file of its \`where\`, and was not taken out again`, notes: [] };
  if (!String(setting).trim()) return wait('the project does not say what a person sees (the setting visible)');
  if (!files) return wait(UNSEEN);
  if (!files.length) return wait('it changes nothing, so the person says whether that is right');
  const seen = visible(files, setting);
  if (seen.length) return wait(`a person may see what it changes: ${seen.slice(0, 5).join(', ')}${seen.length > 5 ? ` and ${seen.length - 5} more` : ''}`);
  return { to: 'accept', why: '', notes: lines.map(word), design: whose };
}

// The open cards that the merge looks at: those with the yes, and those that wait and may need none.
const comes = (card) => card.open && (card.state === 'done' || (card.state === 'wait-output' && !card.marks.parked));
// Whether a look of the merge may merge the card with no word of the person: then a round has work with it, though no worker
// has. What it changes only the merge can see, so an output that hangs on that alone counts.
function moves(card, settings) {
  if (settings.merge !== 'on' || !comes(card) || card.blockedBy.length) return false;
  if (card.state === 'done') return true;
  return judge(card, { visible: settings.visible, marked: 'tool' }).why === UNSEEN;
}
// Whether its comments may still say so: without them an output is not asked about in vain.
const mayMove = (card, settings) => settings.merge === 'on' && comes(card) && !card.blockedBy.length && (card.state === 'done' || !!String(settings.visible).trim());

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
  return yes ? handedHead(all.slice(0, all.indexOf(yes.c) + 1)) : '';
}

// The commit the newest hand-in names, the same way.
function handedHead(comments) {
  const before = (comments || []).filter(answers.trusted).map((c) => String(c.body || '')).reverse();
  const marked = before.map((t) => HEAD.exec(t)).find(Boolean);
  if (marked) return marked[1];
  // A hand-in of an earlier version has no mark.
  const old = before.filter((t) => t.startsWith('Handed in by the runner')).map((t) => [...t.matchAll(REPORTED)].pop()).find(Boolean);
  return old ? old[1] : '';
}

// ---------- what comes after a merge that did not go ----------

// What a send-back for a red check says before the address of the run, and what one for the words of a yes with changes said before the integrator settled them.
const RED = 'merged in is red: ';
const OLD_WORDS = 'The person blessed this output with changes. Make them,';
// The newest yes to the output that still covers its text, where only the tool answered since and no hand-in came: { yes, back, settled }, or null. `back`:
// the tool's send-back, where that is the newest answer. `settled`: whether the tool says that this yes stands, so its words ask for nothing more.
function lastYes(card) {
  const all = (card.comments || []).filter(answers.trusted), said = answers.records(all).filter((r) => !r.bad);
  const i = said.findLastIndex((r) => !byTool(r) || (saysYes(r) && !r.stands)), yes = said[i];
  if (!yes || yes.integrator || yes.tab !== 'output' || !saysYes(yes) || !bless.standsFor(card.body, yes) || all.slice(all.indexOf(yes.c) + 1).some(answers.handedIn)) return null;
  const last = said[said.length - 1];
  return { yes, back: last !== yes && last.act === 'send-back' ? last : null, settled: said.slice(i + 1).some((r) => r.stands === yes.c.id) };
}
// What the person wrote with a yes: its text, and the note on each line.
const wordsOf = (yes) => [yes.text, ...Object.entries(yes.notes || {}).map(([line, note]) => `${line}: ${note}`)].join(' ').replace(/\s+/g, ' ').trim();
// How the comment starts that gives such words to the worker of an output which is sent back already.
const ASKS = 'What the words of the person ask for: ';
// The words of a yes with changes that nobody has settled, or ''. A version before sent the output back for them by itself.
function openWords(card) {
  const got = lastYes(card);
  if (got && got.back && card.comments.slice(card.comments.indexOf(got.back.c) + 1).some((c) => answers.trusted(c) && String(c.body || '').startsWith(ASKS))) return '';
  if (!got || got.settled || got.yes.act !== 'bless-with-changes' || !(card.state === 'done' || (card.state === 'sent-back' && got.back && got.back.text.startsWith(OLD_WORDS)))) return '';
  return wordsOf(got.yes);
}

// How often the tool sent the output back since the person last answered with something other than a yes. Only an answer counts:
// a plain comment asks for nothing, and a session writes with the token of the person.
function tries(comments) {
  let n = 0, back = false;
  for (const c of (comments || []).filter(answers.trusted)) {
    const r = answers.parse(c);
    // A send-back that the tool took back counts for nothing.
    if (r && byTool(r) && r.stands) n -= back ? 1 : 0;
    else if (r && byTool(r)) n += r.act === 'send-back' && r.tab === 'output' ? 1 : 0;
    else if (r && ofPerson(r) && r.act !== 'bless') n = 0;
    if (r) back = byTool(r) && r.act === 'send-back' && r.tab === 'output';
    else if (answers.handedIn(c)) back = false;
  }
  return n;
}

// The sentence the tool asks the person with, or '' where it asks nothing, or an answer or a new hand-in came since.
function waitsFor(comments) {
  const all = (comments || []).filter(answers.trusted);
  const i = all.findLastIndex((c) => def.github.bots.includes((c.user || {}).login) && String(c.body || '').startsWith(WAITS));
  if (i < 0 || all.slice(i + 1).some((c) => answers.parse(c) || answers.handedIn(c))) return '';
  return all[i].body.slice(WAITS.length).split('\n')[0].trim();
}

// The sentence for an output that waits for a second yes, because the tool sent it back after the first; '' for any other. It
// says why, and what is different since: the newest row of its Versions, and each deviation from what was blessed.
function again(card) {
  if (card.state !== 'wait-output' || !checks.isWorkItem(card.body)) return '';
  const said = answers.records(card.comments).filter((r) => !r.bad && r.tab === 'output');
  const yes = said.findLastIndex((r) => !byTool(r));
  const back = said.slice(yes + 1).filter((r) => r.act === 'send-back').pop();
  if (yes < 0 || !saysYes(said[yes]) || !back) return '';
  const row = versions.newest(versions.parse(card.body));
  const own = checks.bottomLine(checks.workItem(card.body), 'implementation').deviations.map((l) => `${l.id}: ${l.text} Why: ${l.why}`);
  return [`Bless it again: your yes ended when it went back to a worker (${back.text.split('\n')[0].slice(0, 200)})`,
    row ? `What the worker did since: ${row.cells[row.cells.length - 1]}` : '', own.length ? `Where it differs from what you blessed: ${own.join(' ')}` : ''].filter(Boolean).join(' ');
}

module.exports = { CODE, glob, rulesOf, asks, HELD, UNPROVEN, again, TRIES, WAITS, TESTS, visible, markedBy, judge, comes, moves, mayMove, headMark, HEAD_OPEN, HEAD_CLOSE, blessedHead, handedHead, tries, waitsFor, lastYes, wordsOf, openWords, ASKS, RED };
