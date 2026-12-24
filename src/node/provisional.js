// Provisional work on its shared branch, and the issues it belongs to (SPEC R5.y, R5.z). The git is in src/node/shared.js, the texts in
// src/provisional.js.
//
//   here(full, settings)                  the shared branch of the checkout at hand, with the rights of its `origin`
//   start(S, card, waits, dry)            a claim: the branch is there and has the newest base; a rework gets its work back
//   there(S)                              the branch is there, also where somebody took it away
//   handIn(S, card, body, branch, built)  a hand-in: the work joins; answers { first, lacks }: the issues that must go into the base first, and what a merge left out
//   needsOf(card)                         the issues that its text waits for
//   sync(S, { request, repo, name, dry, on }) everything else, by one command of the integrator: { did, live, loose }
'use strict';
const def = require('../definition.js');
const acts = require('../acts.js');
const answers = require('../answers.js');
const provisional = require('../provisional.js');
const versions = require('../template/versions.js');
const { handedHead } = require('../merge.js');
const blockers = require('../blockers.js');
const checks = require('../template/checks.js');
const R = require('../ref.js');
const { repository } = require('./repository.js');
const { shared, change } = require('./shared.js');
const { uncovered, solvedAway, inWords } = require('./covered.js');
const { ofCheckout } = require('./github-write.js');
const { paged } = require('./github.js');

function here(full, { base = 'main', provisional_branch: branch = 'provisional/dev' } = {}) {
  if (branch === base) throw new Error(`provisional_branch and runner_base are both ${base}; expected two branches, or work goes into ${base} with no yes; remedy: give the setting provisional_branch another name`);
  if (!ofCheckout(full, process.env)) throw new Error(`provisional work is joined with git, and this is no checkout of ${full}; expected one; remedy: run the command in the checkout of the project`);
  return shared(repository({ tree: process.env.FLOW_PROJECT || '.', repo: full }), { base, branch });
}

const list = (files) => files.slice(0, 10).join(', ') + (files.length > 10 ? ` and ${files.length - 10} more` : '');
const short = (commit) => commit.slice(0, 7);
const refs = (numbers) => numbers.map((n) => `#${n}`).join(', ');
const needsOf = (card) => blockers.named(card.body, card.repo).refs.filter((r) => R.repoOf(r) === card.repo).map(R.numberOf);
// The base conflicts with what is on the branch: work goes on without it, until a worker has solved it in the issue that it is of. A merge by hand
// here would be the work of nobody, and no yes covers it.
const stuck = (S, t) => {
  const its = refs([...new Set(S.live().filter((j) => S.files(j).some((f) => t.conflicts.includes(f))).map((j) => j.number))]);
  return `${S.base} conflicts with ${S.branch} in ${list(t.conflicts)}, so ${S.branch} goes on without it${its ? `: the work of ${its} is in these files, and its merge sends it back to a worker, who solves it; nothing to do here` : `; remedy: merge origin/${S.base} into a checkout of ${S.branch}, push it, and say whose it is (node flow.html provisional)`}`;
};

async function start(S, card, waits, dry) {
  const { repo } = S;
  let note = '';
  const work = () => { const t = S.takeIn(); if (t.conflicts) note = `${stuck(S, t)}.`; };
  if (dry) await S.open(); else await change(S, work);
  const on = waits.filter((c) => S.of(c.number).length);
  const off = waits.filter((c) => !on.includes(c)).map((c) => `#${c.number}`);
  const alone = waits.filter((c) => { const at = !on.includes(c) && repo.tip(acts.branchOf(c)); return at && repo.merge(S.tip, at, c.title).conflicts; });
  if (alone.length) throw new Error(`#${card.number} waits for ${refs(alone.map((c) => c.number))}, which does not fit on ${S.branch}, so nothing can be built on it yet; expected the work it stands on there; remedy: take another issue: this one goes on once that work is in ${S.base}`);
  if (off.length) throw new Error(`#${card.number} waits for ${off.join(', ')}, handed in and not on ${S.branch}; expected the work it stands on there; remedy: node flow.html provisional joins it, then claim again`);
  if (card.state !== 'sent-back' || dry) return { on, note };
  // The branch of a rework goes on from the shared branch, with its own work in it.
  const branch = acts.branchOf(card);
  const was = repo.tip(branch);
  const at = S.again(card.number);
  const own = !was || S.worksIn(was).length ? '' : was;
  const m = !at ? { conflicts: [] } : own && !repo.holds(at, own) ? repo.merge(own, at, `Merge ${S.branch} into ${branch}`) : { commit: at };
  if (m.conflicts) note = `${note} Your work was taken out of ${S.branch}, and it no longer fits there: it is ${was ? `on ${branch}` : 'in its merge commit'}. Merge ${S.branch} into it, and keep what is yours.`.trim();
  else if (m.commit !== was) await (was ? repo.replace(m.commit, branch, was) : repo.push(m.commit, branch));
  return { on, note };
}

// The work of an issue joins, and what comes in is its own: { commit }, { there }, { conflicts } or { why } not. A line that somebody took out comes
// back in where a conflict is solved, and then the merge would stop it, after everybody read it (src/node/covered.js).
function join(S, card, id, branch, work, body) {
  const got = S.join(card.number, work, provisional.message(card, id, body));
  if (!got.commit) return got.conflicts || got.there ? got : { why: noJoin(S, id, branch, got) };
  const j = S.of(card.number).pop();
  const { from = j.onto, to } = S.own(j);
  // What the base brings needs no yes, and what is there of it already comes in no second time.
  const more = [...(to ? [[S.repo.run(['merge-base', from, to]), to]] : []), ...S.of(card.number).slice(0, -1).map((x) => [x.commit, S.from(x)])];
  const bare = uncovered(S.repo, { from, tip: j.commit, base: S.main, more, shared: j.commit, issues: [{ number: card.number, head: work }] })
    // What stands there hides it for as long: the two go into the base together. A line that the base has no more, of work that is in it already, goes from
    // here too: whoever keeps it would bring it back.
    .filter((x) => !(x.under || []).length && !(x.line.startsWith('- ') && !x.lacks && !S.live().some((y) => y.number === x.of && y.number !== card.number) && !holdsLine(S.repo, S.main, x)));
  if (!bare.length) return got;
  S.back(got.was);
  return { why: `its branch ${branch} changes what no commit of it says: ${inWords(bare)}; expected its own work alone; remedy: git merge origin/${S.branch} into ${branch}, and take back there what is still not its own, or write it in a commit of its own` };
}
const holdsLine = (repo, commit, { file, line }) => { try { return repo.run(['show', `${commit}:${file}`]).split('\n').some((l) => l.trim() === line.slice(2)); } catch (e) { if (e.fault) throw e; return false; } };
const noJoin = (S, id, branch, { others, missed }) => (others ? `its branch ${branch} holds the work of ${refs(others)}, which is not on ${S.branch}; expected its own work and what is there; remedy: node flow.html provisional brings it there, or make the branch again without it`
  : missed ? `${S.branch} has work of it that ${branch} does not hold (${missed.map((j) => `${short(j.commit)} "${j.subject}"`).join(', ')}); expected all of it, for the person reads it as one; remedy: git merge origin/${S.branch} into ${branch}, name its decisions, and hand it in again` : '');

const there = (S) => change(S, () => {});

async function handIn(S, card, body, branch, built) {
  const { repo } = S;
  let first = [], lacks = [], refused;
  await change(S, () => {
    refused = '';
    const work = repo.tip(branch);
    const mine = built && built.local(branch);
    // The steps of the hand-in say what is wrong with either.
    if (!work || (mine && mine !== work)) return;
    S.takeIn();
    const was = S.tip;
    if (built && !built.nothing && !repo.difference(S.tip, work).length && !S.of(card.number).length) throw acts.noWork(card, branch);
    const beside = S.beside(work, branch);
    if (beside.length) throw new Error(`#${card.number}: its branch ${branch} holds the work of ${beside.join(', ')}, which nobody handed in; expected its own work and what is on ${S.branch}; remedy: make the branch again without it, or hand that in first; where nobody builds on that one any more, delete it. Nothing was handed in`);
    lacks = solvedAway(repo, S.main, was, work);
    const got = join(S, card, acts.idOf(card), branch, work, body);
    if (got.why) throw new Error(`#${card.number}: ${got.why}. Nothing was handed in`);
    // What it conflicts with may have come from the base just now: the branch gets it all the same, or the worker finds nothing to solve.
    if (got.conflicts) { S.back(was); refused = `the work of #${card.number} conflicts with ${S.branch} in ${list(got.conflicts)}; expected work that fits to the provisional work of the others; remedy: git fetch origin ${S.branch}, git merge origin/${S.branch}, solve it, push ${branch}, and hand it in again. Nothing was handed in`; return; }
    first = S.first(card.number, needsOf(card)).issues;
  });
  if (refused) throw new Error(refused);
  return { first, lacks };
}

// ---------- the command ----------

// Where an issue stands that nobody handed in. On any other its worker or the person is at work.
const READS = ['backlog', 'ready', 'wait-input', 'input-blessed', 'sent-back'];
const labelOf = (id) => def.states.find((s) => s.id === id).labels[0];
// The newest no of the person. The tool sends back too: that asks for a rework, and refuses nothing.
const noOf = (comments, all) => answers.records(comments).filter((r) => r.act === 'send-back' && (all || (r.by !== 'tool' && !r.integrator))).pop();
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Brings the branch and the issues together: the base comes in, the hand-ins that wait for the person join, what they said no to goes out,
// and the decisions of a commit that somebody made by hand go to its issue, which then waits for them. Run it as often as you like.
// `name`: { commit, card }, a commit there that names no issue, and the issue it is the work of. `on`: whether the setting lets work be built ahead; off, it ends
// what was begun, and touches no other issue.
async function sync(S, { request, repo: full, name, dry, on = true, now = () => new Date().toISOString() }) {
  const { repo } = S;
  const cards = async (of) => (await paged(request, `issues?state=open&labels=${encodeURIComponent(`${def.github.card},${labelOf(of)}`)}`)).filter((i) => !i.pull_request).map((i) => Object.assign(acts.cardOf(i), { waits: (i.issue_dependencies_summary || {}).blocked_by || 0 }));
  const waiting = (await Promise.all(['wait-output', 'done'].map(cards))).flat().sort((a, b) => a.number - b.number);
  const known = new Map(waiting.map((c) => [c.number, Promise.resolve(c)]));
  const cardOf = (n) => {
    if (!known.has(n)) known.set(n, request('GET', `issues/${n}`).then((i) => Object.assign(acts.cardOf(i), { dropped: i.state !== 'open' && ['not_planned', 'duplicate'].includes(i.state_reason) })));
    return known.get(n);
  };
  const saidOf = async (n) => { const c = await cardOf(n); c.comments = c.comments || await require('./act.js').comments(request, n); return c.comments; };
  const ours = async (c) => on || c.marks.provisional || (await saidOf(c.number), provisional.is(c));
  // The person dropped it: they closed it, or their newest answer put it back.
  const isDropped = async (c) => c.dropped || (c.state === 'backlog' && (answers.newest(await saidOf(c.number)) || {}).act === 'drop');
  // Whether its newest commit there is from before it was sent back: a newer one is the rework.
  const old = async (c, j, no) => { const r = c.state === 'sent-back' && no(await saidOf(c.number)); return !!r && Date.parse(r.c.created_at) >= j.at * 1000; };
  // `back`: those that only a worker can bring on, by number: { why, text }.
  let did, toRead, back;

  const work = async () => {
    did = []; toRead = []; back = new Map();
    if (!on && S.began && !S.goesOn) throw new Error('the setting provisional is off, so nothing is built ahead; expected on, or the paths and groups where it is; remedy: write provisional: on in the project\'s settings');
    if (S.goesOn) did.push(`${S.branch} was gone: it goes on from ${short(S.goesOn)}, the newest commit of it that a branch holds.`);
    const t = S.takeIn();
    for (const x of new Set(t.got)) did.push(`${x} came into ${S.branch}.`);
    if (t.conflicts) did.push(`${stuck(S, t)}.`);
    if (name) {
      const c = await cardOf(name.card);
      if (!c.open) throw new Error(`#${c.number} is closed, so nobody would read the commit; expected an open issue; remedy: open it again, or give the issue that needs this work`);
      const j = S.loose().find((x) => x.commit.startsWith(name.commit));
      if (!j) throw new Error(`${name.commit} is no commit of ${S.branch} without an issue; expected one of ${S.loose().map((x) => short(x.commit)).join(', ') || 'them, and there is none'}; remedy: node flow.html provisional lists them`);
      S.name(c.number, acts.idOf(c), j.commit);
      did.push(`${short(j.commit)} is the work of #${c.number}.`);
    }
    for (const n of new Set(S.live().map((j) => j.number))) {
      const mine = S.of(n);
      if (!mine.length) continue;
      const c = await cardOf(n);
      if (!(await ours(c))) continue;
      const dropped = await isDropped(c);
      if (!c.open && !dropped) { S.settle(n, 'its issue is closed'); continue; }
      const last = mine[mine.length - 1];
      if (!dropped && !(await old(c, last, noOf))) {
        const branch = acts.branchOf(c);
        const tip = repo.tip(branch);
        // What a commit by hand brought, the person reads in it, and so too what they gave to an issue that they know already.
        const other = c.state === 'wait-output' && !S.worksIn(tip).length && (!tip || S.unread(n, tip).length > 0);
        if (other && tip && !repo.holds(last.commit, tip)) back.set(n, { why: `${branch} and ${S.branch} hold different work of it`, text: `\`${S.branch}\` has work of it that \`${branch}\` does not hold: ${mine.map((j) => `${short(j.commit)} "${j.subject}"`).join(', ')}. Merge \`origin/${S.branch}\` into it, keep what is right, name its decisions, and hand it in again: the person reads one version.` });
        else if (other || (name && n === name.card && ['wait-output', 'done'].includes(c.state)) || (READS.includes(c.state) && !(await old(c, last, (x) => noOf(x, true))))) toRead.push(n);
        continue;
      }
      const after = S.after(n);
      const why = dropped ? 'dropped' : 'sent back';
      const got = S[dropped ? 'drop' : 'takeOut'](n, `it was ${why}${after.length ? `; built on it or next to it: ${refs(after)}` : ''}`);
      did.push(got.conflicts ? `#${n} was ${why} and stays on ${S.branch}: ${refs(after) || 'later work'} changed the same lines (${list(got.conflicts)}); its next hand-in goes on top.`
        : `#${n} went out of ${S.branch}, for it was ${why}.${(got.also || []).length ? ` With it went ${refs(got.also)}, for ${got.also.length > 1 ? 'they' : 'it'} changed the same lines.` : after.length ? ` Look at what stands on it: ${refs(after)}.` : ''}`);
    }
    // The commit that was handed in: a merge that did not go through may have left the tool's own on the branch.
    const works = new Map();
    const workOf = async (c) => {
      const tip = repo.tip(acts.branchOf(c));
      return !tip || !S.worksIn(tip).length ? tip : repo.at(handedHead(await saidOf(c.number)));
    };
    // What waits and is not there: it joins, and first what others stand on.
    const wants = async (c) => {
      const tip = await workOf(c);
      works.set(c.number, tip);
      const mine = S.of(c.number);
      // A newer hand-in than the one that is there, for the branch was gone.
      return !!tip && (!mine.length || (!mine.some((j) => [j.work, j.commit].includes(tip)) && handedHead(await saidOf(c.number)) === tip));
    };
    let left = [];
    for (const c of waiting) if (!back.has(c.number) && (await ours(c) || S.foreign(S.main, repo.tip(acts.branchOf(c)), c.number).length) && await wants(c)) left.push(c);
    const says = new Map();
    for (let more = true; more;) {
      more = false;
      for (const c of left) {
        const branch = acts.branchOf(c);
        const tip = works.get(c.number);
        const outs = S.outs(c.number);
        if (outs.some((j) => [j.work, j.commit].includes(tip))) {
          const [, by] = OUT_WHY.exec(outs[outs.length - 1].why) || [];
          back.set(c.number, { why: by ? `it changed the lines of #${by}, which went out` : `its work went out of ${S.branch}`, text: `Its work went out of \`${S.branch}\`${by ? `: #${by} was dropped, and this output changed the same lines` : ''}. Build it again without what is gone, and hand it in again.` });
          continue;
        }
        try {
          const got = join(S, c, acts.idOf(c), branch, tip, c.body);
          if (got.commit) { did.push(`#${c.number} joined ${S.branch}.`); says.delete(c.number); more = true; } else if (got.conflicts) says.set(c.number, { why: `it is handed in and does not fit on ${S.branch} (${list(got.conflicts)})`, back: S.mixed(tip, c.number) || (c.state === 'done' && c.waits > 0), then: ': nothing can be built on it before its merge' }); else if (got.why) says.set(c.number, { why: got.why, back: true });
        } catch (e) { if (e.fault) throw e; says.set(c.number, { why: `it did not join ${S.branch}: ${e.message}` }); }
      }
      left = left.filter((c) => !back.has(c.number) && !S.of(c.number).some((j) => j.work === works.get(c.number)));
    }
    // One that holds its own work alone goes into the base without this branch. For any other this is the only way, and a worker makes it fit; and so for
    // one with the yes that must wait for others: they may wait for it too, and only here can they go in together.
    for (const [n, { why, back: again, then = '' }] of says) {
      if (again) back.set(n, { why, text: `Its work cannot go on as it is: ${why}. Merge \`origin/${S.branch}\` into \`${acts.branchOf(await cardOf(n))}\`, solve what conflicts, and hand it in again.` });
      else did.push(`#${n}: ${why}${then}.`);
    }
  };
  if (dry) { await S.open(); await work(); } else await change(S, work);

  const io = { repo: { full, owner: full.split('/')[0], name: full.split('/')[1] } };
  const state = {};
  for (const [n, { why, text }] of back) {
    const card = await cardOf(n);
    if (!card.state) { did.push(`#${n}: ${why}. It has two labels of a state, for a move of it was cut short: the next look of the merge ends that, and it goes back after it.`); continue; }
    if (card.marks.parked) { did.push(`#${n}: ${why}. It is parked, so no worker gets it.`); continue; }
    if (!dry) await acts.perform(acts.steps(card, 'merge fails', { text, comments: await saidOf(n) }).steps, request, io);
    state[n] = 'sent-back';
    did.push(`#${n} ${dry ? 'would go' : 'goes'} back to a worker: ${why}.`);
  }
  for (const n of toRead) {
    try {
      did.push(await readIn(S, await cardOf(n), await saidOf(n), { request, io, dry, now }));
      if (!dry) state[n] = 'wait-output';
    } catch (e) { if (e.fault) throw e; did.push(`#${n}: its work is on ${S.branch}, and its issue does not show it: ${e.message}`); }
  }
  const live = [];
  for (const n of new Set(S.live().map((j) => j.number))) {
    const c = await cardOf(n);
    const first = S.first(n, needsOf(c));
    live.push({ card: n, title: c.title, state: state[n] || c.state, first: first.conflicts ? null : first.issues });
  }
  return { did, live, loose: S.loose().map((j) => ({ commit: j.commit, subject: j.subject, files: S.files(j) })) };
}
const OUT_WHY = /^Take out [^\n]*: #(\d+) goes out/;

// The work of commits that somebody made by hand, on its issue: the text gets what they say, and the person reviews it like every other. What
// the person or a worker does with the issue in the same moment stands: then the next run reads it.
async function readIn(S, card, comments, { request, io, dry, now }) {
  const { repo } = S;
  const n = card.number;
  const mine = S.of(n);
  const last = mine[mine.length - 1];
  const its = ['parked', 'withPerson'].find((m) => card.marks[m]);
  if (its) throw new Error(`it has the mark ${its === 'parked' ? 'parked' : 'with-person'}, which is the person's; expected none; remedy: they take it off, or say no to it`);
  if (!checks.isWorkItem(card.body) || checks.isStep(card.body)) throw new Error(`the text of #${n} is no work item; expected one; remedy: write it with the template (node flow.html template work-item)`);
  // Where a merge says nothing of decisions, the commits that it brought may.
  const said = mine.map((j) => {
    const texts = [j.message, ...repo.run(['log', '--first-parent', '--format=%B%x1e', `${j.onto}..${j.work}`]).split('\x1e')];
    return provisional.read(texts.find((x) => provisional.read(x).decisions.length) || j.message);
  });
  const all = { sees: said.map((x) => x.sees).filter(Boolean).pop() || '', decisions: said.flatMap((x) => x.decisions) };
  const lines = Object.entries((noOf(comments) || {}).lines || {}).filter(([, act]) => act === 'send-back').map(([id]) => id);
  const text = provisional.chapter(card.body, all, { commit: last.commit, branch: S.branch, refused: card.state === 'sent-back' ? lines : [] });
  const body = versions.stamp(card.body, text, { date: now().slice(0, 10), event: 'Implementation', by: 'the tool', what: `Its provisional work and decisions, read from ${mine.map((j) => short(j.commit)).join(', ')}.` });
  const branch = acts.branchOf(card);
  const was = repo.tip(branch);
  if (was && was !== last.commit && !repo.holds(last.commit, was) && !S.worksIn(was).length) throw new Error(`the branch ${branch} holds other work; expected the work of ${short(last.commit)} there, or no branch; remedy: look at it, then delete it or merge it`);
  const first = S.first(n, needsOf(card)).issues;
  const plan = acts.steps(card, 'read in', { read: short(last.commit), body, comments, base: S.base, branch: S.branch, first });
  if (!dry) {
    // The branch is at the merge itself: what somebody repaired in it is what the person reads, too.
    if (was !== last.commit) await (was ? repo.replace(last.commit, branch, was) : repo.push(last.commit, branch));
    const fresh = acts.cardOf(await request('GET', `issues/${n}`));
    if (fresh.body !== card.body || !fresh.open || String([...fresh.labels].sort()) !== String([...card.labels].sort())) throw new Error('somebody changed it in the same moment; expected it as it was read; remedy: node flow.html provisional once more');
    await acts.perform(plan.steps, request, io);
  }
  return `#${n} ${dry ? 'would wait' : 'waits'} for the person, provisional, with ${plural(all.decisions.length, 'decision')} from ${plural(mine.length, 'commit')}.${first.length ? ` ${refs(first)} must go first.` : ''}`;
}

module.exports = { here, needsOf, start, there, handIn, sync };
