// `pull --as <role>` (SPEC R3.a): the next card for the role and the chapters to deliver, or why there is none.
// It reads and answers; the claim is the writer's. `--all` gives the whole queue in order.
const { called } = require('../named.js');
const args = require('../node/cli-args.js');
const { gaveUp, unanswered, WORDS_DAYS } = require('../said.js');
const dislikes = require('../node/dislikes.js');
const { storeOf } = require('../node/round.js');
const source = require('../node/cards-source.js');
const project = require('../node/project.js');
const pull = require('../pull.js');
const engine = require('../engine.js');
const github = require('../node/github.js');
const { pool } = github;
const AT_ONCE = 5;
const merge = require('../merge.js');
const lookOf = require('../node/runner/merge.js');
const { WORKFLOWS } = require('../parts.js');
const answers = require('../answers.js');
const { outcome } = require('../release-note.js');
const { reviewOf, unmarked } = require('../card.js');

const looks = async (api, repo) => ((await api('GET', `repos/${repo}/actions/workflows/${WORKFLOWS.merge.file}/runs?per_page=5`)) || {}).workflow_runs || [];
const red = require('../red-runs.js');
const redRuns = require('../node/red-runs.js');
const { need } = require('../node/token.js');

const KNOWN = ['as', 'queue', 'repo', 'fixture', 'dir', 'json', 'all', 'deeper', 'lift', 'card', 'now', 'repos'];

// The chapters a card delivers: those its push from the claimed state needs (design -> wait-input, build ->
// wait-output), by the template of its kind. A review delivers nothing.
function chapters(c, to) {
  const t = require('../template/index.js');
  const push = require('../engine.js').transitions.find((x) => x.act === 'push' && x.from === to);
  if (!push) return null;
  try {
    return t.due(t.kindOf(c.body) || 'work-item', push.to);
  } catch (e) {
    return null;
  }
}

// The runner's next card, once its comments are read: a run may have stopped on it, and the runner leaves such a card
// to a session (SE's pick reads them the same way, one card at a time). Only the card about to be given costs a
// request, and only when it has comments.
async function settle(opts, readComments) {
  for (;;) {
    const r = pull.pull(opts);
    const c = r.next && r.next.card;
    if (!c || opts.role !== 'runner' || ((c.comments || !c.commentCount) && !(c.stopped && !c.stopChecked))) return r;
    await readComments(c);
  }
}

function brief(c) {
  return { repo: c.repo, number: c.number, ref: c.ref, title: c.title, state: c.state, labels: c.labels, marks: c.marks, milestone: c.milestone, blockedBy: c.blockedBy, size: c.size };
}

// The outputs of one repository that a look of the merge has something to do with now: those that are due (src/node/runner/merge.js), and that
// it may take with no further word of the person (src/merge.js `moves`). The comments say the second; where they cannot be read, the output waits for the person.
async function merges(cards, { repo, api }, settings, now) {
  const own = cards.filter((c) => merge.mayMove(c, settings));
  if (!own.length) return [];
  // Where the looks cannot be read, no look is known, so each output counts. New settings or a new tool on the base start no
  // integrator by themselves: its next round looks again for them.
  const runs = await looks(api, repo).catch((e) => { if (e.passing) throw e; return []; });
  const due = lookOf.due(own.map((c) => ({ c, done: c.state === 'done', updatedAt: c.updatedAt })), runs, now).map((x) => x.c);
  const got = await pool(due, AT_ONCE, async (c) => {
    try { await github.comments(repo, api, c); } catch (e) { return c.state === 'done'; }
    return merge.moves(c, settings) && !merge.waitsFor(c.comments);
  });
  return due.filter((c, i) => got[i]);
}

// The blessed outputs of one repository that wait for the test of the setting merge_test.
async function untestedOf(cards, { repo, api }, settings) {
  const done = settings.merge_test ? cards.filter((c) => c.state === 'done') : [];
  await pool(done.filter((c) => !c.comments && c.commentCount), AT_ONCE, (c) => github.comments(repo, api, c));
  return lookOf.untested(api, repo, settings, done);
}

// What came to a card since its hand-in and is no answer and no comment of the tool itself: a find of another card, or a word that somebody wrote. Its first line each.
function since(c) {
  const all = (c.comments || []).filter(answers.trusted), at = all.findLastIndex(answers.handedIn);
  return (at < 0 ? [] : all.slice(at + 1)).filter((x) => answers.isFind(x) || (!answers.ofTool(x) && !answers.parse(x))).map((x) => {
    const lines = unmarked(String(x.body || '')).split('\n').map((l) => l.trim()).filter(Boolean);
    return (answers.isFind(x) ? `a find: ${lines[1] || lines[0]}` : lines[0] || '').slice(0, 200);
  }).filter(Boolean);
}

// What a review tells the person first: where the result differs from what they blessed, then the open questions with their options, then the choices the worker made in place
// of one, then what else the person should know (SPEC R5.j). Nothing for another move, or a card of another template.
function asks(x) {
  const C = require('../template/checks.js');
  if (x.move.act !== 'review') return {};
  const news = since(x.card);
  if (!C.isWorkItem(x.card.body)) return { news };
  const b = C.bottomLine(C.workItem(x.card.body), reviewOf(x.card.labels));
  return {
    news,
    deviations: b.deviations.map((d) => ({ id: d.id, deviation: d.text, why: d.why })),
    questions: b.questions.map((q) => ({ id: q.id, question: q.text, options: q.whyNot, proposal: q.proposal })),
    choices: b.choices.map((c) => ({ id: c.id, choice: c.text, instead: c.instead, why: c.why })),
    also: [merge.unread(x.card), ...b.taken.map((l) => `${l.id} is with ${l.disp}: ${l.text}`), ...b.loose.map((l) => `Outside the table of ${l.list}: ${l.text}`)].filter(Boolean),
  };
}

function entry(x) {
  // The model the card's phase starts on (se-flow #27): the runner runs it, the loop runner starts session workers on it.
  const model = x.move.act === 'pull' ? require('../model.js').modelFor(x.card, x.move.to) : null;
  return Object.assign({ card: brief(x.card), move: x.move, ...asks(x), chapters: chapters(x.card, x.move.to), model }, x.keys ? { keys: x.keys } : { tiers: x.tiers, terms: x.terms, size: x.size, score: x.score });
}

const forAgents = (plan, values) => pull.order({ role: 'agent', plan, settings: values });
// How much there is for an agent now, by repository, and only the repositories that have some: the cards that a worker may take, the claims
// that nobody seems to work any more, and the outputs for the merge. The dispatcher starts or wakes an integrator by it alone.
async function workOf({ plan, api }, values, effective, now = Date.now()) {
  const out = {};
  const of = plan.nameOf;
  const add = (cards) => { for (const c of cards) out[of(c)] = (out[of(c)] || 0) + 1; };
  const open = [...plan.cards.values()].filter((c) => c.kind === 'card' && c.open);
  // One that a worker gave back, or with a question to the person, waits for a word, and no round starts it before that. Its comments say it. They are
  // read only where no other card of the repository is work for sure.
  const known = (c) => c.comments || !c.commentCount;
  const free = (c) => !gaveUp(c) && !(c.state === 'wait-input' && merge.waitsFor(c.comments));
  const mine = forAgents(plan, values).order.map((x) => x.card);
  for (const r of new Set(mine.map(of))) {
    const cards = mine.filter((c) => of(c) === r && !(known(c) && !free(c)));
    if (api && !cards.some(known)) await github.pool(cards, github.POOL, (c) => github.comments(r, api, c));
    add(cards.filter(free));
  }
  add(open.filter((c) => engine.held(c) && engine.silent(c, effective, now)));
  // A comment of the person that nobody has answered (src/said.js) is work too. It changed its issue, so only what changed lately is read.
  const wrote = async (cards, r) => {
    const late = cards.filter((c) => (Date.parse(c.updatedAt) || 0) > now - WORDS_DAYS * 86400000 && ['wait-input', 'wait-output'].includes(c.state));
    await github.pool(late.filter((c) => api && !c.comments && c.commentCount), github.POOL, (c) => github.comments(r, api, c));
    return late.filter((c) => unanswered(c));
  };
  for (const r of new Set(open.map(of))) if (!out[r]) add(await wrote(open.filter((c) => of(c) === r), r));
  // A blessed output that nobody has tested yet waits for an integrator alone.
  for (const r of new Set(open.map(of))) if (!out[r] && api) add(await untestedOf(open.filter((c) => of(c) === r), { repo: r, api }, effective));
  // An output costs a read of its comments, so they are asked only where nothing else is work.
  for (const r of new Set(open.map(of))) if (!out[r]) add(await merges(open.filter((c) => of(c) === r), { repo: r, api }, effective, now));
  return out;
}
// What the person said that no agent has worked in yet: [{ at, ref, title, said, words }], the newest first. A worker that takes the issue moves it on, and an answer ends a comment.
// `wrote`: the issues with a comment of theirs; of what waits for the person, only these are read.
async function answered(cards, { repo, api, wrote }) {
  const list = cards.filter((c) => !c.marks.parked && (['input-blessed', 'done', 'sent-back'].includes(c.state) || (c.state.startsWith('wait-') && wrote.includes(c.number))));
  await github.pool(list.filter((c) => !c.comments && c.commentCount), github.POOL, (c) => github.comments(repo, api, c));
  return list.flatMap((c) => {
    const asks = unanswered(c), yes = answers.newest(c.comments);
    const of = (at, said, words) => [{ at, ref: c.ref, title: c.title, said, ...(words ? { words: words.slice(0, 300) } : {}) }];
    if (asks) return of(asks.created_at, 'a comment', String(asks.body).trim());
    if (c.state.startsWith('wait-') || !yes || yes.integrator || yes.by === 'tool') return [];
    return of(yes.c.created_at, yes.act, merge.wordsOf(yes));
  }).sort((a, b) => String(b.at).localeCompare(String(a.at)));
}
// Puts what they said in one repository into the answer of a look: `answered`, and `disliked` for their words under "Done without you". Only a look that asks GitHub anew reads it.
async function saidIn(answer, { plan, api }, repo, now) {
  if (!api) return;
  const add = (key, list) => { if (list.length) answer[key] = [...(answer[key] || []), ...list]; };
  const kept = storeOf(repo, process.env, 'dislikes.json'), was = kept.get();
  let got;
  try { got = await dislikes.read({ repo, api, was: was.at ? was : null, now }); } catch (e) { answer.unheard = `their words in ${repo} could not be read (${String(e.message).split('; expected')[0].slice(0, 160)}); remedy: look again`; return; }
  const cards = [...plan.cards.values()].filter((c) => c.kind === 'card' && c.open && c.repo === plan.home);
  add('answered', await answered(cards, { repo, api, wrote: got.wrote }));
  kept.set({ ...got, wrote: cards.filter((c) => got.wrote.includes(c.number) && unanswered(c)).map((c) => c.number) });
  const open = dislikes.open(got);
  add('disliked', open.map(({ number, at, title, words }) => ({ at, ref: `${repo}#${number}`, title, words })));
  if (open.length) answer.work[repo] = (answer.work[repo] || 0) + open.length;
}
// Why `work` is less than the cards that are ready: one line for the plan's own repository in `ready`, and the broken ones in `broken`.
// What holds a ready issue and is no wait for an issue or the person.
const NO_WAIT = new Set(['trusted_author', 'no_lease', 'good_form']);
function sayReady(answer, plan, values) {
  const { order, held, broken } = forAgents(plan, values);
  answer.broken.push(...broken.filter((b) => !answer.broken.some((x) => x.card === b.card)));
  const ready = (list) => list.filter(({ card: c }) => c.kind === 'card' && c.state === 'ready' && (!c.repo || c.repo === plan.home));
  const [all, wait] = [ready([...order, ...held]), ready(held).filter((x) => !NO_WAIT.has(x.held.id))];
  if (wait.length) (answer.ready = answer.ready || {})[plan.nameOf(wait[0].card)] = `${wait.length} of ${all.length} ready issues wait for another issue or for the person`;
}
// The settings of a repository that is no checkout here: its files as GitHub holds them.
async function settingsThere({ repo, api }) {
  const files = {};
  for (const name of project.NAMES) {
    const f = await api('GET', `repos/${repo}/contents/${name}`).catch((e) => { if (e.status !== 404) throw e; return null; });
    if (f && f.content) files[name] = Buffer.from(f.content, 'base64').toString('utf8');
  }
  return require('../settings.js').fromFiles(files).values;
}

// One card to read, whoever holds it: its text, the trusted comments, and what its worker delivers. It takes no claim.
async function one(o) {
  const n = args.number(o.card);
  const act = require('../node/act.js');
  const { request, repo } = require('../node/github-write.js').client({ repo: o.repo || (typeof n === 'string' ? n.split('#')[0] : undefined) });
  const number = typeof n === 'string' ? Number(n.split('#')[1]) : n;
  const card = require('../acts.js').cardOf(await request('GET', `issues/${number}`));
  const comments = await act.comments(request, number);
  const owner = engine.held(card) ? require('../owner.js').ownerOf(comments) : '';
  const phase = engine.phaseOf({ ...card, answer: require('../answers.js').newest(comments) }) || card.state;
  const out = { repo: repo.full, card: brief(card), owner, yours: !!owner && owner === act.ownerHere(), chapters: chapters(card, phase), ...act.read(card, comments) };
  if (o.json) console.log(JSON.stringify(out, null, 2));
  else console.log([`${called(card)}: ${card.state || 'in no one state'}${owner ? `, held by ${owner}` : ''}`, ...(out.chapters ? [`Deliver: ${out.chapters.join(', ')}`] : []), '', out.text, ...out.comments.map((c) => `\n--- ${c.by}, ${c.at}\n${c.text}`)].join('\n'));
  return 0;
}

module.exports = {
  name: 'pull',
  chapters,
  workOf, answered,
  tool: {
    input: { all: { type: 'boolean', description: 'The whole queue in order; without it the next card.' }, card: { ...args.CARD, description: 'The number of one card, yours or any other: its text, its comments and the chapters to deliver.' } },
    args: (i) => ['--as', 'agent', ...(i.all ? ['--all'] : []), ...(i.card ? [`--card=${i.card}`] : [])],
  },
  settle,
  async run(argv) {
    const o = args.parse(argv, KNOWN, ['json', 'all', 'deeper', 'lift', 'now']);
    if (!o.as) throw new Error('no role named; expected --as <role>; remedy: pull --as agent');
    if (o._.length) throw new Error(`pull gives the next issue of the queue, and takes no number: ${o._.join(' ')}; expected --card for one issue; remedy: node flow.html pull --as ${o.as} --card ${o._[0]}`);
    if (o.card) return one(o);
    const started = Date.now();
    const { values } = project.load(o.dir);
    const src = await source.cardsFor(o);
    const { plan, repo, api } = src;
    const deeper = o.deeper === true ? 1 : Number(o.deeper || 0);
    let r = await settle({ role: o.as, queue: o.queue, plan, settings: values, deeper, lift: !!o.lift }, (c) => github.comments(repo, api, c));
    // An output that the merge has yet to look at may need no word of the person, so it stands apart until the look has left it to them.
    // Both cost a read of comments, so only a look that asks GitHub anew has them (`--now`); one that has not changed is free then.
    let first = [];
    if (o.as === 'person' && src.save && o.now) {
      const all = project.effective(o.dir).values;
      const its = new Map(r.order.map((x) => [x.card.ref, x.card]));
      for (const name of new Set([...its.values()].map(plan.nameOf))) first.push(...await merges([...its.values()].filter((c) => plan.nameOf(c) === name), { repo: name, api }, all, started));
      const order = r.order.filter((x) => !first.includes(x.card));
      r = { ...r, order, next: order[0] || null };
      await pool((o.all ? order : order.slice(0, 1)).map((x) => x.card), AT_ONCE, (c) => github.comments(repo, api, c).catch((e) => { if (e.passing) throw e; }));
    }
    if (src.save) src.save();
    const held = {};
    for (const h of r.held) held[h.held.id] = (held[h.held.id] || 0) + 1;
    const answer = {
      repo, role: r.role, queue: r.queue,
      next: r.next ? entry(r.next) : null,
      waiting: r.order.length,
      held, broken: r.broken,
      review: r.review,
      milestones: { current: plan.current, next: plan.next },
      // Each repository with open cards on the plan, the urgent path included: each needs its integrator (card #12).
      repos: plan.repos,
    };
    // The dispatcher's look.
    if (o.as === 'person') {
      if (first.length) answer.merge_first = first.map((c) => ({ ref: c.ref, title: c.title }));
      answer.first = r.order.slice(0, 3).map(({ card }) => { const says = outcome(card.body); return { ref: card.ref, title: card.title, ...(says ? { says } : {}) }; });
      // The steps to do with the person: no agent starts one by itself.
      const you = pull.order({ role: 'agent', plan, settings: values }).held.filter((h) => h.held.id === 'with_person').map(({ card }) => ({ ref: card.ref, title: card.title }));
      if (you.length) answer.with_you = you;
      // What agents found, and no word of the person asks for yet: the newest first, so that "the ones from tonight" can be told.
      const finds = pull.order({ role: 'agent', plan, settings: values }).held.filter((h) => h.held.id === 'own_find').map(({ card }) => ({ ref: card.ref, title: card.title, made: card.createdAt })).sort((a, b) => String(b.made).localeCompare(String(a.made)));
      if (finds.length) answer.unasked = finds;
      answer.work = await workOf(src, values, project.effective(o.dir).values);
      if (src.save && o.now) await saidIn(answer, src, repo, started);
      if (src.save) {
        const effective = project.effective(o.dir).values;
        const tests = lookOf.wantTest(await untestedOf([...plan.cards.values()].filter((c) => c.repo === plan.home), { repo, api }, effective), effective.runner_base);
        if (tests) answer.tests = tests;
      }
      // The red runs on main, each time they stand.
      if (src.save) {
        const seen = await redRuns(repo, need);
        answer.red = seen.red ? seen.red.map(red.told) : [seen.note].filter(Boolean);
      }
      if (src.save) src.save();
      sayReady(answer, plan, values);
      // The other repositories that the person named. One that this session may not read is no end: its integrator reads it.
      for (const name of [...new Set(String(o.repos || '').split(/[\s,]+/).filter(Boolean))]) {
        const there = name.includes('/') ? name : `${repo.split('/')[0]}/${name}`;
        if (there.toLowerCase() === repo.toLowerCase()) continue;
        try {
          if (!/^[\w.-]+\/[\w.-]+$/.test(there)) throw new Error('it is no owner/name');
          const other = await source.cardsFor({ repo: there, now: true });
          const theirs = await settingsThere(other);
          for (const [k, n] of Object.entries(await workOf(other, theirs, theirs))) answer.work[k] = Math.max(answer.work[k] || 0, n);
          await saidIn(answer, other, there, started);
          sayReady(answer, other.plan, theirs);
          if (other.save) other.save();
        } catch (e) { (answer.unseen = answer.unseen || {})[there] = String(e.message).split('; expected')[0].slice(0, 200); }
      }
    }
    // The age is in `read`.
    Object.assign(answer, source.gaps({ ...src, copied: false }));
    if (src.stats) answer.read = { requests: src.stats.requests, notModified: src.stats.notModified, age: src.age, seconds: Math.round((Date.now() - started) / 100) / 10 };
    if (o.all) answer.order = r.order.map(entry);
    if (o.json) {
      console.log(JSON.stringify(answer, null, 2));
      return 0;
    }
    const named = (o) => Object.entries(o).map(([k, v]) => `${k} ${v == null ? 'none' : v}`).join(', ');
    const line = (x, i) => `${String(i + 1).padStart(3)}. ${called(x.card)}: ${x.move.act === 'review' ? 'review ' + x.card.state + (x.card.marks.provisional ? ', provisional: design, decisions and result together' : '') : `${x.move.from} -> ${x.move.to}`}`
      + (x.keys ? ` (${named(x.keys)})` : ` (tiers ${named(x.tiers)}; score ${x.score})`);
    for (const l of [...(answer.red || []), answer.tests].filter(Boolean)) console.log(l);
    if (first.length) console.log(`The merge looks at these first, and they go in without you where nothing that you see has changed: ${first.map(called).join(', ')}.`);
    if (!r.next) {
      const why = Object.entries(held).map(([k, n]) => `${n} held by ${k}`).join(', ');
      console.log(`No card for the ${r.role} in ${r.queue} among ${r.held.length} open issues${why ? ` (${why})` : ''}. Remedy: node flow.html help <card> names what holds one back.`);
      if (r.review.why) console.log(`${r.review.held} design(s) held back: ${r.review.why}.`);
      for (const l of [pull.apart(r.broken, plan), ...source.incomplete(src)].filter(Boolean)) console.log(l);
      return 0;
    }
    const list = o.all ? r.order : [r.next];
    const say = (x) => {
      const { news = [], deviations = [], questions = [], choices = [], also = [] } = asks(x);
      return [...news.map((t) => `     New since its hand-in: ${t}`), ...deviations.map((d) => `     ${d.id} differs from ${x.card.marks.provisional ? 'the design' : 'what you blessed'}: ${d.deviation} Why: ${d.why}`), ...questions.map((q) => `     ${q.id} asks: ${q.question} Options: ${q.options || 'see the proposal'} Proposal: ${q.proposal}`),
        ...choices.map((c) => `     ${c.id} was chosen${x.card.marks.provisional ? ', provisional' : ''}: ${c.choice} Instead of: ${c.instead} Why: ${c.why}`), ...also.map((t) => `     ${t}`)];
    };
    console.log(list.flatMap((x, i) => [line(x, i), ...say(x)]).join('\n'));
    if (o.as === 'person' && list.length < r.order.length) console.log(`${r.order.length - list.length} more wait for you: node flow.html waiting --all`);
    const ch = chapters(r.next.card, r.next.move.to);
    if (ch) console.log(`Deliver: ${ch.join(', ')}`);
    for (const l of [pull.apart(r.broken, plan), ...source.incomplete(src)].filter(Boolean)) console.log(l);
    return 0;
  },
};
