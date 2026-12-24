// How a text for a person names an issue: its id with letters first, for they know that one, and the number behind it, for the link.
// Shared: no node built-ins.
//   called(card)        'PG2.1 Title (#12)', for a list
//   byId(text, cards)   the text with each '#12' of these cards as 'PG2.1 (#12)'. An issue of another repository, one without an id, and one that
//                       has its id before it already stay as they are
'use strict';
const { packageId } = require('./order.js');

const called = (card) => (card.title ? `${card.title} (#${card.number})` : `#${card.number}`);
const byId = (text, cards) => {
  const ids = new Map((cards || []).map((c) => [c.number, packageId(c)]).filter(([, id]) => id));
  return String(text).replace(/(?<![\w/#&.-])#(\d+)\b/g, (all, n, at, whole) => {
    const id = ids.get(Number(n));
    return !id || whole.slice(0, at).replace(/ \(?$/, '').endsWith(id) ? all : `${id} (${all})`;
  });
};

module.exports = { called, byId };
