// The runner's doors to the modules of cards A2 and A3, in one place. The runner reads cards, pulls, claims, hands
// in and releases claims only through these; a test passes its own doors, or its own `request` to GitHub.
//
// What the runner uses of them:
//   A2 src/node/cards-source.js  cardsFor({ repo, fixture }) -> { cards, plan }
//      src/plan.js               build(cards) -> the plan
//      src/pull.js               pull({ role, plan, settings }) -> { order: [{ card, move, tiers, terms }] }; why(n, ..)
//      src/engine.js             held(card): whether somebody claimed it (SPEC R3.f)
//      src/owner.js              ownerOf(comments): who
//      src/node/project.js       load() -> { values }: the project's settings (R9.c)
//      flow.json `github`        the claim and suspect labels, the trusted authors
//   A3 src/node/act.js           run(number, act, opts, { request, repo }): the acts pull (the claim) and push
//      src/acts.js               cardOf, steps, perform: the release of a claim (lease ends)
//      src/node/github-write.js  client({ repo }) -> { request, repo }
//      src/template/index.js     gaps(body, state, { kind }), due(kind, state), kindOf(body)
const fs = require('fs');
const { sealed } = require('../../answers.js');
const def = require('../../definition.js');
const claimOwner = require('../../owner.js');
const { trusted } = require('../../card.js');
const { WORDS } = require('../../api.js');
const settingsOf = require('./settings.js');
const { listOf } = require('../../template/checks.js');

function load(file) {
  try {
    return require(file);
  } catch (e) {
    // Only the module itself may be missing (node, or the bundle of flow.html); any other fault is a fault.
    const name = file.replace(/^(\.\.?\/)+/, '');
    const missing = String(e && e.message).includes(name) && ((e && e.code === 'MODULE_NOT_FOUND') || /^flow: no module /.test(String(e && e.message)));
    if (!missing) throw e;
    return null;
  }
}

function modules() {
  return {
    source: load('../cards-source.js'),
    plan: load('../../plan.js'),
    pull: load('../../pull.js'),
    engine: load('../../engine.js'),
    project: load('../project.js'),
    act: load('../act.js'),
    acts: load('../../acts.js'),
    write: load('../github-write.js'),
    template: load('../../template/index.js'),
  };
}

function need(mods, name, file) {
  if (!mods[name]) throw new Error(`runner: ${file} is not in this flow.html; expected a whole build; remedy: node build.js, or --fixture with recorded entries for a dry run`);
  return mods[name];
}

const { WORKFLOWS } = require('./workflows.js');
const { pool } = require('../github.js');
const { batchOf } = require('./tries.js');

const TARGET = { design: 'wait-input', build: 'wait-output' };

function make({ mods = modules(), request = null, env = process.env, cache = null } = {}) {
  const clients = new Map();
  function door(repo) {
    if (request) {
      const [owner, name] = String(repo).split('/');
      return { request, repo: { owner, name, full: repo } };
    }
    if (!clients.has(repo)) clients.set(repo, need(mods, 'write', 'src/node/github-write.js').client({ repo, env, cache }));
    return clients.get(repo);
  }
  const act = () => need(mods, 'act', 'src/node/act.js');
  const plans = new WeakMap();

  const comment = (repo, n, text) => door(repo).request('POST', `issues/${n}/comments`, { body: sealed(text) });

  // Settings that cannot be read end the run before it claims a card: the defaults are not what the project asks for.
  const projectValues = () => (mods.project ? mods.project.load().values : {});

  // What the project asks of a hand-in beside the template.
  const asked = () => { const s = settingsOf.load(env, projectValues()); return { tests: s.red_tests === 'on', contracts: listOf(s.contracts) }; };

  function chaptersOf(card, phase) {
    const t = mods.template;
    if (!t) return [];
    try { return t.due(t.kindOf(card.body) || undefined, TARGET[phase]); } catch (e) { return []; }
  }

  // The read that the look at the claims has just made, where no claim ended: the start after it uses it, once.
  let fresh = null;

  const self = {
    settings: projectValues,
    trusted: () => def.github.trusted,
    bots: () => def.github.bots,

    // The open cards; `fixture` names a recording of GitHub's answers instead.
    async readCards(repo, o) { return (await self.read(repo, o)).cards; },
    // The same with the plan over them and the door they came through (cards-source.js).
    async read(repo, { fixture } = {}) {
      const got = fresh && fresh.repo === repo ? fresh.got : await need(mods, 'source', 'src/node/cards-source.js').cardsFor({ repo, fixture, now: true });
      fresh = null;
      if (got.plan) plans.set(got.cards, got.plan);
      return got;
    },

    // Every card the runner may take, in pull's order. A card named by hand is taken even when a session's box
    // would hold it (SE's rule): it is looked for in the agent's queue too. `only`: the cards the caller asks about; why
    // each one that is no entry is held back is in `held`, and for the card named by hand in `why`. `byItself`: the
    // tool named the card, so only the runner's own queue counts. `lift` leaves the high mark of the person's queue out.
    async pull(cards, { settings = projectValues(), card: wanted, only = wanted ? [wanted] : null, lift = false, byItself = false } = {}) {
      const p = need(mods, 'pull', 'src/pull.js');
      const plan = plans.get(cards) || need(mods, 'plan', 'src/plan.js').build(cards);
      const entry = (x) => ({ card: x.card, phase: x.move.to, move: x.move, chapters: chaptersOf(x.card, x.move.to), tiers: x.tiers, terms: x.terms, score: x.score });
      const ask = (role) => p.pull({ role, plan, settings, only, lift });
      let r = ask('runner');
      if (wanted && !byItself && !r.order.length) r = ask('agent');
      const held = new Map(r.held.map((h) => [h.card.number, h.held.why]));
      for (const n of only || []) if (!plan.card(n)) held.set(n, 'it is no open card of this repository; remedy: check the number');
      return { entries: r.order.map(entry), why: held.get(wanted) || '', held };
    },

    // The claim (SPEC R3.f): A3's act pull (a comment that names the owner, the state and the claim label; a build
    // gets its branch).
    claim: (repo, n, { by = 'the runner', base = 'main', owner = act().ownerHere(env) } = {}) => act().run(n, 'pull', { role: 'runner', by, base, owner }, door(repo)),

    // One comment of the tool that moves nothing.
    say: (repo, n, text) => comment(repo, n, text),

    // The tool's own yes to a design, by the rule (src/design-rule.js).
    pass: (repo, n, { text, bodySha }) => act().run(n, 'pass', { role: 'tool', text, bodySha }, door(repo)),

    stand: (repo, n, { text, stands }) => act().run(n, 'yes stands', { role: 'tool', text, stands }, door(repo)),
    fix: (repo, n, { text, bodySha }) => act().run(n, 'look fails', { role: 'tool', text, bodySha }, door(repo)),

    // A result that the integrator was asked about goes back to a worker once more (src/merge.js STUCK).
    redo: (repo, n, { text }) => act().run(n, 'merge fails', { role: 'tool', text }, door(repo)),

    // The hand-in: A3's act push (checks the chapters, refuses with every gap; a build opens its pull request; the
    // claim goes), then the runner's report.
    // `owner` and `bodySha`: the claim and the text the work was done on (src/acts.js).
    // `red`: the rows of the run of the design's tests (src/node/red.js); without it, nobody could run them.
    async push(repo, n, body, { base = 'main', note, owner: claim, bodySha, red } = {}) {
      const out = await act().run(n, 'push', { role: 'runner', body, base, claim, bodySha, red, ...asked() }, door(repo));
      const text = note && `${note}${out && out.pull ? `\n\nPull request: ${out.pull}` : ''}`;
      // The card is handed in by now: a note that GitHub does not take goes into the run's summary, and undoes nothing.
      if (text) {
        await comment(repo, n, text).catch((e) => {
          console.error(`#${n} is handed in; its note is not on the card (${e.message})`);
          if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `The note of #${n}, which GitHub did not take:\n\n${text}\n\n`);
        });
      }
      return out;
    },

    // The claim ends (flow.json's "lease ends"): the card goes back where it was claimed from, with the runner's own
    // reason; with the mark with-person where a session or the person takes it next, and any labels the runner adds
    // (a tier). The newest answer in its comments says where it came from.
    // `owner`: the owner the caller looked at. Where the claim is somebody else's by now, or the card is closed, nothing is
    // written (to: null).
    async release(repo, n, { withPerson = false, addLabels = [], note, owner } = {}) {
      const acts = need(mods, 'acts', 'src/acts.js');
      const { request: rq, repo: r } = door(repo);
      const card = acts.cardOf(await rq('GET', `issues/${n}`));
      if (!card.open) return { from: card.state, to: null };
      const comments = await act().comments(rq, n);
      if (owner !== undefined && !(need(mods, 'engine', 'src/engine.js').held(card) && claimOwner.ownerOf(comments) === owner)) return { from: card.state, to: null };
      const plan = acts.steps(card, 'lease ends', {
        comments, note, add: [withPerson ? acts.labelOf('with-person') : null, ...addLabels],
      });
      await acts.perform(plan.steps, rq, { repo: r });
      return { from: plan.from, to: plan.to };
    },

    // Ends the move of a card in two states, where the person's own answer proves it: { from, to, answer }, or null (SPEC R5.l).
    // Read anew: the page may have ended it itself by now.
    async endCutMove(repo, n) {
      const [acts, { request: rq }] = [need(mods, 'acts', 'src/acts.js', 'A3'), door(repo)];
      const [card, comments] = [acts.cardOf(await rq('GET', `issues/${n}`)), await act().comments(rq, n)];
      const { provenMove } = need(mods, 'engine', 'src/engine.js', 'A2');
      const events = [];
      for (let page = 1; events.length === (page - 1) * 100; page += 1) events.push(...((await rq('GET', `issues/${n}/events?per_page=100&page=${page}`)) || []));
      if (!provenMove({ ...card, comments }, events)) return null;
      const plan = acts.steps(card, 'end cut move', { comments, events });
      await acts.perform(plan.steps, rq);
      return plan;
    },

    // A card's claim now: { held, owner } (src/owner.js).
    async claimOf(repo, n) {
      const { request: rq } = door(repo);
      const card = need(mods, 'acts', 'src/acts.js').cardOf(await rq('GET', `issues/${n}`));
      return { held: card.open && need(mods, 'engine', 'src/engine.js').held(card), owner: claimOwner.ownerOf(await act().comments(rq, n)) };
    },

    // Whether the owner of a claim has ended: { ended: true | false | null, why, sweep }. A run: GitHub knows. A batch
    // outlives the run that sent it: the claims stay until a sweep that a round starts has fetched the answers. Null:
    // the tool cannot know (a session, a person, a GitHub that gives no answer).
    async ended(repo, owner, { card, rq = door(repo).request, me = act().ownerHere(env) } = {}) {
      const run = claimOwner.runOf(owner);
      if (!run) return { ended: null, why: owner ? 'the tool cannot ask a session' : 'its claim names no owner' };
      let r;
      try { r = await rq('GET', `actions/runs/${run.id}`); } catch (e) {
        return e.status === 404 ? { ended: true, why: `run ${run.id} is gone` } : { ended: null, why: e.message };
      }
      if (run.attempt && r.run_attempt > run.attempt) return { ended: true, why: `attempt ${run.attempt} of run ${run.id} has ended` };
      if (r.status !== 'completed') return { ended: false, why: `run ${run.id} is ${r.status}` };
      const sweep = String(r.path || '').includes(WORKFLOWS.sweep.file);
      if (sweep) {
        const all = ((await rq('GET', `actions/workflows/${WORKFLOWS.sweep.file}/runs?per_page=100`)) || {}).workflow_runs || [];
        const mine = (claimOwner.runOf(me) || {}).id;
        const { live, resume } = batchOf(all.some((x) => String(x.id) === run.id) ? all : [...all, { ...r, id: run.id }], run.id, card);
        if (live && String(live) !== mine) return { ended: false, why: `the sweep ${live} goes on with its batch`, sweep };
        if (resume) return { ended: false, why: `its batch is out, and a round goes on with run ${resume[0]}`, sweep };
      }
      return { ended: true, why: `run ${run.id} has ended (${r.conclusion})`, sweep };
    },

    // The look at the claims (SPEC R3.f): every claim whose owner has ended ends. One pass is enough, and any start of
    // the runner makes it. A claim the tool cannot judge stays, and its line says how it ends. `keep`: the cards a
    // resumed sweep goes on with. The second run of its own that ends on a card with no hand-in between gives the card
    // the mark with-person: the card may be what ends the job. A sweep says nothing about one card. A card GitHub
    // refuses to release has its own line, and the look goes on with the next one.
    async watchdog(repo, { dryRun = false, keep = [] } = {}) {
      const engine = need(mods, 'engine', 'src/engine.js');
      const { request: rq } = door(repo);
      const got = await self.read(repo);
      let ended = false;
      const cards = got.cards.filter((c) => engine.held(c) && !keep.includes(c.number) && (!c.repo || c.repo === repo.toLowerCase()));
      const notes = await pool(cards, 8, (c) => act().comments(rq, c.number));
      // Each run is asked for once, however many cards it holds.
      const asked = new Map();
      const once = (m, p) => { if (!asked.has(p)) asked.set(p, rq(m, p)); return asked.get(p); };
      const lines = [];
      for (const [i, c] of cards.entries()) {
        const owner = claimOwner.ownerOf(notes[i]);
        const { ended: over, why, sweep } = await self.ended(repo, owner, { card: c.number, rq: once }).catch((e) => ({ ended: null, why: e.message }));
        const name = owner || 'none';
        if (over === false) { lines.push(`#${c.number}: held by ${name}; ${why}`); continue; }
        if (over === null) { lines.push(`#${c.number}: held by ${name}; ${why}. When it has ended: node flow.html release ${c.number} --owner ${name}`); continue; }
        const said = notes[i].filter(trusted).map((x) => String(x.body || ''));
        const again = !sweep && said.slice(said.findLastIndex((x) => x.startsWith('Handed in')) + 1).some((x) => x.startsWith(DEAD));
        let done = 'a real run releases it';
        if (!dryRun) {
          ended = true;
          done = await self.release(repo, c.number, { owner, withPerson: again, note: `${DEAD} (${why}). Its branch may hold partial work. ${again ? 'It is the second time; the card gets the mark with-person, and a session or the person takes it.' : 'The card is back in its queue, and a later run takes it.'}` })
            .then((r) => (r.to === null ? 'somebody else claimed it since' : 'released'), (e) => `not released: ${e.message}`);
        }
        lines.push(`#${c.number}: ${why}; ${done}${again ? ', the second time: with-person' : ''}`);
      }
      if (!ended) fresh = { repo, got };
      return lines;
    },

    // What A3's push would refuse in the answer of a batch. opts: { comments, earlier }, see src/template/kept.js.
    check: async (card, body, phase, opts) => need(mods, 'acts', 'src/acts.js').handInGaps(card, body, TARGET[phase], { ...opts, ...asked() }),
  };
  return self;
}

const DEAD = `${WORDS.released}: its run ended without a hand-in`;
const real = (o) => make(o);

module.exports = { real, make, modules, DEAD };
