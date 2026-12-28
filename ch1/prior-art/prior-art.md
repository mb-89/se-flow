# Prior art

PROVISIONAL: an agent wrote this on 28 December 2026. The person has not read it.

All pages were read on 28 December 2026.

## Found

- Kandev (<https://github.com/kdlbs/kandev>): open source, on a server of your own. A board, several agents, workflows with
  gates, use from a phone. Its rule: "review every change, decide what ships".
- GitHub Copilot with mission control
  (<https://github.blog/ai-and-ml/github-copilot/how-to-orchestrate-agents-using-mission-control/>): an issue goes to an
  agent, which opens a pull request, and a person reviews it. One view shows all agents.
- Vibe Kanban (<https://vibekanban.com/>): a board for many agents at once. Its page says that it is ending as a product and goes
  on as open source.
- CodeRabbit (<https://docs.coderabbit.ai/knowledge-base/learnings.md>): reviews changes and keeps remarks as rules for later.
- Its article on the cost of review
  (<https://coderabbit.ai/blog/ai-coding-agents-are-changing-the-economics-of-code-review>) names the study of 655 firms, and a survey in
  which 45 % call review the largest bottleneck. CodeRabbit sells reviews, so it has an interest.
- SE's older tools on GitHub, from which se-flow was taken: a board, a runner and a page. They worked, and were tied to one project.

What could break our claim: Kandev is close. It has gates, several agents and the phone. It ships five workflows
(<https://github.com/kdlbs/kandev/blob/HEAD/docs/workflow-tips.md>). In those that plan or design, the agent "stops for your review". A
project can write its own workflow, so it may go on without an answer. We did not try it.

## Used

- Taken over: the issue as the place of the work; a branch for each piece; one view of all agents; remarks that are kept.
- In another way: no server, for somebody would have to run it. The decision in words is what the person reads, not the change in the code.
  Silence lets the work go on, marked as provisional, where the others wait for a review.
