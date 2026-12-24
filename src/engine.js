// The engine (SPEC R1.a–c): every act looks up its transition in flow.json. A move the definition does not list is
// refused, and the refusal names the moves that are listed. Each guard flow.json names is one function in `guards`.
// Shared: runs in node and in the browser. The engine decides; writers and the runner (A4) apply.
const def = require('./definition.js');
const card = require('./card.js');
const B = require('./body.js');
const bless = require('./template/bless.js');
const merge = require('./merge.js');
const steps = require('./steps.js');
const answers = require('./answers.js');
const trivial = require('./template/trivial.js');
const provisional = require('./provisional.js');

// The transitions, one per source state ("from" may be a list).
const transitions = def.transitions.flatMap((t) => [].concat(t.from).map((from) => Object.assign({}, t, { from })));

// The phase a card sent back returns to: the newest answer's tab when its comments are read (SE's rework_of),
// else the body: one with an Implementation chapter goes back to the build.
function reworkPhase(c) {
  if (c.answer && c.answer.act === 'send-back') return c.answer.tab === 'output' ? 'build' : 'design';
  return steps.isStep(c.body) || B.chapter(c.body, 'Implementation') ? 'build' : 'design';
}

// The phase that a worker does next: a step has no design.
const phaseOf = (c) => ({ ready: steps.isStep(c.body) ? 'build' : 'design', 'input-blessed': 'build', 'sent-back': reworkPhase(c) }[c.state] || null);
// Whether a claimed card was sent back before its claim. A design that was sent back and repaired waits again, and a build ahead of its
// yes (SPEC R5.y) came from there.
const sentBack = (c) => !!c.answer && c.answer.act === 'send-back' && (c.state !== 'build' || c.answer.tab === 'output');

// Whether a card is linked into a plan: a milestone or another card depends on it.
const linked = (c, ctx) => (ctx && ctx.planLinked != null ? !!ctx.planLinked : c.milestone != null || (c.blocking || []).length > 0);

// A check a writer gives: (card, target) -> [problems]. `fits` defaults to the template's gaps of the target state
// (src/template/index.js, on src/template/checks.js).
function checked(ctx, name, c, target) {
  let fn = ctx && ctx[name];
  if (typeof fn !== 'function' && name === 'fits') fn = (x, to) => require('./template/index.js').gaps(x.body, to, { comments: x.comments || null });
  if (typeof fn !== 'function') return `the check "${name}" is not given; remedy: run the act through the command that checks it (push)`;
  const problems = fn(c, target) || [];
  return problems.length ? problems.join('; ') : null;
}

// Each guard of flow.json: (card, ctx) -> null when it holds, else why not.
const guards = {
  'no plan link': (c, ctx) => (linked(c, ctx) ? 'it is linked into a plan' : null),
  'linked into a plan': (c, ctx) => (linked(c, ctx) ? null : 'it is linked into no plan; remedy: link it into a milestone or a card, or create it into the backlog'),
  'a step of the process': (c) => (c && steps.isStep(c.body) ? null : 'it is no step of the process; remedy: write `template: step` for one'),
  'a step with its result': (c) => (c && steps.hasResult(c.body) ? null : 'it is no step of the process with the chapter Result'),
  'a step before its result': (c) => (c && steps.isStep(c.body) && !steps.hasResult(c.body) ? null : 'it is no step of the process that is still to do'),
  // An agent's own find: the mark of the card, by the template's rule (src/template/trivial.js).
  'trivial, with its reason': (c) => (c && trivial.isTrivial(c.body) && !trivial.gaps(c.body).length ? null : 'it is not marked trivial with its reason'),
  // The pick rule is pull's filters; pull checks them (src/pull.js), and an act with a ctx.pick answer uses it.
  'pick rule': (c, ctx) => {
    if (!ctx || !ctx.plan) return null;
    const held = require('./pull.js').held(c, Object.assign({ queue: 'work' }, ctx));
    return held ? held.why : null;
  },
  'design fits': (c, ctx) => checked(ctx, 'fits', c, 'wait-input'),
  'from the design': (c) => (reworkPhase(c) === 'design' ? null : 'it was sent back from the build'),
  'from the build': (c) => (reworkPhase(c) === 'build' ? null : 'it was sent back from the design'),
  // A claim that ends puts the card back where it was claimed from: the newest answer says so.
  'it was sent back': (c) => (sentBack(c) ? null : 'the newest answer is no send back'),
  'nobody has blessed its design': (c) => (c.marks.provisional && c.comments && !/^bless/.test((c.answer || {}).act) ? null : 'its design has a yes'),
  // A build that does not wait for the yes to its design (SPEC R5.y).
  // A design that came back with a question of its worker is built by nobody before the answer; where its comments are not read, the round and the claim read them.
  'the setting provisional lets it': (c, ctx) => provisional.off(c, ctx && ctx.settings && ctx.settings.provisional) || require('./merge.js').openQuestion(c.comments) || null,
  // Git knows it, and no card does.
  'its work was merged by hand': () => 'only node flow.html provisional finds such work',
  'bless fits body': (c) => {
    if (!c.comments) return 'its comments are not read, so its bless is not known; remedy: read the card with its comments';
    return bless.standsFor(c.body, c.answer) ? null : 'no bless comment fits its body as it stands; remedy: the person blesses the body again';
  },
  'output fits, checks pass': (c, ctx) => checked(ctx, 'fits', c, 'wait-output') || checked(ctx, 'checksPass', c, 'wait-output'),
  'needs no person': (c) => (c.comments ? merge.judge(c).why || null : 'its comments are not read; remedy: read the card with its comments'),
  'nobody would notice it, and it serves something': (c, ctx) => (c.comments ? require('./design-rule.js').judge(c, ctx || {}).why || null : 'its comments are not read; remedy: read the card with its comments'),
  'a second agent found it weak': (c, ctx) => (c.comments && require('./design-rule.js').judge(c, ctx || {}).to === 'fix' ? null : 'no second agent found it wrong or weak'),
  'only the tool answered since the yes': (c) => (merge.lastYes(c) ? null : 'no yes to the output covers its text, or a person or a hand-in came since'),
  'a rework is left': (c) => (merge.tries(c.comments) < merge.TRIES ? null : `the tool sent it back ${merge.tries(c.comments)} times: the person says how it goes on`),
  // Only who makes the change knows it (src/travel.js); the card alone does not say.
  'something it rests on changed': (c, ctx) => (ctx && ctx.changed ? null : 'nobody said that something it rests on changed'),
  // Holds when the card's own checks fail (SPEC R4.c): ctx.checks gives its problems.
  // Without ctx.checks, the checks of the card in its state.
  'its own checks fail': (c, ctx) => {
    const fn = (ctx && ctx.checks) || ((x) => require('./template/checks.js').problems(x, x.comments || null));
    return (fn(c) || []).length ? null : 'its own checks pass';
  },
};

function guardOf(t) {
  if (!t.guard) return () => null;
  const g = guards[t.guard];
  if (!g) throw new Error(`flow.json names the guard "${t.guard}" and the engine has no function for it; remedy: add it to src/engine.js guards`);
  return g;
}

const describe = (t) => `${t.act} (${t.from} -> ${t.to}, by ${t.by.join(', ')}${t.guard ? `; guard: ${t.guard}` : ''})`;

// The transitions from where a card stands; a merged card, which is closed, has none.
const listed = (c) => (c && !c.open ? [] : transitions.filter((t) => t.from === (c ? c.state : 'new')));

// The moves from a card's state: each listed transition, whether `role` may make it, and whether its guard holds.
function moves(c, role, ctx) {
  return listed(c).map((t) => {
    const why = guardOf(t)(c || {}, ctx);
    return {
      act: t.act, from: t.from, to: t.to, by: t.by.slice(), guard: t.guard || null, git: t.git || null,
      reserved: !!t.reserved,
      mayMake: role ? t.by.includes(role) : null,
      holds: why == null,
      why: why || null,
    };
  });
}

function refuse(cause, expected, remedy) {
  return new Error(`${cause}; expected ${expected}; remedy: ${remedy}`);
}

// One act: the target state, or a refusal (SPEC R1.b). `ctx` carries what guards need: the plan, the settings, the
// checks of writers.
function act(c, actName, role, ctx) {
  const from = c ? c.state : 'new';
  const here = listed(c);
  const names = here.map(describe);
  const name = c ? `#${c.number}` : 'a new card';
  if (from == null) {
    throw refuse(`${name} is in no state: its labels name ${c.labels.filter((l) => def.states.some((s) => s.labels.includes(l))).join(' and ')}`,
      'one state label', 'a person keeps one state label on it');
  }
  const same = here.filter((t) => t.act === actName);
  if (!same.length) {
    throw refuse(`${name} is ${from}, and flow.json lists no move "${actName}" from there`,
      names.length ? `one of the listed moves: ${names.join('; ')}` : 'none: it is at the end', `node flow.html moves ${c ? c.number : ''}`.trim());
  }
  const mine = same.filter((t) => t.by.includes(role));
  if (!mine.length) {
    throw refuse(`${name}: the move "${actName}" from ${from} is not the ${role}'s`, `a role of ${[...new Set(same.flatMap((t) => t.by))].join(', ')}`,
      'ask one of them; the listed moves are ' + names.join('; '));
  }
  const why = [];
  for (const t of mine) {
    const w = guardOf(t)(c || {}, ctx);
    if (w == null) return { act: t.act, from, to: t.to, by: role, guard: t.guard || null, git: t.git || null };
    why.push(`${t.to}: ${t.guard}: ${w}`);
  }
  throw refuse(`${name}: no guard of "${actName}" from ${from} holds (${why.join('; ')})`, 'a guard that holds', 'fix what the guard names, then act again');
}

// The states a claim holds a card in, and whether a card is claimed (SPEC R3.f): it is in one of them, or it has the
// claim label, or a change of its state was cut short and one of its two state labels is a claimed one.
const claimedStates = new Set(transitions.filter((t) => t.act === 'lease ends').map((t) => t.from));
const claimedLabels = new Set([...claimedStates].map(card.labelOf));
const held = (c) => c.claimed || c.labels.some((l) => claimedLabels.has(l));
// Whether a claim is so old, with no change of its card, that somebody must look whether its owner still lives.
const silent = (c, settings, now) => now - (Date.parse(c.updatedAt) || 0) > settings.claim_silent_min * 60000;

// A card in two states: a move writes its new label, then takes the old one off, and it was cut short in between. The
// moves from one of the two states to the other, that somebody makes; the same move again ends it.
function cutMoves(c) {
  const both = def.states.filter((s) => s.labels.some((l) => c.labels.includes(l))).map((s) => s.id);
  return transitions.filter((t) => t.from !== t.to && both.includes(t.from) && both.includes(t.to) && !t.by.every((r) => r === 'tool'));
}
// The cut move of a card that the person's own answer proves, or null (SPEC R5.l): they wrote it, no session and no tool; it
// is of the text as it stands; and nobody whose word counts has written since, but for a find. `events`: the label events of the card. The old
// label is older than the answer, and the new one came with it: else somebody set a label by hand, and that speaks against it.
function provenMove(c, events) {
  const a = c.open && c.kind === 'card' && !c.state ? answers.newest(c.comments) : null;
  if (!a || a.by || a.integrator || a.c.performed_via_github_app || (a.c.user || {}).type === 'Bot' || !bless.fits(c.body, a)) return null;
  if (c.comments.slice(c.comments.indexOf(a.c) + 1).some((x) => answers.trusted(x) && !answers.isFind(x))) return null;
  if (def.states.filter((s) => s.labels.some((l) => c.labels.includes(l))).length !== 2) return null;
  const t = cutMoves(c).find((x) => x.by.includes('person') && bless.TAB[x.from] === a.tab && x.act === { bless: 'bless', 'bless-with-changes': 'bless', 'send-back': 'send back' }[a.act]);
  return t && card.setAt(events, t.from) <= a.c.created_at && card.setAt(events, t.to) >= a.c.created_at ? { ...t, answer: a } : null;
}
const cutText = (c) => {
  const acts = [...new Set(cutMoves(c).map((t) => t.act))];
  return `${acts.length ? `run it again (${acts.join(' or ')}), or ` : ''}take one of the labels off on GitHub`;
};

module.exports = { refuse, transitions, guards, moves, act, cutMoves, provenMove, cutText, held, silent, sentBack, phaseOf, reworkPhase, claimedStates, claimedLabels };
