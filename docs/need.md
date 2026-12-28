# The need of se-flow

PROVISIONAL: taken from SPEC.md for a trial of the process. The person has not read it.

## Who and why

A person works with coding agents on several repositories. Today they read long chats, and lose track of what waits for
them. With se-flow each piece of work is one GitHub issue. The person sees on the phone what waits, says yes or sends it
back, and the agents go on (SPEC.md, S1 to S3).

## Not in it

What SPEC.md, chapter 4, leaves out of the first version.

## What it must do

- R1: Every state, move and setting comes from one definition, `flow.json`.
  Check: `node flow.html moves` names a move for each state, for example `ready -> design`; a move that `flow.json`
  lacks is refused.
- R2: New work goes in through a template, and one refusal names every gap.
  Check: `node flow.html new package gaps.md` with two missing fields names both, and no issue is made.
