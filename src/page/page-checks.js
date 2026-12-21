// The item checks as the page uses them: src/template/checks.js, on state labels instead of state ids. The page and
// `node flow.html check` run the same checks; only the names of the states differ.
'use strict';
const C = require('../template/checks.js');
const { LABEL, OLD_NAMES } = require('./labels.js');

const idOf = (label) => Object.keys(LABEL).find((id) => LABEL[id] === label) || C.stateOfLabel(label);
// The state labels the page knows, in flow order.
const STATES = C.STATE_IDS.filter((id) => LABEL[id]).map((id) => LABEL[id]);
// The answered states by label, with the answers that fit each.
const ANSWERED = Object.fromEntries(Object.keys(C.ANSWERED).filter((id) => LABEL[id]).map((id) => [LABEL[id], C.ANSWERED[id]]));
// The label names, each old name as its new one, each name once.
const canon = (names) => [...new Set(names.map((l) => OLD_NAMES[l] || l))];

module.exports = Object.assign({}, C, {
  STATES,
  ANSWERED,
  canon,
  judge: (comments, label) => C.judge(comments, idOf(label)),
});
