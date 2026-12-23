// Provisional work on its shared branch, and the issues it belongs to (SPEC R5.y, R5.z). The git is in src/node/shared.js, the texts in
// src/provisional.js.
//
//   here(full, settings)                  the shared branch of the checkout at hand, with the rights of its `origin`
//   start(S, card, waits, dry)            a claim: the branch is there and has the newest base; a rework gets its work back
//   handIn(S, card, body, branch, built)  a hand-in: the work joins; answers the issues that must go into the base first
//   sync(S, { request, repo, base, dry }) everything else, by one command of the integrator: { did, live }
'use strict';
const def = require('../definition.js');
const acts = require('../acts.js');
const answers = require('../answers.js');
const provisional = require('../provisional.js');
const versions = require('../template/versions.js');
const blockers = require('../blockers.js');
const checks = require('../template/checks.js');
const R = require('../ref.js');
const { repository } = require('./repository.js');
const { shared, change } = require('./shared.js');
const { ofCheckout } = require('./github-write.js');

function here(full, { base = 'main', provisional_branch: branch = 'provisional/dev' } = {}) {
  if (!ofCheckout(full, process.env)) throw new Error(`provisional work is joined with git, and this is no checkout of ${full}; expected one; remedy: run the command in the checkout of the project`);
  return shared(repository({ tree: process.env.FLOW_PROJECT || '.', repo: full }), { base, branch });
}

const list = (files) => files.slice(0, 10).join(', ') + (files.length > 10 ? ` and ${files.length - 10} more` : '');
const refs = (numbers) => numbers.map((n) => `#${n}`).join(', ');
const needsOf = (card) => blockers.named(card.body, card.repo).refs.filter((r) => R.repoOf(r) === card.repo).map(R.numberOf);
// The base conflicts with what is on the branch: work goes on without it, and somebody joins the two by hand.
const stuck = (S, t) => `${S.base} conflicts with ${S.branch} in ${list(t.conflicts)}, so ${S.branch} goes on without it; remedy: merge origin/${S.base} into a checkout of ${S.branch}, and push it (work there: ${refs([...new Set(S.live().filter((j) => S.files(j).some((f) => t.conflicts.includes(f))).map((j) => j.number))]) || 'none in these files'})`;

async function start(S, card, waits, dry) {
  const { repo } = S;
  let note = '';
  const work = () => { const t = S.takeIn(); if (t.conflicts) note = `${stuck(S, t)}.`; };
  if (dry) await S.open(); else await change(S, work);
  const on = waits.filter((c) => S.of(c.number).length);
  const off = waits.filter((c) => !on.includes(c)).map((c) => `#${c.number}`);
  if (off.length) throw new Error(`#${card.number} waits for ${off.join(', ')}, handed in and not on ${S.branch}; expected the work it stands on there; remedy: node flow.html provisional joins it, then claim again`);
  if (card.state !== 'sent-back' || dry) return { on, note };
  // The branch of a rework goes on from the shared branch, with its own work in it.
  const branch = acts.branchOf(card);
  const was = repo.tip(branch);
  const at = S.again(card.number, acts.idOf(card));
  const own = !was || S.workIn(was) ? '' : was;
  const m = !at ? { conflicts: [] } : own && !repo.holds(at, own) ? repo.merge(own, at, `Merge ${S.branch} into ${branch}`) : { commit: at };
  if (m.conflicts) note = `${note} Your work was taken out of ${S.branch}, and it no longer fits there: it is ${was ? `on ${branch}` : 'in its merge commit'}. Merge ${S.branch} into it, and keep what is yours.`.trim();
  else if (m.commit !== was) await (was ? repo.replace(m.commit, branch, was) : repo.push(m.commit, branch));
  return { on, note };
}

async function handIn(S, card, body, branch, built) {
  const { repo } = S;
  let first = [];
  await change(S, () => {
    const work = repo.tip(branch);
    const mine = built && built.local(branch);
    // The steps of the hand-in say what is wrong with either.
    if (!work || (mine && mine !== work)) return;
    S.takeIn();
    if (built && !built.nothing && !repo.difference(S.tip, work).length && !S.of(card.number).length) throw acts.noWork(card, branch);
    const got = S.join(card.number, work, provisional.message(card, acts.idOf(card), body));
    if (got.conflicts) throw new Error(`the work of #${card.number} conflicts with ${S.branch} in ${list(got.conflicts)}; expected work that fits to the provisional work of the others; remedy: git fetch origin ${S.branch}, git merge origin/${S.branch}, solve it, push ${branch}, and hand it in again. Nothing was handed in`);
    first = S.first(card.number, needsOf(card)) || [];
  });
  return first;
}

// ---------- the command ----------

const READS = ['backlog', 'ready', 'wait-input', 'input-blessed', 'sent-back'];
const labelOf = (id) => def.states.find((s) => s.id === id).labels[0];

// Brings the branch and the issues together: the base comes in, the hand-ins that wait for the person join, what they said no to goes out,
// and the decisions of a commit that somebody made by hand go to its issue, which then waits for them. Run it as often as you like.
async function sync(S, { request, repo: full, dry, now = () => new Date().toISOString() }) {
  const { repo } = S;
  const known = new Map();
  const cardOf = async (n) => {
    if (!known.has(n)) known.set(n, request('GET', `issues/${n}`).then((i) => Object.assign(acts.cardOf(i), { dropped: i.state !== 'open' && i.state_reason === 'not_planned' })));
    return known.get(n);
  };
  const saidOf = async (n) => { const c = await cardOf(n); c.said = c.said || await require('./act.js').comments(request, n); return c.said; };
  const waiting = (await Promise.all(['wait-output', 'done'].map((s) => request('GET', `issues?state=open&labels=${encodeURIComponent(`${def.github.card},${labelOf(s)}`)}&per_page=100`)))).flat().filter((i) => !i.pull_request).map(acts.cardOf);
  let did = [];
  let toRead = [];
  // Whether the newest commit of an issue came after the no: then it is the rework, and not what they said no to.
  const newer = async (n, j) => { const no = answers.records(await saidOf(n)).filter((r) => r.act === 'send-back').pop(); return !!no && Date.parse(no.c.created_at) < j.at * 1000; };

  const work = async () => {
    did = []; toRead = [];
    const t = S.takeIn();
    for (const x of new Set(t.got)) did.push(`${x} came into ${S.branch}.`);
    if (t.conflicts) did.push(`${stuck(S, t)}.`);
    for (const n of new Set(S.live().map((j) => j.number))) {
      const c = await cardOf(n);
      const j = S.of(n).pop();
      if (!c.open && !c.dropped) { S.settle(n, 'its issue is closed'); continue; }
      const no = c.state === 'sent-back' && !(await newer(n, j));
      if (!c.dropped && !no) { if (READS.includes(c.state)) toRead.push(n); continue; }
      const after = S.after(n);
      const got = S.takeOut(n, `${c.dropped ? 'it was dropped' : 'it was sent back'}${after.length ? `; built on it or next to it: ${refs(after)}` : ''}`);
      did.push(got.conflicts ? `#${n} was ${c.dropped ? 'dropped' : 'sent back'} and stays on ${S.branch}: ${refs(after) || 'later work'} changed the same lines (${list(got.conflicts)}); its next hand-in goes on top.`
        : `#${n} went out of ${S.branch}, for it was ${c.dropped ? 'dropped' : 'sent back'}.${after.length ? ` Look at what stands on it: ${refs(after)}.` : ''}`);
    }
    for (const c of waiting) {
      const tip = repo.tip(acts.branchOf(c));
      if (!tip || S.workIn(tip) || c.marks.provisional) continue;
      const got = S.join(c.number, tip, provisional.message(c, acts.idOf(c), c.body));
      if (got.conflicts) did.push(`#${c.number} is handed in and does not fit on ${S.branch} (${list(got.conflicts)}): nothing can be built on it before its merge.`);
      else if (!got.there) did.push(`#${c.number} joined ${S.branch}.`);
    }
  };
  if (dry) { await S.open(); await work(); } else await change(S, work);

  for (const n of toRead) {
    const card = await cardOf(n);
    try {
      did.push(await readIn(S, card, await saidOf(n), { request, full, dry, now }));
    } catch (e) { did.push(`#${n}: its work is on ${S.branch}, and its issue does not show it yet: ${e.message}`); }
  }
  const live = [];
  for (const n of new Set(S.live().map((j) => j.number))) {
    const c = await cardOf(n);
    live.push({ card: n, title: c.title, state: toRead.includes(n) && !dry ? 'wait-output' : c.state, first: S.first(n, needsOf(c)) });
  }
  return { did, live };
}

// The work of a commit that somebody made by hand, on its issue: the text gets what the commit says, and the person reviews it like every other.
async function readIn(S, card, comments, { request, full, dry, now }) {
  const { repo } = S;
  const n = card.number;
  const mine = S.of(n);
  const last = mine[mine.length - 1];
  if (!checks.isWorkItem(card.body) || checks.isStep(card.body)) throw new Error(`the text of #${n} is no work item; expected one; remedy: write it with the template (node flow.html template work-item)`);
  // Where the merge says nothing of decisions, the commits that it brought may.
  const texts = [last.message, ...repo.run(['log', '--first-parent', '--format=%B%x1e', `${last.onto}..${last.work}`]).split('\x1e')];
  const said = provisional.read(texts.find((x) => provisional.read(x).decisions.length) || last.message);
  const body = versions.stamp(card.body, provisional.chapter(card.body, said, { commit: last.commit, branch: S.branch }), { date: now().slice(0, 10), event: 'Implementation', by: 'the tool', what: `Its provisional work and decisions, read from ${last.commit.slice(0, 7)}.` });
  const branch = acts.branchOf(card);
  const was = repo.tip(branch);
  if (was && was !== last.work && !repo.holds(last.work, was) && !S.workIn(was)) throw new Error(`the branch ${branch} holds other work; expected the work of ${last.commit.slice(0, 7)} there, or no branch; remedy: look at it, then delete it or merge it`);
  const first = S.first(n, needsOf(card)) || [];
  const plan = acts.steps(card, 'read in', { read: last.commit.slice(0, 7), body, comments, base: S.base, branch: S.branch, first });
  if (!dry) {
    if (was !== last.work) await (was ? repo.replace(last.work, branch, was) : repo.push(last.work, branch));
    await acts.perform(plan.steps, request, { repo: { full, owner: full.split('/')[0], name: full.split('/')[1] } });
  }
  return `#${n} ${dry ? 'would wait' : 'waits'} for the person, provisional, with ${said.decisions.length} decision${said.decisions.length === 1 ? '' : 's'} from its commit.${first.length ? ` ${refs(first)} must go first.` : ''}`;
}

module.exports = { here, start, handIn, sync };
