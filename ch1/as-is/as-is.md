# Today

PROVISIONAL: an agent wrote this on 28 December 2026. The person has not read it.

## Today

Without se-flow, a person who works with agents:

- starts each agent by hand, in a chat of its own, and tells it what to do next;
- reads long answers to find the one thing that they must decide;
- loses track of what is done, what waits, and what two agents do at the same time;
- reads code changes one by one, or stops reading them.

It costs them attention, and it costs the agents time: an agent that asks a question stands still until the person looks.

With the first iteration of se-flow, the state of all work is on GitHub, and a page shows what waits. That moved the stop, and did
not end it: on 28 December, 22 issues of SE waited for a yes at the same time.

The root cause, by asking why:

1. Why did work wait? It needed a yes.
2. Why did the yes not come? Each one asks for reading, and there were many.
3. Why were there many? Every design and every visible result asked for one.
4. Why did each ask? The tool held an answer to be the only sign that the person agrees.
5. Why? Nothing told it which decisions the person cares about, and a later change was seen as too dear.

This iteration takes up causes 1 to 4: work goes on without a yes. Cause 5 stays open. Nothing tells the tool which decisions the person
cares about; each dislike is a first sign, and nobody collects them yet.

Evidence: the count of waiting issues is from the page of 28 December. The rest is from `SPEC.md` (stories S1 to S3) and from
the issues of both repositories.
