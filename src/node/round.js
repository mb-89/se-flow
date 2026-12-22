// One round of the integrator (SPEC R6.g; the person, 22 Dec: "Everything that the integrator needs should be available
// through one of our tools within a short command"). It does what needs no session: it ends the dead claims, and asks the
// workflow flow-next for a look, which starts the runs and the merges within runs_per_hour and day_budget_usd. It answers
// with what only a session can do:
//   { repo, did: [lines], start: [what create_session takes, and the card], look: [{ session, card, why }],
//     tell: [lines for the person, each once], waits, idle }
// What the integrator did with the last answer comes in: `started` and `ended`, "12=session_x 14=session_y".
// `store` keeps between two rounds what GitHub does not know: the sessions that have not claimed yet, and what was told.
'use strict';
const fs = require('fs');
const path = require('path');
const cache = require('./cache.js');
const engine = require('../engine.js');
const roles = require('../roles.js');
const { TIERS, higher } = require('../model.js');
const { stands } = require('../stands.js');
const { settled } = require('./runner/propose.js');
const { going } = require('./runner/next.js');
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

// The looks of flow-next: { going, ended: when the last one ended }, or null where the project has none.
async function looksOf(gh) {
  try {
    const all = await gh.runs(WORKFLOWS.next.file, 10);
    return { going: all.some((r) => r.status !== 'completed'), ended: Math.max(0, ...all.filter((r) => r.status === 'completed').map((r) => Date.parse(r.updated_at) || 0)) };
  } catch (e) { if (e.status !== 404) throw e; return null; }
}

async function round({ repo, ref = 'main', deps, gh, store, me, settings, lift = false, started = '', ended = '', now = () => Date.now() }) {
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
  const { proposal } = await settled(src, settings, { now: now(), lift });
  const ready = proposal.cards.filter((x) => by.has(x.number));

  // The sessions: those that hold a card, and those that are on their way to one.
  const look = [];
  let live = 0;
  for (const c of cards.filter((x) => engine.held(x))) {
    const { owner } = await deps.claimOf(repo, c.number);
    delete st.sessions[c.number];
    if (!owner.startsWith(SESSION)) continue;
    live += 1;
    const silent = now() - (Date.parse(c.updatedAt) || 0);
    if (silent > settings.claim_silent_min * MIN) look.push({ session: owner.slice(SESSION.length), card: c.number, why: `it holds #${c.number}, and the card has not changed for ${Math.round(silent / MIN)} min` });
  }
  for (const [n, s] of Object.entries(st.sessions)) {
    // Handed in between two rounds, or gone from the queue.
    if (!ready.some((x) => x.number === Number(n))) { delete st.sessions[n]; continue; }
    live += 1;
    if (now() - s.at > settings.start_check_min * MIN) look.push({ session: s.id, card: Number(n), why: `it has not claimed #${n} within ${settings.start_check_min} min` });
  }

  // The cards a run may take are flow-next's. A look that has ended since a card last changed left it: a session takes it.
  // With runs_per_hour 0 no run starts by itself, so every card is a session's.
  let looks = await looksOf(gh);
  const byRuns = settings.runs_per_hour > 0;
  const runs = (await Promise.all([WORKFLOWS.runner, WORKFLOWS.sweep].map((w) => gh.runs(w.file, 100).catch((e) => { if (e.status !== 404) throw e; return []; })))).flat();
  const forRun = ready.filter((x) => x.box !== 'session' && !going(x, runs));
  const since = (t) => !looks.ended || looks.ended < (Date.parse(t) || 0);
  if (looks && !looks.going) {
    const merges = settings.merge === 'on' ? (await merge.candidates(gh, repo)).filter((i) => since(i.updated_at)) : [];
    const n = !byRuns ? 0 : forRun.filter((x) => since(by.get(x.number).updatedAt)).length;
    if (n || merges.length) {
      try {
        await gh.dispatch(WORKFLOWS.next.file, ref);
        did.push(`Asked ${WORKFLOWS.next.name} for a look: ${n} card(s) for a run, ${merges.length} for a merge.`);
      } catch (e) {
        if (![403, 404].includes(e.status)) throw e;
        looks = null;
        did.push(`${WORKFLOWS.next.name} cannot start (${e.message}); expected ${WORKFLOWS.next.file} in the project; remedy: node flow.html setup --write`);
      }
    }
  }
  const left = (x) => !byRuns || !looks || (!looks.going && !since(by.get(x.number).updatedAt));
  const want = ready.filter((x) => !st.sessions[x.number] && (x.box === 'session' || (forRun.includes(x) && left(x))));
  const free = Math.max(0, settings.max_workers - live);
  const start = want.slice(0, free).map((x) => {
    const back = (by.get(x.number).sentBack || {})[x.phase === 'build' ? 'output' : 'input'] || 0;
    const model = back >= settings.sent_back_limit && higher(x.model.id) ? TIERS[higher(x.model.id)] : x.model.id;
    return { card: x.number, title: `worker ${repo}#${x.number}`, model, source_url: `https://github.com/${repo}`, permission_mode: 'auto', prompt: roles.workerPrompt(repo, { card: x.number, phase: x.phase, me }), why: x.why };
  });

  // The outputs that the rule of the merge gives back to a worker: each is a paid run, so the person hears the number first.
  const again = settings.merge === 'on' ? cards.filter((c) => c.state === 'wait-output' && !c.marks.parked && judge(c, { marked: 'tool' }).to === 'back').length : 0;
  const words = [
    again ? `Up to ${again} output(s) with a check that is not green go back to a worker, at most ${settings.max_workers} (max_workers) at once.` : '',
    proposal.api.open ? '' : `The API takes no work now: ${proposal.api.why}.`,
    proposal.review.why ? `${proposal.review.held} design(s) held back: ${proposal.review.why}.` : '',
    ...cards.filter((c) => ['wait-output', 'done'].includes(c.state)).map((c) => { const t = stands(c, settings, now()); return t && `#${c.number}: ${t}`; }),
  ].filter(Boolean);
  const tell = words.filter((t) => !st.told.includes(t));
  if (st.closed && proposal.api.open) tell.unshift('The API takes work again.');
  store.set({ sessions: st.sessions, told: words, closed: !proposal.api.open });
  const more = want.length - start.length;
  return {
    repo, did, start, look, tell,
    waits: more ? `${more} more card(s) wait for a session: ${live} of ${settings.max_workers} (max_workers) are taken.` : '',
    idle: !start.length && !look.length && !live && !ready.length && !runs.some((r) => r.status !== 'completed'),
  };
}

module.exports = { round, storeOf };
