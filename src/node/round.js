// One round of the integrator (SPEC R6.g; the person, 22 Dec: "Everything that the integrator needs should be available
// through one of our tools within a short command"). It is the only place that starts work: it ends the dead claims, starts
// the merge, takes `propose`'s box for each card, and starts the runs of the API box. It answers with what only a session can do:
//   { repo, did: [lines], start: [what create_session takes, and the card], look: [{ session, card, why }],
//     archive: [{ session, card, why }], the sessions it started whose claim has ended, each once,
//     released: [{ card, why }], a worker gave it back, or could not claim it twice: once the cause is gone, `again` starts it, "12 14",
//     tell: [lines for the person, each once], waits, idle, then: what the integrator does next, in one sentence }
// What the integrator did with the last answer comes in: `started` and `ended`, "12=session_x 14=session_y".
// With `wait`, the round first waits for the merge that the last one started, or found on its way: it ends by itself in minutes,
// and nothing wakes the integrator when it does.
// `store` keeps between two rounds what GitHub does not know: the sessions that have not claimed yet, and what was told.
'use strict';
const fs = require('fs');
const path = require('path');
const cache = require('./cache.js');
const engine = require('../engine.js');
const github = require('./github.js');
const { trusted } = require('../card.js');
const roles = require('../roles.js');
const { TIERS, higher } = require('../model.js');
const { runOf } = require('../owner.js');
const { stands } = require('../stands.js');
const { settled } = require('./runner/propose.js');
const { going, heldBack, batchOf, ASK } = require('./runner/tries.js');
const money = require('./runner/money.js');
const merge = require('./runner/merge.js');
const signIn = require('./runner/sign-in.js');
const watch = require('./runner/watch.js');
const { apart, order } = require('../pull.js');
const { judge } = require('../merge.js');
const blockers = require('../blockers.js');
const { idOf } = require('../acts.js');
const { WORKFLOWS } = require('./runner/workflows.js');

const MIN = 60000;
const SESSION = 'session:';
// How long one call waits for a merge, and how often it looks. A merge that takes longer is waited for by the next call.
const WAIT_MIN = 10;
const LOOK_S = 20;
// So many sessions that end on a card with no claim are no accident: what stops them stops the next one too.
const LOST = 2;
// How many cards one line names.
const MANY = 10;

function pairs(text, name) {
  return String(text || '').split(/[\s,]+/).filter(Boolean).map((x) => {
    const m = /^#?(\d+)=(?:session:)?([\w-]+)$/.exec(x);
    if (!m) throw new Error(`${name} holds "${x}"; expected cards with their sessions, like 12=session_x; remedy: give each as <card>=<session id>`);
    return { card: Number(m[1]), id: m[2] };
  });
}

// The file beside the saved copy of GitHub's answers; without it the process remembers.
const kept = new Map();
function storeOf(repo, env) {
  const file = cache.fileOf(repo, 'round.json', env);
  const name = repo.toLowerCase();
  return {
    get() { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return kept.get(name) || {}; } },
    set(s) {
      kept.set(name, s);
      if (file) try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(s)); } catch (e) { /* the process remembers */ }
    },
  };
}

// The runs GitHub lists of a workflow, or null where the project has none.
const runsOf = async (gh, w) => { try { return await gh.runs(w.file, 100); } catch (e) { if (e.status !== 404) throw e; return null; } };
const live = (runs) => runs.filter((r) => r.status !== 'completed').length;

// Why a worker's session gave the card back in its own words, or '': its release is the newest word on the card. Such a card
// waits until the integrator says that the cause is gone (`again`), or somebody writes on it: else each round would start
// one more session on the same fault.
const GAVE_UP = /^Released: ([\s\S]+) \(session:[\w-]+\)\. /;
function gaveUp(card) {
  const last = (card.comments || []).filter(trusted).pop() || {};
  const m = GAVE_UP.exec(String(last.body || ''));
  return m && !/^its (session|owner) has ended$/.test(m[1]) ? { why: m[1], said: `${last.id || last.created_at}` } : null;
}

// Waits until the merge has ended, or WAIT_MIN are up. A run that GitHub does not show yet, or a GitHub that gives no answer, is
// looked for again. Without an id GitHub gets one look's time to list the run.
async function settledMerge(gh, { id }, { now = () => Date.now(), sleep = (s) => new Promise((r) => { setTimeout(r, s * 1000); }) }) {
  const until = now() + WAIT_MIN * MIN;
  do {
    if (!id) { await sleep(LOOK_S); return; }
    const r = await gh.run(id).catch((e) => { if (e.passing || e.status === 404) return null; throw e; });
    if (r && r.status === 'completed') return;
    await sleep(LOOK_S);
  } while (now() < until);
}

async function round({ repo, ref = 'main', deps, gh, store, me, settings, wrote = null, clock = {}, lift = false, wait = false, started = '', ended = '', again = '', toolIsOld = async () => false, now = () => Date.now() }) {
  const [begun, over] = [pairs(started, 'started'), pairs(ended, 'ended')];
  // `again`: the release that a card may start again after, by card. It holds until another word is the newest on the card.
  // `named`: what `again` named, until a round has read the cards. `lost`: the sessions that ended with no claim, by card.
  const st = { sessions: {}, told: [], signs: {}, again: {}, named: [], lost: {}, began: [], left: { cards: {} }, ...store.get() };
  // `began`: the sessions of this integrator that no round has named as done. `left`: what the last look of flow-merge left waiting.
  for (const x of begun) st.sessions[x.card] = { id: x.id, at: now() };
  st.began = [...st.began.filter((s) => !begun.some((x) => x.id === s.id)), ...begun.map((x) => ({ session: x.id, card: x.card }))];
  st.named = [...new Set([...st.named, ...String(again).split(/[\s,]+/).filter(Boolean).map((x) => Number(x.replace(/^#/, '')))])];
  // GitHub may give no answer below, and the integrator says it once.
  store.set(st);
  if (wait && st.merging) await settledMerge(gh, st.merging, clock);
  const did = [];
  for (const x of over) {
    if ((st.sessions[x.card] || {}).id === x.id) delete st.sessions[x.card];
    const claim = await deps.claimOf(repo, x.card);
    if (!claim.held) { st.lost[x.card] = [...new Set([...(st.lost[x.card] || []), x.id])]; continue; }
    if (claim.owner !== SESSION + x.id) { did.push(`#${x.card} is held by ${claim.owner || 'nobody named'}, not by ${SESSION}${x.id}: its claim stays.`); continue; }
    await deps.release(repo, x.card, { owner: claim.owner, note: `Released: its session has ended (${claim.owner}). The card is back in its queue.` });
    did.push(`#${x.card}: its session has ended; released.`);
  }
  did.push(...(await deps.watchdog(repo)).filter((l) => !l.includes(': held by ')));

  const src = await deps.read(repo);
  // The base has a newer tool than this session, which keeps the one of its checkout: it starts no worker, and hands over once
  // each session it started holds its card, for no other integrator knows of those.
  const old = await toolIsOld(src, ref);
  const own = (c) => c.kind === 'card' && c.open && (!c.repo || c.repo === repo.toLowerCase());
  const cards = src.cards.filter(own);
  const by = new Map(cards.map((c) => [c.number, c]));
  const lists = await Promise.all([WORKFLOWS.runner, WORKFLOWS.sweep].map((w) => runsOf(gh, w)));
  const runs = lists.flatMap((l) => l || []);
  const { proposal } = await settled(src, settings, { now: now(), lift, left: (c) => heldBack(c, runs, now()) });
  const ready = proposal.cards.filter((x) => by.has(x.number));

  // The sessions: those that hold a card, and those that are on their way to one.
  const look = [];
  let held = 0;
  const holding = new Set();
  const out = new Map();
  for (const c of cards.filter((x) => engine.held(x))) {
    const { owner } = await deps.claimOf(repo, c.number);
    delete st.sessions[c.number];
    delete st.lost[c.number];
    if (runOf(owner)) {
      const { id } = runOf(owner);
      const { resume } = batchOf(lists[1] || [], id, c.number);
      const b = out.get(id) || { cards: [], resume: [] };
      if (resume) out.set(id, { cards: [...b.cards, c.number], resume: resume.length > b.resume.length ? resume : b.resume });
    }
    if (!owner.startsWith(SESSION)) continue;
    held += 1;
    holding.add(owner.slice(SESSION.length));
    const silent = now() - (Date.parse(c.updatedAt) || 0);
    if (silent > settings.claim_silent_min * MIN) look.push({ session: owner.slice(SESSION.length), card: c.number, why: `it holds #${c.number}, and the card has not changed for ${Math.round(silent / MIN)} min` });
  }
  for (const [n, s] of Object.entries(st.sessions)) {
    // Handed in between two rounds, or gone from the queue.
    if (!ready.some((x) => x.number === Number(n))) { delete st.sessions[n]; continue; }
    held += 1;
    if (now() - s.at > settings.start_check_min * MIN) look.push({ session: s.id, card: Number(n), why: `it has not claimed #${n} within ${settings.start_check_min} min` });
  }

  // A session whose claim has ended is done: it handed in, gave the card back, or lost it. One on its way to a card is not.
  const isOver = (s) => !holding.has(s.session) && !Object.values(st.sessions).some((x) => x.id === s.session);
  const done = st.began.filter(isOver);
  st.began = st.began.filter((s) => !isOver(s));

  let looked = null;
  const merging = !lists[0] ? null : await merge.start({ gh, repo, ref, settings, say: (l) => did.push(l), ended: (r) => { looked = r; } }, now());
  // Why the last look of the merge left a card waiting: read once for each look. GitHub gives no answer: the next round asks.
  if (looked && looked.id !== st.left.run) st.left = await merge.told(gh, looked).catch(() => st.left);

  // A batch that is out: its answers are paid for, so a sweep that only goes on with it starts first.
  // Without a sign-in it would only fail, so it waits, and the person hears it.
  let api = null;
  const signed = async () => { api = api || (await signIn.known({ gh, runs, wrote, seen: st.signs })); st.signs = api.seen; return api; };
  const unsigned = out.size > 0 && (await signed()).ok === false;
  const starts = unsigned ? [] : [...out].map(([id, { cards, resume }]) => ({ w: WORKFLOWS.sweep, inputs: { cards: cards.join(' '), resume: resume.join(' ') }, what: `a sweep that fetches the answers of the batch of run ${id} for ${cards.map((n) => `#${n}`).join(', ')}, which are paid for` }));
  // The boxes. The API box takes nothing without its workflows, without a sign-in, or once the day's money is spent: then its
  // cards go to sessions, as `propose` does while the API is closed.
  const open = ready.filter((x) => !st.sessions[x.number] && !going(x, runs));
  const anew = st.named;
  st.named = [];
  // A card that has moved on since has no lost start.
  for (const n of Object.keys(st.lost)) if (anew.includes(Number(n)) || !ready.some((x) => x.number === Number(n))) delete st.lost[n];
  const released = [];
  const again_ = {};
  for (const n of new Set([...open.map((x) => x.number), ...anew.filter((x) => by.has(x))])) {
    const c = by.get(n);
    if (!c.comments && c.commentCount && src.api) await github.comments(repo, src.api, c);
    const gave = gaveUp(c);
    const lost = st.lost[n] || [];
    if (lost.length >= LOST) { released.push({ card: n, why: `${lost.length} sessions started on it and ended with no claim (${lost.join(', ')}); the last one says why` }); continue; }
    if (!gave) continue;
    if (anew.includes(n) || st.again[n] === gave.said) again_[n] = gave.said; else released.push({ card: n, why: gave.why });
  }
  // A card that no round looked at now keeps its word: it may be on its way.
  st.again = { ...Object.fromEntries(Object.entries(st.again).filter(([n]) => by.has(Number(n)) && !open.some((x) => x.number === Number(n)))), ...again_ };
  const want = open.filter((x) => !released.some((r) => r.card === x.number));
  let shut = '';
  const first = want.find((x) => x.box !== 'session');
  if (first) {
    const day = await money.day(gh.api, repo, settings.day_budget_usd, now());
    if (!lists[0] || !lists[1]) shut = 'the project has no workflows for it';
    else if (day.left <= 0) shut = money.words(day, settings.day_budget_usd);
    else {
      const known = await signed();
      shut = known.ok ? '' : known.why || await check(first.number);
    }
  }
  // Nobody knows whether the runs have a sign-in: one dry run says it, and the round waits for its answer, so that no card waits for
  // the next round. Why the API box stays closed, or ''.
  async function check(card) {
    let r;
    try {
      r = await watch.start(gh, { card, ask: signIn.ASK, ref, dryRun: true, within: settings.start_check_min, ...clock });
    } catch (e) {
      return `the check of its sign-in gave no answer: ${e.message}; remedy: node flow.html setup --write --sign-in yes, or no`;
    }
    did.push(`Asked whether the runs have a Claude sign-in${r.run ? ` (run ${r.run}, a dry run)` : ''}: ${r.signedIn ? 'yes' : r.signedIn === false ? signIn.NONE : 'no answer yet'}.`);
    return r.signedIn ? '' : r.signedIn === false ? signIn.because(r.run) : 'the check of its sign-in has not said yet whether it has one';
  }
  const free = { runs: shut ? 0 : Math.max(0, settings.max_workers - live(lists[0] || [])), sessions: old ? 0 : Math.max(0, settings.max_workers - held) };
  const [chosen, batch] = [[], []];
  let more = 0;
  for (const x of want) {
    const api = x.box !== 'session' && !shut;
    if (api && x.door === 'batch') { if (live(lists[1]) || out.size) more += 1; else batch.push(x.number); continue; }
    // A card of either box goes where fewer work; the probe of a closed API is a run.
    const run = api && free.runs > 0 && (x.door === 'probe' || free.runs >= free.sessions);
    if (run) { free.runs -= 1; starts.push({ w: WORKFLOWS.runner, inputs: { card: String(x.number), ask: ASK }, what: `a run for #${x.number}${x.door === 'probe' ? ', as the probe of the API' : ''}` }); } else if (free.sessions > 0 && x.door !== 'probe') { free.sessions -= 1; chosen.push(x); } else more += 1;
  }
  if (batch.length) starts.push({ w: WORKFLOWS.sweep, inputs: { cards: batch.join(' ') }, what: `one sweep of ${batch.map((c) => `#${c}`).join(', ')}` });
  for (const x of starts) {
    try {
      const r = await gh.dispatch(x.w.file, ref, { ...x.inputs, ...(lift ? { lift: 'true' } : {}) });
      const id = r && (r.workflow_run_id || r.id);
      did.push(`Started ${x.what}${id ? ` (run ${id})` : ''}.`);
    } catch (e) {
      if (e.passing) throw e;
      did.push(`${x.what} did not start: ${e.message}; remedy: node flow.html setup says what the project lacks`);
    }
  }
  const start = chosen.map((x) => {
    const back = (by.get(x.number).sentBack || {})[x.phase === 'build' ? 'output' : 'input'] || 0;
    const model = back >= settings.sent_back_limit && higher(x.model.id) ? TIERS[higher(x.model.id)] : x.model.id;
    return { card: x.number, title: `worker ${repo}#${x.number}`, model, source_url: `https://github.com/${repo}`, permission_mode: 'auto', prompt: roles.workerPrompt(repo, { card: x.number, phase: x.phase, me }), why: x.why };
  });

  // What the tool asked the person about an output, and whether it needs a second yes, stand in its comments.
  if (src.api) await github.pool(cards.filter((c) => c.state === 'wait-output' && !c.marks.parked), github.POOL, (c) => github.comments(repo, src.api, c).catch(() => null));

  // The outputs that the rule of the merge gives back to a worker: each is a paid run, so the person hears the number first.
  const reworks = settings.merge === 'on' ? cards.filter((c) => c.state === 'wait-output' && !c.marks.parked && judge(c, { marked: 'tool' }).to === 'back').length : 0;
  // The blockers that a text names and GitHub has no link to. Only a card that may start is worth a question about an issue
  // that no list holds. A text that names no issue is said for all cards in one line.
  const ids = new Map(cards.map((c) => [idOf(c), c.ref]));
  const [unlinked, loose] = [new Map(), new Map()];
  await github.pool(cards, github.POOL, async (c) => {
    const known = (r) => src.plan.card(r);
    const none = await blockers.unlinked(c, c.blockedBy, (r) => (known(r) ? known(r).open : !!src.api && ready.some((x) => x.number === c.number) && github.isOpen(src.api, r).catch(() => false)), (id) => ids.get(id));
    if (none.open.length) unlinked.set(c.number, none.open);
    if (none.loose.length) loose.set(c.number, none.loose.map((x) => `"${x.slice(0, 60)}"`));
  });
  const named = (map) => { const all = [...map].sort((a, b) => a[0] - b[0]).map(([n, l]) => `#${n} (${l.join(', ')})`); return all.slice(0, MANY).join(', ') + (all.length > MANY ? ` and ${all.length - MANY} more` : ''); };
  // A word of the last look holds for a card that still waits. While another look is on its way, only what was said already stays.
  const leftBy = (c) => { const why = !c.marks.parked && st.left.cards[c.number]; const t = why ? `#${c.number}: ${WORKFLOWS.merge.name} left it: ${why}` : ''; return merging && !st.told.includes(t) ? '' : t; };
  const words = [
    st.left.tools || '',
unlinked.size ? `${unlinked.size} card(s) name a blocker in their text that GitHub has no link to, so they do not wait for it: ${named(unlinked)}; remedy: ${blockers.LINK}.` : '',
    loose.size ? `${loose.size} card(s) hold a text in blocked_by that names no issue, and it holds up nothing: ${named(loose)}.` : '',
    reworks ? `Up to ${reworks} output(s) with a check that is not green go back to a worker, at most ${settings.max_workers} (max_workers) at once.` : '',
    proposal.api.open ? '' : `The API takes no work now: ${proposal.api.why}.`,
    ...released.map((r) => `#${r.card} starts no more by itself: ${r.why}. It starts again once that is repaired.`),
    unsigned ? 'The answers of a batch are paid for and wait: the API has no sign-in; remedy: node flow.html setup says how to give it one.' : '',
    shut ? `The API box is closed, and sessions take its cards: ${shut}.` : '',
    apart([...proposal.broken, ...order({ role: 'person', plan: src.plan, settings }).broken], src.plan),
    proposal.review.why ? `${proposal.review.held} design(s) held back: ${proposal.review.why}.` : '',
    ...cards.filter((c) => ['wait-output', 'done'].includes(c.state)).map((c) => { const t = stands(c, settings, now()); return t ? `#${c.number}: ${t}` : leftBy(c); }),
  ].filter(Boolean);
  const tell = words.filter((t) => !st.told.includes(t));
  if (st.closed && proposal.api.open) tell.unshift('The API takes work again.');
  // What comes next, so that the integrator judges nothing. A round that would only find the same again is not asked for.
  const say = [start.length && 'started (each session you started, as <card>=<session id>)', look.length && 'ended (each one that has ended, the same way)', merging && 'wait'].filter(Boolean).join(', ');
  const handOver = old && !Object.keys(st.sessions).length;
  const tidy = done.length ? 'Archive the sessions of "archive".' : '';
  const then = handOver ? `${tidy ? `${tidy} ` : ''}The tool on ${ref} is newer than the one of this session: tell the dispatcher so, for it starts a new integrator in your place. Then end your turn, and do no more rounds.` : [
    start.length && 'Start the sessions of "start".', look.length && 'Look at the sessions of "look".', tidy,
    !say ? 'End your turn: only sessions, runs or the person are waited for.'
      : merging ? `Then call round with ${say}: it returns when ${WORKFLOWS.merge.name} has ended, or after ${WAIT_MIN} minutes, and does the next round.`
        : `Then call round with ${say}. ${start.length ? `Did you start none${look.length ? ', and has none ended' : ''}` : 'Has none ended'}? End your turn.`,
  ].filter(Boolean).join(' ');
  // Why each is done: where its card stands, and the worker's own words where it gave the card back.
  const archive = done.map((s) => { const c = by.get(s.card); const gave = c && gaveUp(c); return { ...s, why: `it holds no card any more: #${s.card} is ${c ? c.state || 'in no one state' : 'closed'}${gave ? `, given back: ${gave.why}` : ''}` }; });
  store.set({ ...st, merging, told: words, closed: !proposal.api.open });
  return {
    repo, did, start, look, archive, released, tell,
    waits: more && old ? `${more} more card(s) wait for the new integrator.` : more ? `${more} more card(s) wait for a place: at most ${settings.max_workers} (max_workers) sessions and as many runs at once, and one sweep.` : '',
    then,
    idle: !start.length && !look.length && !released.length && !held && !ready.length && !live(runs),
  };
}

module.exports = { round, storeOf };
