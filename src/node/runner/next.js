// The runner starts on its own (SPEC R7.g). The workflow flow-next looks for work and starts it: it ends the claims
// whose owner has ended, asks `propose` what the API box may take now, and starts that. What asks for a look:
//   - the end of each run of the runner and of the sweep, also of a run that died: the job `next` of their workflows;
//   - an event of an issue that makes a card ready: `makesWork`, asked by the gate's workflow;
//   - the integrator's round, and a person by hand. No schedule: nothing looks for work by itself but the dispatcher.
// It starts a run only where runs_per_hour is above 0; it ends dead claims and starts the merges all the same.
// The looks run one at a time, and GitHub keeps one waiting: many events ask for one look.
//
// The bounds, all read from GitHub's own list of runs and from the cards, so no state is kept anywhere:
//   - at most runs_per_hour runs of the runner and the sweep in any 60 minutes, whoever started them;
//   - at most max_workers runs of the runner at once, and one sweep;
//   - one run per ready card: a card whose run is on its way gets no second one;
//   - at most day_budget_usd in any 24 hours, by the costs the runs report on the cards (money.js);
//   - no loop: a card whose run of the last hour brought nothing, one that two runs gave back, and one whose run a
//     person cancelled, is not started again by itself until it is handed in or a person writes on it (a comment or a
//     label). The integrator may still start it. A run that died before its claim leaves no comment: GitHub's list of
//     the last 100 runs of each workflow names it.
// Where work waits only for time (the hour or the day is full, or the API is closed until it is asked again), the look waits,
// an hour at most, and then asks for the next one: nothing else would ask again.
// The look also starts the merge (merge.js) where a blessed output waits for it.
const pull = require('../../pull.js');
const engine = require('../../engine.js');
const def = require('../../definition.js');
const { WORDS, closes } = require('../../api.js');
const { trusted, labelsOf } = require('../../card.js');
const { isClaim, ownerOf, runOf } = require('../../owner.js');
const github = require('../github.js');
const { settled } = require('./propose.js');
const { lookAtClaims } = require('./run.js');
const { WORKFLOWS } = require('./workflows.js');
const { cardsOf } = require('./watch.js');
const merge = require('./merge.js');
const money = require('./money.js');

const HOUR = 3600000;
// How many runs may give a card back before the tool leaves it to the integrator, a session or the person.
const GIVEN_BACK = 2;
// The ask of a start that nobody asked for: the run's name carries it.
const ASK = 'by-itself';
// How the name of a run that writes nothing ends (workflows.js).
const DRY = / dry run$/;

const state = (id) => def.states.find((s) => s.id === id);
const at = (x) => Date.parse(x.created_at || '') || 0;

// The comments of a card since it last moved on: since its last hand-in, or the last word or label of a person.
function since(card) {
  const list = (card.comments || []).filter(trusted);
  const i = list.findLastIndex((c) => String(c.body || '').startsWith('Handed in') || !def.github.bots.includes((c.user || {}).login));
  const moved = Math.max(i < 0 ? 0 : at(list[i]), Date.parse(card.labelledAt || '') || 0);
  return { moved, after: list.slice(i + 1).filter((c) => at(c) >= moved) };
}

// The run a comment reports on: a run's own report ends with its address, after any words of the agent, and the look at the
// claims names the run that ended (deps.js). A comment that names none stands for itself.
const reportsOn = (body) => ([...body.matchAll(/\bRun: \S*\/runs\/(\d+)/g)].pop() || /\brun (\d+) (?:has ended|is gone)/.exec(body) || [])[1] || body;

const worksOn = (card, runs) => runs.filter((r) => cardsOf(r).includes(card.number));
const going = (card, runs) => (worksOn(card, runs).some((r) => r.status !== 'completed') ? 'its run is on its way' : '');

// Why the tool does not start this card by itself, or ''. `runs`: the runs GitHub lists.
function heldBack(card, runs, now) {
  const { moved, after } = since(card);
  const tried = worksOn(card, runs).filter((r) => r.status === 'completed' && at(r) > moved && !DRY.test(r.display_title || r.name));
  if (tried.some((r) => r.conclusion === 'cancelled')) return 'its run was cancelled';
  if (tried.some((r) => at(r) > now - HOUR)) return 'its run of the last hour brought nothing';
  // Each try counts once: a run that wrote nothing by its place in the list, any other by the comment that ends its
  // claim. The sweeps that went on with one batch share one claim. A try that the API took no work of, or that raised
  // the card's model, gave nothing back.
  const back = new Set(tried.map((r) => String(r.id)));
  let claim = null;
  for (const c of after) {
    const body = c.body || '';
    if (isClaim(c)) { claim = c; continue; }
    const ends = closes(body) || body.startsWith(WORDS.escalated);
    if (!ends && !body.startsWith(WORDS.released)) continue;
    // The claim names the run in the tool's own words.
    const run = (claim && runOf(ownerOf([claim])) || {}).id || reportsOn(body);
    if (claim) {
      for (const r of tried) if (at(r) >= at(claim) && at(r) <= at(c)) back.delete(String(r.id));
    }
    if (ends) back.delete(run); else back.add(run);
    claim = null;
  }
  return back.size >= GIVEN_BACK ? `${back.size} runs gave it back` : '';
}

// What the runs of the last hour leave room for: { hour: runs that may still start now, slots: of the runner at once,
// sweeping, runs: all that GitHub lists, opens: when the hour has room again }.
async function room(gh, settings, now) {
  const [runs, sweeps] = await Promise.all([WORKFLOWS.runner, WORKFLOWS.sweep].map((w) => gh.runs(w.file, 100)));
  const recent = (list) => list.filter((r) => at(r) > now - HOUR);
  const hour = [...recent(runs), ...recent(sweeps)].map(at).sort((a, b) => a - b);
  const live = (list) => list.filter((r) => r.status !== 'completed');
  const over = hour.length - settings.runs_per_hour;
  return {
    hour: Math.max(0, -over),
    slots: Math.max(0, settings.max_workers - live(runs).length),
    sweeping: live(sweeps).length > 0,
    runs: [...runs, ...sweeps],
    opens: over >= 0 && settings.runs_per_hour > 0 ? hour[over] + HOUR : null,
  };
}

// What to start now, in the order of `propose`: [{ workflow, inputs, what, runner }], and why a card is left out.
function pick(proposal, free) {
  const starts = [];
  const left = [];
  const batch = [];
  for (const x of proposal.cards) {
    if (x.box === 'session' && !x.left) continue;
    const why = x.left || going(x, free.runs);
    if (why) { left.push(`#${x.number}: not started by itself, ${why}`); continue; }
    if (x.door === 'batch') {
      if (free.sweeping) { left.push(`#${x.number}: waits for the next sweep, one runs at a time`); continue; }
      if (!batch.length) starts.push({ workflow: WORKFLOWS.sweep.file, batch });
      batch.push(x.number);
    } else starts.push({ workflow: WORKFLOWS.runner.file, runner: true, inputs: { card: String(x.number), ask: ASK }, what: `#${x.number}${x.door === 'probe' ? ', as the probe of the API' : ''}` });
  }
  for (const s of starts) if (s.batch) Object.assign(s, { inputs: { cards: batch.join(' ') }, what: `one sweep of ${batch.map((n) => `#${n}`).join(', ')}` });
  return { starts, left };
}

// One look. ctx: { repo, ref, gh, deps, settings, signedIn, dryRun, say, read, now, sleep }. Answers the starts it made.
async function next(ctx) {
  const { gh, settings, say } = ctx;
  const now = ctx.now || (() => Date.now());
  const sleep = ctx.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const made = [];
  for (let waited = false; ; waited = true) {
    const free = await room(gh, settings, now());
    if (!waited) await startMerge(ctx, now());
    if (!free.slots) { say(`${settings.max_workers} runs of the runner are on their way (max_workers): the end of one looks again.`); return made; }
    await lookAtClaims(ctx.deps, ctx.repo, { dryRun: ctx.dryRun }, say);
    if (!ctx.signedIn) { say('No sign-in for the Claude API, so nothing starts by itself (node flow.html setup).'); return made; }
    if (!settings.runs_per_hour) { say('runs_per_hour is 0: nothing starts by itself.'); return made; }
    const { proposal } = await settled(await ctx.read(), settings, { now: now(), left: (c) => heldBack(c, free.runs, now()) });
    const { starts, left } = pick(proposal, free);
    left.forEach((l) => say(l));
    // The API is closed, and cards wait only for the time it is asked again.
    const shut = !proposal.api.open && !starts.length && proposal.cards.some((x) => x.closed);
    if (!starts.length && !shut) { say('Nothing to start: no card waits that the runner may start by itself.'); return made; }
    const day = shut ? { left: Infinity } : await money.day(gh.api, ctx.repo, settings.day_budget_usd, now());
    const wait = async (until, why) => {
      say(`${why} The look waits until ${new Date(Math.min(until, now() + HOUR)).toISOString().slice(11, 16)} UTC, and looks again.`);
      await sleep(Math.max(0, Math.min(until, now() + HOUR) - now()) + 1000);
      await gh.dispatch(WORKFLOWS.next.file, ctx.ref);
    };
    if (shut || day.left <= 0) {
      const why = shut ? `${proposal.cards.filter((x) => x.closed).length} card(s) wait: the API takes no work (${proposal.api.why}).` : money.words(day, settings.day_budget_usd);
      if (!shut && !ctx.dryRun) await money.tell(gh.api, ctx.repo, starts, day, why);
      if (ctx.dryRun || made.length) say(why);
      else await wait(shut ? (Date.parse(proposal.api.since || '') || now()) + settings.api_retry_min * 60000 : day.opens, why);
      return made;
    }
    let slots = free.slots;
    const refused = [];
    for (const s of starts) {
      if (free.hour <= 0) break;
      if (s.runner && slots <= 0) continue;
      // One start that GitHub refuses (a workflow that is off or missing) holds back no other one.
      try { if (!ctx.dryRun) await gh.dispatch(s.workflow, ctx.ref, s.inputs); } catch (e) { if (e.passing) throw e; refused.push(`${s.what} did not start: ${e.message}`); continue; }
      free.hour -= 1;
      if (s.runner) slots -= 1;
      made.push(s);
      say(`${ctx.dryRun ? 'A real look would start' : 'Started'} ${s.what}.`);
    }
    if (refused.length) throw new Error(`${refused.join('; ')}; remedy: node flow.html setup says what the project lacks; the next look tries it again`);
    if (made.length || waited || ctx.dryRun || !free.opens) {
      if (starts.length > made.length) say(`${starts.length - made.length} more wait: the end of a run looks again.`);
      return made;
    }
    say(`${starts.length} start(s) wait: the last 60 minutes had ${settings.runs_per_hour} runs (runs_per_hour). Room again at ${new Date(free.opens).toISOString().slice(11, 16)} UTC.`);
    await sleep(Math.max(0, free.opens - now()) + 1000);
  }
}

// Starts the merge where an output may be merged: not while one is on its way, and not again within the hour where no such
// card has changed since the last one.
async function startMerge({ gh, repo, ref, settings, say, dryRun }, now) {
  if (settings.merge !== 'on') return;
  const cards = await merge.candidates(gh, repo);
  if (!cards.length) return;
  const all = cards.map((i) => `#${i.number}`).join(', ');
  try {
    const runs = await gh.runs(WORKFLOWS.merge.file, 5);
    // GitHub ends a job after six hours: one that has waited longer is lost, and holds up nothing.
    if (runs.some((r) => r.status !== 'completed' && at(r) > now - 7 * HOUR)) { say(`${WORKFLOWS.merge.name} is on its way for ${all}.`); return; }
    const last = Math.max(0, ...runs.map(at));
    if (!cards.some((i) => Date.parse(i.updated_at) > last) && (last > now - HOUR || !cards.some(merge.isDone))) { say(`${WORKFLOWS.merge.name} has looked at ${all}, and nothing has changed since.`); return; }
    if (!dryRun) await gh.dispatch(WORKFLOWS.merge.file, ref);
    say(`${dryRun ? 'A real look would start' : 'Started'} ${WORKFLOWS.merge.name} for ${all}.`);
  } catch (e) {
    if (![403, 404].includes(e.status)) throw e;
    say(`${all} wait for a merge, and ${WORKFLOWS.merge.name} cannot start (${e.message}); expected ${WORKFLOWS.merge.file} in the project; remedy: node flow.html setup --write`);
  }
}

// Whether an event of an issue makes work for the runner: a sentence that says how, or ''. A card becomes ready by a
// label (a bless, a send back, a card set free, a claim of a session that ends) or because its last open blocker closes.
// Two events make work beside their card: a card that leaves the person's queue frees a place for a new design
// (review_ceiling), and urgent lets a design and what it waits on pass that mark. It reads that card and what it waits on, not the plan: most events make no work, and the runs of a repository share a small quota.
const LABELS = {
  labeled: () => [def.github.card, ...engine.transitions.filter((t) => t.act === 'pull').flatMap((t) => state(t.from).labels)],
  unlabeled: () => [def.marks.parked.label, def.marks['with-person'].label, ...state('backlog').labels, ...engine.claimedLabels],
};
const WAITS = def.states.filter((s) => s.person).flatMap((s) => s.labels);
// The labels of an answer after which the card itself is no work.
const PUT_AWAY = ['done', 'backlog'].flatMap((id) => state(id).labels);
async function makesWork(event, { repo, api, settings }) {
  const n = event.issue.number;
  const has = (list) => labelsOf(event.issue).some((l) => list.includes(l));
  const label = (event.label || {}).name;
  const left = `#${n} left the person's queue`;
  if (event.action === 'closed') {
    const waits = ((await api('GET', `repos/${repo}/issues/${n}/dependencies/blocking?per_page=100`)) || []).filter((i) => i.state === 'open');
    return waits.length ? `#${n} is closed, and ${waits.map((i) => `#${i.number}`).join(', ')} waited on it` : has(WAITS) ? left : '';
  }
  if (event.action === 'unlabeled' && WAITS.includes(label) && has(PUT_AWAY)) return left;
  if (event.action === 'labeled' && label === def.marks.urgent.label) return `#${n} is urgent now`;
  if (event.action !== 'reopened' && !(LABELS[event.action] && LABELS[event.action]().includes(label))) return '';
  let src;
  try { src = await github.readCard(repo, api, n, { role: 'runner' }); } catch (e) {
    if (/is no card or milestone/.test(e.message)) return '';
    throw e;
  }
  return pull.held(src.card, { role: 'runner', queue: 'work', plan: src.plan, settings }) ? '' : `#${n} is ready`;
}

// Asks for a look, for an event that makes work. Answers what it did, for the log. A project whose workflow files are
// older has no flow-next, or a gate that may not start it: the events go on without it.
async function ask(event, { repo, api, settings, gh, ref }) {
  const blessed = settings.merge === 'on' && event.action === 'labeled' && state('done').labels.includes((event.label || {}).name);
  const work = blessed ? `#${event.issue.number} has its yes` : await makesWork(event, { repo, api, settings });
  if (!work) return 'The event makes no work for the runner.';
  const w = blessed ? WORKFLOWS.merge : WORKFLOWS.next;
  try { await gh.dispatch(w.file, ref); } catch (e) {
    if (![403, 404].includes(e.status)) throw e;
    return `${work}, and ${w.name} cannot start (${e.message}); expected ${w.file} in the project; remedy: node flow.html setup --write`;
  }
  return `${work}: ${w.name} looks for what to ${blessed ? 'merge' : 'start'}.`;
}

module.exports = { going, next, pick, room, heldBack, makesWork, ask, ASK, GIVEN_BACK };
