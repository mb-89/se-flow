// What an agent does next, in words, after each command (SPEC R10.i): where one agent works alone, no integrator tells it. The first agent that tried the
// loop with nothing but the tool's own words stopped at each answer to ask itself just this.
'use strict';
const answers = require('../../answers.js');
const merge = require('../../merge.js');
const WAIT = 'look again with node flow.html pull --as agent about once a minute, at most ten times; then end, and they start you again';

const quoted = (t) => `"${String(t).replace(/\s+/g, ' ').trim().slice(0, 600)}"`;
// What the person said last to an issue that comes back to the agent, or ''. comments: those that stood on it before the claim.
function word(comments) {
  const all = (comments || []).filter(answers.trusted), r = answers.newest(all);
  if (!r) return '';
  const whose = answers.ofTool(r.c) || r.by === 'tool' ? 'The program' : 'The person', says = merge.wordsOf(r).replace(/ ?Built on it, and waiting: [^"]*$/, '');
  if (r.act === 'send-back') return `${whose} sent it back${says ? `: ${quoted(says)}` : ''}. Do that first${r.tab === 'input' ? ', in the Design' : `. The Design stays as it was blessed: what the result now does in another way is a row of Deviations. The lists ### Changes and ### Run are the tool's`}.`;
  if (!/^bless/.test(r.act)) return '';
  // A question that stood before this yes, and that no other answer came to.
  const asked = merge.waitsFor(all.slice(0, all.indexOf(r.c)));
  return `${asked ? `${whose} said yes to your question ${quoted(asked)}: go on where you stopped.` : ''}${says ? ` With their yes they said: ${quoted(says)}. The build does that too.` : ''}`.trim();
}

// The chapters of a build: what stands before it is the person's, or blessed.
function own(chapters) {
  const names = (chapters || []).filter((c) => !['Overview', 'Design'].includes(c));
  return `the chapter${names.length === 1 ? '' : 's'} ${names.join(' and ')}`;
}

// After an act: out is the answer of src/node/act.js, `kind` the template of a new issue, comments: of the issue before the act, values: the settings.
function afterAct(act, out, kind, comments, values) {
  const n = out.number;
  if (act === 'create' && kind === 'milestone') return `It is a milestone: it has no work of its own, and is met when its issues are done. Next: node flow.html new work-item <file> --plan ${n}`;
  if (act === 'create' && out.to === 'backlog') return 'It waits in the backlog until the person plans it. Work for now goes in with --plan <the number of a milestone>.';
  if (act === 'create' && out.to === 'ready') return `Next: node flow.html claim ${n}`;
  if (act === 'pull') return [word(comments), `${out.branch ? `Next: git switch ${out.branch}, git merge ${values.runner_base}, and do the work there. Then take` : 'Next: take'} the text of the issue ("text" in the answer with --json) into a file outside the project, not an older one of yours, for the tool writes into it too. ${
    out.branch ? `Fill ${own(out.chapters)}, and keep the others.` : `Write the chapter Design. This project ${values.red_tests === 'on' ? 'asks for the new tests in it, under ### Tests' : 'asks for no tests in it'}.`} Then node flow.html check <file> --card ${n}, and node flow.html push ${n} <file>. The column By in Versions is the tool's.`].filter(Boolean).join(' ');
  if (act === 'ask') return `The person has your question now: tell them so. Their yes takes what you proposed. Then ${WAIT}.`;
  if (out.to === 'wait-input') return `The person has it now, on their page: tell them so. Then ${WAIT}.`;
  if (out.to === 'wait-output') return `The program checks and merges it once the person has blessed it, or by itself where they see nothing of the change: tell them so. Go back to the base branch. Then ${WAIT}.`;
  return '';
}

// After a look that found nothing to claim. cards: the open ones of the plan; merged: the numbers of those that are done, the last one first.
function afterNothing(cards, merged) {
  const open = cards.filter((c) => c.kind === 'card'), at = (...states) => open.filter((c) => states.includes(c.state)).map((c) => `#${c.number}`);
  const [person, merge_, mine, back] = [at('wait-input', 'wait-output'), at('done'), at('design', 'build'), at('backlog')];
  const done = merged.length ? `Merged: ${merged.slice(0, 5).map((n) => `#${n}`).join(', ')}${merged.length > 5 ? ` and ${merged.length - 5} more` : ''}. ` : '';
  if (!open.length && !merged.length) return 'There is no issue yet. Did the person ask for something? Then put it in: step 3 of node flow.html how agent. Else tell them that nothing is there to do, and end.';
  const now = [mine.length && `${mine.join(', ')} is claimed: go on with it, or give it back with node flow.html release <number>`, merge_.length && `${merge_.join(', ')} has the yes, and the program merges it`,
    person.length && `The person has ${person.join(', ')} on their page`].filter(Boolean);
  const later = back.length ? ` ${back.join(', ')} waits in the backlog until the person plans it: tell them.` : '';
  if (now.length) return `${done}${now.join('; ')}.${person.length || merge_.length ? ` ${WAIT[0].toUpperCase()}${WAIT.slice(1)}.` : ''}${later}`;
  if (open.length > back.length) return `${done}Nothing can start now: node flow.html help <number> says what keeps an issue back.${later}`;
  return `${done}Nothing is left for you now: tell the person, and end.${cards.length > open.length ? ' A milestone that stays open asks nothing of you.' : ''}${later}`;
}

module.exports = { afterAct, afterNothing };
