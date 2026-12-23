// `new <kind> <file>`: puts work in (SPEC R2.a, R2.b). Checks the body against its template and refuses with every
// gap at once. `new --attach <card> <file>` writes no card: it puts the text of a find on an open card that it fits (R2.d). A card with --plan <milestone> is planned: ready, and the milestone depends on it. Else: backlog, but for an agent's trivial find, which is ready.
const act = require('../node/act.js');
const { FILE } = require('../node/cli-args.js');
const template = require('../template/index.js');
const project = require('../node/project.js');
const { whereGaps } = require('../node/where.js');
const { repoOf, localTip } = require('../node/github-write.js');

module.exports = {
  name: 'new',
  tool: {
    writes: 'with attach, one comment on that card; else one new issue, the card, ready where it is marked trivial with its reason, else in the backlog or, with plan, as a blocker of that milestone; and a link to each issue that blocked_by names; a step with its result waits for the person at once, with a pull request from its branch, and one without it is ready',
    input: {
      kind: { type: 'string', enum: template.kinds(), description: 'The template the card follows.', sample: '<kind>' }, file: FILE,
      title: { type: 'string', description: 'The issue\'s title; without it the title of the text.' }, plan: { type: 'string', description: 'The number of the milestone the card belongs to.' },
      attach: { type: 'string', description: 'The number of an open card that a find fits: the text of the file goes on it as a comment, and no card is written. Without kind.' },
    },
    needs: ['file'],
    // The printed command shows the usual way.
    shown: ['kind', 'file'],
    args: (i) => [...(i.kind ? [i.kind] : []), i.file, '--as', 'agent', ...['title', 'plan', 'attach'].filter((k) => i[k]).map((k) => `--${k}=${i[k]}`)],
  },
  async run(args) {
    const a = act.parse(args, { title: 'title', plan: 'milestone', attach: 'card', as: 'role', repo: 'owner/name', 'dry-run': true, json: true });
    if (a.attach) {
      if (a._.length !== 1 || a.title || a.plan) throw new Error('new: --attach puts a text on a card that is there; expected the card and one file, with no kind, title or plan; remedy: node flow.html new --attach <card> <file>');
      const n = act.numberOf(a.attach);
      return act.report(await act.run(n, 'attach', { text: act.readFile(a._[0]), role: act.roleOf(a), dry: a['dry-run'] }, { repoName: a.repo }), a.json, 'Attached');
    }
    if (a._.length < 2) throw new Error(`new: no kind or no file named; expected one of ${template.kinds().join(', ')} and the file; remedy: node flow.html new work-item <file>`);
    const [kind, file] = a._;
    template.get(kind || '');
    const body = act.readFile(file);
    const named = template.kindOf(body);
    if (named && named !== kind) throw new Error(`the body names template ${named}, not ${kind}; expected the two to agree; remedy: node flow.html new ${named} ${file}`);
    const gaps = whereGaps(body, repoOf(a.repo).full, project.effective().values.runner_base);
    const out = await act.run(null, 'create', { body, gaps, kind, title: a.title, plan: a.plan, role: act.roleOf(a), dry: a['dry-run'], ...(kind === 'step' ? { base: project.effective().values.runner_base, settings: project.effective().values, built: { local: (branch) => localTip(repoOf(a.repo).full, branch) } } : {}) }, { repoName: a.repo });
    return act.report(out, a.json, 'Written');
  },
};
