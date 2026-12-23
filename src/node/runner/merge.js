// The merge of the blessed outputs, with no integrator (SPEC R5.c, R5.o): the job of the workflow flow-merge. One look
// takes the cards whose output has its yes, one after the other, until none is left:
//   0. an output with no yes gets the tool's, where the one rule accepts it (src/merge.js judge), or goes back to a worker: the rule reads the difference;
//   1. the newest base is merged into the card's branch here, by git;
//   2. the check (runner_check) runs on exactly that commit;
//   3. green: its pull request is merged, for that commit alone. Where the base has moved, it starts again at 1. A rule of
//      the base that asks for a pull request or for the check holds for the tool as for everybody. Then the card closes;
//   4. a yes with changes goes back for the changes. A conflict or a red check: the card goes back for rework with the reason, at most TRIES times; then it waits for
//      the person (src/merge.js).
// The job runs no code of the project and no agent: it reads commits as data. What GitHub does not answer changes nothing,
// and the next round tries again.
const def = require('../../definition.js');
const acts = require('../../acts.js');
const travel = require('../../travel.js');
const merge = require('../../merge.js');
const answers = require('../../answers.js');
const bless = require('../../template/bless.js');
const { fromIssue, unmarked } = require('../../card.js');
const { again } = require('../door.js');
const { WORKFLOWS } = require('./workflows.js');
const project = require('../project.js');
const checks = require('../../template/checks.js');
const { isStep } = require('../../steps.js');
const { in_way: IN_WAY } = require('../../template/work-item.js');
const held = require('./held.js');
const { checkpoints, trailers } = require('../../release-note.js');
const { narrowed, groupOf } = require('../../design-rule.js');
const { FILE } = require('../../manifest.js');
const { causeIn } = require('./cause.js');
const { git, withToken, BOT, BOT_EMAIL } = require('./git.js');
const { ways, refusesWay } = require('./ways.js');

const state = (id) => def.states.find((s) => s.id === id);
const DONE = state('done').labels;
const WAITS = state('wait-output').labels;
// How often one card starts again because the base moved, before the next round takes it.
const MOVES = 5;
// More changed files than this are not judged one by one.
const MOST_FILES = 300;
const POLL_S = 20;
const CHECK_MIN = 120;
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

// ---------- git ----------

function repository(ctx) {
  const env = withToken(ctx.token);
  const target = `https://github.com/${ctx.repo}.git`;
  const run = (args, more = {}) => git(args, { cwd: ctx.tree, ...more });
  // A call to GitHub; what GitHub refuses is an answer, anything else the platform's fault.
  const remote = (args) => again(async () => {
    try { return run(args, { env }); } catch (e) { throw /rejected/.test(e.message) ? e : Object.assign(e, { fault: 'platform', passing: true }); }
  }, { wait: ctx.wait });
  const at = (ref) => { try { return run(['rev-parse', '-q', '--verify', `${ref}^{commit}`]); } catch (e) { if (e.fault) throw e; return ''; } };
  // The lines of a file that two commits or trees differ in, and all their files with these lines.
  const changed = (from, to, file) => run(['diff', '--no-renames', '--no-ext-diff', '--no-textconv', '--no-color', '--text', '-U0', from, to, '--', file]).split('\n').slice(1).filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---) /.test(l)).join('\n');
  const filesOf = (from, to) => run(['diff', '--name-only', '--no-renames', '-z', from, to]).split('\0').filter(Boolean);
  const between = (from, to) => {
    const names = filesOf(from, to);
    if (names.length > MOST_FILES) return [{ file: `${names.length} files`, text: '', whole: '' }];
    const show = (c, f) => { try { return run(['show', `${c}:${f}`]); } catch (e) { if (e.fault) throw e; return ''; } };
    return names.map((file) => ({ file, text: changed(from, to, file), whole: `${show(from, file)}\n${show(to, file)}` }));
  };
  return {
    fetch: () => remote(['fetch', '-q', '--prune', '--no-tags', target, '+refs/heads/*:refs/remotes/origin/*']),
    tip: (branch) => at(`refs/remotes/origin/${branch}`),
    holds: (commit, inside) => { try { run(['merge-base', '--is-ancestor', inside, commit]); return true; } catch (e) { if (e.fault) throw e; return false; } },
    // `into` with `from` merged into it: { commit } or { conflicts: [files] }.
    merge: (into, from, message) => {
      let tree;
      try { tree = run(['merge-tree', '--write-tree', '--name-only', '--no-messages', into, from]); } catch (e) {
        if (e.status !== 1) throw e;
        return { conflicts: [...new Set(e.out.split('\n').slice(1).filter(Boolean))] };
      }
      return { commit: run(['-c', `user.name=${BOT}`, '-c', `user.email=${BOT_EMAIL}`, 'commit-tree', tree, '-p', into, '-p', from, '-m', message]) };
    },
    push: (commit, branch) => remote(['-c', 'core.hooksPath=/dev/null', 'push', '-q', target, `${commit}:refs/heads/${branch}`]),
    // The co-authors that the commits of a branch name.
    authors: (base, commit) => run(['log', '--format=%(trailers:key=Co-authored-by,valueonly)', `${base}..${commit}`]).split('\n').map((l) => l.trim()).filter(Boolean),
    // The checkpoints of the process on a branch, which SE writes into its commits.
    steps: (base, commit) => checkpoints(run(['log', '--format=%(trailers:only,unfold)%x1e', `${base}..${commit}`])),
    tree: (commit) => at(commit) && run(['rev-parse', `${commit}^{tree}`]),
    run,
    // Whether `tip` is `head` with nothing but the base merged in since, each time as git merges it.
    onlyBase: (tip, head, base) => {
      let c = tip;
      for (let i = 0; i < 50 && !c.startsWith(head); i += 1) {
        const [, into, from, more] = run(['rev-list', '--parents', '-n1', c]).split(' ');
        if (!from || more) return false;
        try { run(['merge-base', '--is-ancestor', from, base]); } catch (e) { if (e.fault) throw e; return false; }
        let tree;
        try { tree = run(['merge-tree', '--write-tree', '--no-messages', into, from]); } catch (e) { if (e.fault) throw e; return false; }
        if (tree !== run(['rev-parse', `${c}^{tree}`])) return false;
        c = into;
      }
      return c.startsWith(head);
    },
    // The names of the files that `head` changes since it left the base.
    changes: (base, head) => filesOf(run(['merge-base', base, head]), head),
    // What `head` changes since it left the base: the files as src/merge.js `visible` reads them.
    difference: (base, head) => between(run(['merge-base', base, head]), head),
    // What somebody did by hand in the join of `base` into `had`, whose result is `tip`: the files where git's own merge of the two
    // gives another text, as src/merge.js `standing` reads them. The base that was joined is the newest commit of it that the tip
    // holds. null where the tip does not hold `had`.
    byHand: (had, tip, base) => {
      const from = at(had);
      if (!from) return null;
      try { run(['merge-base', '--is-ancestor', from, tip]); } catch (e) { if (e.fault) throw e; return null; }
      const joined = run(['merge-base', tip, base]);
      let tree;
      // With a conflict the tree holds both sides, and each file in conflict differs from what the worker made of it.
      try { tree = run(['merge-tree', '--write-tree', '--no-messages', '--name-only', from, joined]); } catch (e) { if (e.status !== 1) throw e; [tree] = e.out.split('\n'); }
      const own = (c, f) => changed(run(['merge-base', joined, c]), c, f);
      return between(tree, tip).map((f) => ({ ...f, same: !!f.text && own(from, f.file) === own(tip, f.file) }));
    },
  };
}

// ---------- the check ----------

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
async function check(ctx, branch, commit) {
  const { gh, settings } = ctx;
  const answer = await gh.dispatch(settings.runner_check, branch, {});
  let id = answer && answer.workflow_run_id;
  const until = ctx.now() + CHECK_MIN * 60000;
  for (;;) {
    let r = null;
    try {
      r = id ? await gh.run(id) : (await gh.runs(settings.runner_check, 50)).find((x) => x.head_sha === commit) || null;
    } catch (e) { if (!e.passing) throw e; }
    if (r) id = r.id;
    if (r && r.status === 'completed') {
      const other = r.head_sha && r.head_sha !== commit;
      const jobs = await gh.jobs(r.id);
      const must = namesOf(settings.runner_check_jobs);
      const missing = must.filter((x) => !jobs.some((j) => j.name === x));
      const ends = must.length ? jobs.filter((j) => must.includes(j.name)).map((j) => j.conclusion) : [r.conclusion];
      const green = other || missing.length ? null : ends.every((x) => x === 'success') ? true : ends.includes('failure') ? false : null;
      const red = (list) => list.map((j) => `${j.name}: ${(j.steps || []).filter((s) => s.conclusion === 'failure').map((s) => s.name).join(', ') || 'failed'}`).map(plain);
      const bad = jobs.filter((j) => j.conclusion === 'failure');
      const [failed, spare] = [green === false ? red(bad.filter((j) => !must.length || must.includes(j.name))) : [], must.length ? red(bad.filter((j) => !must.includes(j.name))) : []];
      const cause = green === false ? await causeOf(ctx, bad.filter((j) => !must.length || must.includes(j.name))) : '';
      return { green, cause, url: r.html_url || '', failed, spare, passed: jobs.filter((j) => j.conclusion === 'success').map((j) => j.name), said: other ? 'it ran on another commit' : missing.length ? `it has no job ${missing.map((x) => `"${plain(x)}"`).join(', ')}, which the setting runner_check_jobs names; remedy: correct the setting` : r.conclusion };
    }
    if (ctx.now() >= until) return { green: null, url: (r || {}).html_url || '', failed: [], spare: [], said: `no end after ${CHECK_MIN} min` };
    await ctx.sleep(POLL_S * 1000);
  }
}

// ---------- one card ----------

const byTheRule = (card) => (isStep(card.body) ? 'the step says that it needs no bless' : 'nothing visible changed');

const read = async (ctx, n) => fromIssue(await ctx.gh.issue(n), { comments: await ctx.gh.comments(n) });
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
  const said = held.named(run, base, { number: card.number, id: /[a-z]/i.test(id) ? id : '', where: whereOf(card) });
  // While the branch is there it may simply be new work, and the words be about something else.
  if (!gone) return said && said.held ? { ...word(said), held: false, sure: false } : null;
  if (said && (said.held || said.out)) return word(said, false);
  if (merged[0]) return { why: `${how(merged[0])}, at another commit than the hand-in names`, held: false, sure: false };
  return word(said, false);
}
// A sentence of git's words: no mark and no line of its own.
const plainer = (x) => x.replace(/[\x00-\x1f\x7f<>`]+/g, ' ').slice(0, 300);
const whereOf = (card) => checks.listOf(checks.workItem(card.body).front.where || []).map(String);

// An output that comes back after a yes of the person: 'stands' where that yes holds over the join, 'asks' where the person hears
// what is new, each said on the card; '' where there is nothing of the kind to say (src/merge.js yesBefore, standing).
async function overJoin(ctx, card, branch) {
  const [{ settings, git: repo }, n] = [ctx, card.number];
  const base = settings.runner_base;
  const before = merge.yesBefore(card, settings);
  const tip = before && repo.tip(branch);
  if (!tip || ((await inBase(ctx, card, branch, tip)) || {}).held) return '';
  const head = merge.handedHead(card.comments);
  const byHand = head && tip.startsWith(head) && before.head ? repo.byHand(before.head, tip, repo.tip(base)) : null;
  const got = merge.standing(card, before, byHand, { visible: settings.visible, base, narrow: (files) => narrowed(settings.by_rule, files, groupOf(card)) });
  ctx.say(`#${n}: ${ctx.dryRun ? 'a real look would say: ' : ''}${got.text}`);
  if (!ctx.dryRun) await (got.asks ? act(ctx, card, 'merge waits', { text: got.text, head: tip }) : act(ctx, card, 'pass', { text: got.text, stands: before.yes.id }));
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
    return same.length ? [`#${c.number} changes ${same.slice(0, 5).map((f) => `\`${plain(f)}\``).join(', ')}${same.length > 5 ? ` and ${same.length - 5} more` : ''} too`] : [];
  });
}

// One card: true where something has changed on it.
async function one(ctx, n) {
  const { gh, settings, say } = ctx;
  const base = settings.runner_base;
  const repo = ctx.git;
  let card = await read(ctx, n);
  const branch = acts.branchOf(card);
  await repo.fetch();
  if (card.state === 'wait-output' && card.marks.parked) return false;
  const over = await overJoin(ctx, card, branch);
  if (over && (ctx.dryRun || over === 'asks')) return !ctx.dryRun;
  if (over) card = await read(ctx, n);
  if (card.state === 'wait-output') {
    const head = merge.handedHead(card.comments);
    const tip = repo.tip(branch);
    const marked = card.marks.withPerson ? merge.markedBy(card, await events(ctx, n)) : '';
    const files = head && tip.startsWith(head) ? repo.difference(repo.tip(base), tip) : null;
    const there = await inBase(ctx, card, branch, tip || head);
    const got = merge.judge(card, { files, settings, visible: settings.visible, branch: !!tip, marked, held: there && there.held ? there.why : '', byRule: narrowed(settings.by_rule, files ? files.map((f) => f.file) : [], groupOf(card)) });
    if (got.to === 'held') { say(`#${n}: ${merge.HELD}: ${got.why}`); return false; }
    // Nothing proves it, and something speaks for it: that is no reason to build it again.
    if (there && (!tip || (files && !files.length) || ['back', 'ask'].includes(got.to))) { say(`#${n}: ${merge.UNPROVEN}: ${there.why}`); return false; }
    const o = { unmark: marked === 'tool' };
    if (got.to === 'wait') { ctx.quiet(`#${n}: waits for the person: ${files ? got.why : got.why.replace('only the merge looks at what it changes', 'its hand-in does not name the commit its branch is at')}.`); return false; }
    if (got.to === 'back') {
      // Each rework is a paid run: a project's old cards go back a few at a time, and a later round takes the next ones.
      const out = (await gh.api('GET', `repos/${ctx.repo}/issues?state=open&labels=${encodeURIComponent(`${def.github.card},${REWORK}`)}&per_page=100`)).filter((i) => i && i.number !== n).length;
      if (out >= settings.max_workers) { say(`#${n}: goes back to a worker later, ${out} cards wait for their rework already (max_workers is ${settings.max_workers}): ${got.why}`); return false; }
      say(`#${n}: ${ctx.dryRun ? 'would go' : 'goes'} back to a worker: ${got.why}`);
      if (!ctx.dryRun) await act(ctx, card, 'merge fails', { ...o, text: `Not ready for the person: ${got.why}. Make it so, and hand it in again. Where it cannot be done now, end the Evidence of that row with "${IN_WAY} <why>.": the person reads it then.` });
      return !ctx.dryRun;
    }
    if (got.to === 'ask') {
      const why = got.stands.length ? `A check of it is not green, and its worker says what stands in the way: ${plainer(got.stands.join('; '))}.` : 'A worker had it once more, and a check of it is still not green.';
      say(`#${n}: ${ctx.dryRun ? 'would wait' : 'waits'} for the person, ${got.stands.length ? 'its worker says what stands in the way' : 'after a worker had it once more'}: ${got.why}`);
      if (!ctx.dryRun) await act(ctx, card, 'merge waits', { ...o, text: `${why} Bless it as it is, or send it back with a word on how to go on.`, detail: got.why, head: tip || head });
      return !ctx.dryRun;
    }
    const names = files.map((f) => `- \`${plain(f.file)}\``);
    const some = (all) => all.slice(0, 50).join('\n') + (all.length > 50 ? `\n- and ${all.length - 50} more` : '');
    const mine = got.notes.length ? `\n\nWhat the worker did on its own, to read later:\n\n${some(got.notes.map((l) => `- ${unmarked(l)}`))}` : '';
    const why = byTheRule(card);
    const text = `Accepted by the rule: ${why}. ${got.design === 'step' ? 'Its' : `${got.design === 'rule' ? 'Its design started by the rule' : 'The person blessed its design'}, its`} checks are green, and it changes only these files:\n\n${some(names)}${mine}\n\nIt goes into \`${base}\` once the check is green on the merge. To stop it, send it back.`;
    if (ctx.dryRun) { say(`#${n}: would be accepted by the rule: ${why} (${files.map((f) => plain(f.file)).join(', ')}).`); return false; }
    await act(ctx, card, 'pass', { ...o, text });
    say(`#${n}: accepted by the rule: ${why}.`);
    card = await read(ctx, n);
  }
  if (!card.open || card.state !== 'done') return false;

  const waits = async (text, o = {}) => {
    say(`#${n}: waits for the person. ${text}`);
    if (!ctx.dryRun) await act(ctx, card, 'merge waits', { text, ...o });
    return true;
  };
  const yes = answers.newest(card.comments);
  if (!yes || yes.integrator) return waits('Bless its output if it is good: nobody but an integrator has said yes to it, and the tool merges by your yes.');
  if (yes.tab !== 'output' || !bless.standsFor(card.body, yes)) return waits('Read its output again and bless it: its text has changed since your yes.');

  // A yes of the tool that goes on with one of the person is theirs, and Git names them.
  const said = (yes.stands && answers.records(card.comments).find((r) => r.c.id === yes.stands)) || yes;
  const start = repo.tip(branch);
  const head = merge.blessedHead(card.comments);
  const close = async (text) => {
    say(`#${n}: ${text}`);
    if (!ctx.dryRun) await act(ctx, card, 'merge', { text });
    return true;
  };
  const same = start && head && repo.onlyBase(start, head, repo.tip(base));
  const known = start ? (same ? start : '') : head;
  const there = known || !start ? await inBase(ctx, card, branch, known) : null;
  if (there && there.out) { say(`#${n}: ${merge.UNPROVEN}: ${there.why}`); return false; }
  if (there && there.sure && yes.act !== 'bless-with-changes') return close(`Its work is in \`${base}\` already: ${there.why}.`);
  // Nothing to merge is no question to the person, who said yes already. The card stays done, so the integrator finds it in the
  // round's list of what stands still (src/stands.js).
  if (!start) { say(`#${n}: ${there && there.held ? merge.HELD : merge.UNPROVEN}: ${there ? there.why : `there is no branch ${branch}, and no commit names the card`}`); return false; }
  if (!head) return waits('Bless it once more: its hand-in did not say which commits it is, so the tool does not know what you said yes to.', { detail: `The branch \`${branch}\` is at \`${short(start)}\`.`, head: start });
  if (!same) return waits('Look at its branch and bless it once more: commits came to it after the hand-in you blessed.', { detail: `You blessed \`${short(head)}\`, and the branch \`${branch}\` is at \`${short(start)}\`: https://github.com/${ctx.repo}/compare/${head}...${start}`, head: start });
  if (yes.act === 'bless-with-changes') {
    say(`#${n}: blessed with changes; back for them.`);
    if (!ctx.dryRun) await act(ctx, card, 'merge fails', { text: `The person blessed this output with changes. Make them, and hand it in again:\n\n${yes.text.split('\n').map((l) => `> ${l}`).join('\n')}` });
    return true;
  }
  if (!settings.runner_check) return waits('Merge its pull request yourself: the project names no check (the setting runner_check), and the tool merges nothing unchecked.', { head: start });
  const pull = ((await gh.api('GET', `repos/${ctx.repo}/pulls?state=open&base=${encodeURIComponent(base)}&head=${encodeURIComponent(`${ctx.repo.split('/')[0]}:${branch}`)}`)) || [])[0];
  if (!pull) return waits(`Open a pull request from ${branch} into ${base}, then bless it once more: it has none, and the tool merges by it.`, { head: start });

  ctx.ways = ctx.ways || await ways(gh, ctx.repo, base);
  if (!ctx.ways.ways.length) return waits(`Merge its pull request yourself (${pull.html_url || `#${pull.number}`}): no way of merging is left to the tool, for ${ctx.ways.why}.`, { head: start });
  const others = meets(ctx, card, start);
  if (others.length) say(`#${n}: goes in first. ${others.join('; ')}: after it, with the new ${base} merged in.`);
  let tip = start;
  // A merge that did not go: rework while one is left, else the person.
  const failed = async (what, detail, conflict) => {
    if (merge.tries(card.comments) >= merge.TRIES) return waits(`The tool had it reworked ${merge.TRIES} times, and it still ${what}. Send it back with a word on how to go on, or bless it to let the tool try once more.`, { detail, head: tip });
    say(`#${n}: ${what}; back for rework.`);
    if (!ctx.dryRun) await act(ctx, card, 'merge fails', { text: `The merge into \`${base}\` did not go: it ${what}. Bring the branch up to date with \`${base}\`, keep what the card asks for, and hand it in again.\n\n${detail}\n\nWrite the join into the table Versions. A row of Deviations is only for what the result now does in another way. The yes of the person stands where the join changes nothing that they see and brings no new choice; else they read the output once more.`, conflict });
    return true;
  };
  const byHand = (e, detail = '') => waits(`Merge its pull request yourself (${pull.html_url || `#${pull.number}`}): GitHub does not let the tool do it.`, { detail: `GitHub says: ${plain(e.message)}\n\n${detail}\`node flow.html setup\` says what the merge needs.`, head: tip });

  for (let i = 0; i < MOVES; i += 1) {
    const from = repo.tip(base);
    if (!from) throw new Error(`the repository has no branch ${base}; expected the integration branch runner_base; remedy: fix runner_base in the project's section`);
    if (!repo.holds(tip, from)) {
      const m = repo.merge(tip, from, `Merge ${base} into ${branch}`);
      if (m.conflicts && there) { say(`#${n}: ${merge.UNPROVEN}: it conflicts with ${base}, and ${there.why}`); return false; }
      if (m.conflicts) return failed(`conflicts with ${base}`, `In conflict: ${m.conflicts.slice(0, 20).map((f) => `\`${plain(f)}\``).join(', ')}. \`${base}\` was at \`${short(from)}\`.`, true);
      if (!ctx.dryRun) {
        try { await repo.push(m.commit, branch); } catch (e) { if (e.fault) throw e; return byHand(e); }
        tip = m.commit;
      }
    }
    if (ctx.dryRun) { say(`#${n}: a real look would check it with ${base} merged in, and merge it.`); return false; }
    let c;
    try { c = await check(ctx, branch, tip); } catch (e) {
      if (![403, 404, 422].includes(e.status)) throw e;
      return byHand(e, `The check is \`${settings.runner_check}\`. `);
    }
    if (c.green === null) { say(`#${n}: the check gave no verdict (${c.said}) ${c.url}; a later look tries again.`); return false; }
    if (!c.green) return failed('fails its check', `The check with \`${base}\` at \`${short(from)}\` merged in is red: ${c.url}\n\n${c.failed.map((f) => `- ${f}`).join('\n')}${c.cause}`);
    await repo.fetch();
    if (repo.tip(base) !== from) { say(`#${n}: ${base} moved while the check ran; again with the newest.`); continue; }
    // The person may have written, or the branch moved, while the check ran.
    const now = await read(ctx, n);
    if (!now.open || now.state !== 'done' || ((answers.newest(now.comments) || {}).c || {}).id !== yes.c.id || repo.tip(branch) !== tip) { say(`#${n}: it has changed while the check ran; left as it is.`); return false; }
    let done;
    try {
      // GitHub does not count the check of a run that was started by hand toward a rule of the branch: its page asks to
      // report the result as a status (platform.js, check-as-status). Only jobs that were green on this commit are named.
      for (const context of c.passed) await gh.api('POST', `repos/${ctx.repo}/statuses/${tip}`, { state: 'success', context, target_url: c.url, description: 'green on this commit, run by flow-merge' });
      // A title may hold words that would close another issue.
      for (const way of [...ctx.ways.ways]) {
        // A merge commit keeps the commits of the branch with their authors; after a squash only the message names them, and holds the checkpoints.
        const tail = trailers({ body: card.body, id: acts.idOf(card), seen: merge.visible(repo.difference(from, tip), settings.visible).length > 0, authors: way === 'merge' ? [] : repo.authors(from, tip), yes: said, issue: `${ctx.repo}#${n}`, steps: repo.steps(from, tip), squash: way === 'squash' });
        try {
          done = await gh.api('PUT', `repos/${ctx.repo}/pulls/${pull.number}/merge`, { sha: tip, merge_method: way, commit_title: `Merge ${branch}: ${card.title.replace(/#|GH-|\/issues\//gi, ' ')}`, commit_message: `The output of the card ${n}, ${yes.by === 'tool' && !yes.stands ? `accepted by the rule: ${byTheRule(card)}` : 'blessed by the person'}.${tail ? `\n\n${tail}` : ''}` });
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
    if (repo.tree(done.sha) !== repo.tree(tip)) {
      // Without the rule "up to date before merging", GitHub takes a merge into a base that has just moved.
      late = ` \`${base}\` moved in the same moment, so the check runs once more on \`${base}\`.`;
      await gh.dispatch(settings.runner_check, base, {}).catch((e) => say(`the check of ${base} did not start (${e.message.split(';')[0]}).`));
    }
    await close(`Merged into \`${base}\` as \`${short(done.sha)}\`. The check was green with the newest \`${base}\` merged in: ${c.url}${c.spare.length ? ` Red, and not required (runner_check_jobs): ${c.spare.join('; ')}.` : ''}${others.length ? ` ${others.join('; ')}: its merge takes the new \`${base}\` first.` : ''}${late}`);
    for (const wf of String(settings.after_merge || '').split(/[\s,]+/).filter(Boolean)) {
      await gh.dispatch(wf, base).catch((e) => say(`${wf} did not start after the merge (${e.message.split(';')[0]}).`));
    }
    return true;
  }
  say(`#${n}: ${base} moved ${MOVES} times while the check ran; the next round tries again.`);
  return false;
}

// ---------- the look ----------

// ctx: { repo, tree, token, gh, settings, request, say, dryRun, wait, sleep, now }. Answers { changed, failed, left: [{ card, why }] }.
async function look(o) {
  const ctx = { now: () => Date.now(), sleep: (ms) => new Promise((r) => { setTimeout(r, ms); }), quiet: () => {}, ...o };
  ctx.git = repository(ctx);
  // What the look leaves waiting, with its last word on each: the next round says it (`leave`).
  const out = { changed: 0, failed: 0, left: [] };
  const word = {};
  for (const k of ['say', 'quiet']) { const to = ctx[k]; ctx[k] = (t) => { const m = /^#(\d+): ([\s\S]*)$/.exec(t); if (m) word[m[1]] = m[2]; to(t); }; }
  const leave = (n) => { if (word[n]) out.left.push({ card: n, why: word[n] }); };
  if (ctx.settings.merge !== 'on') { ctx.say('The setting merge is off: the tool merges nothing.'); return out; }
  const began = ctx.now();
  const seen = new Set();
  for (;;) {
    const open = await candidates(ctx.gh, ctx.repo);
    const all = open.filter((i) => !seen.has(i.number));
    const free = all.filter((i) => !((i.issue_dependencies_summary || {}).blocked_by > 0));
    if (!free.length) {
      for (const i of all) { ctx.say(`#${i.number}: waits until what it depends on is merged.`); leave(i.number); }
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
    try { if (await one(ctx, next)) out.changed += 1; else leave(next); } catch (e) {
      out.failed += 1;
      ctx.say(`#${next}: left as it is, ${e.message}`);
      leave(next);
    }
  }
}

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
  try {
    const runs = await gh.runs(WORKFLOWS.merge.file, 5);
    const on = underWay(runs, now);
    if (on) { say(`${WORKFLOWS.merge.name} is on its way for ${all}.`); return { id: on.id }; }
    if (mine && !runs.some((r) => r.id === mine.id)) { say(`${WORKFLOWS.merge.name} is on its way for ${all}.`); return { id: mine.id }; }
    const newest = newestOf(runs);
    if (newest.id) ended(newest);
    if (!due(cards.map((i) => ({ done: isDone(i), updatedAt: i.updated_at })), runs, now).length && !(await changedSince(gh, repo, ref, newest))) { say(`${WORKFLOWS.merge.name} has looked at ${all}, and neither the cards nor the settings nor the tool has changed since.`); return null; }
    const r = dryRun ? null : await gh.dispatch(WORKFLOWS.merge.file, ref);
    say(`${dryRun ? 'A real round would start' : 'Started'} ${WORKFLOWS.merge.name} for ${all}.`);
    return dryRun ? null : { id: (r && (r.workflow_run_id || r.id)) || null };
  } catch (e) {
    if (![403, 404].includes(e.status)) throw e;
    say(`${all} wait for a merge, and ${WORKFLOWS.merge.name} cannot start (${e.message}); expected ${WORKFLOWS.merge.file} in the project; remedy: node flow.html setup --write`);
    return null;
  }
}

module.exports = { notes, told, look, due, start, candidates, isDone };
