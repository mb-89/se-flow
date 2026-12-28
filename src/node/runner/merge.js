// The merge of the blessed outputs, with no integrator (SPEC R5.c, R5.o): the job of the workflow flow-merge. One look
// takes the cards whose output has its yes, one after the other, until none is left:
//   0. an output with no yes gets the tool's, where the one rule accepts it (src/merge.js judge), or goes back to a worker: the rule reads the difference;
//   1. the newest base is merged into the card's branch here, by git;
//   2. the check (runner_check) runs on exactly that commit;
//      Where the setting merge_test names the project's own test, that check is the record of it on the card, for exactly this join: an integrator runs
//      it on their own machine (src/commands/tested.js), and without one nothing merges. Such a record stops a slip, not a liar: an agent that
//      wants to cheat can write one by hand;
//   3. green, and every line of the change has the yes of its issue (src/node/covered.js): its pull request is merged, for that commit alone. Where the base has moved, it starts again at 1. A rule of
//      the base that asks for a pull request or for the check holds for the tool as for everybody. Then the card closes;
//   4. a yes with changes goes back for the changes. A conflict or a red check: the card goes back for rework with the reason, at most TRIES times; then it waits for
//      the person (src/merge.js).
// The job runs no code of the project and no agent: it reads commits as data. What GitHub does not answer changes nothing,
// and the next round tries again.
const { called } = require('../../named.js');
const def = require('../../definition.js');
const acts = require('../../acts.js');
const travel = require('../../travel.js');
const merge = require('../../merge.js');
const answers = require('../../answers.js');
const bless = require('../../template/bless.js');
const { fromIssue, unmarked } = require('../../card.js');
const { WORKFLOWS } = require('./workflows.js');
const project = require('../project.js');
const { fromFiles } = require('../../settings.js');
const { chapter: textOf } = require('../../body.js');
const checks = require('../../template/checks.js');
const { isStep } = require('../../steps.js');
const { in_way: IN_WAY } = require('../../template/work-item.js');
const held = require('./held.js');
const provisional = require('../../provisional.js');
const { moved, plain: placed } = require('../../moved.js');
const { trailers } = require('../../release-note.js');
const { narrowed, groupOf, readerOf } = require('../../design-rule.js');
const { FILE } = require('../../manifest.js');
const { causeIn } = require('./cause.js');
const { repository, MOST_FILES } = require('../repository.js');
const { shared, WORK } = require('../shared.js');
const { needsOf } = require('../provisional.js');
const { yesOf, inWords } = require('../covered.js');
const { ways, refusesWay } = require('./ways.js');

const state = (id) => def.states.find((s) => s.id === id);
const DONE = state('done').labels;
const WAITS = state('wait-output').labels;
// How often one card starts again because the base moved, before the next round takes it.
const MOVES = 5;
const POLL_S = 20;
const CHECK_MIN = 120;
// How long GitHub has to start the failed jobs of a run once more; after that the first word of the run counts.
const AGAIN_MIN = 10;
// A look takes no new card after this long: GitHub ends a job after six hours.
const LOOK_MIN = 200;

const plain = (x) => String(x).replace(/[^\w./:'() -]+/g, '?').slice(0, 300);
const short = (sha) => sha.slice(0, 7);
// The label of a card that waits for its rework.
const REWORK = def.states.find((s) => s.id === 'sent-back').labels[0];
const labels = (i) => (i.labels || []).map((l) => l.name || l);
const isDone = (i) => labels(i).some((l) => DONE.includes(l));

// The open cards that may have a merge coming (src/merge.js `comes`).
async function candidates(gh, repo) {
  const lists = await Promise.all([...DONE, ...WAITS].map((l) => gh.api('GET', `repos/${repo}/issues?state=open&labels=${encodeURIComponent(`${def.github.card},${l}`)}&per_page=100`)));
  const by = new Map(lists.flat().filter((i) => i && !i.pull_request).map((i) => [i.number, i]));
  return [...by.values()].filter((i) => merge.comes(fromIssue(i, { repo })));
}

// ---------- the check ----------

const NO_VERDICT = 'Your yes stands. The check of the merge gave no answer';

// Runs the check on a branch, and waits for it: { green, url, passed, failed }: the jobs that were green, and those that were
// not. `green` null: GitHub gave no verdict on this commit. Where the setting runner_check_jobs names jobs, they alone decide,
// and `spare` names the red ones that nobody requires.
// The jobs that decide: a list, or a text with commas; a comma in brackets belongs to the name of a job of a matrix.
const namesOf = (x) => (Array.isArray(x) ? x : String(x || '').split(/,(?![^()]*\))/)).map((y) => String(y).trim()).filter(Boolean);
// Why the jobs failed, in the words of their logs: at most three jobs, for the comment has a bound. A log that cannot be read says so.
async function causeOf(ctx, jobs) {
  const out = [];
  for (const j of jobs.slice(0, 3)) {
    let said;
    try { said = unmarked(causeIn(await ctx.gh.log(j.id))); } catch (e) { said = `Its log cannot be read: ${plain(e.message.split(';')[0])}`; }
    out.push(`${plain(j.name)}:\n\n${said}`);
  }
  return out.length ? `\n\n${out.join('\n\n')}` : '';
}
// What a run that has ended says of a commit.
async function judged({ gh, settings }, r, commit) {
  const other = r.head_sha && r.head_sha !== commit;
  const jobs = await gh.jobs(r.id);
  const must = namesOf(settings.runner_check_jobs);
  const missing = must.filter((x) => !jobs.some((j) => j.name === x));
  const ends = must.length ? jobs.filter((j) => must.includes(j.name)).map((j) => j.conclusion) : [r.conclusion];
  const green = other || missing.length ? null : ends.every((x) => x === 'success') ? true : ends.includes('failure') ? false : null;
  const red = (list) => list.map((j) => `${j.name}: ${(j.steps || []).filter((s) => s.conclusion === 'failure').map((s) => s.name).join(', ') || 'failed'}`).map(plain);
  const bad = jobs.filter((j) => j.conclusion === 'failure');
  const [failed, spare] = [green === false ? red(bad.filter((j) => !must.length || must.includes(j.name))) : [], must.length ? red(bad.filter((j) => !must.includes(j.name))) : []];
  const cause = green === false ? await causeOf({ gh }, bad.filter((j) => !must.length || must.includes(j.name))) : '';
  return { green, cause, url: r.html_url || '', failed, spare, passed: jobs.filter((j) => j.conclusion === 'success').map((j) => j.name), said: other ? 'it ran on another commit' : missing.length ? `it has no job ${missing.map((x) => `"${plain(x)}"`).join(', ')}, which the setting runner_check_jobs names; remedy: correct the setting` : r.conclusion };
}
async function check(ctx, branch, commit) {
  const { gh, settings } = ctx;
  const answer = await gh.dispatch(settings.runner_check, branch, {});
  let id = answer && answer.workflow_run_id;
  let until = ctx.now() + CHECK_MIN * 60000, once = null, red = null;
  for (;;) {
    let r = null;
    try {
      r = id ? await gh.run(id) : (await gh.runs(settings.runner_check, 50)).find((x) => x.head_sha === commit) || null;
    } catch (e) { if (!e.passing) throw e; }
    if (r) id = r.id;
    if (r && r.status === 'completed' && !(once && !(r.run_attempt > 1))) {
      const v = await judged(ctx, r, commit);
      // One red job may be the fault of the machine or of a shaky test: the failed jobs run once more before anybody hears of it.
      if (v.green !== false || once || r.run_attempt > 1) return { ...v, once };
      try { await gh.rerun(r.id); } catch (e) { return e.passing ? { ...v, green: null, said: 'its failed jobs did not start again' } : v; }
      // The jobs, and the tests that their logs name.
      once = [...v.failed, ...[...v.cause.matchAll(/^- `([^`\n]+)`$/gm)].map((m) => m[1])].slice(0, 8);
      red = { v, by: ctx.now() + AGAIN_MIN * 60000 };
      until = ctx.now() + CHECK_MIN * 60000;
      continue;
    }
    if (red && ctx.now() >= red.by && !(r && r.run_attempt > 1)) return red.v;
    if (ctx.now() >= until) return { green: null, url: (r || {}).html_url || '', failed: [], spare: [], said: `no end after ${CHECK_MIN} min` };
    await ctx.sleep(POLL_S * 1000);
  }
}

// The record of the project's own test, in the form of `check`.
const recorded = ({ repo }, { green, record }) => ({ green, url: record.c.html_url || `https://github.com/${repo}/issues`, passed: [], failed: [], spare: [], once: null, cause: green ? '' : `The test ended with ${plain(record.code)}, and that comment has its last lines.` });

// ---------- one card ----------

const byTheRule = (card) => (isStep(card.body) ? 'the step says that it needs no bless' : 'nothing visible changed');
// Who let a result in, for the message of its merge. `yes`: the newest answer; `said`: the one of the person that it goes on with, or itself.
const whoSays = (card, yes, said) => {
  const read = yes.reader ? `a second agent (${yes.reader}) read` : '';
  if (said.by === 'tool') return read ? `not read by the person: ${read} it, and found what they had said yes to` : `accepted by the rule: ${byTheRule(card)}`;
  return `${said.by === 'session' ? `on the word of the person in a chat: ${answers.wordsOf(said)}` : 'blessed by the person'}${read ? `; ${read} what changed since` : ''}`;
};

// ---------- the setting judgement ----------

// What agents said of an output at the commit `head`, where the setting judgement holds for it, else null: then all goes as without it.
function readerFor({ settings }, card, head, files) {
  if (!merge.judging(settings) || narrowed(settings.judgement, files && files.length ? files.map((f) => f.file) : whereOf(card), groupOf(card), 'judgement')) return null;
  return readerOf(card, head);
}
// Why a result waits for the person though nothing of it needs them, or '': they sent another open issue of its group back, so they are looking at it.
// The comments of the group are read once for each look, and only where something would else go in without them.
async function groupHeld(ctx, card) {
  const g = groupOf(card);
  if (!g) return '';
  ctx.groups = ctx.groups || new Map();
  if (!ctx.groups.has(g)) {
    const all = [];
    for (let page = 1; ; page += 1) {
      const got = (await ctx.gh.api('GET', `repos/${ctx.repo}/issues?state=open&labels=${encodeURIComponent(def.github.card)}&per_page=100&page=${page}`)) || [];
      all.push(...got.filter((i) => i && !i.pull_request && groupOf(fromIssue(i, { repo: ctx.repo })) === g));
      if (got.length < 100) break;
    }
    const back = [];
    for (const i of all) if (answers.records(await ctx.gh.comments(i.number)).some((r) => !r.bad && !r.integrator && r.by !== 'tool' && r.act === 'send-back')) back.push(i.number);
    ctx.groups.set(g, back);
  }
  const other = ctx.groups.get(g).find((n) => n !== card.number);
  return other ? `the person sent back #${other} of its group ${g}, and that is not done yet` : '';
}
// What holds a card for the integrator (merge.STUCK) or for a click of a person in GitHub (merge.HAND): said on the card once, for else each look would try it anew.
async function hold(ctx, card, kind, why, detail = '') {
  const n = card.number;
  ctx.say(`#${n}: ${kind}${plainer(why)}`);
  if (!ctx.dryRun && !merge.stopped(card.comments)) await ctx.request('POST', `issues/${n}/comments`, { body: answers.marked(`${kind}${plainer(why)}${detail ? `\n\n${detail}` : ''}`) });
  return false;
}
// A card goes back to a worker. Each rework is a paid run: a project's old cards go back a few at a time, and a later round takes the next ones.
async function toWorker(ctx, card, why, text, o = {}) {
  const [n, { settings, say }] = [card.number, ctx];
  const out = (await ctx.gh.api('GET', `repos/${ctx.repo}/issues?state=open&labels=${encodeURIComponent(`${def.github.card},${REWORK}`)}&per_page=100`)).filter((i) => i && i.number !== n).length;
  if (out >= settings.max_workers) { say(`#${n}: goes back to a worker later, ${out} cards wait for their rework already (max_workers is ${settings.max_workers}): ${why}`); return false; }
  say(`#${n}: ${ctx.dryRun ? 'would go' : 'goes'} back to a worker: ${why}`);
  if (!ctx.dryRun) await act(ctx, card, 'merge fails', { ...o, text });
  return !ctx.dryRun;
}
const REPAIR = (why) => `Not ready: ${why}. Repair it, and hand it in again. This is the word of the tool, and no answer of the person.`;

const read = async (ctx, n) => fromIssue(await ctx.gh.issue(n), { comments: await ctx.gh.comments(n) });
const waitsFor = async (ctx, n) => ((await ctx.gh.api('GET', `repos/${ctx.repo}/issues/${n}/dependencies/blocked_by?per_page=100`)) || []).filter((i) => i.state === 'open' && String(i.repository_url || '').toLowerCase().endsWith(`/${ctx.repo.toLowerCase()}`)).map((i) => i.number);
// A result that goes back names what waits for it (src/travel.js).
const act = async (ctx, card, name, o) => acts.perform(acts.steps(card, name, name === 'merge fails' ? { ...o, waiting: await travel.waiting(ctx.request, card) } : o).steps, ctx.request);

// The label events of a card, oldest first.
async function events(ctx, n) {
  const out = [];
  for (let page = 1; ; page += 1) {
    const got = (await ctx.gh.api('GET', `repos/${ctx.repo}/issues/${n}/events?per_page=100&page=${page}`)) || [];
    out.push(...got);
    if (got.length < 100) return out;
  }
}

// What says that the base holds the work of a card already, or null: { why, held, sure, out }. `held`: nobody builds it again. `sure`: git or its merged
// pull request proves it, so the yes of the person closes the card; else the integrator closes it with the proof (`close`).
// Without `held` something speaks for it and nothing proves it: a person looks. `out`: it was in, and was taken out again.
async function inBase(ctx, card, branch, commit) {
  const { run } = ctx.git;
  const base = ctx.git.tip(ctx.settings.runner_base);
  const word = (x, sure) => x && { why: plainer(x.held || x.look), held: !!x.held, sure: !!x.held && sure, out: !!x.out };
  const got = held.branch(run, base, commit);
  if (got) return word(got, true);
  // The base may have moved on since a squash, or the branch is gone: then its merged pull request says it.
  const pulls = (await ctx.gh.api('GET', `repos/${ctx.repo}/pulls?state=closed&per_page=20&base=${encodeURIComponent(ctx.settings.runner_base)}&head=${encodeURIComponent(`${ctx.repo.split('/')[0]}:${branch}`)}`)) || [];
  const merged = pulls.filter((x) => x.merged_at);
  const same = merged.find((x) => commit && String((x.head || {}).sha || '').startsWith(commit));
  const gone = !ctx.git.tip(branch);
  const how = (x) => `its pull request #${x.number} was merged on ${String(x.merged_at).slice(0, 10)}`;
  if (same) return word(held.landed(run, base, same.merge_commit_sha, same.number, how(same)), true);
  const id = acts.idOf(card);
  const named = (where) => held.named(run, base, { number: card.number, id: /[a-z]/i.test(id) ? id : '', where });
  let said = named(whereOf(card));
  // A file that is not in the base any more may have another name today. Where no commit names the card, that changes nothing.
  const there = (f) => { try { run(['cat-file', '-e', `${base}:${placed(f)}`]); return true; } catch (e) { if (e.fault) throw e; return false; } };
  const missing = !said || said.held ? [] : whereOf(card).filter((f) => !there(f));
  const now = missing.length ? await moved(ctx.request, missing, { base: ctx.settings.runner_base, since: card.createdAt, there }) : [];
  if (now.length) said = named(whereOf(card).concat(now));
  // While the branch is there it may simply be new work, and the words be about something else.
  if (!gone) return said && said.held ? { ...word(said), held: false, sure: false } : null;
  if (said && (said.held || said.out)) return word(said, false);
  if (merged[0]) return { why: `${how(merged[0])}, at another commit than the hand-in names`, held: false, sure: false };
  return word(said, false);
}
// A sentence of git's words: no mark and no line of its own.
const plainer = (x) => x.replace(/[\x00-\x1f\x7f<>`]+/g, ' ').slice(0, 300);
// For a hand-in that changes no file: what git says of the commit that its worker names (held.told), or null.
function shown(ctx, card) {
  const [{ run }, base, id, where] = [ctx.git, ctx.git.tip(ctx.settings.runner_base), acts.idOf(card), whereOf(card)];
  const says = held.named(run, base, { number: card.number, id: /[a-z]/i.test(id) ? id : '', where });
  if (says && says.out) return { out: says.look || says.why };
  return held.told(run, base, { number: card.number, where, made: card.createdAt, text: (textOf(card.body, 'Implementation') || { inner: '' }).inner });
}
const whereOf = (card) => checks.listOf(checks.workItem(card.body).front.where || []).map(String);

// An output that comes back after a yes of the person: 'stands' where that yes holds over the join, 'asks' where the person hears
// what is new, each said on the card; 'back' where a worker has it again, 'left' where it stays as it is, for a second agent or the integrator (the setting judgement); '' where there is nothing of the kind to say (src/merge.js yesBefore, standing).
async function overJoin(ctx, card, branch) {
  const [{ settings, git: repo }, n] = [ctx, card.number];
  const base = settings.runner_base;
  const before = merge.yesBefore(card, settings);
  const tip = before && repo.tip(branch);
  if (!tip || ((await inBase(ctx, card, branch, tip)) || {}).held) return '';
  const head = merge.handedHead(card.comments);
  // On the shared branch of provisional work it stands beside that of others, and its merge makes a commit of its own: no comparison
  // with git's merge says what is new. And where its join brought the provisional work of another issue along, no yes stands for that.
  const S = shared(repo, { base, branch: settings.provisional_branch });
  S.look();
  const beside = S.of(n).length > 0 || S.stands(tip);
  const byHand = !beside && head && tip.startsWith(head) && before.head ? repo.byHand(before.head, tip, repo.tip(base)) : null;
  const reader = readerFor(ctx, card, head, head && tip.startsWith(head) ? repo.difference(repo.tip(base), tip) : null);
  const got = merge.standing(card, before, byHand, { visible: settings.visible, base, narrow: (files) => narrowed(settings.by_rule, files, groupOf(card)), reader, ours: beside ? 'it stands beside provisional work' : '' });
  // An answer that asks nobody comes only where the setting judgement is on.
  if (reader && ['look', 'back', 'stuck'].includes(got.to) || got.reader) {
    const theirs = got.to === 'look' || got.reader ? await groupHeld(ctx, card) : '';
    if (theirs) Object.assign(got, { to: 'ask', asks: true, reader: null, text: `Bless it again: ${theirs}.` });
    else if (got.to === 'look') { ctx.say(`#${n}: ${merge.READER}: ${plainer(got.text)}`); return 'left'; }
    else if (got.to === 'back') return (await toWorker(ctx, card, plainer(got.text), REPAIR(got.text))) ? 'back' : 'left';
    else if (got.to === 'stuck') { await hold(ctx, card, merge.STUCK, got.text); return 'left'; }
  }
  ctx.say(`#${n}: ${ctx.dryRun ? 'a real look would say: ' : ''}${got.text}`);
  if (!ctx.dryRun) await (got.asks ? act(ctx, card, 'merge waits', { text: got.text, head: tip }) : act(ctx, card, 'pass', { text: got.text, stands: before.yes.id, reader: (got.reader || {}).by }));
  return got.asks ? 'asks' : 'stands';
}

// The other outputs that change a file of this one, for a merge is what makes them conflict: a sentence for each, in the order in
// which the look takes them. The files of the setting shared_files, in which parts only register themselves, are left out.
function meets(ctx, card, tip) {
  const base = ctx.git.tip(ctx.settings.runner_base);
  const shared = namesOf(ctx.settings.shared_files);
  const mine = new Set(ctx.git.changes(base, tip).filter((f) => !shared.includes(f)));
  return (ctx.others || []).filter((c) => c.number !== card.number).flatMap((c) => {
    const there = ctx.git.tip(acts.branchOf(c));
    const same = there ? ctx.git.changes(base, there).filter((f) => mine.has(f)) : [];
    return same.length ? [`${called(c)} changes ${same.slice(0, 5).map((f) => `\`${plain(f)}\``).join(', ')}${same.length > 5 ? ` and ${same.length - 5} more` : ''} too`] : [];
  });
}

// One card: true where something has changed on it.
async function one(ctx, n, blocked = false) {
  const { gh, settings, say } = ctx;
  const base = settings.runner_base;
  const repo = ctx.git;
  let card = await read(ctx, n);
  // A look that died between two labels ends here what it began.
  const both = card.open && !card.state ? def.states.filter((s) => s.labels.some((l) => card.labels.includes(l))) : [];
  const to = both.length > 1 && merge.toolSays(card.comments);
  if (to && both.some((s) => s.id === to)) {
    say(`#${n}: a move to ${to} was cut short; ${ctx.dryRun ? 'a real look would end it' : 'it is ended'}.`);
    if (ctx.dryRun) return false;
    for (const l of both.filter((s) => s.id !== to).flatMap((s) => s.labels).filter((x) => card.labels.includes(x))) await ctx.request('DELETE', `issues/${n}/labels/${encodeURIComponent(l)}`);
    return true;
  }
  const branch = acts.branchOf(card);
  await repo.fetch();
  if (card.state === 'wait-output' && card.marks.parked) return false;
  const over = await overJoin(ctx, card, branch);
  if (over === 'left') return false;
  if (over && (ctx.dryRun || over !== 'stands')) return !ctx.dryRun;
  if (over) card = await read(ctx, n);
  if (card.state === 'wait-output') {
    const head = merge.handedHead(card.comments);
    const tip = repo.tip(branch);
    const marked = card.marks.withPerson ? merge.markedBy(card, await events(ctx, n)) : '';
    const files = head && tip.startsWith(head) ? repo.difference(repo.tip(base), tip) : null;
    const there = await inBase(ctx, card, branch, tip || head);
    const stood = files && !files.length && !(there && there.out) ? shown(ctx, card) : null;
    const reader = readerFor(ctx, card, head, files);
    let got = merge.judge(card, { reader, unfit: !!tip, files, stood: (stood && stood.why) || '', settings, visible: settings.visible, branch: !!tip, marked, held: there && there.held ? there.why : '', byRule: narrowed(settings.by_rule, stood && stood.files ? stood.files : files && !files.length ? whereOf(card) : (files || []).map((f) => f.file), groupOf(card)) });
    const kept = reader && ['look', 'accept', 'same'].includes(got.to) ? await groupHeld(ctx, card) : '';
    if (kept) got = { to: 'wait', why: kept };
    if (got.to === 'held') { say(`#${n}: ${merge.HELD}: ${got.why}`); return false; }
    // Nothing proves it, and something speaks for it: that is no reason to build it again.
    if (there && got.to !== 'same' && !got.fault && (!tip || (files && !files.length) || ['back', 'ask'].includes(got.to))) { say(`#${n}: ${merge.UNPROVEN}: ${there.why}`); return false; }
    const o = { unmark: marked === 'tool' };
    if (got.to === 'wait') { ctx.quiet(`#${n}: waits for the person: ${files ? got.why : got.why.replace('only the merge looks at what it changes', 'its hand-in does not name the commit its branch is at')}.`); return false; }
    if (got.to === 'look') { say(`#${n}: ${merge.READER}: ${plainer(got.why)}`); return false; }
    if (got.to === 'stuck') return hold(ctx, card, merge.STUCK, got.why);
    if (got.to === 'back') return toWorker(ctx, card, got.why, reader ? REPAIR(got.why) : `Not ready for the person: ${got.why}. Make it so, and hand it in again. Where it cannot be done now, end the Evidence of that row with "${IN_WAY} <why>.": the person reads it then.`, o);
    if (got.to === 'ask' && got.reader) {
      say(`#${n}: ${ctx.dryRun ? 'would wait' : 'waits'} for the person, with the question of a second agent: ${plainer(got.why)}`);
      if (!ctx.dryRun) await act(ctx, card, 'merge waits', { ...o, text: got.why.replace(/\s+/g, ' '), detail: `A second agent (${got.reader.by}) read it, and this is the one point for you.`, head: tip || head });
      return !ctx.dryRun;
    }
    if (got.to === 'ask') {
      const why = got.stands.length ? `A check of it is not green, and its worker says what stands in the way: ${plainer(got.stands.join('; '))}.` : 'A worker had it once more, and a check of it is still not green.';
      say(`#${n}: ${ctx.dryRun ? 'would wait' : 'waits'} for the person, ${got.stands.length ? 'its worker says what stands in the way' : 'after a worker had it once more'}: ${got.why}`);
      if (!ctx.dryRun) await act(ctx, card, 'merge waits', { ...o, text: `${why} Bless it as it is, or send it back with a word on how to go on.`, detail: got.why, head: tip || head });
      return !ctx.dryRun;
    }
    const WHOSE = { rule: 'Its design started by the rule', session: 'A session let its design start, and says there on what word of the person' };
    const some = (all) => all.slice(0, 50).join('\n') + (all.length > 50 ? `\n- and ${all.length - 50} more` : '');
    const mine = got.notes.length ? `\n\nWhat the worker did on its own, to read later:\n\n${some(got.notes.map((l) => `- ${unmarked(l)}`))}` : '';
    if (got.to === 'same') {
      say(`#${n}: ${ctx.dryRun ? 'would be closed' : 'closed'} by the rule: it changes nothing, and ${plainer(got.why)}.`);
      if (ctx.dryRun) return false;
      await act(ctx, card, 'pass', { ...o, text: `Accepted by the rule: it changes nothing, so there is nothing to read. ${WHOSE[got.design] || 'The person blessed its design'}, and its checks are green.${mine}` });
      await act(ctx, await read(ctx, n), 'merge', { text: `Its work is in \`${base}\` already: ${plainer(got.why)}. The hand-in changes no file.` });
      return true;
    }
    const names = files.map((f) => `- \`${plain(f.file)}\``);
    const why = byTheRule(card);
    if (got.reader) {
      const text = `Accepted without the person: a second agent (${got.reader.by}) read it, and found what they said yes to. This is the word of the tool, and no yes of the person.\n\n${unmarked(got.reader.evidence)}\n\n${WHOSE[got.design] || 'The person blessed its design'}, its checks are green, and it changes only these files:\n\n${some(names)}${mine}\n\nIt goes into \`${base}\` once the check is green on the merge. To stop it, send it back.`;
      say(`#${n}: ${ctx.dryRun ? 'would go' : 'goes'} in without the person: a second agent (${got.reader.by}) read it.`);
      if (ctx.dryRun) return false;
      await act(ctx, card, 'pass', { ...o, text, reader: got.reader.by });
    } else {
      const text = `Accepted by the rule: ${why}. ${got.design === 'step' ? 'Its' : `${WHOSE[got.design] || 'The person blessed its design'}, its`} checks are green, and it changes only these files:\n\n${some(names)}${mine}\n\nIt goes into \`${base}\` once the check is green on the merge. To stop it, send it back.`;
      if (ctx.dryRun) { say(`#${n}: would be accepted by the rule: ${why} (${files.map((f) => plain(f.file)).join(', ')}).`); return false; }
      await act(ctx, card, 'pass', { ...o, text });
      say(`#${n}: accepted by the rule: ${why}.`);
    }
    card = await read(ctx, n);
  }
  if (!card.open || card.state !== 'done') return false;

  const waits = async (text, o = {}) => {
    say(`#${n}: waits for the person. ${text}`);
    if (!ctx.dryRun) await act(ctx, card, 'merge waits', { text, ...o });
    return true;
  };
  const now = repo.tip(branch);
  const reader = readerFor(ctx, card, merge.handedHead(card.comments), now && merge.judging(settings) ? repo.difference(repo.tip(base), now) : null);
  // A yes that does not count: with a reader the output is judged like one with no yes, at the next look.
  const noYes = async (text) => {
    if (!reader) return waits(text);
    say(`#${n}: its yes does not count, so it is judged as one with none: ${text}`);
    if (!ctx.dryRun) await act(ctx, card, 'merge waits', { none: true, text: `The yes does not count, so the tool looks at this output as at one with no yes. ${text.replace(/^[^:]*: /, 'Why: ')}` });
    return !ctx.dryRun;
  };
  const yes = answers.newest(card.comments);
  if (!yes || yes.integrator) return noYes('Bless its output if it is good: nobody but an integrator has said yes to it, and the tool merges by your yes.');
  // A yes of the tool that goes on with one of the person is theirs, and Git names them.
  const said = answers.behind(card.comments, yes);
  if (answers.groundless(card.comments, yes, n)) return waits('Bless its output if it is good: a comment says that the tool said yes to it, and the tool did not write it.');
  if (provisional.unblessed(card, said)) return waits('Bless it with its design: it is provisional, and your yes was not for both.');
  if (!answers.heard(yes, n)) return noYes('Bless its output if it is good: a session wrote the yes, and the comment does not hold your words about this issue.');
  if (yes.tab !== 'output' || !bless.standsFor(card.body, yes)) return noYes('Read its output again and bless it: its text has changed since your yes.');
  if (yes.design && yes.act === 'bless' && yesOf(card).why) return waits(`Read it again and bless it: ${yesOf(card).why}.`);

  // What the person wrote with their yes may ask for work, for a talk, or for nothing. No program knows that: the integrator says it (words).
  if (merge.openWords(card)) { say(`#${n}: blessed with changes: it goes on when the integrator says what became of the words of the person.`); return false; }
  const was = repo.tip(branch);
  const head = merge.blessedHead(card.comments);
  const S = shared(repo, { base, branch: settings.provisional_branch });
  S.look();
  // Where the branch is at the tool's own commit, that names the commits it is from.
  const start = (head && S.worksIn(was).find((w) => w.startsWith(head))) || was;
  const close = async (text) => {
    if (blocked) return false;
    say(`#${n}: ${text}`);
    if (!ctx.dryRun) await act(ctx, card, 'merge', { text });
    return true;
  };
  const same = start && head && repo.onlyBase(start, head, repo.tip(base));
  const known = start ? (same ? start : '') : head;
  const there = head && S.moved(head) ? { sure: true, held: true, why: `a commit there names \`${short(head)}\`` } : known || !start ? await inBase(ctx, card, branch, known) : null;
  // Their yes to work that somebody took out of the base would wait for good, and nothing would say so.
  const takenOut = (why) => waits(`Your yes changes nothing here: its work was in \`${base}\` once and was taken out again. Send it back if it is to be built again; else close the issue.`, { detail: plainer(why), head: start || head });
  if (there && there.out) return takenOut(there.why);
  if (there && there.sure) return close(`Its work is in \`${base}\` already: ${there.why}.`);
  // Nothing to merge is no question to the person, who said yes already. The card stays done, so the integrator finds it in the
  // round's list of what stands still (src/stands.js).
  if (!start) { say(`#${n}: ${there && there.held ? merge.HELD : merge.UNPROVEN}: ${there ? there.why : `there is no branch ${branch}, and no commit names the card`}`); return false; }
  // A fault that agents know goes back, also where a yes came meanwhile: whoever said that yes did not know it, or nobody would have asked for a repair.
  if (reader && reader.word && reader.word.found === 'fix') {
    const f = merge.faulty(reader);
    return f.to === 'back' ? toWorker(ctx, card, plainer(f.why), REPAIR(f.why)) : hold(ctx, card, merge.STUCK, f.why);
  }
  const kept = reader && merge.stopped(card.comments);
  if (kept) { say(`#${n}: ${kept.who === 'person' ? merge.HAND : merge.STUCK}${kept.why}`); return false; }
  // The hand-in and the branch do not fit: with a reader that is a worker's, and the yes may stand for what comes back.
  const refit = (why, text, o) => {
    if (!reader) return waits(text, o);
    return merge.tries(card.comments) > merge.TRIES ? hold(ctx, card, merge.STUCK, why) : toWorker(ctx, card, why, REPAIR(why));
  };
  if (!head) return refit('its hand-in does not say which commits it is', 'Bless it once more: its hand-in did not say which commits it is, so the tool does not know what you said yes to.', { detail: `The branch \`${branch}\` is at \`${short(start)}\`.`, head: start });
  if (!same) return refit('commits came to its branch after the hand-in that had the yes', 'Look at its branch and bless it once more: commits came to it after the hand-in you blessed.', { detail: `You blessed \`${short(head)}\`, and the branch \`${branch}\` is at \`${short(start)}\`: https://github.com/${ctx.repo}/compare/${head}...${start}`, head: start });
  // The issues that must go in first: the person sees them as one group with this one.
  const group = async (first, why, blessed = []) => {
    ctx.waited.add(n);
    const refs = (list) => list.map((x) => `#${x}`).join(', ');
    const asks = first.filter((x) => !blessed.includes(x));
    say(`#${n}: ${why}; it goes into ${base} after ${refs(first)}${!asks.length ? '' : asks.length < first.length ? `: bless ${refs(asks)} too` : `: bless ${first.length > 1 ? 'them' : 'it'} too`}.`);
    if (!ctx.dryRun && String(first) !== String(provisional.firstOf(card.comments))) await ctx.request('POST', `issues/${n}/comments`, { body: answers.marked(`${acts.firstText(first, base, ctx.others)}${provisional.mark(first)}`) });
    return false;
  };
  // Provisional work (SPEC R5.z). A commit with its own work alone goes into the base as they read it, by git, like every other: `alone` is false. One that holds
  // the work of others too stays, and its own goes alone, as the shared branch has it.
  const REMEDY = 'remedy: node flow.html provisional';
  const ahead = provisional.is(card) || (settings.provisional || 'off') !== 'off';
  const at = repo.at(head) || start;
  const names = (list) => list.map((j) => `${short(j.commit)} "${plainer(j.subject)}"`).join(', ');
  let alone = !repo.onlyBase(was, head, repo.tip(base)) || S.stands(at);
  // Why the shared branch cannot say what the own work of a card is, or ''.
  const missing = (x, y) => (!S.of(x).length ? `its own work is not on ${S.branch}` : S.unread(x, y).length ? `${S.branch} has work of it that the yes was not for (${names(S.unread(x, y))})` : S.is(x, y) ? '' : `its newest hand-in is not on ${S.branch}`);
  if ((ahead || alone) && S.unread(n, at).length) return waits(`Read it once more and bless it: ${missing(n, at)}. \`node flow.html provisional\` puts the decisions of that work on the issue.`, { head: start });
  if (blocked) return false;
  if (alone && missing(n, at)) {
    say(`#${n}: ${missing(n, at)}; ${REMEDY}`);
    return false;
  }
  // No pull request can hold a change that is none: the yes of the person is enough, but not for work that was taken out again.
  if (start === was && !repo.difference(repo.tip(base), start).length) {
    const stood = shown(ctx, card);
    if (stood && stood.out) return takenOut(stood.out);
    if (stood || said.by !== 'tool') return close(`It changes no file, ${stood ? `and its work is in \`${base}\` already: ${plainer(stood.why)}` : 'so there is nothing to merge'}.`);
  }
  // What only a click in GitHub can do is no question about a result: the round says it once for the project.
  const click = (why, text, o) => { if (!reader) return waits(text, o); say(`#${n}: ${merge.HAND}${plainer(why)}`); return false; };
  if (!settings.runner_check && !settings.merge_test) return click('name the check that the merge asks for, in the setting runner_check', 'Merge its pull request yourself: the project names no check (the setting runner_check), and the tool merges nothing unchecked.', { head: start });
  const pull = ((await gh.api('GET', `repos/${ctx.repo}/pulls?state=open&base=${encodeURIComponent(base)}&head=${encodeURIComponent(`${ctx.repo.split('/')[0]}:${branch}`)}`)) || [])[0];
  if (!pull) return refit(`its branch ${branch} has no pull request into ${base}`, `Open a pull request from ${branch} into ${base}, then bless it once more: it has none, and the tool merges by it.`, { head: start });

  ctx.ways = ctx.ways || await ways(gh, ctx.repo, base);
  if (!ctx.ways.ways.length) return click(`allow a way of merging that is left to the tool: ${ctx.ways.why}`, `Merge its pull request yourself (${pull.html_url || `#${pull.number}`}): no way of merging is left to the tool, for ${ctx.ways.why}.`, { head: start });
  // Where the branch holds the work of others, its group says which must go first.
  const meeting = alone ? [] : meets(ctx, card, start);
  if (meeting.length) say(`#${n}: goes in first. ${meeting.join('; ')}: after it, with the new ${base} merged in.`);
  let tip = was;
  // A merge that did not go: rework while one is left, else the person.
  const failed = async (what, detail, { conflict, red } = {}) => {
    if (reader && merge.tries(card.comments) > merge.TRIES) return hold(ctx, card, merge.STUCK, `the tool had it reworked ${merge.TRIES + 1} times, and it still ${what}. Is there another way, or is it dropped? Only that is a question to the person`, detail);
    if (!reader && merge.tries(card.comments) >= merge.TRIES) return waits(`The tool had it reworked ${merge.TRIES} times, and it still ${what}. Send it back with a word on how to go on, or ${red ? 'bless it to let the tool try once more' : merge.ONCE_MORE}.`, { detail, head: tip });
    say(`#${n}: ${what}; back for rework.`);
    const rest = S.of(n).length ? 'The yes of the person ends with this: they read the output once more and bless it again. So write down what differs from what they blessed, as a row of Deviations.'
      : `Write the join into the table Versions. A row of Deviations is only for what the result now does in another way. The yes of the person stands where the join changes nothing that they see and brings no new choice; else ${reader ? 'a second agent reads what changed' : 'they read the output once more'}.`;
    if (!ctx.dryRun) await act(ctx, card, 'merge fails', { text: `The merge into \`${base}\` did not go: it ${what}. Bring the branch up to date with \`${base}\`, keep what the card asks for, and hand it in again.\n\n${detail}\n\n${rest}`, conflict });
    return true;
  };
  const byHand = (e, detail = '') => (reader ? hold(ctx, card, merge.HAND, `merge the pull request ${pull.html_url || `#${pull.number}`}, or let the tool do it (setup says how); GitHub says: ${plain(e.message)}`) : waits(`Merge its pull request yourself (${pull.html_url || `#${pull.number}`}): GitHub does not let the tool do it.`, { detail: `GitHub says: ${plain(e.message)}\n\n${detail}\`node flow.html setup\` says what the merge needs.`, head: tip }));

  const differ = (bare) => `These lines differ: ${inWords(bare)}. Take back what is not its own; what is its own, and what it lacks, write in a commit of its own.`;

  // What GitHub says that a blocked one of them waits for: its text may not name it.
  const links = new Map();
  for (let i = 0; i < MOVES; i += 1) {
    if (alone) await S.open(); else S.look();
    const from = repo.tip(base);
    if (!from) throw new Error(`the repository has no branch ${base}; expected the integration branch runner_base; remedy: fix runner_base in the project's section`);
    // What goes in: this card, and with it those that need it as it needs them.
    let cards = [{ card, head: at }];
    let works = ahead && S.of(n).length ? [at] : [];
    // What the shared branch has of them says what is theirs. Without it their commit does, and git merged that.
    const bareOf = (commit) => ((ahead || alone) && !missing(n, at) ? S.beyond(from, commit, cards.map((x) => x.card.number)) : []);
    let m = alone || repo.holds(tip, from) ? { commit: tip } : repo.merge(tip, from, `Merge ${base} into ${branch}`);
    if (m.conflicts && there) { say(`#${n}: ${merge.UNPROVEN}: it conflicts with ${base}, and ${there.why}`); return false; }
    // What a rebase or a squash brought along from others stays too, where the shared branch knows its own.
    const extra = ahead && !alone && m.commit ? bareOf(m.commit) : [];
    if (extra.length) alone = true;
    if (alone) {
      if (missing(n, at)) { say(`#${n}: ${missing(n, at)}; a later look says more.`); return false; }
      const needs = (x) => S.first(x.number, [...needsOf(x), ...provisional.firstOf(x.comments), ...(links.get(x.number) || [])]);
      const first = needs(card);
      if (first.loose.length) { say(`#${n}: it stands on the commit ${first.loose.map((x) => `${short(x.commit)} of ${S.branch} ("${plainer(x.subject)}")`).join(', ')}, which names no issue; ${REMEDY} --commit ${short(first.loose[0].commit)} --card <n>, with the issue it is the work of: that one is read once more`); return false; }
      if (!first.conflicts && first.issues.length) {
        // Those too that they need, and so on. They go in together where each of them needs this one again, also through others.
        const both = [];
        for (let next = first.issues; next.length;) {
          const need = await Promise.all(next.map(async (x) => ({ x, card: await read(ctx, x) })));
          for (const { x } of need) if (ctx.blocked.has(x)) links.set(x, await waitsFor(ctx, x));
          const closed = need.filter((x) => !x.card.open).map((x) => `#${x.x}`);
          if (closed.length) { say(`#${n}: it stands on ${closed.join(', ')}, which is closed; ${REMEDY}`); return false; }
          both.push(...need.map((x) => ({ ...x, yes: yesOf(x.card), first: needs(x.card) })));
          next = [...new Set(both.flatMap((x) => x.first.issues))].filter((x) => x !== n && !both.some((y) => y.x === x));
        }
        const ring = new Set([n]);
        for (let was = 0; was < ring.size;) { was = ring.size; for (const x of both) if (x.first.issues.some((y) => ring.has(y))) ring.add(x.x); }
        // One that conflicts with the base goes back in its own turn; where it waits for one of them, that turn never comes, and this one goes back.
        if (!both.every((x) => !(x.first.conflicts && !ctx.blocked.has(x.x)) && ring.has(x.x) && !x.first.loose.length && x.yes.head && !missing(x.x, x.yes.head))) return group(both.map((x) => x.x).sort((a, b) => a - b), 'its own work does not go alone', both.filter((x) => x.yes.head).map((x) => x.x));
        cards = [...cards, ...both.map((x) => ({ card: x.card, head: x.yes.head }))];
      }
      m = first.conflicts ? first : S.alone(cards.map((x) => x.card.number), cards.map((x) => x.head));
      works = m.works;
      const bare = m.conflicts ? [] : bareOf(m.commit);
      // No other open issue brings the rest, so waiting helps nobody.
      if (bare.length) return failed('is not what the yes was for', differ(bare));
    }
    if (m.conflicts) return failed(`conflicts with ${base}`, `In conflict: ${m.conflicts.slice(0, 20).map((f) => `\`${plain(f)}\``).join(', ')}. \`${base}\` was at \`${short(from)}\`.`, { conflict: true });
    // The project's own test: its record is the verdict, and without one nothing is written.
    const join = settings.merge_test ? { base: from, tree: repo.tree(m.commit), command: settings.merge_test, name: base } : null;
    const verdict = join && merge.testOf(card.comments, join);
    if (ctx.trial) { Object.assign(ctx.trial, { commit: m.commit, tree: join.tree, from, verdict }); return false; }
    if (join && verdict.green === null) { say(`#${n}: ${merge.UNTESTED}: ${verdict.why}; remedy: an integrator runs node flow.html tested ${n} in a checkout of the project`); return false; }
    if (m.commit !== tip && !ctx.dryRun) {
      try { await (alone ? repo.replace(m.commit, branch, tip) : repo.push(m.commit, branch)); } catch (e) { if (e.fault) throw e; return byHand(e); }
      tip = m.commit;
    }
    if (ctx.dryRun) { say(`#${n}: a real look would check it with ${base} merged in, and merge it.`); return false; }
    let c;
    try { c = join ? recorded(ctx, verdict) : await check(ctx, branch, tip); } catch (e) {
      if (![403, 404, 422].includes(e.status)) throw e;
      return byHand(e, `The check is \`${settings.runner_check}\`. `);
    }
    if (c.green === null) {
      say(`#${n}: the check gave no verdict (${c.said}) ${c.url}; a later look tries again.`);
      // The yes would stand there with nothing after it. The word changes the issue, so the next round looks at once; said once for each yes, a check that never answers starts no circle.
      const mine = card.comments.findLastIndex((x) => x.id === yes.c.id);
      if (!card.comments.slice(mine + 1).some((x) => String(x.body).startsWith(NO_VERDICT))) await ctx.request('POST', `issues/${n}/comments`, { body: answers.marked(`${NO_VERDICT} (${plain(c.said)}): ${c.url}\n\nThe tool tries again by itself. You need to do nothing.`) });
      return false;
    }
    if (!c.green && alone) {
      const first = S.before(n).filter((x) => !cards.some((y) => y.card.number === x));
      if (first.length) return group(first, `its check is red with ${base} alone (${c.url})`);
    }
    if (!c.green) return failed('fails its check', `The check with \`${base}\` at \`${short(from)}\` ${merge.RED}${c.url}${c.once ? ', also after its failed jobs ran once more' : ''}\n\n${c.failed.map((f) => `- ${f}`).join('\n')}${c.cause}`, { red: true });
    await repo.fetch();
    if (repo.tip(base) !== from) { say(`#${n}: ${base} moved while the check ran; again with the newest.`); continue; }
    // The person may have written, or the branch moved, while the check ran.
    const now = await Promise.all(cards.map((x) => read(ctx, x.card.number)));
    const heads = now.map(yesOf);
    if (now[0].state !== 'done' || ((answers.newest(now[0].comments) || {}).c || {}).id !== yes.c.id || repo.tip(branch) !== tip || heads.some((x, k) => !x.head || !cards[k].head.startsWith(x.head))) { say(`#${n}: it has changed while the check ran; left as it is.`); return false; }
    S.look();
    // Somebody may have joined more of it there while the check ran.
    const [more, bare] = [alone && missing(n, at), bareOf(tip)];
    if (more) { say(`#${n}: ${more}; it stays blessed, and a later look says more.`); return false; }
    if (bare.length) {
      say(`#${n}: nothing goes into ${base}: the change holds what no yes covers: ${inWords(bare)}. It stays blessed; ${REMEDY}, or merge what is right by hand`);
      return false;
    }
    let done;
    try {
      // GitHub does not count the check of a run that was started by hand toward a rule of the branch: its page asks to
      // report the result as a status (platform.js, check-as-status). Only jobs that were green on this commit are named.
      for (const context of c.passed) await gh.api('POST', `repos/${ctx.repo}/statuses/${tip}`, { state: 'success', context, target_url: c.url, description: 'green on this commit, run by flow-merge' });
      // A title may hold words that would close another issue.
      for (const way of [...ctx.ways.ways]) {
        // A merge commit keeps the commits of the branch with their authors; after a squash only the message names them, and holds the checkpoints.
        const tail = cards.map((x, k) => trailers({ body: x.card.body, id: acts.idOf(x.card), seen: merge.visible(repo.difference(from, tip), settings.visible).length > 0, authors: way === 'merge' || k ? [] : repo.authors(from, tip), yes: k ? answers.newest(x.card.comments) : said, issue: `${ctx.repo}#${x.card.number}`, steps: k ? [] : repo.steps(from, tip), squash: way === 'squash' })).reverse().filter(Boolean).join('\n');
        try {
          done = await gh.api('PUT', `repos/${ctx.repo}/pulls/${pull.number}/merge`, { sha: tip, merge_method: way, commit_title: `Merge ${branch}: ${card.title.replace(/#|GH-|\/issues\//gi, ' ')}`, commit_message: `The output of the card ${cards.map((x) => x.card.number).join(' and ')}, ${whoSays(card, yes, said)}.${tail || works.length ? `\n\n${[...works.map((w) => `${WORK}: ${w}`), tail].filter(Boolean).join('\n')}` : ''}` });
          break;
        } catch (e) {
          if (!refusesWay(e)) throw e;
          // The repository did not say it before. It holds for the other cards of this look too.
          ctx.ways = { ...ctx.ways, ways: ctx.ways.ways.filter((x) => x !== way) };
          if (!ctx.ways.ways.length) throw e;
        }
      }
    } catch (e) {
      if (!e.status || e.status >= 500 || e.opens != null) throw e;
      await repo.fetch();
      // A merge that went through, and whose answer was lost, is refused the second time.
      const by = await inBase(ctx, card, branch, tip);
      if (by && by.sure) return close(`Its work is in \`${base}\` already: ${by.why}.`);
      if (repo.tip(base) !== from) { say(`#${n}: ${base} moved at the last moment; again with the newest.`); continue; }
      return byHand(e, `The check is green: ${c.url}. `);
    }
    await repo.fetch();
    let late = '';
    // However it was merged, the base holds what the check saw where the files are the same.
    if (repo.tree(done.sha) !== repo.tree(tip) && join) late = ` \`${base}\` moved in the same moment, so nobody has tested the two together: run the test on \`${base}\`.`;
    else if (repo.tree(done.sha) !== repo.tree(tip)) {
      // Without the rule "up to date before merging", GitHub takes a merge into a base that has just moved.
      late = ` \`${base}\` moved in the same moment, so the check runs once more on \`${base}\`.`;
      await gh.dispatch(settings.runner_check, base, {}).catch((e) => say(`the check of ${base} did not start (${e.message.split(';')[0]}).`));
    }
    // Those that went in with it close first: a look that ends here finds this one again.
    for (const x of cards.slice(1)) { say(`#${x.card.number}: merged into ${base} with #${n}.`); ctx.left.delete(x.card.number); await act(ctx, x.card, 'merge', { text: `Merged into \`${base}\` as \`${short(done.sha)}\`, together with #${n}: neither goes without the other.` }); }
    await close(`Merged into \`${base}\` as \`${short(done.sha)}\`. The check was green with the newest \`${base}\` merged in: ${c.url}${c.once ? ` Red once, and green when the tool started it again: ${c.once.join('; ')}.` : ''}${c.spare.length ? ` Red, and not required (runner_check_jobs): ${c.spare.join('; ')}.` : ''}${meeting.length ? ` ${meeting.join('; ')}: its merge takes the new \`${base}\` first.` : ''}${late}`);
    for (const wf of String(settings.after_merge || '').split(/[\s,]+/).filter(Boolean)) {
      await gh.dispatch(wf, base).catch((e) => say(`${wf} did not start after the merge (${e.message.split(';')[0]}).`));
    }
    return true;
  }
  say(`#${n}: ${base} moved ${MOVES} times while the check ran; the next round tries again.`);
  return false;
}

// ---------- a send-back that the tool takes back ----------

// An output that the tool sent back for a red check, whose same run is green in a later attempt: the yes was for this text and this commit, and both are
// as they were, so it stands and nobody is asked. `cards`: the sent-back ones, with their comments. Answers the numbers that `stand` moved.
async function takeBack({ gh, repo, settings, cards, stand, say }) {
  const out = [];
  const none = (e) => { if (e.passing || [403, 404].includes(e.status)) return null; throw e; };
  // The person's own marks keep an issue where it is.
  for (const c of cards.filter((x) => !x.marks.withPerson && !x.marks.parked)) {
    // One that somebody moves in the same moment, or that GitHub does not answer for, holds up no other.
    try {
      const got = merge.lastYes(c);
      const id = got && got.back && (new RegExp(`${merge.RED}\\S*/${repo}/actions/runs/(\\d+)`, 'i').exec(got.back.text) || [])[1];
      const run = id && await gh.run(id).catch(none);
      if (!run || run.status !== 'completed' || !(run.run_attempt > 1) || !(await judged({ gh, settings }, run, run.head_sha)).green) continue;
      const at = await gh.api('GET', `repos/${repo}/git/ref/heads/${acts.branchOf(c)}`).catch(none);
      if (!at || at.object.sha !== run.head_sha) continue;
      await stand(c.number, { stands: got.yes.c.id, text: `${got.yes.by === 'tool' ? 'It stays accepted by the rule' : 'Your yes stands'}. The check of the merge was red once, and is green now on the same commit: ${run.html_url}. Neither the text of this issue nor its branch has changed since, so the merge goes on.` });
      say(`#${c.number}: the yes stands, for the check that sent it back is green now on the same commit.`);
      out.push(c.number);
    } catch (e) { say(`#${c.number}: whether its yes stands is not known (${e.message}); the next round asks again.`); }
  }
  return out;
}

// ---------- the look ----------

// ctx: { repo, tree, token, gh, settings, request, say, dryRun, wait, sleep, now }. Answers { changed, failed, left: [{ card, why }] }.
async function look(o) {
  // `left`: the cards that the look leaves waiting; `waited`: those of them that wait for another one.
  const ctx = { left: new Set(), waited: new Set(), now: () => Date.now(), sleep: (ms) => new Promise((r) => { setTimeout(r, ms); }), quiet: () => {}, ...o };
  ctx.git = repository(ctx);
  // What the look leaves waiting, with its last word on each: the next round says it (`leave`).
  const out = { changed: 0, failed: 0, left: [] };
  const word = {};
  for (const k of ['say', 'quiet']) { const to = ctx[k]; ctx[k] = (t) => { const m = /^#(\d+): ([\s\S]*)$/.exec(t); if (m) word[m[1]] = m[2]; to(t); }; }
  const leave = (n) => { if (word[n]) { ctx.left.add(n); out.left = [...ctx.left].map((x) => ({ card: x, why: word[x] })); } };
  // The setting judgement counts only as it stands on the base: no variable, no checkout and no branch of an agent switches it on.
  if (merge.judging(ctx.settings)) {
    await ctx.git.fetch();
    let on = 'off';
    try { on = onBase(ctx.git, ctx.settings.runner_base).values.judgement; } catch (e) { if (e.fault) throw e; ctx.say(`The setting judgement counts as off: the settings on ${ctx.settings.runner_base} cannot be read (${e.message}).`); }
    ctx.settings = { ...ctx.settings, judgement: on };
  }
  if (ctx.settings.merge !== 'on') { ctx.say('The setting merge is off: the tool merges nothing.'); return out; }
  const began = ctx.now();
  const seen = new Set();
  for (;;) {
    const open = await candidates(ctx.gh, ctx.repo);
    const all = open.filter((i) => !seen.has(i.number));
    const isBlocked = (i) => (i.issue_dependencies_summary || {}).blocked_by > 0;
    const free = all.filter((i) => !isBlocked(i));
    ctx.blocked = new Set(open.filter(isBlocked).map((i) => i.number));
    if (!free.length) {
      for (const i of all) {
        // Whether its yes stands is said at once: what it depends on may wait for that yes, where the two only go in together.
        ctx.say(`#${i.number}: waits until what it depends on is merged.`);
        try { if (isDone(i) && await one(ctx, i.number, true)) { out.changed += 1; continue; } } catch (e) { out.failed += 1; ctx.say(`#${i.number}: left as it is, ${e.message}`); }
        leave(i.number);
      }
      if (!seen.size && !all.length) ctx.say('No blessed output waits for its merge.');
      return out;
    }
    if (ctx.now() - began > LOOK_MIN * 60000) { ctx.say(`${free.length} more wait for the next round.`); return out; }
    const urgent = (i) => labels(i).includes(def.marks.urgent.label);
    // The card that most others wait for comes first.
    const opens = (i) => (i.issue_dependencies_summary || {}).blocking || 0;
    const next = free.sort((a, b) => urgent(b) - urgent(a) || opens(b) - opens(a) || String(a.updated_at).localeCompare(String(b.updated_at)) || a.number - b.number)[0].number;
    // What waits for its next word comes after what this look still takes.
    ctx.others = [...free, ...open.filter((i) => !free.includes(i))].map((i) => fromIssue(i, { repo: ctx.repo }));
    seen.add(next);
    try {
      if (await one(ctx, next)) {
        out.changed += 1;
        // What they waited for may be in now.
        for (const n of ctx.waited) { seen.delete(n); ctx.left.delete(n); }
        ctx.waited.clear();
      } else leave(next);
    } catch (e) {
      out.failed += 1;
      ctx.say(`#${next}: left as it is, ${e.message}`);
      leave(next);
    }
  }
}

// The settings as they stand on the base branch: { values, folder }, with the folder of the project in the repository.
function onBase(git, base) {
  const folder = git.run(['rev-parse', '--show-prefix']), files = {};
  for (const f of project.NAMES) try { files[f] = git.run(['show', `${git.tip(base)}:${folder}${f}`]); } catch (e) { if (e.fault) throw e; }
  return { values: fromFiles(files).values, folder };
}

// One blessed card as the merge would take it, up to its check: { git, commit, tree, base, from, command, verdict, folder }, with no `commit` where it does not come so
// far, and `say` hears why. Nothing is written. What the project asks for is read on the base branch, never in the checkout or on the branch of the card.
async function trial(o, n) {
  const git = repository(o);
  await git.fetch();
  const base = o.settings.runner_base;
  const { values, folder } = onBase(git, base);
  if (!values.merge_test || values.runner_base !== base) throw new Error(`${values.merge_test ? `the settings on ${base} name the base ${values.runner_base}` : `the settings on ${base} name no merge_test, so the merge asks for no test`}; expected the test as a command in the setting merge_test there; remedy: ${values.merge_test ? 'bring this checkout up to date' : 'let the person set it, or leave the merge to runner_check'}`);
  const at = { git, base, folder, command: values.merge_test };
  const blocked = (await candidates(o.gh, o.repo)).filter((i) => (i.issue_dependencies_summary || {}).blocked_by > 0).map((i) => i.number);
  const ctx = { left: new Set(), waited: new Set(), blocked: new Set(blocked), quiet: o.say, ...o, settings: values, git, dryRun: true, trial: at };
  await one(ctx, n, ctx.blocked.has(n));
  return at;
}

// The blessed outputs that wait for their test, by their comments and the newest base. `api`: the door; the cards have their comments.
async function untested(api, repo, settings, cards) {
  const done = settings.merge_test && settings.merge === 'on' ? cards.filter((c) => c.kind === 'card' && c.open && c.state === 'done') : [];
  if (!done.length) return [];
  const at = await api('GET', `repos/${repo}/git/ref/heads/${settings.runner_base}`).catch((e) => { if (e.passing) throw e; return null; });
  return at ? done.filter((c) => merge.untested(c, settings, at.object.sha)) : [];
}
// The one line that names them. Each merge moves the base, and then the others need their test anew.
const wantTest = (cards, base) => (cards.length ? `Blessed, and waiting for the test that the merge asks for: ${cards.map((c) => `#${c.number}`).join(', ')}. An integrator runs it in a checkout of the project, for one issue at a time: node flow.html tested <card>. Then a round merges it, and the next one is tested with the new ${base}.` : '');

// What a look left goes to the round as annotations of its job: no read of a card holds it, and no comment on a card, which
// would stand on the page and count as a change of the card. LEFT: a line for each card; TOOLS: the jobs and the sessions run
// two different tools. GitHub takes ten annotations of a step, and some 4,000 letters in each.
const [LEFT, TOOLS] = ['flow-left', 'flow-tools'];
function notes(left, tools) {
  const lines = left.map((x) => `#${x.card}: ${x.why.replace(/[\x00-\x1f\x7f]+/g, ' ').slice(0, 300)}`);
  const out = tools ? [[TOOLS, tools]] : [];
  for (let i = 0; i < lines.length && out.length < 10; i += 10) out.push([LEFT, lines.slice(i, i + 10).join('\n')]);
  return out.map(([title, text]) => `::notice title=${title}::${text.replace(/%/g, '%25').replace(/\r/g, '').replace(/\n/g, '%0A')}`);
}
// The same, read from a run that has ended: { run, cards: { <n>: why }, tools }. Two small requests for each look, and none for a
// round after it.
async function told(gh, run) {
  const out = { run: run.id, cards: {}, tools: '' };
  for (const j of await gh.jobs(run.id)) for (const a of await gh.annotations(j.id)) {
    if (a.title === TOOLS) out.tools = a.message;
    if (a.title === LEFT) for (const l of a.message.split('\n')) { const m = /^#(\d+): (.+)$/.exec(l); if (m) out.cards[m[1]] = m[2]; }
  }
  return out;
}

const HOUR = 3600000;
const at = (x) => Date.parse(x.created_at || '') || 0;
// Whether the settings or the tool of the base have changed since the look of `run`: then the same card may be judged in another
// way. The run names the commit it ran on; a repository variable FLOW_<NAME> sets a setting too, or names the tool. A commit that is gone, or more
// files than GitHub lists, says nothing, so it counts as a change; variables that the token may not read count as none.
const judges = (f) => [...project.NAMES, FILE, ...Object.values(WORKFLOWS).map((w) => `.github/workflows/${w.file}`)].includes(f);
async function changedSince(gh, repo, ref, run) {
  if (run.head_sha) {
    let files;
    try { files = ((await gh.api('GET', `repos/${repo}/compare/${run.head_sha}...${encodeURIComponent(ref)}`)) || {}).files || []; } catch (e) { if (e.status !== 404) throw e; return true; }
    if (files.length >= MOST_FILES || files.some((f) => judges(f.filename))) return true;
  }
  const vars = gh.variables ? await gh.variables().catch((e) => { if (e.passing) throw e; return []; }) : [];
  return vars.some((v) => v.name.startsWith('FLOW_') && Date.parse(v.updated_at) > at(run));
}
// GitHub ends a job after six hours: one that has waited longer is lost, and holds up nothing.
const underWay = (runs, now) => runs.find((r) => r.status !== 'completed' && at(r) > now - 7 * HOUR);
const newestOf = (runs) => runs.reduce((a, b) => (at(b) > at(a) ? b : a), {});
// The outputs that a look has something to do with now: those that changed since the newest look began, for what a look leaves
// to the person it leaves again. After an hour also each one with the yes, for its check may answer now, and each that a look
// which failed, or ended at its limit, may not have come to. It is the one answer to "is there work for the merge": the
// round starts a look by it, and `waiting` counts it. `cards`: [{ done, updatedAt }].
function due(cards, runs, now) {
  const last = newestOf(runs);
  const whole = last.conclusion === 'success' && Date.parse(last.updated_at || '') - (Date.parse(last.run_started_at || '') || at(last)) < LOOK_MIN * 60000;
  return underWay(runs, now) ? [] : cards.filter((c) => Date.parse(c.updatedAt) > at(last) || (at(last) <= now - HOUR && (c.done || !whole)));
}
// The round of the integrator starts the merge, and nothing else does: where an output is due, or the settings or the tool have
// changed since the last look; not while one is on its way. Answers the run that is on its way: { id }, id null where GitHub names none; or null.
async function start({ gh, repo, ref, settings, say, dryRun, mine = null, ended = () => {} }, now) {
  if (settings.merge !== 'on') return null;
  const cards = await candidates(gh, repo);
  if (!cards.length) return null;
  const all = cards.map((i) => `#${i.number}`).join(', ');
  const [yes, none] = [true, false].map((x) => cards.filter((i) => isDone(i) === x).map((i) => `#${i.number}`).join(', '));
  try {
    const runs = await gh.runs(WORKFLOWS.merge.file, 5);
    const on = underWay(runs, now);
    if (on) { say(`${WORKFLOWS.merge.name} is on its way: it looks at ${all}.`); return { id: on.id }; }
    if (mine && !runs.some((r) => r.id === mine.id)) { say(`${WORKFLOWS.merge.name} is on its way: it looks at ${all}.`); return { id: mine.id }; }
    const newest = newestOf(runs);
    if (newest.id) ended(newest);
    if (!due(cards.map((i) => ({ done: isDone(i), updatedAt: i.updated_at })), runs, now).length && !(await changedSince(gh, repo, ref, newest))) {
      // A run that was killed has not looked at all of them.
      if (yes && newest.conclusion !== 'success') { say(`The last ${WORKFLOWS.merge.name} ended early (${newest.conclusion}). ${yes} ${cards.filter(isDone).length > 1 ? 'have' : 'has'} the yes and may not be merged yet: a new one starts by itself, an hour after that one began at the latest.`); return null; }
      say(`${WORKFLOWS.merge.name} has looked at ${all}, and neither the cards nor the settings nor the tool has changed since.${none ? ` Not blessed yet: ${none}, so the merge waits for the person.` : ''}`);
      return null;
    }
    const r = dryRun ? null : await gh.dispatch(WORKFLOWS.merge.file, ref);
    // What the look does with each: it merges what has the yes, and only looks at what has none, for that waits for the person at the same moment.
    say(`${dryRun ? 'A real round would start' : 'Started'} ${WORKFLOWS.merge.name}.${yes ? ` It merges what the person blessed, once its check is green: ${yes}.` : ''}${none ? ` It only looks at ${none}, which nobody has blessed: such an output waits for the person, and goes in without them only where the rule lets it (its checks are green, and nothing that they see has changed)${merge.judging(settings) ? ', or where a second agent read it (the setting judgement)' : ''}.` : ''}`);
    return dryRun ? null : { id: (r && (r.workflow_run_id || r.id)) || null };
  } catch (e) {
    if (![403, 404].includes(e.status)) throw e;
    say(`${all} wait for a merge, and ${WORKFLOWS.merge.name} cannot start (${e.message}); expected ${WORKFLOWS.merge.file} in the project; remedy: node flow.html setup --write`);
    return null;
  }
}

module.exports = { trial, untested, wantTest, takeBack, notes, told, look, due, start, candidates, isDone };
