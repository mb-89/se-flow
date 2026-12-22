// One round of the integrator (SPEC R6.g; the person, 22 Dec: "Everything that the integrator needs should be available
// through one of our tools within a short command"). It is the only place that starts work: it ends the dead claims, starts
// the merge, takes `propose`'s box for each card, and starts the runs of the API box. It answers with what only a session can do:
//   { repo, did: [lines], start: [what create_session takes, and the card], look: [{ session, card, why }],
//     released: [{ card, why }], a worker gave it back: once the cause is gone, `again` starts it, "12 14",
//     tell: [lines for the person, each once], waits, idle }
// What the integrator did with the last answer comes in: `started` and `ended`, "12=session_x 14=session_y".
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
const { judge } = require('../merge.js');
const { WORKFLOWS } = require('./runner/workflows.js');

const MIN = 60000;
const SESSION = 'session:';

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
  const dir = cache.folder(env);
  const file = dir && path.join(dir, `${repo.replace('/', '__')}.round.json`);
  return {
    get() { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return kept.get(repo) || {}; } },
    set(s) {
      kept.set(repo, s);
      if (file) try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(s)); } catch (e) { /* the process remembers */ }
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
  const m = GAVE_UP.exec(String(((card.comments || []).filter(trusted).pop() || {}).body || ''));
  return m && !/^its (session|owner) has ended$/.test(m[1]) ? m[1] : '';
}

async function round({ repo, ref = 'main', deps, gh, store, me, settings, lift = false, started = '', ended = '', again = '', now = () => Date.now() }) {
  const [begun, over] = [pairs(started, 'started'), pairs(ended, 'ended')];
  const st = { sessions: {}, told: [], ...store.get() };
  const did = [];
  for (const x of begun) st.sessions[x.card] = { id: x.id, at: now() };
  for (const x of over) {
    if ((st.sessions[x.card] || {}).id === x.id) delete st.sessions[x.card];
    const claim = await deps.claimOf(repo, x.card);
    if (!claim.held) continue;
    if (claim.owner !== SESSION + x.id) { did.push(`#${x.card} is held by ${claim.owner || 'nobody named'}, not by ${SESSION}${x.id}: its claim stays.`); continue; }
    await deps.release(repo, x.card, { owner: claim.owner, note: `Released: its session has ended (${claim.owner}). The card is back in its queue.` });
    did.push(`#${x.card}: its session has ended; released.`);
  }
  did.push(...(await deps.watchdog(repo)).filter((l) => !l.includes(': held by ')));

  const src = await deps.read(repo);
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
  const out = new Map();
  for (const c of cards.filter((x) => engine.held(x))) {
    const { owner } = await deps.claimOf(repo, c.number);
    delete st.sessions[c.number];
    if (runOf(owner)) {
      const { id } = runOf(owner);
      const { resume } = batchOf(lists[1] || [], id, c.number);
      const b = out.get(id) || { cards: [], resume: [] };
      if (resume) out.set(id, { cards: [...b.cards, c.number], resume: resume.length > b.resume.length ? resume : b.resume });
    }
    if (!owner.startsWith(SESSION)) continue;
    held += 1;
    const silent = now() - (Date.parse(c.updatedAt) || 0);
    if (silent > settings.claim_silent_min * MIN) look.push({ session: owner.slice(SESSION.length), card: c.number, why: `it holds #${c.number}, and the card has not changed for ${Math.round(silent / MIN)} min` });
  }
  for (const [n, s] of Object.entries(st.sessions)) {
    // Handed in between two rounds, or gone from the queue.
    if (!ready.some((x) => x.number === Number(n))) { delete st.sessions[n]; continue; }
    held += 1;
    if (now() - s.at > settings.start_check_min * MIN) look.push({ session: s.id, card: Number(n), why: `it has not claimed #${n} within ${settings.start_check_min} min` });
  }

  if (lists[0]) await merge.start({ gh, repo, ref, settings, say: (l) => did.push(l) }, now());

  // A batch that is out: its answers are paid for, so a sweep that only goes on with it starts first.
  // Without a sign-in it would only fail, so it waits, and the person hears it.
  const unsigned = out.size > 0 && (await gh.signedIn()) === false;
  const starts = unsigned ? [] : [...out].map(([id, { cards, resume }]) => ({ w: WORKFLOWS.sweep, inputs: { cards: cards.join(' '), resume: resume.join(' ') }, what: `a sweep that fetches the answers of the batch of run ${id} for ${cards.map((n) => `#${n}`).join(', ')}, which are paid for` }));
  // The boxes. The API box takes nothing without its workflows, without a sign-in, or once the day's money is spent: then its
  // cards go to sessions, as `propose` does while the API is closed.
  const open = ready.filter((x) => !st.sessions[x.number] && !going(x, runs));
  const anew = String(again).split(/[\s,]+/).filter(Boolean).map((x) => Number(x.replace(/^#/, '')));
  const released = [];
  for (const x of open) {
    const c = by.get(x.number);
    if (!c.comments && c.commentCount && src.api) await github.comments(repo, src.api, c);
    const why = anew.includes(x.number) ? '' : gaveUp(c);
    if (why) released.push({ card: x.number, why });
  }
  const want = open.filter((x) => !released.some((r) => r.card === x.number));
  let shut = '';
  if (want.some((x) => x.box !== 'session')) {
    const day = await money.day(gh.api, repo, settings.day_budget_usd, now());
    shut = !lists[0] || !lists[1] ? 'the project has no workflows for it' : (await gh.signedIn()) === false ? 'it has no sign-in (node flow.html setup)' : day.left <= 0 ? money.words(day, settings.day_budget_usd) : '';
  }
  const free = { runs: shut ? 0 : Math.max(0, settings.max_workers - live(lists[0] || [])), sessions: Math.max(0, settings.max_workers - held) };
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

  // The outputs that the rule of the merge gives back to a worker: each is a paid run, so the person hears the number first.
  const reworks = settings.merge === 'on' ? cards.filter((c) => c.state === 'wait-output' && !c.marks.parked && judge(c, { marked: 'tool' }).to === 'back').length : 0;
  const words = [
    reworks ? `Up to ${reworks} output(s) with a check that is not green go back to a worker, at most ${settings.max_workers} (max_workers) at once.` : '',
    proposal.api.open ? '' : `The API takes no work now: ${proposal.api.why}.`,
    ...released.map((r) => `A worker gave #${r.card} back: ${r.why}. It starts again once that is repaired.`),
    unsigned ? 'The answers of a batch are paid for and wait: the API has no sign-in; remedy: node flow.html setup says how to give it one.' : '',
    shut ? `The API box is closed, and sessions take its cards: ${shut}.` : '',
    proposal.review.why ? `${proposal.review.held} design(s) held back: ${proposal.review.why}.` : '',
    ...cards.filter((c) => ['wait-output', 'done'].includes(c.state)).map((c) => { const t = stands(c, settings, now()); return t && `#${c.number}: ${t}`; }),
  ].filter(Boolean);
  const tell = words.filter((t) => !st.told.includes(t));
  if (st.closed && proposal.api.open) tell.unshift('The API takes work again.');
  store.set({ sessions: st.sessions, told: words, closed: !proposal.api.open });
  return {
    repo, did, start, look, released, tell,
    waits: more ? `${more} more card(s) wait for a place: at most ${settings.max_workers} (max_workers) sessions and as many runs at once, and one sweep.` : '',
    idle: !start.length && !look.length && !released.length && !held && !ready.length && !live(runs),
  };
}

module.exports = { round, storeOf };
