# Option search

PROVISIONAL: an agent wrote this on 28 December 2026. The person has not read it.

All pages were read on 28 December 2026. An option that is there today is marked "today".

## The door: whose yes is it

Where the person wrote is no proof. An agent works with one of three kinds of access: the app of Claude in the cloud, a token of the person
on their computer, or the token of a job on GitHub.

- O1: A comment, a label or a typed yes with the account of the person. Today.
  Source: `SPEC.md`, R5. Gap: every kind of access can write it. It is out for the outside world.
- O2: The sign of GitHub on what an app wrote (`performed_via_github_app`).
  Source: <https://docs.github.com/en/rest/issues/comments>. Tried by reading: the 15 newest comments of this repository all stand under the account of the owner, and all 15 carry
  the sign of Claude. Cost: a few lines. Gap: a token of the person on their computer leaves no sign. So the sign proves an agent, and its
  absence proves nothing.
- O3: A protected environment of GitHub. A job waits until the person approves it at GitHub, and nobody can pass it by.
  Only that environment holds the key that may make the tag of a release, and a ruleset lets no other key make one.
  Source: <https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments>, <https://docs.github.com/en/rest/repos/rules>. Cost: one job, and one set-up by the
  person. Gap one: the reviewers exist only for public repositories, but for Enterprise. Gap two: a token of the person with the scope `repo` can approve by the
  API (<https://docs.github.com/en/rest/actions/workflow-runs>). In a cloud session the way to the environments was refused when we read them. We did not try to approve.
- O4: A passkey of the person. The page shows what goes out, and the phone signs its digest with the face or a finger. A job checks the signature.
  Source: <https://developer.mozilla.org/en-US/docs/Web/API/Web_Authentication_API>; the same idea for agents:
  <https://embesozzi.github.io/posts/martin-besozzi/passkeys-just-in-time-authorization-for-ai-agents-in-action-with-claude-code/>. Cost: a part of the
  page and a checker, by our guess 200 lines, and a page that comes from one fixed address. Gap: who can change the checker or the stored key gets
  through. So it needs a place that agents cannot write.
- O5: An account of their own for agents. The person's account is then the person's.
  Source: <https://workos.com/blog/ai-coding-agent-github-merge-policies>, which we know from a search only. Cost: a second account or an app, and a new sign-in on each
  machine. Gap: an agent on the person's computer still finds their sign-in there.
- O6: The tool never releases. It writes the list, and the person makes the release by hand at GitHub. Trimmed.
  Source: trimming. Cost: nothing to build. Gap: the same tokens can make a release, and nobody would see a difference.

## Hand-in: hidden decisions

What our own cases say:

| Case | Found | Cost |
|---|---|---|
| Two readers on five results of SE (#58) | a fault or a point for the person in 5 of 5 | 273,000 tokens |
| The first reader of gate 2 | 7 points of weight high or medium | 80,000 tokens |
| The second reader of gate 2, the same text after repairs | 5 more of weight medium; 4 of them stood in the first text too | 93,000 tokens |
| The reader of gate 3, told to look into the code | 8 of 17 claims said too much, and 2 faults of the live page | 212,000 tokens |
| Six repairs of this author on main, today | 5 of them list no decision at all | nothing |
| A search for new numbers in the same six | 3 limits that no text names: a look every 5 minutes, 1000 commits at most, one hour back | nothing |

So one reader finds 7 of at least 11, about two thirds. That is below the 8 of 10 of Q10. A reader who is told what to look at finds other things. An author who is an
agent does forget the list (A5 is wrong in 5 of 6 cases).

- O7: One reader reads the change and its text. Today, for designs only.
  Source: `SPEC.md`, `design_look`; the cases above.
- O8: The machine draws a list from the change: new numbers and limits, deletions, new outside addresses, new rights, changed defaults. The
  hand-in is refused until each entry is a decision or has the word "none" with a reason.
  Source: the last case above. Cost: no tokens. Gap: it sees no decision that is made of words or of layout, and it calls some things decisions that are none.
- O9: The reader gets that list, the text and the change, and is asked four fixed questions: what is gone, what is limited, who sees it, what was possible instead.
  Source: O7 and O8 together; gate 3 shows that a pointed question finds more.
- O10: One reader for all pieces of an evening.
  Source: Q11 and A14. Cost: about one reading a day. Gap: the piece shows as new before it was read (against F47).
- O11: No second reader. The person dislikes what they find late. Trimmed.
  Source: trimming. Gap: against F18, and K7 stays as it is.

A study of 974 changes by agents finds texts that do not fit the change, most often a text that claims what was not done:
<https://arxiv.org/abs/2601.04886>. We know it from a search only.

## Words and work

- O12: The round of the integrator reads the words before it gives new work.
  Source: `SPEC.md`, R6, made wider: today it reads them only while an issue waits.
- O13: A job at GitHub starts an agent at once with each word.
  Source: <https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows>. Cost: a paid run for each word. Gap: no paid run is wanted now.

## The list

- O14: The page reads the commits of the shared branch. Today.
  Source: `SPEC.md`, R5.ah. One obvious way, so it goes into each candidate.
- O15: What was opened stays in the browser. Today.
  Source: `src/page/cockpit.js`. Gap: phone and computer differ, and a job for the release cannot read it.
- O16: What was opened stands in one issue of the repository, as a list of commits.
  Source: the token of the page may write issues already. Gap: in a public repository everybody sees what the person read, and when.
- O17: What was opened stands in one secret gist of the person.
  Source: <https://docs.github.com/en/rest/gists>. Gap: the page needs one more right.
- O18: The page puts the list of the release together itself, on the device where the person asks for it, from what that browser knows.
  Source: trimming of F50. Gap: what they read on the other device counts as unopened. That errs on the safe side.

## The whole: another tool

- O19: Kandev in place of se-flow.
  Source: <https://github.com/kdlbs/kandev>, its README and `docs/workflow-tips.md`. It needs a program that runs all the time, on the person's machine or a server. The phone gets in
  through a private network. Its workflows stop for a review. We found no list of decisions in words and no provisional work there. Out by C5 and
  C3. We did not run it. What it does better: the steps of a workflow are data that a person can change on the screen.

## Coverage

| Cluster | Written down or shipped | Trimmed | Changed from today | Not searched |
|---|---|---|---|---|
| The door | 5 | 1 | 1 | analogy, contradiction: the gaps are those of GitHub |
| Hand-in | 2 | 1 | 3 | a paid trial: not wanted |
| Words and work | 1 | 0 | 1 | the rest: one way is obvious |
| The list | 2 | 1 | 2 | the rest: one way is obvious |

No second searcher looked for what is missing. That is a gap of this step.
