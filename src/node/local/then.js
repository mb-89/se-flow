// What an agent does next, in words, after each command (SPEC R10.i): where one agent works alone, no integrator tells it. The first agent that tried the
// loop with nothing but the tool's own words stopped at each answer to ask itself just this.
'use strict';
const WAIT = 'look again with node flow.html pull --as agent about once a minute, at most ten times; then end, and they start you again';

// After an act: out is the answer of src/node/act.js, `kind` the template of a new issue.
function afterAct(act, out, kind) {
  const n = out.number;
  if (act === 'create' && kind === 'milestone') return `It is a milestone: it has no work of its own. Next: node flow.html new work-item <file> --plan ${n}`;
  if (act === 'create' && out.to === 'backlog') return 'It waits in the backlog until the person plans it. Work for now goes in with --plan <the number of a milestone>.';
  if (act === 'create' && out.to === 'ready') return `Next: node flow.html claim ${n}`;
  if (act === 'pull') return `${out.branch ? `Next: git switch ${out.branch}, and do the work there. Then` : 'Next:'} write the whole new text of the issue into a file outside the project, node flow.html check <file> --card ${n}, and node flow.html push ${n} <file>. The column By in Versions is the tool's.`;
  if (out.to === 'wait-input') return `The person has it now, on their page: tell them so. Then ${WAIT}.`;
  if (out.to === 'wait-output') return `The program checks and merges it once the person has blessed it, or by itself where they see nothing of the change: tell them so. Go back to the base branch. Then ${WAIT}.`;
  return '';
}

// After a look that found nothing to claim. cards: the open ones of the plan.
function afterNothing(cards) {
  const open = cards.filter((c) => c.kind === 'card'), at = (...states) => open.filter((c) => states.includes(c.state)).map((c) => `#${c.number}`);
  const [person, merge, mine, back] = [at('wait-input', 'wait-output'), at('done'), at('design', 'build'), at('backlog')];
  const list = [mine.length && `${mine.join(', ')} is claimed: go on with it, or give it back with node flow.html release <number>`, merge.length && `${merge.join(', ')} has the yes, and the program merges it`,
    person.length && `the person has ${person.join(', ')} on their page`, back.length && `${back.join(', ')} waits in the backlog until they plan it`].filter(Boolean);
  if (!list.length) return open.length ? 'node flow.html help <number> says what keeps an issue back.' : 'Nothing is left for you: every issue is done, and its work is merged. Tell the person, and end.';
  return `${list.join('; ')}.${person.length || merge.length ? ` ${WAIT[0].toUpperCase()}${WAIT.slice(1)}.` : ''}`;
}

module.exports = { afterAct, afterNothing };
