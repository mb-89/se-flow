// The steps of a project's process as issues (SPEC R2.e, R3.b, R5.o): what the front matter of the form `step` says of one. The
// tool knows the form and its keys; which steps there are, and what each needs, says the project. Shared: no node built-ins.
//
//   isStep(body), hasResult(body)
//   withYou(body, settings)   whether it is done in a session with the person: with_person, or a chapter up to person_chapters
//                             (`with_person: false` for the fixes of a gate alone)
//   needsNoBless(body)        `bless: no`: it goes in when its checks are green
//   KEYS                      the keys that a hand-in keeps
//   before(body, request)     { after, gate }: the open issues of the steps that `after` names, and the open gate of its own chapter, which waits for it, as refs. A name
//                             with no open issue is refused, and so is a step before a gate that is with the person
'use strict';
const B = require('./body.js');
const R = require('./ref.js');
const def = require('./definition.js');
const { isStep, listOf } = require('./template/checks.js');
const { STEP } = require('./release-note.js');
const { chapters: [RESULT] } = require('./template/step.js');

const KEYS = ['step', 'with_person', 'after', 'bless'];
const front = (body) => B.front(body).fields;
const says = (v, word) => String(v == null ? '' : v).trim().toLowerCase() === word;
const hasResult = (body) => isStep(body) && !!B.chapter(body, RESULT.name);
// The chapter of the process that a step belongs to: the first number of its name, like 5 of gate-5 and of 5.1.
const chapterOf = (body) => Number((/\d+/.exec(String(front(body).step || '')) || [Infinity])[0]);
const upTo = (settings) => (settings && settings.person_chapters !== undefined ? settings.person_chapters : def.settings.find((s) => s.id === 'person_chapters').value);
// The name of a step of the process is one word, such as 1.1 or gate-1. `with_person: false` counts for none of these: only for an issue beside them, such as "fixes of gate-1",
// which the yes to the gate covers.
const beside = (body) => says(front(body).with_person, 'false') && !STEP.test(String(front(body).step || ''));
const withYou = (body, settings) => isStep(body) && !beside(body) && (says(front(body).with_person, 'true') || chapterOf(body) <= upTo(settings));
const needsNoBless = (body) => isStep(body) && says(front(body).bless, 'no');

async function before(body, request) {
  if (!isStep(body)) return { after: [], gate: null };
  const open = [];
  for (let page = 1, got; page === 1 || got.length === 100; page += 1) {
    got = (await request('GET', `issues?state=open&labels=${encodeURIComponent(def.github.card)}&per_page=100&page=${page}`)) || [];
    open.push(...got.filter((i) => !i.pull_request && isStep(i.body)));
  }
  const names = listOf(front(body).after || []).map(String), called = (name) => open.filter((i) => String(front(i.body).step) === name);
  const after = names.flatMap((name) => {
    const those = called(name);
    if (!those.length) throw new Error(`front matter after names the step "${name}", and no open issue has it; expected the \`step:\` of an open step; remedy: put that step in first, or take the name out where it is done`);
    return those.map((i) => R.ref(i.number));
  });
  const own = `gate-${chapterOf(body)}`, [gate] = String(front(body).step) === own || names.includes(own) ? [] : called(own);
  const asked = gate && gate.labels.some((l) => ['wait-output', 'done'].some((id) => def.states.find((s) => s.id === id).labels.includes(l.name)));
  if (asked) throw new Error(`${own} (#${gate.number}) is with the person already, and this step belongs before it; expected a gate that still waits for its steps; remedy: the person sends the gate back first, or the step goes into the next chapter`);
  return { after, gate: gate ? R.ref(gate.number) : null };
}

module.exports = { KEYS, isStep, hasResult, withYou, needsNoBless, before };
