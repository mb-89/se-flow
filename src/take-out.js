// The issue that takes merged work out again (SPEC R5.ah): what the person's second tap writes. It names the work by its issue, for the message of each merge
// holds that (R5.w), and is built like any other. Shared: runs in node and in the browser.
//   body(card, { on, with, serves })   its text. on: what was built on it, as refs like #61; with: whether these go out too, else a worker repairs them
//   title(card)
'use strict';
const checks = require('./template/checks.js');
const { clean } = require('./chat-yes.js');
const { outcome } = require('./release-note.js');

const refuse = (cause, expected, remedy) => new Error(`${cause}; expected ${expected}; remedy: ${remedy}`);
const title = (card) => `Take out #${card.number}: ${clean(card.title)}`.slice(0, 200);

function body(card, { on = [], with: along = false, today = new Date().toISOString().slice(0, 10) } = {}) {
  const does = checks.isWorkItem(card.body) && !checks.isStep(card.body) ? clean(outcome(card.body)) : '';
  if (!does) throw refuse(`#${card.number} does not say what it brought`, 'a work item with a sentence after "Outcome:"', 'write an issue by hand that says what goes out');
  const { front } = checks.workItem(card.body);
  const list = (x) => JSON.stringify(checks.listOf(x || []).map(String)), all = [`#${card.number}`, ...(along ? on : [])];
  const serves = checks.listOf(front.serves || []).map(String), refs = on.join(', ');
  const row = (...c) => `| ${c.join(' | ')} |`;
  const stay = on.length && !along;
  return `---
template: work-item
template_version: 2
kind: ${front.kind}
element: ${front.element}
serves: ${list(front.serves)}
blocked_by: []
where: ${list(front.where)}
refs: []
corrects: ${card.number}
inherited: []
guidance: ${list(front.guidance)}
design_api: true
design_trivial: false
implementation_api: true
implementation_trivial: false
noticed: "what #${card.number} brought is gone again"
estimate_min: 60
---
# ${title(card)}

## Versions

| Version | Date | Event | By | What changed |
| --- | --- | --- | --- | --- |
| v1 | ${today} | Card |  | Taken back by the person |

## Overview

**What it is.** You took your yes to #${card.number} back after its work was in. This takes the work out again.

**What changes for you.**

- This is gone again: ${does}.${on.length ? `\n- ${along ? `So is what was built on it: ${refs}.` : `What was built on it stays, and is repaired where it breaks: ${refs}.`}` : ''}
- A version that is out already stays as it is. The next one is without it.

**What you decide.** Nothing more: your two taps were the yes to this. The result comes to you once more.

Outcome: the work of ${all.join(', ')} is out of the main branch again.

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| O1 | Is it one thing? | yes |  | It takes out what one yes had let in. |
| O2 | Which checks show it is done? | yes |  | The check of the project is green without the work (${serves[0] || 'its own tests'}). |
| O3 | Do the run flags follow the criteria? | yes |  | It needs nothing from the person, and a later change may stand in the way, so it is not trivial. |

Bottom line: the work of ${all.join(', ')} goes out.

## Design

Find each commit in the main branch whose message holds \`SE-Issue:\` with the number of ${all.join(', ')}, and revert it, the newest first. Where a later change stands in the way, keep the later change and take out only what these issues brought.${stay ? ` Leave the work of ${refs} in. Repair there what needs the work that goes out, and name each repair as a deviation.` : ''}

| ID | Question | Met | ! | Evidence |
| --- | --- | --- | --- | --- |
| D1 | Are all interfaces named? | yes |  | It makes none. |
| D2 | Does it change a contract? | no |  | None of its own; one that the work had changed goes back. |
| D3 | Which traps could sink the implementation? | yes |  | A later change may use the work: the check of the project shows it. |
| D4 | Will the implementation be trivial? | no |  | A later change may stand in the way. |
| D5 | Can the implementation run in an API session? | yes |  | It needs nothing from the person. |
| D7 | Does the module state only things about itself? | yes |  | It takes text out and adds none. |

Bottom line: a revert of each commit, the newest first.
`;
}

module.exports = { title, body };
