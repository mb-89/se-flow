# The flow in SE's own agent

SE's agent is the dispatcher of the flow. What a dispatcher, an integrator and a worker do stands once, in se-flow
(`flow.json` and `src/roles.js`); SE's text only says when to ask for it. [se-agent.patch](se-agent.patch) holds the exact
lines for SE's `se/internal/agent/agents/se.md`. In a checkout of SE: `git apply <path>/se-agent.patch`.

It changes two things:

- a new section, "Work on the cards of a repository": act as the dispatcher, with `mcp__flow__how` or
  `node .flow/flow.html how dispatcher`;
- the line about workers now begins "Outside the flow": the integrator starts the workers of cards.

SE's own `.claude/agents/integrator.md` and `worker.md` say something else (the person starts the integrator; the tool is
downloaded). `setup --write` leaves files it did not write, so remove these two in SE first, then run it there.
