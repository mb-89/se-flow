// One round of the integrator (SPEC R6.g; the person, 22 Dec: "Everything that the integrator needs should be available
// through one of our tools within a short command"). It is the only place that starts work: it ends the dead claims, starts
// the merge, takes `propose`'s box for each card, and starts the runs of the API box. It answers with what only a session can do:
//   { repo, did: [lines], start: [what create_session takes, and the card], look: [{ session, card, why }],
//     archive: [{ session, card, why }], the sessions it started whose claim has ended, each once,
//     released: [{ card, why }], a worker gave it back, or could not claim it twice: once the cause is gone, `again` starts it, "12 14",
//     words: [{ card, title, words }], what the person wrote with a yes to a result: `words` says what became of it,
//     tell: [lines for the person, each once], waits, idle, then: what the integrator does next, in one sentence }
// What the integrator did with the last answer comes in: `started` and `ended`, "12=session_x 14=session_y".
// With `wait`, the call first waits for the run that the last round started, or found on its way: a merge, or the check of the sign-in. It ends by
// itself in minutes, and nothing wakes the integrator when it does. While it goes on, the answer says so and asks for the next call.
// With `free`, a round does only what starts no work: it ends claims and cut answers, lets the rule decide and starts the merge. What a full round would
// start now it only names (`left_out`, and in `waits`), and keeps none of it as started.
// `store` keeps between two rounds what GitHub does not know: the sessions that have not claimed yet, and what was told.
'use strict';
const { byId } = require('../named.js');
const fs = require('fs');
const path = require('path');
const cache = require('./cache.js');
const def = require('../definition.js');
const engine = require('../engine.js');
const github = require('./github.js');
const { HEARD_DAYS, STOPPED, unanswered, noted, gaveUp, hadIt, blocked } = require('../said.js');
const { marked, ofTool, newer } = require('../answers.js');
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
const { cardsOf } = watch;
const { apart, order } = require('../pull.js');
const said = require('../merge.js');
const { HELD, UNPROVEN, UNTESTED, READER, STUCK, HAND, waitsFor } = said;
const blockers = require('../blockers.js');
const designRule = require('../design-rule.js');
const sha256 = require('../sha256.js');
const { idOf } = require('../acts.js');
const { sameFiles, filesOf } = require('../same-files.js');
const { moved } = require('../moved.js');
const { listOf } = require('../template/checks.js');
const red = require('../red-runs.js');
const { WORKFLOWS } = require('./runner/workflows.js');

const MIN = 60000;
const SESSION = 'session:';
// A cloud session cuts a call of a tool after 60 s (seen on 22 Dec 2026). So a call answers before: it waits at most WAIT_S for a run on
// its way, how often it looks, and all it asks of GitHub ends at CALL_S (door.js `within`). An answer that took longer than CUT_S
// may have reached nobody: the next one says its words again.
const [WAIT_S, LOOK_S, CALL_S, CUT_S] = [30, 10, 50, 55];
// A call with `wait` does the whole round so often, also while the run goes on: the reports of workers wait for nothing.
const ROUND_MIN = 10;
// A merge without a check ends in a minute, and one with a check in half an hour (31 minutes on average in SE, 24 Dec 2026), one after the other. So a
// call waits for a run that began at most SOON_MIN ago. For an older one the integrator ends its turn, and looks again after MERGE_MIN: the run needs nobody.
const [SOON_MIN, MERGE_MIN] = [3, 20];
const awayOf = (free) => `${WORKFLOWS.merge.name} works on GitHub by itself, one check after the other: set your timer to ${MERGE_MIN} minutes with the message "${WORKFLOWS.merge.name} is on its way: ask for a round${free ? ' with free' : ''}.", and end your turn. Such a look does not count as one without work.`;
// So long GitHub may take to list a run that was started.
const LISTED_MIN = 5;
// So many sessions that end on a card with no claim are no accident: what stops them stops the next one too.
const LOST = 2;
// How many designs one second look takes, and how long it may take.
// A design read for gaps costs about 100,000 tokens (ten of SE, 24 Dec), so one session takes few.
const [LOOKS, GAPS, LOOK_MIN] = [10, 3, 30];

// The sessions that hold no card: the second look at designs, the one at results (the setting judgement), and the answers to comments of the person.
const HELPERS = ['looker', 'reader', 'replier'];
const DID = { looker: 'second look', reader: 'reading of a result', replier: 'answer' };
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


// What stands still, [card, sentence]: a line for each, and one line for more than FEW with the same cause, for which the detail stands on the card.
const FEW = 3;
function gathered(list) {
  const by = new Map();
  for (const [n, t] of list) { const k = t.split(/(?<=:) /).slice(0, 3).join(' ').replace(/\d+/g, 'n').slice(0, 120); by.set(k, [...(by.get(k) || []), [n, t]]); }
  return [...by.values()].flatMap((all) => (all.length <= FEW ? all.map(([n, t]) => `#${n}: ${t}`) : [`${all.map(([n]) => `#${n}`).join(', ')}: ${all[0][1].slice(0, 200)}${all[0][1].length > 200 ? '...' : ''} (so for #${all[0][0]}; the others wait for the same cause)`]));
}

// Waits for a run, as long as one call may: { ended, run }. A run that GitHub does not show yet, or a GitHub that gives no answer, is
// looked for again. Without an id GitHub gets one look's time to list the run.
async function settledRun(gh, { id }, until, { now = () => Date.now(), sleep = (s) => new Promise((r) => { setTimeout(r, s * 1000); }) }) {
  if (!id) { await sleep(LOOK_S); return { ended: true, run: null }; }
  for (;;) {
    const r = await gh.run(id).catch((e) => { if (e.passing || e.status === 404) return null; throw e; });
    if (r && r.status === 'completed') return { ended: true, run: r };
    if (now() + LOOK_S * 1000 > until) return { ended: false, run: r };
    await sleep(LOOK_S);
  }
}

// The one rule for a design that nobody would notice (src/design-rule.js): what holds goes in with the tool's own record, and what lacks nothing but a
// second look is asked for one. Answers { passed, look: [cards], stay: [[number, why]] }: why one that says "nothing" itself waits all the same.
// Its comments are read only where all else holds, so a queue of old designs costs nothing.
// A design that the second agent found weak goes back to a worker with the remark, once by itself; then it is the integrator's (`weak`), who says
// `again` for one more. The person hears of none.
async function byTheRule({ repo, src, deps, settings, rule, did, again, now }) {
  const out = { changed: 0, look: [], gaps: new Set(), stay: [], weak: [] };
  // Old designs that wait are not read all at once on the day that a project gets this: only what changed lately.
  const each = (c) => settings.design_look === 'on' && (Date.parse(c.updatedAt) || 0) > now() - HEARD_DAYS * 24 * 60 * MIN;
  const own = src.cards.filter((c) => c.kind === 'card' && c.open && (!c.repo || c.repo === repo.toLowerCase()));
  // What the person did to a card counts for its group: they are looking at it.
  const theirs = (g) => { const c = g && own.find((x) => designRule.groupOf(x) === g && (x.marks.parked || x.marks.withPerson || (x.state === 'sent-back' && (x.answer || {}).act === 'send-back' && x.answer.by !== 'tool'))); return c ? `the person marked, parked or sent back #${c.number} of its group ${g}` : ''; };
  const ctx = (c) => ({ visible: settings.visible, byRule: settings.by_rule, unserved: rule.unserved, hasCode: rule.hasCode, each: each(c), group: theirs(designRule.groupOf(c)) });
  await github.pool(own.filter((c) => c.state === 'wait-input'), github.POOL, async (c) => {
    let got = designRule.judge({ ...c, comments: null }, ctx(c));
    if (got.to === 'look') {
      if (!c.comments && src.api) await github.comments(repo, src.api, c);
      got = designRule.judge({ ...c, comments: c.comments || [] }, ctx(c));
      // Their yes would be for the text of the issue, and not for the newer one that they have just read.
      if (newer(c.comments)) {
        await deps.fix(repo, c.number, { text: 'A comment says that it replaces the design, and no yes covers a comment. Bring what it says into the text of the issue, look whether it still fits, and hand it in again.', bodySha: sha256(c.body) });
        out.changed += 1;
        out.stay.push([c.number, 'it goes to a worker, not to you: a comment says that it replaces the design, and your yes would not cover it. The worker brings it into the text; write no such comment']);
        return;
      }
    }
    if (got.to === 'look') { out.look.push(c); if (got.gaps) out.gaps.add(c.number); }
    else if (got.to === 'wait' && got.says) out.stay.push([c.number, `its design waits for you, though it says that nobody notices it: ${got.why}`]);
    else if (got.to === 'pass') {
      const text = `Started by the rule: a person would notice nothing. It serves ${got.serves.join(', ')}, its checks are green, and it asks nothing. A second agent (${got.by.by}) looked for something and found nothing: ${got.by.evidence.replace(/\s+/g, ' ')}\n\nIts build waits for you if it changes anything you see. The setting by_rule switches this off.`;
      await deps.pass(repo, c.number, { text, bodySha: sha256(c.body) });
      out.changed += 1;
      did.push(`#${c.number}: its design starts by the rule, for a person would notice nothing (${got.by.by} looked too).`);
    } else if (got.to === 'fix') {
      const remark = got.by.evidence.replace(/\s+/g, ' ');
      if (designRule.fixes(c) > 0 && !again.includes(c.number)) { out.weak.push({ card: c.number, why: `a second agent found its design weak once more, and nobody but you is asked: ${remark}` }); return; }
      await deps.fix(repo, c.number, { text: `${got.gaps ? `A second agent (${got.by.by}) read it before the person, and found` : `A person would notice nothing of it, so nobody asks them. The second agent (${got.by.by}) found it wrong or weak`}: ${remark}\n\nRepair the design, and hand it in again.`, bodySha: sha256(c.body) });
      out.changed += 1;
      did.push(`#${c.number}: its design goes back to a worker with the remark of the second look.`);
    }
  });
  out.look.sort((a, b) => a.number - b.number);
  return out;
}

// The names today of the files that the builds name and that were moved since: a Map. One list of all files says which are not there.
async function newNames({ gh, repo, ref, plan }) {
  const out = new Map(), files = filesOf(plan);
  if (files.length < 2) return out;
  const { tree, truncated } = (await gh.api('GET', `repos/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`)) || {};
  if (!tree || truncated) return out;
  const there = new Set(tree.map((f) => f.path));
  const request = (m, p) => gh.api(m, `repos/${repo}/${p}`);
  for (const { path, since } of files) if (!there.has(path) && !out.has(path)) out.set(path, await moved(request, [path], { base: ref, since, there: (f) => there.has(f) }));
  for (const [path, names] of out) { const now = names.filter((f) => there.has(f)); if (now.length) out.set(path, now); else out.delete(path); }
  return out;
}

// What a round with free left out, in one sentence for the integrator.
function leftWords({ sessions, runs, batch, looks, results = [], answers, sign_in: signs, batch_out: out, later }) {
  const named = (l) => `${l.slice(0, MANY).map((n) => `#${n}`).join(', ')}${l.length > MANY ? ` and ${l.length - MANY} more` : ''}`;
  const all = [[sessions, 'session(s) for'], [runs, 'run(s) for'], [batch, 'issue(s) in a paid batch:'], [looks, 'design(s) for a second look:'], [results, 'result(s) for a second agent to read:'], [answers, 'comment(s) of the person to answer, on']].filter(([l]) => l.length).map(([l, t]) => `${l.length} ${t} ${named(l)}`);
  if (signs.length) all.push(`first ask whether the runs have a sign-in, for ${signs.length} issue(s): ${named(signs)}`);
  if (later) all.push(`${later} more wait for a place, or for a build of the same file`);
  return [all.length ? `This round started no work. A full round would start now: ${all.join('; ')}.` : 'This round started no work, and a full round would start none now.', out.length ? `A batch is out, for ${named(out)}: this round does not go on with it.` : ''].filter(Boolean).join(' ');
}

async function round({ repo, ref = 'main', deps, gh, store, me, settings, wrote = null, clock = {}, lift = false, wait = false, last = false, free: noWork = false, started = '', ended = '', again = '', toolIsOld = async () => false, redRuns = async () => ({ red: [], note: '' }), rule = {}, now = () => Date.now() }) {
  if (noWork && last) throw new Error('free and last do not go together: the last round says that no work is left, and one with free leaves work undone; expected one of them; remedy: give free alone');
  const [begun, over] = [pairs(started, 'started'), pairs(ended, 'ended')];
  const AWAY = awayOf(noWork);
  // `again`: the release that a card may start again after, by card. It holds until another word is the newest on the card.
  // `named`: what `again` named, until a round has read the cards. `lost`: the sessions that ended with no claim, by card.
  // `asked`: the runs started that GitHub may not list yet, by card. `over`: the ended sessions that were handled: a call that was cut comes again.
  // `merging`: { id, at, round }, the merge on its way, and when a whole round was done last. `check`: the same for the dry run that asks for the sign-in.
  const t0 = clock.now ? clock.now() : Date.now();
  const st = { asked: {}, over: [], check: null, sessions: {}, told: [], signs: {}, again: {}, named: [], lost: {}, began: [], left: { cards: {} }, looker: null, unlooked: {}, reader: null, unread: {}, replier: null, unreplied: {}, heard: null, red: [], ...store.get() };
  // `began`: the sessions of this integrator that no round has named as done. `left`: what the last look of flow-merge left waiting.
  // `looker`: { cards, at, id }, the session on its way to the designs that need a second look; `unlooked`: how often one left no word, by card.
  // `reader`, `unread`: the same for the results that a second agent reads first (the setting judgement), as the last look of flow-merge named them.
  // `replier`, `unreplied`: the same for the comments of the person that wait for an answer; `heard`: { at, cards }, when the comments were read last, and the cards with one.
  const helps = new Map();
  for (const k of HELPERS) {
    const x = st[k] && !st[k].id && begun.find((b) => b.card === st[k].cards[0] && !helps.has(b));
    if (x) { helps.set(x, k); st[k] = { ...st[k], id: x.id, at: now() }; }
  }
  for (const x of begun) if (!helps.has(x)) st.sessions[x.card] = { id: x.id, at: now() };
  st.began = [...st.began.filter((s) => !begun.some((x) => x.id === s.id)), ...begun.map((x) => ({ session: x.id, card: x.card, ...(helps.has(x) ? { look: helps.get(x) } : {}) }))];
  st.named = [...new Set([...st.named, ...String(again).split(/[\s,]+/).filter(Boolean).map((x) => Number(x.replace(/^#/, '')))])];
  // GitHub may give no answer below, and the integrator says it once.
  store.set(st);
  // Kept at once: the process may end, and the caller hears nothing of a call that was cut.
  const keep = (x) => { Object.assign(st, x); store.set({ ...store.get(), ...x }); };
  const on = st.merging || (st.check && !st.check.said ? st.check : null);
  if (wait && on) {
    const got = await settledRun(gh, on, t0 + WAIT_S * 1000, clock);
    const news = begun.length || over.length || String(again).trim() || now() - (on.round || 0) >= ROUND_MIN * MIN;
    if (!got.ended && !news) {
      const what = st.merging ? WORKFLOWS.merge.name : 'the check of the sign-in';
      const min = Math.round((now() - on.at) / MIN);
      return { repo, did: [`${what} is ${(got.run || {}).status === 'queued' ? 'still waiting to start' : 'still running'} (run ${on.id}, started ${min} min ago).`], start: [], look: [], archive: [], released: [], tell: [], waits: '', then: st.merging && now() - on.at >= SOON_MIN * MIN ? AWAY : `Still running: call round with wait${noWork ? ' and free' : ''} again, now.`, idle: false };
    }
  }
  const did = [];
  for (const x of over) {
    if (st.over.includes(x.id)) continue;
    st.over = [...st.over, x.id].slice(-50);
    if ((st.sessions[x.card] || {}).id === x.id) delete st.sessions[x.card];
    const claim = await deps.claimOf(repo, x.card);
    if (!claim.held) { st.lost[x.card] = [...new Set([...(st.lost[x.card] || []), x.id])]; continue; }
    if (claim.owner !== SESSION + x.id) { did.push(`#${x.card} is held by ${claim.owner || 'nobody named'}, not by ${SESSION}${x.id}: its claim stays.`); continue; }
    await deps.release(repo, x.card, { owner: claim.owner, note: `Released: its session has ended (${claim.owner}). The card is back in its queue.` });
    delete st.lost[x.card];
    did.push(`#${x.card}: its session has ended; released.`);
  }
  did.push(...(await deps.watchdog(repo)).filter((l) => !l.includes(': held by ')));

  let src = await deps.read(repo);
  // The page of the person writes their answer in several calls, and a phone may lose the last one. Their answer says where the
  // card goes, so nobody asks them again. One card that GitHub does not give holds up no round.
  let whole = 0;
  for (const c of src.cards.filter((x) => x.kind === 'card' && x.open && !x.state && (!x.repo || x.repo === repo.toLowerCase()) && engine.cutMoves(x).some((t) => t.by.includes('person')))) {
    const got = await deps.endCutMove(repo, c.number).catch((e) => { did.push(`#${c.number}: a move was cut short, and it could not be ended now (${e.message}).`); return null; });
    if (!got) continue;
    whole += 1;
    did.push(`#${c.number}: the answer of the person of ${got.answer.c.created_at.slice(0, 16).replace('T', ' ')} UTC was cut short on its way. Its old label ${def.states.find((s) => s.id === got.from).labels[0]} is off now, and the card is ${got.to}.`);
  }
  if (whole) src = await deps.read(repo);
  // The designs that start by the rule, before anything else, so their builds are work of this same round.
  const designs = await byTheRule({ repo, src, deps, settings, rule, did, again: st.named, now });
  // What the tool sent back for a red check that is green now is done again before a worker gets it.
  const back = src.cards.filter((c) => c.kind === 'card' && c.open && c.state === 'sent-back' && !engine.held(c) && (!c.repo || c.repo === repo.toLowerCase()));
  if (src.api) await github.pool(back.filter((c) => !c.comments), github.POOL, (c) => github.comments(repo, src.api, c).catch(() => null));
  const taken = await merge.takeBack({ gh, repo, settings, cards: back, stand: (n, o) => deps.stand(repo, n, o), say: (l) => did.push(l) });
  if (designs.changed || taken.length) src = await deps.read(repo);
  // The base has a newer tool than this session, which keeps the one of its checkout: it starts no worker, and hands over once
  // each session it started holds its card, for no other integrator knows of those.
  const old = await toolIsOld(src, ref);
  const own = (c) => c.kind === 'card' && c.open && (!c.repo || c.repo === repo.toLowerCase());
  const cards = src.cards.filter(own);
  const by = new Map(cards.map((c) => [c.number, c]));
  const lists = await Promise.all([WORKFLOWS.runner, WORKFLOWS.sweep].map((w) => runsOf(gh, w)));
  const runs = lists.flatMap((l) => l || []);
  const { proposal } = await settled(src, settings, { now: now(), lift, left: (c) => heldBack(c, runs, now()) });
  // The words of a yes with changes: the integrator says what became of them, and until then nobody works on them.
  if (src.api) await github.pool(cards.filter((c) => c.state === 'done' && !c.comments), github.POOL, (c) => github.comments(repo, src.api, c).catch(() => null));
  const spoken = cards.filter((c) => !engine.held(c)).map((c) => ({ card: c.number, title: c.title, words: said.openWords(c) })).filter((x) => x.words);
  const ready = proposal.cards.filter((x) => by.has(x.number) && !spoken.some((w) => w.card === x.number));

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
    if (engine.silent(c, settings, now())) look.push({ session: owner.slice(SESSION.length), card: c.number, why: `it holds #${c.number}, and the card has not changed for ${Math.round((now() - (Date.parse(c.updatedAt) || 0)) / MIN)} min` });
  }
  const read = async (c) => { if (!c.comments && c.commentCount && src.api) await github.comments(repo, src.api, c); return c; };
  for (const [n, s] of Object.entries(st.sessions)) {
    // Handed in between two rounds, or gone from the queue; or claimed and given back between them, or sent back again already: nobody holds it, and it did claim.
    if (!ready.some((x) => x.number === Number(n))) { delete st.sessions[n]; continue; }
    if (hadIt(await read(by.get(Number(n))), SESSION + s.id)) { delete st.sessions[n]; delete st.lost[n]; continue; }
    held += 1;
    if (now() - s.at > settings.start_check_min * MIN) look.push({ session: s.id, card: Number(n), why: `it has not claimed #${n} within ${settings.start_check_min} min` });
  }

  // A session whose claim has ended is done: it handed in, gave the card back, or lost it. One on its way to a card is not.
  // The second looks: one session of a small model for up to LOOKS designs. It is done when each has its word, or has moved on.
  // The comments of the person that wait for an answer go the same way.
  const comments = await heardOn(cards.filter((c) => ['wait-input', 'wait-output', 'done'].includes(c.state)));
  // What the last look of the merge left to a second agent, until its word for this commit is there. An older look may still name one that has moved on.
  if (src.api) await github.pool(cards.filter((c) => ['wait-output', 'done'].includes(c.state) && said.judging(settings) && !c.comments), github.POOL, (c) => github.comments(repo, src.api, c).catch(() => null));
  const toRead = () => cards.filter((c) => said.judging(settings) && c.state === 'wait-output' && !c.marks.parked && String(st.left.cards[c.number] || '').startsWith(READER) && !waitsFor(c.comments) && !designRule.readerOf({ ...c, comments: c.comments || [] }, said.handedHead(c.comments)).word);
  for (const [k, un, list] of [['looker', 'unlooked', designs.look], ['reader', 'unread', toRead()], ['replier', 'unreplied', comments]]) {
    const still = (n) => list.some((c) => c.number === Number(n));
    if (st[k]) {
      const without = st[k].cards.filter(still);
      const late = now() - st[k].at > (st[k].id ? LOOK_MIN : settings.start_check_min) * MIN;
      if (!without.length || late) {
        if (late && st[k].id) for (const n of without) st[un][n] = (st[un][n] || 0) + 1;
        st[k] = null;
      } else held += 1;
    }
    for (const n of Object.keys(st[un])) if (!still(n)) delete st[un][n];
  }
  // Read where a card changed since the last round (the first one looks HEARD_DAYS back), and where a comment waited then: a queue that stands costs nothing.
  async function heardOn(waiting) {
    const { at, cards: had, open = [] } = st.heard || { at: now() - HEARD_DAYS * 24 * 60 * MIN, cards: [] };
    st.heard = { at: now(), cards: had };
    await github.pool(waiting.filter((c) => src.api && !c.comments && c.commentCount && (had.includes(c.number) || (Date.parse(c.updatedAt) || 0) >= at)), github.POOL, (c) => github.comments(repo, src.api, c));
    // The merge closes an issue, and no list of open ones has it then: its notes wait all the same.
    // One that a merge took between two rounds was in no list with its yes: it is read once.
    const gone = open.filter((n) => !by.has(n) && !had.includes(n));
    const closed = had.filter((n) => !waiting.some((c) => c.number === n)).concat(gone).filter(() => src.api).map((n) => ({ number: n, state: 'closed', marks: {}, commentCount: 1 }));
    await github.pool(closed, github.POOL, (c) => github.comments(repo, src.api, c));
    const fresh = (c) => noted(c).filter((x) => x.at > now() - HEARD_DAYS * 24 * 60 * MIN);
    const out = waiting.concat(closed).filter((c) => unanswered(c) || fresh(c).length).sort((a, b) => a.number - b.number);
    for (const c of out) if (!had.includes(c.number) && fresh(c).length) did.push(`#${c.number} is blessed, with ${fresh(c).length} note${fresh(c).length > 1 ? 's' : ''}: ${fresh(c).map((x) => `${x.id} "${x.note.slice(0, 160)}"`).join('; ')}. A session answers: a note that asks for something becomes an issue of its own.`);
    st.heard.cards = out.map((c) => c.number);
    st.heard.open = cards.filter((c) => ['wait-output', 'done'].includes(c.state)).map((c) => c.number);
    return out;
  }
  const isOver = (s) => !HELPERS.some((k) => st[k] && st[k].id === s.session) && !holding.has(s.session) && !Object.values(st.sessions).some((x) => x.id === s.session);
  const done = st.began.filter(isOver);
  st.began = st.began.filter((s) => !isOver(s));

  let looked = null;
  const mine = st.merging && st.merging.id && st.merging.at > now() - LISTED_MIN * MIN ? st.merging : null;
  const found = !lists[0] ? null : await merge.start({ gh, repo, ref, settings, mine, say: (l) => did.push(l), ended: (r) => { looked = r; } }, now());
  const merging = found && { id: found.id, at: st.merging && st.merging.id === found.id && st.merging.at || now(), round: now() };
  keep({ merging });
  // The outputs that nobody has tested yet are work for the integrator itself, so each round names them.
  const untested = await merge.untested(gh.api, repo, settings, cards);
  if (untested.length) did.push(merge.wantTest(untested, settings.runner_base));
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
  // A start that GitHub does not list yet is on its way too: a call that comes twice starts nothing twice.
  const listed = (n, at) => runs.some((r) => cardsOf(r).includes(Number(n)) && (Date.parse(r.created_at) || 0) >= at - MIN);
  for (const [n, at] of Object.entries(st.asked)) if (at < now() - LISTED_MIN * MIN || listed(n, at)) delete st.asked[n];
  // A design that may start by the rule, once its second look is there, is not built ahead of it.
  const looking = (x) => designs.look.some((c) => c.number === x.number) && (st.unlooked[x.number] || 0) < LOST;
  const open = ready.filter((x) => !st.sessions[x.number] && !going(x, runs) && !st.asked[x.number] && !looking(x));
  const anew = st.named;
  st.named = [];
  // A card that has moved on since has no lost start.
  for (const n of Object.keys(st.lost)) if (anew.includes(Number(n)) || !ready.some((x) => x.number === Number(n))) delete st.lost[n];
  const released = [];
  // The designs that a worker gave back with a question to the person: nobody builds them ahead.
  const asks = new Set();
  const again_ = {};
  for (const n of new Set([...open.map((x) => x.number), ...anew.filter((x) => by.has(x))])) {
    const gave = gaveUp(await read(by.get(n)));
    if (by.get(n).state === 'wait-input' && waitsFor(by.get(n).comments)) { asks.add(n); continue; }
    const lost = st.lost[n] || [];
    if (lost.length >= LOST) { released.push({ card: n, why: `${lost.length} sessions started on it and ended with no claim (${lost.join(', ')}); the last one says why` }); continue; }
    if (!gave) continue;
    if (anew.includes(n) || st.again[n] === gave.said) again_[n] = gave.said; else released.push({ card: n, why: gave.why });
  }
  // A card that no round looked at now keeps its word: it may be on its way.
  st.again = { ...Object.fromEntries(Object.entries(st.again).filter(([n]) => by.has(Number(n)) && !open.some((x) => x.number === Number(n)))), ...again_ };
  // The results that wait for the integrator (src/merge.js STUCK): named in `again`, one goes to a worker once more, and what a person did in GitHub lets the merge look again.
  const results = [];
  for (const c of cards.filter((x) => said.judging(settings) && anew.includes(x.number) && ['wait-output', 'done'].includes(x.state))) {
    const on = said.stopped(c.comments);
    if (!on) continue;
    if (on.who === 'person') await deps.say(repo, c.number, marked(`${said.ONCE}the merge looks again.`));
    else await deps.redo(repo, c.number, { text: `The integrator asks for one more try: ${on.why}\n\nThis is the word of the tool, and no answer of the person.` });
    c.state = on.who === 'person' ? c.state : 'sent-back';
    did.push(`#${c.number}: ${on.who === 'person' ? 'the merge looks at it again' : 'its result goes to a worker once more'}.`);
  }
  // What only the integrator hears stands in `released`, and not in `tell`.
  const want = open.filter((x) => !asks.has(x.number) && !released.some((r) => r.card === x.number));
  let shut = '';
  // The check of the sign-in is on its way: the cards of the API box wait for it.
  let asking = false;
  const SILENT = 'the check of its sign-in has not said yet whether it has one';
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
  // Nobody knows whether the runs have a sign-in: one dry run says it. This call does not wait for it: until it has said it, or for
  // start_check_min, the cards of the API box wait, and the next call looks. Why the API box stays closed, or ''.
  async function check(card) {
    const within = settings.start_check_min * MIN;
    if (st.check && st.check.at > now() - 60 * MIN) {
      if (!st.check.said && st.check.at > now() - within) {
        const r = await watch.look(gh, String(st.check.id)).catch((e) => ({ signedIn: null, state: e.passing ? 'queued' : 'deaf' }));
        if (r.signedIn !== null) { keep({ check: { ...st.check, said: true } }); did.push(`The check of the sign-in says: ${r.signedIn ? 'yes' : signIn.NONE}.`); return r.signedIn ? '' : signIn.because(r.run); }
        if (['queued', 'starting', 'started'].includes(r.state)) { asking = true; return ''; }
      }
      keep({ check: { ...st.check, said: true } });
      return SILENT;
    }
    if (noWork) { asking = true; return ''; }
    let id;
    try {
      const r = await gh.dispatch(WORKFLOWS.runner.file, ref, { card: String(card), ask: signIn.ASK, dry_run: 'true' });
      id = r && (r.workflow_run_id || r.id);
    } catch (e) {
      return `the check of its sign-in gave no answer: ${e.message}; remedy: node flow.html setup --write --sign-in yes, or no`;
    }
    if (!id) return SILENT;
    keep({ check: { id, at: now(), round: now() } });
    did.push(`Asked whether the runs have a Claude sign-in (run ${id}, a dry run).`);
    return check(card);
  }
  const free = { runs: shut ? 0 : Math.max(0, settings.max_workers - live(lists[0] || []) - Object.keys(st.asked).length), sessions: old ? 0 : Math.max(0, settings.max_workers - held) };
  // The second look comes first: it is short, and frees a build.
  const toLook = designs.look.filter((c) => (st.unlooked[c.number] || 0) < LOST), quick = toLook.filter((c) => !designs.gaps.has(c.number));
  const wantLook = quick.length ? quick.slice(0, LOOKS) : toLook.slice(0, GAPS);
  const looks = [];
  if (wantLook.length && !st.looker && free.sessions > 0) {
    free.sessions -= 1;
    const cards = wantLook.map((c) => c.number);
    if (!noWork) st.looker = { cards, at: now(), id: null };
    looks.push({ card: cards[0], title: `worker ${repo}#${cards[0]} (second look)`, model: quick.length ? TIERS.haiku : TIERS.sonnet, source_url: `https://github.com/${repo}`, permission_mode: 'auto', prompt: roles.lookerPrompt(repo, { cards, me }), why: `a second look at ${cards.length} design(s) ${quick.length ? 'that say a person would notice nothing' : 'before the person reads them'}: ${cards.map((n) => `#${n}`).join(', ')}` });
  }
  const wantRead = toRead().filter((c) => (st.unread[c.number] || 0) < LOST).slice(0, GAPS);
  if (wantRead.length && !st.reader && free.sessions > 0) {
    free.sessions -= 1;
    const cards = wantRead.map((c) => c.number);
    if (!noWork) st.reader = { cards, at: now(), id: null };
    looks.push({ card: cards[0], title: `worker ${repo}#${cards[0]} (second look at a result)`, model: TIERS.sonnet, source_url: `https://github.com/${repo}`, permission_mode: 'auto', prompt: roles.readerPrompt(repo, { cards, me }), why: `a second agent reads ${cards.length} result(s), and what is as the person said yes to goes in without them: ${cards.map((n) => `#${n}`).join(', ')}` });
  }
  const wantReply = comments.filter((c) => (st.unreplied[c.number] || 0) < LOST).slice(0, LOOKS);
  if (wantReply.length && !st.replier && free.sessions > 0) {
    free.sessions -= 1;
    const cards = wantReply.map((c) => c.number);
    if (!noWork) st.replier = { cards, at: now(), id: null };
    looks.push({ card: cards[0], title: `worker ${repo}#${cards[0]} (answer)`, model: TIERS.sonnet, source_url: `https://github.com/${repo}`, permission_mode: 'auto', prompt: roles.replierPrompt(repo, { cards, me }), why: `the person wrote on ${cards.length} card(s), and nobody has answered: ${cards.map((n) => `#${n}`).join(', ')}` });
  }
  const [chosen, batch, late] = [[], [], []];
  let more = 0;
  // Two builds of one file, and neither waits for the other: the first one starts now, and the second in a later round, so the pair is
  // named before both run (src/same-files.js). Nothing holds it longer: the merge takes the newest base.
  const refs = new Set(cards.map((c) => c.ref));
  const meet = sameFiles(src.plan, listOf(settings.shared_files), await newNames({ gh, repo, ref: settings.runner_base || ref, plan: src.plan })).filter((m) => m.pair.some((r) => refs.has(r)));
  const [begins, second] = [new Set(), []];
  for (const x of want) {
    const { ref: own } = by.get(x.number);
    if (x.phase === 'build' && meet.some((m) => m.pair.includes(own) && m.pair.some((r) => begins.has(r)))) { second.push(x.number); continue; }
    if (asking && x.box !== 'session') { late.push(x.number); continue; }
    const api = x.box !== 'session' && !shut;
    if (api && x.door === 'batch') { if (live(lists[1]) || out.size) more += 1; else batch.push(x.number); continue; }
    // A card of either box goes where fewer work; the probe of a closed API is a run.
    const run = api && free.runs > 0 && (x.door === 'probe' || free.runs >= free.sessions);
    if (x.phase === 'build' && (run || (free.sessions > 0 && x.door !== 'probe'))) begins.add(own);
    if (run) { free.runs -= 1; starts.push({ w: WORKFLOWS.runner, inputs: { card: String(x.number), ask: ASK }, what: `a run for #${x.number}${x.door === 'probe' ? ', as the probe of the API' : ''}` }); } else if (free.sessions > 0 && x.door !== 'probe') { free.sessions -= 1; chosen.push(x); } else more += 1;
  }
  if (batch.length) starts.push({ w: WORKFLOWS.sweep, inputs: { cards: batch.join(' ') }, what: `one sweep of ${batch.map((c) => `#${c}`).join(', ')}` });
  const runsNow = starts.filter((x) => x.w === WORKFLOWS.runner).map((x) => Number(x.inputs.card));
  const leftOut = !noWork ? null : { sessions: chosen.map((x) => x.number), runs: runsNow, batch, looks: looks.some((x) => /second look\)/.test(x.title)) ? wantLook.map((c) => c.number) : [], ...(looks.some((x) => /at a result/.test(x.title)) ? { results: wantRead.map((c) => c.number) } : {}), answers: looks.some((x) => /answer/.test(x.title)) ? wantReply.map((c) => c.number) : [], sign_in: late, batch_out: [...out.values()].flatMap((x) => x.cards), later: more + second.length };
  for (const x of noWork ? [] : starts) {
    const cards = String(x.inputs.card || x.inputs.cards).split(/[\s,]+/).filter(Boolean);
    keep({ asked: { ...st.asked, ...Object.fromEntries(cards.map((n) => [n, now()])) } });
    try {
      const r = await gh.dispatch(x.w.file, ref, { ...x.inputs, ...(lift ? { lift: 'true' } : {}) });
      const id = r && (r.workflow_run_id || r.id);
      did.push(`Started ${x.what}${id ? ` (run ${id})` : ''}.`);
    } catch (e) {
      // No answer: it may have started all the same, so the cards stay asked for.
      if (e.passing) throw e;
      keep({ asked: Object.fromEntries(Object.entries(st.asked).filter(([n]) => !cards.includes(n))) });
      did.push(`${x.what} did not start: ${e.message}; remedy: node flow.html setup says what the project lacks`);
    }
  }
  const start = noWork ? [] : looks.concat(chosen.map((x) => {
    const back = (by.get(x.number).sentBack || {})[x.phase === 'build' ? 'output' : 'input'] || 0;
    const model = (back >= settings.sent_back_limit || (x.phase === 'build' && said.judging(settings) && said.tries(by.get(x.number).comments) > said.TRIES) || (x.phase === 'design' && designRule.fixes(by.get(x.number)) > 1)) && higher(x.model.id) ? TIERS[higher(x.model.id)] : x.model.id;
    return { card: x.number, title: `worker ${repo}#${x.number}`, model, source_url: `https://github.com/${repo}`, permission_mode: 'auto', prompt: roles.workerPrompt(repo, { card: x.number, phase: x.phase, me }), why: x.box === 'session' ? x.why : 'no run takes it now, so a session does' };
  }));

  // What the tool asked the person about an output, and whether it needs a second yes, stand in its comments.
  if (src.api) await github.pool(cards.filter((c) => c.state === 'wait-output' && !c.marks.parked), github.POOL, (c) => github.comments(repo, src.api, c).catch(() => null));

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
  const named = (map, most = MANY) => { const all = [...map].sort((a, b) => a[0] - b[0]).map(([n, l]) => `#${n} (${l.join(', ')})`); return all.slice(0, most).join(', ') + (all.length > most ? ` and ${all.length - most} more` : ''); };
  // A word of the last look holds for a card that still waits. While another look is on its way, only what was said already stays.
  const leftBy = (c) => { const why = !c.marks.parked && st.left.cards[c.number]; return !why || (merging && !st.told.some((t) => t.includes(why))) ? '' : why; };
  const [stay, unproven, still, clicks] = [[], [], [], new Map()];
  for (const c of cards.filter((x) => ['wait-output', 'done'].includes(x.state) && !spoken.some((w) => w.card === x.number))) {
    // The reason of the last look says more than the time that has passed.
    const on = said.judging(settings) && said.stopped(c.comments), left = on ? `${on.who === 'person' ? HAND : STUCK}${on.why}` : leftBy(c);
    // A second agent has it, or the integrator: no word for the person. A click in GitHub is theirs, and is no question about the result.
    if (left.startsWith(READER)) { if ((st.unread[c.number] || 0) >= LOST) results.push({ card: c.number, why: 'two sessions were to read its result and left no word: start one by hand, or tell the person that it waits for them' }); continue; }
    if (left.startsWith(STUCK)) { results.push({ card: c.number, why: `its result waits for you, and not for the person: ${left.slice(STUCK.length)}` }); continue; }
    if (left.startsWith(HAND)) { const x = left.slice(HAND.length); clicks.set(x, [...(clicks.get(x) || []), `#${c.number}`]); continue; }
    const why = left.startsWith(UNTESTED) ? '' : left;
    const t = why && c.state === 'done' ? '' : stands(c, settings, now());
    if (why.startsWith(HELD)) stay.push([c.number, [why.slice(HELD.length + 2)]]); else if (why.startsWith(UNPROVEN)) unproven.push([c.number, [why.slice(UNPROVEN.length + 2)]]); else if (t || why) still.push([c.number, t || `${WORKFLOWS.merge.name} left it: ${why}`]);
  }
  // One sentence for each file, with the pairs that meet in it.
  const meets = [...new Set(meet.map((m) => `${m.repo}\n${m.file}`))].map((k) => {
    const all = meet.filter((m) => `${m.repo}\n${m.file}` === k);
    const pairs = all.slice(0, MANY).map((m) => m.pair.map(src.plan.short).join(' and ')).join(', ') + (all.length > MANY ? ` and ${all.length - MANY} more pairs` : '');
    return `${pairs} both change ${all[0].repo === src.plan.home ? '' : `${all[0].repo}: `}${all[0].file}, and neither waits for the other. A link between the two issues ends this message.`;
  });
  const words = [
    st.left.tools || '',
    ...meets,
unlinked.size ? `${unlinked.size} card(s) name a blocker in their text that GitHub has no link to, so they do not wait for it: ${named(unlinked)}; remedy: ${blockers.LINK}.` : '',
    loose.size ? `${loose.size} card(s) hold a text in blocked_by that names no issue, and it holds up nothing: ${named(loose)}.` : '',
    proposal.api.open ? '' : `The API takes no work now: ${proposal.api.why}.`,
    ...released.map((r) => `#${r.card} starts no more by itself: ${r.why}. It starts again once that is repaired.`),
    unsigned ? 'The answers of a batch are paid for and wait: the API has no sign-in; remedy: node flow.html setup says how to give it one.' : '',
    // A project that said that it has no sign-in needs no word about it.
    !noWork && shut && !(wrote && !wrote.sign_in && /sign-in/.test(shut)) ? `No run starts now, and sessions take the issues: ${shut}.` : '',
    apart([...proposal.broken, ...order({ role: 'person', plan: src.plan, settings }).broken], src.plan),
    proposal.review.why ? `${proposal.review.held} design(s) held back: ${proposal.review.why}.` : '',
    proposal.review.finds.length ? `${proposal.review.finds.length} issue(s) of agents are ready, and no round starts their design before the person asks for it: ${proposal.review.finds.slice(0, 10).map((r) => src.plan.short(r)).join(', ')}${proposal.review.finds.length > 10 ? ' and more' : ''}.` : '',
stay.length ? `${stay.length} output(s) whose work ${settings.runner_base} holds already, so nobody builds them again: ${named(new Map(stay), 30)}. The person's yes closes a card; one that has its yes and still stands here the integrator closes with that proof (close).` : '',
    unproven.length ? `${unproven.length} output(s) not proven, look by hand: ${named(new Map(unproven), 30)}. Is the work in ${settings.runner_base}? Then the yes of the person, and the integrator closes the card with the commit and its files (close). Is it not? Then a send-back has it built again.` : '',
    ...gathered([...designs.stay, ...designs.look.filter((c) => (st.unlooked[c.number] || 0) >= LOST && !designs.gaps.has(c.number)).map((c) => [c.number, 'its design waits for you: two sessions were to look at it and left no word']), ...comments.filter((c) => (st.unreplied[c.number] || 0) >= LOST).map((c) => [c.number, 'your comment has no answer: two sessions were to write one and left no word'])]),
    ...gathered(still),
    ...[...clicks].map(([x, l]) => `Only you can do this in GitHub, and it is no question about a result: ${x}. It holds up ${l.join(', ')}.`),
  ].filter(Boolean);
  // A yes that has no effect yet says so on its card, once.
  const known = (r) => src.plan.card(r);
  await github.pool(cards, github.POOL, async (c) => {
    const text = blocked(c, (r) => ({ text: src.plan.short(r), waits: ['wait-input', 'wait-output'].includes((known(r) || {}).state) }));
    if (text) await deps.say(repo, c.number, marked(text));
  });
  // The last word of an integrator stands where the person reads next: a session that has closed is read by nobody.
  const quiet = !start.length && !look.length && !held && !merging;
  if (last && quiet) {
    const first = order({ role: 'person', plan: src.plan, settings }).order.map((x) => x.card).find((c) => by.has(c.number) && !c.marks.parked);
    if (first && src.api) await github.comments(repo, src.api, first);
    if (first && !String(((first.comments || []).filter(ofTool).pop() || {}).body || '').startsWith(STOPPED)) await deps.say(repo, first.number, marked(`${STOPPED}the integrator found no work for a while and has closed down. You can go on answering, here and on each other issue. The work on it starts when you write "go on" to Claude for ${repo}.`));
  }
  // The red runs on main. The store keeps which workflows were told, not the words: a reason can change from run to run. One that is green again is
  // told anew when it turns red.
  const seen = await redRuns();
  if (seen.note) words.push(seen.note);
  const tell = words.filter((t) => !st.told.includes(t));
  if (seen.red) tell.push(...seen.red.filter((x) => !st.red.includes(x.id)).map(red.told));
  if (st.closed && proposal.api.open) tell.unshift('The API takes work again.');
  // What comes next, so that the integrator judges nothing. A round that would only find the same again is not asked for.
  const far = !!merging && now() - merging.at >= SOON_MIN * MIN;
  const next = [start.length && 'started (each session you started, as <card>=<session id>)', look.length && 'ended (each one that has ended, the same way)', ((merging && !far) || (asking && !noWork)) && 'wait'].filter(Boolean);
  const say = next.concat(noWork && next.length ? 'free' : []).join(', ');
  const handOver = old && !Object.keys(st.sessions).length;
  const tidy = done.length ? 'Archive the sessions of "archive".' : '';
  // It ends each turn with one timer. How it counts hangs on its workers.
  const rest = far ? AWAY : noWork ? `Your next round is with free too, until work may start again. ${st.began.length ? 'A worker of yours is at work: set your timer 1 for such a round' : 'No worker of yours is at work: end your turn, and set no timer'}.` : `Go on with your timer: ${st.began.length ? 'a worker of yours is at work, so it is timer 1' : 'no worker of yours is at work'}.`;
  const then = last && quiet ? 'Close down, as your last step says.' : handOver ? `${tidy ? `${tidy} ` : ''}There is a newer tool than the one of this session: tell the dispatcher so, for it starts a new integrator in your place. Then end your turn, set no timer, and do no more rounds.` : [
    untested.length && 'Run the test of one issue that waits for it, as "did" says.', spoken.length && 'Say with the tool words what became of each entry of "words".', start.length && 'Start the sessions of "start".', look.length && 'Look at the sessions of "look".', tidy,
    !say ? rest
      : next.includes('wait') ? `Then call round with ${say}: it answers within a minute, and says whether ${merging && !far ? WORKFLOWS.merge.name : 'the check of the sign-in'} still runs.`
        : `Then call round with ${say}. ${start.length ? `Did you start none${look.length ? ', and has none ended' : ''}` : 'Has none ended'}? ${rest}`,
  ].filter(Boolean).join(' ');
  // Why each is done: where its card stands, and the worker's own words where it gave the card back.
  const archive = done.map((s) => { const c = by.get(s.card); const gave = c && gaveUp(c); if (s.look) return { session: s.session, card: s.card, why: `its ${DID[s.look]} is over: it holds no card, and has no work to keep, whatever its list says` }; return { ...s, why: `it holds no card any more: #${s.card} is ${c ? c.state || 'in no one state' : 'closed'}${gave ? `, given back: ${gave.why}` : ''}` }; });
  // An answer that came too late was heard by nobody: its words come again.
  const cut = (clock.now ? clock.now() : Date.now()) - t0 > CUT_S * 1000;
  // The comments that this round read are the next one's too.
  if (src.save) src.save();
  store.set({ ...st, told: cut ? st.told : noWork ? [...new Set([...st.told, ...words])] : words, closed: cut ? st.closed : !proposal.api.open, red: cut || !seen.red ? st.red : seen.red.map((x) => x.id), ...(cut ? { began: [...st.began, ...done] } : {}) });
  // An agent tells the person what stands here, so each issue has its id.
  const says = (x) => byId(x, src.cards), why = (all) => all.map((x) => (x.why ? { ...x, why: says(x.why) } : x));
  return {
    repo, did: did.map(says), start: why(start), look: why(look), archive: why(archive), released: why([...released, ...designs.weak, ...results]), words: spoken, tell: tell.map(says),
    ...(leftOut ? { left_out: leftOut } : {}),
    waits: says(leftOut ? leftWords(leftOut) : [second.length ? `${second.length} build(s) wait for a later round, for each changes a file of a build that starts now: ${second.map((n) => `#${n}`).join(', ')}.` : '', late.length ? `${late.length} card(s) wait until the check of the sign-in has said whether the runs have one.` : more && old ? `${more} more card(s) wait for the new integrator.` : more ? `${more} more card(s) wait for a place: at most ${settings.max_workers} (max_workers) sessions and as many runs at once, and one sweep.` : ''].filter(Boolean).join(' ')),
    then,
    idle: !start.length && !(leftOut && Object.values(leftOut).some((l) => l.length || l > 0)) && !look.length && !released.length && !designs.weak.length && !results.length && !held && !ready.length && !spoken.length && !untested.length && !live(runs),
  };
}

module.exports = { round, storeOf, CALL_S };
