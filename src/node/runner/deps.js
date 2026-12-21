// The runner's doors to the modules of cards A2 and A3, in one place. The runner reads cards, pulls, claims, hands
// in and keeps leases only through these; a test passes its own doors, or its own `request` to GitHub.
//
// What the runner uses of them:
//   A2 src/node/cards-source.js  cardsFor({ repo, fixture }) -> { cards, plan }
//      src/plan.js               build(cards) -> the plan
//      src/pull.js               pull({ role, plan, settings }) -> { order: [{ card, move, tiers, terms }] }; why(n, ..)
//      src/engine.js             watch(card) -> 'release' | 'mark' | 'clear' | null: the lease (SPEC R3.f)
//      src/node/project.js       load() -> { values }: the project's settings (R9.c)
//      src/roles.js              how(role, values), text(how): the role's steps
//      flow.json `github`        the claim and suspect labels, the trusted authors
//   A3 src/node/act.js           run(number, act, opts, { request, repo }): the acts pull (the claim) and push
//      src/acts.js               cardOf, transition, labelOf, perform: the release of a claim (lease ends)
//      src/node/github-write.js  client({ repo }) -> { request, repo }
//      src/template/index.js     gaps(body, state, { kind }), due(kind, state), kindOf(body)
const def = require('../../definition.js');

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
    roles: load('../../roles.js'),
    act: load('../act.js'),
    acts: load('../../acts.js'),
    write: load('../github-write.js'),
    template: load('../../template/index.js'),
    worker: load('../../template/worker.js'),
  };
}

function need(mods, name, file, card) {
  if (!mods[name]) throw new Error(`runner: ${file} (card ${card}) is not in this flow.html; expected the module of card ${card}; remedy: use a flow.html with card ${card} in it, or --fixture with recorded entries for a dry run`);
  return mods[name];
}

// The labels of flow.json's `github` section (card A2).
function github() {
  if (!def.github || !def.github.claim || !def.github.suspect) {
    throw new Error('runner: flow.json has no github section with the claim and suspect labels; expected the labels of card A2; remedy: use a flow.html with card A2 in it');
  }
  return def.github;
}

const TARGET = { design: 'wait-input', build: 'wait-output' };
// The label of a mark: flow.json's own (card A2), else A3's mapping.
const markLabel = (acts, id) => ((def.marks[id] || {}).label) || acts.labelOf(id);
const enc = encodeURIComponent;

function make({ mods = modules(), request = null, env = process.env } = {}) {
  const clients = new Map();
  function door(repo) {
    if (request) {
      const [owner, name] = String(repo).split('/');
      return { request, repo: { owner, name, full: repo } };
    }
    if (!clients.has(repo)) clients.set(repo, need(mods, 'write', 'src/node/github-write.js', 'A3').client({ repo, env }));
    return clients.get(repo);
  }
  const plans = new WeakMap();
  const labelsOf = (issue) => (issue.labels || []).map((l) => (typeof l === 'string' ? l : l.name));

  async function relabel(repo, n, add, remove) {
    const { request: rq } = door(repo);
    const a = add.filter(Boolean);
    if (a.length) await rq('POST', `issues/${n}/labels`, { labels: a });
    for (const r of remove.filter(Boolean)) {
      try { await rq('DELETE', `issues/${n}/labels/${enc(r)}`); } catch (e) { if (e.status !== 404) throw e; }
    }
  }
  const comment = (repo, n, text) => door(repo).request('POST', `issues/${n}/comments`, { body: text });

  function projectValues() {
    try { return mods.project ? mods.project.load().values || {} : {}; } catch (e) { return {}; }
  }

  function chaptersOf(card, phase) {
    const t = mods.template;
    if (!t) return [];
    try { return t.due(t.kindOf(card.body) || undefined, TARGET[phase]); } catch (e) { return []; }
  }

  const self = {
    settings: projectValues,
    trusted: () => (def.github && def.github.trusted) || ['OWNER', 'MEMBER', 'COLLABORATOR'],
    bots: () => (def.github && def.github.bots) || ['github-actions[bot]'],

    // The open cards; `fixture` names a recording of GitHub's answers (card A2's format) instead.
    async readCards(repo, { fixture } = {}) {
      const got = await need(mods, 'source', 'src/node/cards-source.js', 'A2').cardsFor({ repo, fixture });
      if (got.plan) plans.set(got.cards, got.plan);
      return got.cards;
    },

    // Every card the runner may take, in pull's order. A card named by hand is taken even when a session's box
    // would hold it (SE's rule): it is looked for in the agent's queue too.
    async pull(cards, { card: wanted } = {}) {
      const p = need(mods, 'pull', 'src/pull.js', 'A2');
      const plan = plans.get(cards) || need(mods, 'plan', 'src/plan.js', 'A2').build(cards);
      const settings = projectValues();
      const entry = (x) => ({ card: x.card, phase: x.move.to, move: x.move, chapters: chaptersOf(x.card, x.move.to), tiers: x.tiers, terms: x.terms, score: x.score });
      const r = p.pull({ role: 'runner', plan, settings });
      let entries = r.order.map(entry);
      const held = {};
      for (const h of r.held || []) held[h.held.id] = (held[h.held.id] || 0) + 1;
      let why = Object.entries(held).map(([k, n]) => `${n} held by ${k}`).join(', ');
      if (wanted) {
        entries = entries.filter((e) => e.card.number === wanted);
        if (!entries.length) {
          const asAgent = p.pull({ role: 'agent', plan, settings }).order.filter((x) => x.card.number === wanted);
          entries = asAgent.map(entry);
          if (!entries.length) why = p.why(wanted, { role: 'runner', plan, settings }).why;
        }
      }
      return { entries, why };
    },

    how(role) {
      if (mods.roles) {
        try { return mods.roles.text(mods.roles.how(role, projectValues())); } catch (e) { /* the worker's text below */ }
      }
      return typeof mods.worker === 'string' ? mods.worker : '';
    },

    // The claim (SPEC R3.f): A3's act pull (the state, a comment; a build gets its branch), then the claim label.
    async claim(repo, n, { by = 'the runner', base = 'main' } = {}) {
      const out = await need(mods, 'act', 'src/node/act.js', 'A3').run(n, 'pull', { role: 'runner', by, base }, door(repo));
      await relabel(repo, n, [github().claim], []);
      return out;
    },

    // The hand-in: A3's act push (checks the chapters, refuses with every gap; a build opens its pull request),
    // then the claim goes and the runner's report follows.
    async push(repo, n, body, { base = 'main', note } = {}) {
      const out = await need(mods, 'act', 'src/node/act.js', 'A3').run(n, 'push', { role: 'runner', body, base }, door(repo));
      await relabel(repo, n, [], [github().claim, github().suspect]);
      if (note) await comment(repo, n, `${note}${out && out.pull ? `\n\nPull request: ${out.pull}` : ''}`);
      return out;
    },

    // The card back to its queue (flow.json's "lease ends"), with the runner's own reason; with the mark
    // with-person where a session or the person takes it next, and any labels the runner adds (a tier).
    async release(repo, n, { withPerson = false, addLabels = [], note } = {}) {
      const acts = need(mods, 'acts', 'src/acts.js', 'A3');
      const { request: rq } = door(repo);
      const card = acts.cardOf(await rq('GET', `issues/${n}`));
      let to = null;
      try { to = acts.transition(card.state, 'lease ends', 'tool').to; } catch (e) { to = null; }
      const add = [to ? acts.labelOf(to) : null, withPerson ? markLabel(acts, 'with-person') : null, ...addLabels];
      const remove = [to ? acts.labelOf(card.state) : null, github().claim, github().suspect];
      await relabel(repo, n, add, remove.filter((r) => !add.includes(r)));
      if (note) await comment(repo, n, note);
      return { from: card.state, to: to || card.state };
    },

    // The heartbeat's renewal: false once the claim is gone (the hand-in is done); else the mark suspect goes.
    async renew(repo, n) {
      const labels = labelsOf(await door(repo).request('GET', `issues/${n}`));
      if (!labels.includes(github().claim)) return false;
      if (labels.includes(github().suspect)) await relabel(repo, n, [], [github().suspect]);
      return true;
    },

    // The watchdog (SPEC R3.f), as A2's engine decides per card: a card still suspect from the last pass goes back
    // to its queue (the second time, with the mark with-person: the card may be what kills the job); a held card
    // is marked suspect for its job to clear; a mark with no claim goes.
    async watchdog(repo, { dryRun = false } = {}) {
      const engine = need(mods, 'engine', 'src/engine.js', 'A2');
      const lines = [];
      for (const c of await self.readCards(repo)) {
        const w = engine.watch(c);
        if (!w) continue;
        if (w === 'release') {
          const before = await door(repo).request('GET', `issues/${c.number}/comments?per_page=100`);
          const again = (before || []).some((x) => String(x.body || '').includes(DEAD));
          lines.push(`#${c.number}: still suspect since the last pass; ${dryRun ? 'a real run releases it' : 'released'}${again ? ', the second time: with-person' : ''}`);
          if (!dryRun) {
            await self.release(repo, c.number, { withPerson: again, note: `Released by the runner: ${DEAD}. Its branch may hold partial work. ${again ? 'It is the second time; the card gets the mark with-person, and a session or the person takes it.' : 'The card is back in its queue, and a later run takes it.'}` });
          }
        } else if (w === 'mark') {
          lines.push(`#${c.number}: held; marked ${github().suspect} for its job to clear`);
          if (!dryRun) await relabel(repo, c.number, [github().suspect], []);
        } else {
          lines.push(`#${c.number}: no claim; the mark ${github().suspect} goes`);
          if (!dryRun) await relabel(repo, c.number, [], [github().suspect]);
        }
      }
      return lines;
    },

    // What A3's push would refuse in the answer of a batch: the gaps of the target state's chapters.
    async check(card, body, phase) {
      const t = mods.template;
      if (!t) return [];
      return t.gaps(body, TARGET[phase], { kind: t.kindOf(card.body) || undefined });
    },
  };
  return self;
}

const DEAD = 'no live job renewed its claim';
const real = (o) => make(o);

module.exports = { real, make, modules, DEAD };
