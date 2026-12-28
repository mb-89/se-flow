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

What today's means do:

| Means | Class | Why |
|---|---|---|
| The issue as the place of all work | useful | every agent and the person see one state |
| A yes for each design and each visible result | too much | it asks for reading that nobody has time for, and the work stands still |
| The page with what waits | too little | it shows what waits, and not what was done and decided meanwhile |
| The text of a finished piece | badly controlled | five of six repairs of one agent on 28 December list no decision, though the rule asks for it |
| An account that person and agents share | harmful | nobody can tell from a comment who wrote it |

The root cause, by asking why:

1. Why did work wait? It needed a yes.
2. Why did the yes not come? Each one asks for reading, and there were many.
3. Why were there many? Every design and every visible result asked for one.
4. Why did each ask? The tool held an answer to be the only sign that the person agrees.
5. Why? Nothing told it which decisions the person cares about, and a later change was seen as too dear.

Evidence:

- The 22 waiting issues: counted on the page on 28 December. Nobody can count that day again.
- That each design and each visible result asks for a yes: `SPEC.md`, R4 and R5.
- That agents forget to list decisions: the commits 40989ad, 82a4a44, 2ab3a79, e073cb9 and 98cbbf6 of this repository.
- That a comment does not show who wrote it: 15 comments of agents under the account of the owner. `ch4/option-search/` has the way it was counted.
- What a person does without se-flow: from the stories in `SPEC.md`, chapter 1. Nobody asked other people.
