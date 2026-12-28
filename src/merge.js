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
const steps = require('./steps.js');
const def = require('./definition.js');
const { TESTS } = require('./test-files.js');

// How often the tool sends an output back by itself before the person is asked.
const TRIES = 2;
// How a comment of the tool starts that asks the person for a word: one sentence follows, then the detail.
const WAITS = 'Waits for you: ';
// What the question promises where no rework is left and only a worker can help (tries). After a red check the tool itself tries once more.
const ONCE_MORE = 'bless it to let a worker try once more';

// How the look says of an output that a second agent reads before anybody else (the setting judgement); the round starts that reader.
const READER = 'a second agent reads it first';
// How a comment of the tool starts that holds an output for the integrator, or for a click in GitHub that only a person can make; one sentence follows.
// Neither is a question about the output. ONCE ends it: the merge looks again.
const STUCK = 'For the integrator: ';
const HAND = 'Only a person can do this in GitHub: ';
const ONCE = 'Once more: ';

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

// What runs with the rights of the tool, or says what an agent may do, is seen always: its own file, the workflows, the settings and the locks.
const GUARDED = ['.flow/', '.claude/', '.github/workflows/', '**/flow.yaml', '**/se.yaml', '.mcp.json'];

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

// What always comes to the person where the setting judgement is on, whatever `visible` or a reader says: the settings of the flow, what its agents may do,
// the tool's own file and the workflows. Of se.yaml any change counts, not only its flow part: in doubt it is theirs.
const LOCKS = ['**/flow.yaml', '**/se.yaml', '**/.claude/**', '**/.flow/**', '**/.github/workflows/**'].map(glob);
const locksOf = (files) => (files || []).map((f) => f.file).filter((f) => LOCKS.some((re) => re.test(f)));
const isOn = (x) => !['', 'off'].includes(String(x || '').trim());
// Whether the setting judgement is on for anything. `by_rule: off` switches it off too.
const judging = (settings) => isOn(settings.judgement) && isOn(settings.by_rule);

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

const asks = (l) => l.kind === 'point' && !['deviations', 'choices', 'records'].includes(l.shape) && checks.colourOf(l) === 'r' && (l.shape !== 'open points' || l.needs === 'decision' || String(l.disp || '').trim().toLowerCase() === 'person');
const rowText = (l) => `${l.id}: ${String(l.text || l.answer || l.evidence || l.question || '').replace(/\s+/g, ' ').trim().slice(0, 200)}`;

// Why an output waits where nobody gave the difference.
// How the look says of an output that nobody builds it again; the round gathers these cards by it.
const HELD = 'the base holds its work already';
const UNPROVEN = 'not proven, look by hand';
const UNSEEN = 'only the merge looks at what it changes';
const UNREAD = 'A session let its design start, and nothing shows that you said yes to it: its comment quotes no words of yours that name this issue. Read the design with the result, then bless it or send it back';

// A fault that an agent found in an output, with its evidence: a worker's, and from the second one on the integrator's. No such word is an answer of the person.
const faulty = ({ word, fixes }) => ({ to: fixes > 1 ? 'stuck' : 'back', why: `an agent (${word.by || 'not named'}) found a fault in it: ${word.evidence.replace(/\s+/g, ' ')}`, notes: [], fault: word });
// Whether an issue is a release: that goes out with the yes of the person alone.
const isRelease = (card) => String(checks.workItem(card.body).front.kind || '').trim().toLowerCase() === 'release';

// What happens to an output that waits, by one rule: { to, why, notes }.
//   accept  its design has the yes of the person or of the rule (`design` says whose: 'session' is a yes that a session entered with the words of the person), each check of it is green, and nothing a person sees has changed;
//           or it is a step of the process that says `bless: no`, and each check of it is green (`design`: 'step')
//   same    it changes no file, and the base has its work already (`stood`: the commit, in words): it is closed, and nobody is asked
//   back    a check that is not green, or no branch: a worker gets it back, once, for what it can do
//   ask     the same once more, or each such row says already what stands in the way (`stands`): the person gets it, with why
//   held    the base holds its work already (`held`: the proof): nobody builds it again
//   wait    it waits for the review of the person: a change they see, a question to them, their own mark with-person
// Only with a `reader` (the setting judgement; what src/design-rule.js `readerOf` found on the card), who reads what else would wait for the person:
//   look    a second agent has to read it, and why
//   stuck   it is the integrator's
//   accept  has `reader` too, where one read it; ask is then the one point that the reader has for the person, and back the fault that an agent found
// The worker does not say so: `files` is the difference of the build. `notes`: what the worker did on its own (choices,
// deviations, open points), a line each, for the record. `branch`: whether the card's branch is there. `marked`: markedBy.
// `byRule`: why the setting by_rule leaves it to the person, or ''. `settings`: the project's, for who does a step.
// `unfit`: the look has the branch, and the hand-in does not name its commit, so there is no difference to read.
function judge(card, { files = null, visible: setting = '', branch = true, marked = 'person', held = '', byRule = '', settings, stood = '', reader = null, unfit = false } = {}) {
  const wait = (why) => ({ to: 'wait', why, notes: [] });
  const step = steps.isStep(card.body);
  if ((card.marks.withPerson && (step || marked !== 'tool')) || steps.withYou(card.body, settings)) return wait('it has the mark with-person');
  // Reworks that are left: one before the person is asked. A reader's project gives two, then one to a stronger worker, and then it is the integrator's.
  const left = tries(card.comments) < (reader ? TRIES + 1 : 1);
  const stuck = (why) => ({ to: 'stuck', why, notes: [] });
  const rework = (why) => (left ? { to: 'back', why, notes: [] } : stuck(why));
  const word = reader && reader.word;
  if (word && word.found === 'fix' && !held) return faulty(reader);
  if (waitsFor(card.comments)) return wait('the tool asked the person about it');
  // They took their yes back, and nobody has handed it in since: it is theirs to say what comes next, and no worker gets it.
  const latest = answers.newest(card.comments);
  if (latest && latest.act === 'take-back' && !card.comments.slice(card.comments.indexOf(latest.c) + 1).some(answers.handedIn)) return wait('the person took their yes back');
  if (held) return { to: 'held', why: held, notes: [] };
  if (word && word.found === 'seen') return { to: 'ask', why: word.evidence, notes: [], reader: word };
  if (reader && stopped(card.comments)) return stuck(stopped(card.comments).why);
  const none = 'it is no work item, so nothing says whether its checks are green';
  if (!checks.isWorkItem(card.body)) return reader ? rework(none) : wait(none);
  const { lines, loose } = checks.bottomLine(checks.workItem(card.body), 'implementation');
  const red = lines.filter((l) => l.kind !== 'point' && l.kind !== 'field' && !l.fact && l.met !== 'yes');
  // What is missing comes first: what is met would fill the line.
  const says = (l) => { const s = String(l.evidence || ''); return l.met === 'partly' && checks.partsOf(s) ? s.slice(s.indexOf(PARTLY[1])) : s; };
  const bad = (rows) => rows.map((l) => `${l.id} is not green (${l.met || 'no answer'}: ${says(l).slice(0, 200)})`).concat(branch ? [] : ['it has no branch, so there is nothing to merge']).join('; ');
  const undone = red.filter((l) => !checks.inWay(l.evidence));
  if ((undone.length || !branch) && left) return { to: 'back', why: bad(undone), notes: [] };
  // The person reads all of a provisional output, so what stands in its way is no question of its own.
  const ahead = 'it is provisional: the person reviews its design, its decisions and its result together';
  if ((card.marks.provisional || answers.ahead(card.comments)) && branch && !undone.length) return wait(ahead);
  if (reader && (red.length || !branch)) return stuck(bad(red));
  if (red.length || !branch) return { to: 'ask', why: bad(red), notes: [], stands: undone.length || !branch ? [] : red.map((l) => `${l.id}: ${checks.inWay(l.evidence)}`) };
  const said = answers.records(card.comments);
  const mine = said.filter(ofPerson);
  if (mine.some((r) => r.tab === 'output' && answers.isNo(r))) return wait('the person sent it back before, or took their yes back');
  if (step && !steps.needsNoBless(card.body)) return wait('it is a step of the process, and the person blesses its result');
  // The yes to the design: the person's, or the tool's by the rule (src/design-rule.js), whichever came last.
  const design = said.filter((r) => !r.bad && !r.integrator && r.tab === 'input').pop();
  if (!step && (!design || !saysYes(design))) return wait('neither the person nor the rule let its design start');
  const whose = step ? 'step' : byTool(design) ? 'rule' : design.by === 'session' ? 'session' : 'person';
  const changed = !step && !bless.standsFor(card.body, design) && 'its design has changed since its yes';
  if (changed && (!reader || whose === 'rule')) return wait(changed);
  if (reader && loose.length) return rework(`there is a text under ${loose[0].list} that is no row`);
  const questions = lines.filter(asks).map((l) => l.id).concat(loose.map((l) => `a text under ${l.list}`));
  if (questions.length) return wait(`${questions.join(', ')} asks the person`);
  // No setting lets in a result whose design no person has read.
  if (whose === 'session' && !answers.heardDesign(design, card.number)) return wait(UNREAD);
  if (byRule) return wait(byRule);
  const locks = reader ? locksOf(files) : [];
  if (locks.length) return wait(`it changes a setting or a lock: ${locks.slice(0, 5).join(', ')}`);
  if (reader && isRelease(card)) return wait('it is a release, and that goes out with the yes of the person');
  // What a reader has to say even where nobody would notice the result.
  const first = !reader || word ? '' : changed ? 'its Design is not the one that the person blessed' : whose === 'session' ? 'a session entered the yes to its design: are its words about this issue?' : '';
  if (first && files) return { to: 'look', why: first, notes: [] };
  // Nothing to read, and nothing to say yes to: the base has the work, or a worker did not see that it has not.
  if (files && !files.length && stood) return { to: 'same', why: stood, notes: lines.map(rowText), design: whose };
  if (files && !files.length && !tries(card.comments)) return { to: 'back', why: `it changes nothing, and its Implementation names no commit that has its work: write "${IN_BASE} <commit>" there. The commit is newer than the issue, changed a file of its \`where\`, and was not taken out again`, notes: [] };
  const unsaid = !step && !String(setting).trim();
  if (unsaid && !reader) return wait('the project does not say what a person sees (the setting visible)');
  if (!files) return reader && unfit ? rework('its hand-in does not name the commit that its branch is at') : wait(UNSEEN);
  if (!files.length) return reader ? stuck('it changes nothing, and no commit that it names has its work') : wait('it changes nothing, so the person says whether that is right');
  // The project said that the step decides nothing, so what it changes asks nobody, but for what runs with the rights of the tool.
  const seen = unsaid ? files.map((f) => f.file) : visible(files, step ? '!**' : setting);
  const may = `a person may see what it changes: ${seen.slice(0, 5).join(', ')}${seen.length > 5 ? ` and ${seen.length - 5} more` : ''}`;
  if (seen.length && !reader) return wait(may);
  if (seen.length && whose === 'rule') return wait(`${may}; and they have read neither its design nor the result`);
  if (seen.length && !word) return { to: 'look', why: may, notes: [] };
  return { to: 'accept', why: '', notes: lines.map(rowText), design: whose, ...(word ? { reader: word } : {}) };
}

// A card with two labels of a state, one of them that of an output: a move was cut short.
const cut = (card) => !card.state && def.states.filter((s) => s.labels.some((l) => card.labels.includes(l))).map((s) => s.id).some((id, i, all) => all.length > 1 && ['done', 'wait-output'].includes(id));
// The open cards that the merge looks at: those with the yes, those that wait and may need none, and those that a look left between two states.
const comes = (card) => card.open && (card.state === 'done' || cut(card) || (card.state === 'wait-output' && !card.marks.parked));
// Whether a look of the merge may merge the card with no word of the person: then a round has work with it, though no worker
// has. What it changes only the merge can see, so an output that hangs on that alone counts.
function moves(card, settings) {
  if (settings.merge !== 'on' || !comes(card) || card.blockedBy.length) return false;
  if (card.state === 'done' || cut(card) || yesBefore(card, settings)) return true;
  return judge(card, { visible: settings.visible, marked: 'tool', settings, reader: judging(settings) ? { word: null, fixes: 0 } : null }).why === UNSEEN;
}
// The sentence for an output that waits because no person has read its design, or ''.
const unread = (card, settings = {}) => (card.state === 'wait-output' && judge(card, { visible: settings.visible, marked: 'tool', settings }).why === UNREAD ? `${UNREAD}.` : '');
// Whether its comments may still say so: without them an output is not asked about in vain.
const mayMove = (card, settings) => settings.merge === 'on' && comes(card) && !card.blockedBy.length && (card.state === 'done' || steps.needsNoBless(card.body) || !!String(settings.visible).trim() || judging(settings));

// ---------- the commit ----------

const MARK = 'flow:head';
// Before and after the commit, so that a step of src/acts.js can put in the one GitHub answers.
const HEAD_OPEN = `\n\n<!-- ${MARK} {"sha":"`;
const HEAD_CLOSE = '"} --' + '>';
const headMark = (sha) => (sha ? HEAD_OPEN + sha + HEAD_CLOSE : '');
// The tool sets it on a line of its own, and last: what stands before it may be words that it repeats.
const HEAD = new RegExp(`^<!-- ${MARK} \\{"sha":"([0-9a-f]{40})"\\} -{2}>$`, 'gm');
const headIn = (t) => [...t.replace(/\r\n/g, '\n').matchAll(HEAD)].pop();
// The runner's report names the branch and the start of the commit, after the words of the agent.
const REPORTED = /Branch `[^`\n]+` at `([0-9a-f]{7,40})`/g;

// Whether a comment may say which commit waits: a hand-in, or a word of the bot of GitHub, such as the question that names where the branch is now, each as it was written. A session writes
// with the person's token, and may change each comment, the bot's too. So its mark in any other comment, or one that it put in later, would bring work under their yes that they never saw.
const changed = (c) => !!c.updated_at && c.updated_at !== c.created_at;
const saysHead = (c) => answers.trusted(c) && !changed(c) && (byBot(c) || answers.handedIn(c));

// The commit the newest yes to the output was for, or its first letters; '' where nothing names it. A yes of the tool that a session wrote, and that names an earlier one, is for the
// commit of that one: it only says that it stands. One that the bot wrote may go on over a join.
function blessedHead(comments) {
  const all = (comments || []).filter(answers.trusted), said = answers.records(all).filter((r) => r.tab === 'output' && saysYes(r));
  let yes = said.pop();
  while (yes && byTool(yes) && yes.stands && !byBot(yes.c)) { const { stands } = yes; while (said.length && said[said.length - 1].c.id !== stands) said.pop(); yes = said.pop(); }
  return yes ? handedHead(all.slice(0, all.indexOf(yes.c) + 1)) : '';
}

// The commit the newest hand-in names, the same way.
function handedHead(comments) {
  const before = (comments || []).filter(saysHead).map((c) => String(c.body || '')).reverse();
  const marked = before.map(headIn).find(Boolean);
  if (marked) return marked[1];
  // A hand-in of an earlier version has no mark.
  const old = before.filter((t) => t.startsWith('Handed in by the runner')).map((t) => [...t.matchAll(REPORTED)].pop()).find(Boolean);
  return old ? old[1] : '';
}

// ---------- the test of the merge (the setting merge_test) ----------

// How the look says of an output that nobody has tested it; the round and `waiting` name these to the integrator.
const UNTESTED = 'waits for its test';
// The record of a test, at the head of its comment: what stands further down may be words of the test. Nothing in it can end the mark.
const testMark = (r) => `<!-- flow:tested ${JSON.stringify(r).replace(/[<>]/g, (x) => `\\u00${x.charCodeAt(0).toString(16)}`)} --` + '>\n';
// What a run of the test proves: { green, ran, passed, failed, not_run, why, none }. An exit of 0 alone proves nothing, for a command that chose no test ends
// so too. `result`: the counts that the command wrote, as text. `none`: why it is no result, neither green nor red. `why`: the command's own words on
// why no test uses the change; only with them nothing that ran is green.
function proves(code, result) {
  const none = (text, more = {}) => ({ ...more, green: null, none: text });
  let r;
  try { r = JSON.parse(result); } catch (e) { r = null; }
  if (!r || typeof r !== 'object') return none('it gave no counts of its tests (FLOW_RESULT)');
  const { ran, passed, failed, not_run } = r, n = { ran, passed, failed, not_run };
  if (!Object.values(n).every((x) => Number.isSafeInteger(x) && x >= 0) || passed + failed !== ran) return none('its counts do not fit each other');
  const why = typeof r.why === 'string' ? r.why.replace(/\s+/g, ' ').trim().slice(0, 300) : '';
  if (!ran && (code !== 0 || !why)) return none(code === 0 ? 'nothing ran, and it does not say why' : 'nothing ran', n);
  return { ...n, ...(ran ? {} : { why }), green: code === 0 && !failed };
}
const TESTED = new RegExp('^<!-- flow:tested (\\{[^\\n]*\\}) --' + '>\\n');
function tests(comments) {
  return (comments || []).filter(answers.trusted).flatMap((c) => {
    const m = TESTED.exec(String(c.body || '').replace(/\r\n/g, '\n'));
    try { return m ? [{ ...JSON.parse(m[1]), c }] : []; } catch (e) { return []; }
  });
}
// What the newest test says of a join: { green, record }, `green` null where none counts, with `why`. `tree`: the files of the join, or '' where only
// the base is known. The join is made anew by each who makes it, with their name and the time in it, so its hash is never the same twice; the same
// files on the same base are the same join, and what the merge puts into the base. A red one from before the newest yes counts no more: that yes asks for one more test.
function testOf(comments, { base, tree = '', command, name = 'the base' }) {
  const said = tests(comments).filter((r) => r.command === command && r.base === base && (!tree || r.tree === tree)).pop();
  const yes = answers.newest(comments);
  const at = `${name} at ${base.slice(0, 7)}`;
  if (said && said.none) return { green: null, why: `its test with ${at} has no result: ${String(said.none).slice(0, 100)}` };
  if (said && (said.green === true || !yes || comments.indexOf(said.c) > comments.indexOf(yes.c))) return { green: said.green === true, record: said };
  const last = tests(comments).pop();
  const but = said ? 'its newest test is red, and from before the newest yes' : !last ? '' : last.command !== command ? 'its newest test was of another command' : last.base !== base ? `its newest test was with ${name} at ${String(last.base).slice(0, 7)}` : 'its branch has changed since its newest test';
  return { green: null, why: `nobody has run the test of the setting merge_test on it with ${at}${but ? ` (${but})` : ''}` };
}
// Whether a blessed output has yet to be tested with this base. Whether its branch has changed since, only the look of the merge sees.
const untested = (card, settings, base) => card.kind === 'card' && card.open && card.state === 'done' && !card.blockedBy.length && !openWords(card)
  && testOf(card.comments || [], { base, command: settings.merge_test }).green === null;

// ---------- what comes after a merge that did not go ----------

// A question to the person that the tool wrote: its own, or that of a worker, which goes out with the token of a person (`release --asks`).
const isAsked = (c) => answers.ofTool(c) && String(c.body || '').startsWith(WAITS);
// Why nobody builds a design ahead that a worker gave back with a question, or ''.
const openQuestion = (comments) => (waitsFor(comments) ? 'a worker asked the person something about it, and nobody has answered yet' : '');
const byBot = (c) => def.github.bots.includes((c.user || {}).login);

// The state that the newest word of the tool gives an output, '' where the newest word is not the tool's. A card that is in two states was left between
// them, for the word stands before the labels.
function toolSays(comments) {
  for (const c of (comments || []).filter(answers.trusted).reverse()) {
    // The question of a worker is about a design.
    if (isAsked(c)) return byBot(c) ? 'wait-output' : '';
    const r = answers.parse(c);
    if (r) return r.tab === 'output' && byTool(r) ? (r.act === 'send-back' ? 'sent-back' : 'done') : '';
  }
  return '';
}

// What a send-back for a red check says before the address of the run, and what one for the words of a yes with changes said before the integrator settled them.
const RED = 'merged in is red: ';
const OLD_WORDS = 'The person blessed this output with changes. Make them,';
// The newest yes to the output that still covers its text and, where a session wrote it, holds the words of the person, where only the tool answered since and no hand-in came: { yes, back, settled }, or null. `back`:
// the tool's send-back, where that is the newest answer. `settled`: whether the tool says that this yes stands, so its words ask for nothing more.
function lastYes(card) {
  const all = (card.comments || []).filter(answers.trusted), said = answers.records(all).filter((r) => !r.bad);
  const i = said.findLastIndex((r) => !byTool(r) || (saysYes(r) && !r.stands)), yes = said[i];
  if (!yes || yes.integrator || yes.tab !== 'output' || !saysYes(yes) || !answers.heard(yes, card.number) || answers.groundless(all, yes, card.number) || !bless.standsFor(card.body, yes) || all.slice(all.indexOf(yes.c) + 1).some(answers.handedIn)) return null;
  const last = said[said.length - 1];
  return { yes, back: last !== yes && last.act === 'send-back' ? last : null, settled: said.slice(i + 1).some((r) => r.stands === yes.c.id) };
}
// The yes of the person, or of a session for them, that a take back would end, or null: to the result once the card has it, else to the design. A yes of the
// tool by the rule is none of theirs, but one that goes on with theirs is.
function standingYes(card) {
  const tab = card.state === 'done' ? 'output' : 'input';
  const r = answers.records(card.comments).filter((x) => !x.bad && x.tab === tab).pop(), yes = r && answers.behind(card.comments, r);
  return yes && ofPerson(yes) && saysYes(yes) ? yes : null;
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
// a plain comment asks for nothing, and a session writes with the token of the person. A conflict over which their yes stood
// counts no more, for the next one is of another change of the base. A red check counts still: it may be red for good. Where the tool asked
// them because no rework was left, and promised one more, their bless gives it.
function tries(comments) {
  let n = 0;
  let last = null;
  let asked = false;
  let back = false;
  for (const c of (comments || []).filter(answers.trusted)) {
    const r = answers.parse(c);
    if (isAsked(c)) asked = c.body.includes(ONCE_MORE);
    // A send-back that the tool took back counts for nothing.
    if (r && byTool(r) && r.stands) n = Math.max(0, n - (back || (last && last.conflict) ? 1 : 0));
    else if (r && byTool(r) && r.act === 'send-back' && r.tab === 'output') { n += 1; last = r; }
    else if (r && ofPerson(r)) { n = r.act !== 'bless' ? 0 : asked ? Math.min(n, TRIES - 1) : n; asked = false; }
    if (r) back = byTool(r) && r.act === 'send-back' && r.tab === 'output';
    else if (answers.handedIn(c)) back = false;
  }
  return n;
}

// The sentence the tool asks the person with, or '' where it asks nothing, or an answer or a new hand-in came since.
const asksLast = (comments) => {
  const all = (comments || []).filter(answers.trusted);
  const i = all.findLastIndex(isAsked);
  return i < 0 || all.slice(i + 1).some((c) => answers.parse(c) || answers.handedIn(c)) ? '' : all[i].body.slice(WAITS.length);
};
const waitsFor = (comments) => asksLast(comments).split('\n')[0].trim();
// Whether that question has more than its one sentence and the words that the tool puts under it.
const waitsLong = (comments) => asksLast(comments).replace(/<!--[\s\S]*?-{2}>/g, '').split(/\n\nBless it, and /)[0].trim().includes('\n');

// What holds an output for the integrator or for a hand in GitHub: { who, why }, or null where an answer, a hand-in or one more try came since.
function stopped(comments) {
  const all = (comments || []).filter((c) => answers.trusted(c));
  const kind = (c) => (answers.ofTool(c) ? [STUCK, HAND, ONCE].find((k) => String(c.body || '').startsWith(k)) : '');
  const i = all.findLastIndex(kind);
  if (i < 0 || kind(all[i]) === ONCE || all.slice(i + 1).some((c) => answers.parse(c) || answers.handedIn(c))) return null;
  return { who: kind(all[i]) === HAND ? 'person' : 'integrator', why: all[i].body.slice(kind(all[i]).length).split('\n')[0].trim() };
}

// ---------- a yes that outlives a join ----------

// The yes of the person that an output had when the tool sent it back for its merge, and that may still stand now that a worker
// handed it in again: { yes: its comment, rows, head: the commit that had it }, or null. The merge looks (standing). Null too
// where nothing could let it stand: a yes with changes, the mark with-person or provisional, a project that does not say what a person sees.
function yesBefore(card, settings) {
  if (card.state !== 'wait-output' || settings.merge !== 'on' || !String(settings.visible || '').trim() || card.marks.withPerson || card.marks.provisional || answers.ahead(card.comments) || !checks.isWorkItem(card.body) || waitsFor(card.comments)) return null;
  const said = answers.records(card.comments).filter((r) => !r.bad);
  const [had, back] = said.slice(-2);
  if (!back || !byTool(back) || back.act !== 'send-back' || !back.rows || had.tab !== 'output' || had.act !== 'bless') return null;
  // After a join before this one the newest yes is the tool's, and it names that of the person.
  const yes = byTool(had) ? said.find((r) => had.stands && r.c.id === had.stands) : had;
  if (!yes || !ofPerson(yes) || !answers.heard(yes, card.number) || yes.act !== 'bless') return null;
  return { yes: yes.c, rows: back.rows, head: blessedHead(card.comments) };
}

// An output that the tool sent back for its merge, with the yes of the person on it: { head: the commit that had the yes }, or null.
function sentForMerge(comments) {
  const [had, back] = answers.records(comments).filter((r) => !r.bad).slice(-2);
  if (!back || !byTool(back) || back.act !== 'send-back' || !back.rows || had.tab !== 'output' || had.act !== 'bless') return null;
  const head = blessedHead(comments);
  return head ? { head } : null;
}

// Whether that yes stands, by what the worker did since: { text: one sentence, asks: whether the person must say it again }.
// `byHand`: the files that differ from git's own merge of the blessed commit with the `base` that was joined, as `visible` reads
// them, each with `same`: whether the card changes the same lines of it as before; null where git cannot say it.
// `narrow(files)`: why the setting by_rule leaves them to the person, or ''.
// With a `reader` (as in judge) the answer has `to` as well: stands, ask (the person), look (a second agent reads what changed first), back (a worker) or stuck
// (the integrator). `ours`: why it is the person's all the same, whatever anybody reads, or ''.
function standing(card, before, byHand, { visible: setting, base, narrow = () => '', reader = null, ours = '' }) {
  const word = reader && reader.word;
  const theirs = (why) => ({ asks: true, ...(reader ? { to: 'ask' } : {}), text: `Bless it again: ${why.replace(/\.$/, '')}.` });
  // Who hears of a change: today the person. A reader's project knows what is a fault of the hand-in, and what a second agent can say.
  const ask = (why, to = 'look') => {
    if (!reader || to === 'ask') return theirs(why);
    if (to === 'back') return { asks: false, to: tries(card.comments) > TRIES ? 'stuck' : 'back', text: why };
    if (word) return { asks: false, to: 'stands', reader: word, text: `Your yes stands: ${why}. A second agent (${word.by}) read what changed, and nothing of it needs you: ${word.evidence.replace(/\s+/g, ' ')}` };
    return { asks: false, to: 'look', text: why };
  };
  if (word && word.found === 'fix') { const f = faulty(reader); return { asks: false, to: f.to, text: f.why, fault: word }; }
  if (word && word.found === 'seen') return { asks: true, to: 'ask', text: word.evidence.replace(/\s+/g, ' ') };
  if (reader && ours) return theirs(ours);
  // The words of a worker bring no mark and no line of their own into the sentence.
  const name = (list, q = '') => `${list.slice(0, 3).map((x) => q + x.replace(/[\x00-\x1f\x7f<>`]+/g, ' ') + q).join(', ')}${list.length > 3 ? ` and ${list.length - 3} more` : ''}`;
  if (!byHand) return ask('the tool cannot say what changed since, for its branch is not at the commit of the hand-in, or does not hold the one that you blessed, or it stands beside provisional work');
  const now = bless.rowsOf(card.body);
  if (now.design !== before.rows.design) return ask('its Design is not the one that you blessed');
  const w = checks.workItem(card.body);
  const { lines } = checks.bottomLine(w, 'implementation');
  const open = reader ? lines.filter((l) => asks(l) && now[l.id] !== before.rows[l.id]) : [];
  if (open.length) return theirs(`${name(open.map((l) => l.id))} asks you`);
  const points = Object.values(w.chapters).flatMap((c) => c.points).filter((p) => now[p.id] !== before.rows[p.id]);
  if (points.length) return ask(`the worker decided something new, ${name(points.map(rowText))}`);
  const lost = Object.keys(before.rows).filter((id) => !now[id]);
  if (lost.length) return ask(`${name(lost)} is gone from its text`, 'back');
  const red = lines.filter((l) => l.kind === 'question' && !l.fact && l.met !== 'yes' && now[l.id] !== before.rows[l.id]);
  if (red.length) return ask(`${name(red.map((l) => l.id))} is not green any more`, 'back');
  if (w.loose.length) return ask(`there is a text under ${w.loose[0].list} that is no row`, 'back');
  const files = (list) => name(list.map((f) => f.file), '`');
  const locks = reader ? locksOf(byHand) : [];
  if (locks.length) return theirs(`the join with ${base} changed ${name(locks, '`')} by hand, and that is a setting or a lock`);
  const other = byHand.filter((f) => !f.same);
  const seen = other.filter((f) => visible([f], setting).length);
  const left = byHand.length ? narrow(byHand.map((f) => f.file)) : '';
  if (left && reader) return theirs(`the join with ${base} changed ${files(byHand)} by hand, and ${left}`);
  if (seen.length) return ask(`the join with ${base} changed ${files(seen)} by hand, and you may see that`);
  if (left) return theirs(`the join with ${base} changed ${files(byHand)} by hand, and ${left}`);
  const how = !other.length ? 'the issue changes the same lines there as before' : other.length < byHand.length ? 'nobody sees that, or it is the same change as before' : 'nobody sees that';
  return { asks: false, ...(reader ? { to: 'stands' } : {}), text: `Your yes stands: the join with ${base} changed ${byHand.length ? `only ${files(byHand)} by hand, and ${how}` : 'nothing by hand'}.` };
}

// The sentence for an output that waits for a second yes, because the tool sent it back after the first; '' for any other, and
// while the merge has yet to look whether the first one stands. It says why, and what is different since: the newest row of its
// Versions, and each deviation from what was blessed.
function again(card, settings) {
  // With the setting judgement on the merge says itself who is asked, and a second agent may read it first.
  if (card.state !== 'wait-output' || !checks.isWorkItem(card.body) || yesBefore(card, settings) || judging(settings)) return '';
  const said = answers.records(card.comments).filter((r) => !r.bad && r.tab === 'output');
  const yes = said.findLastIndex((r) => !byTool(r));
  const back = said.slice(yes + 1).filter((r) => r.act === 'send-back').pop();
  if (yes < 0 || !saysYes(said[yes]) || !back) return '';
  const row = versions.newest(versions.parse(card.body));
  const own = checks.bottomLine(checks.workItem(card.body), 'implementation').deviations.map((l) => `${l.id}: ${l.text} Why: ${l.why}`);
  return [`Bless it again: your yes ended when it went back to a worker (${back.text.split('\n')[0].slice(0, 200)})`,
    row ? `What the worker did since: ${row.cells[row.cells.length - 1]}` : '', own.length ? `Where it differs from what you blessed: ${own.join(' ')}` : ''].filter(Boolean).join(' ');
}

module.exports = { READER, STUCK, HAND, ONCE, stopped, judging, faulty, proves, UNTESTED, testMark, testOf, untested, CODE, glob, rulesOf, asks, HELD, UNPROVEN, UNREAD, unread, again, TRIES, WAITS, ONCE_MORE, TESTS, visible, markedBy, judge, comes, moves, mayMove, yesBefore, sentForMerge, standing, headMark, HEAD_OPEN, HEAD_CLOSE, blessedHead, handedHead, toolSays, tries, waitsFor, waitsLong, openQuestion, lastYes, standingYes, wordsOf, openWords, ASKS, RED };
