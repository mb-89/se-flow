# Context

PROVISIONAL: an agent wrote this on 28 December 2026. The person has not read it.

## Outside

| Outside | What it is | Story |
|---|---|---|
| The person | leads the project, on a phone or a computer | S1, S4, S5, S6 |
| An agent | a session of Claude Code: dispatcher, integrator, worker, second reader | S2, S7 |
| GitHub, the issues | each piece of work with its state and its words | S1 to S7 |
| GitHub, the repository | the branches, the commits, the pull requests | S2, S4, S6 |
| GitHub Actions | runs the jobs: gate, merge, runner, sweep | S1, S3 |
| GitHub Pages | gives the page and the tool | S1, S3 |
| The API of Claude | runs of the runner, on credits | S1 |
| The browser | keeps the token, the answers on their way, and what was looked at | S1, S4, S5 |
| The project's settings file | `flow.yaml` or a part of `se.yaml` | S3 |
| SE | the steps of the process, where a project uses it | S7 |

## Flows

| What crosses the border | Which way |
|---|---|
| One sentence for each piece, its decisions, its state | to the person |
| A yes, a no, a dislike, a comment | from the person |
| The next piece, with what to write | to the agent |
| The work: commits, a hand-in, decisions | from the agent |
| Issues, comments, labels | both ways, GitHub |
| Branches and commits | both ways, the repository |
| The start of a job, and how it ended | both ways, GitHub Actions |
| The newest page and tool | from GitHub Pages |
| A prompt, and the answer with its cost | both ways, the API of Claude |
| The settings of the project | into the tool |
| The step and its checkpoint | from SE |
