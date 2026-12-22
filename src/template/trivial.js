// Whether a new card says of itself that it is trivial (SPEC R2.b): both of its flags, design_trivial and implementation_trivial, are
// true. The template's own rule says what trivial means (work-item.js `trivial`), and row O3 holds the reason. An agent's card
// that is trivial waits for nobody's plan. Shared: runs in node and in the browser.
'use strict';
const checks = require('./checks.js');
const { trivial: RULE } = require('./work-item.js');

const yes = (v) => String(v).trim().toLowerCase() === 'true';
const front = (body) => checks.workItem(body).front;
const isTrivial = (body) => checks.isWorkItem(body) && yes(front(body).design_trivial) && yes(front(body).implementation_trivial);

// What speaks against the mark, as gaps, as far as the tool can see it before a Design is there; checks.js looks again once it is.
function gaps(body) {
  if (!isTrivial(body)) return [];
  const w = checks.workItem(body);
  const why = [];
  const o3 = ((w.chapters.Overview || {}).rows || []).find((r) => r.id === 'O3');
  if (!o3 || !/trivial/i.test(o3.evidence)) why.push('row O3 does not say why');
  if (/^spike$/i.test(String(w.front.kind).trim())) why.push('it is a spike');
  if ([].concat(w.front.inherited || []).join('').trim()) why.push('it inherits open points');
  return why.map((x) => `the card is marked trivial, but ${x}; trivial means: ${RULE}; remedy: ${/O3/.test(x) ? 'write the reason in row O3, such as "trivial: <why>"' : 'write false for design_trivial or implementation_trivial'}, and the card waits for the person's plan where it is not trivial`);
}

module.exports = { isTrivial, gaps };
