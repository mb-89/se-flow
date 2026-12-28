// The acts (SPEC R1.b, R2.a, R4.a, R4.b, R5.a, R5.b): for a card and an act, the list of GitHub writes. The page and
// node run the same list: the page with its own requests, node with src/node/github-write.js. Shared: no node
// built-ins.
//
//   steps(card, act, opts) -> { from, to, steps }   or a refusal (an Error with cause, expectation and remedy)
//   perform(steps, request, seed) -> results        runs the steps in order; request(method, path, body) -> answer;
//                                                   seed { repo: { owner, name } }
//   transition(state, act, role) -> the transition of flow.json, or a refusal that names the moves listed
//
// A step is { method, path, body?, save?, ok404?, unless?, or?, stop? }. `path` is below repos/<owner>/<name>/, and `{name.a.b}` in it
// is the field a.b of the answer an earlier step saved as `name`. In a body, from('name.a.b') is that field, and new Made(f) what
// f makes of all answers; each string there goes out as it is, for a card's text may hold braces of its own.
// `unless(results)` skips the step when it answers true. `or` { when, answer }: the answer that stands for a refusal whose
// text matches `when`. `stop(results)`: the refusal that ends the act once the step has run.
//
// The acts and their opts:
//   create      { body, title?, role, kind?, plan? (a milestone's number), base?, built?, after?, settings?, gaps? }   a new card: ready, or backlog where its
//                 blocked_by says so; a step with its result waits for its output's bless at once, with its branch and its pull request, and one without
//                 it is ready. after: the refs of the steps before it (src/steps.js `before`); gaps: what node found
//                 beside (src/node/where.js)
//   pull        { role, comments, base?, by?, owner?, only?, provisional?, branch?, on? }   the claim; a build gets its branch. only: the
//                 settings, for one who takes nothing but a step with the person; provisional: the setting; branch: the shared branch,
//                 where the build starts; on: the blockers it stands on
//   push        { role, body, comments, base?, claim?, bodySha? }                 the hand-in; a build opens its pull request.
//                 claim: the owner whose claim it needs; bodySha: of the text the work was done on; tests: whether a design brings
//                 its tests (red_tests), red: the rows of their run (src/node/red.js), contracts: the files of the setting; branch, first: the
//                 shared branch and the issues that must go into the base first, for a provisional one; lacks: the lines of the base that
//                 a merge in its branch left out; returned: the issues whose work went out and stands in this one again; read: the tool took the work from that branch
//   bless       { role, text?, lines?, notes?, forwards? }                        with text: bless-with-changes; forwards: src/forward.js
//   send back   { role, text, lines?, notes?, built? }                            needs a reason; built: the issues built on it;
//                 waiting: the open issues that wait for it, as text. `merge fails` takes them too
//   yes in the chat { role, chat, text, notes?, lines?, bodySha }   take back { role, comments, chat?, text? }    before the merge
//   park        { role, off? }       urgent { role, off? }                       marks, a person's
//   plan        { role, milestone? } backlog { role, text? }                      a person's; of a design that waits: a drop
//   checks fail { problems }         lease ends { comments, note, add? }          the tool's
//   pass { text, stands? }   merge { text }   merge fails { text, conflict? }   merge waits { text, detail?, head? }    the tool's, on an output
'use strict';
const { byId } = require('./named.js');
const def = require('./definition.js');
const B = require('./body.js');
const R = require('./ref.js');
const template = require('./template/index.js');
const bless = require('./template/bless.js');
const versions = require('./template/versions.js');
const runPart = require('./template/run-part.js');
const kept = require('./template/kept.js');
const live = require('./live.js');
const edited = require('./template/edited.js');
const records = require('./template/records.js');
const claimOwner = require('./owner.js');
const answers = require('./answers.js');
const merge = require('./merge.js');
const blockers = require('./blockers.js');
const trivial = require('./template/trivial.js');
const processSteps = require('./steps.js');
const takeOut = require('./take-out.js');
const tests = require('./template/tests.js');
const built = require('./template/built.js');
const { moved } = require('./moved.js');
const provisional = require('./provisional.js');
const { gaps: privateGaps, clean } = require('./private.js');
const sha256 = require('./sha256.js');

// ---------- the card and its labels ----------

// The label of a state or a mark: flow.json's mapping, read only by src/card.js.
const labelOf = (id) => require('./card.js').labelOf(id);

// A card of an issue (src/card.js).
const cardOf = (issue) => require('./card.js').fromIssue(issue);

// ---------- the definition ----------

const refuse = (cause, expected, remedy) => require('./engine.js').refuse(cause, expected, remedy);
const list = (x) => (Array.isArray(x) ? x : [x]);
const fromOf = (state) => state || 'new';

function movesFrom(state) {
  return (def.transitions || []).filter((t) => list(t.from).includes(fromOf(state)));
}

const say = (t) => `${t.act} (${t.by.join(', ')}) to ${t.to}`;

// The transition of an act from a state, for a role. `to` picks one where the act has two targets.
function transition(state, act, role, to) {
  const all = movesFrom(state);
  const same = all.filter((t) => t.act === act && (!to || t.to === to));
  if (!same.length) {
    throw refuse(`no move "${act}"${to ? ' to ' + to : ''} from ${fromOf(state)} in flow.json`,
      all.length ? `one of ${all.map(say).join('; ')}` : `none, for ${fromOf(state)} has no moves`,
      'node flow.html moves <card>');
  }
  const mine = same.filter((t) => t.by.includes(role));
  if (!mine.length) {
    throw refuse(`${act} from ${fromOf(state)} is a move of ${same[0].by.join(', ')}, not of ${role || 'nobody named'}`,
      `it from ${same[0].by.join(', ')} (SPEC R5.a)`, same[0].by.includes('person') ? 'a person makes it, in the page or with --as person' : `let ${same[0].by.join(' or ')} make it`);
  }
  return mine[0];
}

// ---------- helpers ----------

// An id that Git takes in the name of a branch.
const SAFE_ID = /^(?!.*\.\.)(?!.*\.(?:lock)?$)[A-Za-z0-9][A-Za-z0-9.-]*$/;
// The card's id: `id:` of the front matter, else the title's first word, else its number.
function idOf(card) {
  const f = B.front(card.body).fields;
  if (f.id != null && SAFE_ID.test(String(f.id))) return String(f.id);
  const w = String(card.title || '').split(' ')[0];
  return SAFE_ID.test(w) && /\d/.test(w) ? w : String(card.number);
}
const branchOf = (card) => 'work/' + idOf(card);

const enc = encodeURIComponent;
// A value of a step's body that an earlier step answers.
class From { constructor(ref) { this.ref = ref; } }
const from = (ref) => new From(ref);
// A text with such values in it; one that no step answered leaves the whole text out.
class Text { constructor(parts) { this.parts = parts; } }
// A value that is made of the answers so far.
class Made { constructor(make) { this.make = make; } }
// Labels change one by one, never as a whole list: a list drops the label that the person sets between our read and our write.
const unlabel = (n, label) => ({ method: 'DELETE', path: `issues/${n}/labels/${enc(label)}`, ok404: true });
function relabel(n, add, remove) {
  const out = [];
  const a = add.filter(Boolean);
  if (a.length) out.push({ method: 'POST', path: `issues/${n}/labels`, body: { labels: a } });
  for (const r of remove.filter(Boolean)) out.push(unlabel(n, r));
  return out;
}
// The labels of a claim that has ended or was handed in, and the old mark of a watchdog that worked by a clock.
const claimLabels = (card) => [def.github.claim, def.github.suspect].filter((l) => (card.labels || []).includes(l));
const comment = (n, text) => ({ method: 'POST', path: `issues/${n}/comments`, body: { body: Array.isArray(text) ? new Text([answers.sealed(text[0]), text[1]]) : answers.marked(text) } });
const unsay = (id) => ({ method: 'DELETE', path: `issues/comments/${id}`, ok404: true });
// How long a claim's label may come after its comment.
const SETTLE = 120000;
// The issues a field names, here or in another repository (src/ref.js), as their paths; a text that names none is refused.
const pathOf = (r) => `${R.repoOf(r) ? `/repos/${R.repoOf(r)}/` : ''}issues/${R.numberOf(r)}`;
const issuesOf = (v) => list(v == null ? [] : v).flatMap((x) => String(x).split(/[\s,]+/)).filter(Boolean).map((x) => pathOf(R.ref(x)));

// What `new` refuses beside the gaps of the template: what the front matter names and nothing would act on, and a mark trivial of an
// agent that does not hold; private data; and a row of Versions that is too long.
const newGaps = (body, role) => template.strays(body).concat(role === 'agent' ? trivial.gaps(body) : [], [blockers.named(body)].flatMap((x) => [...x.ids, ...x.loose]).map((x) => `front matter blocked_by: "${x}" names no issue; expected a number, #n, owner/name#n or the word backlog; remedy: name the issue, or leave blocked_by empty`), privateGaps(body), versions.long('', body));

// What the check of a hand-in finds: the gaps of the target state, what it dropped (src/template/kept.js), and a change of what the
// person blessed (src/template/bless.js). opts:
// { comments, earlier, tests, red }. The sweep asks the same before it pushes. A gap may quote the text, and it stands in the log of a run.
const handInGaps = (card, body, to, opts = {}) => named(card, body).concat(live.gaps(body), template.gaps(body, to, { kind: template.kindOf(card.body) || undefined }), kept.gaps(card, body, opts), ofRecords(card, body, to), [bless.frozenChange(card.body, body, opts.comments, card.state)].filter(Boolean),
  opts.tests && bless.TAB[to] === 'input' ? tests.gaps(body, opts.red) : [],
  to === 'wait-output' && card.state === 'build' && card.marks && card.marks.provisional ? provisional.gaps(body) : []).map(clean).concat(privateGaps(body, card.body));

// The records that a design does not name. Only the hand-in of the design asks: one that waits already is not sent back for it.
const ofRecords = (card, body, to) => { const given = bless.TAB[to] === 'input' && template.records(); return given ? records.gaps(card, body, given) : []; };

// Everything that push refuses in the text of a hand-in. `check --card` asks the same function, so the two never differ. The
// runner and the sweep write the Versions row themselves, after handInGaps.
const refusals = (card, body, to, opts) => handInGaps(card, body, to, opts).concat(body === card.body ? [] : versions.check(card.body, body).concat(versions.long(card.body, body), card.state === 'build' ? minutes(card.body, body) : []));

// The rows of the Field report that say where the time went, with a measured time in them: the part Run has the shares, and no issue holds minutes.
// A row that stands on the card already was handed in before: a join of its branch is no reason to write it again.
const minutes = (was, body) => runPart.timedRows(body).filter((r) => !runPart.timedRows(was).some((x) => x.id === r.id && x.text === r.text)).map((r) => `row ${r.id} names a measured time ("${r.time}"): an issue holds none; remedy: name the step and why; the tool writes the shares into ### ${runPart.PART.name}`);

// What a hand-in may not change: the card's id, for it names the card's branch, its template, for it names the checks, and its
// blockers, for the links on GitHub are made with the card, and a push makes none; and of a step who does it and whether it needs a bless.
function named(card, body) {
  const pairs = [['id', idOf(card), idOf({ ...card, body })], ['template', template.kindOf(card.body), template.kindOf(body)]];
  const [was, now] = [card.body, body].map((b) => { const x = blockers.named(b, card.repo); return [...x.refs, ...x.ids, ...x.loose].sort().map((r) => (x.refs.includes(r) ? R.short(r, card.repo) : r)).join(', '); });
  const said = (b, k) => JSON.stringify(B.front(b).fields[k] ?? '');
  const keys = processSteps.isStep(card.body) ? processSteps.KEYS.filter((k) => said(card.body, k) !== said(body, k)) : [];
  return pairs.filter(([, a, b]) => a && b && a !== b).map(([key, a, b]) => `front matter ${key} was "${a}" and is "${b}": a hand-in keeps it; remedy: write "${key}: ${a}"`)
    .concat(keys.map((k) => `front matter ${k} was ${said(card.body, k)} and is ${said(body, k)}: a hand-in keeps it; remedy: write it as it was`), was === now || !B.front(card.body).has ? [] : [`front matter blocked_by was "${was}" and is "${now}": a hand-in keeps it; remedy: write "blocked_by: ${was}", and name a blocker that it lacks in an open point`]);
}

function mustHaveNoGaps(gaps, state, what = 'card') {
  if (gaps.length) {
    const e = refuse(`the ${what} has ${gaps.length} gap(s) for ${state}: ${gaps.map((g) => '\n  - ' + g).join('')}`, 'none',
      'fix each gap, then run it again; node flow.html template <kind> shows the template');
    e.gaps = gaps;
    throw e;
  }
}

// The labels of a new issue: a milestone's label, or the card label and the state's label (ready has none).
const newLabels = (kind, to) => (kind === 'milestone' ? [def.github.milestone] : [def.github.card, labelOf(to)]).filter(Boolean);

// ---------- the acts ----------

// A session pushes its commits itself, and may forget it. `o.built`: { local(branch): the commit of the checkout's branch, or '',
// nothing: the worker says that nothing had to change }.
const pushFirst = (card, branch) => `git push origin HEAD:${branch}, then push #${card.number} again; where nothing had to change, say so: push with nothing_changed (--nothing-changed)`;
const noWork = (card, branch) => refuse(`the branch ${branch} on GitHub holds no work of this build`, 'your commits on it: the merge takes what is there', pushFirst(card, branch));
function unpushed(card, branch, there, o) {
  const [sha, mine] = [(there.commit || {}).sha, o.built.local(branch)];
  if (mine && mine !== sha) return refuse(`your checkout has ${branch} at ${mine.slice(0, 7)}, and GitHub has it at ${String(sha).slice(0, 7)}`, 'the same commit in both', pushFirst(card, branch));
  // A rework: the commit of the hand-in before it is no new work.
  return !o.built.nothing && sha && merge.handedHead(o.comments) === sha ? noWork(card, branch) : null;
}

// GitHub gives a file as base64; one that is too large for it comes empty, and one that is not there is null.
const textIn = (x) => (x ? new TextDecoder().decode(Uint8Array.from(atob(x.content || ''), (c) => c.charCodeAt(0))) : null);

// The reads that a build is judged by (SPEC R4.f), after the comparison that is saved as `work`, and what they say of it:
// { reads, judge(results), files(results) }. A contract is read only where it changed. Where the tool sent the output back after the yes of the person, for its merge alone,
// they know the files that it changed then: `had`, and only another one needs a word.
function judged(card, body, branch, to, o) {
  const files = (r) => (r.work || {}).files || [];
  const contracts = o.contracts || [];
  const back = (merge.sentForMerge(o.comments) || {}).head;
  const had = (r) => ((r.had || {}).files || []).map((f) => f.filename);
  const at = (path, ref, save, unless) => ({ method: 'GET', path: `contents/${path.split('/').map(enc).join('/')}?ref=${ref}`, save, ok404: true, unless });
  const same = (c) => (r) => !files(r).some((f) => f.filename === c || f.previous_filename === c);
  const reads = tests.testsOf(card.body).map((t) => at(t.path, enc(branch), `after ${t.path}`))
    .concat({ method: 'GET', path: 'commits', save: 'moved', unless: (r) => built.outside(card, files(r)).length === 0, ask: (request) => moved(request, built.ownPlaces(card), { base: o.base || 'main', since: card.createdAt }) })
    .concat(back ? { method: 'GET', path: `compare/${enc(o.base || 'main')}...${back}`, save: 'had', ok404: true } : [])
    .concat(contracts.flatMap((c) => [at(c, '{work.merge_base_commit.sha}', `before ${c}`, same(c)), at(c, enc(branch), `after ${c}`, same(c))]));
  const judge = (r) => {
    const texts = {};
    for (const k of Object.keys(r)) { const m = /^(before|after) (.*)$/s.exec(k); if (m) texts[m[2]] = { ...texts[m[2]], [m[1]]: textIn(r[k]) }; }
    mustHaveNoGaps(built.problemsOf(card, body, { files: files(r), seen: had(r), moved: r.moved, texts, contracts, red: o.tests ? o.red : undefined }), to, 'build');
  };
  return { reads, judge, files };
}

// What a hand-in of a build asks of its branch: it is on GitHub, at the commit of the checkout, and it holds work. A new step has no
// card yet: then its work is asked for always.
function hasWork({ branch, base }, { given = true, nothing = false, local = () => '', comments, card = { number: '<the new step>' } }) {
  const o = { built: { nothing, local }, comments };
  // The claim makes the branch, so a branch that is there says nothing of the work.
  return [{ method: 'GET', path: `branches/${branch}`, save: 'branch', stop: (r) => (given ? unpushed(card, branch, r.branch, o) : null) },
    { method: 'GET', path: `compare/${enc(base)}...${enc(branch)}`, save: 'work', stop: (r) => (given && !nothing && !(r.work.files || []).length ? noWork(card, branch) : null) }];
}
// The pull request of a branch; one that is open already stays. `of`: the words that name the issue, and its number.
function opens({ branch, base, title }, of, more = '') {
  return [{ method: 'GET', path: `pulls?state=open&head={repo.owner}:${enc(branch)}`, save: 'open' }, {
    method: 'POST', path: 'pulls', save: 'pull', unless: (r) => Array.isArray(r.open) && r.open.length > 0,
    or: { when: /not permitted to create or approve pull requests/, answer: { html_url: 'none, for this repository lets Actions open none; remedy: open it by hand, and tick "Allow GitHub Actions to create and approve pull requests" (Settings, Actions, General)' } },
    body: { title, head: branch, base, body: new Text([...of, `.${more}`, '\n\nThe tool merges it once the output has its yes on the issue and the check is green on the merge. Do not merge it before.']) },
  }];
}
// The comment of a hand-in, with the commit that waits now: a yes is for this one (src/merge.js).
const handedIn = (n, said, mark = '') => comment(n, [said, new Text([mark + merge.HEAD_OPEN, from('branch.commit.sha'), merge.HEAD_CLOSE])]);
// The issues whose work goes into the base before that of a provisional one: one group for the person.
const firstText = (first, base, cards) => `Its work cannot go into ${base} alone. Bless it together with ${byId(first.map((n) => `#${n}`).join(', '), cards)}, which must go in first.`;

// A build whose design replaces a record brings the new text of the record: the files are read on its branch.
function recordsChanged(card, body, branch) {
  const given = records.replaced(body).length ? template.records() : null;
  if (!given) return [];
  return given.files.map((f, i) => ({
    method: 'GET', path: `contents/${f.split('/').map(enc).join('/')}?ref=${enc(branch)}`, save: `records${i}`, ok404: true,
    stop: (r) => {
      const why = i === given.files.length - 1 && records.unchanged(card, body, given, given.files.map((x, j) => textIn(r[`records${j}`]) || '').join('\n\n'), branch);
      return why ? new Error(why) : null;
    },
  }));
}

// What the rule judged is the text that stands on the card.
function unchanged(card, o) {
  if (o.bodySha && o.bodySha !== sha256(card.body)) throw refuse(`the text of #${card.number} has changed since it was judged`, 'the text that the rule was asked about', 'the next round asks again');
}
// The states from which a worker still starts a phase of the card.
const TAKES_FINDS = ['backlog', 'ready', 'wait-input', 'input-blessed', 'sent-back'];

const ACTS = {
  create(card, o) {
    const kind = template.kindOf(o.body) || o.kind;
    const plan = issuesOf(o.plan)[0];
    const step = kind === 'step';
    const later = blockers.named(o.body).backlog;
    const done = step && processSteps.hasResult(o.body);
    const t = transition(null, 'create', o.role, done ? 'wait-output' : later ? 'backlog' : 'ready');
    const both = later && (kind === 'milestone' ? 'a milestone does no work of its own' : plan ? 'it is linked into a plan' : done ? 'its result is there' : '');
    mustHaveNoGaps(template.gaps(o.body, t.to, { kind }).concat(newGaps(o.body, o.role), both ? [`front matter blocked_by says backlog, and ${both}; expected one of the two; remedy: take backlog out of blocked_by, or the other away`] : [], o.gaps || []), t.to);
    const title = o.title || (B.lines(o.body).find((l) => l.level === 1) || {}).name || '';
    // Who wrote it, for the pick of the work: no round starts the design of an agent's own find (src/pull.js own_find).
    const text = o.role === 'agent' && o.owner ? versions.fill('', o.body, o.owner) : o.body;
    if (!title.trim()) throw refuse('the card has no title', 'a line "# <id> <title>" after the front matter', 'write the title line, or give --title');
    // A card and a milestone wait for the issues they name; a planned card is one a milestone depends on. What the card names
    // is read first: a name that leads nowhere writes no card.
    const refs = [...new Set([...blockers.named(o.body).refs, ...(o.after || [])])];
    const steps = [...refs.map(pathOf), ...(plan ? [plan] : [])].map((path, i) => ({ method: 'GET', path, save: `named${i}` }));
    // A step comes with its result: the branch is looked at before the issue is written, and its pull request opens after it.
    const branch = step ? branchOf({ body: o.body, title: title.trim(), number: '' }) : null;
    if (step && branch === 'work/') throw refuse('the step has no id, and the id names its branch', 'an id with a number at the start of the title, such as gate-5, or `id:` in the front matter', 'write it, and push the result to work/<id>');
    if (done) steps.push(...hasWork({ branch, base: o.base || 'main' }, o.built || {}));
    steps.push({ method: 'POST', path: 'issues', body: { title: title.trim(), body: text, labels: newLabels(kind, t.to).concat(!done && processSteps.withYou(o.body, o.settings) ? [labelOf('with-person')] : []) }, save: 'new' });
    refs.forEach((b, i) => steps.push({ method: 'POST', path: 'issues/{new.number}/dependencies/blocked_by', body: { issue_id: from(`named${i}.id`) } }));
    if (plan) steps.push({ method: 'POST', path: `${plan}/dependencies/blocked_by`, body: { issue_id: from('new.id') } });
    if (done) steps.push(...opens({ branch, base: o.base || 'main', title: title.trim() }, ['Step: #', from('new.number')]), handedIn('{new.number}', `Handed in (${t.to}).`));
    return { from: 'new', to: t.to, steps, behind: refs, branch: done ? branch : null };
  },

  pull(card, o) {
    const step = processSteps.isStep(card.body);
    if (o.only && !(step && (card.marks.withPerson || processSteps.withYou(card.body, o.only)))) throw refuse(`#${card.number} is no step that is done with the person`, 'a step of the process with the mark with-person', 'leave it to a worker: the integrator starts one');
    let to = card.state === 'ready' ? require('./engine.js').phaseOf(card) : null;
    if (card.state === 'sent-back') {
      to = require('./engine.js').reworkPhase(Object.assign({}, card, { answer: answers.newest(o.comments) }));
    }
    const t = transition(card.state, 'pull', o.role, to);
    const n = card.number;
    // A build ahead of a yes, its own or that of the work it stands on (SPEC R5.y).
    const ahead = card.state === 'wait-input';
    const on = (t.to === 'build' && o.on) || [];
    const isAhead = t.to === 'build' && (ahead || on.length > 0 || !!(card.marks && card.marks.provisional));
    const base = (isAhead && o.branch) || o.base || 'main';
    // The git steps come first: one that fails leaves the card's labels as they were, with no dead claim.
    const steps = [];
    if (t.to === 'build' && (step ? card.state === 'ready' : ahead || card.state === 'input-blessed')) {
      const off = ahead && (provisional.off(card, o.provisional) || merge.openQuestion(o.comments));
      if (off) throw refuse(`#${n} is wait-input: it waits for the person, and nobody builds it ahead, for ${off}`, 'a design with their yes, or one that the setting provisional lets a session build', 'take another card (node flow.html pull --as agent)');
      // The guard "bless fits body": the newest bless covers the body as it stands. A step has no design to bless.
      const r = answers.newest(o.comments);
      if (!step && !ahead && (!bless.standsFor(card.body, r) || r.tab !== 'input')) {
        throw refuse(`#${n} has no bless of its design input as it stands`, 'the newest answer blesses the input, and the input has not changed since',
          'put it back to wait-input for the person to bless again');
      }
      // The branch work/<id>, its first commit the blessed text, or the name of the step. Pure REST: the page can do it too; a cloud session
      // makes the same writes by git push (src/node/push-door.js). A branch from an
      // earlier claim stays: it gets the blessed-design commit on its tip, unless one of its commits carries it.
      const branch = branchOf(card);
      // The changes that came with the yes are the person's words: the design stays as blessed, and the build follows them.
      const changes = !step && r && r.act === 'bless-with-changes' && String(r.text || '').trim() ? `\n\nBlessed with these changes:\n\n${r.text.trim()}` : '';
      const message = step ? `${idOf(card)}: step ${B.front(card.body).fields.step} (#${n})\n` : `${idOf(card)}: the ${ahead ? 'provisional' : 'blessed'} design (#${n})\n\n${bless.blessedPart(card.body, 'input')}${changes}\n`;
      const carries = (r) => Array.isArray(r.history) && r.history.some((c) => c && c.commit && String(c.commit.message).trim() === message.trim());
      steps.push({ method: 'GET', path: `git/ref/heads/${branch}`, save: 'existing', ok404: true });
      // A new branch from the base.
      const fresh = (r) => !!r.existing;
      steps.push({
        method: 'GET', path: `git/ref/heads/${base}`, save: 'base', unless: fresh, ok404: true,
        stop: (r) => (r.base ? null : refuse(`the repository has no branch ${base}`, 'the integration branch that the setting runner_base names', 'name it in the project\'s settings file (runner_base: <branch>); nothing was written')),
      });
      steps.push({ method: 'GET', path: 'git/commits/{base.object.sha}', save: 'head', unless: fresh });
      steps.push({ method: 'POST', path: 'git/commits', body: { message, tree: from('head.tree.sha'), parents: [from('base.object.sha')] }, save: 'first', unless: fresh });
      steps.push({ method: 'POST', path: 'git/refs', body: { ref: `refs/heads/${branch}`, sha: from('first.sha') }, unless: fresh });
      // The branch there already: its commits, then the blessed-design commit where none carries it.
      steps.push({ method: 'GET', path: `commits?sha=${enc(branch)}&per_page=100`, save: 'history', unless: (r) => !r.existing });
      const kept = (r) => !r.existing || carries(r);
      steps.push({ method: 'GET', path: 'git/commits/{existing.object.sha}', save: 'tip', unless: kept });
      steps.push({ method: 'POST', path: 'git/commits', body: { message, tree: from('tip.tree.sha'), parents: [from('existing.object.sha')] }, save: 'blessed', unless: kept });
      steps.push({ method: 'PATCH', path: `git/refs/heads/${branch}`, body: { sha: from('blessed.sha') }, unless: kept });
    }
    // The comment names the claim's owner (src/owner.js). It comes before the label: a card that is claimed always has
    // the comment of its own claim. The runner's claim has the claim label too.
    steps.push({ ...comment(n, `Claimed by ${o.by || o.role} (${t.to}).${isAhead ? `\n\n${provisional.says(card, on, base)}` : ''}${claimOwner.mark(o.owner)}`), save: 'mine' });
    // GitHub has no lock: two may claim at once, each from its own read. The first comment holds the card. Whoever finds
    // an earlier claim that its read did not have, or one of a moment ago whose label is still to come, or a card that
    // moved, takes its own comment away and writes no label.
    const known = o.comments || [];
    const ids = new Set(known.map((c) => c.id));
    steps.push({ method: 'GET', path: `issues/${n}/comments?per_page=100&page=${Math.floor(known.length / 100) + 1}`, save: 'since' }, { method: 'GET', path: `issues/${n}`, save: 'now' });
    const lost = (r) => {
      const before = known.concat(r.since.filter((c) => !ids.has(c.id) && c.id < r.mine.id)).filter(answers.trusted);
      const [last] = before.slice(-1);
      const by = claimOwner.ownerOf(before);
      const rival = before.some((c) => !ids.has(c.id) && claimOwner.isClaim(c)) || (last && claimOwner.isClaim(last) && Date.parse(r.mine.created_at) - Date.parse(last.created_at) < SETTLE);
      if (rival && by !== o.owner) return `was claimed by ${by || 'somebody who is not named'}`;
      const now = cardOf(r.now);
      return now.state === (card.cut ? null : card.state) ? '' : `moved to ${now.open ? now.state || 'no one state' : 'closed'}`;
    };
    steps.push({ ...unsay('{mine.id}'), unless: (r) => !lost(r), stop: (r) => refuse(`#${n} ${lost(r)} at the same moment`, 'a card that nobody else moves', 'take another card; nothing but this claim was written, and it is gone again') });
    const runs = o.role === 'runner';
    steps.push(...relabel(n, [labelOf(t.to), runs ? def.github.claim : null, isAhead ? labelOf('provisional') : null], [labelOf(card.state), ...claimLabels(card).filter((l) => !runs || l !== def.github.claim)]));
    return { from: card.state, to: t.to, steps, branch: t.to === 'build' ? branchOf(card) : null, note: isAhead ? `${provisional.says(card, on, base)} ${provisional.TELL}` : '' };
  },

  push(card, o) {
    // A build ahead of the yes (SPEC R5.y) needs none.
    if (o.role !== 'tool' && ['wait-input', 'build'].includes(card.state) && !(card.marks || {}).provisional && bless.takenBack(o.comments)) throw refuse(`the person took their yes to the design back, so #${card.number} waits for them`, 'a design with a yes', `commit your work, keep it with git push origin HEAD:${branchOf(card)}, and end: the next build goes on from there`);
    const t = transition(card.state, o.read ? 'read in' : 'push', o.role);
    // The row of an update names who made it (src/template/versions.js), as the claim does.
    const body = o.body == null ? card.body : versions.fill(card.body, o.body, o.owner || o.role);
    const n = card.number;
    if (o.claim !== undefined && !(require('./engine.js').held(card) && claimOwner.ownerOf(o.comments) === o.claim)) {
      throw refuse(`the claim of #${n} is not of ${o.claim || 'this hand-in'} any more`, 'the claim the work was done under', `node flow.html moves ${n} says where it stands`);
    }
    // A session holds what it claimed: a hand-in after its claim ended would end the claim, and take the place of the work, of the one that has the card now.
    const holder = claimOwner.ownerOf(o.comments);
    if (o.claim === undefined && o.owner && holder && holder !== o.owner) {
      throw refuse(`the claim of #${n} is of ${holder}, not of ${o.owner}`, 'the claim the work was done under', `look whether ${holder} has ended; then node flow.html release ${n} --owner ${holder}, node flow.html claim ${n}, and push again`);
    }
    mustHaveNoGaps(refusals(card, body, t.to, { comments: o.comments, tests: o.tests, red: o.red }), t.to);
    // The git steps come first, as in the pull: one that fails leaves the card as it was, to be pushed again.
    const steps = [];
    const ahead = !!o.read || !!(card.marks && card.marks.provisional);
    let branch = null;
    let text = body;
    if (card.state === 'build' || o.read) {
      // Pushing the build opens its pull request; one that is open already stays.
      branch = branchOf(card);
      const base = o.base || 'main';
      // A provisional build began at the shared branch: what the others did there is no change of its own.
      steps.push(...hasWork({ branch, base: (ahead && o.branch) || base }, { ...o.built, given: !!o.built, comments: o.comments, card }));
      const { reads, judge, files } = judged(card, body, branch, t.to, o);
      if (!o.read) text = new Made((r) => built.withChanges(body, files(r)));
      const [open, make] = opens({ branch, base, title: card.title || idOf(card) }, ['Work package: #', n], ahead ? ' It is provisional: it was built before the person said yes to all that it stands on, and its branch may hold the work of others too.' : '');
      // Work that is on the shared branch already is no hand-in that could be refused.
      if (o.read) steps.push(open, make); else steps.push(...recordsChanged(card, body, branch), ...reads, { ...open, stop: judge }, make);
    }
    if (branch || body !== card.body) steps.push({ method: 'PATCH', path: `issues/${n}`, body: { body: text }, unless: (r) => fill(text, r) === card.body });
    steps.push(...relabel(n, [labelOf(t.to), o.read ? labelOf('provisional') : null], [card.state === t.to ? null : labelOf(card.state), ...claimLabels(card)]));
    // What this hand-in took away without a word of its own; the person reads the card next.
    const said = [`Handed in (${t.to}).`];
    if (branch && o.built && o.built.nothing) said.push('The worker says that nothing had to change: this hand-in brings no commit.');
    if (o.bodySha && o.bodySha !== sha256(card.body)) said.push('The text of the card changed while the work went on, and this hand-in replaced it: the edits of the card show what is gone.');
    if (o.read) said.push(`It was built outside the flow: the tool took its work and its decisions from the commit ${o.read} on ${o.branch}.`);
    if (ahead && branch) said.push(`Provisional: the person reviews the design, its decisions and the result together. Until then its work is on ${o.branch || 'its branch'} alone, and no rule accepts it.${(o.first || []).length ? `\n\n${firstText(o.first, o.base || 'main', o.cards)}` : ''}`);
    if ((o.lacks || []).length) said.push(`Its branch took \`${o.base || 'main'}\` in, and left out what had come there: ${o.lacks.slice(0, 5).join('; ')}${o.lacks.length > 5 ? `; and ${o.lacks.length - 5} more` : ''}. With the yes it is gone from there.`);
    if ((o.returned || []).length) said.push(`It has the work of ${byId(o.returned.map((x) => `#${x}`).join(', '), o.cards)} in it, which went out of \`${o.branch}\` after a no. With the yes it goes into \`${o.base || 'main'}\`.`);
    if (!(ahead && branch) && card.state === 'build' && !processSteps.isStep(card.body) && bless.blessedPart(card.body, 'input') !== bless.blessedPart(body, 'input')) said.push('This hand-in changes the text the person blessed (the front matter or an input chapter): the edits of the card show how.');
    // What somebody wrote into the text while the work went on.
    const { gone: lines, back } = edited.lost(o.comments, body);
    for (const [ls, says] of [[lines, 'It lacks these lines, which somebody wrote into the text while the work went on'], [back, 'It has these lines again, which somebody took out while the work went on']]) {
      if (ls.length) said.push(`${says}:\n\n${ls.slice(0, 10).map((l) => `> ${l}`).join('\n')}${ls.length > 10 ? `\n> and ${ls.length - 10} more` : ''}`);
    }
    // The commit of the build that waits now: a yes is for this one (src/merge.js).
    steps.push(branch ? handedIn(n, said.join('\n\n'), ahead ? provisional.mark(o.first || []) : '') : comment(n, said.join('\n\n')));
    return { from: card.state, to: t.to, steps, branch };
  },

  // Provisional work that somebody merged into the shared branch by hand (src/node/provisional.js): a hand-in of the tool. o.read: its commit.
  'read in'(card, o) { return ACTS.push(card, { ...o, role: 'tool' }); },

  bless(card, o) { return answer(card, o.text ? 'bless-with-changes' : 'bless', 'bless', o); },
  'send back'(card, o) {
    if (!String(o.text || '').trim() && !Object.values(o.lines || {}).includes('send-back')) {
      throw refuse('a send back needs a reason', 'the text that says what to redo, or a line sent back', 'give the reason as text');
    }
    return answer(card, 'send-back', 'send back', o);
  },

  // The yes that the person typed in the chat (src/chat-yes.js has judged it). o.chat: { session, at }.
  'yes in the chat'(card, o) {
    unchanged(card, o);
    if (o.newest !== undefined && o.newest !== answers.last(o.comments)) throw refuse(`somebody wrote on #${card.number} since the question`, 'an issue as it was in the question', 'ask once more, with a new question of chat_yes');
    return answer(card, Object.keys(o.notes || {}).length ? 'bless-with-changes' : 'bless', 'yes in the chat', { ...o, by: 'session' });
  },
  // Their yes ends, before the merge. The yes to a design, of the person or of the rule: the design is open again, also where its result was sent back. Where
  // the result waits already, the next yes is for both. The yes to a result: it waits again. The branch and the text stay.
  // The word goes first: from it on nothing holds the text, no hand-in counts, and the merge lets nothing in. A move that broke off after it lacks its labels alone.
  'take back'(card, o) {
    const t = transition(card.state, 'take back', o.role), comments = o.comments || [], last = answers.newest(comments);
    if (o.role !== 'person' && !o.chat) throw refuse(`the yes on #${card.number} is a word of the person, not of ${o.role}`, 'their tap on the page, or their typed word (chat-yes)', 'ask them');
    const tab = card.state === 'done' ? 'output' : 'input', open = t.to === 'wait-input';
    const said = bless.takenBack(comments) && (open || last.tab === tab);
    if (!said && !(open ? bless.heldYes(comments, card.state) : merge.standingYes({ ...card, comments }))) throw refuse(`no yes ${open ? 'to its design' : 'of the person'} stands on #${card.number}`, open ? 'a design with a yes' : 'their own yes, on the page or in the chat', `node flow.html moves ${card.number} says where it stands`);
    const both = tab === 'output' && provisional.is(asked(card, o));
    const means = open ? `The design is open again, and waits for you again: change its text, then bless it or send it back. ${card.state === 'build' ? 'Whoever builds it now stops: their hand-in is refused. ' : ''}What is built already stays on its branch, and the next build goes on from there.`
      : tab === 'output' ? 'The result waits for you again, and nothing of it goes in.' : 'Nothing goes in. Your next yes is for the design and the result together.';
    const steps = said ? [] : [comment(card.number, bless.record({ tab, act: 'take-back', body: card.body, text: [o.text, means].filter(Boolean).join('\n\n'), both, by: o.chat ? 'session' : undefined, chat: o.chat }))];
    const add = open ? null : tab === 'input' ? labelOf('provisional') : again(card, o);
    steps.push(...relabel(card.number, [t.to === card.state ? null : labelOf(t.to), add], [...(t.to === card.state ? [] : stateLabels(card)), ...claimLabels(card)]));
    return { from: card.state, to: t.to, steps, act: 'take-back' };
  },

  // The work of a merged issue goes out again: an urgent issue for it, with the yes that the person's second tap is. Until that stands, it only waits for them.
  'take out'(card, o) {
    const t = transition('done', 'take out', o.role);
    if (card.open || !merge.standingYes({ ...card, state: 'done', comments: o.comments || [] })) throw refuse(`#${card.number} is ${card.open ? 'not merged yet' : 'closed without a yes of the person'}`, 'a merged result with their yes', card.open ? 'take the yes back: nothing of it goes in then' : 'write an issue by hand that says what goes out');
    const body = takeOut.body(card, o);
    mustHaveNoGaps(template.gaps(body, 'wait-input').concat(newGaps(body, o.role)), 'wait-input', 'issue');
    return { from: 'done', to: t.to, steps: [
      { method: 'POST', path: 'issues', body: { title: takeOut.title(card), body, labels: [...newLabels('work-item', 'wait-input'), labelOf('urgent')] }, save: 'new' },
      comment('{new.number}', bless.record({ tab: 'input', act: 'bless', body, text: `The person took their yes to #${card.number} back, and tapped a second time to take its work out.` })),
      ...relabel('{new.number}', [labelOf('input-blessed')], [labelOf('wait-input')])] };
  },

  park(card, o) { return mark(card, 'parked', o); },
  urgent(card, o) { return mark(card, 'urgent', o); },

  plan(card, o) {
    const t = transition(card.state, 'plan', o.role);
    const steps = relabel(card.number, [labelOf(t.to)], [labelOf(card.state)]);
    const m = issuesOf(o.milestone)[0];
    if (m) steps.push({ method: 'GET', path: `issues/${card.number}`, save: 'self' }, { method: 'POST', path: `${m}/dependencies/blocked_by`, body: { issue_id: from('self.id') } });
    return { from: card.state, to: t.to, steps };
  },
  // A design that waits for the person is dropped by an answer, with its record; a ready card just goes.
  backlog(card, o) {
    if (bless.TAB[card.state]) return answer(card, 'drop', 'backlog', o);
    const t = transition(card.state, 'backlog', o.role);
    return { from: card.state, to: t.to, steps: relabel(card.number, [labelOf(t.to)], [labelOf(card.state)]) };
  },

  'checks fail'(card, o) {
    const t = transition(card.state, 'checks fail', 'tool');
    const steps = relabel(card.number, [labelOf(t.to)], [labelOf(card.state), card.marks && card.marks.parked ? labelOf('parked') : null]);
    steps.push(comment(card.number, `Sent back by the tool: the card fails its own checks (SPEC R4.c).\n\n${(o.problems || []).map((p) => '- ' + p).join('\n')}\n`));
    return { from: card.state, to: t.to, steps };
  },
  // The merge by the tool (src/merge.js). An output that needs no yes of the person gets the tool's; each record says that
  // the tool wrote it.
  pass(card, o) {
    const t = transition(card.state, 'pass', 'tool');
    unchanged(card, o);
    if (provisional.is(asked(card, o))) throw refuse(`#${card.number} is provisional`, 'the yes of the person: no rule accepts it', 'nothing: it waits for them');
    return { from: card.state, to: t.to, steps: [byTool(card, 'bless', o.text, { stands: o.stands, reader: o.reader }), ...relabel(card.number, [labelOf(t.to)], gone(card, o))] };
  },
  // The yes of `stands`, the id of its comment, holds on: the tool took its own send-back back, or the words of that yes are settled.
  'yes stands'(card, o) {
    const t = transition(card.state, 'yes stands', 'tool');
    const got = merge.lastYes({ ...card, comments: o.comments });
    if (!got || got.yes.c.id !== o.stands || require('./engine.js').held(card)) throw refuse(`#${card.number} has changed since it was judged`, 'the yes that was asked about, with only the tool\'s answer since, and no worker at it', `node flow.html moves ${card.number} says where it stands`);
    return { from: card.state, to: t.to, steps: [byTool(card, 'bless', o.text, { stands: o.stands }), ...(t.to === card.state ? [] : relabel(card.number, [labelOf(t.to)], gone(card, o)))] };
  },
  merge(card, o) {
    const t = transition(card.state, 'merge', 'tool');
    if (provisional.unblessed(asked(card, o), answers.behind(asked(card, o).comments, answers.newest(asked(card, o).comments)))) throw refuse(`#${card.number} is provisional`, 'the yes of the person to its design and its result: nothing closes it before', 'nothing: it waits for them');
    return { from: card.state, to: t.to, steps: [comment(card.number, o.text), { method: 'PATCH', path: `issues/${card.number}`, body: { state: 'closed', state_reason: 'completed' } }] };
  },
  // A second agent found a design wrong or weak, and nobody would notice it: a worker's, with the remark.
  'look fails'(card, o) {
    const t = transition(card.state, 'look fails', 'tool');
    unchanged(card, o);
    return { from: card.state, to: t.to, steps: [byTool(card, 'send-back', o.text), ...relabel(card.number, [labelOf(t.to)], gone(card, o))] };
  },
  'merge fails'(card, o) {
    const t = transition(card.state, 'merge fails', 'tool');
    // After a yes: what the text said then, so that the yes may stand for what comes back (src/merge.js yesBefore).
    const rows = card.state === 'done' ? bless.rowsOf(card.body) : undefined;
    return { from: card.state, to: t.to, steps: [byTool(card, 'send-back', withWaiting(o.text, o.waiting), { rows, conflict: o.conflict }), ...relabel(card.number, [labelOf(t.to), again(card, o)], gone(card, o))] };
  },
  'merge waits'(card, o) {
    const t = transition(card.state, 'merge waits', 'tool');
    // `none`: it asks nothing, for the output is only judged anew.
    const text = `${o.none ? '' : merge.WAITS}${o.text}${o.detail ? `\n\n${o.detail}` : ''}${merge.headMark(o.head)}`;
    // A card that waits already keeps its label.
    return { from: card.state, to: t.to, steps: [comment(card.number, text), ...(t.to === card.state ? relabel(card.number, [], o.unmark ? [labelOf('with-person')] : []) : relabel(card.number, [labelOf(t.to), again(card, o)], gone(card, o)))] };
  },
  // A find that fits this card: one comment, which its next worker and the person read. Where nobody reads the card again before its
  // end, it would be lost.
  attach(card, o) {
    if (!String(o.text || '').trim()) throw refuse('the find has no text', 'what is wrong, where, and how it shows', 'write it into the file');
    if (!TAKES_FINDS.includes(card.state)) throw refuse(`#${card.number} is ${card.state || 'in no one state'} and takes no find: nobody reads it again from the start`, `a card in one of ${TAKES_FINDS.join(', ')}`, 'write a card of its own: node flow.html new work-item <file>');
    return { from: card.state, to: null, steps: [comment(card.number, `${answers.FIND}${o.role}:\n\n${require('./card.js').unmarked(String(o.text).trim())}`)] };
  },
  // A build that only a word of the person lets go on: the card is theirs again, with the question. What they read has not changed, so a bless is the yes to
  // what the worker proposes, and the build starts again with it.
  ask(card, o) {
    const t = transition(card.state, 'lease ends', 'tool', 'wait-input');
    if (card.marks.provisional) throw refuse(`#${card.number} is a provisional build, and the person has not read its design yet`, 'a build of a blessed design', 'decide it yourself, and write what you chose as a row of ### Choices: they read it with the result');
    if (!String(o.text || '').trim()) throw refuse('the question is empty', 'what you need to know, and what you propose', 'write both in at most three sentences');
    return { from: card.state, to: t.to, steps: [...relabel(card.number, [labelOf(t.to)], [labelOf(card.state), ...claimLabels(card)]), comment(card.number, `${merge.WAITS}${require('./card.js').unmarked(String(o.text).trim())}\n\nBless it, and the build goes on as proposed here. Send it back with a word for another way. The design is the one that you blessed.`)] };
  },
  // The end of a move that was cut short, where the person's answer proves it (src/engine.js provenMove): only what the answer
  // takes off goes.
  'end cut move'(card, o) {
    const t = require('./engine.js').provenMove({ ...card, comments: o.comments }, o.events);
    if (!t) throw refuse(`no answer of the person proves where #${card.number} goes`, 'their own answer to its text as it stands, and nothing newer', 'a person takes one of its two state labels off on GitHub');
    const old = def.states.find((s) => s.id === t.from).labels.filter((l) => card.labels.includes(l));
    return { from: t.from, to: t.to, steps: relabel(card.number, [], [card.marks.parked ? labelOf('parked') : null, card.marks.provisional && t.to === 'done' ? labelOf('provisional') : null, ...old]), answer: t.answer };
  },
  // The claim ends: the card goes back where it was claimed from, with the caller's note and the labels it adds.
  'lease ends'(card, o) {
    const { claimedLabels, guards } = require('./engine.js');
    const states = def.states.filter((s) => s.labels.some((l) => (card.labels || []).includes(l)));
    const claimed = states.find((s) => claimedLabels.has(s.labels[0]));
    // A change of state cut short leaves two state labels; the claimed one goes, and the other says where the card is.
    const other = states.find((s) => s !== claimed);
    let to = other ? other.id : card.state;
    let add = [];
    if (claimed && !other) {
      const as = { ...card, state: claimed.id, comments: o.comments, answer: answers.newest(o.comments) };
      to = movesFrom(claimed.id).find((t) => t.act === 'lease ends' && !(t.guard && guards[t.guard](as))).to;
      add = [labelOf(to)];
    }
    const steps = relabel(card.number, [...add, ...(o.add || [])], [claimed ? claimed.labels[0] : null, ...claimLabels(card), card.marks.provisional && to !== 'sent-back' ? labelOf('provisional') : null]);
    steps.push(comment(card.number, claimed && other ? `${o.note}\n\nThe card had moved on before that: it is ${to}, not back in its queue.` : o.note));
    return { from: card.state, to, steps };
  },
};

const asked = (card, o) => ({ ...card, comments: o.comments || card.comments });
// The yes to a provisional output ends with that output: the next one covers the design and its decisions again.
const again = (card, o) => (!card.marks.provisional && provisional.is(asked(card, o)) ? labelOf('provisional') : null);
// Every label of the state a card is in: an older card may have an older name of it.
const stateLabels = (card) => def.states.find((s) => s.id === card.state).labels.filter((l) => card.labels.includes(l));
// What a move of the tool takes off: the state, and its own mark with-person (`unmark`), which has had its answer.
const gone = (card, o) => stateLabels(card).concat(o.unmark ? [labelOf('with-person')] : []);
const byTool = (card, act, text, more = {}) => comment(card.number, bless.record({ tab: bless.TAB[card.state] || 'output', act, by: 'tool', body: card.body, text, ...more }));

// The reason of a result that goes back, with the open issues that wait for it (F57.i): they stand still until it is done.
const withWaiting = (text, waiting) => [String(text || '').trim(), waiting && waiting.length ? `Built on it, and waiting: ${waiting.join(', ')}.` : ''].filter(Boolean).join('\n\n');

// A person's answer: the comment is the record; the labels follow it.
function answer(card, act, move, o) {
  const tab = bless.TAB[card.state];
  const t = transition(card.state, move, o.role);
  const n = card.number;
  const steps = [comment(n, bless.record({ tab, act, body: card.body, text: act === 'send-back' ? withWaiting(o.text, o.waiting) : o.text, lines: o.lines, notes: o.notes, forwards: o.forwards, by: o.by, chat: o.chat, number: n, both: card.marks && card.marks.provisional, built: act === 'send-back' ? o.built : null }))];
  // The label by which the card waits goes last: while it stands, something is left to do.
  steps.push(...relabel(n, [labelOf(t.to)], [card.marks && card.marks.parked ? labelOf('parked') : null, card.marks && card.marks.provisional && t.to === 'done' ? labelOf('provisional') : null, labelOf(card.state)]));
  return { from: card.state, to: t.to, steps, act };
}

// A mark on or off: who may set it and where, from flow.json's marks.
function mark(card, id, o) {
  const m = (def.marks || {})[id];
  if (!m) throw refuse(`flow.json has no mark "${id}"`, `one of ${Object.keys(def.marks || {}).join(', ')}`, 'name one of them');
  if (!m.by.includes(o.role)) {
    throw refuse(`${id} is a mark of ${m.by.join(', ')}, not of ${o.role || 'nobody named'}`, `it from ${m.by.join(', ')} (SPEC R5.a)`,
      'a person sets it, in the page or with --as person');
  }
  if (!o.off && m.on && !m.on.includes(card.state)) {
    throw refuse(`#${card.number} is ${card.state || 'in no state'}; ${id} goes only on a card that waits for a person`,
      `a card in ${m.on.join(' or ')} (SPEC R5.b)`, 'answer it instead: bless or send back, or wait until it waits for you');
  }
  const label = labelOf(id);
  const steps = o.off ? relabel(card.number, [], [label]) : relabel(card.number, [label], []);
  return { from: card.state, to: card.state, steps, mark: id, on: !o.off };
}

// The card in the state the act starts from: a move that was cut between its two labels goes on from the first one.
function standing(card, act) {
  if (card.state || card.kind !== 'card' || !ACTS_OF_MOVES.has(act)) return card;
  const engine = require('./engine.js');
  const t = engine.cutMoves(card).find((x) => x.act === act);
  if (t) return { ...card, state: t.from, cut: true };
  throw refuse(`#${card.number} is in two states, ${def.states.filter((s) => s.labels.some((l) => card.labels.includes(l))).map((s) => s.id).join(' and ')}: a move was cut short`, 'a card in one state', engine.cutText(card));
}
// What is left to do of a move whose word is written already: { to, steps }. Its labels come after the word, and it may have been cut before or between them.
// Where anybody wrote since, or the issue has moved on, nothing is left.
function leftOf(card, act) {
  const at = standing(card, act), r = answers.newest(card.comments), back = act === 'take back';
  const waits = back ? at.state !== 'wait-input' && (at.state !== 'wait-output' || (r.tab === 'input' && !card.marks.provisional)) : bless.TAB[at.state] === r.tab;
  if (!at.cut && !(waits && answers.last(card.comments) === r.c.id)) return { to: card.state, steps: [] };
  const { to, steps: all } = ACTS[act](at, { role: 'dispatcher', chat: r.chat, comments: card.comments });
  return { to, steps: all.filter((s) => !s.path.endsWith('/comments')) };
}
// The moves; an act of the tool alone finds its state itself.
const ACTS_OF_MOVES = new Set(def.transitions.filter((t) => !t.by.every((r) => r === 'tool')).map((t) => t.act));

function steps(card, act, opts = {}) {
  const f = ACTS[act];
  if (!f) throw refuse(`no act "${act}"`, `one of ${Object.keys(ACTS).join(', ')}`, 'node flow.html help');
  if (!['create', 'take out'].includes(act) && (!card || card.open === false)) throw refuse(`#${card && card.number} is closed`, 'an open card', 'reopen it first, or pick another card');
  return f(act === 'create' ? card : standing(card, act), opts);
}

// ---------- running the steps ----------

function pick(results, ref) {
  const [name, ...path] = ref.split('.');
  let v = results[name];
  for (const p of path) v = v == null ? v : v[p];
  if (v == null) throw new Error(`the step's value ${ref} is not there: an earlier step did not answer it; remedy: run the act again`);
  return v;
}
const fillPath = (path, results) => path.replace(/\{([a-z][\w]*(\.[\w]+)+)\}/gi, (m, ref) => String(pick(results, ref)));
function fill(x, results) {
  if (x instanceof From) return pick(results, x.ref);
  if (x instanceof Made) return x.make(results);
  if (x instanceof Text) try { return x.parts.map((p) => fill(p, results)).join(''); } catch (e) { return ''; }
  if (Array.isArray(x)) return x.map((y) => fill(y, results));
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, fill(v, results)]));
  return x;
}

// Runs the steps in order. request(method, path, body) answers the parsed JSON, or throws an Error with .status. A step with `ask` asks
// more than one question: ask(request) gives its answer.
// seed: answers known before the first step, such as { repo: { owner, name } }.
async function perform(list, request, seed) {
  const results = Object.assign({}, seed);
  for (const s of list) {
    if (s.unless && s.unless(results)) continue;
    let answer;
    try {
      answer = s.ask ? await s.ask(request) : await request(s.method, fillPath(s.path, results), s.body === undefined ? undefined : fill(s.body, results));
    } catch (e) {
      if (!(s.ok404 && e.status === 404)) {
        // A new card is there from its first step on: written again, it would be there twice.
        if (results.new) e.message += `\n#${results.new.number} is written, and this link of it is not (${s.method} ${fillPath(s.path, results)}); remedy: do not write it again, add the link on GitHub`;
        if (!s.or || !s.or.when.test(e.message)) throw e;
        answer = s.or.answer;
      }
    }
    if (s.save) results[s.save] = answer;
    // `stop`: why the act ends here, or nothing.
    const why = s.stop && s.stop(results);
    if (why) throw why;
  }
  return results;
}

module.exports = { leftOf, relabel, noWork, firstText, steps, perform, handInGaps, ofRecords, refusals, newGaps, transition, movesFrom, cardOf, labelOf, unlabel, idOf, branchOf, ACTS };
