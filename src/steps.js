// The steps of a project's process as issues (SPEC R2.e, R3.b, R5.o): what the front matter of the form `step` says of one. The
// tool knows the form and its keys; which steps there are, and what each needs, says the project. Shared: no node built-ins.
//
//   isStep(body), hasResult(body)
//   withYou(body, settings)   whether it is done in a session with the person: with_person, or a chapter up to person_chapters
//   needsNoBless(body)        `bless: no`: it goes in when its checks are green
//   KEYS                      the keys that a hand-in keeps
//   before(body, request)     the open issues of the steps that `after` names, as refs; a name with none is refused
'use strict';
const B = require('./body.js');
const R = require('./ref.js');
const def = require('./definition.js');
const { isStep, listOf } = require('./template/checks.js');
const { chapters: [RESULT] } = require('./template/step.js');

const KEYS = ['step', 'with_person', 'after', 'bless'];
const front = (body) => B.front(body).fields;
const says = (v, word) => String(v == null ? '' : v).trim().toLowerCase() === word;
const hasResult = (body) => isStep(body) && !!B.chapter(body, RESULT.name);
// The chapter of the process that a step belongs to: the first number of its name, like 5 of gate-5 and of 5.1.
const chapterOf = (body) => Number((/\d+/.exec(String(front(body).step || '')) || [Infinity])[0]);
const upTo = (settings) => (settings && settings.person_chapters !== undefined ? settings.person_chapters : def.settings.find((s) => s.id === 'person_chapters').value);
const withYou = (body, settings) => isStep(body) && (says(front(body).with_person, 'true') || chapterOf(body) <= upTo(settings));
const needsNoBless = (body) => isStep(body) && says(front(body).bless, 'no');

async function before(body, request) {
  const names = isStep(body) ? listOf(front(body).after || []).map(String) : [];
  if (!names.length) return [];
  const open = [];
  for (let page = 1, got; page === 1 || got.length === 100; page += 1) {
    got = (await request('GET', `issues?state=open&labels=${encodeURIComponent(def.github.card)}&per_page=100&page=${page}`)) || [];
    open.push(...got.filter((i) => !i.pull_request && isStep(i.body)));
  }
  return names.flatMap((name) => {
    const those = open.filter((i) => String(front(i.body).step) === name);
    if (!those.length) throw new Error(`front matter after names the step "${name}", and no open issue has it; expected the \`step:\` of an open step; remedy: put that step in first, or take the name out where it is done`);
    return those.map((i) => R.ref(i.number));
  });
}

module.exports = { KEYS, isStep, hasResult, withYou, needsNoBless, before };
