# The last test: every session closed, then one fresh agent

`rig.js` is a stand-in for GitHub with real branches of a project in it, and with what a person did while no session ran: yeses with
words, a send back, "I don't like this" twice. It writes two commands, `flow` and `session`, which stand for the tools of a session.
A fresh agent gets the clone and "let's continue", and nothing else.

    node build.js
    RIG=<an empty folder> SECLONE=<a full clone with main and provisional/all as remote branches> node prelim/last-test/rig.js

- `FIRST=no`: main keeps its old flow tool. `BUTTON=1` with it: the person merged the big pull request with GitHub's button, and its head is deleted.
- `BIG=later`: the yes to the big issue comes when the file `bless` appears in the folder.
- `NEWS=1`: new issues that agents wrote, an older one, and one in the backlog. A second project is read on the real GitHub with `GH_TOKEN`, and never written.
- `board.txt` shows the issues, `calls.log` what the agent called. The file `stop` ends it.

29 December 2026: the fresh agents named all of it, merged what had a yes, worked the words in, and answered.
