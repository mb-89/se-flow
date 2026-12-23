// The streams (SPEC R2.e): the lines of issues that run beside each other, how much each has left, and when it probably ends.
// The time comes from the issues that were finished lately, so it holds the days on which an issue waited, too. Shared by the
// page and node: it opens no file, asks nothing, writes nothing, and the caller gives the time.
//
//   project({ plan, issues, file, workers, finished, deadline, now }) -> { iteration, unplanned, each, from, count, deadline, note,
//     streams: [{ id, title, left, finished, end, spare, held: [{ ref, why }], waits: [{ ref, for, stream }], issues: [{ ref, state, round, end }] }],
//     refused: [{ ref, stream, cause, expectation, remedy }] }
//   `end` is a day like 2027-01-14, or null; `spare` is in days, below zero when late, null without a deadline.
//   `unplanned`: how many open issues are in no iteration, where others are in one.
'use strict';
const def = require('./definition.js');
const engine = require('./engine.js');
const B = require('./body.js');
const ORDER = require('./order.js');

const DAY = 86400000;
const DAYS = 14;
const ENOUGH = 3;
const ITER = 'se:iter-';
const NONE = 'In no stream';
const doneState = def.states.find((s) => s.closed).id;

// ---------- The iteration ----------

// The numbers of the iterations that labels name.
const iterationsOf = (labels) => labels.filter((l) => l.startsWith(ITER) && /^\d+$/.test(l.slice(ITER.length))).map((l) => Number(l.slice(ITER.length)));

const homeCards = (plan) => [...plan.cards.values()].filter((c) => c.kind === 'card' && c.open && c.repo === plan.home);

// The current iteration: the newest one of an open issue that is not parked; without such labels the current milestone of the
// plan; else none, and each issue is in. { name, holds(card), other(card): it is in another one }.
function current(plan) {
  const its = homeCards(plan).filter((c) => !c.marks.parked).flatMap((c) => iterationsOf(c.labels));
  if (its.length) {
    const n = Math.max(...its);
    const holds = (c) => iterationsOf(c.labels).includes(n);
    return { name: `iteration ${n}`, holds, other: (c) => !holds(c) && iterationsOf(c.labels).length > 0 };
  }
  const m = plan.current;
  if (m) return { name: plan.card(m).title, holds: (c) => c.milestone === m, other: (c) => c.milestone !== m && !!c.milestone };
  return { name: null, holds: () => true, other: () => false };
}

// ---------- The streams ----------

const elementOf = (c) => String(B.front(c.body).fields.element || '').trim();
const key = (text) => String(text).trim().toLowerCase();

// The streams of the project's file, as { list: [{ id, title }], of(card) -> id or null }. Without a file each group of an issue is one.
function streamsOf(file, issues) {
  if (!file) {
    const ids = [...new Set(issues.map(ORDER.groupOf).filter(Boolean))].sort(ORDER.natural);
    return { list: ids.map((id) => ({ id, title: id })), of: (c) => ORDER.groupOf(c) || null };
  }
  const isMap = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  if (!isMap(file.streams)) throw new Error('the file of the streams has no map "streams"; expected streams: { S1: { title: Base, elements: [Hub, Log] } }; remedy: write it so (the setting streams names the file)');
  const by = new Map();
  const list = Object.entries(file.streams).map(([id, s]) => {
    if (!isMap(s) || !Array.isArray(s.elements)) throw new Error(`the stream ${id} has no list "elements"; expected ${id}: { title: Base, elements: [Hub, Log] }; remedy: name its elements`);
    for (const e of s.elements) {
      if (by.has(key(e)) && by.get(key(e)) !== id) throw new Error(`the element "${e}" is in the streams ${by.get(key(e))} and ${id}; expected each element in one; remedy: take it out of one of them`);
      by.set(key(e), id);
    }
    return { id, title: String(s.title || id) };
  });
  return { list, of: (c) => by.get(key(elementOf(c))) || null };
}

// ---------- The measured time ----------

// What was finished in the last days, from the issues that GitHub lists as closed: { issues, days }. Closed as not planned, or as a
// duplicate, is no finished work. The days are fewer where the oldest of these issues is younger, and one at least.
function finished(issues, now) {
  const done = issues.filter((i) => i.state === 'closed' && !i.pull_request && (i.state_reason || 'completed') === 'completed'
    && Date.parse(i.closed_at) > now - DAYS * DAY && Date.parse(i.closed_at) <= now);
  const oldest = Math.min(...done.map((i) => Date.parse(i.created_at)));
  return { issues: done, days: done.length ? Math.max(1, Math.min(DAYS, (now - oldest) / DAY)) : DAYS };
}

// ---------- The schedule ----------

// The issues in rounds of at most `workers`: what a worker has now first, then what is urgent, then what most others wait for, then the
// plan order; an issue stands after each of its blockers. { rounds: [[ref]], held: [{ ref, why }] }: held is what gets no round.
function schedule(plan, issues, workers) {
  const facts = new Map(issues.map((c) => [c.ref, {
    now: engine.held(c) ? 0 : 1, urgent: plan.urgent(c.ref) ? 0 : 1, behind: -plan.behind(c.ref).length, plan: ORDER.planOf(c, plan.places.indexOf(c.repo)),
  }]));
  const first = (a, b) => { const [x, y] = [facts.get(a), facts.get(b)]; return x.now - y.now || x.urgent - y.urgent || x.behind - y.behind || ORDER.byPlan(x.plan, y.plan); };
  const parked = (r) => plan.card(r).marks.parked;
  let left = [...facts.keys()].sort(first);
  const rounds = [];
  const placed = new Set();
  for (;;) {
    const round = left.filter((r) => !parked(r) && plan.blockers(r).every((b) => placed.has(b))).slice(0, Math.max(1, Math.floor(workers)));
    if (!round.length) break;
    for (const r of round) placed.add(r);
    left = left.filter((r) => !placed.has(r));
    rounds.push(round);
  }
  // In a cycle: it waits for itself through others that have no round either.
  const waitsOn = (r) => plan.blockers(r).filter((b) => left.includes(b));
  const circle = (r) => { const all = ORDER.path(waitsOn(r), waitsOn); return all.has(r) ? left.filter((b) => all.has(b) && ORDER.path(waitsOn(b), waitsOn).has(r)) : null; };
  const outside = (b) => {
    const c = plan.card(b);
    if (!c || c.repo !== plan.home) return 'is in another repository';
    if (c.kind === 'milestone') return 'is an open gate';
    return c.kind !== 'card' ? 'is no issue of the flow' : c.state === 'backlog' ? 'is in the backlog' : 'is not in this iteration';
  };
  const why = (r) => {
    if (parked(r)) return 'you parked it';
    const c = circle(r);
    if (c) return `it waits for itself: ${c.map(plan.short).join(', ')} wait for each other`;
    const b = plan.blockers(r).find((x) => !facts.has(x));
    if (b) return `it waits for ${plan.short(b)}, which ${outside(b)}`;
    return `it waits for ${plan.short(waitsOn(r)[0])}, which is held too`;
  };
  return { rounds, held: left.map((ref) => ({ ref, why: why(ref) })) };
}

// Why an issue of a stream leaves its iteration, or null: it waits, directly or through others, for an open gate (a milestone), or for
// an open issue of another iteration.
function crossing(plan, issue, it = current(plan)) {
  for (const r of plan.upstream(issue.ref)) {
    const c = plan.card(r);
    if (!c || c.repo !== plan.home) continue;
    const what = c.kind === 'milestone' ? 'the open gate' : it.other(c) ? 'an issue of another iteration,' : '';
    if (what) {
      return {
        cause: `${plan.short(issue.ref)} waits for ${what} ${plan.short(r)} ${c.title}`, expectation: 'a stream that stays inside one iteration and crosses no gate',
        remedy: 'take the link away, or plan the issue for the next iteration',
      };
    }
  }
  return null;
}

// ---------- The days ----------

const two = (n) => String(n).padStart(2, '0');
const dayOf = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
// The day that many days from now, by the calendar of this machine: a day on which the clocks change is a day too.
function dayAfter(now, days) {
  const d = new Date(now);
  d.setDate(d.getDate() + Math.floor(days));
  return dayOf(new Date(d.getTime() + (days - Math.floor(days)) * DAY));
}
const number = (day) => Date.parse(`${day}T00:00:00Z`) / DAY;
const isDay = (text) => /^\d{4}-\d\d-\d\d$/.test(text) && !Number.isNaN(number(text)) && new Date(number(text) * DAY).toISOString().startsWith(text);

// ---------- The answer ----------

function project({ plan, issues, file, workers, finished: done, deadline, now }) {
  const it = current(plan);
  const open = (issues || homeCards(plan)).filter((c) => c.state !== 'backlog' && c.state !== doneState);
  const mine = open.filter(it.holds);
  const { list, of } = streamsOf(file, mine);
  const refused = [];
  const left = mine.filter((c) => {
    const why = of(c) && crossing(plan, c, it);
    if (why) refused.push({ ref: c.ref, stream: of(c), ...why });
    return !why;
  });
  const { rounds, held } = schedule(plan, left, workers);
  const roundOf = new Map(rounds.flatMap((refs, i) => refs.map((r) => [r, i + 1])));
  const whyHeld = new Map(held.map((h) => [h.ref, h]));

  const count = done.issues.length;
  const each = count < ENOUGH ? null : (workers * done.days) / count;
  const note = [];
  if (each == null) note.push(`Too few finished issues for a date: ${count} of ${ENOUGH}.`);
  const wanted = String(deadline == null ? '' : deadline).trim();
  const until = isDay(wanted) ? wanted : null;
  if (wanted && !until) note.push(`The deadline is "${wanted}"; expected a day like 2027-03-01; remedy: write it so (the setting deadline, or SE's plan.deadline).`);

  const endOf = (round) => (round === 0 ? dayAfter(now, 0) : round == null || each == null ? null : dayAfter(now, round * each));
  const stream = ({ id, title }) => {
    const its = left.filter((c) => of(c) === id);
    const out = its.filter((c) => whyHeld.has(c.ref));
    const last = its.length && its.length === out.length ? null : Math.max(0, ...its.map((c) => roundOf.get(c.ref) || 0));
    const end = endOf(last);
    return {
      id, title, left: its.length, finished: done.issues.filter((i) => of(i) === id).length, end,
      spare: end && until ? number(until) - number(end) : null,
      held: out.map((c) => whyHeld.get(c.ref)),
      waits: its.filter((c) => roundOf.has(c.ref)).flatMap((c) => plan.blockers(c.ref).filter((b) => of(plan.card(b)) !== id).map((b) => ({ ref: c.ref, for: b, stream: of(plan.card(b)) }))),
      issues: its.map((c) => ({ ref: c.ref, state: c.state, round: roundOf.get(c.ref) || null, end: endOf(roundOf.get(c.ref)) }))
        .sort((a, b) => (a.round || Number.MAX_VALUE) - (b.round || Number.MAX_VALUE)),
    };
  };
  const rest = stream({ id: null, title: NONE });
  return {
    iteration: it.name, unplanned: open.filter((c) => !it.holds(c) && !it.other(c)).length,
    each, from: dayAfter(now, -done.days), count, deadline: until, note: note.join(' '),
    streams: list.map(stream).concat(rest.left ? [rest] : []), refused,
  };
}

// ---------- The green points ----------

// The goals that the project's file names: points: [{ name, needs: [ids] }], each { name, state, left, due, needs: [{ id, ref }] }.
// `result`: the answer above; `cards`: the open ones; `check`: how the project's check stands on the main branch, 'green', 'red', or a word
// why it is not known. A point is not reached while an issue that it needs is open; then the check colours it. `ref` is null for an ID
// that no open issue has: finished, or never there.
function pointsOf({ file, result, cards, check }) {
  const list = (file && file.points) || [];
  if (!Array.isArray(list) || list.some((p) => !p || !p.name || !Array.isArray(p.needs))) {
    throw new Error('the file of the streams has points in another form; expected points: [{ name: Story 12, needs: [PL1.4, PG7] }]; remedy: write them so');
  }
  const open = new Map(cards.filter((c) => c.kind === 'card' && c.open).map((c) => [ORDER.packageId(c), c.ref]));
  const end = new Map(result.streams.flatMap((s) => s.issues.map((i) => [i.ref, i.end])));
  return list.map(({ name, needs }) => {
    const all = needs.map((id) => ({ id: String(id), ref: open.get(String(id)) || null }));
    const left = all.filter((n) => n.ref), days = left.map((n) => end.get(n.ref) || null);
    return { name: String(name), state: left.length ? 'not reached' : check, left: left.length, due: left.length && days.every(Boolean) ? days.sort().pop() : null, needs: all };
  });
}

module.exports = { pointsOf, ITER, DAYS, iterationsOf, finished, schedule, crossing, project };
