// The order of the page: the waiting cards stand in the one order of what waits for the person (src/order.js, SPEC R3.e), the
// work in the order in which workers get it (src/pull.js, R3.c), the plan in plan order. Pure functions of the issues the
// page holds, each with its repository in i._repo.
'use strict';
const O = require('../order.js');
const CARD = require('../card.js');
const PLAN = require('../plan.js');
const PULL = require('../pull.js');

// Plan order over repositories: the order of the setting, then package id, then number.
const planCmp = (list) => (a, b) => O.byPlan(O.planOf(a, list.indexOf(a._repo)), O.planOf(b, list.indexOf(b._repo)));
// ctx: { repos: the repositories in the order of the setting, parked(issue), urgent(issue): on the path to an urgent card }.
const reviewOrder = (cards, ctx) => O.sort(cards, (i) => O.ofIssue(i, ctx));

// The issues as the commands read them. The plan is built on them, so each is made again only where something it is made
// of has changed. ctx: { labels(issue), blockers(issue): the keys of its open ones, comments(issue) }.
function cardsOf({ labels, blockers, comments }) {
  const made = new WeakMap();      // issue -> { parts, card }
  return (i) => {
    const more = { repo: i._repo, blockedBy: blockers(i) || [], comments: comments(i) }, names = labels(i);
    const parts = [names.join('\n'), more.blockedBy.join(' '), more.comments], was = made.get(i);
    if (was && was.parts.every((x, n) => x === parts[n])) return was.card;
    const card = CARD.fromIssue({ ...i, labels: names }, more);
    made.set(i, { parts, card });
    return card;
  };
}
// The plan of the cards with a repository as its home. The last one stands while they are the same. A plan writes into its cards,
// so each gets cards of its own.
function planner() {
  const last = new Map();          // home -> { key, plan }
  return (cards, home) => {
    const was = last.get(home);
    if (was && was.key.length === cards.length && cards.every((x, n) => x === was.key[n])) return was.plan;
    const plan = PLAN.build(cards.map((c) => ({ ...c })), { repo: home });
    last.set(home, { key: cards, plan });
    return plan;
  };
}
// The refs in the order in which a worker gets them: first what `pull` gives now, then the new designs that wait until
// fewer cards wait for the person (R6.d). `cards`: every open card and milestone. The last answer stands while they are the same.
function workOrder(planOf = planner()) {
  let last = { key: [], refs: [] };
  return (cards, settings, home) => {
    const key = [settings, home, ...cards];
    if (key.length === last.key.length && key.every((x, n) => x === last.key[n])) return last.refs;
    const plan = planOf(cards, home);
    const refs = [false, true].flatMap((lift) => PULL.order({ plan, settings, role: 'agent', lift }).order.map((x) => x.card.ref));
    last = { key, refs: [...new Set(refs)] };
    return last.refs;
  };
}

module.exports = { packageId: O.packageId, groupOf: O.groupOf, natural: O.natural, path: O.path, ranked: O.ranked, planCmp, reviewOrder, cardsOf, planner, workOrder };
