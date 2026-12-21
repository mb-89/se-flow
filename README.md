# se-flow

One tool that runs the work of a project kept as GitHub issues: people and agents put work in, pull it, push it
back and review it. The tool is one HTML file: a page in the browser, and commands with `node flow.html`.

- [SPEC.md](SPEC.md): stories, use cases, requirements, and the first milestone.
- [flow.json](flow.json): the flow definition. It is part of the spec, and the tool runs from it.
- [PLAN.md](PLAN.md): the extraction from SE, the cards, versions, and contracts between repositories.
- `flow.html#docs`: the diagrams, drawn by the page from the definition. Build `flow.html`, open it, and add `#docs` to the address.
- [CLAUDE.md](CLAUDE.md): the rules for agents that work here.
- [contract/](contract/): what flow.html guarantees (`flow.cue`), its examples, its consumers, and the release's step check.

Build and test: `npm test`. Then `node flow.html help`, or open `flow.html` in a browser.

Status: the skeleton runs; the cards of PLAN.md are being built.
