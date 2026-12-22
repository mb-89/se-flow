// The order of the page: the waiting cards stand in the one order of what waits for the person (src/order.js, SPEC R3.e), the
// plan in plan order. Pure functions of the issues the page holds, each with its repository in i._repo.
'use strict';
const O = require('../order.js');

// Plan order over repositories: the order of the setting, then package id, then number.
const planCmp = (list) => (a, b) => O.byPlan(O.planOf(a, list.indexOf(a._repo)), O.planOf(b, list.indexOf(b._repo)));
// ctx: { repos: the repositories in the order of the setting, parked(issue), urgent(issue): on the path to an urgent card }.
const reviewOrder = (cards, ctx) => O.sort(cards, (i) => O.ofIssue(i, ctx));

module.exports = { packageId: O.packageId, groupOf: O.groupOf, natural: O.natural, path: O.path, planCmp, reviewOrder };
