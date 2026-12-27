# Your phone tells you when something waits

A draft. Nobody has asked for it to be built, and no issue is filed.

**What it is.** A notice on your phone when issues start to wait for you, so that you need not open the page to look.

**What changes for you.**

- The GitHub app on your phone shows one notice, such as "3 issues wait for you", with a link.
- At most one in an hour. None on top of one that you have not acted on.
- You need the GitHub app, and switch its notices for mentions on. It has quiet hours of its own.

**What you decide.** Your yes starts one trial comment, and the build only if your phone rings. It is off until you switch it on. Nothing else to decide.

## Would I do it?

Yes, but the trial first, for one thing that it stands on is not written anywhere (see below). If you mostly work with the dispatcher open, its own notice may be enough, and that is almost no code.

## The ways, and whether each needs a server

| Way | Server of ours | What speaks for it | What speaks against it |
| --- | --- | --- | --- |
| The bot of GitHub names you in a comment, and GitHub's app rings | none | GitHub lists "Direct mentions" and "Assignments to issues or pull requests" among what its app can push, and the app has working hours | the comment must come from the bot: the agents write with your account |
| The dispatcher uses the notice of Claude Code | none | one sentence in its steps | only while its session runs. Its tool says that it reaches the phone where Remote Control is connected; for a cloud session I do not know |
| The page itself, by Web Push, sent from a job on GitHub | none | works with no app of GitHub | keys, your phone's address as a secret, encryption in our code; on an iPhone the page must be on the Home Screen |
| A service such as ntfy or a bot in a messenger | somebody else's | little code | a third party learns what waits for you |

## What is not known

GitHub's pages do not say whether a mention by its bot rings like one by a person, and not whether your own account can ring you. I believe yes for the first and no for the second. One comment of the bot on one issue shows it. It writes on an issue, so it needs your word.

## The smallest form

- A setting `notice`, `off` by default, that holds the name of the one to tell.
- The job that already looks at each changed issue (`flow-gate`) sees that one starts to wait. It names you in one comment on that issue, with the number of all that wait, unless it did so within the hour, or you have not answered anything since the last one.
- A hand-in by a run starts no such job, for GitHub starts none from what a job writes. There the run itself does it, with the same function.

## What it costs in code

About 60 lines in node, one setting, three lines in the SPEC, and five tests. The page does not change. The comment costs no more minutes on GitHub, for the job runs already. An estimate, not tried.

Web Push would be about 200 lines, with encryption, a place for the phone's address, and a step in the setup. I would not do it.

## What can go wrong

- Too many notices, and you switch them off. So one in an hour, and none on top of one after which you answered nothing.
- Each notice leaves a comment on an issue. It is one of the tool's, so no agent takes it for a word of yours.
- With #58 on, fewer results come to you, and the notice is worth more: then it only rings where you are really asked.

Sources: [GitHub: configuring notifications](https://docs.github.com/en/subscriptions-and-notifications/get-started/configuring-notifications), [GitHub: about notifications](https://docs.github.com/en/subscriptions-and-notifications/concepts/about-notifications), [CodeRabbit: walkthroughs](https://docs.coderabbit.ai/pr-reviews/walkthroughs.md), [CodeRabbit: merge risk](https://docs.coderabbit.ai/pr-reviews/merge-risk.md), [CodeRabbit: learnings](https://docs.coderabbit.ai/knowledge-base/learnings.md)
